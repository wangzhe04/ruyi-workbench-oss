#!/usr/bin/env node
'use strict';
// Two versions of server.js and the files of the user: the same calls run in the same folder on both (lib/storage-recorder.js), and every
// answer, every change of a file in its order and the whole folder afterwards have to be equal, byte for byte.
// For whoever changes the storage layer (01p, 01s and their callers), and for the reviewer. It is a tool, not a gate: no suite runs it.
//
//   node dev-harness/storage-differential.js                    server.js of HEAD against the one in this folder
//     --old <commit | file>   --new <commit | file>   --lanes 2
//     --only calls,stores,crash,full,held,together              which parts; without it: calls, stores
//     --every 1            of the places where a write can break off: each, or each second …      --rounds 120 --seed 3   the random logs
//     --remember <folder>  keeps what the old version did in crash, full and held: the next comparison with the same old version takes half the time
//     --prove              old against itself: is there a false alarm? And is a version that writes one byte more found?
//   calls     write and change each kind of file, including half rows, then reopen in both directions
//   stores    the layer alone: 21 kinds of old file, in 8 ways to read and write, also held or with a full disk; packs; logs in random steps
//   crash     as `calls`, but the program is gone in the middle of the n-th write (or right after it), for each n; then a new start on the folder
//   full      as `calls`, but this one write finds the disk full after half of its bytes
//   held      as `calls`, but another program holds the file as long as one step lasts
//   together  two programs at the same time in one folder: old and old, new and new, old and new. Not byte for byte: no row that was reported
//             as saved is missing, none is there twice, none is broken
// A sealed file has to be refused by both; with which of its codes does not matter. Exit 0: equal. 1: a difference. 2: it could not run.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), crypto = require('node:crypto');
const { steady } = require('./lib/storage-recorder');
const ROOT = path.resolve(__dirname, '..'), SERVER = 'ruyi-workbench/app/server.js';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16), say = text => process.stdout.write(text + '\n');

