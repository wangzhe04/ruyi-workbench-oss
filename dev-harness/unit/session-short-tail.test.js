'use strict';
// After a power cut the last row of a chat may be missing although its head already counts it. The chat stays: every row that can be read is
// kept, the damaged file is copied beside it, and the next question can be asked. Before, the whole chat was put aside and left the list.
// Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 末行-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'createSession', 'loadSession', 'saveSession', 'listSessions', 'dropSessionBodyState', 'sessionWriteChains', 'flushSessionIndex', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'syncProviderHistoryFromDisplay', 'sessionShortHistoryCursor']);
for (const dir of [api.paths.sessions, api.paths.logs]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }));
const settle = async () => { await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); };
test.after(async () => { await settle(); await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const at = (id, end) => path.join(api.paths.sessions, id + end), read = file => fs.readFileSync(file, 'utf8'), beside = id => fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id + '.')).map(name => name.slice(id.length)).sort();
const open = id => { api.dropSessionBodyState(id); return api.loadSession(id); }, words = chat => chat && chat.messages.map(row => row.content), told = chat => chat.providerHistory.map(row => row.content);
const call = { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'file_read', arguments: '{}' } }] };
// Three questions; the last answer came after a step with a tool.
async function chat() {
  const made = await api.createSession({ title: '合同', cwd: root }); made.turnSeq = 3;
  for (let n = 1; n <= 3; n++) { made.messages.push({ role: 'user', content: '第' + n + '问 😀', turnSeq: n }, { role: 'assistant', content: '答' + n, turnSeq: n, source: 'provider:x' }); made.providerHistory.push({ role: 'user', content: '第' + n + '问 😀' }, ...(n === 3 ? [call, { role: 'tool', tool_call_id: 'c1', content: 'r' }] : []), { role: 'assistant', content: '答' + n }); }
  made.providerHistoryCursor = 6; await api.saveSession(made); await settle(); return made.id;
}
const ALL = ['第1问 😀', '答1', '第2问 😀', '答2', '第3问 😀', '答3'];
// What a power cut leaves of the last rows of a file.
const cut = (file, rows, rest) => { const lines = read(file).trimEnd().split('\n'), last = lines.slice(-rows).join('\n') + '\n'; fs.writeFileSync(file, Buffer.concat([Buffer.from(lines.slice(0, -rows).map(line => line + '\n').join('')), rest(last)])); };
const RESTS = { 'the row is not there': () => Buffer.alloc(0), 'half a row': last => Buffer.from(last).subarray(0, 14), 'zeros': last => Buffer.alloc(Buffer.byteLength(last)) };

test('the last row of the messages is missing: all others stay, the chat is in the list, the damaged file is kept beside it', async () => {
  for (const [what, rest] of Object.entries(RESTS)) {
    const id = await chat(); cut(at(id, '.messages.ndjson'), 1, rest); const damaged = read(at(id, '.messages.ndjson')), back = await open(id);
    assert.deepEqual([words(back), back.title, back.turnSeq], [ALL.slice(0, 5), '合同', 3], what); await settle();
    assert.equal(read(at(id, '.messages.ndjson.corrupt')), damaged, what); assert.deepEqual([JSON.parse(read(at(id, '.json'))).messageCount, read(at(id, '.messages.ndjson')).trimEnd().split('\n').length], [5, 5], what);
    assert.ok((await api.listSessions()).some(row => row.id === id), what); const kept = beside(id); assert.deepEqual(words(await open(id)), ALL.slice(0, 5)); assert.deepEqual(beside(id), kept, what + ': only once');
    back.messages.push({ role: 'user', content: 'weiter', turnSeq: 4 }); await api.saveSession(back); assert.deepEqual(words(await open(id)), [...ALL.slice(0, 5), 'weiter']);
  }
  await api.flushWorkbenchLogs(); assert.ok((await api.readWorkbenchAudit(50)).some(row => row.type === 'session_short_end'), 'the log says so');
});

test('the history for the model is short: the words stay whole, and the model gets the rest of the last question from them', async () => {
  for (const [rows, left, then] of [[1, 7, ['答3']], [3, 5, ['答3']], [4, 4, ['第3问 😀', '答3']]]) for (const [what, rest] of Object.entries(RESTS)) {
    const id = await chat(); cut(at(id, '.provider.ndjson'), rows, rest); const back = await open(id), before = told(back); assert.deepEqual([words(back), before.length], [ALL, left], rows + ' ' + what);
    api.syncProviderHistoryFromDisplay(back); assert.deepEqual(told(back), [...before, ...then], rows + ' ' + what); await settle(); assert.ok(beside(id).includes('.provider.ndjson.corrupt'));
  }
});

