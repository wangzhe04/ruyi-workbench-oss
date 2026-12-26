'use strict';
// Reading on in the background (13bs, 3.4). One search reads documents for some seconds; in a folder with hundreds of them most stayed
// unread, and an answer in them was not found. Now the rest is read afterwards, into the same memory.
//   - only while nothing else is at work: no turn, no team run, no backup; what begins stops it at once, and what was read is kept;
//   - only what the thread may read now, only in the folder that it searched, nothing under privacy protection, no file that is only in the cloud;
//   - not when the computer is busy, not more than there is room for, no file that hangs holds up the others;
//   - after a restart it goes on when a thread is opened that searched documents before.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ahead-')), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true });
const python = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean).map(exe => { const r = cp.spawnSync(exe, ['-I', '-B', '-c', 'import zipfile, sys; print(sys.executable)'], { windowsHide: true, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : ''; }).find(Boolean);
if (python) process.env.RUYI_BUNDLED_PYTHON = python;
// A search here has no time for documents at all: everything that is found was read in the background.
const { zipWrite } = require('../lib/zip-write');
const app = require('../lib/server-internals').loadServerInternals(['DocumentReading', 'DocumentReadingHooks', 'FileVisualIo', 'PrivacyGateway', 'WorkDataMaintenanceHooks', 'ServerOwnership', 'toolCall', 'createSession', 'saveSession', 'readConfig', 'writeConfig', 'killAllMcpClients'],
  { withEval: true, transform: source => { const from = 'const SEARCH_DOCUMENTS_SECONDS = 12;'; assert.equal(source.split(from).length, 2); return source.replace(from, 'const SEARCH_DOCUMENTS_SECONDS = 0;').replace('matches.length ? 5 : known >= 60 ? 4 :', 'matches.length ? 0 : known >= 60 ? 0 :'); } });
after(() => { try { app.DocumentReadingHooks.stop?.(); app.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch {} });

const MB = 1024 * 1024, soon = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await soon(20)) if (await what()) return true; return false; };
// A computer without files: `files` = name -> size or { size, blocks, pages, slow, hangs, code }.
function reader(files, more = {}) {
  const calls = [], log = [], state = { quiet: true, sealed: false, full: false, calm: true, folder: 'F' }; let ticks = 0, idle = 0;
  const at = file => { const f = files[file]; return f === undefined ? null : typeof f === 'object' ? f : { size: f }; };
  const pages = new Map();
  const reading = app.DocumentReading.create({
    quiet: () => state.quiet, sealed: () => state.sealed, full: () => state.full, allowed: async () => state.folder, processors: () => { ticks += 1; idle += state.calm ? 1 : 0; return { idle, all: ticks }; }, waits: { watch: 2, turn: 2, look: 1, busy: 2, held: 800 }, log: row => log.push(row),
    lastSearch: app.DocumentReading.host.lastSearch, list: async () => Object.keys(files),
    stat: async file => { const f = at(file); if (!f) throw Error('gone'); return { isFile: () => true, size: BigInt(f.size), blocks: BigInt(f.blocks ?? 8), mtimeNs: 1n }; },
    async read(list, seconds, signal) {
      const got = new Map(); calls.push({ list, seconds, got });
      for (const file of list) {
        const f = at(file); if (!f) { got.set(file, { gone: true }); continue; } await soon(f.ms || 0);
        if (signal.aborted || f.hangs) return got;
        if (f.slow && seconds < f.slow) { got.set(file, { partial: true }); continue; }
        if (f.pages) { const next = (pages.get(file) || 1) + 10; pages.set(file, next); got.set(file, next > f.pages ? { shared: 1 } : { shared: 1, partial: true, nextPage: next }); if (next <= f.pages) return got; continue; }
        got.set(file, f.code ? { code: f.code } : { shared: 1 });
      }
      return got;
    }, ...more });
  const read = () => [...new Set(calls.flatMap(call => [...call.got.keys()]))];
  return { reading, calls, log, state, read, want: (list = Object.keys(files), folder = 'F') => reading.want({ root: 'R', folder, sessionId: 's', files: list }) };
}

test('everything that a search left is read, the small files first, and one that hangs or is slow gets time for itself', async () => {
  const r = reader({ big: 9 * MB, small: 10, hangs: { size: 20, hangs: true }, book: { size: 30, slow: 60 }, long: { size: 40, pages: 35 }, locked: { size: 50, code: 'document_encrypted' } });
  r.want(); await r.reading.settled();
  assert.deepEqual(r.calls[0].list, ['small', 'hangs', 'book', 'long', 'locked', 'big']); assert.deepEqual(r.read().sort(), ['big', 'book', 'locked', 'long', 'small']);
  assert.deepEqual(r.calls.filter(call => call.seconds === 60).map(call => call.list), [['hangs'], ['book']]); assert.equal(r.log.length, 1); assert.equal(r.log[0].end, 'done'); assert.equal(r.log[0].files, 5);
  assert.ok(!JSON.stringify(r.log).includes('small'), 'no names in the log');
  // The next search leaves the one that never gave anything: it does not cost another minute each time.
  const before = r.calls.length; r.want(['hangs']); await r.reading.settled(); assert.equal(r.calls.length, before);
});

test('nothing is read while a turn runs; one that begins stops it at once, and it goes on afterwards', async () => {
  const files = Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['f' + i, { size: 100 + i, ms: 5 }])), r = reader(files);
  r.state.quiet = false; r.want(); await soon(60); assert.equal(r.calls.length, 0);
  r.state.quiet = true; assert.ok(await until(() => r.calls.length === 1)); await soon(40); r.state.quiet = false; await soon(60);
  const first = r.calls[0].got.size; assert.ok(first > 0 && first < 40, first + ' read'); assert.equal(r.calls.length, 1); assert.equal(r.reading.state().reading, false);
  r.state.quiet = true; await r.reading.settled(); assert.equal(r.read().length, 40); assert.equal(r.calls[1].list.length, 40 - first, 'what was read is not read again');
});

