'use strict';
// 155 号文拍板 1（2026-12-23）：工作数据加密分版本退出。3.1.0 起不再接受新的启用，已加密的数据照常可用。
//   A. 面板（真 work-data-settings.js，DOM 夹具）：任何状态都没有「启用加密」；明文根只是备份与恢复；已加密的根照常能
//      转明文、导出、恢复，并看到一句「会停用、数据照常可用」；旧版本已经在跑的启用作业仍看得见、能取消。
//   B. 后端准入（真 13ah WorkDataSetup + 真 13ag WorkDataMaintenance，vm 装入）：启用以稳定码 work_data_setup.enable_withdrawn
//      （409）被拒，目录探测、维护闸、worker 一样都没碰；导出/转明文/恢复照常进入准入。
//   C. 生产组装：实验开关不在配置与设置页里了；测试用的放行必须两个环境变量同时给，只在进程启动者手里。
// 真 serve 上的端到端见 dev-harness/work-data-encryption-withdrawal.e2e.js；已加密用户在真浏览器里转回明文见
// work-data-production-disable.browser.e2e.js。
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { fixture, authority, job, status } = require('../lib/work-data-settings-fixture');
const { constBlock } = require('../lib/source-slice');
const repo = path.resolve(__dirname, '../..'), app = path.join(repo, 'ruyi-workbench', 'app');
const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
const LOCALES = ['ruyi-workbench/app/public/locales/zh-CN.json', 'ruyi-workbench/app/public/locales/en-US.json', 'docs/i18n/locales/zh-CN.json', 'docs/i18n/locales/en-US.json'];
const en = JSON.parse(read(LOCALES[1])), zh = JSON.parse(read(LOCALES[0]));

const PICK = 'E:\\Synthetic Backup', SECRET = 'a long private password';
const values = f => f.find('workDataOperation').children.map(option => option.value);
const offered = f => f.find('workDataOperation').children.filter(option => !option.hidden && !option.disabled).map(option => option.value);
const byClass = (f, name) => f.host.children.find(child => String(child.className).split(' ').includes(name));
const populate = async f => { f.click('workDataPickBackup'); await f.flush(); f.change('workDataPassword', SECRET); f.change('workDataPasswordConfirm', SECRET); };
const posts = f => f.calls.filter(row => row.route === '/api/work-data/jobs');
const panel = current => fixture((route, _options, body) => route === '/api/pick-folder' ? { ok: true, path: PICK }
  : route === '/api/work-data/jobs' ? { ok: true, job: job({ operation: body.operation, state: 'queued' }) } : current());

