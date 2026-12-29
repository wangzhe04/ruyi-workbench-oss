#!/usr/bin/env node
'use strict';
// Two versions of server.js, turn by turn: the same scripts (lib/turn-scripts.js) run on both, and all that can be seen has to be equal.
// That is the raw body, address and headers of every request; events, hooks, log rows, usage rows; every save of the conversation with
// its content and its place between the requests; how long a retry would wait; the conversation on disk and the changed files.
// For whoever cuts runOpenAiTurn into parts, and for the reviewer. It is a tool, not a gate: no suite runs it.
//
//   node dev-harness/turn-differential.js                       server.js of HEAD against the one in this folder, each theme once
//     --old <commit | file>   --new <commit | file>
//     --cases 500   --first 41   --seed 17 (this one only)      a case is its number; cases in a row go round all themes
//     --coverage                                               which lines of runOpenAiTurn no case has run, in the old version
//     --prove                                                  is the tool to be believed? old against old: equal, also when all
//                                                              random ids differ; and each of the broken versions (lib/turn-broken.js) is found
// Exit 0: equal (or proved). 1: a difference, with the case and the place. 2: it could not run.
// It cannot see time: how long something takes, or that a Stop waits for a tool that nobody needs any more. Tests with a clock do that.
// Both versions run in the folder of THIS checkout, whatever --old and --new say: pictures, texts, pages and the rules of compaction
// (RULES below) come from there. Rules that differ between the two versions are therefore told as a difference, but not played.
// As many cases as there are themes have each once, in one of the three protocols. Before a part of runOpenAiTurn is moved: --prove with three times
// as many (each theme in all three), and then 500 cases.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const { getFreePort } = require('./free-port');
const { drawTurn, aboutTurn, themeOf, THEME_NAMES } = require('./lib/turn-scripts');
const { BROKEN, broken } = require('./lib/turn-broken');

const ROOT = path.resolve(__dirname, '..'), SERVER = 'ruyi-workbench/app/server.js', RULES = 'src/context-governance-rules.json';

