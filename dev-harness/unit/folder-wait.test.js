'use strict';
// A thread waits for a folder (3.4): who holds it, whether the holder waits for a person, "work together", and what waiting
// must not cost: the undo of the running thread. Real server code, scripted Claude Code, real git, no model.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { execFileSync } = require('node:child_process');
const { startEngines } = require('../lib/turn-end-fixture');
let engines, s;
before(async () => {
  engines = await startEngines(['stewardAcquireTurnSlot', 'stewardArbiterWorkTogether', 'stewardArbiterWait', 'waitReasonFor', 'pendingQuestions', 'pendingPermissions', 'journalReadIndex',
    'registerWorkspaceAttribution', 'workspaceRootsShared', 'registeredWorktreeHome', 'captureTreeWorkspaceBaseline', 'listTurnFiles', 'workspaceBaselinePathKey', 'stewardCancelQueuedTurn', 'requestSessionExecutionStop', 'sessionExecutionSnapshot']);
  s = engines.app;
});
after(() => engines.close());
const until = async (what, say) => { for (let i = 0; i < 1000; i++) { const got = what(); if (got) return got; await new Promise(go => setTimeout(go, 15)); } throw Error('never: ' + say); };
const folder = name => { const dir = path.join(engines.root, name); fs.mkdirSync(dir, { recursive: true }); return dir; };
const id = n => 'sess_' + String(n).padStart(16, '0');
function enter(n, title, cwd, more = {}) {
  const events = [], turn = { id: id(n), events, slot: null };
  turn.done = s.stewardAcquireTurnSlot({ sessionId: turn.id, title, cwd, onEvent: event => events.push(event), ...more }).then(slot => (turn.slot = slot));
  return turn;
}
const waits = turn => until(() => turn.events.findLast(event => event.state === 'waiting'), 'it waits');

test('the running thread keeps its undo while another one merely waits; a turn that works beside it takes it', async () => {
  for (const together of [false, true]) {
    let second, beside;
    const other = await engines.thread('claude');
    const first = await engines.run('claude', { async atGate() {
      const events = []; second = s.runSessionTurn({ sessionId: other.id, message: 'Then I.', cwd: engines.work, onEvent: event => events.push(event) });
      await until(() => events.find(event => event.type === 'agent_resource' && event.state === 'waiting'), 'the second waits');
      if (!together) return;
      assert.deepEqual(s.stewardArbiterWorkTogether(other.id), { ok: true, sessionId: other.id, together: true });
      beside = await until(() => s.activeChildren.get(other.id), 'it works beside the first');
    } });
    const undo = (await s.journalReadIndex(first.id)).filter(row => path.basename(row.path) === 'report.md');
    assert.equal(undo.length, together ? 0 : 1); assert.equal(!!beside, together);
    s.requestSessionExecutionStop(other.id, s.sessionExecutionSnapshot(other.id), 'stopped');
    await second;
  }
});

test('the wait names the holder, says when it needs an answer, and ends with "work together"', async () => {
  const cwd = folder('shared'), holder = enter(1, 'B', cwd); await holder.done;
  const turn = enter(2, 'C', cwd), first = await waits(turn);
  assert.deepEqual(first.wait.blockedBy, { sessionId: holder.id, title: 'B' }); assert.deepEqual(first.blockers, ['B']);
  const behind = enter(3, 'D', cwd); await waits(behind);
  s.pendingQuestions.set('question_1', { sessionId: holder.id, questions: [] }); s.RUYI_EVENTS.emit('thread.needs_you', { sessionId: holder.id });
  const asks = await until(() => turn.events.find(event => event.wait?.blockedBy?.asks), 'the holder asks');
  assert.equal(asks.wait.blockedBy.asks, 'question'); assert.match(asks.wait.label, /在等你答复/);
  s.pendingQuestions.delete('question_1'); s.RUYI_EVENTS.emit('thread.state', { sessionId: holder.id });
  await until(() => turn.events.at(-1).wait && !turn.events.at(-1).wait.blockedBy.asks, 'the question is answered');
  assert.equal(s.stewardArbiterWorkTogether(turn.id).together, true); await turn.done;
  assert.equal(turn.slot.granted, true); assert.equal(turn.events.at(-1).state, 'acquired');
  assert.equal(behind.slot, null, 'only the one that was asked for');
  assert.deepEqual(s.stewardArbiterWorkTogether(turn.id), { ok: true, sessionId: turn.id, together: false, reason: 'not_waiting' });
  holder.slot.release();
  await until(() => behind.events.at(-1).wait?.blockedBy.sessionId === turn.id, 'the next one waits for the other');
  turn.slot.release(); await behind.done; behind.slot.release();
});

