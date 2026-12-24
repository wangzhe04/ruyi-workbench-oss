'use strict';
// What the page says at a place is true of that place: the texts of index.html and of the language files, read as a person
// meets them. RUYI_TEST_PUBLIC runs it against the page of an older commit (lib/page-dom.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PUBLIC } = require('../lib/page-dom');
const index = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8')));
const keyAt = id => new RegExp(`id="${id}"[^>]*data-i18n="([^"]+)"`).exec(index)[1];

test('the hint while something is dragged over the window speaks of files and of a folder', () => {
  assert.match(zh[keyAt('dropHint')], /文件当附件.*文件夹/);
  assert.match(en[keyAt('dropHint')], /attach files.*folder/i);
});
