'use strict';
// 4.0: what the pages say about the steward's rights goes by his level (public/js/steward-rights.js): the single switches as they count now, the same as the program's own reading
// (06i stewardSwitches), the line of the front page of the settings, and the sentence under the box (js/quiet-choices.js).
// The table itself: drawn from one answer of the program, and only when that was made from the settings that are shown; left alone when nothing has changed; a change that was not stored says so.
// And the sentences around it: each is held against the gate it speaks of.
require('../lib/self-isolate-home');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path'), { pathToFileURL } = require('url');
const { loadServerInternals } = require('../lib/server-internals');
const { openPage, tick, PUBLIC } = require('../lib/page-dom');
const browser = openPage(), { document } = browser, node = id => document.getElementById(id);
const js = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href), [zh, en] = ['zh-CN', 'en-US'].map(name => require(path.join(PUBLIC, 'locales', name + '.json')));
let s, page, lines, quiet, chips, i18n, moves, confirm, look;
before(async () => {
  s = loadServerInternals(['stewardSwitches', 'stewardRightsLevel', 'STEWARD_RIGHTS_SWITCHES', 'STEWARD_RIGHTS_LEVELS', 'stewardRightsShown', 'stewardSwitchesOff', 'stewardMayAct', 'readConfig']);
  page = await js('steward-rights.js'); lines = await js('look-settings-lines.js'); quiet = await js('quiet-choices.js'); chips = await js('steward-chips.js');
  i18n = await js('i18n.js'); moves = await js('look-moves.js'); confirm = await js('confirm-panel.js'); look = await js('look.js');
  browser.fromIndex(); await i18n.setLocale('zh-CN');
});
const AUTO = { retry: true, resume: null, relay: false, newThread: true, answer: true, schedule: true, continueUnfinished: false };

test('the switches of the page are the switches of the program, at every level and with each of them off', () => {
  const all = s.STEWARD_RIGHTS_SWITCHES;
  for (const stewardRightsV1 of ['careful', 'usual', 'free', 'nonsense', undefined]) for (const off of [[], ...all.map(name => [name]), all]) for (const stewardExemptDelegationV1 of [true, false]) {
    const config = { stewardRightsV1, stewardRightsOffV1: off, stewardAutoActions: AUTO, stewardExemptDelegationV1 };
    assert.equal(page.stewardRightsLevel(config), s.stewardRightsLevel(config)); assert.deepEqual(page.stewardSwitchesNow(config), s.stewardSwitches(config), JSON.stringify(config));
  }
});
test('the boxes: at usual as stored, and as before for a value that is missing; at careful off and shut; at free on, except what was switched off', () => {
  const ids = ['cfgStewardAutoRetry', 'cfgStewardAutoResume', 'cfgStewardAutoRelay', 'cfgStewardAutoNewThread', 'cfgStewardAutoAnswer', 'cfgStewardAutoSchedule', 'cfgStewardAutoContinue', 'cfgStewardExemptDelegation'];
  const shows = config => { const boxes = Object.fromEntries(ids.map(id => [id, {}])); page.showStewardSwitches(config, id => boxes[id] || null); return ids.map(id => [id === 'cfgStewardAutoResume' ? boxes[id].value : boxes[id].checked, boxes[id].disabled]); }, open = list => list.map(value => [value, false]);
  assert.deepEqual(shows({ stewardAutoActions: AUTO, stewardExemptDelegationV1: false }), open([true, '', false, true, true, true, false, false]));
  assert.deepEqual(shows({}), open([true, '', false, true, false, true, true, true]), 'nothing stored: what the page showed before');
  assert.deepEqual(shows({ stewardRightsV1: 'careful', stewardAutoActions: AUTO, stewardExemptDelegationV1: true }), [false, 'off', false, false, false, false, false, false].map(value => [value, true]));
  assert.deepEqual(shows({ stewardRightsV1: 'free', stewardRightsOffV1: ['answer', 'resume'], stewardAutoActions: AUTO, stewardExemptDelegationV1: false }), open([true, 'off', true, true, false, true, true, true]));
});
test('the front page of the settings, and whether he may answer a question for the person, go by the level', () => {
  const line = config => lines.settingsLines({ stewardEnabledV1: true, ...config }, {}, { t: key => key, tCount: key => key, getLocale: () => 'zh-CN' }).steward, answers = config => chips.answers({}, { stewardEnabledV1: true, ...config });
  assert.deepEqual([line({}), line({ stewardExemptDelegationV1: false }), line({ stewardRightsV1: 'careful' }), line({ stewardRightsV1: 'free', stewardExemptDelegationV1: false })], ['look.settings.delegate', 'look.settings.on', 'look.settings.rights.careful', 'look.settings.rights.free']);
  assert.deepEqual([answers({ stewardAutoActions: AUTO }), answers({ stewardRightsV1: 'careful', stewardAutoActions: AUTO }), answers({ stewardRightsV1: 'free', stewardAutoActions: { answer: false } }), answers({ stewardRightsV1: 'free', stewardRightsOffV1: ['answer'], stewardAutoActions: AUTO })], [true, false, true, false]);
  const nods = config => quiet.mayNod({}, { stewardEnabledV1: true, activeProvider: 'p', providers: [{ id: 'p' }], stewardExemptDelegationV1: true, ...config });
  assert.deepEqual([nods({}), nods({ stewardRightsV1: 'careful' }), nods({ stewardRightsV1: 'free', stewardExemptDelegationV1: false }), nods({ stewardRightsV1: 'free', stewardRightsOffV1: ['stewardExemptDelegationV1'] })], [true, false, true, false]);
});

