'use strict';
// Settings, "Skills and templates", as somebody uses it: a template that is being edited keeps its text, and the switch
// "resident" does what it shows, also after a change in the library. The real page module runs in a small page
// (lib/page-dom-modules.js). The pure rules of the same module are in settings-skills.test.js.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom-modules');

const page = openPage(), { document } = page;
let create, t, library, templates, resident, registry, hold, arrive, domain;
before(async () => {
  library = page.add('div', 'skillModal', 'modal-backdrop hidden');
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  create = (await page.load('settings-skills.js')).createSettingsSkillsDomain;
});
beforeEach(async () => {
  document.getElementById('settingsSkillsHost')?.remove();
  page.add('div', 'settingsSkillsHost');
  page.questions.length = 0;
  page.answer = true;
  templates = ['one', 'two', 'three'].map((text, i) => ({ name: 'T' + (i + 1), text }));
  resident = [];
  registry = ['alpha', 'beta'].map(id => ({ kind: 'skill', id, source: 'user', available: true }));
  let waiting = Promise.resolve();
  domain = create({
    t, confirmDanger: async () => true, getTemplates: () => structuredClone(templates), saveTemplates: next => { templates = next; },
    api: async () => { await waiting; return { playbooks: [] }; }, openSkillPanel: () => library.classList.remove('hidden'),
    skills: {
      RESIDENT_SKILL_MAX: 8, residentSkillIds: () => [...resident], refreshSkillRegistry: async () => { await waiting; return registry; },
      skillDisplayName: entry => entry.id, skillDisplayDescription: () => '', skillDisplaySource: () => '', skillDisplayUnavailableReason: () => '',
      // skills-memory.js turns round what is stored.
      toggleResidentSkill: async entry => { resident = resident.includes(entry.id) ? resident.filter(id => id !== entry.id) : [...resident, entry.id]; },
    },
  });
  hold = () => { waiting = new Promise(resolve => { arrive = resolve; }); };
});

const row = name => document.querySelectorAll('[data-template-index]').find(node => node.textContent.includes(name));
const press = (name, key) => page.button(t(key), row(name)).click();
const form = () => ['.setskill-tpl-name', '.setskill-tpl-text'].map(selector => document.querySelector(selector)?.value);

test('deleting another template leaves the open form with its text, and saves it into the right one', async () => {
  await domain.open();
  press('T2', 'common.edit');
  page.type(document.querySelector('.setskill-tpl-text'), 'two, written anew');
  press('T1', 'common.delete');
  await page.wait();
  assert.deepEqual(form(), ['T2', 'two, written anew']);
  press('', 'common.save');
  assert.deepEqual(templates, [{ name: 'T2', text: 'two, written anew' }, { name: 'T3', text: 'three' }]);
  assert.deepEqual(form(), [undefined, undefined]);
});
test('opening another template asks before it throws written text away, and asks nothing when nothing was changed', async () => {
  await domain.open();
  press('T2', 'common.edit');
  press('T1', 'common.edit');
  assert.deepEqual([form(), page.questions.length], [['T1', 'one'], 0]);
  page.type(document.querySelector('.setskill-tpl-text'), 'one, written anew');
  page.answer = false;
  press('T3', 'common.edit');
  assert.deepEqual([form(), page.questions], [['T1', 'one, written anew'], [t('modal.discardConfirm')]]);
  page.answer = true;
  press('T3', 'common.edit');
  assert.deepEqual(form(), ['T3', 'three']);
  // What was given up does not come back.
  press('T1', 'common.edit');
  assert.deepEqual([form(), page.questions.length], [['T1', 'one'], 2]);
});
test('the lists that arrive later do not redraw the form somebody writes in', async () => {
  hold();
  const opened = domain.open();
  press('T1', 'common.edit');
  const field = document.querySelector('.setskill-tpl-text');
  field.focus();
  page.type(field, 'one, half');
  arrive();
  await opened;
  assert.equal(document.querySelectorAll('[data-skill-id]').length, 2, 'the skills are there');
  assert.deepEqual([field.isConnected, document.activeElement === field, field.value], [true, true, 'one, half']);
});

const toggle = id => document.querySelector(`[data-skill-id="${id}"] .setskill-switch`);
test('after the library closes the page shows what was changed there', async () => {
  await domain.open();
  document.querySelector('.setskill-open-library').click();
  resident = ['alpha'];
  registry = registry.slice(0, 1);
  library.classList.add('hidden');
  page.fire(library, 'ruyi:modalclosed', { bubbles: false });
  await page.wait();
  assert.deepEqual([toggle('alpha').checked, toggle('beta')], [true, null]);
});
test('a switch that is out of date never does the opposite of what it shows', async () => {
  await domain.open();
  resident = ['alpha'];
  page.choose(toggle('alpha'), true);
  await page.wait();
  assert.deepEqual([resident, toggle('alpha').checked], [['alpha'], true]);
  page.choose(toggle('alpha'), false);
  await page.wait();
  assert.deepEqual([resident, toggle('alpha').checked], [[], false]);
});