function sourceOf(version) {
  if (fs.existsSync(version)) return fs.readFileSync(version, 'utf8');
  return cp.execFileSync('git', ['show', `${version}:${SERVER}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 27, windowsHide: true });
}
const wipe = dir => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
function start(world, server, job) {
  const out = path.join(world.dir, `out-${++world.n}.json`), file = path.join(world.dir, `job-${world.n}.json`); fs.writeFileSync(file, JSON.stringify({ server, root: path.join(world.dir, 'run'), out, ...job }));
  return new Promise((resolve, reject) => {
    let told = ''; const child = cp.spawn(process.execPath, [path.join(__dirname, 'lib', 'storage-recorder.js'), file], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { told = (told + part).slice(-3000); });
    child.on('error', reject); child.on('close', code => { if (code !== 0 && code !== 77) return reject(new Error(`the recorder ended with ${code}:\n${told}`)); resolve(code === 77 ? { died: true } : JSON.parse(fs.readFileSync(out, 'utf8'))); fs.rmSync(out, { force: true }); fs.rmSync(file, { force: true }); });
  });
}
// Everything in the data folder: name -> bytes. A temporary file that a dead program left has its number and its random name taken off.
function treeOf(root) {
  const out = {}, walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) { out[path.relative(root, full).split(path.sep).join('/') + '/'] = 'folder'; walk(full); } else out[path.relative(root, full).split(path.sep).join('/').replace(/\.\d+\.[0-9a-f]{8}\.tmp$/, '.TMP')] = fs.readFileSync(full); } };
  if (fs.existsSync(root)) walk(root); return out;
}
// The order of changes is compared for each file: writes that run beside each other (the list, the log) may change places between two files.
function changesOf(log) { const by = {}; for (const [step, op, file, bytes] of log || []) (by[file.replace(/\.TMP$/, '')] ||= []).push([step, op, file, bytes].join(' ')); return by; }
const LOOSE = /^(?:sessions\/index\.json|sessions\/_index-last-start-v1\.json|logs\/|sessions\/\.pretender\/)/;   // how often these are written depends on the clock of the computer; what is in them afterwards does not
// The log is written beside the work. When the program breaks off, the last lines may or may not have arrived: then one list has to be the beginning of the other.
function arrived(x, y) { const rows = [x, y].map(list => (list || []).filter(kind => kind !== 'after the start')), short = Math.min(...rows.map(list => list.length)); return JSON.stringify(rows[0].slice(0, short)) === JSON.stringify(rows[1].slice(0, short)); }
function firstDifference(a, b) {
  for (const [name, x, y] of [['answer', a.answers || {}, b.answers || {}], ['after the new start', a.again || {}, b.again || {}]]) for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) { const p = JSON.stringify(x[key]), q = JSON.stringify(y[key]); if (p !== q && !(a.died && name === 'after the new start' && x[key]?.log && arrived(x[key].log, y[key]?.log) && JSON.stringify({ ...x[key], log: 0 }) === JSON.stringify({ ...y[key], log: 0 }))) return parting(name + ' ' + key, p, q); }
  for (const [name, x, y] of [['changes of', changesOf(a.log), changesOf(b.log)]]) for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) if (!LOOSE.test(key)) { const p = (x[key] || []).join('\n'), q = (y[key] || []).join('\n'); if (p !== q) return parting(name + ' ' + key, p, q); }
  for (const [name, x, y] of [['the folder', a.tree, b.tree], ['the folder after the new start', a.treeAgain || {}, b.treeAgain || {}]]) for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) if (a.died && (x === a.tree && LOOSE.test(key) || key === 'sessions/_index-last-start-v1.json')) continue; else if (!x[key] || !y[key] || !even(key, x[key]).equals(even(key, y[key]))) return parting(name + ', ' + key, x[key] ? even(key, x[key]).toString('utf8') : '(not there)', y[key] ? even(key, y[key]).toString('utf8') : '(not there)');
  return null;
}
const even = (name, body) => steady(name.replace(/\.TMP$/, ''), Buffer.from(body));   // what is half written has the name of the file it becomes
function parting(where, x = '', y = '') { let at = 0; while (at < x.length && x[at] === y[at]) at++; const from = Math.max(0, at - 100); return `${where}\n      old: ${x.slice(from, at + 160)}\n      new: ${y.slice(from, at + 160)}`; }

async function played(world, server, job, again) {
  const run = path.join(world.dir, 'run'), data = path.join(run, 'data'); await wipe(run); if (job.from) fs.cpSync(job.from, run, { recursive: true, preserveTimestamps: true }); else fs.mkdirSync(run, { recursive: true });
  const seen = await start(world, server, job), result = { ...seen, tree: treeOf(data) };
  if (seen.answers?.sealed?.[1]?.length) throw Error('encrypted files changed ' + seen.answers.sealed[1].join(', '));
  if (again) { const next = await start(world, again === true ? server : again, { part: 'after' }); result.again = next.answers; result.treeAgain = treeOf(data); }
  return result;
}
async function main(argv) {
  const value = (name, otherwise) => { const i = argv.indexOf('--' + name); return i < 0 ? otherwise : argv[i + 1]; }, has = name => argv.includes('--' + name), known = new Set(['old', 'new', 'lanes', 'only', 'every', 'rounds', 'seed', 'prove', 'steps', 'remember']);
  for (const word of argv.filter(a => a.startsWith('--'))) if (!known.has(word.slice(2))) throw new Error('unknown: ' + word);
  const parts = value('only', 'calls,stores').split(','), lanes = Number(value('lanes', 2)), every = Number(value('every', 1)), rounds = Number(value('rounds', 120)), seed = Number(value('seed', 3)), steps = value('steps', '') ? value('steps').split(',') : undefined;
  // Chats and settings name their folder: a remembered result can only be compared in the same place. Two runs with --remember at once are refused by mkdir.
  const place = () => { if (!has('remember')) return fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-store-diff-')); const kept = path.join(os.tmpdir(), 'ruyi-store-diff-' + sha(path.resolve(value('remember'))).slice(0, 6)); fs.mkdirSync(kept); return kept; };
  const root = fs.realpathSync.native(place()), worlds = Array.from({ length: lanes }, (_, i) => { const dir = path.join(root, 'w' + i); fs.mkdirSync(dir); return { dir, n: 0 }; });
  const oldText = sourceOf(value('old', 'HEAD')), broken = text => { const cut = text.split("await fsp.appendFile(file, line + '\\n', 'utf8');"); if (cut.length < 2) throw new Error('--prove: the sentence of the log writer is not there'); return cut.join("await fsp.appendFile(file, line + ' \\n', 'utf8');"); };
  const old = path.join(root, 'old.js'), next = path.join(root, 'new.js'); fs.writeFileSync(old, oldText); fs.writeFileSync(next, has('prove') ? oldText : sourceOf(value('new', path.join(ROOT, SERVER)))); let bad = 0;
  const report = (name, count, found) => { bad += found.length; say(`${name}: ${count} compared${found.died ? `, ${found.died} times the program was gone` : ''}, ${found.length} different`); for (const [label, what] of found.slice(0, 6)) say(`    ${label}: ${what}`); if (found.length > 6) say(`    and ${found.length - 6} more: ${found.slice(6, 30).map(row => row[0]).join('; ')}`); };
  // Jobs run side by side, each in the folder of its lane, both versions one after the other in the same place.
  const memory = value('remember', ''), recorder = fs.readFileSync(path.join(__dirname, 'lib', 'storage-recorder.js'), 'utf8'), stamp = sha(oldText + recorder.slice(0, recorder.indexOf('// ----- the layer alone'))); if (memory) fs.mkdirSync(memory, { recursive: true });
  const once = async (world, label, job, again) => {   // what the old version did, from an earlier comparison or now
    const file = memory && path.join(memory, sha(stamp + world.dir + label + JSON.stringify(job.fault || {})) + '.json'), pack = tree => Object.fromEntries(Object.entries(tree || {}).map(([name, body]) => [name, body === 'folder' ? body : { b: body.toString('base64') }])), open = tree => Object.fromEntries(Object.entries(tree).map(([name, body]) => [name, body.b === undefined ? body : Buffer.from(body.b, 'base64')]));
    if (file && fs.existsSync(file)) { const kept = JSON.parse(fs.readFileSync(file, 'utf8')); return { ...kept, tree: open(kept.tree), treeAgain: open(kept.treeAgain) }; }
    const seen = await played(world, old, job, again); if (file) fs.writeFileSync(file, JSON.stringify({ ...seen, tree: pack(seen.tree), treeAgain: pack(seen.treeAgain) })); return seen;
  };
  const each = async (jobs, again) => {
    const found = []; let i = 0, died = 0;
    await Promise.all(worlds.map(async world => {
      while (i < jobs.length) {
        const [label, job] = jobs[i++]; let what;
        try {
          const a = job.fault ? await once(world, label, job, again) : await played(world, old, job, again), b = await played(world, next, job, again);
          if (a.died) died++;
          what = !!a.died !== !!b.died ? 'only one of them died' : firstDifference(a, b);
          if (!what && job.fault && !a.died && !a.hit && !b.hit) what = 'neither run reached the requested fault';
        } catch (error) { what = error.message; }
        if (what) found.push([label, what]);
      }
    }));
    found.died = died; return found;
  };
  try {
    // The first run keeps the folder as it is after each step. A write that breaks off is played in its own step, on the folder of the step before.
    const keep = path.join(root, 'kept'); fs.mkdirSync(keep); const work = { part: 'work', only: steps }, first = await played(worlds[0], old, { ...work, keep }); const slips = Object.entries(first.answers).filter(([, answer]) => answer?.code); if (slips.length) say('  steps that end with an error in the old version: ' + slips.map(([name, answer]) => name + ' ' + answer.code + (answer.stack ? '\n' + answer.stack : '')).join('; '));
    if (parts.includes('calls')) {
      const world = worlds[0], reference = await played(world, old, work, old), found = [];
      for (const [label, writer, reader] of [['new restart', next, next], ['upgrade', old, next], ['rollback', next, old]]) {
        const difference = firstDifference(reference, await played(world, writer, work, reader));
        if (difference) found.push([label, difference]);
      }
      report('calls', reference.log.length + ' changes of ' + Object.keys(reference.tree).length + ' files and folders, 3 restarts', found);
    }
    if (has('prove')) { const wrong = path.join(root, 'wrong.js'); fs.writeFileSync(wrong, broken(oldText)); const what = firstDifference(first, await played(worlds[0], wrong, work)); say(what ? 'found the version that writes one byte more: ' + what : 'NOT FOUND: the version that writes one byte more'); if (!what) bad++; }
    if (parts.includes('stores')) {
      const job = { part: 'stores', seed, rounds }, both = [() => played(worlds[0], old, job), () => played(worlds[1 % lanes], next, job)], [a, other] = lanes > 1 ? await Promise.all(both.map(run => run())) : [await both[0](), await both[1]()], found = [];
      a.rows.forEach((row, n) => { const p = JSON.stringify(row), q = JSON.stringify(other.rows[n]); if (p !== q) found.push([row[0].slice(0, 160), parting('', p, q)]); }); const kinds = {}; for (const [label] of a.rows) { const kind = label.split(' ')[0]; kinds[kind] = (kinds[kind] || 0) + 1; }
      report('stores (' + Object.entries(kinds).map(([kind, n]) => n + ' ' + kind).join(', ') + ')', a.rows.length, found);
    }
    const order = Object.keys(first.answers), from = step => { const before = order[order.indexOf(step) - 1]; return before ? { from: path.join(keep, before), s: JSON.parse(fs.readFileSync(path.join(keep, before + '.json'), 'utf8')) } : {}; }, alone = (step, fault) => ({ part: 'work', only: [step], ...from(step), fault });
    const nth = {}, places = first.log.map(([step, op, file]) => { const key = file.replace(/\.TMP$/, ''), at = step + '\0' + key; nth[at] = (nth[at] || 0) + 1; return { step, op, path: key, nth: nth[at] }; }).filter(place => place.step && !LOOSE.test(place.path)), some = places.filter((_, n) => n % every === 0);
    if (parts.includes('crash')) report('crash', some.length, await each(some.map((place, n) => [`${place.step}: ${place.op} ${place.path} #${place.nth}`, alone(place.step, { kind: ['write', 'append'].includes(place.op) && n % 3 ? 'die' : 'dieAfter', path: place.path, nth: place.nth })]), true));
    if (parts.includes('full')) report('full', some.length, await each(some.map(place => [`${place.step}: ${place.op} ${place.path} #${place.nth}`, alone(place.step, { kind: 'full', path: place.path, nth: place.nth })]), true));
    if (parts.includes('held')) { const pairs = [...new Set([...first.reads, ...first.log.map(([step, , file]) => [step, file])].map(([step, file]) => step + '\0' + file.replace(/\.TMP$/, '')))].map(row => row.split('\0')).filter(([step, file]) => step && step !== 'sealed' && !LOOSE.test(file) && file !== 'config.json').filter((_, n) => n % every === 0); report('held', pairs.length, await each(pairs.map(([step, file]) => [`${step}: ${file}`, alone(step, { kind: 'held', step, path: file })]), true)); }
    if (parts.includes('together')) for (const [name, pair] of [['old and old', [old, old]], ['new and new', [next, next]], ['old and new', [old, next]]]) {
      const world = worlds[0], run = path.join(world.dir, 'run'), data = path.join(run, 'data'); await wipe(run); fs.mkdirSync(run, { recursive: true }); await start(world, pair[0], { part: 'after' });
      const answers = await Promise.all(pair.map((server, n) => start(world, server, { part: 'together', who: 'p' + n, count: 25 }))), tree = treeOf(data), all = (re, mark) => Object.entries(tree).filter(([file]) => re.test(file)).flatMap(([, body]) => body.toString('utf8').split('\n')).filter(Boolean).map(line => { try { return mark(JSON.parse(line)); } catch { return 'BROKEN'; } }), problems = [];
      const lists = { log: all(/^logs\/.*\.ndjson$/, row => row.kind === 'together' ? row.mark : ''), decision: all(/^steward\/decisions[^/]*\.ndjson$/, row => row.args?.mark || ''), inbox: all(/^steward\/inbox[^/]*\.ndjson$/, row => row.payload?.summary || '') };
      for (const [kind, there] of Object.entries(lists)) { if (there.includes('BROKEN')) problems.push(kind + ': a broken row'); const marks = there.filter(mark => /^p\d-\d+$/.test(mark)); if (new Set(marks).size !== marks.length) problems.push(kind + ': a row twice'); for (const { answers: { told } } of answers) for (const mark of told[kind]) if (!marks.includes(mark)) problems.push(kind + ': ' + mark + ' was reported as saved and is missing'); }
      for (const { answers: { told } } of answers) { const rows = tree[`sessions/${told.id}.messages.ndjson`]?.toString('utf8').split('\n').filter(Boolean).length; if (rows !== told.chat) problems.push(`chat ${told.id}: ${rows} of ${told.chat} messages`); }
      bad += problems.length; say(`together, ${name}: reported as saved ${Object.keys(lists).map(kind => kind + ' ' + answers.map(row => row.answers.told[kind].length).join('+')).join(', ')} of 25+25; ${problems.length ? problems.slice(0, 5).join('; ') : 'nothing lost, nothing twice, nothing broken'}`);
    }
    say(bad ? 'DIFFERENT' : 'EQUAL');
  } finally { await wipe(root).catch(() => {}); }
  return bad ? 1 : 0;
}
main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 2; });
