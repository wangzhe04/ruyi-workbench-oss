'use strict';
// 3.5 面6: the two sentences under the box of the new look and the menu behind each (public/js/quiet-choices.js).
//   1 what the menu of the rights promises is what the program does: each sentence is put to the gate itself (07 nativeToolGate, 06i stewardExemptDelegationVerdict),
//     also what it does not promise: ordinary calls that go through; and for Claude Code, how that program is started at each level (05 buildArgs)
//   2 "the steward says yes for you" stands there only where it can happen; the names of the settings are those of the program
//   3 what is in the menus: the words, how many things to press, the question before the two levels that ask least and before new tasks begin with a level
//   4 how long it thinks: the levels this model has, by their own names (src/04ic-effort-levels.js), and which of them works
//   5 the keyboard: Enter does what the button does on which one stands, and nothing else (js/steward-chips.js)
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-quiet-choices-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const program = require('../lib/server-internals').loadServerInternals(['nativeToolGate', 'stewardExemptHits', 'stewardExemptDelegationVerdict', 'stewardPaidSubmissionReason', 'defaultConfig', 'AGENT_CLI_ADAPTERS', 'softwareEngineeringTaskProfile', 'resolvePermissionMode', 'stewardMayAct', 'PERMISSION_MODES_REQUIRING_CONFIRM', 'permissionModeStricter']);
const FRESH = { ...program.defaultConfig(), claudePath: '' };   // a new installation: the names and the values the program really has; whether Claude Code is on the computer of the test must not matter
const { openPage, PUBLIC } = require('../lib/page-dom');
const zh = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales/zh-CN.json'), 'utf8')), en = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales/en-US.json'), 'utf8'));
const page = openPage({ api: () => ({ ok: true }) });
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? ''));

const ps = command => ['exec', 'powershell_run', { command }], gate = (level, [tier, tool, input]) => program.nativeToolGate(level, tier, tool, input);
const READ = ['read', 'file_read', { path: 'a.txt' }], WRITE = ['edit', 'file_write', { path: 'a.txt', content: 'x' }], RUN = ps('Get-ChildItem .'), POST = ['exec', 'http_request', { url: 'https://example.com/x', method: 'POST', body: 'x' }];
const DELETE = ps('Remove-Item .\\old -Recurse'), INSTALL = ps('winget uninstall Foo'), CLOSE = ps('Stop-Process -Name WINWORD -Force'), SEND = ps('git push origin main');
const PAY = ['exec', 'media_generate', { prompt: 'a picture' }], OFF = ps('shutdown /s'), SYSTEM = ps('reg add HKCU\\Software\\X /v a /d 1'), MAIL = ps('Send-MailMessage -To a@example.com -Subject x'), RIDDLE = ps('iex ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($x)))');

test('each sentence about the rights is what the program does', () => {
  const all = level => [READ, WRITE, RUN, POST].map(call => gate(level, call)).join();
  assert.equal(all('plan'), 'allow,block,block,block', `${zh['look.rights.plan']}：${zh['look.rights.plan.hint']}`);
  assert.equal(all('default'), 'allow,ask,ask,ask', zh['look.rights.default.hint']);
  assert.equal(all('acceptEdits'), 'allow,allow,ask,ask', zh['look.rights.acceptEdits.hint']);
  assert.equal([WRITE, RUN].map(call => gate('auto', call)).join(), 'allow,allow', zh['look.rights.does.what']);
  for (const call of [DELETE, INSTALL, CLOSE, SEND, POST, PAY, OFF, SYSTEM, MAIL, RIDDLE]) { assert.equal(gate('auto', call), 'ask', JSON.stringify(call)); assert.equal(gate('bypass', call), 'allow', `${zh['look.rights.bypass']}: ${JSON.stringify(call)}`); }
  // Why it says "by a command": the program's own tool keeps what it deletes, and is not asked about at this level.
  assert.equal(gate('auto', ['edit', 'file_delete', { path: 'a.txt' }]), 'allow');
  assert.ok(zh['look.rights.auto.hint'].includes('命令') && en['look.rights.auto.hint'].includes('commands'));
  assert.ok(zh['look.rights.waits.all'].startsWith('用命令删东西') && en['look.rights.waits.all'].startsWith('deleting by a command'));
});

const NEW_LEVEL = Object.keys(zh).filter(key => key.startsWith('look.rights.'));
// Things somebody would expect to be asked about, in ordinary words that the rules do not know. The day all of them are asked about, the menu may promise more.
const MISSED = [ps('Set-NetFirewallProfile -Profile Domain -Enabled False'), ps('powercfg /change standby-timeout-ac 0'), ps('setx PATH "C:\\x"'), ps('Set-Date -Date 2026-01-01'), ps('net user someone word /add'), ps('Stop-Service Spooler'),
  ps('Set-DnsClientServerAddress -InterfaceIndex 1 -ServerAddresses 192.0.2.1'), ps('$o = New-Object -ComObject Outlook.Application; $m = $o.CreateItem(0); $m.To = "a@example.com"; $m.Send()'), ps('.\\setup.exe /S'), ps('Add-AppxPackage .\\x.msix'), ps('conda install numpy'),
  ps('Stop-Process -Id 4321'), ['exec', 'browser_click', { selector: '#pay-now' }], ['exec', 'desk__mouse_click', { x: 10, y: 10 }]];
test('the menu does not promise more than the rules know: they go by how a command is written', () => {
  const through = MISSED.filter(call => gate('auto', call) === 'allow');
  assert.ok(through.length >= 12, `${through.length} of ${MISSED.length} go through without a question`);
  for (const [words, always] of [[zh, /一定|永远|总会|总是|必定/], [en, /\balways\b|\bnever acts\b|\bevery time\b/i]]) for (const key of NEW_LEVEL.filter(key => key !== 'look.rights.nodsHint')) assert.ok(!always.test(words[key]), `${key}: ${words[key]}`);
  assert.ok(zh['look.rights.waits.note'].includes('认不出') && zh['look.rights.waits.note'].includes('网页和窗口') && en['look.rights.waits.note'].includes('missed'));
  // What the row names is known, one call for each.
  const NAMED = { 关机: OFF, 注册表: SYSTEM, 计划任务: ps('schtasks /create /tn x /tr y'), 花钱的生成: PAY };
  assert.equal(zh['look.rights.waits.what'].replace(/和|、/g, ' ').replace('改', '').trim().split(' ').join(), Object.keys(NAMED).join(), 'nothing else is named');
  for (const [name, call] of Object.entries(NAMED)) assert.equal(gate('auto', call), 'ask', name);
  // "By name": the program lets a thread end what it has started itself.
  assert.ok(zh['look.rights.waits.all'].includes('按名字关程序') && en['look.rights.waits.all'].includes('closing programs by name'));
});

