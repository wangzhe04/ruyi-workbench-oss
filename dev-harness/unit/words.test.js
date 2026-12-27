'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zh = require('../../ruyi-workbench/app/public/locales/zh-CN.json');
const en = require('../../ruyi-workbench/app/public/locales/en-US.json');
function wording(name, key, cn, english) {
  test(name, () => {
    assert.match(zh[key] || '', cn);
    assert.match(en[key] || '', english);
  });
}
wording('W9 rejected text can still reach the model', 'settings.steward.memory.vetoDone', /模型/, /model/);
wording('W18 clearing notes keeps agreements', 'settings.steward.memory.clearHint', /约定/, /agreements/i);
wording('W19 expiry without renewal', 'settings.steward.memory.expiredHint', /^(?!.*续期).*过期/, /^(?!.*renew).*expired/i);
wording('W23 zero core allowance', 'memory.coreOff', /0/, /0/);
wording('A2 count calls', 'stewardShell.chat.tools.one', /次/, /tool call /);
wording('A3 used once', 'settings.steward.memory.used.one', /次/, /once/);

test('W3 classic permission hints follow the thread', async () => {
  const chips = await import('../../ruyi-workbench/app/public/js/steward-chips.js');
  const route = { engine: 'agent' };
  assert.equal(chips.permissionHintKey('auto', route), 'look.rights.auto.self.hint');
  assert.ok(chips.permissionConfirmSpec('auto', chips.judgesItself('auto', route)).listKeys.includes('look.rights.auto.self.what'));
});
wording('W4 who receives the key', 'onboarding.wizard.provider.keyPrivacy', /服务商/, /provider/i);
for (const key of ['stewardShell.permission.confirm4', 'look.rights.auto.logged'])
  wording('W11 partial activity record ' + key, key, /部分/, /some/i);
for (const [name, brand] of [['ollama', /Ollama/], ['lmstudio', /LM Studio/]])
  wording('W21 name the preset ' + name, 'onboarding.wizard.provider.localDown.' + name, brand, brand);
for (const name of ['ollama', 'lmstudio', 'other'])
  wording('W21 check local address ' + name, 'onboarding.wizard.provider.localDown.' + name, /检查.*地址/, /check.*address/i);
wording('A1 one listed model', 'onboarding.wizard.provider.testSuccess.one', /个模型/, /model\./);
wording('A4 dedicated folder without a fixed location', 'onboarding.wizard.workspace.useDedicated', /^用一个专用文件夹$/, /folder$/);
wording('A5 translated project sample', 'privacy.sampleText.project', /项目代号/, /Project code/);

for (const key of ['settings.permissionBridge', 'look.level.bridge'])
  wording('W3 bridge exclusions ' + key, key, /智能自动|危险的才问/, /Smart auto|risky steps/i);

const fs = require('node:fs');
const { functionBlock } = require('../lib/source-slice');
const source = path => fs.readFileSync(require('node:path').join(__dirname, '../../ruyi-workbench/app', path), 'utf8');
const run = (path, name, vars) => Function(...Object.keys(vars), functionBlock(source(path), name) + '\nreturn ' + name)(...Object.values(vars));
test('W5 a single question never probes two more protocols', async () => {
  let calls = 0;
  const check = run('src/13bv-provider-check.js', 'test', {
    fetchOpenAiModels: async () => ({ ok: true, models: [{ id: 'm' }] }),
    normalizeProviderApiStyle: () => 'chat', PROVIDER_WIRE_PROTOCOLS: { chat: {}, responses: {}, anthropic: {} },
    probeProviderCompletion: async () => { ++calls; return { ok: false, error: 'HTTP 404' }; },
    explain: async () => ({ ok: false })
  });
  await check({ model: 'm' }, true);
  assert.equal(calls, 1);
});

