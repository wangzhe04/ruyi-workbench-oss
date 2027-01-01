'use strict';
// What somebody types in the workflow editor or in the "Run template" dialog is never thrown away without a word.
// The real page module runs in a small page (lib/page-dom.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const TYPED = 'a long instruction that nobody wants to write twice';
const flow = () => ({ id: 'my-flow', title: 'My flow', description: '', source: 'personal', nodes: ['step_1', 'step_2'].map((id, i) => (
  { ...initialModel, id, task: 'old task ' + (i + 1), role: 'worker', dependsOn: [], failurePolicy: 'block', position: { x: 40 + i * 260, y: 100 } })) });
let initialModel = {};
let launch = () => ({ ok: true, runId: 'run_1' });
const page = openPage({ api: (url, options) => {
  if (url.startsWith('/api/agent-workflows')) return options.method === 'POST' ? { ok: true, workflow: options.body.workflow } : { ok: true, workflows: [flow()], saved: { personal: ['my-flow'], project: [] } };
  if (url.startsWith('/api/agent-roles')) return { ok: true, roles: [{ id: 'worker', label: 'Worker' }] };
  if (url === '/api/agent-workflow/launch') return launch();
  return { ok: true };
} });
const { document } = page;
let domain, t;
before(async () => {
  page.add('select', 'workflowQuickSelect'); page.add('div', 'toastTray'); page.add('div', 'agentRunsList');
  const { state } = await page.load('state.js');
  Object.assign(state, { config: {}, status: {}, currentSession: { id: 's1', cwd: 'C:/a' } });
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  const { buildModal } = await page.load('modal.js'), { createAgentWorkflowsDomain } = await page.load('agent-workflows.js');
  domain = createAgentWorkflowsDomain({ currentWorkspace: () => 'C:/a',
    buildModal: (title, body, foot, onCancel, options) => buildModal({ title, body, foot, onCancel, ...options }) });
});
beforeEach(() => { document.querySelectorAll('.modal-backdrop').forEach(node => node.remove()); page.calls.length = 0; page.questions.length = 0; page.answer = true; });