// ----- comparing ------------------------------------------------------------------------------------------------------------------
// Random ids (sess_…, run_…, sealed references to a tool result) get a number in the order in which they first appear: a changed version may draw
// them in another order, but an id that is swapped or used twice still shows. Hashes stay as they are, because most are made of an address or a
// text, and there another value is a finding. Two are made of rows that hold ids and are numbered as well: the short ones of the notes in the prompt
// ("turnNotes", the notes themselves are in the requests) and the stamp of the messages (m1.…). `loosely` numbers them too: then a hash that was made of a random id does not count.
const ID = /(?<![\w-])[\w-]{16}\.[\w-]{24,}\.[\w-]{22,24}(?![\w-])|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|(?<=[A-Za-z][_-])[0-9a-f]{16}(?![0-9a-f])|(?<="|\\")[0-9a-f]{16}(?=\\?")|(?<=\bm1\.\d+\.)[0-9a-f]{40}|(?<="bodyCommit\\?":\\?")[0-9a-f]{24}/g;
const HASH = new RegExp(ID.source + '|(?<![0-9a-f])(?:[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32}|[0-9a-f]{16})(?![0-9a-f])', 'g');
function namer(random) {
  const names = new Map();
  return text => text.replace(random, id => { if (!names.has(id)) names.set(id, `#${names.size + 1}`); return names.get(id); });
}
// The record of a case as a list of rows in a fixed order: the turn itself, then what ran beside it, then the log. Log rows of reads that run
// at the same time come in any order, so between two requests they are sorted.
function settled(record, random = ID) {
  const lanes = new Map(); let part = 0;
  for (const row of record.rows) {
    if (row.lane === 'main' && row.kind === 'request') part++;
    const lane = row.lane === 'log' ? `log ${record.loose ? '' : String(part).padStart(4, '0')}` : row.lane;
    if (!lanes.has(lane)) lanes.set(lane, []);
    lanes.get(lane).push(row);
  }
  const name = namer(random), order = [...lanes.keys()].sort((a, b) => (b === 'main') - (a === 'main') || (a < b ? -1 : 1)), out = [];
  for (const lane of order) {
    const rows = lanes.get(lane);
    if (lane.startsWith('log')) { const key = row => row.text.replace(random, '#'); rows.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0); }
    for (const row of rows) out.push({ lane, kind: row.kind, text: name(row.text) });
  }
  return out;
}
// Where two texts part, with what stands around the place.
function parting(x, y) {
  let at = 0; while (at < x.length && x[at] === y[at]) at++;
  const from = Math.max(0, at - 120), around = text => (from ? '…' : '') + text.slice(from, at + 120);
  return { at, old: around(x), new: around(y) };
}
// The first difference between two records: which row, and the text around the place. null when they are equal. `body`: the first request that is
// another one, when the difference shows before it (in an estimate, say, that only tells a number).
function difference(a, b, loosely = false) {
  const old = settled(a, loosely ? HASH : ID), now = settled(b, loosely ? HASH : ID);
  for (let i = 0; i < Math.max(old.length, now.length); i++) {
    const x = old[i], y = now[i];
    if (x && y && x.lane === y.lane && x.kind === y.kind && x.text === y.text) continue;
    if (!x || !y || x.lane !== y.lane || x.kind !== y.kind) return { row: i, lane: (x || y).lane, kind: `${x ? x.kind : 'nothing'} -> ${y ? y.kind : 'nothing'}`, old: x ? x.text.slice(0, 240) : '', new: y ? y.text.slice(0, 240) : '' };
    const other = x.kind === 'body' ? -1 : old.findIndex((row, n) => n > i && row.lane === x.lane && row.kind === 'body' && now[n]?.kind === 'body' && now[n].text !== row.text);
    const requests = old.slice(0, i + 1).filter(r => r.lane === x.lane && r.kind === 'request').length;
    return { row: i, lane: x.lane, kind: x.kind, afterRequest: requests, ...parting(x.text, y.text), ...(other < 0 ? {} : { body: parting(old[other].text, now[other].text) }) };
  }
  return null;
}