test('Windows: one folder in upper and lower case is one folder for two turns of our own engine', { skip: process.platform !== 'win32' }, async () => {
  const cwd = folder('Case'), a = enter(4, 'A', cwd, { toolScoped: true }), b = enter(5, 'B', cwd.toUpperCase(), { toolScoped: true });
  await Promise.all([a.done, until(() => b.slot, 'both run')]);
  a.slot.release(); b.slot.release();
});

test('a registered worktree inside its repository shares nothing with it, a folder that only says so does', async () => {
  const repo = fs.realpathSync.native(folder('repo')), git = (...args) => execFileSync('git', ['-C', repo, ...args], { windowsHide: true, stdio: 'pipe' });
  git('init', '-q'); fs.writeFileSync(path.join(repo, 'a.md'), 'a'); git('add', 'a.md'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a');
  const tree = path.join(repo, 'copies', 'one'), forged = path.join(repo, 'copies', 'two'), below = path.join(tree, 'docs');
  git('worktree', 'add', '-q', '-b', 'one', tree); fs.mkdirSync(below); fs.mkdirSync(forged);
  fs.copyFileSync(path.join(tree, '.git'), path.join(forged, '.git')); fs.writeFileSync(path.join(forged, 'b.md'), 'b');
  const key = s.workspaceBaselinePathKey, shared = (a, b) => [s.workspaceRootsShared(key(a), key(b)), s.workspaceRootsShared(key(b), key(a))];
  assert.equal(s.registeredWorktreeHome(tree), key(repo)); assert.equal(s.registeredWorktreeHome(forged), '');
  assert.deepEqual([shared(repo, tree), shared(repo, below), shared(path.join(repo, 'copies'), tree)].flat(), Array(6).fill(false));
  assert.deepEqual([shared(repo, forged), shared(repo, repo), shared(tree, below), shared(engines.root, tree)].flat(), Array(8).fill(true));
  assert.deepEqual(shared(repo, engines.work), [false, false]);
  const names = files => [...files.values()].map(file => path.relative(repo, file.path).replaceAll('\\', '/')).sort();
  assert.deepEqual(names((await s.captureTreeWorkspaceBaseline(repo)).files), ['a.md', 'copies/two/b.md']);
  assert.deepEqual(names(await s.listTurnFiles(repo, 5000)), ['a.md', 'copies/two/b.md']);
  assert.deepEqual(names(await s.listTurnFiles(tree, 5000)), ['copies/one/a.md']);
});

test('the page: one plain sentence, in both languages, and which buttons stand next to it', async () => {
  const { createTurnActivity, describeTurnActivity } = await import('../../ruyi-workbench/app/public/js/turn-activity.js');
  for (const [lang, says] of [['zh-CN', ['「B」正在这个文件夹里干活，做完就轮到这条', '「B」占着这个文件夹，在等你回答', '另一条线程']], ['en-US', ['“B” is working in this folder', '“B” holds this folder and waits for your answer', 'Another thread']]]) {
    const words = require(`../../ruyi-workbench/app/public/locales/${lang}.json`), t = (key, values = {}) => { assert.ok(words[key], key); return words[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]); };
    const view = lock => {
      const activity = createTurnActivity(); activity.start();
      activity.consume({ type: 'agent_resource', state: 'waiting', resources: ['cwd-write:0f'], blockers: ['B'], wait: s.waitReasonFor({}, { lock }) });
      return describeTurnActivity(activity.snapshot(), t);
    };
    const works = view({ sessionId: id(1), title: 'B' }), asks = view({ sessionId: id(1), title: 'B', asks: 'question' });
    assert.ok(works.head.includes(says[0]), works.head); assert.ok(asks.head.includes(says[1])); assert.ok(view({ sessionId: id(1), title: '' }).head.includes(says[2]));
    assert.doesNotMatch(works.text, /cwd-write|资源|resource/); assert.deepEqual(works.folder, { sessionId: id(1), name: 'B', asks: '' }); assert.equal(asks.folder.asks, 'question');
    assert.notEqual(view({ sessionId: id(1), title: 'B', queued: true }).head, works.head);
  }
});