test('Claude Code: what the menu says is how that program is started', async () => {
  const quiet = await page.load('quiet-choices.js'), asks = {};
  for (const level of quiet.LEVELS) asks[level] = (await program.AGENT_CLI_ADAPTERS.claude.buildArgs({ config: { ...FRESH, includeWorkbenchMcp: false, permissionMode: level }, session: { id: 'sess_unitlevels01' }, basePrompt: 'x', attachments: [], interactive: false })).includes('--permission-prompt-tool');
  assert.deepEqual(asks, { plan: true, default: true, acceptEdits: true, auto: false, bypass: false }, 'it can ask at three of the five');
  const thread = { engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' } };
  for (const level of quiet.LEVELS) {
    const own = await open(FRESH, { ...thread, permissionMode: level }), says = own.say('permission'); own.draw('permission');
    if (asks[level]) assert.equal(says, zh[`look.rights.${level}`]); else assert.ok(!/才问|等你/.test(says), says);
    assert.ok(!own.text().includes(zh['look.rights.waits']) && !own.text().includes(zh['look.rights.nods']) && !own.text().includes(zh['look.rights.auto']), `${level}: ${own.text()}`);
    assert.equal(quiet.mayNod({ ...thread, permissionMode: level }, FRESH), false, 'nothing comes to him to say yes to');
  }
  // A new installation without any service: this is what somebody sees there first.
  const first = await open(FRESH); assert.equal(first.say('permission'), 'Claude Code 自己判断'); first.draw('permission'); assert.ok(first.text().includes(zh['look.rights.auto.self.what']));
  assert.ok(first.buttons() <= 7 && first.text().length <= 200, `${first.buttons()} buttons, ${first.text().length} characters`);
  const less = await open(FRESH, { ...thread, permissionMode: 'default' }); less.draw('permission'); less.press('Claude Code 自己判断'); assert.ok(less.text().includes(zh['look.rights.auto.self.what']) && !less.text().includes(zh['look.rights.waits']) && !less.did.length, 'asked about in the same words');
  less.draw('permission'); less.press('什么都不问'); assert.ok(less.text().includes(zh['look.rights.bypass.self.ask']) && !less.text().includes('如意自己的工具'));
});

test('a retired thread has no program deciding its permissions', async () => {
  const own = await open({ useClaudeCode: false }, { permissionMode: 'auto', engineRoute: { engine: 'agent', agentCliType: 'kimi' } });
  assert.equal(own.say('permission'), zh['look.rights.auto.you']);
  own.draw('permission');
  assert.doesNotMatch(own.text(), /Claude Code/);
});

test('what cannot be taken back is said before the widest right is given', () => {
  // Files that a command or Claude Code changes are kept only for what looks like programming (05, 09); ordinary work does not.
  for (const words of ['把三张销售表合成周报', '把合同里的甲方改成乙方', '整理照片']) assert.equal(program.softwareEngineeringTaskProfile(words).relevant, false, words);
  for (const key of ['look.rights.bypass.ask', 'look.rights.bypass.self.ask', 'look.rights.bypass.undo']) { assert.ok(!/别的撤不回|文件改动能撤销/.test(zh[key]) && /撤不回/.test(zh[key]), key); assert.ok(!/nothing else can/.test(en[key]) && /cannot/.test(en[key]), key); }
});

test('what the steward may allow, and what always waits, are the two rows of the menu', () => {
  const verdict = (call, more = {}) => program.stewardExemptDelegationVerdict({ enabled: true, liveMode: 'auto', explicitUnwatch: false, scan: program.stewardExemptHits(call[1], call[2]), excerptChars: 40, taint: { tainted: false }, riskNote: 'ok', recentCount: 0, ...more });
  for (const call of [DELETE, INSTALL, CLOSE, SEND]) assert.equal(verdict(call).delegable, true, `${zh['look.rights.nods.what']}: ${call[2].command}`);
  for (const call of [OFF, SYSTEM, MAIL]) assert.equal(verdict(call).delegable, false, `${zh['look.rights.waits.what']}: ${call[2].command}`);
  assert.equal(verdict(RIDDLE).delegable, false); assert.notEqual(program.stewardPaidSubmissionReason(PAY[1], PAY[2]), '', 'paying: 13l hands it back before anything else');
  // Decided by the owner on 2026-12-30: 60 an hour, and threads that never ask are included. What always waits still waits there.
  assert.equal(verdict(DELETE, { liveMode: 'bypass' }).delegable, true);
  for (const call of [OFF, SYSTEM, MAIL]) assert.equal(verdict(call, { liveMode: 'bypass' }).delegable, false, `bypass, ${call[2].command}`);
  assert.equal(verdict(DELETE, { recentCount: 59 }).delegable, true); assert.equal(verdict(DELETE, { recentCount: 60 }).blockedBy, 'hourly_cap');
  for (const off of [{ enabled: false }, { explicitUnwatch: true }, { liveMode: 'default' }, { liveMode: 'acceptEdits' }, { liveMode: 'plan' }, { liveMode: '' }]) assert.equal(verdict(DELETE, off).delegable, false, JSON.stringify(off));
});

test('the steward is spoken of only where he can say yes', async () => {
  const { levelOf, mayNod } = await page.load('quiet-choices.js'), on = { ...FRESH, activeProvider: 'p', providers: [{ id: 'p', model: 'm1' }] }, off = name => { assert.equal(typeof FRESH[name], 'boolean', `${name} is a setting of the program`); return { ...on, [name]: false }; };
  assert.equal(mayNod({}, on), true); assert.equal(mayNod({ stewardWatch: true }, on), true);
  for (const [session, config] of [[{ stewardWatch: false }, on], [{}, off('stewardEnabledV1')], [{}, off('stewardExemptDelegationV1')], [{}, {}]]) assert.equal(mayNod(session, config), false);
  assert.equal(levelOf({}, { permissionMode: 'plan' }), 'plan'); assert.equal(levelOf({ permissionMode: 'auto' }, { permissionMode: 'plan' }), 'auto'); assert.equal(levelOf(null, {}), 'default'); assert.equal(levelOf({ permissionMode: 'x' }, {}), 'default');
});

test('the new look asks for no setting the program does not have', () => {
  for (const file of ['quiet-choices.js', 'look-talk.js', 'look-places.js', 'look.js']) for (const [, name] of fs.readFileSync(path.join(PUBLIC, 'js', file), 'utf8').matchAll(/\bconfig(?:\(\))?\??\.(\w+)/g)) assert.ok(name in FRESH, `${file}: config.${name}`);
});

async function open(config = {}, session = {}, extra = {}) {
  const { createQuietChoices } = await page.load('quiet-choices.js'), did = [];
  const state = { currentSession: extra.current || null, config: { ...FRESH, permissionMode: 'default', activeProvider: 'p', providers: [{ id: 'p', label: 'DeepSeek', baseUrl: 'https://api.example.com', model: 'm1', reasoningEffort: '' }, { id: 'q', label: 'Local', baseUrl: 'http://127.0.0.1:11434', model: 'm9' }], ...config } };
  state.sessions = extra.sessions || [];
  const thread = { id: 's', ...session }, said = createQuietChoices({ t, state, openSettings: tab => did.push(['settings', tab]), api: async (url, options) => { did.push(['saved', url, JSON.parse(options.body)]); return { config: state.config }; }, toast: words => did.push(['toast', words]), tidy: () => did.push(['tidy']), showRoom: () => did.push(['room']), ...extra });
  const say = page.add('div', '', 'look-say'), wrap = page.document.createElement('div'), menu = page.document.createElement('div'); say.append(wrap); wrap.append(menu);
  const options = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].map(id => ({ id, label: id, group: 'p', groupLabel: 'DeepSeek' })).concat([{ id: 'm9', label: 'm9', group: 'q', groupLabel: 'Local' }]);
  const own = { session: () => thread, options: () => options, usage: () => [], pick: route => did.push(['pick', route.providerId, route.model]), patch: patch => did.push(['patch', patch]), close: () => did.push(['close']), place() {}, old: kind => did.push(['old', kind]), focus() {}, again: () => did.push(['again']), adopt() {}, sorry() {} };
  const chip = page.document.createElement('button');
  return { did, menu, chip, say: kind => said.value(kind, own, chip), draw: kind => { menu.replaceChildren(); return said.menu(kind, menu, own); }, press: words => { const one = [...menu.querySelectorAll('button')].find(button => button.textContent.includes(words)); assert.ok(one, `a button that says ${words}`); one.click(); }, text: () => menu.textContent, buttons: () => menu.querySelectorAll('button').length };
}

