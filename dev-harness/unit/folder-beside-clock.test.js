'use strict';
// Others store files while a command runs (plan 171, slice 3): what the command has made since it began is known by the time of the drive, which can be
// another computer with another clock. Through the real toolCall. The clock is moved for this program only; what is written keeps the real time.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), fsp = require('node:fs/promises'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ waits: 900, opens: 250 }), { I, folder, raise, until, turn, there, read, write } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); lab.close(); });
const sleep = ms => new Promise(go => setTimeout(go, ms));
const begins = async (who, name, then = '', options) => { const running = who.command(name, then, options); running.catch(() => {}); await until(name + ' runs', () => there(name)); return { ended: running, finish: () => { raise(name + '-go'); return running; } }; };
const open = group => until(group + ' is open', () => [...I.resourceLeases.values()].some(lease => lease.group.startsWith(group) && lease.resources.some(spec => spec.open)));
const code = said => said.ok ? 'ok' : said.code === 'batch_failed' ? 'workspace_file_changed' : said.code;
const patched = async (object, name, make, work) => { const own = object[name]; object[name] = make(own); try { return await work(); } finally { object[name] = own; } };

// ahead: the clock of this computer against that of the drive, in milliseconds.
for (const ahead of [0, 180000, -180000]) test('what the command has made or changed is seen when the clock of the drive differs by ' + ahead, async () => {
  const cwd = folder('clock'), a = 'sess_clock_a' + ahead, b = 'sess_clock_b' + ahead, real = Date.now; for (const name of ['known.md', 'other.md', 'known.dat']) write(cwd, name, 'before');
  await patched(Date, 'now', () => () => real() + ahead, () => turn(a, cwd, runs => turn(b, cwd, async stores => {
    for (const name of ['known.md', 'known.dat']) await stores.call('file_read', { path: name });
    await sleep(30); const one = await begins(runs, 'clock' + ahead); for (const name of ['report.md', 'report.dat', 'known.md', 'known.dat']) write(cwd, name, 'of the command');   // .dat: not in the listing of the folder
    const got = []; for (const [name, args] of [['file_write', { path: 'report.md', content: 'B' }], ['file_write', { path: 'report.dat', content: 'B' }], ['file_write', { path: 'known.dat', content: 'B' }], ['file_delete', { path: 'known.md' }],
      ['file_move', { from: 'other.md', to: 'report.md', overwrite: true }], ['file_copy', { from: 'other.md', to: 'known.dat', overwrite: true }]]) got.push(code(await stores.call(name, args)));
    assert.deepEqual(got, got.map(() => 'workspace_file_changed'));
    for (const name of ['report.md', 'known.dat']) { await stores.call('file_read', { path: name }); assert.equal((await stores.call('file_write', { path: name, content: 'of both' })).ok, true, name + ' after it was read'); }
    assert.deepEqual((await one.finish()).folderNote?.files.sort(), ['known.dat', 'report.md'], 'and the thread of the command hears of it');
  })));
  assert.deepEqual(fs.readdirSync(cwd).filter(name => name.startsWith('.')), [], 'nothing is left of asking the drive');
});

test('the clock is set back while the command runs, and a drive that does not say its time', async () => {
  const cwd = folder('back'), hour = 3600000n * 1000000n, real = Date.now; let from = null; write(cwd, 'old.log', 'before');
  const stat = own => async (file, options) => { const got = await own(file, options); if (from && options?.bigint) for (const key of ['ctimeNs', 'mtimeNs', 'birthtimeNs']) if (got[key] >= from) got[key] -= hour; return got; };
  await patched(fsp, 'stat', stat, () => turn('sess_back_a', cwd, a => turn('sess_back_b', cwd, async b => {
    const one = await begins(a, 'back'); from = BigInt(real()) * 1000000n; await sleep(30);
    await patched(Date, 'now', () => () => real() - 3600000, async () => { write(cwd, 'report.md', 'of the command'); assert.equal(code(await b.call('file_write', { path: 'report.md', content: 'B' })), 'workspace_file_changed'); });
    from = null; assert.equal(read(cwd, 'report.md'), 'of the command');
    assert.equal((await b.call('file_delete', { path: 'old.log' })).ok, true, 'nobody touched it'); write(cwd, 'gone.log', 'x');
    await patched(fsp, 'writeFile', own => (file, ...rest) => path.basename(String(file)).startsWith('.ruyi.') ? Promise.reject(Object.assign(new Error('no'), { code: 'EACCES' })) : own(file, ...rest), async () => {
      assert.equal(code(await b.call('file_write', { path: 'gone.log', content: 'B' })), 'workspace_file_changed'); await b.call('file_read', { path: 'gone.log' }); assert.equal((await b.call('file_write', { path: 'gone.log', content: 'B' })).ok, true, 'one read is enough'); });
    await one.finish();
  })));
});

test('two commands at once on such a drive: what changed while both ran is marked, the rest belongs to one', async () => {
  const cwd = folder('mixed'), real = Date.now;
  await patched(Date, 'now', () => () => real() + 180000, () => turn('sess_mixed_a', cwd, a => turn('sess_mixed_b', cwd, async b => {
    const one = await begins(a, 'mix-one'); write(cwd, 'early.js', 'of one'); await open('turn:sess_mixed_a'); await sleep(60);
    const two = await begins(b, 'mix-two'); await sleep(60); write(cwd, 'mixed.js', 'of either'); assert.deepEqual((await two.finish()).folderNote?.files, ['mixed.js']);
    await sleep(60); write(cwd, 'late.js', 'of one'); assert.deepEqual((await one.finish()).folderNote?.files, ['mixed.js']);
  })));
});
