'use strict';
// Small files that the program owns: tasks, own templates (playbooks), own workflows, and the conversations with the steward that were put away.
// Real functions of the program on an invented data folder. A restart is a second copy of the program on the same folder.
// Held elsewhere: the routes and the built-in templates (playbooks.e2e, agent-workflow-templates.e2e), the turns of the steward (steward-runner.e2e, steward-new-conversation.e2e).
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 小件-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
// 02 tasks and chats, 06 templates, 08 workflows, 13m and 13q the steward. Moved names are changed here only.
const NAMES = ['paths', 'readConfig', 'flushWorkbenchLogs', 'flushSessionIndex', 'sessionWriteChains', 'loadSession', 'mutateSession', 'rewindSession', 'writeSessionNotes', 'readSessionNotes',
  'missionContainerPath', 'readMissionContainer', 'listMissionContainers', 'missionIndexAdd', 'missionIndexRemove', 'saveUserPlaybook', 'loadAllPlaybooks', 'normalizePlaybook',
  'saveAgentWorkflow', 'getAgentWorkflowLayers', 'projectAgentWorkflowsFile', 'ensureStewardSession', 'stewardRunnerRuntime', 'stewardVisitsDir', 'stewardArchiveConversation', 'stewardResetConversation'];
let api = null; const PROVIDER = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', model: 'm', models: [{ id: 'm' }] };
const settle = async () => { await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); await api.flushWorkbenchLogs({ allowFailure: true }); };
async function restart() {
  if (api) await settle(); api = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true });
  for (const name of ['detectClaudePath']) api.__eval(name + " = () => ''");     // asking this computer for its CLI takes seconds
}