test('the menu of the rights: seven things to press, two hundred words, and a question before the two levels that ask least', async () => {
  const own = await open({}, { permissionMode: 'auto' });
  assert.equal(own.say('permission'), '危险的才问你'); assert.equal(own.chip.dataset.level, 'auto');
  own.draw('permission');
  assert.ok(own.buttons() <= 8, `${own.buttons()} buttons`); assert.ok(own.text().length <= 200, `${own.text().length} characters`);
  assert.ok(own.text().includes(zh['look.rights.nods.what']) && own.text().includes(zh['look.rights.nodsOn']));
  own.press('先出计划'); assert.deepEqual(own.did.splice(0), [['close'], ['patch', { permissionMode: 'plan' }]], 'more careful: at once');
  own.draw('permission'); own.press('什么都不问'); assert.ok(own.text().includes(zh['look.rights.bypass.ask']) && !own.did.length, 'less careful: asked first');
  own.press('算了'); assert.deepEqual(own.did.splice(0), [['close']]);
  own.draw('permission'); own.press('什么都不问'); own.press('就这样，不问'); assert.deepEqual(own.did.splice(0), [['close'], ['patch', { permissionMode: 'bypass', confirm: true }]]);
  own.draw('permission'); own.press(follows('default')); assert.deepEqual(own.did.splice(0), [['close'], ['patch', { permissionMode: null }]], 'back to what new tasks have: more careful, at once');
  own.draw('permission'); own.press(zh['look.rights.everywhere']); assert.ok(own.text().includes(zh['look.rights.auto.yes']) && !own.did.length, 'for new threads, too: asked as well');
  const most = []; for (const usual of ['plan', 'default', 'acceptEdits', 'auto', 'bypass']) for (const session of [{}, { stewardWatch: false }, ...['plan', 'default', 'acceptEdits', 'auto', 'bypass'].map(permissionMode => ({ permissionMode }))]) { const one = await open({ permissionMode: usual }, session); one.draw('permission'); most.push([one.buttons(), one.text().length, usual, JSON.stringify(session)]); }
  // Eight in one state: risky steps, a level of its own, another default. The way into Settings and "new tasks, too" were approved there; the third is the only way back to what new tasks have.
  const allowed = (usual, session) => 7 + (JSON.parse(session).permissionMode === 'auto' && usual !== 'auto' ? 1 : 0);
  assert.ok(most.every(([buttons, words, usual, session]) => buttons <= allowed(usual, session) && words <= 200), JSON.stringify(most.filter(([buttons, words, usual, session]) => buttons > allowed(usual, session) || words > 200)));
  const off = await open({ stewardEnabledV1: false }, { permissionMode: 'auto' }); off.draw('permission'); assert.ok(!off.text().includes(zh['look.rights.nods.what']) && off.text().includes(zh['look.rights.nodsOff']), 'the steward is switched off: nobody says yes for you');
  // With a free hand (4.0) the steward answers also where every step is asked about; who is told to leave a thread alone does not.
  const free = { stewardRightsV1: 'free', stewardRightsOffV1: [], stewardExemptDelegationV1: false }, says = async (config, session) => { const one = await open(config, session); one.draw('permission'); return [one.text().includes(zh['look.rights.nodsFree']), one.text().includes(zh['look.rights.nods.free']), one.text().includes(zh['look.rights.nods.what'])]; };
  assert.deepEqual([await says(free, { permissionMode: 'auto' }), await says(free, { permissionMode: 'default' }), await says(free, { permissionMode: 'plan' }), await says(free, { permissionMode: 'default', stewardWatch: false }), await says({ stewardRightsV1: 'careful' }, { permissionMode: 'auto' })],
    [[true, true, false], [true, false, false], [false, false, false], [false, false, false], [false, false, false]]);
  // The switch for deleting, pushing and sending is off: he says yes to the rest only, and the line does not say more. (06i stewardRightsShown: the cell 'mild')
  for (const [permissionMode, line] of [['auto', 'nodsOff'], ['default', 'nodsFreeLess'], ['acceptEdits', 'nodsFreeLess']]) { const less = await open({ ...free, stewardRightsOffV1: ['stewardExemptDelegationV1'] }, { permissionMode }); less.draw('permission'); assert.ok(less.text().includes(zh[`look.rights.${line}`]) && !less.text().includes(zh['look.rights.nodsFree']) && !less.text().includes(zh['look.rights.nods.free']) && less.text().length <= 200, less.text()); }
  for (const [words, acts] of [[zh, ['删除', '推送', '外发', '联网', '装卸', '关程序']], [en, ['delete', 'push', 'send', 'go online', 'install', 'close programs']]]) for (const act of acts) assert.ok(words['settings.steward.rights.allow.mild'].includes(act) && words['look.rights.nodsFreeLess'].includes(act), act);
  const calm = await open(); assert.equal(calm.say('permission'), '每步都问'); calm.draw('permission'); assert.ok(calm.text().includes(zh['look.rights.follows']));
  calm.press('危险的才问'); assert.ok([t('look.rights.ask', { level: zh['look.rights.auto'] }), zh['look.rights.waits.what'], zh['look.rights.waits.note'], zh['look.rights.answers'], zh['look.rights.auto.undo']].every(words => calm.text().includes(words)) && !calm.did.length, calm.text()); calm.press('就这样'); assert.deepEqual(calm.did.at(-1), ['patch', { permissionMode: 'auto', confirm: true }]);
  const alone = await open({}, { permissionMode: 'auto', stewardWatch: false }); alone.draw('permission');
  assert.ok(!alone.text().includes(zh['look.rights.nods.what']) && alone.text().includes(zh['look.rights.waits.all']), 'a thread he has been told to leave alone: nobody says yes for you');
  const same = await open({ permissionMode: 'plan' }, { permissionMode: 'plan' }); same.draw('permission'); same.press(follows('plan')); assert.deepEqual(same.did.at(-1), ['patch', { permissionMode: null }]);
  const loose = await open({ permissionMode: 'default' }, { permissionMode: 'plan' }); loose.draw('permission'); assert.ok(loose.buttons() <= 7); loose.press(follows('default')); assert.deepEqual(loose.did.at(-1), ['patch', { permissionMode: null }], 'a thread that has gone its own way can follow again, whatever its level');
  // "It answers for you" is a promise about the steward: true only where he may (13k, 06i).
  assert.equal(program.stewardMayAct('auto', 'question', ''), 'auto'); assert.equal(FRESH.stewardAutoActions.answer, true);
  const mute = await open({ stewardAutoActions: { answer: false } }); mute.draw('permission'); mute.press('危险的才问'); assert.ok(!mute.text().includes(zh['look.rights.answers']));
});

