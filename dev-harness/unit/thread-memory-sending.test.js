'use strict';
// 4.0: a memory that the person takes away from a thread is in nothing that is sent afterwards (13k2): not in the next request of a turn that is under way, not in
// what a memory tool gave back before, not in the text for a summary, not in what a helper or a step of a workflow gets after a wait, not in a message for
// Claude Code that was being prepared. Real functions, a data folder of its own; a service and a program in this process that stop where the test wants them to.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sending-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const FAKE = path.join(__dirname, '..', '..', 'ruyi-workbench', 'tools', 'fake-claude.js'), SAID = path.join(root, 'stdin.txt'), ARGS = path.join(root, 'argv.json');
Object.assign(process.env, { WCW_FAKE_CLAUDE: FAKE, WCW_FAKE_STDIN_CAPTURE: SAID, WCW_FAKE_ARGV_CAPTURE: ARGS, WCW_FAKE_SID: 'fake-claude-sending-0001' });
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'readConfig', 'mutateConfig', 'createSession', 'loadSession', 'mutateSession', 'runSessionTurn', 'runSubAgent', 'runAgentWorkflow',
  'acquireResourceLease', 'releaseResourceLease', 'normalizeAgentResource', 'saveMemory', 'loadMemoryRegistry', 'storeThreadMemories', 'threadMemoryLibrary', 'threadMemoryRev', 'projectKeyForCwd', 'ThreadMemoryHooks', 'AgentLoopHooks', 'providerSummaryCall', 'prefixSummaryCall',
  'moveMemoryScope', 'evaporateHistory', 'observationToolNames', 'resolveMemoryPreflight', 'stewardMutateMemory', 'summaryRequestBuilders', 'threadMemoryView', 'activeChildren', 'deleteMemory', 'reduceObservationContent', 'writeHistorySnapshot', 'changeMemoryFolder', 'rehydrateObservation', 'searchObservationSnapshots', 'buildCompactionToolIndex', 'stewardToolCallText', 'memoryToolOf', 'threadMemoryWithdrawn'], { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true }); app.__eval('networkAnchors = () => [];');
let fake, step = () => 'ok';
runner.before(async () => {
  fake = await startFakeProvider({ handler: request => step(request) });
  await app.mutateConfig(config => Object.assign(config, { providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake', defaultWorkspace: root, permissionMode: 'bypass', privacyModeV1: 'off', autoImportClaudeCodeMcp: false, toolLoadingMode: 'full',
    includeWorkbenchMcp: false, stewardThreadBriefV1: false, useClaudeCode: true, autoResumeClaudeSessions: true, engineMode: 'interactive', summaryEntityCheckV1: false, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false } }));
});
runner.after(async () => { await fake.close(); await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 90000 }, body);

let round = 0; const MARK = 'only-on-tuesdays-', folder = () => { const made = path.join(root, 'p' + (++round)); fs.mkdirSync(made); return made; };
const note = async (cwd, id, more = {}) => { const done = await app.saveMemory({ id, scope: 'project', type: 'lesson', name: 'Name ' + id, description: 'says ' + MARK + id, body: 'Body ' + MARK + id, ...more }, cwd); assert.equal(done.ok, true, JSON.stringify(done)); return (await app.loadMemoryRegistry(cwd)).find(row => row.id === id); };
const change = async (id, cwd, act, entry) => { const done = await app.storeThreadMemories(id, [{ act, entry: entry && { id: entry.id, scope: entry.scope, born: entry.createdAt }, by: 'person' }], cwd, await app.loadMemoryRegistry(cwd)); assert.equal(done.ok, true, JSON.stringify(done)); };
const all = body => JSON.stringify(body.messages), rowsOf = (body, role) => body.messages.filter(row => row.role === role), textOf = row => (typeof row.content === 'string' ? row.content : (row.content || []).map(part => part.text || '').join('\n'));
// Right behind its calls stand their answers, each once and no other ones.
const paired = body => { let open = []; for (const row of [...body.messages, { role: 'end' }]) { if (row.role === 'tool') { assert.ok(open.includes(row.tool_call_id), 'asked for: ' + row.tool_call_id); open = open.filter(id => id !== row.tool_call_id); } else { assert.deepEqual(open, [], 'not answered'); open = (row.tool_calls || []).map(call => call.id); } } };
// The calls of a scripted model: one after the other, and before each answer what happens then.
const script = (...steps) => { const asked = []; step = async request => { const at = asked.push(structuredClone(request.body)) - 1; return (await steps[Math.min(at, steps.length - 1)](request)) || textFrames('done'); }; return asked; };
const readCall = (id, callId = 'c-' + id) => toolCallFrames('workbench_memory_read', { id, scope: 'project' }, callId);

const HERE = 'a'.repeat(16), library = (...notes) => app.threadMemoryLibrary(Object.assign(notes.map(row => ({ scope: 'project', ...row })), { sealed: [] }), HERE);
const asks = (id, name, args) => ({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }), answers = (id, value) => ({ role: 'tool', tool_call_id: id, content: typeof value === 'string' ? value : JSON.stringify(value) });
const sent = (session, rows, lib = library()) => app.ThreadMemoryHooks.sendable({ id: 's', messages: [], ...session }, lib, rows);

test('a receipt stands where a memory tool gave back what the thread may no longer have; rows, order and pairs stay', () => {
  const memory = (id, more = {}) => ({ id, scope: 'project', name: 'N ' + id, description: 'D ' + id, body: 'B ' + id, createdAt: '2026-01-01T00:00:00.000Z', ...more }), away = { memoryExclusions: [{ id: 'gone', scope: 'project', born: '2026-01-01T00:00:00.000Z' }] };
  const rows = [{ role: 'user', content: 'look' }, asks('1', 'workbench_memory_read', { id: 'gone' }), answers('1', { ok: true, memory: memory('gone') }), asks('2', 'workbench_memory_read', { id: 'stays' }), answers('2', { ok: true, memory: memory('stays') }),
    asks('3', 'workbench_memory_list', {}), answers('3', { ok: true, count: 2, memories: [memory('gone'), memory('stays')] }), asks('4', 'file_read', { path: 'a' }), answers('4', { ok: true, id: 'gone', scope: 'project', content: 'a file' }),
    asks('5', 'tool_invoke_read', { name: 'workbench_memory_read', arguments: { id: 'gone' } }), answers('5', { ok: true, memory: memory('gone') }), asks('6', 'tool_call', { name: 'workbench_memory_read', arguments: { id: 'gone' } }), answers('6', { ok: true, memory: memory('gone') }),
    asks('7', 'workbench_memory_propose', { name: 'x' }), answers('7', { ok: false, duplicate: true, existingId: 'gone', existingScope: 'project', existingName: 'N gone' }), asks('8', 'workbench_memory_propose', { name: 'y' }), answers('8', { ok: true, proposalId: 'p1', proposal: { scope: 'project', name: 'y' } }),
    asks('9', 'workbench_memory_read', { id: 'unknown' }), answers('9', { ok: false, code: 'memory_not_found', error: 'no' })];
  const copy = JSON.stringify(rows), born = '2026-01-01T00:00:00.000Z', lib = library({ id: 'gone', createdAt: born }, { id: 'stays', createdAt: born }); assert.equal(sent({}, rows, lib), rows, 'nothing was taken away: the very same rows');
  const out = sent(away, rows, lib); assert.equal(JSON.stringify(rows), copy, 'what is stored stays as it is');
  assert.deepEqual(out.map(row => [row.role, row.tool_call_id, row.tool_calls?.[0].id]), rows.map(row => [row.role, row.tool_call_id, row.tool_calls?.[0].id]));
  const held = out.flatMap((row, i) => (row === rows[i] ? [] : [row.tool_call_id])); assert.deepEqual(held, ['1', '3', '5', '6', '7']);
  for (const id of ['1', '5', '6', '7']) { const said = out.find(row => row.tool_call_id === id).content; assert.equal(JSON.parse(said).withheld, true); assert.doesNotMatch(said, /[NDB] gone/); }
  const list = JSON.parse(out.find(row => row.tool_call_id === '3').content); assert.deepEqual([list.count, list.withheld, list.memories.map(row => row.id)], [1, 1, ['stays']]);
  assert.equal(JSON.stringify(sent(away, rows, lib)), JSON.stringify(out), 'the same text each time');
  // Memory off, or another list chosen by hand.
  const off = sent({ memoriesExplicit: true, memories: [] }, rows); assert.doesNotMatch(JSON.stringify(off), /[NDB] (?:gone|stays)/);
  const fixed = sent({ memoriesExplicit: true, memories: [{ id: 'stays', scope: 'project' }] }, rows, lib); assert.doesNotMatch(JSON.stringify(fixed), /[NDB] gone/); assert.match(JSON.stringify(fixed), /B stays/);
  // The note has been moved and has another id by now, the answer is older: still the same note.
  const moved = sent({ memoryExclusions: [{ id: 'gone', scope: 'global', born: '2026-01-01T00:00:00.000Z' }] }, rows, library({ id: 'gone', scope: 'global', createdAt: '2026-01-01T00:00:00.000Z' })); assert.doesNotMatch(JSON.stringify(moved), /[NDB] gone/);
});

