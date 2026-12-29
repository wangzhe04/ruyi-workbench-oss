'use strict';
// The backup card while a job runs and while somebody types: Cancel stays under the finger, a box can be emptied.
// The real page module runs in a small page (lib/page-dom.js).
require('../lib/self-isolate-home.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage(), { document } = page, node = id => document.getElementById(id);
const suggested = { directory: 'C:\\Users\\me\\Documents\\Backup', target: 'C:\\Users\\me\\Restored', plain: 'C:\\Users\\me\\Plain' };
let job = null, panel, t;
before(async () => {
  page.add('div', 'dataBackupSettings');
  page.api = () => ({ ok: true, place: { mode: 'plain', atHome: true, start: 'C:\\Data', usual: 'C:\\Data' }, suggested, oldCopies: [], converter: true, job });
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  const api = page.api;
  page.api = () => ({ ok: true });
  panel = (await page.load('data-backup-settings.js')).mountDataBackupSettings();
  await page.wait(20);
  assert.equal(node('dataBackupSettings').dataset.summary, 'look.settings.backupUnknown');
  assert.equal(node('dataBackupMake').hidden, true);
  await i18n.setLocale('en-US');
  const retry = page.button(t('chat.retry'), node('dataBackupSettings'));
  assert.equal(retry.hidden, false);
  page.api = api; retry.click(); await page.wait(20);
  assert.equal(retry.hidden, true);
  assert.equal(node('dataBackupMake').hidden, false);
  assert.equal(node('dataBackupNotice').textContent, '');
  await i18n.setLocale('zh-CN');
});
after(async () => { job = null; await panel.refresh(); });   // a running job is asked for again and again
const running = (id, files, more = {}) => ({ id, kind: 'backup', state: 'running', phase: 'copying', cancellable: true, progress: { files, totalFiles: 10 }, ...more });
const said = () => node('dataBackupProgress').textContent;

test('the overview reports an unavailable backup and ignores a late reply after recovery', async () => {
  const api = page.api, summary = () => node('dataBackupSettings').dataset.summary;
  try {
    page.api = () => { throw new Error('unavailable'); };
    await panel.refresh();
    assert.equal(summary(), 'look.settings.backupUnknown');
    let release;
    page.api = () => new Promise(resolve => { release = resolve; });
    const slow = panel.refresh();
    await page.wait();
    page.api = api; job = running('fresh', 1);
    await panel.refresh();
    assert.equal(summary(), 'dataBackup.job.backup');
    job = null; release(api()); await slow;
    assert.equal(summary(), 'dataBackup.job.backup');
  } finally { page.api = api; job = null; await panel.refresh(); }
  assert.equal(summary(), 'look.settings.backup');
});

test('a job started in another window while checking old copies is already in the measured status', async () => {
  const api = page.api;
  try {
    page.api = url => ({ ...api(), oldCopies: [{ path: 'D:\\old' }], job: url.includes('measure=1') ? running('other', 2) : null });
    await panel.refresh();
    assert.equal(node('dataBackupSettings').dataset.summary, 'dataBackup.job.backup');
    assert.ok(node('dataBackupCancel').isConnected);
  } finally { page.api = api; await panel.refresh(); }
});

test('Cancel keeps the focus while the job goes on, and the numbers go on too', async () => {
  job = running('job1', 1);
  await panel.refresh();
  const cancel = node('dataBackupCancel'), box = cancel.parentNode;
  cancel.focus();
  const first = said();
  for (const files of [4, 9]) {
    job = running('job1', files);
    await panel.refresh();
    assert.ok(document.activeElement === cancel && cancel.parentNode === box, 'still the same button in the same place');
  }
  assert.notEqual(said(), first);
  assert.equal(document.querySelector('#dataBackupProgress progress').value, String(.9));
  job = running('job1', 9, { cancellable: false, progress: {} });
  await panel.refresh();
  assert.deepEqual([cancel.disabled, document.querySelector('#dataBackupProgress progress').hasAttribute('value')], [true, false]);
  job = { id: 'job1', kind: 'backup', state: 'cancelled', error: { code: 'data_backup.cancelled' } };
  await panel.refresh();
  assert.deepEqual([cancel.isConnected, document.querySelectorAll('#dataBackupProgress p').length], [false, 1]);
  job = running('job2', 2);
  await panel.refresh();
  assert.ok(cancel.isConnected && said().includes(t('dataBackup.job.backup')));
  job = null;
  await panel.refresh();
  assert.deepEqual([said(), node('dataBackupProgress').hidden], ['', true]);
});

for (const [id, start, text] of [['dataBackupDirectory', suggested.directory, 'D:\\Backup'], ['dataBackupTarget', suggested.target, 'D:\\Restored']]) test(`${id} starts with a suggestion and can be emptied and typed anew`, async () => {
  const box = node(id);
  assert.equal(box.value, start);
  page.type(box, '');
  assert.equal(box.value, '');
  if (id === 'dataBackupDirectory') assert.equal(node('dataBackupGo').disabled, true, 'without a folder there is nothing to start');
  await panel.refresh();
  assert.equal(box.value, '');
  page.type(box, text);
  assert.equal(box.value, text);
});