wording('W6 one entry restores the previous change', 'changes.confirmRollbackBody', /这次修改前/, /before this change/i);
wording('W16 no attribution on a version conflict', 'changes.revert.reason.peerChanged', /^(?!.*线程).*核实/, /^(?!.*thread).*verify/i);
test('W14 list exclusions on both cards', async () => {
  const panel = await import('../../ruyi-workbench/app/public/js/confirm-panel.js');
  assert.equal(typeof panel.revertTurnOptions, 'function', 'fixed confirmation omits skipped files');
  const result = panel.revertTurnOptions([{ path: 'a' }, { path: 'b', skipped: true }, { path: 'c', unclear: true }, { path: 'd', revertible: false }, { path: 'e', reverted: true }]);
  assert.deepEqual(result.listItems, ['b', 'c', 'd']);
  assert.equal(panel.revertTurnOptions([{ path: 'C:/x', skipped: true }, { path: 'c:/X', unclear: true }]).listItems.length, 1);
});
test('W15 count restored paths once, excluding incomplete paths', async () => {
  const changes = await import('../../ruyi-workbench/app/public/js/util.js');
  const rows = [{ path: 'C:/Dir/A' }, { path: 'c:\\dir\\a' }, { path: 'C:/B' }];
  assert.equal(changes.restoredFileCount?.(rows) ?? rows.length, 2);
  assert.equal(changes.restoredFileCount(rows, [{ path: 'C:/b' }]), 1);
  assert.equal(changes.restoredFileCount([{ path: '', reason: 'unreadable' }]), 1, 'keep failures without a path');
});
test('W17 a baseline creation keeps a copy', () => {
  let shown;
  const confirm = run('public/js/artifact-changes.js', 'confirmRollbackEntry', {
    el: () => ({ append() {} }), t: key => { if (key.includes('confirm.')) shown = key; },
    fileBasename: String, buildModal: () => ({})
  });
  confirm({ op: 'create', tool: 'turn_baseline' }, 'a');
  assert.equal(shown, 'changes.revert.confirm.createKept');
  confirm({ op: 'create', tool: 'file_write' }, 'b');
  assert.equal(shown, 'changes.revert.confirm.create');
});

wording('W7 estimated stopping rule', 'settings.catalog.budgetGuard.hint', /估算/, /estimat/i);
wording('W8 warning for the person', 'settings.catalog.toolTime.hint', /提醒你/, /warns you/i);
test('W8 cancelling a wait exposes the running command', () => {
  const card = { name: 'shell_poll', input: { shellId: 'sh1' }, status: { classList: { add() {}, remove() {} } } };
  const shown = [];
  const handle = run('public/js/chat-stream-runtime.js', 'handleStreamLine', {
    turnActivity: null, replayingStream: false, foldEvent() {}, lookAtThought() {}, t: key => key,
    showBackgroundShell: (...args) => shown.push(args), renderToolResultInto() {}, offerProposal() {}, el() {}, openThreadBatch() {},
    renderGitDiffInto() {}, renderToolImageInto() {}, renderStaleBadgeInto() {}, reportCrew() {}, compactLast() {}, maybeScrollToBottom() {}
  });
  const send = evt => handle(JSON.stringify({ id: '1', ...evt }), { toolCards: new Map([['1', card]]), steps: { settle() {} } }, {}, 's1');
  send({ type: 'tool_progress', state: 'budget_hard' });
  assert.equal(card.status.textContent, 'turnActivity.tool.waitEnded');
  send({ type: 'tool_result', content: { running: true } });
  assert.equal(card.status.textContent, 'turnActivity.tool.stillRunning');
  assert.deepEqual(shown, [['s1', 'sh1']]);
});
test('W12 structured budget stop with zero spent', async () => {
  const { createTurnActivity, describeTurnNotice } = await import('../../ruyi-workbench/app/public/js/turn-activity.js');
  const activity = createTurnActivity();
  activity.consume({ type: 'budget_guard', state: 'tripped', spent: 0, reserveEstimate: 1100, budget: 1000 });
  const notice = activity.snapshot().notices[0];
  assert.equal(notice.data.reserveEstimate, 1100);
  const line = describeTurnNotice(notice, (key, params) => en[key].replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]));
  assert.match(line, /1100/);
  assert.match(line, /1000/);
  assert.doesNotMatch(line, /hit the|used up/);
  const workflow = source('src/09-workflow.js');
  assert.ok(!workflow.includes('已停止新增模型调用'));
  assert.ok(workflow.slice(workflow.indexOf("writer: 'openai-turn-final'")).includes('budgetGuard: end.budgetGuard'), 'save on the completed turn');
  assert.ok(!functionBlock(workflow, 'endUnprepared').includes('end.budgetGuard'));
});
test('W13 name each resume reason', async () => {
  const { describeTurnNotice } = await import('../../ruyi-workbench/app/public/js/turn-activity.js');
  for (const [reason, term] of [['model-changed', /model/i], ['cwd-changed', /folder/i], ['endpoint-changed', /address/i], ['transcript-missing', /history/i]]) {
    assert.match(describeTurnNotice({ key: 'resume_recovery', data: { reason } }, key => en[key]), term);
  }
});

