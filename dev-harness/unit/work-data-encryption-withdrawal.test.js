'use strict';
// 155 号文拍板 1（2026-12-23）：工作数据加密分版本退出。3.1.0 起不再接受新的启用，已加密的数据照常可用。
//   A. 文字：哪儿都不再说能启用加密。旧设置面板 3.3 起没有了，已加密的数据由 Convert-Encrypted-Data.cmd 转成普通数据。
//   B. 后端准入（真 13ah WorkDataSetup + 真 13ag WorkDataMaintenance，vm 装入）：启用以稳定码 work_data_setup.enable_withdrawn
//      （409）被拒，目录探测、维护闸、worker 一样都没碰；导出/转明文/恢复照常进入准入。
//   C. 生产组装：实验开关不在配置与设置页里了；测试用的放行必须两个环境变量同时给，只在进程启动者手里。
// 真 serve 上的端到端见 dev-harness/work-data-encryption-withdrawal.e2e.js。
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { constBlock } = require('../lib/source-slice');
const repo = path.resolve(__dirname, '../..'), app = path.join(repo, 'ruyi-workbench', 'app');
const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
const LOCALES = ['ruyi-workbench/app/public/locales/zh-CN.json', 'ruyi-workbench/app/public/locales/en-US.json', 'docs/i18n/locales/zh-CN.json', 'docs/i18n/locales/en-US.json'];
const authority = mode => ({ generation: mode === 'plain' ? 0 : 1, id: mode === 'plain' ? null : 'b'.repeat(48), mode, sha256: mode === 'plain' ? null : 'c'.repeat(64) });

/* ═══════════ A. 文字 ═══════════ */
test('A no text still offers to turn encryption on, and encrypted data is sent to the converter', () => {
  for (const file of LOCALES) {
    const table = JSON.parse(read(file));
    for (const code of ['workDataStoreDowngradeRefused', 'workDataJournalDowngradeRefused', 'workDataEncryptionRequiresSetup', 'workDataAuthenticateFailed']) assert.match(table['error.code.' + code], /Convert-Encrypted-Data\.cmd/, file + ' ' + code);
    // The export of the old panel is gone; the backup page is where data can be saved first.
    for (const code of ['workDataJournalArchiveMismatch', 'workDataJournalShape', 'workDataStoreValidate']) assert.match(table['error.code.' + code], /备份与恢复|Backup and restore/, file + ' ' + code);
    for (const key of Object.keys(table)) {
      assert.doesNotMatch(table[key], /加密与迁移|encryption and migration/i, file + ' ' + key + ' names the removed panel');
      // workData.operation.enable stays: it names a job that an older version had already started, it offers nothing.
      assert.doesNotMatch(key, /workData\.(?:confirmEnable|experimental)|workDataEncryptionExperimental|ExperimentalDisabled|experimentalFeatures/, file);
      if (!key.startsWith('workData.') || key === 'workData.operation.enable') continue;
      assert.doesNotMatch(table[key], /启用|turn(?:ing)? encryption on|turn(?:ing)? on encryption|enable encryption/i, file + ' ' + key);
    }
  }
});