test('a busy computer, no permission, privacy protection, no room and the end of the program', async () => {
  const busy = reader({ a: 1 }); busy.state.calm = false; busy.want(); await soon(40); assert.equal(busy.calls.length, 0); busy.state.calm = true; await busy.reading.settled(); assert.deepEqual(busy.read(), ['a']);
  const denied = reader({ a: 1 }); denied.state.folder = null; denied.want(); await denied.reading.settled(); assert.equal(denied.calls.length, 0); assert.equal(denied.log[0].end, 'not allowed');
  const moved = reader({ a: 1 }); moved.state.folder = 'another folder now'; moved.want(); await moved.reading.settled(); assert.equal(moved.calls.length, 0);
  const sealed = reader({ a: 1 }); sealed.state.quiet = false; sealed.want(); sealed.state.sealed = true; await sealed.reading.settled(); assert.equal(sealed.calls.length, 0); sealed.want(); assert.deepEqual(sealed.reading.state().folders, []);
  const full = reader({ a: 1 }); full.state.full = true; full.want(); await full.reading.settled(); assert.equal(full.calls.length, 0); assert.equal(full.log[0].end, 'full');
  const end = reader({ a: { size: 1, ms: 50 }, b: 2 }); end.want(); await until(() => end.calls.length); end.reading.stop(); await end.reading.settled(); assert.deepEqual(end.read(), []); end.want(); assert.equal(end.calls.length, 1);
});

