'use strict';
// What the page says at a place is true of that place: the texts of index.html and of the language files, read as a person
// meets them. RUYI_TEST_PUBLIC runs it against the page of an older commit (lib/page-dom.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC, openPage } = require('../lib/page-dom');
const index = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8')));
const keyAt = id => new RegExp(`id="${id}"[^>]*data-i18n="([^"]+)"`).exec(index)[1];

test('the hint while something is dragged over the window speaks of files and of a folder', () => {
  assert.match(zh[keyAt('dropHint')], /文件当附件.*文件夹/);
  assert.match(en[keyAt('dropHint')], /attach files.*folder/i);
});

test('the memory panel names the limit that is really in force', async () => {
  const page = openPage(), { document } = page;
  page.fromIndex();
  const { setLocale } = await page.load('i18n.js'); await setLocale('zh-CN');
  const { state } = await page.load('state.js'), { createSkillsMemoryDomain } = await page.load('skills-memory.js');
  state.config = {}; state.currentSession = { id: 's', cwd: 'C:/x', memoriesExplicit: true, memories: [{ scope: 'global', id: 'm' }] };
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => 'C:/x', openModal() {} }), said = () => document.getElementById('memoryList').querySelector('.memory-hint').textContent;
  for (const [limits, count] of [[{ fixedSelectionMax: 40 }, 40], [undefined, 64]]) {
    page.api = url => (url.startsWith('/api/memory') ? { ok: true, memories: [], limits } : { ok: true });
    await domain.openMemoryPanel();
    assert.match(said(), new RegExp(`最多 ${count} 条`));
  }
});

// "Settings → Group → Page" and "the X page": both parts are read from the navigation of the settings, so a page that is
// renamed or moved shows here which texts still send people to the old place.
test('every text that sends somebody to a page of the settings names one that is there', () => {
  const nav = index.slice(index.indexOf('settings-nav-group'), index.indexOf('id="stab-basic"'));
  const groups = [...nav.matchAll(/settings-nav-label"[\s\S]*?data-i18n="([^"]+)"/g)].map(m => m[1]), pages = [...nav.matchAll(/data-stab="\w+"[^>]*data-i18n="([^"]+)"/g)].map(m => m[1]);
  assert.ok(groups.length >= 5 && pages.length >= 15, 'the navigation was found');
  const elsewhere = { 'settings.monthlyBudget.hint': '用量', 'onboarding.wizard.engine.cloud.description': '开放平台' };   // the page of the right column; the website of a provider
  for (const words of [zh, en]) {
    const [group, page] = [groups, pages].map(keys => keys.map(key => words[key])), wrong = [], starts = (names, said) => names.some(name => said === name || said.startsWith(name + ' ') || said.startsWith(name + '里'));
    for (const [key, text] of Object.entries(words)) {
      for (const [, path_] of text.matchAll(/(?:设置|Settings)\s*[→›>]\s*([^」”"“,，。.;；)）]+)/g)) {
        const [first, second] = path_.split(/\s*[→›>]\s*/).map(part => part.trim());
        if (!(group.includes(first) ? !second || starts(page, second) || key === 'onboarding.wizard.safety.stewardDelegation' : starts(page, first))) wrong.push(`${key}: ${path_}`);
      }
      for (const [, chinese, english] of text.matchAll(/「([^」]+)」页|the ([A-Z][\w& ]+?) (?:page|tab)\b/g)) if (![...page, ...group, elsewhere[key]].includes(chinese || english)) wrong.push(`${key}: ${chinese || english}`);
    }
    assert.deepEqual(wrong, []);
  }
  assert.match(zh['settings.models.row.asrFixHint'], /「语音识别」页/); assert.match(zh['settings.asr.noProvider'], /「模型服务商」页/);
});

test('a button that another text tells people to press has that name', () => {
  for (const words of [zh, en]) {
    assert.ok(words['settings.skills.playbooks.empty'].includes(words['playbook.create.action']), words['playbook.create.action']);
    assert.equal(words['playbook.create.modalTitle'], words['playbook.create.action']);
    const list = words['migration.refs.title'].replace(/\s*[（(]\{\{count\}\}[）)]/, '');
    for (const name of [words['migration.action.applyAll'], list]) assert.ok(words['migration.error.referenced'].includes(name), name);
  }
});

test('an application that may use Ruyi stands in the list with its folder, without a stray character', async () => {
  const page = openPage(), host = page.add('section', 'mcpConsumersPanel');
  const { setLocale } = await page.load('i18n.js'); await setLocale('en-US');
  const { state } = await page.load('state.js'); state.currentSession = { id: 's', cwd: 'D:\\project' };
  page.api = () => ({ ok: true, consumers: [{ id: 'c', label: 'MyApp', workspace: 'D:\\project', enabled: true }] });
  await (await page.load('mcp-consumers.js')).mountMcpConsumers(host);
  assert.ok(host.querySelectorAll('span').some(row => row.textContent === 'MyApp · D:\\project'), host.textContent);
});

test('the matrix says "not checked" when nobody was asked whether there is a network', async () => {
  const page = openPage(); page.fromIndex();
  const { setLocale } = await page.load('i18n.js'); await setLocale('en-US');
  const { popover } = await page.load('popover.js'), { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  page.api = url => (url.startsWith('/api/capabilities') ? { ok: true, network: { online: null, unasked: true }, capabilities: { network: { online: null, unasked: true } } } : { ok: true });
  const nav = createNavigationControlsDomain({ popover });
  await nav.fetchCapabilities(true); nav.openCapPopover(); await page.wait(10);
  assert.match(page.document.querySelector('.cap-pop').textContent, /NetworkNot checked/);
});

const guide = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/docs/manuals', name), 'utf8').replace(/\*\*/g, '').replace(/\s+/g, ' ');
test('the guides name the two groups of the thread search as the page does, and what the dots of a narrow window mean', () => {
  for (const [words, name, dots] of [[zh, 'USER-GUIDE_CN.md', /实心点.*空心点/], [en, 'USER-GUIDE_EN.md', /full dots.*hollow dots/]]) {
    for (const key of ['session.searchWords', 'session.searchRelated']) assert.ok(guide(name).includes(words[key]), name + ': ' + words[key]);
    assert.match(guide(name), dots); assert.match(words['palette.searchShown'], dots);
  }
});
