'use strict';
// A request with `job` (a motion job) says the same sentence in every place that asks for it: the dialog, the small
// window, the thread, the steward's right column and the list of open decisions. Without `job` everything is as before.
// The real page modules in a small page (lib/page-dom.js); the words come from the shipped locale files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { installPage, PUBLIC } = require('../lib/page-dom');
const { functionBlock } = require('../lib/source-slice');

const NOW = new Date('2026-12-25T15:00:00');
const JOB = { kind: 'make', versions: 2, seconds: 4, about: 'walk', adds: true, gpu: 'maybe', text: ['A person <b>walks</b> forward and stops.'], sent: { frames: 120, steps: 24, seed: 7 } };
const SENTENCE = { 'zh-CN': '做 2 版新动作「步行」，每版 4 秒。', 'en-US': 'Make 2 versions of a new “Walk” motion, 4 sec each.' };
const TOOL = 'toolbox_kimodo__kimodo_generate';
const request = (extra = {}, job = JOB) => ({ requestId: 'p1', id: 'p1', type: 'permission', sessionId: 's2', missionId: 's2', title: '另一条', interventionVersion: 1, deliverable: true, detailsComplete: true, toolName: TOOL, tier: 'exec', revertible: false, input: { prompt: 'raw input' }, ...(job ? { job } : {}), ...extra });

let page, pending = [];
test.before(() => { page = installPage({ lang: 'zh-CN', api: url => String(url).includes('/api/interventions') ? { ok: true, pending, counts: { total: pending.length } } : { ok: true, sessions: [] } }); page.add('div', 'toastTray'); Object.assign(document.body.style, { getPropertyValue: () => '', setProperty() {}, removeProperty() {} }); });

async function tools(locale) {
  const i18n = await page.load('i18n.js');
  await i18n.setLocale(locale);
  const { el } = await page.load('util.js');
  return { ...i18n, el };
}
const all = (root, selector) => [...root.querySelectorAll(selector)].map(node => node.textContent);

test('one place decides the words: title, sentence, facts and the words for the engine, in both languages', async () => {
  const { describePermission } = await page.load('permission-summary.js');
  for (const locale of ['zh-CN', 'en-US']) {
    const { t } = await tools(locale);
    const view = describePermission(request(), { t, now: NOW });
    assert.equal(view.text, SENTENCE[locale]);
    assert.equal(view.title, locale === 'zh-CN' ? '做新动作' : 'New motion');
    assert.deepEqual(view.words, JOB.text, 'word for word');
    assert.equal(view.complete, false, 'never allowed from one line');
    assert.equal(view.harmless, true);
    assert.equal(view.warning, '');
    assert.equal(describePermission(request({}, { ...JOB, adds: false, strange: true }), { t, now: NOW }).warning, t('permission.motion.strange'));
    assert.equal(describePermission(request({}, { kind: 'loop', from: { at: '2026-12-25T14:05:00', take: 2 } }), { t, now: NOW }).text,
      locale === 'zh-CN' ? '把今天 14:05 的动作（候选 2）做成循环，另存为新动作。' : 'Turn the motion from 14:05 today (take 2) into a loop and save it as a new motion.');
  }
});

test('a command has a file uncertainty note and no motion fields', async () => {
  const { describePermission } = await page.load('permission-summary.js');
  const { t } = await tools('zh-CN');
  const view = describePermission({ toolName: 'powershell_run', tier: 'exec', input: { command: 'dir' } }, { t });
  assert.deepEqual(Object.keys(view).sort(), ['brief', 'complete', 'folder', 'note', 'text']);
  assert.equal(view.brief, t('look.ask.blind'));
  assert.equal(view.complete, true);
});

async function dialogAndDock(ctx, locale, job) {
  const { t } = await tools(locale);
  const { createInteractionPromptsDomain } = await page.load('interaction-prompts.js');
  const { state } = await page.load('state.js');
  const old = { setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval };
  globalThis.setTimeout = (fn, ms, ...rest) => (ms >= 1000 ? 0 : old.setTimeout(fn, ms, ...rest));
  globalThis.setInterval = () => 0;
  state.currentSession = { id: 's1', title: 'a', cwd: 'C:\\w' };
  state.sessions = [state.currentSession, { id: 's2', title: 'b', cwd: 'C:\\w' }];
  state.config = {};
  const domain = createInteractionPromptsDomain({});
  ctx.after(() => { domain.settlePrompt('p1'); domain.settlePrompt('p2'); document.getElementById('promptDock')?.remove(); Object.assign(globalThis, old); });
  return { t, domain };
}