test('with a free hand there is no "as the thread has it" for going on after a restart; what was stored comes back with the other levels', () => {
  const box = node('cfgStewardAutoResume'), follow = box.options.find(one => one.value === ''), config = { stewardAutoActions: { ...AUTO }, stewardExemptDelegationV1: true }, kept = JSON.stringify(config);
  const at = stewardRightsV1 => { page.showStewardSwitches({ ...config, stewardRightsV1 }); return [box.value, follow.hidden, follow.disabled, box.options.length]; };
  assert.deepEqual([at('usual'), at('free'), at('careful'), at('free'), at('usual')], [['', false, false, 3], ['on', true, true, 3], ['off', false, false, 3], ['on', true, true, 3], ['', false, false, 3]]);
  assert.equal(JSON.stringify(config), kept);
});

// The table on the real page, with the answers of the real program; the test says when an answer comes, and whether.
async function open(config = {}, { save = null, ask = async () => true } = {}) {
  const visit = moves.createMoves(document), state = { config: { stewardAutoActions: AUTO, stewardExemptDelegationV1: true, stewardRightsOffV1: [], stewardRightsV1: 'usual', ...config } }, waiting = [], saves = [];
  const answer = (now = state.config) => JSON.parse(JSON.stringify({ ok: true, ...s.stewardRightsShown(now, []) }));
  const paint = page.rightsTable({ visit, state, ask, read: () => new Promise((resolve, reject) => waiting.push({ resolve, reject })),
    save: async patch => { saves.push(patch); const said = save ? await save(patch) : true; if (said) { const { confirm: sure, ...fields } = patch; state.config = { ...state.config, ...fields, stewardRightsOffV1: [] }; } return said; } });
  const part = node('cfgStewardRights'), all = selector => [...part.querySelectorAll(selector)], status = all('[role="status"]');
  return { visit, state, paint, waiting, saves, answer, part, all, button: level => all('thead button').find(one => one.dataset.level === level),
    comes: async (got = answer()) => { waiting.shift().resolve(got); await tick(2); }, fails: async () => { waiting.shift().reject(new Error('gone')); await tick(2); },
    rows: () => all('tbody tr').length, on: () => all('tbody td.on').map(cell => cell.parentNode.children.indexOf(cell) - 1), pressed: () => all('thead button').filter(one => one.getAttribute('aria-pressed') === 'true').map(one => one.dataset.level).join(),
    says: () => status.filter(one => !one.hidden).map(one => one.textContent).join('|'), busy: () => part.querySelector('tbody').getAttribute('aria-busy') === 'true' };
}
const FAILED = zh['settings.steward.rights.failed'], KEPT = level => zh['settings.steward.rights.notSaved'].replace('{{level}}', zh[`settings.steward.rights.level.${level}`]);

