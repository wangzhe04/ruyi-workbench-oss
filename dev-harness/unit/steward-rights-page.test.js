'use strict';
// 4.0: what the pages say about the steward's rights goes by his level (public/js/steward-rights.js): the single switches as they count now, the same as the program's own reading
// (06i stewardSwitches), the line of the front page of the settings, and the sentence under the box (js/quiet-choices.js).
require('../lib/self-isolate-home');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path'), { pathToFileURL } = require('url');
const { loadServerInternals } = require('../lib/server-internals');
const js = name => import(pathToFileURL(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', name)).href);
let s, page, lines, quiet, chips;
before(async () => {
  s = loadServerInternals(['stewardSwitches', 'stewardRightsLevel', 'STEWARD_RIGHTS_SWITCHES', 'readConfig']);
  page = await js('steward-rights.js'); lines = await js('look-settings-lines.js'); quiet = await js('quiet-choices.js'); chips = await js('steward-chips.js');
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