/* ═══════════ A. 面板 ═══════════ */
test('A1 a plain root has no way to turn encryption on; it reads as backup and restore, and only export reaches the server', async () => {
  // 旧后台或手改的状态多带一个字段也不会把入口变回来。
  for (const extra of [{}, { experimentalEncryption: true }]) {
    const f = panel(() => status(extra));
    assert.equal(values(f).includes('enable'), false, 'not even before the first status arrives');
    await f.panel.refresh();
    assert.deepEqual(offered(f), ['export', 'restore']); assert.equal(f.find('workDataOperation').value, 'export');
    assert.equal(f.find('workDataHeading').textContent, en['workData.titleBackup']);
    assert.equal(byClass(f, 'work-data-scope').hidden, true); assert.equal(byClass(f, 'work-data-retained').hidden, true);
    assert.equal(f.find('workDataWithdrawal').hidden, true, 'people who never used it are not told about it');
    assert.equal(f.find('workDataConfirm'), undefined); assert.equal(f.find('workDataExperimental'), undefined);
    await populate(f); f.click('workDataSubmit'); await f.flush();
    assert.deepEqual(posts(f).map(row => row.body.operation), ['export']); f.panel.dispose();
  }
});
test('A2 an encrypted root sees the withdrawal note and can still switch to plaintext, export and restore', async () => {
  const a = authority('encrypted'), f = panel(() => status({ authority: a }));
  await f.panel.refresh();
  assert.deepEqual(offered(f), ['disable', 'export', 'restore']); assert.equal(f.find('workDataOperation').value, 'export', 'the default never changes data');
  assert.equal(f.find('workDataHeading').textContent, en['workData.title']); assert.equal(byClass(f, 'work-data-scope').hidden, false);
  const note = f.find('workDataWithdrawal'); assert.equal(note.hidden, false); assert.equal(note.textContent, en['workData.withdrawalNotice']);
  f.language('zh-CN'); assert.equal(note.textContent, zh['workData.withdrawalNotice']); f.language('en-US');
  f.change('workDataOperation', 'disable', 'change'); await populate(f);
  assert.equal(f.find('workDataSubmit').disabled, true, 'the plaintext confirmation is still required');
  f.change('workDataConfirmPlaintext', true); f.click('workDataSubmit'); await f.flush();
  assert.equal(posts(f)[0].body.operation, 'disable'); assert.equal(posts(f)[0].body.confirmPlaintext, true); assert.deepEqual(posts(f)[0].body.expectedAuthority, a);
  f.panel.dispose();
  const g = panel(() => status({ authority: a })); await g.panel.refresh(); await populate(g); g.click('workDataSubmit'); await g.flush();
  assert.equal(posts(g)[0].body.operation, 'export'); g.panel.dispose();
});
test('A3 an enable job started by an older version stays visible, cancellable and explained', async () => {
  const running = job({ operation: 'enable' }), route = value => path => path === '/api/work-data/jobs/' + 'a'.repeat(48) ? { ok: true, job: value } : status({ job: value });
  const f = fixture(route(running)); await f.panel.refresh();
  assert.match(f.find('workDataProgress').textContent, new RegExp(en['workData.job.draining'])); assert.equal(f.find('workDataCancel').disabled, false);
  assert.equal(f.find('workDataHeading').textContent, en['workData.title']); assert.equal(offered(f).includes('enable'), false); f.panel.dispose();
  const uncertain = job({ operation: 'enable', state: 'uncertain', takeover: true, cancellable: false, error: 'work_data_setup.worker_failed_after_handoff' });
  const g = fixture(route(uncertain)); await g.panel.refresh();
  assert.ok(g.find('workDataProgress').textContent.includes(en['workData.restartRequired'])); g.panel.dispose();
  // The notice above the message box names the running job from the same catalogs.
  const gate = await import(require('node:url').pathToFileURL(path.join(app, 'public/js/work-data-maintenance-gate.js')).href);
  for (const table of [zh, en]) {
    const t = (key, params = {}) => { assert.equal(typeof table[key], 'string', key); return table[key].replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]); };
    for (const operation of ['enable', 'disable', 'export', 'restore']) for (const reason of ['handoff', 'draining', 'uncertain', 'failed'])
      assert.ok(gate.maintenanceGateText({ operation, reason }, t).length > 10);
    assert.ok(gate.maintenanceGateText({ operation: 'enable', reason: 'handoff' }, t).includes(table['workData.operation.enable']));
  }
});
test('A4 an unknown mode is not treated as a plain root: a failed first status keeps the neutral title', async () => {
  let fail = true; const f = panel(() => { if (fail) throw { code: 'work_data_setup.status_unavailable' }; return status(); });
  await f.panel.refresh(); await f.flush();
  assert.equal(f.find('workDataSummary').dataset.mode, 'unknown'); assert.equal(f.find('workDataHeading').textContent, en['workData.title']);
  assert.equal(byClass(f, 'work-data-scope').hidden, false); assert.equal(f.find('workDataWithdrawal').hidden, true);
  fail = false; await f.panel.refresh(); assert.equal(f.find('workDataHeading').textContent, en['workData.titleBackup']); f.panel.dispose();
});
test('A5 no text still offers to turn encryption on, and the note states the facts people need', () => {
  for (const file of LOCALES) {
    const table = JSON.parse(read(file));
    assert.match(table['workData.withdrawalNotice'], /120 MiB/, file); assert.match(table['workData.withdrawalNotice'], /3\.1\.0/, file);
    assert.doesNotMatch(table['workData.withdrawalNotice'], /始终可用|always available|随时/i, file + ': the size limit still applies');
    assert.match(table['workData.withdrawalNotice'], /升级到去掉它的版本之前|before you update to a version without encryption/, file + ': says what to do and by when');
    assert.match(table['workData.withdrawalNotice'], /转为明文和导出按|Switching to plaintext and exporting count/, file + ': restoring does not count the current root');
    for (const key of Object.keys(table)) {
      // workData.operation.enable stays: it names a job that an older version had already started (A3), it offers nothing.
      assert.doesNotMatch(key, /workData\.(?:confirmEnable|experimental)|workDataEncryptionExperimental|ExperimentalDisabled|experimentalFeatures/, file);
      if (!key.startsWith('workData.') || ['workData.withdrawalNotice', 'workData.operation.enable', 'workData.retainedPlaintext', 'workData.hygiene.supersededLeftoversPresent'].includes(key)) continue;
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
test('B3 the refusal has its own text in all four catalogs', () => {
  const key = 'error.code.workDataSetupEnableWithdrawn';
  for (const file of LOCALES) assert.ok(JSON.parse(read(file))[key].length > 40, file);
  const { apiErrorCopyKey } = vm.runInNewContext(read('ruyi-workbench/app/public/js/api-error-i18n.js').replace(/^export /gm, '') + '\n({ apiErrorCopyKey });', {});
  assert.equal(apiErrorCopyKey('work_data_setup.enable_withdrawn'), key);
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