test('the dialog: title, sentence, quiet line, the words, the final arguments, and no badge for a harmless job', async ctx => {
  const { t, domain } = await dialogAndDock(ctx, 'zh-CN');
  domain.handlePermissionRequest(request(), 's1');
  await page.wait();
  const box = document.querySelector('.permission-modal');
  assert.equal(box.querySelector('h3').textContent, '做新动作');
  assert.equal(box.querySelector('.perm-plain').textContent, SENTENCE['zh-CN']);
  assert.equal(box.querySelector('.perm-facts').textContent, t('permission.motion.gpuMaybe') + ' · ' + t('permission.motion.unchanged'));
  assert.equal(box.querySelector('.perm-words').textContent, JOB.text[0]);
  assert.equal(box.querySelector('.perm-words').children.length, 0, 'text, never HTML');
  assert.equal(box.querySelector('.perm-tier'), null);
  assert.equal(box.querySelector('.perm-revert'), null);
  assert.equal(box.querySelector('.perm-tech').open, false);
  assert.match(box.querySelector('.perm-tech').textContent, /"steps": 24/);
  assert.doesNotMatch(box.querySelector('.perm-tech').textContent, /raw input/);
  assert.equal(box.querySelector('.perm-lasting'), null, 'no tick is offered for an exec request');
});

test('the dialog keeps badge and warning otherwise, and says below the tick how far it reaches', async ctx => {
  const { t, domain } = await dialogAndDock(ctx, 'en-US');
  domain.handlePermissionRequest(request({ tier: 'edit' }, { ...JOB, adds: false, strange: true }), 's1');
  await page.wait();
  const box = document.querySelector('.permission-modal');
  assert.ok(box.querySelector('.perm-tier'));
  assert.equal(box.querySelector('.perm-revert').textContent, t('permission.notRevertible') + ' ' + t('permission.motion.strange'));
  const lasting = box.querySelector('.perm-lasting');
  assert.equal(lasting.textContent, 'This covers any number of versions and any length.');
  assert.equal(box.querySelector('label.check input').getAttribute('aria-describedby'), lasting.id);
});

test('the small window, for a request that comes from the register', async ctx => {
  pending = [request({ requestId: undefined, id: 'p2', requestedAt: new Date().toISOString() })];
  ctx.after(() => { pending = []; });
  const { domain } = await dialogAndDock(ctx, 'zh-CN');
  await domain.openPrompt('no-such-request');
  await page.wait();
  const dock = document.getElementById('promptDock');
  if (dock.querySelector('.prompt-dock-panel').hidden) dock.querySelector('.prompt-dock-pill').click();
  assert.deepEqual(all(dock, '.pd-summary'), [SENTENCE['zh-CN']]);
  assert.deepEqual(all(dock, '.pd-words'), JOB.text);
  assert.equal(dock.querySelector('.pd-allow'), null, 'Details, not Allow');
  assert.ok(dock.querySelector('.pd-more'));
});

test('the card in the thread', async () => {
  const { t, tCount, el } = await tools('en-US');
  const { createChatStaticRenderer } = await page.load('chat-static-renderer.js');
  const chat = createChatStaticRenderer({ t, tCount, el, humanizeToolName: name => name, decidePermission: async () => true });
  const card = chat.narrativeSemanticCard({ ...request(), status: 'pending' });
  assert.match(card.querySelector('.narrative-state-title').textContent, /New motion$/);
  assert.deepEqual(all(card, '.narrative-state-note'), [SENTENCE['en-US'], ...JOB.text]);
  assert.equal(card.querySelector('button.primary').textContent, t('promptQueue.row.details'));
});

test('the list of open decisions', async ctx => {
  const { t } = await tools('zh-CN');
  const { createStewardDecisions } = await page.load('steward-decisions.js');
  pending = [request()];
  const desk = createStewardDecisions({ api: async href => (await fetch(href)).json(), t, humanizeToolName: name => name, isStewardMode: () => true });
  ctx.after(() => { pending = []; desk.close(); });
  desk.open();
  await page.wait(20);
  const row = document.querySelector('.steward-decision');
  assert.equal(row.querySelector('summary').children[1].textContent, SENTENCE['zh-CN']);
  assert.equal(row.querySelector('.perm-plain').textContent, SENTENCE['zh-CN']);
  assert.equal(row.querySelector('.steward-decision-context').textContent, JOB.text[0]);
  assert.equal(row.querySelector('.perm-tier'), null);
  assert.equal(row.querySelector('.perm-revert'), null);
  assert.match(row.querySelector('.perm-tech').textContent, /"steps": 24/);
});