test('a note that was read has to be one of the thread now: not of the project it had before, not deleted or replaced, known by its former id as well', () => {
  const born = '2026-01-01T00:00:00.000Z', read = (id, more = {}) => [asks('1', 'workbench_memory_read', { id }), answers('1', { ok: true, memory: { id, scope: 'project', body: 'B ' + id, createdAt: born, ...more } })], held = (session, rows, lib) => JSON.stringify(sent(session, rows, lib)).includes('withheld');
  assert.equal(held({}, read('x'), library({ id: 'x', createdAt: born })), false); assert.equal(held({}, read('x'), library()), true, 'the thread has another project now, or the note was deleted'); assert.equal(held({}, read('x'), library({ id: 'x', createdAt: '2026-03-03T00:00:00.000Z' })), true, 'another one stands there');
  assert.equal(held({}, read('x', { relations: [{ kind: 'extends', targetId: 'long-gone', targetScope: 'project' }] }), library({ id: 'x', createdAt: born })), false, 'a link to a note that is gone says nothing about this one');
  assert.equal(held({}, [asks('1', 'workbench_memory_propose', {}), answers('1', { ok: true, memory: { id: 'new', scope: 'project', createdAt: born } })], library()), false, 'one that is being written');
  assert.equal(JSON.stringify(app.ThreadMemoryHooks.sendable({ id: 'steward' }, library(), read('x'))).includes('withheld'), false, 'the steward is not a thread');
  // The words of a note stand in the answer as well when a change of it was proposed, or another one is too much like it: with the note they go.
  const like = [asks('1', 'workbench_memory_propose', {}), answers('1', { ok: false, duplicate: true, existingId: 'x', existingScope: 'project', existingName: 'N x', existingCreatedAt: born })], revised = [asks('1', 'workbench_memory_revise', { id: 'x' }), answers('1', { ok: true, proposalId: 'p', proposal: { kind: 'memory_revise', targetId: 'x', targetScope: 'project', name: 'new', body: 'B x', sourceCreatedAt: 'of the thread', targetCreatedAt: born } })], removed = [asks('1', 'workbench_memory_revise', { id: 'x', op: 'delete' }), answers('1', { ok: true, proposalId: 'p', proposal: { kind: 'memory_batch', items: [{ kind: 'memory_delete', targetId: 'x', targetScope: 'project', name: 'N x', description: 'D x', targetCreatedAt: born }] } })];
  for (const rows of [like, revised, removed]) assert.deepEqual([library({ id: 'x', createdAt: born }), library(), library({ id: 'x', createdAt: '2026-03-03T00:00:00.000Z' })].map(lib => held({}, rows, lib)), [false, true, true]);
  // Cut in the middle: the time in it still says which one it was.
  const cut = [asks('1', 'workbench_memory_read', { id: 'x' }), answers('1', '{"ok":true,"memory":{"id":"x","scope":"project","name":"N x","createdAt":"' + born + '","body":"B x')]; assert.deepEqual([held({}, cut, library({ id: 'x', createdAt: born })), held({}, cut, library({ id: 'x', createdAt: '2026-03-03T00:00:00.000Z' }))], [false, true]);
  assert.equal(held({}, read('x'), Object.assign(library({ id: 'x', createdAt: born }), { unread: true })), true, 'the library cannot be read');
  // Written by hand, without a time: known by its place, or as the one that has left it. One of that id for all projects is another one.
  const bare = read('x', { createdAt: '' }), everywhere = { id: 'x', scope: 'global', createdAt: '' }; assert.deepEqual([library({ id: 'x', createdAt: '' }), library(everywhere), library({ ...everywhere, movedFrom: [{ scope: 'project', projectKey: HERE, id: 'x' }] })].map(lib => held({}, bare, lib)), [false, true, false]);
  for (const [expiresAt, withheld] of [['2020-01-01', true], ['2999-01-01', false]]) assert.equal(held({}, read('x'), library({ id: 'x', createdAt: born, expiresAt })), withheld, 'run out since it was read');
  // Two folders were joined, and x is x-1 there. What was read before says x.
  const real = app.ThreadMemoryHooks.idsSince; app.ThreadMemoryHooks.idsSince = id => (id === 'x' ? ['x', 'x-1'] : [id]);
  try { const lib = library({ id: 'x-1', createdAt: born }); assert.equal(held({}, read('x'), lib), false); assert.equal(held({ memoryExclusions: [{ id: 'x-1', scope: 'project', born }] }, read('x'), lib), true);
    assert.equal(held({ memoryExclusions: [{ id: 'x-1', scope: 'project', born }] }, [asks('1', 'workbench_memory_propose', {}), answers('1', { ok: true, memory: { id: 'x', scope: 'project', body: 'B x', createdAt: born } })], library()), true, 'written here under its first id, taken away under the second, and deleted'); } finally { app.ThreadMemoryHooks.idsSince = real; }
});

test('a turn proposes a change of a note, one that is to go, and looks through those that are due: the answers stand as long as the notes do', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'revise' }); await new Promise(done => setTimeout(done, 5)); for (const id of ['old', 'due']) await note(cwd, id, { reviewAfter: '2020-01-01' });
  const again = async id => { await app.deleteMemory(id, 'project', cwd); await new Promise(done => setTimeout(done, 5)); await note(cwd, id, { description: 'quite another one', name: 'Another', reviewAfter: '2020-01-01' }); };
  const asked = script(() => toolCallFrames('workbench_memory_revise', { id: 'old', description: 'says ' + MARK + 'better', reason: 'newer' }, 'v1'), () => toolCallFrames('workbench_memory_list', { review: true }, 'v2'), async () => { await again('due'); return toolCallFrames('workbench_memory_list', {}, 'v3'); }, async () => { await app.deleteMemory('old', 'project', cwd); return toolCallFrames('workbench_memory_list', {}, 'v4'); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} }); asked.forEach(paired); const answer = (at, n) => textOf(rowsOf(asked[at], 'tool')[n]);
  assert.match(answer(1, 0), /"proposalId"[^]*only-on-tuesdays-better/, 'its own proposal, not "no longer has this memory"'); assert.match(answer(2, 1), /Name old[^]*Name due|Name due[^]*Name old/); assert.match(answer(3, 1), /Name old/); assert.doesNotMatch(answer(3, 1), /Name due/, 'another one stands there now');
  assert.match(answer(3, 0), /only-on-tuesdays-better/); assert.match(answer(4, 0), /"withheld":true/); assert.doesNotMatch(JSON.stringify(rowsOf(asked[4], 'tool')), /Name old|only-on-tuesdays-(?:old|better)/);
});

test('the thread goes over to another project that has a note of the same id, and of both only a day is known: what was read of the first one does not stand for the second', async () => {
  const dirs = [folder(), folder()], session = await app.createSession({ cwd: dirs[0], title: 'moves' }); for (const dir of dirs) { const made = await note(dir, 'day', { body: 'Body of ' + path.basename(dir) + '.' }); fs.writeFileSync(made.file, fs.readFileSync(made.file, 'utf8').replace(/createdAt: .*/, 'createdAt: 2026-01-01')); }
  const first = script(() => toolCallFrames([{ name: 'workbench_memory_read', args: { id: 'day', scope: 'project' }, id: 'm1' }, { name: 'workbench_memory_list', args: {}, id: 'm2' }]), () => null), say = message => app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent() {} }); await say('read it'); assert.match(all(first[1]), new RegExp('Body of ' + path.basename(dirs[0]) + '[.]')); assert.match(textOf(rowsOf(first[1], 'tool')[1]), /only-on-tuesdays-day/);
  const stays = script(() => null); await say('and on'); assert.match(all(stays[0]), new RegExp('Body of ' + path.basename(dirs[0]) + '[.]')); await app.mutateSession(session.id, live => { live.cwd = dirs[1]; }); const then = script(() => null); await say('now here'); paired(then[0]);
  assert.doesNotMatch(all(then[0]), new RegExp('Body of ' + path.basename(dirs[0]) + '[.]')); assert.ok(rowsOf(then[0], 'tool').every(row => /withheld/.test(textOf(row)) && !/only-on-tuesdays/.test(textOf(row))));
});

test('a turn: memory is switched on, off, and from a list chosen by hand to looked up - the request says what is true then, and has nothing that only the list had', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'modes' }), one = await note(cwd, 'one'), key = app.projectKeyForCwd(cwd), put = async (act, more = {}) => { const done = await app.storeThreadMemories(session.id, [{ act, by: 'person', ...more }], cwd, await app.loadMemoryRegistry(cwd), { ...(act === 'list' ? { rev: app.threadMemoryRev(await app.loadSession(session.id)) } : {}) }); assert.equal(done.ok, true, JSON.stringify(done)); };
  const look = id => toolCallFrames('file_list', { path: cwd }, 'm' + id), mode = body => /<workbench-memory-check mode="(\w+)"/.exec(textOf(rowsOf(body, 'user').at(-1)))?.[1], has = body => /says only-on-tuesdays-one/.test(textOf(rowsOf(body, 'user').at(-1)));
  await put('off'); const asked = script(async () => { await put('auto'); return look(1); }, async () => { await put('off'); return look(2); }, async () => { await put('list', { rows: [{ id: 'one', scope: 'project', projectKey: key, born: one.createdAt }] }); return look(3); }, async () => { await put('auto'); return look(4); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} }); assert.deepEqual(asked.map(body => [mode(body), has(body)]), [['disabled', false], ['default', false], ['disabled', false], ['fixed', true], ['default', false]]);
});

test('a note whose file somebody deletes in the folder itself: what was read of it does not go out again', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'by hand' }), one = await note(cwd, 'one'); await note(cwd, 'two'); const both = [{ name: 'workbench_memory_read', args: { id: 'one', scope: 'project' }, id: 'h1' }, { name: 'workbench_memory_read', args: { id: 'two', scope: 'project' }, id: 'h2' }];
  const asked = script(() => toolCallFrames(both), () => { fs.rmSync(one.file); return toolCallFrames('file_list', { path: cwd }, 'h3'); }, () => null); await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} });
  assert.match(all(asked[1]), /Body only-on-tuesdays-one/); assert.doesNotMatch(all(asked[2]), /only-on-tuesdays-one/); assert.match(all(asked[2]), /Body only-on-tuesdays-two/); asked.forEach(paired);
});

test('a long list is shortened by whole notes; of an older one that was cut anywhere nothing goes out once something was taken away', () => {
  const born = '2026-01-01T00:00:00.000Z', ids = Array.from({ length: 12 }, (_, i) => 'note-' + i), list = { ok: true, query: '', count: 12, memories: ids.map(id => ({ id, scope: 'project', name: 'N ' + id, description: 'D ' + id + ' ' + 'words '.repeat(200), createdAt: born })) }, lib = library(...ids.map(id => ({ id, createdAt: born })));
  const short = app.reduceObservationContent('workbench_memory_list', JSON.stringify(list), 'ref', {}); assert.equal(short.reduced, true); assert.ok(short.content.length <= 6000, String(short.content.length)); const value = JSON.parse(short.content), rows = value.memories.filter(row => row.id); assert.ok(rows.length >= 2 && rows.every(row => row.description)); assert.deepEqual(value.memories.at(-1), { _ruyiOmittedItems: 12 - rows.length, _ruyiTotalItems: 12 });
  const off = id => ({ memoryExclusions: [{ id, scope: 'project', born }] }), out = JSON.parse(sent(off('note-1'), [asks('1', 'workbench_memory_list', {}), answers('1', short.content)], lib)[1].content); assert.doesNotMatch(JSON.stringify(out), /note-1\b/); assert.match(JSON.stringify(out), /D note-0/); assert.equal(out.count, out.memories.filter(row => row.id).length, 'the line that says how many were left out is no memory');
  const found = JSON.parse(sent({ memoryExclusions: [{ id: 'a', scope: 'project' }] }, [asks('1', 'workbench_memory_list', { query: 'q' }), answers('1', { ok: true, count: 2, matchedCount: 2, ruleFillCount: 0, memories: ['a', 'b'].map(id => ({ id, scope: 'project', name: id })) })], library({ id: 'a' }, { id: 'b' }))[1].content); assert.deepEqual([found.count, 'matchedCount' in found, 'ruleFillCount' in found], [1, false, false], 'how many of them matched is not true any more');
  const cut = JSON.stringify(list).slice(0, 2600) + '\n[...reduced view trimmed...]\n' + JSON.stringify(list).slice(-1500), pair = [asks('1', 'workbench_memory_list', {}), answers('1', cut)]; assert.match(sent(off('note-6'), pair, lib)[1].content, /withheld/); assert.equal(sent({}, pair, lib), pair);
});