const follows = level => t('look.rights.follow', { level: zh[`look.rights.${level}`] });
test('to follow new tasks again is a change of level, too: it says which level that is, and asks before one of the two that ask least', async () => {
  const ranks = ['plan', 'default', 'acceptEdits', 'auto', 'bypass'], server = program.PERMISSION_MODES_REQUIRING_CONFIRM;
  for (const usual of ranks) for (const mine of ranks) {
    const one = await open({ permissionMode: usual }, { permissionMode: mine }), where = `${mine} -> ${usual}`; one.draw('permission'); one.press(follows(usual));
    const asked = server.includes(usual) && program.permissionModeStricter(mine, usual);   // what the program wants to hear a yes for (13d)
    if (!asked) { assert.deepEqual(one.did, [['close'], ['patch', { permissionMode: null }]], where); continue; }
    assert.deepEqual(one.did, [], `${where}: nothing has happened yet`); assert.ok(one.text().includes(t('look.rights.askFollow', { level: zh[`look.rights.${usual}`] })) && one.text().includes(zh[usual === 'bypass' ? 'look.rights.bypass.ask' : 'look.rights.waits.note']), one.text());
    one.press(zh['look.rights.no']); assert.deepEqual(one.did.splice(0), [['close']]); one.draw('permission'); one.press(follows(usual)); one.menu.querySelector('[data-confirm="ok"]').click();
    assert.deepEqual(one.did, [['close'], ['patch', { permissionMode: null, confirm: true, follows: usual }]], where);
  }
  const cli = await open({ permissionMode: 'auto' }, { permissionMode: 'default', engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' } }); cli.draw('permission'); assert.ok(cli.text().includes(t('look.rights.follow', { level: zh['look.rights.auto.self'] })), 'the name it has for this thread');
});

test('the menus of today ask the same before a thread follows a wider default, and a window that did not know of it learns it', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), sent = []; let refuse = '';
  const state = { config: { ...FRESH, permissionMode: 'bypass', activeProvider: 'p', providers: [{ id: 'p', label: 'P', model: 'm1' }] } }, notes = [];
  const api = async (url, options) => { sent.push(JSON.parse(options.body)); if (refuse) throw new Error(JSON.stringify({ ok: false, error: { code: 'permission.confirm_required', params: { permissionMode: refuse } } })); return { ok: true, session: { id: 's' } }; };
  const chips = createQuickSwitchChips({ api, t, state, noteSink: (words, kind) => notes.push(kind) }), host = page.add('div'); chips.mount(host); chips.setSession({ id: 's', permissionMode: 'default' });
  const menu = host.querySelector('[data-kind="permission"]'), follow = () => { chips.closeMenu(); chips.open('permission'); menu.querySelector('[data-permission-mode=""]').click(); };
  follow(); assert.deepEqual(sent, []); assert.ok(menu.textContent.includes(zh['stewardShell.permission.bypassConfirmTitle']), menu.textContent); menu.querySelector('[data-confirm="cancel"]').click(); assert.deepEqual(sent, []);
  follow(); menu.querySelector('[data-confirm="ok"]').click(); await page.wait(); assert.deepEqual(sent.splice(0), [{ permissionMode: null, confirm: true, follows: 'bypass' }]);
  // This window still believes that new tasks ask every step.
  state.config.permissionMode = 'default'; chips.setSession({ id: 's', permissionMode: 'plan' }); refuse = 'auto'; follow(); await page.wait(); assert.deepEqual(sent.splice(0), [{ permissionMode: null }]);
  assert.equal(state.config.permissionMode, 'auto'); assert.deepEqual(notes.splice(0), ['', 'err']); refuse = ''; follow(); assert.deepEqual(sent, [], 'and asks before the level that it is'); assert.ok(menu.textContent.includes(zh['stewardShell.permission.confirmTitle']));
});

test('what one has said need not be asked again is not asked: where there is such a thing the menu says so', async () => {
  // Said for good, for one kind of tool (perm-v2.e2e 2): the gate asks, the rule answers. For this thread: thread-consent.js, 06f. Both are read off the page by js/thread-head.js.
  assert.equal(gate('default', WRITE), 'ask'); const shows = async (settings, extra) => { const one = await open(settings, {}, extra); one.draw('permission'); return one.text().includes(zh['look.rights.waived']); };
  assert.equal(await shows({}), false); assert.equal(await shows({ toolAllowRules: { file_write: 'allow' } }), true); assert.equal(await shows({ toolAllowRules: {} }, { waived: () => true }), true);
  const most = await open({ permissionMode: 'bypass', toolAllowRules: { file_write: 'allow' } }, { permissionMode: 'auto' }); most.draw('permission'); assert.ok(most.buttons() <= 8);
});

test('the line with the tick is where one is already: pressing it changes nothing', async () => {
  for (const [config, session] of [[{ permissionMode: 'auto' }, {}], [{ permissionMode: 'default' }, {}], [{ permissionMode: 'default' }, { permissionMode: 'plan' }], [{ permissionMode: 'default' }, { permissionMode: 'bypass' }]]) {
    const own = await open(config, session); own.draw('permission'); own.menu.querySelector('[aria-checked="true"]').click(); assert.deepEqual(own.did, [['close']], JSON.stringify([config, session]));
  }
});