test('the page: the buttons, the name to click, and the question before a copy', async () => {
  require('../lib/page-dom.js').install(); const doc = globalThis.document;
  const { createFolderWait } = await import('../../ruyi-workbench/app/public/js/folder-wait.js');
  const el = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  const asked = [], opened = [], went = [], told = [], answers = [];
  const paint = createFolderWait({ el, t: key => key, toast: text => told.push(text), apiErrText: error => error.code, apiErrorInfo: error => error, openSession: to => opened.push(to), waitingId: () => 'sess_me', moved: (done, from) => went.push([done.sessionId, from]),
    async api(url, { body }) { asked.push([url.split('/').at(-1), JSON.parse(body)]); const answer = await answers.shift(); if (answer.code) throw answer; return answer; } });
  const bar = el('div'); bar.append(el('span', 'ta-text', '「B」占着')); doc.body.append(bar);
  const labels = () => [...bar.querySelector('.ta-acts').children].filter(node => node.tagName === 'BUTTON').map(node => node.textContent), click = async (scope, label) => { await [...scope.querySelectorAll('button')].find(node => node.textContent === label).onclick(); };
  const holder = { sessionId: 'sess_b', name: 'B', asks: '' };
  paint(bar, holder); assert.deepEqual(labels(), ['folderWait.elsewhere']);
  await click(bar, 'B'); paint(bar, { ...holder, asks: 'question' }); assert.deepEqual(labels(), ['folderWait.answer', 'folderWait.elsewhere']);
  await click(bar, 'folderWait.answer'); assert.deepEqual(opened, ['sess_b', 'sess_b']);
  const acts = bar.querySelector('.ta-acts'); paint(bar, { ...holder, asks: 'question' }); assert.equal(bar.querySelector('.ta-acts'), acts, 'an open menu stays');
  answers.push({ code: 'thread.copy_uncommitted' }, { moved: true, sessionId: 'sess_me', kind: 'copy' });
  await click(bar, 'folderWait.elsewhere'); assert.deepEqual(labels(), ['folderWait.openAnyway', 'folderWait.keepWaiting']);
  await click(bar, 'folderWait.openAnyway'); assert.deepEqual(asked.map(row => row[1].uncommitted), [undefined, true]); assert.deepEqual(went, [['sess_me', 'sess_me']]);
  await click(bar, 'folderWait.keepWaiting'); answers.push({ together: false }); await click(bar, 'folderWait.together');
  assert.deepEqual(asked.at(-1), ['together', { sessionId: 'sess_me' }]); assert.equal(told.at(-1), 'folderWait.goesOn');
  // While the copy is made the line says so, also when the holder begins to ask; a second window is told the same.
  let ready; answers.push(new Promise(done => { ready = done; })); paint(bar, holder); const pressed = click(bar, 'folderWait.elsewhere');
  paint(bar, { ...holder, asks: 'question' }); assert.deepEqual(labels(), []); assert.equal(bar.querySelector('.ta-ask').textContent, 'folderWait.making');
  ready({ moved: false, reason: 'being_made' }); await pressed; assert.equal(told.at(-1), 'folderWait.making');
  paint(bar, { ...holder, asks: 'question' }); assert.deepEqual(labels(), ['folderWait.answer', 'folderWait.elsewhere']);
  const said = told.length; answers.push({ moved: false, reason: 'stopped' }); await click(bar, 'folderWait.elsewhere'); assert.equal(told.length, said);
  paint(bar, holder); answers.push({ moved: true, sessionId: 'sess_me', kind: 'copy', secondFolderLost: 'kunde' }); await click(bar, 'folderWait.elsewhere'); assert.equal(told.at(-1), 'secondFolder.leftBehind', 'the second folder that stayed behind is said');
  paint(bar, { ...holder, stays: true }); assert.deepEqual(labels(), [], 'words of the steward: no way to another folder');
  paint(bar, undefined); assert.equal(bar.querySelector('.ta-acts'), null);
});

test('the page: the new thread opens only if the old one is still on the screen', async () => {
  const { functionBlock } = require('../lib/source-slice.js'), source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/app.js'), 'utf8');
  const state = { currentSession: { id: 'sess_me' } }, opened = [];
  let coming = false, making = null;
  const moved = Function('state', 'openSession', 'paintSessionMeta', 'renderWorkspacePicker', '$', 'threadOnItsWay', 'threadBeingCreated', functionBlock(source, 'moved') + '; return moved;')(state, id => opened.push(id), () => {}, () => {}, () => {}, () => coming, () => making);
  await moved({ sessionId: 'sess_me', cwd: 'C:/copy' }, 'sess_me'); assert.equal(state.currentSession.cwd, 'C:/copy');
  await moved({ sessionId: 'sess_new', cwd: 'C:/copy' }, 'sess_me'); assert.deepEqual(opened, ['sess_new']);
  state.currentSession = { id: 'sess_other', cwd: 'C:/other' };
  await moved({ sessionId: 'sess_new', cwd: 'C:/copy' }, 'sess_me'); await moved({ sessionId: 'sess_me', cwd: 'C:/copy' }, 'sess_me');
  assert.deepEqual(opened, ['sess_new']); assert.equal(state.currentSession.cwd, 'C:/other');
  // Another thread has been chosen and is not here yet, or a new one is being made: following would take that choice away.
  state.currentSession = { id: 'sess_me' };
  for (const [name, choose] of [['clicked', () => { state.openingThread = { id: 'sess_b' }; }], ['still coming after the wait for it was given up', () => { coming = true; }], ['being made', () => { making = Promise.resolve(); }]]) {
    state.openingThread = null; coming = false; making = null; choose();
    await moved({ sessionId: 'sess_new', cwd: 'C:/copy' }, 'sess_me'); assert.deepEqual(opened, ['sess_new'], name);
  }
});