test('a proposal for several notes that was cut in the middle has their words, and not all of their ids: it goes out only as long as each of them may stand there', () => {
  const born = '2026-01-01T00:00:00.000Z', ids = ['n1', 'n2', 'n3', 'n4'], lib = (...names) => library(...names.map(id => ({ id, createdAt: born }))), args = { items: [...ids.map(id => ({ op: 'revise', id, scope: 'project', name: 'better', reason: 'shorter' })), { op: 'create', id: 'n9', scope: 'project', name: 'n9', body: 'x' }] };
  const whole = JSON.stringify({ ok: true, proposalId: 'p1', proposal: { kind: 'memory_batch', items: ids.map(id => ({ id: 'item-' + id, kind: 'memory_revise', targetId: id, targetScope: 'project', targetCreatedAt: born, before: { body: ('words of ' + id + ' ').repeat(300) }, after: { description: 'better' } })) } });
  const cut = app.reduceObservationContent('workbench_memory_propose', whole, 'ref', {}).content; assert.ok(cut.length < whole.length); assert.throws(() => JSON.parse(cut)); assert.match(cut, /words of n1/);
  const rows = [asks('1', 'workbench_memory_propose', args), answers('1', cut)], held = (session, known) => /withheld/.test(sent(session, rows, known)[1].content);
  assert.deepEqual([held({}, lib(...ids)), held({}, lib('n1', 'n2', 'n4')), held({ memoriesExplicit: true, memories: [] }, lib(...ids)), held({ memoryExclusions: [{ id: 'n2', scope: 'project', born }] }, lib(...ids))], [false, true, true, true], 'n3 is named only in the question');
  assert.equal(/withheld/.test(sent({}, [asks('1', 'workbench_memory_propose', { items: JSON.stringify(args.items) }), answers('1', cut)], lib('n1', 'n2', 'n4'))[1].content), true, 'some models write the list as a text');
  const one = [asks('1', 'workbench_memory_revise', { id: 'n3', body: 'x' }), answers('1', '{"ok":true,"proposal":{"kind":"memory_revise","before":{"body":"words of n3')]; assert.deepEqual([lib('n3'), lib('n1')].map(known => /withheld/.test(sent({}, one, known)[1].content)), [false, true]);
  const failed = [asks('1', 'workbench_memory_propose', args), answers('1', 'Error: too long')]; assert.equal(sent({ memoryExclusions: [{ id: 'n2', scope: 'project', born }] }, failed, lib(...ids)), failed, 'nothing of a note');
});

test('a shortened answer of a memory tool names no reference, for it is not recalled: it says to read it again', () => {
  const long = JSON.stringify({ ok: true, memory: { id: 'x', scope: 'project', body: 'word '.repeat(3000) } }), text = 'line\n'.repeat(4000), cut = (tool, content) => app.reduceObservationContent(tool, content, 'history:v2:abc', { recallEnabled: true }).content;
  for (const content of [long, text]) { const memory = cut('workbench_memory_read', content); assert.ok(memory.length < content.length); assert.doesNotMatch(memory, /observation_recall|history:v2/); assert.match(cut('web_fetch', content), /observation_recall[^]*history:v2|history:v2[^]*observation_recall/); }
  assert.match(cut('workbench_memory_read', long), /workbench_memory_read/);
  // Called through another tool it is the same; and where nothing but the beginning of an answer is kept, of a memory nothing is.
  const through = [asks('1', 'tool_invoke_read', { name: 'workbench_memory_read', arguments: { id: 'x' } }), answers('1', long), asks('2', 'web_fetch', { url: 'u' }), answers('2', 'page words '.repeat(40))], names = app.observationToolNames(through); assert.doesNotMatch(cut(names.get(through[1]), long), /observation_recall|history:v2/);
  const old = [...structuredClone(through), ...Array.from({ length: 3 }, (_, i) => [{ role: 'assistant', content: 'a' + i }, { role: 'user', content: 'u' + i }]).flat()]; old[1].content = JSON.stringify({ ok: true, memory: { id: 'x', scope: 'project', name: 'N x', description: 'D x', body: 'B x' } }); app.evaporateHistory(old, {}); assert.match(old[3].content, /已省略:page words/); assert.match(old[1].content, /已省略/); assert.doesNotMatch(old[1].content, /[NDB] x/);
});

test('answers of older versions and shortened ones: nothing that cannot be told apart goes out', () => {
  const away = { memoryExclusions: [{ id: 'gone', scope: 'project' }] }, lib = library({ id: 'gone', createdAt: '2026-01-01' }, { id: 'stays', createdAt: '2026-01-02' });
  const ask = (name, args, content) => JSON.stringify(sent(away, [asks('1', name, args), answers('1', content)], lib)), SECRET = /secret/;
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, { ok: true, memory: { id: 'gone', scope: 'project', body: 'secret' } }), SECRET, 'no time in it');
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, '[已省略:{"ok":true,"memory":{"id":"gone","scope":"project","name":"secret'), SECRET, 'cut');
  assert.doesNotMatch(ask('workbench_memory_read', { id: 'gone' }, '[已省略:secret'), SECRET, 'cut so short that only the question has the id');
  assert.match(ask('workbench_memory_read', { id: 'stays' }, '[已省略:secret'), SECRET, 'another note');
  assert.doesNotMatch(ask('workbench_memory_list', {}, '[已省略:secret'), SECRET, 'a list of which nobody can say what stood in it');
  assert.doesNotMatch(ask('workbench_memory_list', {}, '{"ok":true,"memories":[{"id":"stays"},{"id":"gone","name":"secret"'), SECRET);
  // What observation_recall gave back in an older version: the answer as text in an answer, or a later part of it.
  const again = content => JSON.stringify(sent(away, [asks('1', 'workbench_memory_read', { id: 'gone' }), answers('1', '[已省略:x'), asks('2', 'observation_recall', { rawRef: 'history:1:x' }), answers('2', content)], lib)), inner = JSON.stringify({ ok: true, memory: { id: 'gone', scope: 'project', body: 'secret' } });
  assert.doesNotMatch(again({ ok: true, content: inner }), SECRET); assert.doesNotMatch(again({ ok: true, toolCallId: '1', content: 'the second half with the secret' }), SECRET); assert.match(again({ ok: true, toolCallId: '9', content: 'a page with a secret' }), SECRET);
});

test('taken away while a turn is under way: its next request has neither the sentence nor what was read, and the one after has it again when it is given back', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'a' }), kept = await note(cwd, 'kept'); const one = await note(cwd, 'one'); await change(session.id, cwd, 'give', one); await change(session.id, cwd, 'give', kept);
  const asked = script(() => toolCallFrames([{ name: 'workbench_memory_read', args: { id: 'one', scope: 'project' }, id: 'r1' }, { name: 'workbench_memory_read', args: { id: 'kept', scope: 'project' }, id: 'r2' }]),
    async () => { await change(session.id, cwd, 'take', one); return toolCallFrames('workbench_memory_list', {}, 'l1'); }, async () => { await change(session.id, cwd, 'allow', one); return toolCallFrames('workbench_memory_list', {}, 'l2'); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'work on it', source: 'http', onEvent() {} });
  assert.equal(asked.length, 4); assert.match(all(asked[0]), /says only-on-tuesdays-one/); assert.match(textOf(rowsOf(asked[1], 'tool')[0]), /Body only-on-tuesdays-one/);
  assert.doesNotMatch(all(asked[2]), /only-on-tuesdays-one/, 'the request right after it was taken away'); assert.match(all(asked[2]), /Body only-on-tuesdays-kept/); asked.forEach(paired);
  assert.equal(rowsOf(asked[2], 'tool').length, 3); assert.match(textOf(rowsOf(asked[2], 'tool')[0]), /"withheld":true/);
  assert.match(textOf(rowsOf(asked[3], 'tool')[0]), /Body only-on-tuesdays-one/, 'given back: what was read counts again');
  // In the next turn as well, and the stored conversation has it as it was.
  await change(session.id, cwd, 'take', one); const later = script(() => null); await app.runSessionTurn({ sessionId: session.id, message: 'and then', source: 'http', onEvent() {} });
  assert.doesNotMatch(all(later[0]), /only-on-tuesdays-one/); assert.match(JSON.stringify((await app.loadSession(session.id)).providerHistory), /only-on-tuesdays-one/);
});

test('given, taken away, edited and moved while a turn works: each request has what the thread has then, and the others are not lost with one', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'again' }), notes = {}; for (const id of ['first', 'second']) notes[id] = await note(cwd, id); notes.rule = await note(cwd, 'rule', { type: 'preference', core: true }); await change(session.id, cwd, 'give', notes.first);
  const look = id => toolCallFrames('workbench_memory_list', {}, 'l' + id), asked = script(async () => { await change(session.id, cwd, 'give', notes.second); return look(1); }, async () => { await change(session.id, cwd, 'take', notes.second); return look(2); },
    async () => { await note(cwd, 'first', { description: 'says something new' }); return look(3); }, async () => { const moved = await app.moveMemoryScope({ id: 'first', scope: 'global', type: 'lesson', name: 'Name first', description: 'says something new', body: 'x' }, 'project', cwd); assert.equal(moved.ok, true, JSON.stringify(moved)); return look(4); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} }); assert.equal(asked.length, 5); asked.forEach(paired);
  const given = body => /<workbench-memory-given>([^]*?)<\/workbench-memory-given>/.exec(rowsOf(body, 'user').map(textOf).at(-1))?.[1] || '', names = asked.map(body => ['first', 'second'].filter(id => given(body).includes('[' + id + ']')).join()); assert.deepEqual(names, ['first', 'first,second', 'first', 'first', 'first']);
  assert.match(given(asked[2]), /only-on-tuesdays-first/); for (const at of [3, 4]) { assert.match(given(asked[at]), /something new/); assert.doesNotMatch(given(asked[at]), /only-on-tuesdays-first/); } assert.ok(asked.every(body => /\[rule\]/.test(all(body))), 'the core memory is in each of them'); await app.deleteMemory('first', 'global', cwd);
});

test('a turn: what is written into the library reaches the next request, in both directions; what is no matter changes nothing of what was sent', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'library' });
  const tail = body => textOf(rowsOf(body, 'user').at(-1)), has = body => [/\[rule\]/.test(all(body)), /only-on-tuesdays-late/.test(all(body)), /Body only-on-tuesdays-rule/.test(all(body))], look = id => toolCallFrames('workbench_memory_read', { id: 'rule', scope: 'project' }, 'k' + id);
  let locked = false; const asked = script(async () => { await note(cwd, 'rule', { type: 'preference', core: true }); return look(1); }, async () => { await note(cwd, 'other'); return look(2); }, async () => { await note(cwd, 'late'); locked = true; return look(3); }, () => { locked = false; return look(4); }, () => null);
  // The third answer of the model is followed by a request for which the library cannot be read.
  app.__eval('globalThis.__refresh = ThreadMemoryHooks.libraryNow; ThreadMemoryHooks.libraryNow = async (...args) => globalThis.__locked() ? ThreadMemoryHooks.libraryUnread(args[1]) : globalThis.__refresh(...args)'); app.__eval('globalThis').__locked = () => locked;
  try { await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} }); } finally { app.__eval('ThreadMemoryHooks.libraryNow = globalThis.__refresh'); }
  assert.equal(asked.length, 5); asked.forEach(paired); assert.deepEqual(asked.map(has), [[false, false, false], [true, false, true], [true, false, true], [false, false, false], [true, false, true]]);
  assert.equal(tail(asked[1]), tail(asked[2]), 'another note was written: to the letter the same'); assert.match(tail(asked[3]), /mode="unavailable"/);
});