// ---- the disk: `disk(what, file)` hears of every step on a file before it happens and can hold it back or make it fail
const STEPS = ['open', 'readFile', 'rename', 'unlink'], real = Object.fromEntries(STEPS.map(name => [name, fsp[name]])); let disk = null;
for (const name of STEPS) fsp[name] = async (...args) => { if (disk) await disk(name, String(name === 'rename' ? args[1] : args[0])); return real[name](...args); };
const fails = code => { throw Object.assign(Error(code), { code }); }, fullFor = file => { disk = (what, name) => { if (what === 'rename' && name === file) fails('ENOSPC'); }; }, heldFor = file => { disk = (what, name) => { if (name === file && what !== 'rename') fails('EBUSY'); }; };
const wipe = () => fs.rmSync(path.join(root, '数据'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
runner.beforeEach(async () => {
  disk = null; if (api) await settle(); wipe(); await restart(); for (const dir of [api.paths.logs, api.paths.playbooks, api.paths.agentWorkflows, api.paths.sessions, path.dirname(api.missionContainerPath('x'))]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: root, stewardEnabledV1: true, stewardProviderId: 'fake', activeProvider: 'fake', providers: [PROVIDER], desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }));
});
runner.after(async () => { disk = null; await settle(); Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const read = file => fs.readFileSync(file, 'utf8'), json = file => JSON.parse(read(file)), pretty = value => JSON.stringify(value, null, 2), files = dir => fs.readdirSync(dir).sort(), sorted = rows => Array.from(rows).sort();

// ==== tasks
const TASK = { schema: 1, missionId: 'mission_a', title: '搬家', goal: '三月前搬完\n每周看一次', acceptance: [{ id: 'acc_1', text: '订车', done: true, doneAt: '2026-01-03T00:00:00.000Z' }, { id: 'acc_2', text: '打包', done: false }],
  cwd: 'D:/搬家', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', sessionIds: ['sess_1', 'sess_2'] };

test('a task from an earlier version is read whole; one that is damaged is set aside with all its bytes and costs no other task, and one that another program holds is only missing until it is free', async () => {
  const task = (id, more = {}) => ({ ...TASK, missionId: id, ...more }), put = (id, text) => fs.writeFileSync(api.missionContainerPath(id), text), { schema, ...older } = TASK, ids = async () => (await api.listMissionContainers()).map(row => row.missionId);
  put('mission_a', JSON.stringify({ ...older, budget: { maxCost: 5, currency: 'USD' } }));   // its limit on money is dropped
  put('mission_b', pretty(task('mission_b', { updatedAt: '2026-05-01T00:00:00.000Z', archivedAt: '2026-05-01T00:00:00.000Z' })));
  assert.deepEqual(await api.readMissionContainer('mission_a'), TASK); assert.equal((await api.readMissionContainer('mission_b')).archivedAt, '2026-05-01T00:00:00.000Z'); assert.deepEqual(await ids(), ['mission_b', 'mission_a'], 'the last changed first');
  heldFor(api.missionContainerPath('mission_a')); assert.deepEqual(await ids(), ['mission_b']); disk = null; assert.deepEqual(await ids(), ['mission_b', 'mission_a']);
  const damaged = { half: '{"title":"半', list: '[]', empty: '{}' }; for (const [id, text] of Object.entries(damaged)) put('mission_' + id, text); assert.deepEqual(await ids(), ['mission_b', 'mission_a']);
  for (const [id, text] of Object.entries(damaged)) assert.equal(read(api.missionContainerPath('mission_' + id) + '.corrupt'), text); assert.deepEqual(files(path.dirname(api.missionContainerPath('x'))).filter(name => name.endsWith('.json')), ['mission_a.json', 'mission_b.json']);
});

test('threads that join a task at the same moment are all in it, once and after a restart too, in readable JSON; on a full disk the task stays as it was', async () => {
  const file = api.missionContainerPath('mission_a'), more = Array.from({ length: 20 }, (_, i) => 'sess_n' + i), all = [...TASK.sessionIds, ...more], threads = async () => (await api.readMissionContainer('mission_a')).sessionIds; fs.writeFileSync(file, JSON.stringify(TASK));
  await Promise.all([...more, 'sess_n3'].map(id => api.missionIndexAdd('mission_a', id))); await restart(); assert.deepEqual(await threads(), all); const stored = json(file); assert.equal(read(file), pretty(stored)); assert.deepEqual({ ...stored, updatedAt: '' }, { ...TASK, sessionIds: all, updatedAt: '' });
  const before = read(file); fullFor(file); await assert.rejects(api.missionIndexRemove('mission_a', 'sess_1'), { code: 'ENOSPC' }); disk = null; assert.equal(read(file), before); assert.deepEqual(files(path.dirname(file)), ['mission_a.json']);
  await Promise.all(all.slice(1).map(id => api.missionIndexRemove('mission_a', id))); assert.deepEqual(await threads(), ['sess_1']);
});

// ==== own templates
const book = (id, more = {}) => ({ id, title: '周报 ' + id, promptTemplate: '写 {topic} 的周报', inputs: [{ key: 'topic', label: '主题', type: 'text' }], ...more }), own = async () => sorted((await api.loadAllPlaybooks()).filter(row => !row.builtin).map(row => row.id));

test('own templates are found under any file name and from any editor, also large ones; one that is damaged or held by another program costs only itself', async () => {
  const put = (name, bytes) => { fs.writeFileSync(path.join(api.paths.playbooks, name), bytes); return path.join(api.paths.playbooks, name); }, text = (id, more) => JSON.stringify(book(id, more));
  put('Mein Bericht 周报.json', '\uFEFF' + text('bom')); put('Unicode Name.JSON', Buffer.from('\uFEFF' + text('unicode', { legacyData: { workData: 2 } }), 'utf16le')); const held = put('plain.json', text('plain', { note: 'speaks of "workData": 3' }));
  const large = put('groß.json', text('large', { notes: '中文😀'.repeat(150000) })); assert.ok(fs.statSync(large).size > 1024 * 1024); const all = ['bom', 'large', 'plain', 'unicode']; assert.deepEqual(await own(), all);
  const found = (await api.loadAllPlaybooks()).find(row => row.id === 'unicode'); assert.deepEqual(found, { ...api.normalizePlaybook(book('unicode')), builtin: false });
  put('bad.json', '{broken'); put('empty.json', ''); put('list.json', '[]'); put('no-title.json', '{"id":"x"}'); put('notes.txt', text('txt')); fs.mkdirSync(path.join(api.paths.playbooks, 'folder.json')); assert.deepEqual(await own(), all);
  heldFor(held); assert.deepEqual(await own(), ['bom', 'large', 'unicode']); assert.ok((await api.loadAllPlaybooks()).some(row => row.builtin)); disk = null; assert.deepEqual(await own(), all);
});

test('a template is saved as readable JSON; the earlier one is not replaced while it cannot be read or when the disk is full', async () => {
  const file = path.join(api.paths.playbooks, 'mine.json'), first = book('mine', { desc: '旧 😀' }); await api.saveUserPlaybook(first); assert.equal(read(file), pretty(first)); await restart(); assert.deepEqual(await own(), ['mine']);
  for (const [trouble, code] of [[heldFor, 'EBUSY'], [fullFor, 'ENOSPC']]) { trouble(file); await assert.rejects(api.saveUserPlaybook(book('mine', { title: 'neu' })), { code }); disk = null; assert.equal(read(file), pretty(first)); assert.deepEqual(files(api.paths.playbooks), ['mine.json']); }
  fs.writeFileSync(file, '{broken'); await api.saveUserPlaybook(book('mine', { title: 'neu' })); assert.equal((await api.loadAllPlaybooks()).find(row => row.id === 'mine').title, 'neu');
});

// ==== own workflows
test('own workflows are readable JSON and found under any file name; a damaged or held file, their own or that of the project, hides no other workflow, and on a full disk the earlier one stays', async () => {
  const project = path.join(root, '项目'), flow = (id, title = '流程 ' + id) => ({ id, title, description: '说明', nodes: [{ id: 'one', task: '第一步 😀' }] }), saved = async () => { const { saved: ids } = await api.getAgentWorkflowLayers(project); return [sorted(ids.personal), ids.project]; };
  const one = await api.saveAgentWorkflow('personal', project, flow('eins')), file = path.join(api.paths.agentWorkflows, 'eins.json'); assert.equal(read(file), pretty(one)); assert.equal(one.nodes[0].task, '第一步 😀');
  fs.writeFileSync(path.join(api.paths.agentWorkflows, 'Von Hand 中文.json'), '\uFEFF' + JSON.stringify(flow('hand'))); for (const [name, text] of [['bad.json', '{bad'], ['empty.json', '{}']]) fs.writeFileSync(path.join(api.paths.agentWorkflows, name), text);
  const shared = [await api.saveAgentWorkflow('project', project, flow('p1')), await api.saveAgentWorkflow('project', project, flow('p2'))], common = api.projectAgentWorkflowsFile(project); assert.equal(read(common), pretty({ schemaVersion: 1, workflows: shared }));
  await restart(); assert.deepEqual(await saved(), [['eins', 'hand'], ['p1', 'p2']]);
  for (const [target, other] of [[file, 'personal'], [common, 'project']]) { const before = read(target); fullFor(target); await assert.rejects(api.saveAgentWorkflow(other, project, flow(other === 'personal' ? 'eins' : 'p1', 'neu')), { code: 'ENOSPC' }); disk = null; assert.equal(read(target), before); }
  heldFor(file); assert.deepEqual(await saved(), [['hand'], ['p1', 'p2']]); disk = null; fs.writeFileSync(common, '{broken'); assert.deepEqual(await saved(), [['eins', 'hand'], []]); assert.ok((await api.getAgentWorkflowLayers(project)).workflows.some(row => row.builtin));
});

// ==== conversations with the steward that were put away
const VISIT = { stewardConversationRetention: 'visit' }, STARTED = '2026-10-22T02:00:00.000Z', say = (content, at = '2026-10-22T01:00:00.000Z', role = 'user') => ({ role, content, createdAt: at }), OLD = [say('把周报发给小王 😀'), say('已发', '2026-10-22T01:01:00.000Z', 'assistant')];
const words = messages => messages.map(message => message.content), live = async () => words((await api.loadSession('steward')).messages), visits = () => fs.existsSync(api.stewardVisitsDir()) ? files(api.stewardVisitsDir()) : [], visit = name => json(path.join(api.stewardVisitsDir(), name)), putAway = (config = VISIT, options = {}) => api.stewardArchiveConversation(config, STARTED, options);
async function talk(...messages) {
  const made = await api.ensureStewardSession(await api.readConfig()); assert.equal(made.ok, true, made.error);
  await api.mutateSession('steward', chat => { chat.messages = messages; chat.providerHistory = messages.map(({ role, content }) => ({ role, content })); chat.summary = 'Kurzfassung'; }, { saveOpts: { shrinkBody: true } }); assert.deepEqual(await live(), words(messages));
}
const NAME = '2026-10-22T02-00-00-000Z.json';

test('a conversation that is put away is there word by word, complete on the disk before the chat is emptied, and also after a restart', async () => {
  await talk(...OLD); const file = path.join(api.stewardVisitsDir(), NAME), chat = path.join(api.paths.sessions, 'steward.'); let when = null; disk = (what, name) => { if (when === null && what === 'rename' && name.startsWith(chat)) when = fs.existsSync(file) ? read(file) : 'the chat was changed first'; };
  assert.deepEqual(await putAway(), { archived: 2, file: NAME, kept: 0 }); disk = null; await restart(); const stored = visit(NAME);
  assert.equal(when, read(file)); assert.equal(read(file), pretty({ schema: 1, sessionId: 'steward', startedAt: STARTED, archivedAt: stored.archivedAt, retention: 'visit', messages: OLD }));
  const now = await api.loadSession('steward'); assert.deepEqual([now.messages, now.providerHistory], [[], []]); assert.deepEqual(await putAway(), { archived: 0, file: '', kept: 0 }); assert.deepEqual(visits(), [NAME]);
});

test('when the conversation cannot be put away it stays as it was: full disk, an earlier file that is held, or a chat that cannot be saved; no half copy is left, and the next time it works', async () => {
  await talk(...OLD); const file = path.join(api.stewardVisitsDir(), NAME), said = words(OLD), again = async () => { await restart(); return live(); };
  fullFor(file); await assert.rejects(putAway(), { code: 'ENOSPC' }); assert.deepEqual(visits(), []); disk = null; assert.deepEqual(await again(), said);
  fs.writeFileSync(file, '{"messages":["earlier"]}'); heldFor(file); await assert.rejects(putAway(), { code: 'EBUSY' }); disk = null; assert.deepEqual(await again(), said); assert.equal(read(file), '{"messages":["earlier"]}'); fs.rmSync(file);
  const chat = path.join(api.paths.sessions, 'steward.'); disk = (what, name) => { if (what === 'rename' && name.startsWith(chat)) fails('ENOSPC'); }; assert.deepEqual(await putAway(), { archived: 0, file: '', kept: 2 }); disk = null; assert.deepEqual(visits(), []); assert.deepEqual(await again(), said);
  assert.equal((await putAway()).archived, 2); assert.deepEqual(await live(), []);
});

test('what is said while the conversation is put away stays in the chat; when the user went back or pressed "new conversation" meanwhile nothing is cut and the copy is taken away again', async () => {
  const file = path.join(api.stewardVisitsDir(), NAME), meanwhile = work => { disk = async (what, name) => { if (what !== 'rename' || name !== file) return; disk = null; await work(); }; };
  await talk(...OLD); meanwhile(() => api.mutateSession('steward', chat => { chat.messages.push(say('noch etwas', '2026-10-22T03:00:00.000Z')); }));
  assert.deepEqual(await putAway(), { archived: 2, file: NAME, kept: 1 }); assert.deepEqual(await live(), ['noch etwas']); assert.deepEqual(visit(NAME).messages, OLD); fs.rmSync(file);
  await talk({ ...OLD[0], turnSeq: 1 }, { ...OLD[1], turnSeq: 1 }, { ...say('zweite Frage'), turnSeq: 2 }); let back; meanwhile(async () => { back = await api.rewindSession('steward', 2, false); });
  const answer = await putAway(); assert.equal(back.ok, true, JSON.stringify(back)); assert.equal(answer.archived, 0); assert.deepEqual(await live(), words(OLD)); assert.deepEqual(visits(), []);
  // "New conversation" counts up first and puts the words away itself, together with the notes about them: the earlier call must leave them to it.
  const generation = api.stewardRunnerRuntime.conversationGeneration; meanwhile(() => { api.stewardRunnerRuntime.conversationGeneration += 1; });
  assert.deepEqual(await putAway(VISIT, { generation }), { archived: 0, file: '', kept: 2 }); assert.equal(api.stewardRunnerRuntime.conversationGeneration, generation + 1); assert.deepEqual(await live(), words(OLD)); assert.deepEqual(visits(), []);
});

test('two calls at once put the same words away once and lose none, and an earlier conversation of the same moment is never replaced or removed', async () => {
  await talk(...OLD); const both = await Promise.all([putAway(), putAway()]); assert.deepEqual(both.map(row => row.archived), [2, 0]); assert.deepEqual(visits(), [NAME]); assert.deepEqual(visit(NAME).messages, OLD);
  const file = path.join(api.stewardVisitsDir(), NAME), earlier = read(file), chat = path.join(api.paths.sessions, 'steward.'); await talk(say('zweites Gespräch'));
  disk = (what, name) => { if (what === 'rename' && name.startsWith(chat)) fails('ENOSPC'); }; assert.equal((await putAway()).archived, 0); disk = null; assert.deepEqual(visits(), [NAME]); assert.equal(read(file), earlier);
  const second = await putAway(); await talk(say('drittes Gespräch')); const third = await putAway(); assert.equal(new Set([NAME, second.file, third.file]).size, 3); assert.equal(visits().length, 3);
  assert.equal(read(file), earlier); assert.deepEqual([second, third].map(row => words(visit(row.file).messages)), [['zweites Gespräch'], ['drittes Gespräch']]);
});

test('with "24 hours" the last day stays in the chat and only what is older is put away; with "always keep" nothing is', async () => {
  const hours = count => new Date(Date.now() - count * 3600000).toISOString(), day = { stewardConversationRetention: '24h' };
  await talk(say('vorgestern', hours(48)), say('gestern früh', hours(25)), say('gestern Abend', hours(20)), say('eben', hours(0))); assert.equal((await putAway({ stewardConversationRetention: 'forever' })).archived, 0); assert.equal((await live()).length, 4);
  const answer = await putAway(day); assert.deepEqual([answer.archived, answer.kept], [2, 2]); assert.deepEqual(await live(), ['gestern Abend', 'eben']); assert.deepEqual(words(visit(NAME).messages), ['vorgestern', 'gestern früh']); assert.equal((await putAway(day)).archived, 0); assert.deepEqual(visits(), [NAME]);
});

test('a new conversation puts the old one away together with the notes about it, and only then forgets them; it begins without the files of the old one', async () => {
  await talk(...OLD); await api.writeSessionNotes('steward', '决定:周五交'); await api.mutateSession('steward', chat => { chat.attachments = [{ name: '合同.pdf' }]; }); assert.equal((await api.loadSession('steward')).attachments.length, 1); const { ok, archive } = await api.stewardResetConversation(); assert.equal(ok, true); assert.equal(archive.archived, 2);
  const stored = visit(archive.file); assert.deepEqual([stored.messages, stored.sessionNotes], [OLD, '决定:周五交']); assert.equal(await api.readSessionNotes('steward'), ''); await restart(); const now = await api.loadSession('steward'); assert.deepEqual([now.messages, now.summary, now.attachments], [[], '', []]);
});

test('the newest 200 conversations stay, whatever is in their files, and nothing else is removed from the folder', async () => {
  const dir = api.stewardVisitsDir(), older = Array.from({ length: 202 }, (_, i) => `2025-01-01T00-00-00-${String(i).padStart(3, '0')}Z.json`); fs.mkdirSync(dir, { recursive: true }); for (const name of [...older, '0 Notizen.txt']) fs.writeFileSync(path.join(dir, name), 'unlesbar ' + name);
  await talk(...OLD); await putAway(); assert.deepEqual(visits(), sorted(['0 Notizen.txt', ...older.slice(3), NAME])); assert.equal(read(path.join(dir, older[3])), 'unlesbar ' + older[3]);
});