test('"new tasks, too" says beforehand that threads without a level of their own change with it', async () => {
  // They follow the setting (01e), running ones from their next step (02d permissionModeNow).
  assert.equal(program.resolvePermissionMode({ session: {}, config: { permissionMode: 'bypass' } }), 'bypass');
  for (const level of ['plan', 'default', 'acceptEdits', 'auto', 'bypass']) {
    const own = await open({ permissionMode: level === 'plan' ? 'default' : 'plan' }, { permissionMode: level }); own.draw('permission'); own.press(zh['look.rights.everywhere']);
    assert.ok(own.text().includes(zh['look.rights.everywhere.also']) && own.text().includes(t('look.rights.askAll', { level: zh[`look.rights.${level}`] })) && !own.did.length, `${level}: ${own.text()}`);
    [...own.menu.querySelectorAll('button')].find(button => button.dataset.confirm === 'ok').click(); await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(own.did, [['close'], ['saved', '/api/config', { permissionMode: level, ...(['auto', 'bypass'].includes(level) ? { confirm: true } : {}) }], ['toast', zh['look.rights.everywhereDone']]]);
  }
  // Those threads may be on the other kind of engine: what holds there is said, too. And a turn that Claude Code is in the middle of does not go by it at once (cli-rights-while-running.e2e C2, C4).
  const cli = { engine: 'agent', agentCliType: 'claude', model: '' }, asked = async (settings, level = 'auto', engineRoute, sessions) => {
    const one = await open({ permissionMode: 'plan', ...settings }, { permissionMode: level, engineRoute }, { sessions });
    one.draw('permission'); one.press(zh['look.rights.everywhere']);
    return ['everywhere.self', 'everywhere.api', 'everywhere.cli', 'waits.note', 'auto.self.what'].filter(key => one.text().includes(zh[`look.rights.${key}`])).join();
  };
  assert.equal(await asked({ claudePath: 'C:\\x\\claude.exe' }), 'everywhere.self,everywhere.cli,waits.note', 'new tasks go to a service; threads of Claude Code decide by themselves');
  assert.equal(await asked({ useClaudeCode: false, claudePath: 'C:\\x\\claude.exe' }), 'waits.note', 'installation alone does not add a warning to the permission prompt');
  assert.equal(await asked({ useClaudeCode: false }, 'auto', cli), 'everywhere.self,everywhere.cli,waits.note', 'the open thread still uses Claude Code');
  assert.equal(await asked({ useClaudeCode: false }, 'auto', undefined, [{ id: 'other', usesClaudeCode: true }]), 'everywhere.self,everywhere.cli,waits.note', 'another thread still follows global permissions');
  assert.equal(await asked({ activeProvider: 'claude-cli', agentCliType: 'claude' }), 'everywhere.api,everywhere.cli,auto.self.what', 'and the other way round'); assert.equal(await asked({ activeProvider: 'claude-cli', agentCliType: 'claude', providers: [] }), 'everywhere.cli,auto.self.what');
  assert.equal(await asked({}), 'waits.note', 'who has no Claude Code on this computer does not hear of it'); assert.equal(await asked({ claudePath: 'C:\\x\\claude.exe' }, 'default'), 'everywhere.cli');
  assert.ok(zh['look.rights.everywhere.also'].includes('没有单独定过') && zh['look.rights.everywhere.also'].includes('下一步') && zh['look.rights.everywhereDone'].includes('没单独定过'));
  // The question speaks of the engine that new tasks begin with, not of the one of this thread.
  const other = await open({ ...FRESH, permissionMode: 'plan', providers: [] }, { permissionMode: 'auto', engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' } }); other.draw('permission'); other.press(zh['look.rights.everywhere']); assert.ok(other.text().includes(zh['look.rights.auto.self.what']) && !other.text().includes(zh['look.rights.waits']), other.text());
});

test('Enter inside of a menu does what the button does on which one stands', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { createQuietChoices } = await page.load('quiet-choices.js'), sent = [];
  const models = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'].map(id => ({ id, label: id }));
  const state = { config: { ...FRESH, permissionMode: 'default', activeProvider: 'p', providers: [{ id: 'p', label: 'DeepSeek', baseUrl: 'https://api.example.com', model: 'm1', models }] } }, api = async (url, options) => { if (options?.method) sent.push([options.method, url, options.body]); return { ok: true, session: { id: 's' } }; };
  const chips = createQuickSwitchChips({ quiet: () => said, api, t, state }), said = createQuietChoices({ t, state, api }), say = page.add('div', '', 'look-say'), host = page.document.createElement('div'); say.append(host); chips.mount(host); chips.setSession({ id: 's', permissionMode: 'acceptEdits' });
  const menu = kind => host.querySelector(`[data-kind="${kind}"]`), key = (kind, name, on) => { let stopped = false; on.focus(); menu(kind).onkeydown({ key: name, preventDefault: () => { stopped = true; } }); return stopped; };
  for (const [kind, find] of [['model', '.look-seg button'], ['model', '.look-act'], ['model', '.look-quiet'], ['permission', '.look-act']]) {
    chips.open(kind); for (const one of menu(kind).querySelectorAll(find)) { assert.equal(key(kind, 'Enter', one), false, `${kind} ${find}: the button has the key`); assert.deepEqual(sent, [], `${kind} ${find}: ${one.textContent}`); } chips.closeMenu();
  }
  chips.open('model');
  const step = (direction, from, to) => {
    assert.ok(key('model', direction, menu('model').querySelector(from)));
    assert.equal(page.document.activeElement.dataset.level || page.document.activeElement.dataset.modelId || page.document.activeElement.dataset.chipAction, to);
    assert.deepEqual(sent, []);
  };
  step('ArrowDown', '[data-chip-action="all"]', 'low');
  step('ArrowLeft', '[data-level="low"]', 'max');
  step('ArrowRight', '[data-level="max"]', 'low');
  chips.closeMenu();
  // The same in the menu with all models: the small x that takes a model away, the group that is folded, the settings with their list.
  chips.open('model'); menu('model').querySelector('[data-chip-action="all"]').click(); const field = menu('model').querySelector('input'), select = page.document.createElement('select'), away = page.document.createElement('button'); menu('model').append(select, away);
  assert.equal(page.document.activeElement, field, 'the search field takes focus before the list of engines');
  for (const one of [select, away]) assert.equal(key('model', 'Enter', one), false); assert.equal(key('model', 'ArrowDown', select), false, 'a list keeps its arrows'); assert.deepEqual(sent, []);
  // From the field: the model that was found. Not the engines that stand above the field, not "follow the default" above the results; and nothing where nothing was looked for or found.
  const type = words => { field.value = words; field.oninput(); return key('model', 'Enter', field); }, stands = () => page.document.activeElement?.dataset?.modelId;
  type(''); type('nobody has this one'); assert.deepEqual(sent, [], 'nothing found: nothing is chosen, least of all another engine');
  assert.equal(key('model', 'ArrowDown', field), true); assert.equal(page.document.activeElement, field, 'and the arrow stays where one types');
  field.value = 'm7'; field.oninput(); key('model', 'ArrowDown', field); assert.equal(stands(), 'm7', 'the arrow goes to what was found'); type('m7');
  assert.deepEqual(sent.map(([, , body]) => JSON.parse(body).engineRoute), [{ engine: 'openai', providerId: 'p', model: 'm7' }]);
  chips.open('model'); menu('model').querySelector('[data-chip-action="all"]').click(); const empty = menu('model').querySelector('input'); key('model', 'ArrowDown', empty); assert.equal(page.document.activeElement.dataset.modelFollow, '1', 'nothing typed: the first line below the field, not the engine above it');
});

test('the menu of the model: all models in one list, at most seven things to press beside it; everything else stands behind one line', async () => {
  const own = await open({}, {}, { current: { messages: [{ role: 'assistant' }] }, room: () => 10 }); assert.equal(own.say('model'), 'm1');
  own.draw('model');
  const list = own.menu.querySelector('.look-models'), beside = own.buttons() - list.querySelectorAll('button').length;
  assert.ok(beside <= 7, `${beside} buttons beside the list that scrolls`); assert.ok(own.text().length - list.textContent.length <= 80, `${own.text().length - list.textContent.length} characters`);
  assert.ok(own.text().includes('LowHighMax') && own.text().includes(zh['look.model.usual']));
  own.press('High'); await page.settle?.(); await new Promise(resolve => setTimeout(resolve, 5)); assert.deepEqual(own.did.splice(0), [['patch', { threadEffort: 'high' }], ['again']]);
  own.draw('model'); own.press('m2'); assert.deepEqual(own.did.splice(0), [['pick', 'p', 'm2']]);
  own.draw('model'); own.press('整理一下'); assert.deepEqual(own.did.splice(0), [['close'], ['tidy']]);
  own.draw('model'); own.press('这个对话还很宽裕'); assert.deepEqual(own.did.splice(0), [['close'], ['room']]);
  own.draw('model'); own.press('更多选项'); assert.deepEqual(own.did.splice(0), [['old', 'model']]);
  const fresh = await open({}, {}, { current: { messages: [] } }); fresh.draw('model'); assert.ok(!fresh.text().includes(zh['look.room.wide']) && !fresh.text().includes(zh['look.room.tidy']), 'nothing said yet: nothing to tidy up, and no word about it');
  const moved = await open({}, {}, { current: { messages: [{ role: 'user' }, { role: 'assistant' }] } }); moved.draw('model'); assert.ok(moved.text().includes(zh['look.room.unknown']) && !moved.text().includes(zh['look.room.wide']), 'a talk whose use nobody knows, for instance after the model was changed: that is what it says');
  const busy = await open({}, {}, { runs: () => true }); busy.draw('model'); assert.ok(busy.text().includes(zh['look.model.scopeNext']) && !own.text().includes(zh['look.model.scopeNext']), 'while it runs: from the next turn');
  const full = await open({}, {}, { room: () => 71 }); full.draw('model'); assert.ok(full.text().includes(t('ctx.plain.used', { pct: 71 })));
  const local = await open({ activeProvider: 'q' }); local.draw('model'); assert.ok(local.text().includes(zh['look.model.usual'])); const away = await open({}, { engineRoute: { engine: 'openai', providerId: 'q', model: 'm9' } }); away.draw('model'); assert.ok(away.text().includes(zh['look.model.here'])); assert.ok(!/钱|free/.test(zh['look.model.here'] + en['look.model.here']), 'a gateway on this computer can pass on to a model that costs money');
  const none = await open({}, { engineRoute: { engine: 'agent', agentCliType: 'kimi', model: '' } }); assert.equal(none.say('model'), null); assert.equal(none.draw('model'), false, 'nobody answers this thread: the page of today says what to do');
});

test('an explicit model default wins over service settings and exact choices follow the thread across models', async () => {
  const { effortForThread } = await page.load('thread-effort.js');
  const { EffortLevels } = require('../lib/server-internals').loadServerInternals(['EffortLevels']);
  const config = { providers: [{ id: 'p', model: 'm1', reasoningEffort: 'max' }], claudeThinkingEffort: 'medium', agentEffortRules: { claude: EffortLevels.CLI } };
  const service = { engine: 'openai', providerId: 'p' }, cli = { engine: 'agent', agentCliType: 'claude' };
  for (const [thread, api, program] of [[{}, 'max', 'medium'], [{ threadEffort: '' }, '', ''], [{ threadEffort: 'minimal' }, 'minimal', 'low'], [{ threadEffort: 'xhigh' }, 'xhigh', 'xhigh'], [{ threadEffort: 'wrong' }, 'max', 'medium']]) {
    assert.equal(effortForThread(thread, service, config).current, api);
    assert.equal(effortForThread(thread, cli, config).current, program);
  }
  const running = await open(config, { threadEffort: '' }, { runs: () => true });
  assert.equal(running.say('model'), 'm1', 'the default of a model nobody knows has no name');
});

test('the menu has the levels of this model by their own names, and says which one works', async () => {
  const { shortName } = await page.load('quiet-choices.js'), { EffortLevels: levels } = require('../lib/server-internals').loadServerInternals(['EffortLevels']);
  const at = (baseUrl, more = {}) => { const provider = { id: 'p', label: 'P', baseUrl, model: 'm1', ...more }; return { providers: [{ ...provider, effortRules: levels.rules(provider) }] }; };
  const row = own => [...own.menu.querySelectorAll('[data-level]')], says = own => row(own).map(one => (one.getAttribute('aria-pressed') === 'true' ? `[${one.textContent}]` : one.textContent)).join(' ');
  const settled = async () => { await page.settle?.(); await new Promise(resolve => setTimeout(resolve, 5)); };
  // A service that is known: its names, not translated; its default is the one that works while nothing is chosen, and the sentence below the box says so.
  const known = await open(at('https://api.deepseek.com')); known.draw('model');
  assert.deepEqual([known.say('model'), says(known)], ['m1 · high', 'low [high] max']);
  const group = known.menu.querySelector('.look-levels');
  assert.equal(group.getAttribute('aria-label'), '想多深');
  assert.match(known.menu.querySelector('.look-thinking').textContent, /想多深/);
  assert.equal(group.querySelectorAll('.look-picked').length, 1);
  assert.equal(group.querySelector('.look-picked').parentNode.dataset.level, 'high');
  const unknown = await open(at('https://relay.example')); unknown.draw('model');
  assert.match(unknown.menu.querySelector('.look-thinking').textContent, /模型默认/);
  known.press('high'); await settled(); assert.deepEqual(known.did.splice(0)[0], ['patch', { threadEffort: 'high' }], 'the default can be fixed, too');
  // Pressing the level that was chosen goes back to the default of the model.
  const fixed = await open(at('https://api.deepseek.com'), { threadEffort: 'max' }); fixed.draw('model'); assert.deepEqual([fixed.say('model'), says(fixed)], ['m1 · max', 'low high [max]']);
  assert.equal(row(fixed)[2].title, zh['look.think.again']); fixed.press('max'); await settled(); assert.deepEqual(fixed.did.splice(0)[0], ['patch', { threadEffort: '' }]);
  // A level this model does not have: what is really used is shown.
  const near = await open(at('https://api.deepseek.com'), { threadEffort: 'xhigh' }); near.draw('model'); assert.deepEqual([near.say('model'), says(near)], ['m1 · high', 'low [high] max']);
  // Nobody knows the service: three levels, and one that was saved before stays among them.
  const relay = await open(at('https://relay.example'), { threadEffort: 'medium' }); relay.draw('model'); assert.deepEqual([relay.say('model'), says(relay)], ['m1 · Medium', 'Low [Medium] High Max']);
  // Said by the person, and a model without levels: no row at all.
  const own = await open(at('https://relay.example', { effortChoices: { m1: ['low', 'high'] } }), { threadEffort: 'max' }); own.draw('model'); assert.deepEqual([own.say('model'), says(own)], ['m1 · High', 'Low [High]']);
  const none = await open(at('https://relay.example', { effortChoices: { m1: [] } }), { threadEffort: 'max' }); none.draw('model'); assert.deepEqual([none.say('model'), says(none), none.menu.querySelector('.look-levels')], ['m1', '', null]);
  // Refused by the service: the sentence does not claim it any longer, the menu says why.
  const refused = await open(at('https://relay.example', { effortRefused: { m1: ['max'] } }), { threadEffort: 'max' }); refused.draw('model');
  assert.deepEqual([refused.say('model'), says(refused)], ['m1', 'Low High Max']); assert.ok(refused.text().includes(t('look.think.refused', { level: 'Max' })), refused.text());
  assert.equal(shortName('qwen3-235b-a22b-thinking-2507'), 'qwen3-235b-a22b…ing-2507'); assert.equal(shortName('DeepSeek V3'), 'DeepSeek V3');
});

test('with more models than one sees at a glance: what was used on top, every other one once below its service, and a field that searches both', async () => {
  const { createQuietChoices } = await page.load('quiet-choices.js');
  const providers = ['p', 'q'].map(id => ({ id, label: id.toUpperCase(), model: 'first' }));
  const choices = createQuietChoices({ state: { config: { ...FRESH, activeProvider: 'p', providers } }, t });
  const menu = page.document.createElement('div');
  page.add('div', '', 'look-say').append(menu);
  const candidates = ['first', 'a', 'b', 'c', 'd', 'shared'].map(id => ({ id, label: id, group: 'p', groupLabel: 'P' }));
  candidates.push({ id: 'shared', label: 'shared', group: 'q', groupLabel: 'Q' });
  const own = { session: () => ({ id: 's' }), options: () => candidates, usage: () => [{ engine: 'openai', provider: 'q', model: 'shared', turns: 1, lastAt: new Date().toISOString() }], focus() {} };
  choices.menu('model', menu, own);
  const rows = () => menu.querySelectorAll('[data-model-id]').map(row => row.dataset.providerId + ':' + row.dataset.modelId), heads = () => menu.querySelectorAll('.steward-chip-group').map(node => node.textContent);
  assert.deepEqual(rows(), ['p:first', 'q:shared', 'p:a', 'p:b', 'p:c', 'p:d', 'p:shared'], 'the one in use and the one used last, by the right service');
  assert.deepEqual(heads(), [zh['stewardShell.chips.groupRecent'], 'P'], 'a service whose models all stand above has no heading');
  const field = menu.querySelector('input'); field.value = 'Q sha'; field.oninput(); assert.deepEqual([rows(), heads()], [['q:shared'], ['Q']]);
  field.value = 'nobody'; field.oninput(); assert.ok(menu.textContent.includes(zh['stewardShell.chips.noMatch'])); field.value = ''; field.oninput(); assert.equal(rows().length, 7);
});

test('the quiet sentence needs a service only for shared display names', async () => {
  const providers = ['p', 'q'].map((id, i) => ({ id, label: 'Gateway', model: 'm' + (i + 1), models: [{ id: 'm' + (i + 1), label: 'Qwen' }] }));
  const own = await open({ providers });
  assert.equal(own.say('model'), 'Qwen · Gateway (p)');
  assert.equal(own.chip.dataset.modelTitle, 'Qwen · Gateway (p) · m1');
  providers[1].enabled = false;
  assert.deepEqual([own.say('model'), own.chip.dataset.modelTitle], ['Qwen', 'Qwen · Gateway · m1']);
});

test('beside its service a long name is short enough for both, and the effort follows after a space', async () => {
  const label = 'deepseek-v3.2-reasoner-20261101', at = (id, name) => ({ id, label: name, baseUrl: 'https://' + id + '.example', model: 'm', models: [{ id: 'm', label }], effortChoices: { m: ['low', 'high'] } });
  const providers = [at('p', 'OpenRouter'), at('q', 'Other')];
  const own = await open({ providers }, { threadEffort: 'high' });
  assert.equal(own.say('model'), 'deeps…20261101 · OpenRouter · High');
  assert.equal(own.chip.dataset.modelTitle, label + ' · OpenRouter · m · High');
  assert.equal(own.chip.dataset.modelName, 'deeps…20261101', 'only the name of the model gives way');
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { createQuietChoices } = await page.load('quiet-choices.js');
  const state = { config: { ...FRESH, activeProvider: 'p', providers } }, said = createQuietChoices({ state, t }), host = page.add('div');
  const chips = createQuickSwitchChips({ quiet: () => said, api: async () => null, t, state });
  chips.mount(host); chips.setSession({ id: 's', threadEffort: 'high' });
  const value = host.querySelector('[data-chip="model"] .steward-chip-value');
  assert.equal(value.textContent, 'deeps…20261101 · OpenRouter · High');
  assert.ok(value.classList.contains('has-model-name'), 'the look keeps the spaces between the two parts by this class');
  providers[1].enabled = false; providers[0].models = [{ id: 'm', label: 'V3' }]; providers[0].label = 'm';
  chips.setSession({ id: 's' });
  assert.deepEqual([value.textContent, value.classList.contains('has-model-name'), value.children.length], ['V3', false, 0], 'a short sentence is one piece');
});

test('a list that is opened for something tells once what was chosen in it, also the one in use; opened as always, or shut, it tells nothing', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { createQuietChoices } = await page.load('quiet-choices.js');
  const provider = { id: 'p', label: 'P', model: 'm1', baseUrl: 'https://p.example', models: ['m1', 'm2'].map(id => ({ id, label: id })) }, state = { config: { activeProvider: 'p', providers: [provider] } }, host = page.add('div', '', 'look-say'), told = [];
  let refuse = false; const chips = createQuickSwitchChips({ state, t, quiet: () => said, api: async (url, options) => (refuse ? { ok: false, error: 'x' } : { ok: true, session: { id: 'thread', ...JSON.parse(options?.body || '{}') } }) }), said = createQuietChoices({ t, state });
  chips.mount(host); chips.setSession({ id: 'thread', engineRoute: { engine: 'openai', providerId: 'p', model: 'm1' } });
  const menu = host.querySelector('[data-kind="model"]'), purpose = { words: 'Try it with', then: saved => told.push(saved.engineRoute.model) }, choose = async id => { menu.querySelector(`[data-model-id="${id}"]`).click(); await new Promise(go => setTimeout(go, 0)); };
  chips.open('model', purpose); assert.ok(menu.textContent.startsWith('Try it with')); await choose('m2'); assert.deepEqual(told.splice(0), ['m2']);
  chips.open('model', purpose); await choose('m2'); assert.deepEqual(told.splice(0), ['m2'], 'the one in use: it is to be tried with that');
  chips.open('model', purpose); chips.closeMenu(); chips.open('model'); assert.ok(menu.textContent.startsWith(t('look.model.title'))); await choose('m1'); assert.deepEqual(told, [], 'the purpose is gone with the list it was for');
  // Behind "all models" it still says what for, and the thread that follows the usual model is a choice like any other.
  chips.open('model', purpose); assert.equal(menu.getAttribute('aria-label'), 'Try it with'); menu.querySelector('[data-chip-action="all"]').click(); assert.ok(menu.textContent.startsWith('Try it with'));
  menu.querySelector('[data-model-follow]').click(); await new Promise(go => setTimeout(go, 5)); assert.deepEqual(told.splice(0), ['']); chips.open('model'); assert.equal(menu.getAttribute('aria-label'), null); chips.closeMenu();
  refuse = true; chips.open('model', purpose); await choose('m2'); assert.deepEqual(told, [], 'not saved: nothing is done with it');
});