test('a turn: the library changes each time a request is put together - in the end one goes without any memory, and the next has them again', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'busy' }), one = await note(cwd, 'one'); await note(cwd, 'busy'); await change(session.id, cwd, 'give', one); let built = 0, calm = false; const world = app.__eval('globalThis');
  const asked = script(() => { calm = true; return toolCallFrames('workbench_memory_list', {}, 'l'); }, () => null); world.__each = async () => { if (calm) return; if (++built > 30) throw new Error('without end'); await note(cwd, 'busy', { description: 'again ' + built }); };
  app.__eval('globalThis.__post = providerModelPostOnce; providerModelPostOnce = async args => { await globalThis.__each(); return globalThis.__post(args); }'); try { await app.runSessionTurn({ sessionId: session.id, message: 'go on', source: 'http', onEvent() {} }); } finally { app.__eval('providerModelPostOnce = globalThis.__post'); }
  assert.ok(built > 2 && built < 12, String(built)); assert.equal(asked.length, 2); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays/); assert.match(all(asked[1]), /says only-on-tuesdays-one/);
  // A new note is nothing that stands in a request: nothing is put together again for it.
  built = 0; calm = false; world.__each = async () => { await note(cwd, 'new-' + ++built); }; app.__eval('providerModelPostOnce = async args => { await globalThis.__each(); return globalThis.__post(args); }'); script(() => null); try { await app.runSessionTurn({ sessionId: session.id, message: 'once', source: 'http', onEvent() {} }); } finally { app.__eval('providerModelPostOnce = globalThis.__post'); } assert.equal(built, 1);
});

test('a turn: the steward is switched off and on again, one of his sentences comes back; those without a word in common are still counted as such', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'his' }), says = 'smem_' + '7'.repeat(16), his = state => app.stewardMutateMemory(store => { const at = new Date().toISOString(); store.entries = [{ id: says, kind: 'preference', text: 'numbers only-on-tuesdays-his', confidence: 0.6, sourceSessionId: '', sourceSeq: 0, createdAt: at, updatedAt: at, lastUsedAt: '', useCount: 0, state, mergedFrom: [], expiresAt: '', scope: '' }]; return { persist: true, result: true }; }), on = value => app.mutateConfig(config => { config.stewardEnabledV1 = value; });
  await on(true); await his('active'); await note(cwd, 'habit', { type: 'preference' }); await app.storeThreadMemories(session.id, [{ act: 'give', entry: { id: says, scope: 'steward' }, by: 'person' }], cwd, await app.loadMemoryRegistry(cwd));
  const look = id => toolCallFrames('workbench_memory_list', { query: 'nothing' }, 's' + id), asked = script(async () => { await on(false); return look(1); }, async () => { await on(true); return look(2); }, async () => { await his('vetoed'); return look(3); }, async () => { await his('active'); return look(4); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'zebra', source: 'http', onEvent() {} }); assert.deepEqual(asked.map(body => /only-on-tuesdays-his/.test(all(body))), [true, false, true, false, true]);
  for (const body of asked) assert.match(textOf(rowsOf(body, 'user').at(-1)), /matches="0"[^>]*rule-fill="1"/);
});

test('a helper and a step of a workflow follow the thread and the library as well', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'helpers' }), a = await note(cwd, 'first', { type: 'preference', core: true }), b = await note(cwd, 'second'), config = await app.readConfig();
  app.activeChildren.set(session.id, { session: await app.loadSession(session.id), state: 'running' }); let helper; try { helper = await app.ThreadMemoryHooks.forHelper({ parentSession: { ...(await app.loadSession(session.id)) }, cwd, config, words: 'nothing that fits', cliType: '' }); } finally { app.activeChildren.delete(session.id); }
  const ids = () => { helper.changed(); return [helper.core().map(row => row.scope + ':' + row.id).join(), /\[second\]/.test(helper.note())]; }; assert.deepEqual(ids(), ['project:first', false], 'its thread is a copy of the one that runs');
  await change(session.id, cwd, 'give', b); await helper.refresh([]); assert.deepEqual(ids(), ['project:first', true]);
  const moved = await app.moveMemoryScope({ id: 'first', scope: 'global', type: 'preference', core: true, coreSummary: 'says it', name: 'Name first', description: 'd', body: 'x' }, 'project', cwd); assert.equal(moved.ok, true, JSON.stringify(moved)); await helper.refresh([]); assert.deepEqual(ids(), ['global:first', true], a.id);
  // The library cannot be read for a moment: nothing is given then, and it is there again afterwards.
  app.__eval('(real => { globalThis.__load = real; loadMemoryRegistry = async () => { throw new Error("locked"); }; })(loadMemoryRegistry)'); try { await helper.refresh([{ ...asks('9', 'workbench_memory_read', { id: 'nobody' }) }, answers('9', { ok: true, memory: { id: 'nobody', scope: 'project' } })]); assert.deepEqual(ids(), ['', false]); } finally { app.__eval('loadMemoryRegistry = globalThis.__load'); }
  await helper.refresh([]); assert.deepEqual(ids(), ['global:first', true]); await app.deleteMemory('first', 'global', cwd);
  // Another note is written that has nothing to do with it: the text stays as it was, to the letter.
  const empty = await app.ThreadMemoryHooks.forHelper({ parentSession: await app.loadSession(session.id), cwd, config, words: 'zebra' }), before = empty.note(); assert.match(before, /\[second\]/); await note(cwd, 'unrelated'); await note(cwd, 'unrelated', { description: 'again' }); await empty.refresh([]); empty.changed(); assert.equal(empty.note(), before);
  // Given while it is looked up what there is; made a memory for every thread afterwards.
  const other = await app.createSession({ cwd, title: 'meanwhile' }); app.__eval('globalThis').__meanwhile = () => change(other.id, cwd, 'give', b); app.__eval('(real => { globalThis.__load = real; loadMemoryRegistry = async (...args) => { const rows = await real(...args), one = globalThis.__meanwhile; globalThis.__meanwhile = null; if (one) await one(); return rows; }; })(loadMemoryRegistry)');
  let late; try { late = await app.ThreadMemoryHooks.forHelper({ parentSession: await app.loadSession(other.id), cwd, config, words: 'nothing that fits' }); await late.refresh([]); late.changed(); assert.match(late.note(), /\[second\]/); } finally { app.__eval('loadMemoryRegistry = globalThis.__load'); }
  await note(cwd, 'second', { type: 'preference', core: true }); await late.refresh([]); late.changed(); assert.deepEqual(late.core().map(row => row.id), ['second']);
});

test('a helper: taken away between two of its requests, both the core memory in its prompt and what it read', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'b' }), rule = await note(cwd, 'rule', { type: 'preference', core: true }), one = await note(cwd, 'one'), config = await app.readConfig();
  const asked = script(() => readCall('one'), async () => { await change(session.id, cwd, 'take', rule); await change(session.id, cwd, 'take', one); return readCall('rule', 'again'); }, () => null);
  const done = await app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_h1', toolTier: 'read', maxIters: 6, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300)); assert.equal(asked.length, 3);
  assert.match(textOf(rowsOf(asked[1], 'system')[0]), /\[rule\]/); assert.match(textOf(rowsOf(asked[1], 'tool')[0]), /Body only-on-tuesdays-one/);
  assert.doesNotMatch(textOf(rowsOf(asked[2], 'system')[0]), /only-on-tuesdays-rule/); assert.doesNotMatch(all(asked[2]), /only-on-tuesdays/); paired(asked[2]);
  // Who cannot be asked what the person took away is given nothing.
  const blind = script(() => null); await app.runSubAgent({ parentSession: { id: 'sess_0000000000000001', cwd }, provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_h2', toolTier: 'read', maxIters: 2, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  assert.doesNotMatch(all(blind[0]), /only-on-tuesdays/);
});

// As if the protection or a picture took its time: the request is put together, and only then the person presses.
const beforeItGoes = async (happens, work) => { app.__eval('globalThis.__post = providerModelPostOnce; providerModelPostOnce = async args => { const one = globalThis.__happens; globalThis.__happens = null; if (one) await one(args); return globalThis.__post(args); }'); const world = app.__eval('globalThis'); world.__happens = happens; try { return await work(); } finally { app.__eval('providerModelPostOnce = globalThis.__post'); } };
test('taken away after the request was put together: that one does not go out, another one without it does; a summary does not go out at all', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'late' }), rule = await note(cwd, 'rule', { type: 'preference', core: true }), one = await note(cwd, 'one'), config = await app.readConfig(); await change(session.id, cwd, 'give', one);
  let asked = script(() => null), put = ''; await beforeItGoes(async args => { put = JSON.stringify(args.body); await change(session.id, cwd, 'take', one); }, () => app.runSessionTurn({ sessionId: session.id, message: 'work on it', source: 'http', onEvent() {} }));
  assert.match(put, /only-on-tuesdays-one/, 'it was in there'); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-one/); assert.match(all(asked[0]), /work on it/);
  asked = script(() => null); const done = await beforeItGoes(async args => { put = JSON.stringify(args.body); await change(session.id, cwd, 'take', rule); }, async () => app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_late', toolTier: 'read', maxIters: 2, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' }));
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300)); assert.match(put, /only-on-tuesdays-rule/); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-rule/);
  await change(session.id, cwd, 'allow', one); const history = [{ role: 'user', content: 'start' }, ...[asks('1', 'workbench_memory_read', { id: 'one', scope: 'project' }), answers('1', { ok: true, memory: { id: 'one', scope: 'project', body: 'Body ' + MARK + 'one', createdAt: one.createdAt } })], { role: 'assistant', content: 'read' }];
  asked = script(() => textFrames('s')); const summary = await beforeItGoes(async args => { put = JSON.stringify(args.body); await change(session.id, cwd, 'take', one); }, () => app.providerSummaryCall(config.providers[0], history, { config, model: 'fake-model', privacyHistoryOwner: session, memoryOwner: session, promptOverride: 'Summarize.' }));
  assert.match(put, /only-on-tuesdays-one/); assert.deepEqual([summary.ok, asked.length], [false, 0]); assert.match(summary.error, /taken away/);
  // Deleted from the library in that moment, and the thread has not changed at all.
  const late = await note(cwd, 'late'), other = await app.createSession({ cwd, title: 'deleted' }); await change(other.id, cwd, 'give', late);
  asked = script(() => null); await beforeItGoes(async args => { put = JSON.stringify(args.body); await app.deleteMemory('late', 'project', cwd); }, () => app.runSessionTurn({ sessionId: other.id, message: 'go on', source: 'http', onEvent() {} })); assert.match(put, /only-on-tuesdays-late/); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-late/);
  const again = await note(cwd, 'late'), told = [{ role: 'user', content: 'start' }, asks('1', 'workbench_memory_read', { id: 'late', scope: 'project' }), answers('1', { ok: true, memory: { id: 'late', scope: 'project', body: 'Body late', createdAt: again.createdAt } }), { role: 'assistant', content: 'read' }], sums = happens => { script(async () => { await happens(); return textFrames('s'); }); return app.providerSummaryCall(config.providers[0], told, { config, model: 'fake-model', privacyHistoryOwner: other, memoryOwner: other, promptOverride: 'Summarize.' }); };
  assert.equal((await sums(() => note(cwd, 'unrelated'))).ok, true, 'another note is no matter'); const without = await sums(() => app.deleteMemory('late', 'project', cwd)); assert.deepEqual([without.ok, /taken away/.test(without.error)], [false, true]);
  // Before it goes out: one that was read is deleted or runs out, and it does not go at all.
  const fresh = await note(cwd, 'late'), reads = [told[0], told[1], answers('1', { ok: true, memory: { id: 'late', scope: 'project', body: 'Body late', createdAt: fresh.createdAt } }), told[3]], begins = async happens => { const went = script(() => textFrames('s')), done = await beforeItGoes(happens, () => app.providerSummaryCall(config.providers[0], reads, { config, model: 'fake-model', privacyHistoryOwner: other, memoryOwner: other, promptOverride: 'Summarize.' })); return [done.ok, went.length]; };
  assert.deepEqual(await begins(() => note(cwd, 'unrelated')), [true, 1]); await note(cwd, 'late', { expiresAt: new Date(Date.now() + 1500).toISOString() }); assert.deepEqual(await begins(() => new Promise(done => setTimeout(done, 1700))), [false, 0]); await note(cwd, 'late', { expiresAt: '' }); assert.deepEqual(await begins(() => note(cwd, 'late', { expiresAt: '2020-01-01' })), [false, 0], 'its last day was changed'); await note(cwd, 'late', { expiresAt: '' }); assert.deepEqual(await begins(() => note(cwd, 'late', { description: 'other words' })), [true, 1]); assert.deepEqual(await begins(() => app.deleteMemory('late', 'project', cwd)), [false, 0]);
  const like = await note(cwd, 'late'); reads.splice(1, 2, asks('1', 'workbench_memory_propose', { name: 'x' }), answers('1', { ok: false, duplicate: true, existingId: 'late', existingScope: 'project', existingName: 'Name late', existingCreatedAt: like.createdAt })); assert.deepEqual(await begins(() => app.deleteMemory('late', 'project', cwd)), [false, 0], 'one that was named as too much alike');
  // Something is given meanwhile: no reason to throw it away.
  await change(session.id, cwd, 'allow', one); asked = script(async () => { await change(session.id, cwd, 'give', one); return textFrames('s'); }); assert.equal((await app.providerSummaryCall(config.providers[0], history, { config, model: 'fake-model', privacyHistoryOwner: session, memoryOwner: session, promptOverride: 'Summarize.' })).ok, true);
});

