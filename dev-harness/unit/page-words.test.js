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