test('a file that is only in the cloud is not fetched, a gone one is no trouble, and there is a limit for each folder', async () => {
  const r = reader({ here: 5000, tiny: { size: 300, blocks: 0 }, cloud: { size: 5000, blocks: 0 } }); r.want(['here', 'cloud', 'tiny', 'gone']); await r.reading.settled(); assert.deepEqual(r.read(), ['tiny', 'here']);
  const much = reader(Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['v' + i, 50 * MB]))); much.want(); await much.reading.settled();
  assert.equal(much.log[0].end, 'enough'); assert.ok(much.read().length >= 38 && much.read().length <= 44, much.read().length + ' of 50 MB'); assert.ok(much.calls.every(call => call.list.length <= 4));
  const none = reader({ a: 1, b: 2 }, { read: async list => { none.calls.push(1); return Object.assign(new Map(list.map(file => [file, { code: 'reader_unavailable' }])), { noReader: true }); } }); none.want(); await none.reading.settled(); assert.equal(none.calls.length, 1); assert.equal(none.log[0].end, 'no reader');
  const noPdf = reader({ 'a.pdf': { size: 1, code: 'reader_unavailable' }, 'b.docx': 2 }); noPdf.want(['a.pdf']); await noPdf.reading.settled(); assert.equal(noPdf.log[0].end, 'done', 'only the part for PDF is missing');
});

test('what an earlier search of the same folder left is read, too', async () => {
  const files = Object.fromEntries(Array.from({ length: 20 }, (_, i) => ['f' + i, { size: 10 + i, ms: 4 }])), r = reader(files), all = Object.keys(files);
  r.state.quiet = false; r.want(all.slice(0, 15)); r.want(['f17']); r.state.quiet = true; await r.reading.settled(); assert.deepEqual(r.read().sort(), [...all.slice(0, 15), 'f17'].sort());
  // Also when the first part is being read just now, and when a thread was only opened so far.
  const s = reader(files); s.want(all); assert.ok(await until(() => s.calls.length)); s.want(['f19']); await s.reading.settled(); assert.equal(s.read().length, 20);
  const o = reader(files); o.state.quiet = false; o.reading.opened({ id: 'x', messages: [{ toolCalls: [call('file_search', 'R', { documentsSearched: 1 })] }] }); o.want(['f3']); o.state.quiet = true; await o.reading.settled(); assert.equal(o.read().length, 20);
});

test('files that went away cost nothing, one that was held for a moment and a long one that was interrupted are read later', async () => {
  const files = Object.fromEntries(Array.from({ length: 900 }, (_, i) => ['f' + i, 100 + i])), r = reader(files); r.state.quiet = false; r.want(); await soon(10);
  r.state.quiet = true; assert.ok(await until(() => r.calls.length === 1)); for (const name in files) delete files[name]; await r.reading.settled(); assert.ok(r.calls.length <= 4, r.calls.length + ' rounds for 900 files that are away');
  let free = false;
  const h = reader({ b: 2 }, { read: async list => { h.calls.push(list); return new Map(list.map(file => [file, free ? { shared: 1 } : { code: 'document_invalid', partial: true }])); } });
  // It is asked for once and then left alone for some minutes: a longer time would not help.
  h.want(); await h.reading.settled(); h.want(); await h.reading.settled(); assert.equal(h.calls.length, 1); assert.equal(h.log.length, 0); free = true; await soon(850); h.want(); await h.reading.settled(); assert.equal(h.log.at(-1).files, 1);
  // A turn begins each time before the next pages of a long PDF are there.
  const long = reader({ pdf: { size: 9, pages: 100, ms: 15 } }); long.want();
  for (let i = 0; i < 6; i += 1) { const n = long.calls.length; assert.ok(await until(() => long.calls.length > n)); long.state.quiet = false; await soon(30); long.state.quiet = true; }
  await long.reading.settled(); assert.equal(long.log.at(-1).end, 'done'); assert.equal(long.log.at(-1).files, 1);
});