test('a memory runs out, or the steward takes back a sentence, between the making of a request and its way out: another one goes', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'clock' }), config = await app.readConfig(), says = 'smem_' + '8'.repeat(16), his = state => app.stewardMutateMemory(store => { const at = new Date().toISOString(); store.entries = [{ id: says, kind: 'preference', text: 'numbers only-on-tuesdays-his', confidence: 0.6, sourceSessionId: '', sourceSeq: 0, createdAt: at, updatedAt: at, lastUsedAt: '', useCount: 0, state, mergedFrom: [], expiresAt: '', scope: '' }]; return { persist: true, result: true }; });
  await app.mutateConfig(live => { live.stewardEnabledV1 = true; }); await his('active'); await app.storeThreadMemories(session.id, [{ act: 'give', entry: { id: says, scope: 'steward' }, by: 'person' }], cwd, await app.loadMemoryRegistry(cwd)); let put = '';
  let asked = script(() => null); await beforeItGoes(async args => { put = JSON.stringify(args.body); await his('vetoed'); }, () => app.runSessionTurn({ sessionId: session.id, message: 'go on', source: 'http', onEvent() {} })); assert.match(put, /only-on-tuesdays-his/); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-his/);
  const soon = () => note(cwd, 'rule', { type: 'preference', core: true, expiresAt: new Date(Date.now() + 1500).toISOString() }), later = async args => { put = JSON.stringify(args.body); await new Promise(done => setTimeout(done, 1700)); };
  await soon(); asked = script(() => null); await beforeItGoes(later, () => app.runSessionTurn({ sessionId: session.id, message: 'and on', source: 'http', onEvent() {} })); assert.match(put, /only-on-tuesdays-rule/); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-rule/);
  await soon(); asked = script(() => null); await beforeItGoes(later, async () => app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_clock', toolTier: 'read', maxIters: 2, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' })); assert.match(put, /only-on-tuesdays-rule/); assert.equal(asked.length, 1); assert.doesNotMatch(all(asked[0]), /only-on-tuesdays-rule/);
  // What he knows changes, and this thread has nothing of it: once is enough.
  const other = await app.createSession({ cwd, title: 'without' }); let built = 0; asked = script(() => null); await beforeItGoes(async () => { built++; await his('active'); }, () => app.runSessionTurn({ sessionId: other.id, message: 'go on', source: 'http', onEvent() {} })); assert.deepEqual([built, asked.length], [1, 1]); await app.mutateConfig(live => { live.stewardEnabledV1 = false; });
});

test('whoever keeps the notes in a folder of his own deletes one there, or the folder gets another project: a helper and Claude Code go on without it', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'by hand' }), config = await app.readConfig(), rule = await note(cwd, 'rule', { type: 'preference', core: true }), lone = await note(cwd, 'lone', { type: 'preference', core: true });
  const help = async (...steps) => { const asked = script(...steps, () => null); const done = await app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_hand' + (++round), toolTier: 'read', maxIters: 8, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' }); assert.equal(done.ok, true); return asked; };
  const other = callId => toolCallFrames('file_list', { path: cwd }, callId), system = body => textOf(rowsOf(body, 'system')[0]);
  const one = await help(async () => { fs.rmSync(rule.file); return other('f1'); }); assert.match(system(one[0]), /tuesdays-rule/); assert.doesNotMatch(system(one[1]), /tuesdays-rule/); assert.match(system(one[1]), /tuesdays-lone/);
  // Claude Code: between the making of its message and the start of the program.
  const memory = await app.ThreadMemoryHooks.forClaude({ session, cwd, config, preflight: await app.resolveMemoryPreflight(session, cwd, 'zebra', undefined, config, { cliType: 'claude' }), resumed: true }); assert.match(memory.index(memory.core), /\[lone\]/); fs.rmSync(lone.file); await memory.refresh(); assert.doesNotMatch(memory.index(memory.core), /\[lone\]/);
  // Its folder leaves the project without taking anything along: no file of it has changed.
  const shared = folder(); await note(shared, 'theirs', { type: 'preference', core: true }); const joined = await app.changeMemoryFolder(cwd, { action: 'merge', project: app.projectKeyForCwd(shared) }); assert.equal(joined.ok, true, JSON.stringify(joined)); const left = await help(async () => { const done = await app.changeMemoryFolder(cwd, { action: 'separate' }); assert.equal(done.ok, true, JSON.stringify(done)); return other('f2'); });
  assert.match(system(left[0]), /tuesdays-theirs/); assert.doesNotMatch(system(left[1]), /tuesdays-theirs/);
  // One that was read and is gone is looked for once, not before each request.
  const last = await note(cwd, 'last'); let reads = 0; app.__eval('globalThis.__load = loadMemoryRegistry; loadMemoryRegistry = async (...args) => { globalThis.__loads(); return globalThis.__load(...args); }'); app.__eval('globalThis').__loads = () => { reads++; };
  try { const seen = []; await help(() => readCall('last'), async () => { await app.deleteMemory('last', 'project', cwd); return other('f3'); }, () => { seen.push(reads); return other('f4'); }, () => { seen.push(reads); return other('f5'); }, () => { seen.push(reads); return null; }); assert.deepEqual([seen[1] - seen[0], seen[2] - seen[1]], [0, 0], last.id); } finally { app.__eval('loadMemoryRegistry = globalThis.__load'); }
});

test('the library changes while somebody works: a note written in this turn can be read in it, one that was deleted is gone from the next request', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'lib' }), rule = await note(cwd, 'rule', { type: 'preference', core: true }), config = await app.readConfig(); await note(cwd, 'one');
  const turn = script(async () => { await note(cwd, 'fresh'); return toolCallFrames([{ name: 'workbench_memory_read', args: { id: 'fresh', scope: 'project' }, id: 'r1' }, { name: 'workbench_memory_read', args: { id: 'one', scope: 'project' }, id: 'r2' }]); }, async () => { await app.deleteMemory('one', 'project', cwd); return toolCallFrames('workbench_memory_list', {}, 'l1'); }, () => null);
  await app.runSessionTurn({ sessionId: session.id, message: 'work on it', source: 'http', onEvent() {} }); assert.equal(turn.length, 3); assert.match(all(turn[1]), /Body only-on-tuesdays-fresh/); assert.match(all(turn[1]), /Body only-on-tuesdays-one/); assert.doesNotMatch(all(turn[2]), /Body only-on-tuesdays-one/); turn.forEach(paired);
  const asked = script(() => readCall('fresh'), async () => { await app.deleteMemory('rule', 'project', cwd); await app.deleteMemory('fresh', 'project', cwd); return toolCallFrames('workbench_memory_list', {}, 'l2'); }, () => null);
  await app.runSubAgent({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_lib', toolTier: 'read', maxIters: 6, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  assert.match(textOf(rowsOf(asked[1], 'system')[0]), /only-on-tuesdays-rule/); assert.match(all(asked[1]), /Body only-on-tuesdays-fresh/); assert.doesNotMatch(all(asked[2]), /only-on-tuesdays-(?:rule|fresh)/, rule.id); paired(asked[2]);
});