test('a service default stays linked and names containing a comma keep their case', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { createQuietChoices } = await page.load('quiet-choices.js');
  const label = 'Model, XL ' + 'long'.repeat(24), provider = { id: 'p', label: 'P', model: 'm99', baseUrl: 'https://p.example', models: [] };
  const state = { config: { activeProvider: 'p', providers: [provider] } }, sent = [], host = page.add('div', '', 'look-say');
  const translate = (key, params = {}) => String(en[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]);
  const said = createQuietChoices({ t: translate, state }), chips = createQuickSwitchChips({ state, t: translate, quiet: () => said,
    api: async (url, options) => { if (options?.method) sent.push(url); return { ok: true }; } });
  chips.mount(host);
  const session = { id: 'thread', engineRoute: { engine: 'openai', providerId: 'p', model: '' } };
  provider.models = Array.from({ length: 100 }, (_, i) => ({ id: 'm' + i, label: i === 99 || i === 0 ? label : 'Model ' + i }));
  chips.setSession(session); chips.open('model');
  const trigger = host.querySelector('[data-chip="model"]'), menu = host.querySelector('[data-kind="model"]');
  assert.ok(trigger.title.includes(label));
  assert.ok(trigger.textContent.includes('Model, XL') && !trigger.textContent.includes(' · '));
  assert.equal(menu.querySelectorAll('[data-model-id]').length, 100);
  assert.equal(menu.querySelector('.look-models').querySelectorAll('[data-model-id]').length, 100, 'they scroll; the levels below stay in sight');
  const picked = menu.querySelector('[aria-checked="true"]');
  assert.equal(picked.dataset.modelId, 'm99');
  assert.equal(picked.querySelector('.look-aside').textContent, 'm99');
  assert.equal(menu.querySelector('[data-model-id="m0"] .look-aside').textContent, 'm0');
  assert.ok(picked.getAttribute('aria-label').includes(label));
  picked.click(); assert.deepEqual(sent, []); assert.ok(menu.hidden);
  provider.model = 'm77'; chips.render(); chips.open('model');
  assert.equal(menu.querySelector('[aria-checked="true"]').dataset.modelId, 'm77');
  assert.equal(session.engineRoute.model, ''); chips.closeMenu();
});

