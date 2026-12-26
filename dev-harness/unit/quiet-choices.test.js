'use strict';
// 3.5 面6: the two sentences under the box of the new look and the menu behind each (public/js/quiet-choices.js).
//   1 what the menu of the rights promises is what the program does: each sentence is put to the gate itself (07 nativeToolGate, 06i stewardExemptDelegationVerdict)
//   2 "the steward says yes for you" stands there only where it can happen
//   3 what is in the menus: the words, how many things to press, the question before the two levels that ask least
//   4 how long it thinks: three words for eight settings, and none of the eight is hidden
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-quiet-choices-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const program = require('../lib/server-internals').loadServerInternals(['nativeToolGate', 'stewardExemptHits', 'stewardExemptDelegationVerdict', 'stewardPaidSubmissionReason']);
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
  // Why the short sentence says "by a command": the program's own tool keeps what it deletes, and is not asked about at this level.
  assert.equal(gate('auto', ['edit', 'file_delete', { path: 'a.txt' }]), 'allow');
  assert.ok(zh['look.rights.auto.hint'].includes('用命令删东西') && en['look.rights.auto.hint'].includes('by a command'));
});

test('what the steward may allow, and what always waits, are the two rows of the menu', () => {
  const verdict = (call, more = {}) => program.stewardExemptDelegationVerdict({ enabled: true, liveMode: 'auto', explicitUnwatch: false, scan: program.stewardExemptHits(call[1], call[2]), excerptChars: 40, taint: { tainted: false }, riskNote: 'ok', recentCount: 0, ...more });
  for (const call of [DELETE, INSTALL, CLOSE, SEND]) assert.equal(verdict(call).delegable, true, `${zh['look.rights.nods.what']}: ${call[2].command}`);
  for (const call of [OFF, SYSTEM, MAIL]) assert.equal(verdict(call).delegable, false, `${zh['look.rights.waits.what']}: ${call[2].command}`);
  assert.equal(verdict(RIDDLE).delegable, false); assert.notEqual(program.stewardPaidSubmissionReason(PAY[1], PAY[2]), '', 'paying: 13l hands it back before anything else');
  for (const off of [{ enabled: false }, { explicitUnwatch: true }, { liveMode: 'default' }, { liveMode: 'bypass' }]) assert.equal(verdict(DELETE, off).delegable, false, JSON.stringify(off));
});

test('the steward is spoken of only where he can say yes', async () => {
  const { levelOf, mayNod } = await page.load('quiet-choices.js'), on = { stewardEnabled: true, stewardExemptDelegationV1: true };
  assert.equal(mayNod({}, on), true); assert.equal(mayNod({ stewardWatch: true }, on), true);
  for (const [session, config] of [[{ stewardWatch: false }, on], [{}, { ...on, stewardEnabled: false }], [{}, { ...on, stewardExemptDelegationV1: false }], [{}, {}]]) assert.equal(mayNod(session, config), false);
  assert.equal(levelOf({}, { permissionMode: 'plan' }), 'plan'); assert.equal(levelOf({ permissionMode: 'auto' }, { permissionMode: 'plan' }), 'auto'); assert.equal(levelOf(null, {}), 'default'); assert.equal(levelOf({ permissionMode: 'x' }, {}), 'default');
});