test('a step of a workflow that waits for its turn: what was taken away meanwhile is not in its first request; the rest stands next to the task, before the form of the answer', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'c' }), config = await app.readConfig(), zebra = await note(cwd, 'zebra', { description: 'zebra stripes ' + MARK + 'zebra' }); await note(cwd, 'zebra-two', { description: 'zebra stripes ' + MARK + 'two' });
  const run = async (nodes, meanwhile) => {
    const hold = await app.acquireResourceLease('somebody', [app.normalizeAgentResource('file:' + path.join(cwd, 'x.txt'), cwd)], undefined, null, 0, null, { lifetime: true }), asked = script(() => textFrames('{"colour":"grey"}')); let waits; const waiting = new Promise(done => { waits = done; });
    const going = app.runAgentWorkflow({ parentSession: await app.loadSession(session.id), provider: config.providers[0], config, maxNodes: 2, onEvent: event => { if (event.type === 'agent_resource' && event.state === 'waiting') waits(); }, nodes, permModeOverride: 'bypass', parentEngine: 'openai', parentModel: 'm' });
    await waiting; await meanwhile(); app.releaseResourceLease(hold); await going; return asked;
  };
  const node = { id: 'n1', task: 'zebra stripes', toolTier: 'read', resources: ['file:x.txt'], outputSchema: { type: 'object', properties: { colour: { type: 'string' } } } };
  const before = await run([node], async () => {}), task = textOf(rowsOf(before[0], 'user')[0]); assert.match(task, /only-on-tuesdays-zebra/); assert.match(task, /only-on-tuesdays-two/); assert.ok(task.indexOf('</workbench-memory>') < task.indexOf('JSON Schema') && task.indexOf('zebra stripes') < task.indexOf('<workbench-memory>'), task.slice(0, 1500));
  const after = await run([node], () => change(session.id, cwd, 'take', zebra)); assert.doesNotMatch(all(after[0]), /only-on-tuesdays-zebra/); assert.match(all(after[0]), /only-on-tuesdays-two/);
  // The same for a step that Claude Code does.
  await change(session.id, cwd, 'allow', zebra); fs.rmSync(SAID, { force: true }); const program = { ...node, engine: 'claude', toolTier: 'read' };
  await run([program], async () => {}); assert.match(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-zebra/); fs.rmSync(SAID, { force: true });
  await run([program], () => change(session.id, cwd, 'take', zebra)); assert.doesNotMatch(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-zebra/); assert.match(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-two/);
  // Deleted while it is looked up, right before the program starts.
  fs.rmSync(SAID, { force: true }); const hooks = app.ThreadMemoryHooks, real = hooks.forHelper; hooks.forHelper = async options => { const made = await real(options); if (options.cliType) await app.deleteMemory('zebra-two', 'project', cwd); return made; }; try { await run([program], async () => {}); } finally { hooks.forHelper = real; } assert.match(fs.readFileSync(SAID, 'utf8'), /zebra stripes/); assert.doesNotMatch(fs.readFileSync(SAID, 'utf8'), /only-on-tuesdays-two/);
});

const SUMMARY = '## 任务\n整理\n## 已确认的事实\n一\n## 已修改的文件\n无\n## 当前执行状态\n已完成：一\n正在进行：无\n阻塞：无\n下一步：无\n## 待办\n无\n'.repeat(3);
test('a summary is written from the same conversation that is sent, and thrown away if a memory was taken away while it was written', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'd' }), one = await note(cwd, 'one'), config = await app.readConfig(), provider = config.providers[0];
  const history = [{ role: 'user', content: 'start' }, asks('1', 'workbench_memory_read', { id: 'one', scope: 'project' }), answers('1', { ok: true, memory: { id: 'one', scope: 'project', body: 'Body ' + MARK + 'one', createdAt: one.createdAt } }), { role: 'assistant', content: 'read' }];
  const write = async meanwhile => { const asked = script(async () => { await meanwhile?.(); return textFrames(SUMMARY); }); return { done: await app.providerSummaryCall(provider, history, { config, model: 'fake-model', privacyHistoryOwner: session, memoryOwner: session, promptOverride: 'Summarize.' }), asked }; };
  const first = await write(); assert.equal(first.done.ok, true, JSON.stringify(first.done).slice(0, 300)); assert.match(JSON.stringify(first.asked), /only-on-tuesdays-one/);
  const cut = await write(() => change(session.id, cwd, 'take', one)); assert.equal(cut.done.ok, false); assert.match(cut.done.error, /taken away/);
  const after = await write(); assert.equal(after.done.ok, true); assert.doesNotMatch(JSON.stringify(after.asked), /only-on-tuesdays-one/);
  // The one that goes on asking behind the last request.
  await change(session.id, cwd, 'allow', one); const ask = async meanwhile => { app.summaryRequestBuilders.set(session, async () => ({ url: fake.url + '/v1/chat/completions', headers: {}, body: { model: 'fake-model', stream: false, messages: [{ role: 'user', content: 'x' }] } })); script(async () => { await meanwhile?.(); return textFrames(SUMMARY); }); app.__eval('validateStructuredSummary = () => true');
    return app.prefixSummaryCall(session, provider, history, { model: 'fake-model', config, auxCtx: { trigger: 't' }, upto: history.length, targetTokens: 500, promptTokensEst: 10 }); };
  const whole = await ask(); assert.equal(whole.ok, true, JSON.stringify(whole).slice(0, 400)); assert.equal((await ask(() => change(session.id, cwd, 'take', one))).ok, false);
  // What that one really puts together, in a turn: the prompt and the rows as they are now.
  await change(session.id, cwd, 'allow', one); await change(session.id, cwd, 'give', one); let made = ''; script(() => readCall('one'), async () => { const live = app.activeChildren.get(session.id).session, build = async () => JSON.stringify((await app.summaryRequestBuilders.get(live)({ instruction: 'sum it up', upto: live.providerHistory.length })).body); assert.match(await build(), /only-on-tuesdays-one/); await change(session.id, cwd, 'take', one); made = await build(); return textFrames('ok'); });
  await app.runSessionTurn({ sessionId: session.id, message: 'read it', source: 'http', onEvent() {} }); assert.match(made, /sum it up/); assert.doesNotMatch(made, /only-on-tuesdays-one/);
  // The library has changed since the last request, and then once more before this one goes out.
  await change(session.id, cwd, 'allow', one); await change(session.id, cwd, 'give', one); const gone = await note(cwd, 'gone'); await change(session.id, cwd, 'give', gone); let sums = 0, result = null; made = '';
  script(() => toolCallFrames([{ name: 'workbench_memory_read', args: { id: 'gone', scope: 'project' }, id: 'g1' }, { name: 'workbench_memory_read', args: { id: 'one', scope: 'project' }, id: 'g2' }]), async request => {
    const live = app.activeChildren.get(session.id).session, sum = () => app.prefixSummaryCall(live, provider, live.providerHistory, { model: 'fake-model', config, auxCtx: { trigger: 't' }, upto: live.providerHistory.length, targetTokens: 500, promptTokensEst: 10 }), usual = step; assert.match(all(request.body), /Body only-on-tuesdays-gone/); await app.deleteMemory('gone', 'project', cwd);
    step = async inner => { sums++; made = all(inner.body); return textFrames(SUMMARY); }; const first = await sum(); assert.equal(first.ok, true, JSON.stringify(first).slice(0, 300));
    result = await beforeItGoes(() => app.deleteMemory('one', 'project', cwd), sum); step = usual; return textFrames('ok'); });
  await app.runSessionTurn({ sessionId: session.id, message: 'read both', source: 'http', onEvent() {} }); assert.doesNotMatch(made, /only-on-tuesdays-gone/); assert.match(made, /Body only-on-tuesdays-one/); assert.deepEqual([sums, result?.ok], [1, false]); assert.match(result.error, /taken away/);
  // A memory that only stood in front of the conversation is deleted while the answer is being written; another one that is not in it is no matter.
  for (const [id, good] of [['front', false], ['aside', true]]) { await note(cwd, 'front'); const near = await app.createSession({ cwd, title: 'front' }); await change(near.id, cwd, 'give', await note(cwd, 'front')); await note(cwd, 'aside'); let got = null, was = '';
    script(async () => { const live = app.activeChildren.get(near.id).session, usual = step; step = async inner => { was = all(inner.body); await app.deleteMemory(id, 'project', cwd); return textFrames(SUMMARY); }; got = await app.prefixSummaryCall(live, provider, live.providerHistory, { model: 'fake-model', config, auxCtx: { trigger: 't' }, upto: live.providerHistory.length, targetTokens: 500, promptTokensEst: 10 }); step = usual; return textFrames('ok'); });
    await app.runSessionTurn({ sessionId: near.id, message: 'go on', source: 'http', onEvent() {} }); assert.match(was, /only-on-tuesdays-front/); assert.equal(got.ok, good, id + JSON.stringify(got).slice(0, 200)); if (!good) assert.match(got.error, /taken away/); }
  // Of a conversation of a helper: what counts is the thread it works for.
  const asked = script(() => textFrames(SUMMARY)); await app.providerSummaryCall(provider, history, { config, model: 'fake-model', privacyHistoryOwner: {}, memoryOwner: session, promptOverride: 'Summarize.' }); assert.ok(asked.length); assert.doesNotMatch(JSON.stringify(asked), /only-on-tuesdays-one/);
});

test('what a memory tool gave back is not recalled, not found by a search, not named with a reference, and not shown by a tool that reads threads', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'e' }), long = 'x'.repeat(3000);
  const history = [asks('1', 'workbench_memory_read', { id: 'one' }), answers('1', { ok: true, memory: { id: 'one', scope: 'project', body: MARK + 'one' + long } }), asks('2', 'file_read', { path: 'a' }), answers('2', { ok: true, content: 'a page ' + long })], config = { ...await app.readConfig(), runtimeObservationReducerV1: true, runtimeObservationRecallV1: true };
  const prefix = await app.writeHistorySnapshot(session.id, 1, history, true), ref = i => prefix + ':' + i + ':' + require('node:crypto').createHash('sha256').update(history[i].content).digest('hex').slice(0, 16);
  assert.match(prefix, /^history:1:/); assert.equal((await app.rehydrateObservation(session.id, ref(1))).error, 'memory answer'); assert.equal((await app.rehydrateObservation(session.id, ref(3))).ok, true);
  const index = app.buildCompactionToolIndex(history, { rawRefPrefix: prefix, rawRefLookup: new Map([[ref(1), 'history:v2:' + 'a'.repeat(32) + '.a.b.c'], [ref(3), 'history:v2:' + 'b'.repeat(32) + '.a.b.c']]), config }); assert.match(index, /- file_read [^\n]*rawRef=history:v2:b/); assert.match(index, /- workbench_memory_read/); assert.doesNotMatch(index, /history:v2:a/);
  const shown = app.stewardToolCallText({ name: 'workbench_memory_read', input: { id: 'one' }, result: { ok: true, memory: { body: MARK + 'one' } } }); assert.doesNotMatch(shown, /only-on-tuesdays/); assert.match(app.stewardToolCallText({ name: 'file_read', input: {}, result: { content: 'a page' } }), /a page/);
});