const task = () => document.querySelector('textarea[data-wf-field="task"]');
const card = id => document.querySelector(`.workflow-node-card[data-node-id="${id}"]`);
const press = node => page.fire(node, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
const saved = async () => {
  page.button(t('common.save')).click();
  await page.wait();
  return page.calls.find(call => call.method === 'POST' && call.url === '/api/agent-workflows')?.body.workflow.nodes;
};
async function typing() {
  await domain.openWorkflowEditor('my-flow');
  await page.wait();
  page.type(task(), TYPED);
}

test('editing another field leaves an older unscoped model on the service in use', async () => {
  initialModel = { model: 'legacy' };
  try {
    await typing();
    assert.match(document.querySelector('.wf-model-hint').textContent, /legacy · 跟随当前服务/);
    const [node] = await saved();
    assert.deepEqual([node.model, node.providerId], ['legacy', undefined]);
  } finally { initialModel = {}; }
});

test('the model field saves the chosen service even when both services list the same model', async () => {
  const { state } = await page.load('state.js');
  state.config.providers = ['A', 'B'].map(id => ({ id, label: 'Service ' + id, models: [{ id: 'same', label: 'Qwen' }] }));
  try {
    await typing();
    const engine = [...document.querySelectorAll('select')].find(field => field.options.some(o => o.value === 'openai'));
    engine.value = 'openai'; engine.onchange();
    const field = document.querySelector('.wf-model-custom').parentNode.querySelector('select');
    assert.deepEqual(field.querySelectorAll('optgroup').map(group => group.label), ['Service A', 'Service B']);
    field.value = field.options.find(o => o.textContent === 'Qwen · Service B').value;
    field.onchange();
    const [node] = await saved();
    assert.deepEqual([node.engine, node.providerId, node.model], ['openai', 'B', 'same']);
  } finally { state.config.providers = []; }
});

const ways = {
  'the maximize button': () => document.querySelector('.workflow-window-btn').click(),
  'a click on the card that is already open': () => { press(card('step_1')); page.fire(card('step_1'), 'pointerup'); },
  'a double click on the card that is already open': () => page.fire(card('step_1'), 'dblclick'),
  'save as a new template': () => page.button(t('workflow.editor.saveAsNew')).click(),
  'the connect button and then the other card': () => { page.button(t('workflow.editor.connect')).click(); press(card('step_2')); },
  'a click on the other card': () => press(card('step_2')),
};
for (const [name, act] of Object.entries(ways)) test(`the task that was typed survives ${name}, and is what gets saved`, async () => {
  await typing();
  act();
  await page.wait();
  assert.equal(task().value, document.querySelector('.workflow-node-card.selected').dataset.nodeId === 'step_1' ? TYPED : 'old task 2');
  assert.deepEqual((await saved()).map(node => node.task), [TYPED, 'old task 2']);
});

test('the task that was typed survives an arrow drawn from its card and a click on an arrow', async () => {
  await typing();
  document.elementFromPoint = () => card('step_2');
  try {
    const port = card('step_1').querySelector('.wf-port');
    press(port);
    page.fire(port, 'pointerup', { bubbles: false, clientX: 5, clientY: 5 });
  } finally { document.elementFromPoint = () => null; }
  assert.equal(task().value, TYPED);
  page.type(task(), TYPED + ' and more');
  press(document.querySelector('.workflow-edge-hit'));
  assert.equal(document.querySelector('.workflow-edge.selected')?.dataset.edgeKey, 'step_1->step_2');
  const nodes = await saved();
  assert.deepEqual([nodes[0].task, nodes[1].dependsOn], [TYPED + ' and more', ['step_1']]);
});

test('a node that was renamed but not applied is connected under its new name', async () => {
  await typing();
  page.button(t('workflow.editor.connect')).click();
  page.type(document.querySelector('.workflow-inspector input'), 'research');
  press(card('step_2'));
  const nodes = await saved();
  assert.deepEqual(nodes.map(node => [node.id, node.dependsOn]), [['research', []], ['step_2', ['research']]]);
});

test('the list of nodes above the picture switches to the chosen node, for somebody without a pointer the only way there', async () => {
  await domain.openWorkflowEditor('my-flow');
  await page.wait();
  const list = [...document.querySelectorAll('.workflow-editor-toolbar select')].at(-1), shown = () => [list.value, document.querySelector('.workflow-node-card.selected').dataset.nodeId, task().value];
  page.choose(list, 'step_2');
  assert.deepEqual(shown(), ['step_2', 'step_2', 'old task 2']);
  page.type(task(), TYPED);
  page.choose(list, 'step_1');
  assert.deepEqual(shown(), ['step_1', 'step_1', 'old task 1']);
  assert.deepEqual((await saved()).map(node => node.task), ['old task 1', TYPED]);
});

const context = () => document.querySelector('.modal textarea');
async function quickRun() {
  await domain.loadAgentWorkflows();
  document.getElementById('workflowQuickSelect').value = 'my-flow';
  domain.launchAgentWorkflowFromQuickSelect();
  context().value = TYPED;
}
test('a refused start leaves the dialog open with the words in it, and a start that works closes it', async () => {
  launch = () => ({ ok: false, error: 'no engine' });
  await quickRun();
  const go = page.button(t('workflow.start'));
  go.click();
  assert.equal(go.disabled, true, 'two quick clicks must not start two runs');
  await page.wait(20);
  assert.equal(context()?.value, TYPED);
  assert.equal(go.disabled, false);
  launch = () => ({ ok: true, runId: 'run_1' });
  go.click();
  await page.wait(20);
  assert.equal(context(), null);
  assert.deepEqual(page.calls.filter(call => call.url === '/api/agent-workflow/launch').map(call => call.body.context), [TYPED, TYPED]);
});
test('a click beside the run dialog asks before it throws the words away, and asks nothing when there are none', async () => {
  await quickRun();
  page.answer = false;
  page.fire(document.querySelector('.modal-backdrop'), 'mousedown');
  assert.deepEqual([page.questions.length, context()?.value], [1, TYPED]);
  context().value = '';
  page.fire(document.querySelector('.modal-backdrop'), 'mousedown');
  assert.deepEqual([page.questions.length, context()], [1, null]);
});

test('the record of a run whose helper has unmerged changes is only deleted after a second question that names the helper', async () => {
  const { api } = page, deleted = [];
  page.api = (url, options) => {
    if (options.method === 'DELETE') { deleted.push(url); return url.includes('discard=1') ? { ok: true } : Response.json({ ok: false, error: { code: 'agent_run.unmerged_changes', params: { helpers: 'writer' }, message: 'not in the project' } }, { status: 409 }); }
    return url.startsWith('/api/agent-runs') ? { ok: true, runs: [{ id: 'run_9', sessionId: 's1', status: 'succeeded', nodes: [{ id: 'writer', status: 'succeeded', task: 'write' }] }] } : api(url, options);
  };
  const press = async () => { page.questions.length = 0; deleted.length = 0; page.button(t('workflow.deleteRecord'), document.getElementById('agentRunsList')).click(); await page.wait(20); };
  try {
    await domain.loadAgentRuns(true);
    await press();
    assert.deepEqual([page.questions.length, page.questions[1], deleted.length], [2, t('workflow.deleteUnmergedConfirm', { helpers: 'writer' }), 2]);
    assert.match(deleted[1], /discard=1$/);
    const { confirm } = globalThis; let asked = 0;
    globalThis.confirm = text => { page.questions.push(text); asked += 1; return asked === 1; };
    try { await press(); } finally { globalThis.confirm = confirm; }
    assert.deepEqual([page.questions.length, deleted.length], [2, 1], 'a no to the second question keeps everything');
  } finally { page.api = api; }
});
