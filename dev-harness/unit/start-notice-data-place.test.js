'use strict';
// The bar at the top is the only place where a user learns that Ruyi runs on other data than expected. (3.2)
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { constBlock, functionBlock } = require('../lib/source-slice'), app = path.resolve(__dirname, '../../ruyi-workbench/app');
const page = fs.readFileSync(path.join(app, 'public/js/provider-settings.js'), 'utf8'), host = fs.readFileSync(path.join(app, 'src/13bp-data-backup-host.js'), 'utf8');

for (const lang of ['zh-CN', 'en-US']) test('every notice about the place of the data has words in ' + lang, () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(app, 'public/locales', lang + '.json'), 'utf8')), t = (key, params) => { assert.ok(Object.hasOwn(catalog, key), key); return catalog[key].replace(/{{(\w+)}}/g, (m, name) => String(params[name])); };
  const from = host.indexOf('    startNotice() {'), block = host.slice(from, host.indexOf(' } });', from) + 2), start = vm.runInNewContext('row => { const home = { notice: () => row }; return ({' + block + '}).startNotice(); }', {});
  const kinds = [...block.matchAll(/'([a-z]+-[a-z]+)': `/g)].map(row => row[1]); assert.deepEqual(kinds, ['place-missing', 'move-cancelled', 'move-waits', 'move-unreadable']);
  for (const kind of kinds) {
    const lastError = start({ kind, path: 'E:\\daten' }), state = { status: { startNotice: { lastError } } };
    const rows = vm.runInNewContext([constBlock(page, 'START_NOTICE_ERROR_KEYS'), constBlock(page, 'START_NOTICE_DATA'), constBlock(page, 'START_NOTICE_NEXT'), constBlock(page, 'FORMER_BOTS_READ'), functionBlock(page, 'formerBotsEntry'), functionBlock(page, 'startNoticeEntries'), 'startNoticeEntries()'].join(';\n'), { state, t });
    assert.equal(rows.length, 1); assert.ok(rows[0].text.includes('E:\\daten'), rows[0].text); assert.equal(/[\u4e00-\u9fff]/.test(rows[0].text), lang === 'zh-CN', rows[0].text);
    if (/设置|Settings/.test(rows[0].text + lastError.message)) assert.match(rows[0].text + lastError.message, /设置 → 通用 → 权限与安全 → 备份与恢复|Settings → General → Permissions & safety → Backup and restore/);
  }
  // Something that this page does not know yet is still shown.
  assert.equal(vm.runInNewContext([constBlock(page, 'START_NOTICE_ERROR_KEYS'), constBlock(page, 'START_NOTICE_DATA'), constBlock(page, 'START_NOTICE_NEXT'), constBlock(page, 'FORMER_BOTS_READ'), functionBlock(page, 'formerBotsEntry'), functionBlock(page, 'startNoticeEntries'), 'startNoticeEntries()'].join(';\n'), { t, state: { status: { startNotice: { lastError: { kind: 'data-place', notice: 'new', message: 'words' } } } } })[0].text, 'words');
});