test('nothing of the turn that asks lives on, and little free memory stops it', async () => {
  const { AsyncLocalStorage } = require('node:async_hooks'), turn = new AsyncLocalStorage(), seen = []; let r = null;
  r = reader({ a: 1 }, { allowed: async () => { seen.push(turn.getStore()); return 'F'; } }); turn.run('a turn', () => r.want()); await r.reading.settled(); assert.deepEqual([...new Set(seen)], [undefined]);
  const real = os.freemem; os.freemem = () => 500 * MB; const poor = reader({ a: 1 }); try { poor.want(); await soon(40); assert.equal(poor.calls.length, 0); } finally { os.freemem = real; } await poor.reading.settled(); assert.equal(poor.calls.length, 1);
  // A turn that begins while it is looked whether the computer is free: the folder is not even asked for.
  let n = 0, asked = 0; const begins = reader({ a: 1 }, { allowed: async () => { asked += 1; return 'F'; }, processors: () => { n += 1; if (n === 2) begins.state.quiet = false; return { idle: n, all: n }; } });
  begins.want(); await soon(40); assert.equal(asked, 0); begins.state.quiet = true; await begins.reading.settled(); assert.equal(begins.calls.length, 1);
  // An error where nobody expects one ends the reading, it does not go round and round.
  let looked = 0; const wrong = reader({ a: 1 }, { processors: () => { looked += 1; throw Error('no'); } }); wrong.want(); await wrong.reading.settled(); assert.equal(looked, 1); assert.deepEqual(wrong.reading.state().folders, []);
  // A question that fails means no, and never ends the program.
  const odd = reader({ a: 1 }, { quiet: () => { if (bad) throw Error('not now'); return true; } }); let bad = true; odd.want(); await soon(30); assert.equal(odd.calls.length, 0); bad = false; await odd.reading.settled(); assert.equal(odd.calls.length, 1);
});

test('of three folders the newest is read first, a fourth pushes out the oldest', async () => {
  const seen = [], r = reader({ a: 1, b: 1, c: 1, d: 1 }, { allowed: async job => { seen.push(job.root); return 'F'; } }); r.state.quiet = false;
  for (const name of ['a', 'b', 'c', 'd', 'b']) r.reading.want({ root: name, folder: 'F', sessionId: 's', files: [name] });
  assert.deepEqual(r.reading.state().folders.map(row => row.root), ['b', 'd', 'c']); r.state.quiet = true; await r.reading.settled(); assert.deepEqual([...new Set(seen)], ['b', 'd', 'c']);
});

test('a file that got no time from a busy computer is not given up', async () => {
  // Calm when it is asked, busy as soon as something is read: nothing comes back, three times.
  let n = 0, busy = true; const r = reader({ a: 1, b: 2 }, { processors: () => { n += 1; return { idle: busy && n % 4 === 0 ? 0 : n * 1000, all: n * 1000 }; }, read: async (list, seconds) => { tries.push([list.length, seconds]); if (tries.length === 3) busy = false; return new Map(tries.length > 3 ? list.map(file => [file, { shared: 1 }]) : []); } }), tries = [];
  r.want(); await r.reading.settled(); assert.deepEqual(tries.slice(0, 3), [[2, 20], [2, 20], [2, 20]]); assert.equal(r.log[0].files, 2);
});