test('an empty list retains exact effort and refresh can bring back a searchable list', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { createQuietChoices } = await page.load('quiet-choices.js');
  const state = { config: { activeProvider: 'p', providers: [{ id: 'p', label: 'P', baseUrl: 'https://p.example' }] } };
  const said = createQuietChoices({ t, state }), host = page.add('div', '', 'look-say');
  let tail;
  const chips = createQuickSwitchChips({ state, t, quiet: () => said, modelMenuExtras: { appendTail: (_, ctx) => { tail = ctx; } } });
  chips.mount(host); chips.setSession({ id: 'empty', threadEffort: 'minimal' }); chips.open('model');
  const menu = host.querySelector('[data-kind="model"]');
  assert.ok(menu.textContent.includes(zh['stewardShell.chips.noModels']));
  menu.querySelector('[data-chip-action="all"]').click();
  assert.equal(tail.effort.current, 'minimal');
  assert.ok(menu.textContent.includes(zh['stewardShell.chips.noModels']));
  state.config.providers[0].models = Array.from({ length: 100 }, (_, i) => 'entry-' + i);
  tail.redraw(); tail.redraw();
  assert.equal(menu.querySelectorAll('input').length, 1);
  assert.ok(!menu.textContent.includes(zh['stewardShell.chips.noModels']));
  const search = menu.querySelector('input'); search.value = 'entry-99'; search.oninput();
  assert.ok(menu.querySelector('[data-model-id="entry-99"]') && !menu.querySelector('[data-model-id="entry-98"]'));
  chips.closeMenu();
});

