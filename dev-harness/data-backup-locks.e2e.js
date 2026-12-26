'use strict';
// A backup from another Windows account (new computer, Windows installed again). The stored model keys are locked to that
// account. With the backup's password they are locked again to this one; without it they are set aside, and the program
// still starts and saves settings. Real server, real Windows key protection.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { home, serve, job } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks');
const { loadDataBackup } = require('./lib/data-backup-modules'), t = createRunner('DATA BACKUP LOCKS'), { ok } = t, PASSWORD = '合成口令 only 2026', KEY = 'sk-SYNTHETIC-only-' + 'k'.repeat(24);

// What the program itself reads from a data folder: the model key of the first service.
if (process.argv[2] === '--read') {
  const app = require('./lib/server-internals').loadServerInternals(['readConfig']); app.readConfig().then(config => { process.stdout.write('\nKEY=' + JSON.stringify(config.providers.find(row => row.id === 'fixture')?.apiKey ?? null)); process.exit(0); }, error => { process.stdout.write('\nKEY=error ' + error.code); process.exit(0); }); return;
}
const readKey = (place, root) => { const env = releaseEnvironment(place.user, root); return /KEY=(.*)$/.exec(cp.spawnSync(process.execPath, [__filename, '--read'], { env, encoding: 'utf8', windowsHide: true }).stdout)?.[1]; };
if (process.platform !== 'win32') { console.log('SKIP only Windows can lock keys to an account (DPAPI); elsewhere the program stores no vault'); t.done({ exit: true }); }

(async () => {
  const one = home('ruyi 旧电脑-'), two = home('ruyi 新电脑-'), servers = []; const up = async place => { const rt = await serve(place); servers.push(rt); return rt; };
  try {
    fs.mkdirSync(path.join(one.usual, 'memory', 'global'), { recursive: true }); fs.writeFileSync(path.join(one.usual, 'memory', 'global', 'note.md'), 'eine Notiz');
    fs.writeFileSync(path.join(one.usual, 'config.json'), JSON.stringify({ credentialEncryptionV1: true, providers: [{ id: 'fixture', name: 'Dienst', baseUrl: 'https://example.invalid/v1', apiKey: KEY, model: 'm' }] }));
    let rt = await up(one); await rt.call('GET', '/api/config'); const vault = path.join(one.usual, 'credential-vault-v1.json');
    ok(fs.existsSync(vault) && !fs.readFileSync(path.join(one.usual, 'config.json'), 'utf8').includes(KEY), 'A1 the old computer keeps the key locked');
    const made = await job(rt, { kind: 'backup', directory: path.join(one.dir, 'out'), password: PASSWORD }); ok(made.state === 'done', 'A2 backup with password: ' + JSON.stringify(made.error)); await rt.stop();
    // Another account cannot open what Windows locked: one changed byte in it gives exactly that answer.
    const { DataBackup, DataBackupFormat } = loadDataBackup(['DataBackup']), { secrets } = await DataBackupFormat.walk(made.result.file, { password: PASSWORD, visit: async () => {} }); ok(!!secrets?.vault, 'A3 only the backup with password carries what opens the keys');
    const state = JSON.parse(fs.readFileSync(vault, 'utf8')), blob = Buffer.from(state.protectedKey, 'base64'); blob[blob.length >> 1] ^= 1; state.protectedKey = blob.toString('base64'); fs.writeFileSync(vault, JSON.stringify(state));
    ok(/error credential_vault\.unlock_failed/.test(readKey(one, one.usual)), 'A4 this account cannot open the vault now');
    const lease = { idle: async () => {}, resume() {} }, api = DataBackup.create({ where: async () => ({ start: one.usual, active: one.usual, works: one.usual + '-components', mode: 'plain', receipts: [] }), version: 'x', now: Date.now, alive: () => false, secrets: async () => secrets, maintenance: { status: () => ({ busy: {} }), accepting: () => true, begin: () => lease } });
    const ctx = { signal: new AbortController().signal, phase() {}, total() {}, progress() {} }, open = await api.run({ directory: path.join(one.dir, 'plain') }, ctx), locked = await api.run({ directory: path.join(one.dir, 'locked'), password: PASSWORD }, ctx); ok(open.keysHere === true && locked.keysHere === false, 'A5 a backup without password says that the keys stay with this Windows account');

    for (const [name, file, password] of [['without password', open.file], ['with password', locked.file, PASSWORD]]) {
      const target = path.join(two.user, '恢复 ' + name); rt = await up(two); const back = await job(rt, { kind: 'restore', file, password, target });
      ok(back.state === 'done' && back.result.relocked === !!password && back.result.aside.includes('credential-vault-v1.json') === !password, `B ${name}: ${JSON.stringify(back.error || { relocked: back.result.relocked, aside: back.result.aside })}`);
      const switched = await job(rt, { kind: 'switch', target }); ok(switched.state === 'done', `B ${name}: switched ` + JSON.stringify(switched.error)); await rt.call('POST', '/api/data-backup/exit', {}); await rt.closed;
      rt = await up(two); ok(path.basename(rt.data) === path.basename(target), `B ${name}: the program starts on it`);
      const saved = await rt.call('POST', '/api/config', { agentAutoWake: false }), config = JSON.parse(fs.readFileSync(path.join(target, 'config.json'), 'utf8')); ok(saved.status === 200 && config.agentAutoWake === false && config.providers.some(row => row.baseUrl === 'https://example.invalid/v1'), `B ${name}: a setting can be saved, the service is still listed (${saved.status})`); await rt.stop();
      ok(readKey(two, target) === (password ? JSON.stringify(KEY) : '""'), `B ${name}: ` + (password ? 'the key works again' : 'the key has to be entered again')); if (!password) { const aside = path.join(target, 'locked-from-backup', 'credential-vault-v1.json'); ok(fs.existsSync(aside) && fs.readFileSync(aside).equals(fs.readFileSync(vault)), `B ${name}: the locked file is kept aside as it was`); }
      fs.rmSync(path.join(two.user, '.ruyi'), { recursive: true, force: true });
    }
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  for (const rt of servers) if (rt.child.exitCode === null) await rt.stop().catch(() => {});
  for (const place of [one, two]) fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