/* ═══════════ B. 后端准入 ═══════════ */
const src = name => read('ruyi-workbench/app/src/' + name);
const context = { require, Buffer, AbortController, Promise, Set, Map, WeakMap, Object, Error, TypeError };
const Setup = vm.runInNewContext(constBlock(src('13ah-work-data-setup.js'), 'WorkDataSetup') + '\nWorkDataSetup', context);
const Maintenance = vm.runInNewContext(constBlock(src('13ag-work-data-maintenance.js'), 'WorkDataMaintenance') + '\nWorkDataMaintenance', context);
const tick = () => new Promise(setImmediate);
function backend({ mode = 'plain', enableFixture } = {}) {
  const events = [], queue = [], a = authority(mode); let counter = 0;
  const m = Maintenance.create({ owns: () => false, snapshot: () => ({ busy: {}, pending: [], dirty: 0 }), pause: () => { events.push('pause'); return {}; }, resume: () => events.push('resume'),
    progress: async () => {}, flush: async () => {}, yield: tick });
  const worker = { start: async () => { events.push('start'); return { ready: new Promise(() => {}), cancel: async () => {}, handoff: async () => {} }; } };
  const api = Setup.create({ maintenance: m, inspect: async () => { events.push('inspect'); return { authority: { ...a }, base: 'C:/synthetic/base', configMirror: mode === 'encrypted' }; },
    ...(enableFixture === undefined ? {} : { enableFixture }),
    validateDirectories: async () => { events.push('validate-paths'); }, worker: () => worker, id: () => String(++counter).padStart(48, 'a'), now: () => '',
    defer: work => queue.push(work), respond: () => {}, receiptPath: () => false, receiptOwner: () => null });
  const body = patch => ({ operation: 'enable', password: 'synthetic withdrawal password', expectedAuthority: { ...a }, backupDirectory: 'C:/synthetic/backups', ...patch });
  return { api, m, events, queue, body };
}
test('B1 a new enable job is refused with a typed 409 before directories, maintenance or the worker are touched', async () => {
  for (const enableFixture of [undefined, () => false, () => 'true', true]) {
    const b = backend({ enableFixture });
    await assert.rejects(b.api.submit(b.body()), error => error.code === 'work_data_setup.enable_withdrawn' && error.apiCode === error.code && error.statusCode === 409 && error.retry === false);
    assert.deepEqual(b.events.filter(row => row !== 'inspect'), [], 'no directory probe, pause or child launch');
    assert.equal(b.queue.length, 0); assert.equal(b.m.accepting(), true, 'intake is still open');
    const view = await b.api.status(); assert.equal(view.job, null); assert.equal('experimentalEncryption' in view, false);
    const next = await b.api.submit(b.body({ operation: 'export' })); assert.equal(next.state, 'queued', 'the refusal leaves the setup free');
  }
});
test('B2 export, restore and switching to plaintext reach their own admission checks as before', async () => {
  const plain = backend(); assert.equal((await plain.api.submit(plain.body({ operation: 'export' }))).operation, 'export'); assert.ok(plain.events.includes('validate-paths'));
  const restore = backend();   // this host has no upload broker: that refusal proves the request passed the withdrawal gate
  await assert.rejects(restore.api.submit(restore.body({ operation: 'restore', targetDirectory: 'C:/synthetic/target', uploadId: 'b'.repeat(48) })), { code: 'work_data_setup.upload_unavailable' });
  const encrypted = backend({ mode: 'encrypted' }), disabled = await encrypted.api.submit(encrypted.body({ operation: 'disable', confirmPlaintext: true }));
  assert.equal(disabled.operation, 'disable'); assert.equal(disabled.state, 'queued');
  const conflict = backend({ mode: 'encrypted' });
  await assert.rejects(conflict.api.submit(conflict.body()), { code: 'work_data_setup.mode_conflict' }, 'an encrypted root keeps its own code');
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
test('C2 only a process started with both test variables can admit an enable job', () => {
  const line = /enableFixture:(\(\)=>.*),\r?\n/.exec(src('13ah-work-data-setup.js')); assert.ok(line, 'the production host binds the fixture hook');
  const allowed = env => vm.runInNewContext('(' + line[1] + ')', { process: { env } })();
  assert.equal(allowed({ RUYI_TEST_HOOKS: '1', RUYI_TEST_WORK_DATA_ENABLE: '1' }), true);
  for (const env of [{}, { RUYI_TEST_HOOKS: '1' }, { RUYI_TEST_WORK_DATA_ENABLE: '1' }, { RUYI_TEST_HOOKS: 'true', RUYI_TEST_WORK_DATA_ENABLE: '1' }]) assert.equal(allowed(env), false, JSON.stringify(env));
});