test('under the box of the steward stands the model he answers with, named as in a thread, and a choice there is saved with its service', async () => {
  const { bindStewardModel } = await page.load('look-steward-model.js'), { CONFIG_CHANGED_EVENT } = await page.load('util.js');
  const at = (id, more) => ({ id, label: 'Relay', baseUrl: `https://${id}.example/v1`, type: 'openai-compat', model: 'qwen', models: [{ id: 'qwen', label: 'Qwen' }, { id: 'ear', caps: ['asr'] }], ...more });
  const state = { config: { ...FRESH, activeProvider: 'one', providers: [at('one'), at('two', { models: [{ id: 'qwen', label: 'Qwen' }, { id: 'big', label: 'Big' }] }), at('claude-cli'), at('off', { enabled: false })] } };
  const sent = []; let saves = true;
  const seat = page.add('span', '', 'look-steward-model'); seat.hidden = true;
  bindStewardModel({ state, t, save: async patch => { sent.push(patch); if (saves) { Object.assign(state.config, patch); page.document.dispatchEvent(new Event(CONFIG_CHANGED_EVENT)); } return saves; } });
  const select = seat.querySelector('select'), words = () => seat.querySelector('.look-model-words').textContent, whole = () => seat.querySelector('.look-model-pick').title, chosen = () => select.options.find(one => one.value === select.value).textContent;
  assert.equal(seat.hidden, false); assert.equal(select.getAttribute('aria-label'), zh['settings.steward.model']);
  assert.ok(words().startsWith('Qwen · ') && whole() === 'Qwen · Relay (one.example) · qwen', words() + ' / ' + whole());
  assert.equal(chosen(), zh['settings.steward.providerFollow'] + ' · Qwen · Relay (one.example)', 'nothing chosen: the model of the chats, and which one that is');
  assert.deepEqual(select.options.slice(1).map(one => one.textContent), ['Qwen · Relay (one.example)', 'Qwen · Relay (two.example)', 'Big · Relay (two.example)'], 'no ears, nothing that is switched off');
  const pick = async value => { select.value = value; select.dispatchEvent(new Event('change')); await page.wait(5); };
  await pick('["two","big"]');
  assert.deepEqual([sent, words(), whole()], [[{ stewardProviderId: 'two', stewardModel: 'big' }], 'Big', 'Big · Relay (two.example) · big']);
  saves = false; await pick('["one","qwen"]');
  assert.deepEqual([words(), chosen()], ['Big', 'Big · Relay (two.example)'], 'not saved: the list shows what holds');
  saves = true; await pick(''); assert.deepEqual(sent.at(-1), { stewardProviderId: '', stewardModel: '' });
  state.config.providers = []; page.document.dispatchEvent(new Event(CONFIG_CHANGED_EVENT)); assert.equal(words(), zh['modelChoice.noneShort']);
});