// ----- running --------------------------------------------------------------------------------------------------------------------
function sourceOf(version) {
  if (fs.existsSync(version)) return fs.readFileSync(version, 'utf8');
  return cp.execFileSync('git', ['show', `${version}:${SERVER}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 27, windowsHide: true });
}
// The rules that belong to a version; null when it is a file with none beside it.
function rulesOf(version) {
  if (!fs.existsSync(version)) {
    const shown = cp.spawnSync('git', ['show', `${version}:${path.posix.dirname(SERVER)}/${RULES}`], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    return shown.status === 0 ? JSON.stringify(JSON.parse(shown.stdout)) : 'a commit without this file';
  }
  const file = path.join(path.dirname(version), RULES);
  return fs.existsSync(file) ? JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8'))) : null;
}
function rulesNotPlayed(old, next) {
  const here = rulesOf(path.join(ROOT, SERVER)), other = [old, next].filter(version => ![null, here].includes(rulesOf(version)));
  return other.length ? `NOT PLAYED: ${RULES} of ${other.join(' and ')} is not the one of this checkout, and both versions ran with the one here` : '';
}
// The versions run one after the other in a folder and on a port that are the same for both: a path counts in the estimates, and an address is
// part of several fingerprints.
async function record(world, source, seeds, { salt = 1, coverage } = {}) {
  const root = path.join(world.root, 'run'), server = path.join(world.root, 'server.txt'), out = path.join(world.root, `record-${++world.runs}.jsonl`), job = path.join(world.root, 'job.json');
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  fs.mkdirSync(root); fs.writeFileSync(server, source);
  fs.writeFileSync(job, JSON.stringify({ server, root, port: world.port, seeds, salt, out, coverage }));
  let said = '';
  const code = await new Promise((resolve, reject) => {
    const child = cp.spawn(process.execPath, [path.join(__dirname, 'lib', 'turn-recorder.js'), job], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { said = (said + part).slice(-4000); });
    child.on('error', reject); child.on('close', resolve);
  });
  if (code !== 0) throw new Error(`the recorder ended with ${code}:\n${said}`);
  return out;
}
function* rowsOf(file) {
  const fd = fs.openSync(file, 'r'), part = Buffer.alloc(1 << 20); let rest = [];
  try {
    for (let n; (n = fs.readSync(fd, part)) > 0;) {
      let from = 0;
      for (let at; (at = part.indexOf(10, from)) >= 0 && at < n; from = at + 1) { yield JSON.parse(Buffer.concat([...rest, part.subarray(from, at)]).toString('utf8')); rest = []; }
      rest.push(Buffer.from(part.subarray(from, n)));
    }
  } finally { fs.closeSync(fd); }
}
function compare(oldFile, newFile, { only, loosely = false } = {}) {
  const found = [], broke = [], now = rowsOf(newFile); let cases = 0, rows = 0, requests = 0;
  for (const a of rowsOf(oldFile)) {
    if (only && !only.has(a.seed)) continue;
    const b = now.next().value;
    if (!b || b.seed !== a.seed) throw new Error(`case ${a.seed} is missing in the second record`);
    cases++; rows += a.rows.length; requests += a.rows.filter(r => r.kind === 'request').length;
    const first = difference(a, b, loosely);
    if (first) found.push({ seed: a.seed, first, hashesOnly: !difference(a, b, true) });
    const sick = a.rows.find(r => r.kind === 'broken' || r.kind === 'result' && r.text.includes('did not end within'));
    if (sick) broke.push({ seed: a.seed, text: sick.text });
  }
  return { cases, rows, requests, found, broke };
}
const about = seed => aboutTurn(drawTurn(seed, path.join('work')));
const shown = ({ seed, first, hashesOnly }) => `${about(seed)}${hashesOnly ? '\n    ONLY IN HASHES: perhaps the new version draws its random ids in another order; look what the hash is made of' : ''}\n    ${first.lane}, ${first.kind}${first.afterRequest === undefined ? '' : `, after request ${first.afterRequest}`}\n    old: ${first.old}\n    new: ${first.new}${first.body ? `\n    and in the request\n    old: ${first.body.old}\n    new: ${first.body.new}` : ''}\n    again: --seed ${seed}`;

// Lines of runOpenAiTurn that no case has run. Ranges come from the outside in; the innermost one counts.
function linesNotRun(source, functions) {
  const from = source.indexOf('async function runOpenAiTurn('), to = source.indexOf('\n}', from) + 2, hits = new Uint8Array(source.length);
  const ranges = functions.flatMap(f => f.ranges).filter(r => r.endOffset > from && r.startOffset < to).sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
  for (const r of ranges) hits.fill(r.count ? 1 : 0, Math.max(from, r.startOffset), Math.min(to, r.endOffset));
  const missed = []; let line = 1, all = 0;
  for (let at = from; at < to;) {
    const end = source.indexOf('\n', at) < 0 ? to : source.indexOf('\n', at), text = source.slice(at, end);
    const code = !/^\s*(?:$|\/\/|\/\*|\*|[)}\];,]*\s*$)/.test(text);
    if (code) { all++; let ran = false; for (let i = at; i < end && !ran; i++) ran = hits[i] === 1 && /\S/.test(source[i]); if (!ran) missed.push({ line, text: text.trim() }); }
    at = end + 1; line++;
  }
  return { all, missed };
}

async function main(argv) {
  const value = (name, otherwise) => { const i = argv.indexOf('--' + name); return i < 0 ? otherwise : argv[i + 1]; }, has = name => argv.includes('--' + name);
  const known = new Set(['old', 'new', 'cases', 'first', 'seed', 'coverage', 'prove']);
  for (const word of argv.filter(a => a.startsWith('--'))) if (!known.has(word.slice(2))) throw new Error('unknown: ' + word);
  const one = Number(value('seed', 0)), first = Number(value('first', 1)), count = Number(value('cases', THEME_NAMES.length));
  if (![one, first, count].every(Number.isSafeInteger) || first < 1 || count < 1 || one < 0) throw new Error('--cases, --first and --seed want whole numbers from 1');
  const seeds = one ? [one] : Array.from({ length: count }, (_, i) => first + i);
  const old = value('old', 'HEAD'), oldSource = sourceOf(old), say = text => process.stdout.write(text + '\n');
  const world = { root: fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-diff-'))), port: await getFreePort(), runs: 0 };
  let failed = 0;
  try {
    const coverage = has('coverage') ? path.join(world.root, 'coverage.json') : undefined;
    const base = await record(world, oldSource, seeds, { coverage });
    const report = (name, result) => {
      say(`${name}: ${result.cases} cases, ${result.requests} requests, ${result.rows} rows compared, ${result.found.length} with a difference`);
      for (const row of result.found.slice(0, 5)) say('  ' + shown(row));
      if (result.found.length > 5) say(`  and in the cases ${result.found.slice(5).map(r => r.seed).join(', ')}`);
      for (const row of result.broke) { say(`  the script itself does not run: ${about(row.seed)}\n    ${row.text.slice(0, 600)}`); failed++; }
    };
    if (has('prove')) {
      const same = compare(base, await record(world, oldSource, seeds));
      report(`${old} against itself`, same); failed += same.found.length;
      // The broken versions play only a few cases, and --seed plays one: a case may not depend on those before it. Only the steward may, who
      // sees the threads of the others.
      const part = seeds.filter((seed, i) => i % 2 && themeOf(seed) !== 'steward');
      if (part.length) { const apart = compare(base, await record(world, oldSource, part), { only: new Set(part) }); report(`${old} against itself, without every other case`, apart); failed += apart.found.length; }
      const few = seeds.slice(0, 5), salted = compare(base, await record(world, oldSource, few, { salt: 2 }), { only: new Set(few), loosely: true });
      report(`${old} against itself, with other random ids`, salted); failed += salted.found.length;
      for (const bad of BROKEN) {
        const hinted = seeds.filter(seed => bad.themes.includes(themeOf(seed)));
        if (!hinted.length) { say(`NOT TRIED ${bad.id}: no case here has the theme "${bad.themes.join('" or "')}"`); failed++; continue; }
        const { found } = compare(base, await record(world, broken(oldSource, bad), hinted), { only: new Set(hinted) });
        if (!found.length) failed++;
        say(`${found.length ? 'found' : 'NOT FOUND'} ${bad.id}: ${bad.what}${found.length ? `\n  in ${found.length} of ${hinted.length} cases; ${shown(found[0])}` : ` (cases ${hinted.join(', ')})`}`);
      }
      say(failed ? `NOT PROVED (${failed})` : `PROVED: no false alarm in ${same.cases} cases, ${BROKEN.length} of ${BROKEN.length} broken versions found`);
    } else {
      const next = value('new', path.join(ROOT, SERVER)), result = compare(base, await record(world, sourceOf(next), seeds));
      report(`${old} against ${path.relative(ROOT, next) || next}`, result); failed += result.found.length;
      const rules = rulesNotPlayed(old, next); if (rules) { say(rules); failed++; }
      say(failed ? 'DIFFERENT' : 'EQUAL');
    }
    if (coverage) {
      const { all, missed } = linesNotRun(oldSource, JSON.parse(fs.readFileSync(coverage, 'utf8')));
      say(`runOpenAiTurn: ${all - missed.length} of ${all} lines ran. Not held by these cases (line within the function):`);
      for (const row of missed) say(`  ${String(row.line).padStart(5)}  ${row.text.slice(0, 150)}`);
    }
  } finally { await fs.promises.rm(world.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {}); }
  return failed ? 1 : 0;
}

module.exports = { rulesNotPlayed, difference, settled, linesNotRun, record, compare, sourceOf };
if (require.main === module) main(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(error.message || error); process.exitCode = 2; });
