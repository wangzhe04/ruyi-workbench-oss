'use strict';
// 155 号文拍板 1（2026-12-23）：工作数据加密分版本退出。3.1.0 起不再接受新的启用，已加密的数据照常可用。
//   A. 文字：哪儿都不再说能启用加密。旧设置面板 3.3 起没有了，已加密的数据由 Convert-Encrypted-Data.cmd 转成普通数据。
//   C. 实验开关不在配置与设置页里了。
// 已加密的数据不再打开，见 encrypted-data-stop.e2e.js；旧接口没有了，见 surface-hardening-w2.e2e.js R10。
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const repo = path.resolve(__dirname, '../..'), app = path.join(repo, 'ruyi-workbench', 'app');
const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
const LOCALES = ['ruyi-workbench/app/public/locales/zh-CN.json', 'ruyi-workbench/app/public/locales/en-US.json', 'docs/i18n/locales/zh-CN.json', 'docs/i18n/locales/en-US.json'];

/* ═══════════ A. 文字 ═══════════ */
test('A no text still offers to turn encryption on, and encrypted data is sent to the converter', () => {
  for (const file of LOCALES) {
    const table = JSON.parse(read(file));
    for (const code of ['workDataStoreDowngradeRefused', 'workDataJournalDowngradeRefused', 'workDataEncryptionRequiresSetup', 'workDataAuthenticateFailed']) assert.match(table['error.code.' + code], /Convert-Encrypted-Data\.cmd/, file + ' ' + code);
    // The export of the old panel is gone; the backup page is where data can be saved first.
    for (const code of ['workDataJournalArchiveMismatch', 'workDataJournalShape', 'workDataStoreValidate']) assert.match(table['error.code.' + code], /备份与恢复|Backup and restore/, file + ' ' + code);
    for (const key of Object.keys(table)) {
      assert.doesNotMatch(table[key], /加密与迁移|encryption and migration/i, file + ' ' + key + ' names the removed panel');
      assert.doesNotMatch(key, /workData\.(?:confirmEnable|experimental)|workDataEncryptionExperimental|ExperimentalDisabled|experimentalFeatures/, file);
      if (!key.startsWith('workData.')) continue;
      assert.doesNotMatch(table[key], /启用|turn(?:ing)? encryption on|turn(?:ing)? on encryption|enable encryption/i, file + ' ' + key);
    }
  }
});

test('B3 the refusal of the old switch in a settings change has its own text in all four catalogs', () => {
  const key = 'error.code.workDataEncryptionRequiresSetup';
  for (const file of LOCALES) assert.ok(JSON.parse(read(file))[key].length > 40, file);
  const { apiErrorCopyKey } = vm.runInNewContext(read('ruyi-workbench/app/public/js/api-error-i18n.js').replace(/^export /gm, '') + '\n({ apiErrorCopyKey });', {});
  assert.equal(apiErrorCopyKey('work_data.encryption_requires_setup'), key);
  assert.equal(apiErrorCopyKey('work_data_setup.enable_withdrawn'), '', 'no page can ask for the encryption any more, so nobody reads that refusal');
});

/* ═══════════ C. 生产组装 ═══════════ */
test('C1 the switch is gone from the config and the settings page; an old config that still carries it changes nothing', () => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-wd-withdrawal-'));
  process.env.WIN_CLAUDE_WORKBENCH_HOME = root; process.env.RUYI_HOME = root;
  try {
    const { normalizeConfig } = require(path.join(app, 'server.js'));
    assert.equal('workDataEncryptionExperimentalV1' in normalizeConfig({}).config, false);
    assert.equal(normalizeConfig({ workDataEncryptionExperimentalV1: true }).config.workDataEncryptionV1, false);
    assert.equal(normalizeConfig({ workDataEncryptionV1: true }).config.workDataEncryptionV1, true, 'an encrypted root stays encrypted');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  assert.doesNotMatch(read('ruyi-workbench/app/public/js/settings-catalog.js'), /workDataEncryption|refreshWorkData/);
});