test('Claude Code: taken away while the message is prepared - it is in no part of it, and the message says so; a command is told beside it', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'f' }), one = await note(cwd, 'one'), rule = await note(cwd, 'rule', { type: 'preference', core: true }); await change(session.id, cwd, 'give', one);
  await app.mutateSession(session.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; });
  const say = async message => { fs.rmSync(SAID, { force: true }); await app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent() {} }); return { said: fs.readFileSync(SAID, 'utf8'), system: String(JSON.parse(fs.readFileSync(ARGS, 'utf8'))[JSON.parse(fs.readFileSync(ARGS, 'utf8')).indexOf('--append-system-prompt') + 1]) }; };
  const first = await say('hello'); assert.match(first.said, /only-on-tuesdays-one/); assert.match(first.said, /\[rule\]/); assert.doesNotMatch(first.said, /拿掉了/); const knows = async () => (await app.threadMemoryView(await app.loadSession(session.id), await app.readConfig())).stillKnows; assert.equal(await knows(), false);
  // The last thing before the program starts.
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'take-away', timeoutMs: 2000, beforeModelCall: async () => { app.AgentLoopHooks.unregisterAgentLoopHook('take-away'); await change(session.id, cwd, 'take', one); await change(session.id, cwd, 'take', rule); } });
  const second = await say('go on'); assert.match(second.said, /go on/); assert.doesNotMatch(second.said, /only-on-tuesdays/); assert.match(second.said, /拿掉了[^\n"]*one[^\n"]*rule/); assert.equal(await knows(), true, 'the window says that it may still know them');
  const command = await say('/review'); assert.match(JSON.parse(command.said).message.content[0].text, /^\/review/); assert.match(command.system, /拿掉了[^\n]*one, rule/); assert.doesNotMatch((await say('plain')).system, /拿掉了/);
  // More than there is room for in the system text: all earlier ones are out. In a message every one of them is named.
  await app.mutateSession(session.id, live => { live.memoryExclusions = Array.from({ length: 200 }, (_, i) => ({ id: 'taken-away-long-ago-' + i, scope: 'project' })); }, { saveOpts: { threadMemory: true } });
  const many = await say('/review'); assert.match(many.system, /200 条记忆[^\n]*一律不算数/); const named = (await say('on')).said; for (const i of [0, 21, 199]) assert.ok(named.includes('taken-away-long-ago-' + i), String(i));
  // What the steward had given and took back leaves no name behind: a command is told which ones still count, and the window says that it may still know the others.
  const lent = await app.createSession({ cwd, title: 'lent' }), by = async (act, entry) => assert.equal((await app.storeThreadMemories(lent.id, [{ act, entry: { id: entry.id, scope: 'project', born: entry.createdAt }, by: 'steward' }], cwd, await app.loadMemoryRegistry(cwd))).results[0].fields !== undefined, true); await app.mutateSession(lent.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; });
  const to = async message => { await app.runSessionTurn({ sessionId: lent.id, message, source: 'http', onEvent() {} }); return String(JSON.parse(fs.readFileSync(ARGS, 'utf8'))[JSON.parse(fs.readFileSync(ARGS, 'utf8')).indexOf('--append-system-prompt') + 1]); }, unsure = async () => (await app.threadMemoryView(await app.loadSession(lent.id), await app.readConfig())).stillKnows;
  await by('give', one); const two = await note(cwd, 'two'); await by('give', two); await to('hello'); assert.equal(await unsure(), false); await by('take', two); assert.match(await to('/review'), /只有这几条还算数:one/); await by('take', one); assert.equal(await unsure(), true); assert.match(await to('/review'), /都已经收回/);
  // One that has run out does not count any more, for a command as little as for a message.
  await by('give', one); await note(cwd, 'two', { expiresAt: '2020-01-01' }); await by('give', two); assert.match(await to('/review'), /只有这几条还算数:one/); await note(cwd, 'two', { expiresAt: '' });
  await change(session.id, cwd, 'off'); assert.match((await say('/review')).system, /关闭工作台记忆/);
  // Long instructions of his own are cut at their end. What does not count any more is not among what is cut.
  await app.mutateConfig(live => { live.appendSystemPrompt = 'Mind this. '.repeat(700); }); try { await change(session.id, cwd, 'auto'); await app.mutateSession(session.id, live => { live.memoryExclusions = [{ id: 'one', scope: 'project' }]; }, { saveOpts: { threadMemory: true } }); const full = await say('/review'); assert.match(full.system, /拿掉了[^\n]*one/); assert.match(full.system, /Mind this/); assert.ok(full.system.length <= 8000, String(full.system.length)); } finally { await app.mutateConfig(live => { live.appendSystemPrompt = ''; }); }
});

test('Claude Code at work: a word that is put in, and the answer to its question, take along what the thread was given or has lost meanwhile, once; nothing if nothing is different', async () => {
  const cwd = folder(), one = await note(cwd, 'one'), two = await note(cwd, 'two'), CAP = path.join(root, 'steer.txt'), until = async what => { for (let i = 0; i < 400; i++) { const got = what(); if (got) return got; await new Promise(done => setTimeout(done, 25)); } throw new Error('waited in vain: ' + what); };
  const at = async (scene, message, during) => { const session = await app.createSession({ cwd, title: scene }); await change(session.id, cwd, 'give', one); await app.mutateSession(session.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; }); Object.assign(process.env, { WCW_FAKE_SCENARIO: scene, WCW_FAKE_STEER_CAPTURE: CAP }); const events = [];
    try { const turn = app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent(event) { events.push(event); } }); await during(session.id, events); await turn; return events; } finally { delete process.env.WCW_FAKE_SCENARIO; delete process.env.WCW_FAKE_STEER_CAPTURE; } };
  await at('steer', 'work', async (id, events) => { await until(() => events.some(event => /delta|text/.test(event.type) && /正在处理/.test(JSON.stringify(event)))); const say = async text => { const done = await app.__eval('steerSessionCore')({ sessionId: id, text }); assert.equal(done.body?.injected, true, JSON.stringify(done)); };
    await note(cwd, 'unrelated'); await say('first'); await change(id, cwd, 'take', one); await change(id, cwd, 'give', two); await say('second'); await say('third'); });
  const said = fs.readFileSync(CAP, 'utf8').split('\n').map(line => JSON.parse(line).message.content.map(part => part.text)); assert.deepEqual(said.map(parts => parts[0]), ['first', 'second', 'third'].map(text => '[用户插话] ' + text)); assert.deepEqual(said.map(parts => parts.length), [1, 2, 1], 'the same is not said twice');
  assert.match(said[1][1], /only-on-tuesdays-two/); assert.doesNotMatch(said[1][1], /only-on-tuesdays-one/); assert.match(said[1][1], /拿掉了[^\n]*one/);
  const events = await at('ask', 'choose', async (id, seen) => { const asked = await until(() => seen.find(event => event.type === 'ask_user')); await change(id, cwd, 'take', one); const done = await app.__eval('decideIntervention')({ missionId: id, interventionId: asked.questionId, payload: { action: 'answer', normalizedAnswer: app.__eval('normalizeQuestionAnswer')({ content: 'Vue', answers: [] }, app.__eval('pendingQuestions').get(asked.questionId).questions) }, source: 'legacy_question', fromWindow: true, contractRequest: false }); assert.equal(done.status, 200, JSON.stringify(done)); });
  const heard = events.map(event => JSON.stringify(event)).join('\n'); assert.match(heard, /Vue/); assert.match(heard, /拿掉了[^\n]{0,80}one/, 'it repeats what it was told');
});

test('Claude Code: what it was given stands in its conversation; deleted, run out, or read with a tool and then deleted, each one is named from then on, and the window says that it may still know it', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'told' }); for (const id of ['rule', 'brief']) await note(cwd, id, { type: 'preference', core: true }); await note(cwd, 'manual'); await app.mutateSession(session.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; });
  const say = async message => { fs.rmSync(SAID, { force: true }); await app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent() {} }); const argv = JSON.parse(fs.readFileSync(ARGS, 'utf8')); return { said: fs.readFileSync(SAID, 'utf8'), system: String(argv[argv.indexOf('--append-system-prompt') + 1]) }; }, knows = async () => (await app.threadMemoryView(await app.loadSession(session.id), await app.readConfig())).stillKnows, old = /(?:已经删除、过期或者收回)[^\n"]*?:([^\n"\\]*)/;
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'reads', timeoutMs: 2000, beforeModelCall: async () => {} }); const first = await say('hello'); app.AgentLoopHooks.unregisterAgentLoopHook('reads'); assert.match(first.said, /\[rule\]/); assert.doesNotMatch(first.said, old); assert.equal(await knows(), false); assert.doesNotMatch((await say('and on')).said, old, 'nothing is gone');
  await app.deleteMemory('rule', 'project', cwd); assert.equal(await knows(), true); const gone = await say('go on'); assert.equal(old.exec(gone.said)?.[1], 'rule'); assert.equal(old.exec((await say('/review')).system)?.[1], 'rule'); await note(cwd, 'brief', { type: 'preference', core: true, expiresAt: '2020-01-01' }); assert.equal(old.exec((await say('and on')).said)?.[1], 'rule, brief');
  // Another one is written under that name: it counts, and the former one does not. What the person took away is said once, and as that.
  await new Promise(done => setTimeout(done, 5)); const again = await note(cwd, 'rule', { type: 'preference', core: true, description: 'says the new one' }); assert.match((await say('once more')).said, /收回了[^\n"]*rule\(以前的那一条\), brief/); await change(session.id, cwd, 'take', { id: 'brief', scope: 'project', createdAt: (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'brief').createdAt }); const taken = (await say('on')).said; assert.match(taken, /拿掉了[^\n"]*:brief/); assert.doesNotMatch(taken, /收回了[^\n"]*brief/); await change(session.id, cwd, 'allow', { id: 'brief', scope: 'project', createdAt: '' });
  // Switched off, nothing counts; and a conversation that begins anew has been given nothing.
  await change(session.id, cwd, 'off'); assert.doesNotMatch((await say('off')).said, old); await change(session.id, cwd, 'auto'); await app.deleteMemory('rule', 'project', cwd); await app.mutateSession(session.id, live => { live.claudeSessionId = null; }); assert.equal(await knows(), false); assert.doesNotMatch((await say('anew')).said, old, again.id); assert.doesNotMatch((await say('and further')).said, old);
  // What it reads with a tool stands there as well.
  const config = await app.readConfig(), thread = await app.loadSession(session.id), made = async () => app.ThreadMemoryHooks.forClaude({ session: thread, cwd, config, preflight: await app.resolveMemoryPreflight(thread, cwd, 'zebra', undefined, config, { cliType: 'claude' }), resumed: true }), memory = await made(); memory.handed(); assert.equal(await memory.news(), null);
  app.activeChildren.set(thread.id, { kind: 'claude', session: thread, memoryRead: memory.read }); try { const read = await app.__eval('readWorkbenchMemory')({ id: 'manual', scope: 'project' }, { session: thread, config, workingDir: cwd }); assert.equal(read.ok, true, JSON.stringify(read)); } finally { app.activeChildren.delete(thread.id); } assert.equal(await memory.news(), null); assert.deepEqual(thread.claudeMemoryTold.map(row => row.id), ['manual']);
  await app.deleteMemory('manual', 'project', cwd); const news = await memory.news(); assert.equal(old.exec(news.text)?.[1], 'manual'); news.told(); assert.equal(await memory.news(), null, 'once in this turn'); assert.equal(old.exec((await made()).turn())?.[1], 'manual', 'and in the next message');
  // It cannot be read at this moment: nobody says that it is gone. However many there were: the last ones of them.
  app.__eval('globalThis.__load = loadMemoryRegistry; loadMemoryRegistry = async (...args) => Object.assign(await globalThis.__load(...args), { unread: true })'); try { assert.doesNotMatch((await made()).turn(), old); } finally { app.__eval('loadMemoryRegistry = globalThis.__load'); }
  for (let i = 0; i < 140; i++) memory.read({ id: 'n' + i, scope: 'project', createdAt: '2026-01-01T00:00:00.000Z', file: path.join(cwd, 'n.md') }); assert.deepEqual([thread.claudeMemoryTold.length, thread.claudeMemoryTold.at(-1).id], [128, 'n139']);
});