test('the levels are there before the table, in the order of the program, and who stands on one stays there when the table comes', async () => {
  assert.deepEqual([...page.LEVELS], [...s.STEWARD_RIGHTS_LEVELS]);
  const one = await open({ stewardRightsV1: 'free' });
  assert.deepEqual([one.all('thead button').map(button => button.textContent).join(), one.pressed(), one.rows(), one.says()], ['谨慎,照现在,放手', 'free', 0, '']);
  const field = one.part.querySelector('[data-level][aria-pressed="true"]'); field.focus();   // js/quiet-choices.js does this when the page has just been opened
  await one.comes(); assert.equal(one.rows(), s.stewardRightsShown({}, []).rows.length); assert.ok(document.activeElement === field && field.isConnected && one.on().every(i => i === 2)); one.visit.back();
});
test('no old cells under a new level: they are marked while the answer is on its way, and gone when none comes or it was made from other settings', async () => {
  const one = await open(); await one.comes(); const rows = one.rows(); assert.ok(rows && !one.busy());
  one.button('free').click(); await tick(2); assert.ok(one.pressed() === 'free' && one.busy() && one.on().every(i => i === 1), 'the level counts at once; the old cells keep their own column and are marked as old');
  await one.fails(); assert.deepEqual([one.rows(), one.busy(), one.pressed(), one.says(), one.all('thead button').some(button => button.disabled), one.all('li').length > 0], [0, false, 'free', FAILED, false, true]);
  void one.paint(); await one.comes(); assert.deepEqual([one.rows(), one.says(), one.on().every(i => i === 2)], [rows, '', true], 'the next paint has asked again');
  // Another window was quicker: the answer speaks of a level, or of switches, that this page does not show.
  one.button('usual').click(); await tick(2); await one.comes(one.answer({ ...one.state.config, stewardRightsV1: 'careful' })); assert.deepEqual([one.rows(), one.pressed(), one.says()], [0, 'usual', FAILED]);
  void one.paint(); await one.comes(one.answer({ ...one.state.config, stewardAutoActions: { ...AUTO, answer: false } })); assert.deepEqual([one.rows(), one.says()], [0, FAILED]);
  void one.paint(); await one.comes(); assert.deepEqual([one.rows(), one.says()], [rows, '']);
  // Two changes, one after the other: the first answer comes last.
  one.state.config = { ...one.state.config, stewardRightsV1: 'free' }; void one.paint(); const late = one.waiting.shift(), old = one.answer(); one.state.config = { ...one.state.config, stewardRightsV1: 'careful' }; void one.paint(); await one.comes(); late.resolve(old); await tick(2);
  assert.ok(one.pressed() === 'careful' && one.on().every(i => i === 0) && !one.says()); one.visit.back();
});
test('a level that was not stored: it says so beside the buttons, the old one stays chosen, and one can try again', async () => {
  let how = async () => false; const one = await open({}, { save: patch => how(patch) }); await one.comes();
  one.button('careful').click(); await tick(2); assert.deepEqual([one.pressed(), one.says(), one.all('table')[0].hasAttribute('aria-busy'), one.rows() > 0], ['usual', KEPT('usual'), false, true]);
  how = async () => { throw new Error('no line'); }; one.button('free').click(); await tick(2); assert.deepEqual([one.saves.length, one.saves[1].confirm, one.pressed(), one.says(), one.all('table')[0].hasAttribute('aria-busy')], [2, true, 'usual', KEPT('usual'), false], 'also when it breaks');
  how = async () => true; one.button('careful').click(); await tick(2); assert.deepEqual([one.pressed(), one.says()], ['careful', '']);
  how = async () => false; one.button('usual').click(); await tick(2); assert.equal(one.says(), KEPT('careful')); one.state.config = { ...one.state.config, stewardRightsV1: 'usual' }; void one.paint(); assert.deepEqual([one.pressed(), one.says()], ['usual', ''], 'another window has changed it since: the word is out of date'); one.visit.back();
});
test('the table is left alone when neither the settings nor the language have changed', async () => {
  const one = await open(); await one.comes(); const nodes = () => one.all('thead button, tbody tr, tbody td, .rights-always > *, li'), before = nodes();
  for (let i = 0; i < 3; i++) void one.paint(); await tick(2); assert.ok(!one.waiting.length && nodes().length === before.length && nodes().every((each, i) => each === before[i]), 'the same elements');
  one.state.config = { ...one.state.config, stewardAutoActions: { ...AUTO, newThread: false } }; void one.paint(); await one.comes(); assert.ok(nodes().every((each, i) => each === before[i]), 'a switch that changes no cell');
  await i18n.setLocale('en-US'); void one.paint(); await tick(2); assert.ok(one.all('thead button')[0] === before[0] && before[0].textContent === 'Careful' && one.all('tbody th')[0].textContent === en['settings.steward.rights.said'] && one.all('li')[0].textContent === en['settings.steward.rights.always.gone']);
  await i18n.setLocale('zh-CN'); one.visit.back();
});