const call = (name, root, extra) => ({ name, input: { root, pattern: 'x' }, result: { ok: true, root, matches: [], ...extra } });
test('a thread that is opened again goes on where it last searched documents', async () => {
  const last = messages => app.DocumentReading.host.lastSearch({ messages })?.root, docs = { documentsSearched: 3 };
  assert.equal(last([{ toolCalls: [call('file_search', 'A', docs), call('file_search', 'B', { documentsNotSearchedCount: 9 }), call('file_search', 'C', {})] }, { role: 'user' }]), 'B');
  const text = call('mcp__win-claude-workbench__file_search', 'D', docs); text.result = [{ type: 'text', text: JSON.stringify(text.result) }]; assert.equal(last([{ toolCalls: [text] }]), 'D');
  assert.equal(last([{ toolCalls: [{ ...call('tool_invoke_read', 'E', docs), result: JSON.stringify(call('x', 'E', docs).result) }] }]), 'E');
  for (const other of [call('web_fetch', 'F', docs), { ...call('file_search', 'G', docs), result: { ok: false, root: 'G', ...docs } }, { ...call('file_search', 'H', docs), result: '{"documentsSearched":3' }]) assert.equal(last([{ toolCalls: [other] }]), undefined);
  const r = reader({ a: 1, b: 2 }), session = { id: 's1', messages: [{ toolCalls: [call('file_search', 'A', docs)] }] };
  r.reading.opened(session); await r.reading.settled(); assert.deepEqual(r.read(), ['a', 'b']); r.reading.opened(session); await r.reading.settled(); assert.equal(r.calls.length, 1, 'once');
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const word = text => zipWrite([{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`, 'utf8') }]);
test('in the program itself: a search finds nothing, a little later the same one finds it', { skip: python ? false : 'no Python' }, async () => {
  const ws = path.join(root, 'works'), other = path.join(root, 'elsewhere'); fs.mkdirSync(ws); fs.mkdirSync(other); for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(ws, `scan ${i}.docx`), word('违约金 ' + i)); fs.writeFileSync(path.join(other, 'x.docx'), word('违约金'));
  const session = await app.createSession({ cwd: ws }), ctx = where => ({ session: { ...session, cwd: where }, sessionId: session.id, workingDir: where, turnSeq: 1, config: {} });
  const search = (where = ws) => app.toolCall('file_search', { pattern: '违约金' }, ctx(where)), hits = async where => (await search(where)).matches.length;
  assert.equal(await hits(), 0); await soon(300); assert.equal(await hits(), 0, 'a program that is no server reads nothing ahead');
  app.DocumentReadingHooks.start({ processors: () => ({ idle: Date.now(), all: Date.now() }) }); const state = () => app.DocumentReadingHooks.state();
  app.__eval("activeChildren.set('another-thread', {})"); const first = await search(); assert.equal(first.documentsNotSearchedCount, 5); await soon(1500); assert.equal(state().folders[0].left, null, 'not even listed while a turn runs');
  assert.equal(app.DocumentReading.host.quiet(), false); app.__eval("activeChildren.delete('another-thread')"); assert.ok(await until(() => !state().folders.length, 60000), JSON.stringify(state())); const found = await search(); assert.equal(found.matches.length, 5); assert.equal(found.documentsNotSearchedCount, undefined);
  // The folder was allowed for that search; the thread itself does not work there, so nothing is read when nobody asks.
  assert.equal(await hits(other), 0); assert.ok(await until(() => !state().folders.length, 60000)); assert.equal(await hits(other), 0);
});

test('at work means: turns, team runs, the scheduler, the steward, outside programs, a backup or a move', () => {
  const { host } = app.DocumentReading, hooks = app.WorkDataMaintenanceHooks, moves = app.ServerOwnership.Hooks, before = { status: hooks.status, accepting: hooks.accepting, dataMoves: moves.dataMoves };
  const look = (busy, more = {}) => { hooks.status = () => ({ phase: 'open', busy, ...more }); return host.quiet(); };
  try {
    assert.equal(host.quiet(), true); assert.equal(look({ turns: 0, shells: 3, index: 1 }), true);
    for (const kind of ['turns', 'agentRuns', 'scheduler', 'steward', 'consumers', 'internalMcp']) assert.equal(look({ [kind]: 1 }), false, kind);
    assert.equal(look({}, { phase: 'waiting' }), false); hooks.accepting = () => false; assert.equal(look({}), false); hooks.accepting = before.accepting; moves.dataMoves = () => true; assert.equal(look({}), false); moves.dataMoves = () => false; assert.equal(look({}), true);
  } finally { Object.assign(hooks, { status: before.status, accepting: before.accepting }); moves.dataMoves = before.dataMoves; }
});

test('under privacy protection nothing is read and nothing stays', { skip: python ? false : 'no Python' }, async () => {
  const { host } = app.DocumentReading, config = { ...await app.readConfig(), credentialEncryptionV1: true }, set = privacyModeV1 => app.PrivacyGateway.configure({ ...config, privacyModeV1 });
  const ws = path.join(root, 'private'); fs.mkdirSync(ws); for (let i = 0; i < 3; i += 1) fs.writeFileSync(path.join(ws, i + '.docx'), word('geheim ' + i));
  const session = await app.createSession({ cwd: ws }), files = fs.readdirSync(ws).map(name => path.join(ws, name)), job = { root: ws, folder: ws, sessionId: session.id, files }; let read = 0;
  app.DocumentReadingHooks.start({ processors: () => ({ idle: Date.now(), all: Date.now() }), waits: { watch: 10, turn: 10, look: 10, busy: 10 }, read: async (...args) => { read += 1; return host.read(...args); } });
  const { want, opened, state } = app.DocumentReadingHooks;
  try {
    set('basic'); assert.equal(host.sealed(), true); want(job); assert.equal(state().folders.length, 0);
    opened({ id: session.id, messages: [{ toolCalls: [call('file_search', ws, { documentsSearched: 3 })] }] }); assert.equal(state().folders.length, 0);
    set('off'); app.__eval("activeChildren.set('t', {})"); want(job); set('strict'); app.__eval("activeChildren.delete('t')"); assert.ok(await until(() => !state().folders.length)); assert.equal(read, 0);
    set('off'); want(job); assert.ok(await until(() => !state().folders.length)); assert.ok(read > 0);
  } finally { set('off'); app.__eval("activeChildren.delete('t')"); }
});

test('what is read is asked once more: the settings of the thread, private folders, other names of private files', { skip: python ? false : 'no Python' }, async () => {
  const { host } = app.DocumentReading, ws = path.join(root, 'asked'), outside = path.join(root, 'outside'); for (const dir of [ws, outside]) fs.mkdirSync(dir); fs.writeFileSync(path.join(ws, 'a.docx'), word('a'));
  const config = await app.readConfig(), provider = (id, baseUrl) => ({ id, label: id, type: 'openai-compat', baseUrl, apiKey: 'k', model: 'm', models: [{ id: 'm' }] });
  await app.writeConfig({ ...config, providers: [provider('here', 'http://127.0.0.1:9'), provider('far', 'https://far.example')], activeProvider: 'here' });
  const session = await app.createSession({ cwd: ws }), asked = (where, id = session.id) => host.allowed({ root: where, sessionId: id });
  assert.equal(await asked(ws), fs.realpathSync.native(ws)); assert.equal(await asked(outside), outside, 'a model on this computer may read outside');
  session.engineRoute = { engine: 'openai', providerId: 'far', model: 'm' }; await app.saveSession(session); assert.equal(await asked(outside), null, 'the model of the thread counts, not that of the settings'); assert.equal(await asked(ws), fs.realpathSync.native(ws));
  assert.equal(await asked(ws, 'sess_not_there'), null); assert.equal(await asked(path.join(data, 'sessions')), null); fs.renameSync(ws, ws + '2'); assert.equal(await asked(ws), null, 'the folder is away'); fs.renameSync(ws + '2', ws);
  const secret = path.join(data, 'config.json'), alias = path.join(ws, 'alias.docx'), part = path.join(data + '-components', 'voice', 'x.docx'); fs.linkSync(secret, alias); fs.mkdirSync(path.dirname(part), { recursive: true }); fs.writeFileSync(part, word('geheim'));
  app.__eval('globalThis.__made = madeForProject; madeForProject = async () => true'); try { assert.equal(await asked(path.dirname(part)), null, 'works of a component are shown to their project, but not read ahead'); } finally { app.__eval('madeForProject = globalThis.__made'); }
  const seen = [], priority = [], real = { execFile: cp.execFile, setPriority: os.setPriority }; cp.execFile = (exe, args, ...rest) => { seen.push(args.join(' ')); return real.execFile(exe, args, ...rest); }; os.setPriority = (pid, n) => { priority.push(n); return real.setPriority(pid, n); };
  let got; try { got = await host.read([path.join(ws, 'a.docx'), alias, part, path.join(ws, 'away.docx')], 20, new AbortController().signal, root); } finally { Object.assign(cp, { execFile: real.execFile }); os.setPriority = real.setPriority; }
  assert.ok(got.get(path.join(ws, 'a.docx')).shared); for (const file of [alias, part, path.join(ws, 'away.docx')]) assert.deepEqual(got.get(file), { gone: true }, file);
  // Protection is switched on after the last look at it and before the reading begins.
  const asks = app.PrivacyGateway.configure, all = await app.readConfig(), late = host.read([path.join(ws, 'a.docx')], 20, new AbortController().signal, root); asks({ ...all, credentialEncryptionV1: true, privacyModeV1: 'basic' }); try { assert.equal((await late).size, 0); } finally { asks({ ...all, privacyModeV1: 'off' }); }
  assert.match(seen[0], /"background":true/); assert.deepEqual(priority, [19]);
});

test('a python.exe that lies in the folder of the thread is not started', { skip: python && process.platform === 'win32' ? false : 'Windows only' }, async () => {
  const { host } = app.DocumentReading, ws = path.join(root, 'planted'), real = cp.execFile, started = [], before = { PATH: process.env.PATH, own: process.env.RUYI_BUNDLED_PYTHON }; fs.mkdirSync(ws); fs.writeFileSync(path.join(ws, 'a.docx'), word('x')); fs.writeFileSync(path.join(ws, 'python.exe'), 'not the real one');
  const session = await app.createSession({ cwd: ws }), job = { root: ws, sessionId: session.id }, folder = await host.allowed(job);
  delete process.env.RUYI_BUNDLED_PYTHON; process.env.PATH = [ws, path.dirname(python), before.PATH].join(path.delimiter); cp.execFile = (exe, ...rest) => { started.push(exe); return real(exe, ...rest); };
  try { assert.ok((await host.read([path.join(ws, 'a.docx')], 20, new AbortController().signal, folder, job)).get(path.join(ws, 'a.docx')).shared); } finally { cp.execFile = real; process.env.PATH = before.PATH; process.env.RUYI_BUNDLED_PYTHON = before.own; }
  assert.ok(started.length && started.every(exe => path.isAbsolute(exe) && !exe.startsWith(ws)), started.join(' '));
});

test('a path longer than Windows usually allows, and a long PDF that is held half way', { skip: python ? false : 'no Python' }, async () => {
  const { host } = app.DocumentReading, deep = path.join(root, 'deep', ...Array.from({ length: 8 }, () => 'x'.repeat(40))); fs.mkdirSync(deep, { recursive: true }); const file = path.join(deep, 'a.docx'); fs.writeFileSync(file, word('weit unten')); assert.ok(file.length > 300);
  assert.ok((await host.read([file], 20, new AbortController().signal, root)).get(file).shared);
  const found = await app.FileVisualIo.documentTexts([file], path.join(__dirname, '..', '..', 'ruyi-workbench', 'resources', 'native-file-read.py'), undefined, 20); assert.ok(found.get(file).shared, 'also in the search itself');
  // Pages 1 to 10 are kept; then the file cannot be opened. The answer says so, and what was kept stays.
  const real = cp.execFile, long = path.join(root, 'long.pdf'); fs.writeFileSync(long, 'x'.repeat(5000)); let reply = { path: long, text: '## Page 1\nhallo', partial: true, nextPage: 11 };
  cp.execFile = (exe, args, options, done) => { setImmediate(() => done(null, JSON.stringify(reply) + '\n')); return { pid: 0, stdin: { on() {}, end() {} } }; };
  try {
    assert.equal((await host.read([long], 20, new AbortController().signal, root)).get(long).nextPage, 11);
    reply = { path: long, code: 'document_invalid', partial: true }; assert.equal((await host.read([long], 20, new AbortController().signal, root)).get(long).code, 'document_invalid');
    reply = { path: long, text: '## Page 11\nwelt' }; const row = (await host.read([long], 20, new AbortController().signal, root)).get(long); assert.match(app.FileVisualIo.textOf(row), /hallo[\s\S]*welt/); assert.equal(row.partial, undefined);
  } finally { cp.execFile = real; }
});

test('a file in the background is free for others, and one in the cloud stays there', { skip: python && process.platform === 'win32' ? false : 'Windows only' }, async () => {
  const ws = path.join(root, 'cloud'), file = path.join(ws, 'a.docx'), online = path.join(ws, 'online.docx'); fs.mkdirSync(ws); fs.writeFileSync(file, word('x')); fs.writeFileSync(online, word('y')); cp.execFileSync('attrib', ['+o', online], { windowsHide: true });
  const got = await app.DocumentReading.host.read([file, online], 20, new AbortController().signal, ws); assert.ok(got.get(file).shared); assert.equal(got.get(online).code, 'only_in_the_cloud');
  // The reader is stopped while it has the file open: it can be renamed all the same.
  const helper = path.join(__dirname, '..', '..', 'ruyi-workbench', 'resources', 'native-file-read.py'), look = "import sys, os, runpy, builtins, io\nreal = os.open\nsrc = open(sys.argv[1], encoding='utf-8').read().split(\"if sys.argv[1:2] == ['--search']\")[0]\nspace = {'__name__': 'x'}\nexec(compile(src, 'reader', 'exec'), space)\nimport msvcrt\nopened = msvcrt.open_osfhandle\ndef wait(*args):\n    print('open', flush=True); sys.stdin.readline(); return opened(*args)\nmsvcrt.open_osfhandle = wait\nprint(len(space['whole_file'](sys.argv[2])), flush=True)";
  const child = cp.spawn(python, ['-I', '-B', '-X', 'utf8', '-c', look, helper, file], { windowsHide: true }); let out = ''; child.stdout.on('data', part => { out += part; }); child.stderr.on('data', part => { out += part; });
  assert.ok(await until(() => out.includes('open')), out); const size = fs.statSync(file).size; fs.renameSync(file, file + '.old'); fs.writeFileSync(file, 'new'); child.stdin.end('\n'); await new Promise(resolve => child.once('close', resolve)); assert.ok(out.includes(String(size)), out);
});

test('text that is in use is never pushed out by reading ahead', async () => {
  const keep = `(size, used, ahead) => { const before = Date.now, row = { shared: new Uint8Array(new SharedArrayBuffer(size)) }; Date.now = () => before() - used; try { rememberText('k' + Math.random(), row, ahead); } finally { Date.now = before; } return () => [...textCache.values()].includes(row); }`;
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '11c-file-visual-io.js'), 'utf8').replace('return Object.freeze({ kind,', `return Object.freeze({ keepForTest: ${keep}, kind,`);
  const io = new Function('require', 'programToStart', source + '; return FileVisualIo;')(require, app.__eval('programToStart')), hour = 3600000;
  for (let i = 0; i < 4; i += 1) io.keepForTest(20 * MB, i < 2 ? hour : 0);
  assert.equal(io.roomAhead(), true); assert.equal(io.roomAhead(30 * MB), true, 'old text may go'); assert.equal(io.roomAhead(60 * MB), false, 'but not what was used a moment ago');
  io.keepForTest(35 * MB, 0); assert.equal(io.roomAhead(20 * MB), true); io.keepForTest(20 * MB, 0); assert.equal(io.roomAhead(), false);
  // The other way round: a search pushes out what nobody asked for first, not what an earlier one used.
  io.forgetTexts(); const used = io.keepForTest(40 * MB, 600000, false), ahead = io.keepForTest(40 * MB, 0, true), next = io.keepForTest(30 * MB, 0, false); assert.deepEqual([used(), ahead(), next()], [true, false, true]);
  // And reading ahead takes only what is old, also from itself.
  io.forgetTexts(); const old = io.keepForTest(40 * MB, hour, false), mine = io.keepForTest(40 * MB, 0, true), more = io.keepForTest(30 * MB, 0, true); assert.deepEqual([old(), mine(), more()], [false, true, true]);
  if (!python) return;
  io.forgetTexts(); io.keepForTest(96 * MB - 300, 0, false); const file = path.join(root, 'full.docx'); fs.writeFileSync(file, word('x')); const helper = path.join(__dirname, '..', '..', 'ruyi-workbench', 'resources', 'native-file-read.py');
  const got = await io.documentTexts([file], helper, undefined, 20, undefined, null, true); assert.equal(got.full, true); assert.equal(got.size, 0);
});