test('Claude Code: two notes of one id, one of this project and one for all: each is called by its place, in what counts and in what does not', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'twins' }), config = await app.readConfig(); for (const scope of ['project', 'global']) assert.equal((await app.saveMemory({ id: 'units', scope, type: 'lesson', name: 'units', description: 'for ' + scope, body: 'x' }, cwd)).ok, true);
  const notes = (await app.loadMemoryRegistry(cwd)).filter(row => row.id === 'units'), of = scope => notes.find(row => row.scope === scope); for (const scope of ['project', 'global']) await change(session.id, cwd, 'give', of(scope));
  const thread = Object.assign(await app.loadSession(session.id), { turnSeq: 1 }), memory = await app.ThreadMemoryHooks.forClaude({ session: thread, cwd, config, preflight: await app.resolveMemoryPreflight(thread, cwd, 'zebra', undefined, config, { cliType: 'claude' }), resumed: true }); memory.handed(); await app.mutateSession(session.id, live => { live.turnSeq = 1; });
  await change(session.id, cwd, 'take', of('project')); const news = await memory.news(); assert.match(news.text, /for global/); assert.match(news.text, /拿掉了[^\n]*:project:units$/m); assert.match(memory.slash(), /还算数:global:units。[^]*拿掉了[^\n]*:project:units$/m); await app.deleteMemory('units', 'global', cwd);
});

test('a step of a workflow that Claude Code does: a word that is put in takes along what the thread was given or has lost meanwhile, once', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'step words' }), config = await app.readConfig(), zebra = await note(cwd, 'zebra', { description: 'zebra stripes ' + MARK + 'zebra' }), two = await note(cwd, 'two'), CAP = path.join(root, 'step.txt'), queue = [], events = []; Object.assign(process.env, { WCW_FAKE_SCENARIO: 'steer', WCW_FAKE_STEER_CAPTURE: CAP });
  const until = async what => { for (let i = 0; i < 1200; i++) { if (what()) return; await new Promise(done => setTimeout(done, 25)); } throw new Error('waited in vain: ' + what); }, heard = n => until(() => events.filter(event => event.type === 'subagent_steered').length === n), put = async (n, text) => { queue.push(text); await heard(n); };
  try {
    const going = app.runSubAgent({ parentSession: await app.loadSession(session.id), engine: 'claude', provider: config.providers[0], config, task: 'zebra stripes', stepMemory: { words: 'zebra stripes', cwd, before: '' }, agentKey: 'n1', subagentId: 'sub_words', toolTier: 'read', onEvent: event => events.push(event), depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass', getSteer: () => queue.splice(0), cwd });
    await put(1, 'first'); await change(session.id, cwd, 'take', zebra); await change(session.id, cwd, 'give', two); await put(2, 'second'); await put(3, 'third'); await going;
  } finally { delete process.env.WCW_FAKE_SCENARIO; delete process.env.WCW_FAKE_STEER_CAPTURE; }
  const said = fs.readFileSync(CAP, 'utf8').split('\n').map(line => JSON.parse(line).message.content.map(part => part.text)); assert.deepEqual(said.map(parts => [/first|second|third/.exec(parts[0])[0], parts.length]), [['first', 1], ['second', 2], ['third', 1]]);
  assert.match(said[1][1], /only-on-tuesdays-two/); assert.doesNotMatch(said[1][1], /only-on-tuesdays-zebra/); assert.match(said[1][1], /收回了[^\n]*:zebra/);
});

test('a core memory runs out while a helper or Claude Code is at work: the one that waited for its place has it now', async () => {
  const cwd = folder(), config = { ...await app.readConfig(), coreMemoryMaxItemsV1: 1 }, session = await app.createSession({ cwd, title: 'one place' }), soon = () => new Date(Date.now() + 1200).toISOString(); await app.mutateConfig(live => { live.coreMemoryMaxItemsV1 = 1; });
  try {
    await note(cwd, 'second', { type: 'preference', core: true }); const fill = async () => note(cwd, 'first', { type: 'preference', core: true, importance: 'important', expiresAt: soon() }); await fill();
    const memory = await app.ThreadMemoryHooks.forClaude({ session, cwd, config, preflight: await app.resolveMemoryPreflight(session, cwd, 'zebra', undefined, config, { cliType: 'claude' }), resumed: true }), helper = await app.ThreadMemoryHooks.forHelper({ parentSession: session, cwd, config, task: 'look' }); memory.handed();
    assert.match(memory.core, /\[first\]/); assert.doesNotMatch(memory.core, /\[second\]/); assert.deepEqual(helper.core().map(row => row.id), ['first']); await new Promise(done => setTimeout(done, 1400));
    await helper.refresh(); helper.changed(); assert.deepEqual(helper.core().map(row => row.id), ['second']); const news = await memory.news(); assert.match(news.text, /\[second\]/); assert.match(news.text, /收回了[^\n]*:first/);
  } finally { await app.mutateConfig(live => { live.coreMemoryMaxItemsV1 = 200; }); }
});

test('a request is put together anew for what can stand in it: a note of another project is no matter, a whole project that is cleared is', async () => {
  const cwd = folder(), far = folder(), session = await app.createSession({ cwd, title: 'own' }), own = await note(cwd, 'own'), theirs = await note(far, 'theirs'), watch = (notes = () => [own]) => app.ThreadMemoryHooks.watch(session, notes);
  let moved = watch(), any = app.ThreadMemoryHooks.watch(session); await note(far, 'theirs', { body: 'other words' }); assert.deepEqual([moved(), any()], [false, true], theirs.id); await note(cwd, 'own', { body: 'other words' }); assert.equal(moved(), true);
  moved = watch(); const cleared = await app.changeMemoryFolder(cwd, { action: 'delete', expect: 1, keepProject: true }); assert.equal(cleared.ok, true, JSON.stringify(cleared)); assert.equal(moved(), true);
});

test('found by the words of the message, then two projects are put together: it is still the note that was found, and not the one that had its id in the other folder', async () => {
  const [a, b] = [folder(), folder()], config = await app.readConfig(), by = async (cwd, text) => { const made = await note(cwd, 'units', { description: text, body: text }); fs.writeFileSync(made.file, fs.readFileSync(made.file, 'utf8').replace(/createdAt: .*/, 'createdAt: 2026-01-01')); }; await by(a, 'metric'); await by(b, 'imperial');
  const merged = await app.changeMemoryFolder(a, { action: 'merge', project: app.projectKeyForCwd(b) }); assert.equal(merged.ok, true, JSON.stringify(merged)); const session = await app.createSession({ cwd: a, title: 'found' }), notes = (await app.loadMemoryRegistry(a)).filter(row => row.scope === 'project'); assert.equal(notes.length, 2);
  for (const text of ['metric', 'imperial']) { const was = notes.find(row => row.description === text), again = await app.ThreadMemoryHooks.selectedAgain({ session, cwd: a, config, was: [was], from: { found: new Set(['project:' + was.id]), fills: new Set() }, asked: new Set() }); assert.deepEqual(again.entries.map(row => row.description), [text]); }
});

test('Claude Code: a memory for every thread that is there only now goes along, also if the part that is sent once is not sent this time; one that is deleted in the very last moment does not', async () => {
  const cwd = folder(), session = await app.createSession({ cwd, title: 'claude core' }), config = await app.readConfig(), preflight = await app.resolveMemoryPreflight(session, cwd, 'zebra', undefined, config, { cliType: 'claude' }), memory = await app.ThreadMemoryHooks.forClaude({ session, cwd, config, preflight, resumed: true });
  assert.deepEqual([memory.core, memory.index(''), memory.index('<x/>')], ['', '', '<x/>']); await note(cwd, 'rule', { type: 'preference', core: true }); await memory.refresh(); assert.match(memory.index(''), /\[rule\]/); assert.match(memory.index('<x/>'), /^<x\/>[^]*\[rule\]/);
  await app.deleteMemory('rule', 'project', cwd); assert.deepEqual([memory.index(''), memory.index('<x/>')], ['', '<x/>']);
  // A command stays a command, whatever is there only now.
  await app.mutateSession(session.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; }); app.AgentLoopHooks.registerAgentLoopHook({ id: 'core-now', timeoutMs: 2000, beforeModelCall: async () => { app.AgentLoopHooks.unregisterAgentLoopHook('core-now'); await note(cwd, 'rule', { type: 'preference', core: true }); } });
  fs.rmSync(SAID, { force: true }); await app.runSessionTurn({ sessionId: session.id, message: '/review', source: 'http', onEvent() {} }); assert.match(JSON.parse(fs.readFileSync(SAID, 'utf8')).message.content[0].text, /^\/review/); assert.equal((await app.loadMemoryRegistry(cwd)).some(row => row.id === 'rule'), true);
});

test('a step that works in a copy of the folder: the text for a summary is made with the memories of the folder itself', async () => {
  const cwd = folder(), copy = folder(), session = await app.createSession({ cwd, title: 'copy' }), one = await note(cwd, 'one'), config = { ...await app.readConfig() }, asked = [], helperAt = [];
  app.__eval('globalThis.__sum = providerSummaryCall; providerSummaryCall = async (provider, history, opts) => { globalThis.__asked(opts.memoryOwner); return { ok: false, error: "no" }; }; globalThis.__sub = maybeCompactSubHistory; maybeCompactSubHistory = async opts => { globalThis.__at(opts.memoryAt); return false; }'); Object.assign(app.__eval('globalThis'), { __asked: owner => asked.push(owner), __at: at => helperAt.push(at) });
  try {
    const sub = [{ role: 'user', content: 'start' }, ...Array.from({ length: 30 }, (_, i) => [{ role: 'assistant', content: 'answer ' + 'word '.repeat(4000) + i }, { role: 'user', content: 'go on ' + i }]).flat()];
    await app.__eval('globalThis.__sub')({ subHistory: sub, sys: '', provider: { ...config.providers[0], contextWindow: 32000, models: [{ id: 'fake-model', contextWindow: 32000 }] }, subModel: 'fake-model', config, onEvent() {}, subagentId: 's1', parentSession: { ...session, cwd: copy }, memoryAt: { cwd }, tools: [], state: {}, canRecall: false });
    script(() => null); await app.runSubAgent({ parentSession: { ...await app.loadSession(session.id), cwd: copy }, stepMemory: { words: 'x', cwd, before: '' }, provider: config.providers[0], config, task: 'look it up', agentKey: 'h', subagentId: 'sub_copy', toolTier: 'read', maxIters: 2, onEvent() {}, depth: 1, ctrl: new AbortController(), permModeOverride: 'bypass' });
  } finally { app.__eval('providerSummaryCall = globalThis.__sum; maybeCompactSubHistory = globalThis.__sub'); }
  assert.deepEqual([asked.map(owner => [owner.id, owner.cwd]), helperAt.map(at => at.cwd)], [[[session.id, cwd]], [cwd]], one.id);
});