test('the sentences around the switches say what the gates do', () => {
  // At 照现在: which threads does he answer for and say yes for, for which does he try again and pass words on?
  const modes = ['plan', 'default', 'acceptEdits', 'auto', 'bypass'], asks = modes.filter(mode => s.stewardMayAct(mode, 'question', 'edit') !== 'auto' && s.stewardMayAct(mode, 'permission', 'edit') !== 'auto');
  assert.deepEqual(asks, ['plan', 'default']); assert.ok(modes.every(mode => s.stewardMayAct(mode, 'failed', 'exec') === 'auto' && s.stewardMayAct(mode, 'relay', 'edit') === 'auto'));
  for (const [words, only] of [[zh, /只提议|才生效|只对/], [en, /suggestion|only applies|applies only/i]]) for (const [key, name] of [['settings.steward.group.autoHint', mode => `stewardShell.permission.${mode}.label`], [look.LEVEL_WORDS['settings.steward.group.autoHint'], mode => `look.rights.${mode}`]])
    assert.ok(!only.test(words[key]) && modes.every(mode => words[key].includes(words[name(mode)]) === asks.includes(mode)), `${key}: ${words[key]}`);
  // The switch for scheduled tasks asks nobody: on, he picks the place; off (also at 谨慎), the task opens its own (13t schedulerChooseDispatch).
  for (const key of ['careful', 'free']) assert.ok(/定时任务那一项除外/.test(zh[`settings.steward.rights.single.${key}`]) && /except the one for scheduled tasks/.test(en[`settings.steward.rights.single.${key}`]), key);
  assert.ok(/关掉.*新开.*不会问你/.test(zh['settings.steward.auto.scheduleHint']) && /off.*opens its own.*Neither asks you/.test(en['settings.steward.auto.scheduleHint']));
  // That thread is opened whatever the switch for new threads says (13s, no gate there), so this one does not speak of scheduled tasks.
  assert.ok(!/定时/.test(zh['settings.steward.auto.newThreadHint']) && !/schedul/i.test(en['settings.steward.auto.newThreadHint']));
  // Choosing 放手 begins with every switch on, whatever was off: the question before it says so, and so does the line over the switches.
  const was = { stewardRightsV1: 'usual', stewardAutoActions: { ...AUTO, answer: false }, stewardExemptDelegationV1: false }, off = s.stewardSwitchesOff({ stewardRightsV1: 'free' }, was, 'free');
  assert.ok(Object.values(s.stewardSwitches({ ...was, stewardRightsV1: 'free', stewardRightsOffV1: off })).every(on => on === true));
  assert.ok(confirm.CONFIRM_TEXT.stewardFreeHand.listKeys.includes('settings.steward.rights.freeAll') && /全部打开/.test(zh['settings.steward.rights.freeAll']) && /turned on/.test(en['settings.steward.rights.freeAll']));
  assert.ok(/重新打开/.test(zh['settings.steward.rights.single.free']) && /back on/.test(en['settings.steward.rights.single.free']));
  assert.ok(/联网/.test(zh['look.rights.nods.free']) && /going online/.test(en['look.rights.nods.free']), 'the network is named in both languages');
  // Publishing a package always goes to the person: it stands in that list, and nowhere among what he does.
  for (const [words, publish] of [[zh, /发布/], [en, /publish/i]]) assert.deepEqual(Object.keys(words).filter(key => /^(settings\.steward|look\.rights|look\.settings\.rights)/.test(key) && publish.test(words[key])), ['settings.steward.rights.always.gone']);
});
