#!/usr/bin/env node
'use strict';
// Proof, run by hand (it needs the release tags and several minutes; not part of the regression):
// data sealed by the PUBLISHED 3.1 versions is converted and compared.
//   git archive <tag> ruyi-workbench/app ruyi-workbench/resources ruyi-workbench/config ruyi-workbench/package.json | tar -x -C <old>/<tag>
//   node dev-harness/data-converter-old-versions.js make <old>/<tag> <out>/<tag>
// `make` writes <out>: plain/ (what was sealed), enc/ (sealed, then used), restored/ (exported and restored by that
// version into another folder), left/ (encryption left again by that version). Only processes it started are stopped.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), http = require('node:http');
const { releaseEnvironment } = require('./lib/release-checks');
const { seed } = require('./lib/work-data-seed');
const { getFreePort } = require('./free-port');
const PASSWORD = 'SYNTHETIC converter only 2026';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

function call(rt, method, route, body) {
  return new Promise((resolve, reject) => {
    const bytes = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port: rt.port, path: route, method, agent: false, headers: { 'x-wcw-token': rt.token || '', connection: 'close',
      ...(bytes ? { 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json', 'content-length': bytes.length } : {}) } }, res => {
      const parts = []; res.on('data', part => parts.push(part)); res.on('error', reject);
      res.on('end', () => { const raw = Buffer.concat(parts); let value = null; try { value = JSON.parse(raw); } catch { /* not JSON */ } resolve({ status: res.statusCode, value, raw }); });
    });
    req.setTimeout(30000, () => req.destroy(Error('timeout'))); req.on('error', reject); req.end(bytes);
  });
}

async function make(versionDir, out) {
  const started = Date.now(), log = (...args) => console.log(`[${path.basename(versionDir)} ${((Date.now() - started) / 1000).toFixed(0)}s]`, ...args);
  const server = path.join(path.resolve(versionDir), 'ruyi-workbench', 'app', 'server.js');
  out = path.resolve(out); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const home = path.join(out, 'home'), base = path.join(out, 'live'), backups = path.join(out, 'packages'), workspace = path.join(out, '项目');
  for (const dir of [home, base, backups, workspace]) fs.mkdirSync(dir, { recursive: true });
  const experimental = { workDataEncryptionExperimentalV1: true };
  seed(base, { workspace, config: experimental, bigBytes: 700000 });
  // For narrowing down what an old version refuses: RUYI_SEED_DROP="uploads,sessions/x" removes parts of the seed.
  for (const rel of (process.env.RUYI_SEED_DROP || '').split(',').filter(Boolean)) fs.rmSync(path.join(base, rel), { recursive: true, force: true });
  fs.cpSync(base, path.join(out, 'plain'), { recursive: true });
  const skill = path.join(home, '.claude', 'skills', 'demo_skill'); fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: demo_skill\ndescription: 第一版\n---\n旧内容');
  fs.writeFileSync(path.join(skill, '附 录.txt'), '第一版附录');

  let port = await getFreePort();
  const start = async root => {
    const env = releaseEnvironment(home, root); env.RUYI_BUNDLED_COMPONENTS = '0';
    port = await getFreePort();
    const child = cp.spawn(process.execPath, [server, 'serve', '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(server), env, windowsHide: true, detached: true,
      stdio: ['ignore', fs.openSync(path.join(out, 'server.log'), 'a'), fs.openSync(path.join(out, 'server.log'), 'a')] });
    child.unref();
    return attach(root, child.pid, 90000);
  };
  // The runtime record names the process that serves this folder; a successor writes a new one.
  async function attach(root, pid, budget) {
    const until = Date.now() + budget;
    while (Date.now() < until) {
      const rt = readJson(path.join(root, 'runtime.json'));
      if (rt && rt.port && (pid === undefined || rt.pid === pid)) {
        try { const health = await call(rt, 'GET', '/health'); if (health.status === 200 && health.value && health.value.maintenance !== true) return { ...rt, root }; } catch { /* not listening yet */ }
      }
      await sleep(300);
    }
    throw Error('server not ready: ' + root);
  }
  const stop = async rt => {
    try { process.kill(rt.pid); } catch { /* already gone */ }
    for (let i = 0; i < 100; i++) { try { process.kill(rt.pid, 0); } catch { return; } await sleep(100); }
    throw Error('still running: ' + rt.pid);
  };
  const status = async rt => (await call(rt, 'GET', '/api/work-data/status')).value;
  // Submit one maintenance job and wait for the successor that reports its result.
  // The old machinery gives up when a virus scan or the indexer touches a file's metadata meanwhile. Then try again.
  async function operate(rt, fields, successorRoot) {
    for (let attempt = 1; ; attempt++) {
      try { return await operateOnce(rt, fields, successorRoot); }
      catch (error) {
        if (!/metadata_changed|source_changed/.test(error.message) || attempt >= 8) throw error;
        log(fields.operation, 'attempt', attempt, 'disturbed by another program, again'); await sleep(8000); rt = await attach(rt.root, undefined, 20000);
      }
    }
  }
  async function operateOnce(rt, fields, successorRoot = rt.root) {
    let ready = null;
    for (let i = 0; i < 120; i++) { ready = await status(rt); if (ready?.capabilities?.worker && ready.maintenance?.admitted === 0 && !ready.maintenance?.busy?.index) break; await sleep(500); }
    const sent = await call(rt, 'POST', '/api/work-data/jobs', { password: PASSWORD, expectedAuthority: ready.authority, backupDirectory: backups, ...fields });
    if (sent.status !== 202) throw Error(fields.operation + ' refused: ' + JSON.stringify(sent.value));
    // Watch the port only. Reading any file of the folder now changes its access time, and the old machinery takes that
    // for a change of the source.
    const id = sent.value.job.id, until = Date.now() + 15 * 60000; let left = false;
    while (Date.now() < until) {
      await sleep(400);
      const health = await call({ port: rt.port }, 'GET', '/health').catch(() => null), warm = health?.status === 200 && health.value?.maintenance !== true;
      if (!left) {
        if (!warm) { left = true; log(fields.operation, 'handed over'); continue; }
        const seen = await call(rt, 'GET', '/api/work-data/jobs/' + id).catch(() => null); if (seen?.value?.job?.state === 'failed') throw Error(fields.operation + ' failed: ' + JSON.stringify(seen.value.job)); continue;
      }
      if (!warm) continue;
      await sleep(1500); const next = await attach(successorRoot, undefined, 20000), value = await status(next);
      if (value?.lastResult?.id === id || fields.operation === 'restore') { log(fields.operation, 'done', JSON.stringify(value.authority)); return next; }
      for (let i = 0; ; i++) { const row = await call(next, 'GET', '/api/work-data/jobs/' + id); if (row.status === 200 || i > 40) throw Error(fields.operation + ' came back without a result: ' + row.raw); await sleep(500); }
    }
    throw Error(fields.operation + ' timed out');
  }

  let rt = await start(base); log('serving', rt.pid);
  rt = await operate(rt, { operation: 'enable' });
  if (process.env.RUYI_SEED_DROP) { await stop(rt); return; }
  // Use it while sealed: an attachment, a session, and a skill copied twice (the second copy seals the first away).
  const upload = await call(rt, 'POST', '/api/upload', { name: '封存 附件.txt', type: 'text/plain', data: Buffer.from('加密后上传').toString('base64') });
  log('upload', upload.status, JSON.stringify(upload.value).slice(0, 160));
  log('session', (await call(rt, 'POST', '/api/sessions', { title: '加密后新建' })).status);
  const copySkill = async overwrite => {
    const scan = (await call(rt, 'POST', '/api/migration/scan', {})).value || (await call(rt, 'GET', '/api/migration/scan')).value;
    const row = (scan?.skills?.items || scan?.skills || []).find(item => item.id === 'demo_skill');
    const result = row && await call(rt, 'POST', '/api/migration/skills/copy', { keys: [row.key], overwrite });
    log('skill copy', result ? JSON.stringify(result.value).slice(0, 200) : 'not offered: ' + JSON.stringify(scan).slice(0, 200));
  };
  await copySkill(false);
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: demo_skill\ndescription: 第二版\n---\n新内容');
  await copySkill(true);
  await stop(rt); fs.cpSync(base, path.join(out, 'enc'), { recursive: true }); log('enc saved');

  rt = await start(base);
  rt = await operate(rt, { operation: 'export' });
  const name = fs.readdirSync(backups).filter(file => fs.statSync(path.join(backups, file)).isFile()).map(file => path.join(backups, file)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  fs.copyFileSync(name, path.join(out, 'package.ruyi-backup')); log('package', fs.statSync(name).size);
  const sent = await call(rt, 'POST', '/api/work-data/uploads', fs.readFileSync(name));
  if (sent.status !== 201) throw Error('upload of package refused: ' + sent.raw);
  const target = path.join(out, 'restored');
  const other = await operate(rt, { operation: 'restore', targetDirectory: target, uploadId: sent.value.uploadId }, target);
  await stop(other); log('restored saved');

  rt = await start(base);
  rt = await operate(rt, { operation: 'disable', confirmPlaintext: true });
  await stop(rt); fs.renameSync(base, path.join(out, 'left')); log('left saved');
  fs.writeFileSync(path.join(out, 'made.json'), JSON.stringify({ version: path.basename(versionDir), seconds: Math.round((Date.now() - started) / 1000), password: PASSWORD }));
}

if (process.argv[2] === 'make') make(process.argv[3], process.argv[4]).then(() => console.log('MADE'), error => { console.error('FAILED', error); process.exitCode = 1; });
else { console.error('usage: make <version folder> <output folder>'); process.exitCode = 1; }

module.exports = { PASSWORD };
