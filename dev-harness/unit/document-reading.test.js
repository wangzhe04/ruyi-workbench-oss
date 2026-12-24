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
const app = require('../lib/server-internals').loadServerInternals(['DocumentReading', 'DocumentReadingHooks', 'FileVisualIo', 'toolCall', 'zipWrite', 'createSession', 'saveSession', 'readConfig', 'writeConfig', 'killAllMcpClients'],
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
    quiet: () => state.quiet, sealed: () => state.sealed, full: () => state.full, allowed: async () => state.folder, processors: () => { ticks += 1; idle += state.calm ? 1 : 0; return { idle, all: ticks }; }, waits: { watch: 2, turn: 2, look: 1, busy: 2 }, log: row => log.push(row),
    lastSearch: app.DocumentReading.lastSearch, list: async () => Object.keys(files),
    stat: async file => { const f = at(file); if (!f) throw Error('gone'); return { isFile: () => true, size: BigInt(f.size), blocks: BigInt(f.blocks ?? 8), mtimeNs: 1n }; },
    async read(list, seconds, signal) {
      const got = new Map(); calls.push({ list, seconds, got });
      for (const file of list) {
        const f = at(file); await soon(f.ms || 0);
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
  const none = reader({ a: 1, b: 2 }, { read: async list => { none.calls.push(1); return new Map(list.map(file => [file, { code: 'reader_unavailable' }])); } }); none.want(); await none.reading.settled(); assert.equal(none.calls.length, 1); assert.equal(none.log[0].end, 'no reader');
  const noPdf = reader({ 'a.pdf': { size: 1, code: 'reader_unavailable' }, 'b.docx': 2 }); noPdf.want(); await noPdf.reading.settled(); assert.equal(noPdf.log[0].end, 'done'); assert.equal(noPdf.log[0].files, 2, 'only the part for PDF is missing');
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
  const last = messages => app.DocumentReading.lastSearch({ messages })?.root, docs = { documentsSearched: 3 };
  assert.equal(last([{ toolCalls: [call('file_search', 'A', docs), call('file_search', 'B', { documentsNotSearchedCount: 9 }), call('file_search', 'C', {})] }, { role: 'user' }]), 'B');
  const text = call('mcp__win-claude-workbench__file_search', 'D', docs); text.result = [{ type: 'text', text: JSON.stringify(text.result) }]; assert.equal(last([{ toolCalls: [text] }]), 'D');
  assert.equal(last([{ toolCalls: [{ ...call('tool_invoke_read', 'E', docs), result: JSON.stringify(call('x', 'E', docs).result) }] }]), 'E');
  for (const other of [call('web_fetch', 'F', docs), { ...call('file_search', 'G', docs), result: { ok: false, root: 'G', ...docs } }, { ...call('file_search', 'H', docs), result: '{"documentsSearched":3' }]) assert.equal(last([{ toolCalls: [other] }]), undefined);
  const r = reader({ a: 1, b: 2 }), session = { id: 's1', messages: [{ toolCalls: [call('file_search', 'A', docs)] }] };
  r.reading.opened(session); await r.reading.settled(); assert.deepEqual(r.read(), ['a', 'b']); r.reading.opened(session); await r.reading.settled(); assert.equal(r.calls.length, 1, 'once');
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const word = text => app.zipWrite([{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`, 'utf8') }]);
test('in the program itself: a search finds nothing, a little later the same one finds it', { skip: python ? false : 'no Python' }, async () => {
  const ws = path.join(root, 'works'), other = path.join(root, 'elsewhere'); fs.mkdirSync(ws); fs.mkdirSync(other); for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(ws, `scan ${i}.docx`), word('违约金 ' + i)); fs.writeFileSync(path.join(other, 'x.docx'), word('违约金'));
  const session = await app.createSession({ cwd: ws }), ctx = where => ({ session: { ...session, cwd: where }, sessionId: session.id, workingDir: where, turnSeq: 1, config: {} });
  const search = (where = ws) => app.toolCall('file_search', { pattern: '违约金' }, ctx(where)), hits = async where => (await search(where)).matches.length;
  assert.equal(await hits(), 0); await soon(300); assert.equal(await hits(), 0, 'a program that is no server reads nothing ahead');
  app.DocumentReadingHooks.start({ processors: () => ({ idle: Date.now(), all: Date.now() }) }); const state = () => app.DocumentReadingHooks.state();
  app.__eval("activeChildren.set('another-thread', {})"); const first = await search(); assert.equal(first.documentsNotSearchedCount, 5); await soon(1500); assert.equal(state().folders[0].left, null, 'not even listed while a turn runs');
  app.__eval("activeChildren.delete('another-thread')"); assert.ok(await until(() => !state().folders.length, 60000), JSON.stringify(state())); const found = await search(); assert.equal(found.matches.length, 5); assert.equal(found.documentsNotSearchedCount, undefined);
  // The folder was allowed for that search; the thread itself does not work there, so nothing is read when nobody asks.
  assert.equal(await hits(other), 0); assert.ok(await until(() => !state().folders.length, 60000)); assert.equal(await hits(other), 0);
});

test('text that is in use is never pushed out by reading ahead', () => {
  const keep = `(size, used) => { const before = Date.now; Date.now = () => before() - used; try { rememberText('k' + Math.random(), { shared: new Uint8Array(new SharedArrayBuffer(size)) }); } finally { Date.now = before; } }`;
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '11c-file-visual-io.js'), 'utf8').replace('return Object.freeze({ kind,', `return Object.freeze({ keepForTest: ${keep}, kind,`);
  const io = new Function('require', source + '; return FileVisualIo;')(require), hour = 3600000;
  for (let i = 0; i < 4; i += 1) io.keepForTest(20 * MB, i < 2 ? hour : 0);
  assert.equal(io.roomAhead(), true); assert.equal(io.roomAhead(30 * MB), true, 'old text may go'); assert.equal(io.roomAhead(60 * MB), false, 'but not what was used a moment ago');
  io.keepForTest(35 * MB, 0); assert.equal(io.roomAhead(20 * MB), true); io.keepForTest(20 * MB, 0); assert.equal(io.roomAhead(), false);
});