test('which question the history had reached: narration before a tool, the same words asked twice, a stopped answer, nothing that fits', async () => {
  const user = content => ({ role: 'user', content }), said = content => ({ role: 'assistant', content }), dated = content => user(content + '\n\n2026-12-24 17:00');
  for (const [what, messages, history, from] of [
    ['the shown answer is more than the last step', [user('a'), said('Ich sehe nach.\n\nfertig'), user('b'), said('B')], [dated('a'), { ...call, content: 'Ich sehe nach.' }, { role: 'tool', tool_call_id: 'c1', content: 'r' }, said('fertig')], 2],
    ['the same answer twice', [user('a'), said('Erledigt.'), user('b'), said('Erledigt.')], [dated('a'), said('Erledigt.')], 2],
    ['the same question three times', [user('a'), said('A'), user('weiter'), said('B'), user('weiter'), said('C')], [dated('a'), said('A'), dated('weiter'), said('B')], 4],
    ['a stopped answer', [user('a'), { ...said('halb'), source: 'aborted' }, user('b')], [dated('a'), said('halb\n\n[stopped]')], 2],
    ['only the question was kept', [user('a'), said('A'), user('b'), said('B')], [dated('a'), said('A'), dated('b')], 3],
    ['everything is there', [user('a'), said('A')], [dated('a'), said('A')], 2],
    ['after a summary nothing fits', [user('a'), said('A'), user('b'), said('B')], [user('Zusammenfassung'), said('ok')], 2],
  ]) assert.equal(api.sessionShortHistoryCursor(history, messages), from, what);
});

test('a chat opened by two places at once: the slower one does not cut the file that the other has just written anew', async t => {
  const id = await chat(), now = await open(id); now.messages[3].segments = [{ type: 'tool', id: 's1', name: 'x', status: 'running' }, { type: 'subagent', id: 's2', status: 'running' }]; await api.saveSession(now); await settle(); cut(at(id, '.messages.ndjson'), 1, RESTS['half a row']); const before = fs.statSync(at(id, '.messages.ndjson')).size;
  const rename = fsp.rename; t.after(() => { fsp.rename = rename; }); let go, there; const gate = new Promise(resolve => { go = resolve; }), waits = new Promise(resolve => { there = resolve; }); let first = true;
  fsp.rename = async (from, to) => { if (first && String(to).includes('.messages.ndjson.corrupt')) { first = false; there(); await gate; } return rename(from, to); };
  api.dropSessionBodyState(id); const slow = api.loadSession(id); await waits; const quick = await api.loadSession(id); await settle(); assert.equal(quick.messages.length, 5); assert.notEqual(fs.statSync(at(id, '.messages.ndjson')).size, before, 'the open step was closed, so the rows are longer now'); go(); await slow; await settle(); fsp.rename = rename;
  const rows = read(at(id, '.messages.ndjson')); assert.ok(rows.endsWith('\n')); assert.deepEqual([rows.trimEnd().split('\n').length, (await open(id)).messages.length], [5, 5]);
});

test('the history for the model cannot be read at all: it is made again from the words', async () => {
  for (const damage of [file => fs.writeFileSync(file, read(file).replace('答1', '答"1')), file => fs.unlinkSync(file), file => fs.writeFileSync(file, Buffer.alloc(700))]) {
    const id = await chat(); damage(at(id, '.provider.ndjson')); const back = await open(id); assert.deepEqual([words(back), back.providerHistory.length], [ALL, 0]); api.syncProviderHistoryFromDisplay(back); assert.deepEqual(told(back), ALL); await settle(); assert.deepEqual(words(await open(id)), ALL);
  }
});

test('damage in the middle of the words is not a missing end; and when the copy cannot be made nothing is touched', async t => {
  const middle = await chat(); fs.writeFileSync(at(middle, '.messages.ndjson'), read(at(middle, '.messages.ndjson')).replace('答1', '答"1')); assert.equal(await open(middle), null); assert.ok(beside(middle).includes('.messages.ndjson.corrupt'), 'as before');
  const id = await chat(); cut(at(id, '.messages.ndjson'), 1, RESTS['half a row']); const files = ['.json', '.messages.ndjson', '.provider.ndjson'].map(end => read(at(id, end))), rename = fsp.rename; t.after(() => { fsp.rename = rename; });
  fsp.rename = async (from, to) => { if (String(to).includes('.corrupt')) throw Object.assign(Error('ENOSPC'), { code: 'ENOSPC' }); return rename(from, to); }; assert.equal(await open(id), null); assert.deepEqual(['.json', '.messages.ndjson', '.provider.ndjson'].map(end => read(at(id, end))), files); fsp.rename = rename; assert.deepEqual(words(await open(id)), ALL.slice(0, 5));
});