test('W9 one-note deletion is versioned and cannot clear the list', async () => {
  const store = { entries: [{ id: 'a', state: 'vetoed', updatedAt: 'v' }, { id: 'b' }] };
  const clear = run('src/13g-steward.js', 'stewardMemoryPanelClear', {
    stewardPreflightDecision() {}, stewardMutateMemory: async fn => (await fn(store)).result,
    stewardFail: code => ({ code }), stewardAppendDecision() {}
  });
  assert.equal((await clear('delete')).code, 'invalid_request');
  assert.equal((await clear('clear', 'a')).code, 'invalid_request');
  assert.equal((await clear('delete', 'a', 'old')).code, 'version_conflict');
  assert.equal(store.entries.length, 2);
  assert.deepEqual(await clear('delete', 'a', 'v'), { ok: true, removed: 1 });
  assert.deepEqual(store.entries, [{ id: 'b' }]);
});

wording('B1 stopping a background task drops its output', 'bgTray.stop.bodyShell', /输出.*无法|无法.*输出/, /output.*unavailable/i);
wording('B2 whole-thread rewind is conditional', 'stewardShell.drawer.rewindConfirm', /尝试/, /try/i);
for (const key of ['acts.filesBack.one','acts.filesBack.other','acts.filesBack.also.one','acts.filesBack.also.other'])
  wording('B3 historical counts refer to changes ' + key, key, /改动/, /change/);
test('B4 count labels also work for a single item', () => {
  const bad = ['chat.loadEarlier', 'chat.loadNewer', 'memory.proposal.applySelected', 'memory.proposal.appliedCount',
    'memory.defaultPolicyHint', 'memory.fixedPolicyHint', 'memory.toolbox.lruHint', 'session.searchWordsNoneYet',
    'session.searchUnverifiedAttachments', 'session.searchUnverifiedMessages', 'session.searchCoverage', 'session.searchPreparingCoverage',
    'session.searchIndexPaused', 'session.searchTimeoutPaused', 'session.searchPartialResumable', 'session.searchActiveSkipped',
    'settings.steward.decisions.basisMemory', 'bgTray.chip.label', 'bgTray.rail.hint', 'stewardShell.health.count',
    'usage.turns.estimated', 'usage.turns.subagent', 'usage.turns.aux'].filter(key =>
      /\b1 (earlier |newer |selected |memory |remembered |estimated |workflow subagent |auxiliary |background |related |run )?(messages|changes|notes|entries|slots|threads|attachments|lines|turns|calls|tasks|notices|more are)\b/.test(en[key].replace(/\{\{\w+\}\}/g, '1')));
  assert.deepEqual(bad, []);
});

test('W3 steward permission proposals use the target thread engine', async () => {
  const chips = await import('../../ruyi-workbench/app/public/js/steward-chips.js');
  const state = { sessions: [{ id: 'target', engineRoute: { engine: 'agent' } }], config: { activeProvider: 'p' } };
  const describe = run('public/js/steward-conversation.js', 'permissionActText', {
    state, ...chips, t: (key, data) => data?.mode || key
  });
  const view = describe({ tool: 'steward_thread_permission', args: { sessionId: 'target', permissionMode: 'auto' } });
  assert.equal(view.label, 'look.rights.auto.self');
  assert.ok(view.items.includes('look.rights.auto.self.what'));
});
test('A5 keep example values on separate lines', () => {
  for (const words of [zh, en]) {
    assert.equal(words['privacy.sampleText.credentials'].split('\n').length, 2);
    assert.ok(words['privacy.sampleText.personal'].includes('合成示例甲'));
  }
});

wording('W3 paid generation on the default card', 'onboarding.wizard.safety.auto.description', /付费生成/, /paid generation/i);
for (const key of ['settings.steward.auto.exemptDelegationHint', 'look.rights.nodsHint'])
  wording('W3 delegation limits ' + key, key, /20/, /20/);
test('A1–3 fallback labels avoid promises and plurals', () => {
  assert.doesNotMatch(en['onboarding.wizard.provider.testSuccess'], /another one/);
  assert.doesNotMatch(en['settings.steward.memory.used'], /times/);
  assert.doesNotMatch(en['stewardShell.chat.tools'], /tools were/);
});
wording('W6 summary also sends an entry number', 'changes.revert.confirm', /这次修改前/, /before this change/i);