test('the right column of the steward', async () => {
  const { t, el } = await tools('zh-CN');
  const { isNextLook } = await page.load('look.js');
  const { describePermission } = await page.load('permission-summary.js');
  // The whole column needs a whole page: the one function that draws this card is run as it is.
  const drawer = fs.readFileSync(path.join(PUBLIC, 'js', 'steward-drawer.js'), 'utf8');
  const source = functionBlock(drawer, 'appendAskMeta') + '\n' + functionBlock(drawer, 'renderAsk');
  const draw = job => {
    const nodes = Object.fromEntries(['Ask', 'AskText', 'AskOptions', 'AskMeta', 'AskAnswer', 'AskHead'].map(name => ['stewardDrawer' + name, document.createElement('div')]));
    const names = { byId: id => nodes[id], clear: node => { node.textContent = ''; return node; }, asksYouNow: () => ({ kind: 'permission', toolName: TOOL, tier: 'exec', revertible: false, texts: [] }), askOptionReplies: () => [],
      ASK_HEAD_KEYS: { permission: 'stewardShell.drawer.asksYouPermission' }, ASK_TIER_KEYS: { exec: 'stewardShell.drawer.askTier.exec' }, press: { changed() {} }, questionTakesWords: () => false, askWords: { paint() {} },
      session: null, missionRow: null, sessionId: 's2', doc: () => document, threadToolLabel: name => name, describePermission, isNextLook, el, t };
    new Function(...Object.keys(names), 'pendingForThread', 'let askSignature = "", askPainted = "";' + source + '\nrenderAsk();')(...Object.values(names), request({}, job));
    return { lines: all(nodes.stewardDrawerAskText, 'li'), meta: all(nodes.stewardDrawerAskMeta, 'li') };
  };
  assert.deepEqual(draw(JOB), { lines: [SENTENCE['zh-CN'], ...JOB.text], meta: [] });
  const risky = draw({ ...JOB, adds: false, strange: true });
  assert.equal(risky.meta.length, 2);
  assert.equal(risky.meta[1], t('stewardShell.drawer.askIrreversible') + ' ' + t('permission.motion.strange'));
});

test('a step that was not started is said on the tool card without opening it', async () => {
  const { toolStepNoticeKey } = await page.load('chat-render-primitives.js');
  assert.equal(toolStepNoticeKey({ ok: false, code: 'rlink.changed', step: 'changed' }), 'hyperlink.step.changed');
  assert.equal(toolStepNoticeKey(JSON.stringify({ ok: false, code: 'rlink.brief', step: 'expired' })), 'hyperlink.step.expired');
  assert.equal(toolStepNoticeKey([{ type: 'text', text: '{"ok":false,"code":"rlink.changed","step":"changed"}' }]), 'hyperlink.step.changed');
  for (const other of [{ ok: true, code: 'rlink.changed', step: 'changed' }, { ok: false, code: 'rlink.changed', step: 'other' }, { ok: false, step: 'expired' }, { ok: false, code: 'svc.gone', step: 'expired' }, { ok: false }, 'plain words', null]) assert.equal(toolStepNoticeKey(other), '');
  const { t } = await tools('zh-CN');
  assert.equal(t('hyperlink.step.changed'), '内容刚刚变了，这一步没有开始。');
  assert.equal(t('hyperlink.step.expired'), '这一步已经失效，没有开始。');
});

test('the line that says what the thread waits for names the job, also after the question was kept waiting', async () => {
  const { t } = await tools('zh-CN'), { createTurnActivity, describeTurnActivity } = await page.load('turn-activity.js'), { motionTitle } = await page.load('motion-card.js');
  const said = event => { const activity = createTurnActivity(); for (const one of event) activity.consume(one); return describeTurnActivity(activity.snapshot(), t, { toolLabel: name => name, jobLabel: kind => motionTitle(kind, t) }).action; };
  assert.equal(said([request({ type: 'permission_request' })]), '要不要允许「做新动作」');
  assert.equal(said([request({ type: 'permission_request' }), { type: 'permission_paused', requestId: 'p1', toolName: TOOL }]), '要不要允许「做新动作」');
  assert.equal(said([{ type: 'permission_request', requestId: 'p1', toolName: 'file_write' }]), '要不要允许「file_write」');
});

test('a very long text does not fill the small places, and a finished thread still names the job', async () => {
  const { t } = await tools('zh-CN'), { describePermission } = await page.load('permission-summary.js'), { motionCard, motionTitle } = await page.load('motion-card.js');
  const long = Array.from({ length: 32 }, () => 'walk '.repeat(100)), view = describePermission(request({}, { ...JOB, text: long }), { t, now: NOW });
  assert.equal(view.words.length, 32, 'the dialog has all of it'); assert.ok(view.brief.length <= 240 && view.brief.endsWith('…'));
  assert.equal(motionTitle('make', t), '做新动作'); assert.equal(motionTitle(undefined, t), ''); assert.equal(motionTitle('constructor', t), '');
  assert.ok(!/function/.test(motionCard({ kind: 'convert', to: 'constructor', from: {} }, { t, tCount: t }).text));
});