async function open(config = {}, session = {}, extra = {}) {
  const { createQuietChoices } = await page.load('quiet-choices.js'), did = [];
  const state = { config: { permissionMode: 'default', stewardEnabled: true, stewardExemptDelegationV1: true, activeProvider: 'p', providers: [{ id: 'p', label: 'DeepSeek', baseUrl: 'https://api.example.com', model: 'm1', reasoningEffort: '' }, { id: 'q', label: 'Local', baseUrl: 'http://127.0.0.1:11434', model: 'm9' }], ...config } };
  const thread = { id: 's', ...session }, said = createQuietChoices({ t, state, saveEffort: (route, effort) => { did.push(['effort', route.providerId, effort]); return true; }, openSettings: tab => did.push(['settings', tab]), tidy: () => did.push(['tidy']), showRoom: () => did.push(['room']), ...extra });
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
  assert.ok(own.buttons() <= 7, `${own.buttons()} buttons`); assert.ok(own.text().length <= 200, `${own.text().length} characters`);
  assert.ok(own.text().includes(zh['look.rights.nods.what']) && own.text().includes(zh['look.rights.nodsOn']));
  own.press('先出计划'); assert.deepEqual(own.did.splice(0), [['close'], ['patch', { permissionMode: 'plan' }]], 'more careful: at once');
  own.draw('permission'); own.press('什么都不问'); assert.ok(own.text().includes(zh['look.rights.bypass.ask']) && !own.did.length, 'less careful: asked first');
  own.press('算了'); assert.deepEqual(own.did.splice(0), [['close']]);
  own.draw('permission'); own.press('什么都不问'); own.press('就这样，不问'); assert.deepEqual(own.did.splice(0), [['close'], ['patch', { permissionMode: 'bypass', confirm: true }]]);
  own.draw('permission'); own.press(zh['look.rights.everywhere']); assert.ok(own.text().includes(zh['look.rights.auto.yes']) && !own.did.length, 'for new threads, too: asked as well');
  const calm = await open(); assert.equal(calm.say('permission'), '每步都问'); calm.draw('permission'); assert.ok(calm.text().includes(zh['look.rights.follows']));
  calm.press('危险的才问'); assert.ok(calm.text().includes(zh['look.rights.waits.what']) && !calm.did.length); calm.press('就这样'); assert.deepEqual(calm.did.at(-1), ['patch', { permissionMode: 'auto', confirm: true }]);
  const alone = await open({}, { permissionMode: 'auto', stewardWatch: false }); alone.draw('permission');
  assert.ok(!alone.text().includes(zh['look.rights.nods.what']) && alone.text().includes(zh['look.rights.waits.all']), 'a thread he has been told to leave alone: nobody says yes for you');
  const same = await open({ permissionMode: 'plan' }, { permissionMode: 'plan' }); same.draw('permission'); same.press(zh['look.rights.follow']); assert.deepEqual(same.did.at(-1), ['patch', { permissionMode: null }]);
});

test('the menu of the model: at most twelve things to press; everything else stands behind one line', async () => {
  const own = await open(); assert.equal(own.say('model'), 'm1，照常想');
  own.draw('model');
  assert.ok(own.buttons() <= 12, `${own.buttons()} buttons`); assert.ok(own.text().length <= 130, `${own.text().length} characters`);
  assert.ok(own.text().includes('用 DeepSeek 的对话一起改') && own.text().includes(zh['look.model.usual']));
  own.press('仔细想'); await page.settle?.(); await new Promise(resolve => setTimeout(resolve, 5)); assert.deepEqual(own.did.splice(0), [['effort', 'p', 'high'], ['again']]);
  own.draw('model'); own.press('m2'); assert.deepEqual(own.did.splice(0), [['pick', 'p', 'm2']]);
  own.draw('model'); own.press('整理一下'); assert.deepEqual(own.did.splice(0), [['close'], ['tidy']]);
  own.draw('model'); own.press('这个对话还很宽裕'); assert.deepEqual(own.did.splice(0), [['close'], ['room']]);
  own.draw('model'); own.press('更多模型和引擎'); assert.deepEqual(own.did.splice(0), [['old', 'model']]);
  const full = await open({}, {}, { room: () => 71 }); full.draw('model'); assert.ok(full.text().includes(t('ctx.plain.used', { pct: 71 })));
  const local = await open({ activeProvider: 'q' }); local.draw('model'); assert.ok(local.text().includes(zh['look.model.usual'])); const away = await open({}, { engineRoute: { engine: 'openai', providerId: 'q', model: 'm9' } }); away.draw('model'); assert.ok(away.text().includes(zh['look.model.here']));
  const none = await open({}, { engineRoute: { engine: 'agent', agentCliType: 'kimi', model: '' } }); assert.equal(none.say('model'), null); assert.equal(none.draw('model'), false, 'nobody answers this thread: the page of today says what to do');
});

test('three words for eight settings; a setting that is none of the three is named', async () => {
  const { THINK, shortName, thinkOf } = await page.load('quiet-choices.js');
  assert.deepEqual(['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(thinkOf), ['usual', 'quick', 'quick', 'quick', 'usual', 'careful', 'careful', 'careful']);
  for (const [name, effort] of Object.entries(THINK)) assert.equal(thinkOf(effort), name);
  const own = await open({ providers: [{ id: 'p', label: 'DeepSeek', baseUrl: 'https://api.example.com', model: 'm1', reasoningEffort: 'max' }] }); assert.equal(own.say('model'), 'm1，仔细想');
  own.draw('model'); assert.ok(own.text().includes(t('look.think.exact', { value: zh['provider.reasoningEffort.max'] })));
  assert.equal(shortName('qwen3-235b-a22b-thinking-2507'), 'qwen3-235b-a22b…ing-2507'); assert.equal(shortName('DeepSeek V3'), 'DeepSeek V3');
});
