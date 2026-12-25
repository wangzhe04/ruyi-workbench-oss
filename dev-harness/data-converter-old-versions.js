#!/usr/bin/env node
'use strict';
// Proof, run by hand (it needs the release tags and several minutes; not part of the regression):
// data sealed by the PUBLISHED 3.1 versions is converted and compared.
//   git archive <tag> ruyi-workbench/app ruyi-workbench/resources ruyi-workbench/config ruyi-workbench/package.json | tar -x -C <old>/<tag>
//   node dev-harness/data-converter-old-versions.js seal|use|restore|leave <old>/<tag> <out>/<tag>
// Four steps, each takes the old program some minutes. seal: plain/ (what was sealed) and enc/ (sealed). use: works with
// it (attachment, chat, a skill copied twice, so that a skill version is sealed away) and saves enc/ again. restore:
// exports and restores into restored/ (package.ruyi-backup is kept). leave: leaves encryption again, into left/.
// All steps work in live/: a 3.1 version does not start on a COPY of encrypted data (it remembers NTFS object ids).
// Then: node dev-harness/data-converter-old-versions.js check - <out>/<tag> converts and compares all of them (a minute).
// Last: node dev-harness/data-converter-old-versions.js page . <out>/<tag> starts THIS version on restored/ (sealed by the
// old program): it shows its page and changes nothing. Then Convert-Encrypted-Data.cmd makes normal/, and this version works with it.
// Both end with exit code 1 when a file that was sealed is missing or different and no rule below explains it.
// Only processes that this script started are stopped.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), http = require('node:http');
const { releaseEnvironment } = require('./lib/release-checks');
const { seed, census } = require('./lib/work-data-seed');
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

async function old(step, versionDir, out) {
  const started = Date.now(), log = (...args) => console.log(`[${path.basename(versionDir)} ${((Date.now() - started) / 1000).toFixed(0)}s]`, ...args);
  const server = path.join(path.resolve(versionDir), 'ruyi-workbench', 'app', 'server.js');
  out = path.resolve(out); if (step === 'seal') fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const home = path.join(out, 'home'), base = path.join(out, 'live'), backups = path.join(out, 'packages'), workspace = path.join(out, '项目');
  for (const dir of [home, base, backups, workspace]) fs.mkdirSync(dir, { recursive: true });
  const skill = path.join(home, '.claude', 'skills', 'demo_skill');
  if (step === 'seal') {
    seed(base, { workspace, config: { workDataEncryptionExperimentalV1: true }, bigBytes: 700000 }); fs.cpSync(base, path.join(out, 'plain'), { recursive: true });
    // The old machinery refuses a folder that a virus scan or the indexer is still busy with.
    await sleep(5000);
  }

  let port = await getFreePort();
  const start = async root => {
    const env = releaseEnvironment(home, root); env.RUYI_BUNDLED_COMPONENTS = '0';
    port = await getFreePort();
    const child = cp.spawn(process.execPath, [server, 'serve', '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(server), env, windowsHide: true, detached: true,
      stdio: ['ignore', fs.openSync(path.join(out, 'server.log'), 'a'), fs.openSync(path.join(out, 'server.log'), 'a')] });
    child.unref();
    return attach(root, child.pid, 240000);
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
    // The maintenance process of the hand-over stays for a while and holds the folder. Only processes that run this very
    // server file with this very home folder's job are ours: the path is a scratch copy that nobody else starts.
    const query = `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:MINE) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', query], { env: { ...process.env, MINE: server }, windowsHide: true, timeout: 60000 });
    for (let i = 0; i < 100; i++) { try { process.kill(rt.pid, 0); } catch { await sleep(500); return; } await sleep(100); }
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
    const id = sent.value.job.id, until = Date.now() + 25 * 60000; let left = false;
    while (Date.now() < until) {
      await sleep(400);
      const health = await call({ port: rt.port }, 'GET', '/health').catch(() => null), warm = health?.status === 200 && health.value?.maintenance !== true;
      if (!left) {
        if (!warm) { left = true; log(fields.operation, 'handed over'); continue; }
        const seen = await call(rt, 'GET', '/api/work-data/jobs/' + id).catch(() => null); if (seen?.value?.job?.state === 'failed') throw Error(fields.operation + ' failed: ' + JSON.stringify(seen.value.job)); continue;
      }
      if (!warm) continue;
      await sleep(1500); const next = await attach(successorRoot || rt.root, undefined, 90000), value = await status(next);
      if (value?.lastResult?.id === id || fields.operation === 'restore') { log(fields.operation, 'done', JSON.stringify(value.authority)); return next; }
      for (let i = 0; ; i++) { const row = await call(next, 'GET', '/api/work-data/jobs/' + id); if (row.status === 200 || i > 40) throw Error(fields.operation + ' came back without a result: ' + row.raw); await sleep(500); }
    }
    throw Error(fields.operation + ' timed out');
  }

  const save = name => { fs.rmSync(path.join(out, name), { recursive: true, force: true }); fs.cpSync(base, path.join(out, name), { recursive: true }); log(name, 'saved'); };
  if (step === 'page') {
    const root = path.join(out, 'restored'), before = census(root), env = releaseEnvironment(home, root); env.RUYI_BUNDLED_COMPONENTS = '0'; port = await getFreePort();
    const child = cp.spawn(process.execPath, [server, 'serve', '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(server), env, windowsHide: true, stdio: 'ignore' }), closed = new Promise(resolve => child.once('close', resolve)); let shown = '';
    try { for (let i = 0; i < 240 && !shown && child.exitCode === null; i++) { await sleep(500); const seen = await call({ port }, 'GET', '/').catch(() => null); if (seen?.status === 200) shown = String(seen.raw); } } finally { if (child.exitCode === null) process.kill(child.pid); await closed; }
    if (!/要先转成普通数据/.test(shown) || !shown.includes('Convert-Encrypted-Data.cmd')) throw Error('this version does not show its page on restored/: ' + shown.slice(0, 300)); if (JSON.stringify([...before].sort()) !== JSON.stringify([...census(root)].sort())) throw Error('restored/ was changed'); log('page shown, nothing changed');
    const normal = path.join(out, 'normal'); for (const dir of [normal, normal + '-components']) fs.rmSync(dir, { recursive: true, force: true });
    const made = cp.spawnSync('cmd.exe', ['/d', '/c', path.join(path.dirname(server), '..', 'Convert-Encrypted-Data.cmd'), '--yes', '--from', root, '--to', normal], { env, encoding: 'utf8', windowsHide: true, timeout: 600000 }); if (made.status !== 0) throw Error('converter: ' + made.status + ' ' + (made.stdout + made.stderr).slice(-1500));
    const bad = compare(normal, census(path.join(out, 'plain')), 'restored'); console.log(JSON.stringify(bad)); if (bad.problems.length) throw Error('differences');
    const now = await start(normal), after = (await call(now, 'GET', '/api/data-backup/status')).value, sessions = (await call(now, 'GET', '/api/sessions')).value; process.kill(now.pid); log('this version on normal/', JSON.stringify(after.place), 'chats', (sessions.sessions || []).map(row => row.title));
    if (after.place.mode !== 'plain' || !sessions.sessions?.length) throw Error('the converted data is not normal data with its chats'); return;
  }
  let rt = await start(base); log('serving', rt.pid); const first = rt;
  try {
  if (step === 'seal') { rt = await operate(rt, { operation: 'enable' }); await stop(rt); save('enc'); }
  if (step === 'use') {
    log('upload', (await call(rt, 'POST', '/api/upload', { name: '封存 附件.txt', type: 'text/plain', data: Buffer.from('加密后上传').toString('base64') })).status, 'session', (await call(rt, 'POST', '/api/sessions', { title: '加密后新建' })).status);
    for (const version of ['第一版', '第二版']) {
      fs.mkdirSync(skill, { recursive: true }); fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: demo_skill\ndescription: ${version}\n---\n${version} 内容`); fs.writeFileSync(path.join(skill, '附 录.txt'), version + '附录');
      const scan = (await call(rt, 'GET', '/api/migration/scan')).value, row = (scan?.skills?.items || scan?.skills?.rows || scan?.skills || []).find?.(item => item.id === 'demo_skill');
      const result = row && await call(rt, 'POST', '/api/migration/skills/copy', { keys: [row.key], overwrite: true }); log('skill copy', result ? JSON.stringify(result.value?.results || result.value) : 'not offered: ' + JSON.stringify(scan?.skills || scan).slice(0, 300));
    }
    await stop(rt); save('enc');
  }
  if (step === 'restore') {
    rt = await operate(rt, { operation: 'export' });
    const name = fs.readdirSync(backups).filter(file => fs.statSync(path.join(backups, file)).isFile()).map(file => path.join(backups, file)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    fs.copyFileSync(name, path.join(out, 'package.ruyi-backup')); log('package', fs.statSync(name).size);
    const sent = await call(rt, 'POST', '/api/work-data/uploads', fs.readFileSync(name)); if (sent.status !== 201) throw Error('upload of package refused: ' + sent.raw);
    const target = path.join(out, 'restored'); fs.rmSync(target, { recursive: true, force: true }); await stop(await operate(rt, { operation: 'restore', targetDirectory: target, uploadId: sent.value.uploadId }, target)); log('restored saved');
  }
  if (step === 'leave') { rt = await operate(rt, { operation: 'disable', confirmPlaintext: true }); await stop(rt); save('left'); }
  // An old program that hangs in its own job must not keep the folder for the next step.
  } catch (error) { await stop(first).catch(() => {}); throw error; }
}

// What may differ, and why. Everything else that is missing or different is a failure.
const GONE = [[/^(?:webcache\/|tmp\/|runtime\.json$|mcp-host-v1\.json$|generated\/workbench\.mcp|storage-trend\.json$)/, 'never sealed, or made again'], [/^logs\//, 'deleted by the old program: older than its limit'], [/\.tmp$/, 'left from an interrupted write']];
// The old backup never took these along (finding BS-01), so its package and what was restored from it lack them.
const NOT_PACKED = [[/^(?:hyperlink|agent-worktrees)\//, 'never was in the old backup package']];
const WORKED_ON = [[/^config\.json/, 'the switch is off'], [/^(?:logs|audit|usage|steward|scheduler|indexes|sessions\/_index|data-origin)/, 'written by the old program while it ran']];
const why = (rules, rel) => rules.find(([pattern]) => pattern.test(rel))?.[1];
function compare(to, plain, kind) {
  const { sealedText } = require('../ruyi-workbench/converter/lib/formats.cjs'), got = census(to), problems = [], explained = {}, explain = text => { explained[text] = (explained[text] || 0) + 1; }; let same = 0;
  for (const [rel, hash] of plain) { if (got.get(rel) === hash) { same++; continue; } const reason = got.has(rel) ? why(WORKED_ON, rel) : why(GONE, rel) || (/^(?:restored|package)/.test(kind) ? why(NOT_PACKED, rel) : null); if (reason) explain(reason); else problems.push((got.has(rel) ? 'different: ' : 'missing: ') + rel); }
  for (const rel of got.keys()) if (sealedText(fs.readFileSync(path.join(to, rel), 'latin1'))) problems.push('still sealed: ' + rel);
  return { sealedFiles: plain.size, same, explained, problems, added: [...got.keys()].filter(rel => !plain.has(rel)) };
}
async function check(out) {
  const { run } = require('../ruyi-workbench/converter/convert.cjs'), plain = census(path.join(out, 'plain')); let bad = 0;
  // stuck: a folder in which the old program hung in its own job (made by hand: a copy of live/).
  for (const kind of ['enc', 'restored', 'left', 'stuck', 'package.ruyi-backup']) {
    const from = path.join(out, kind); if (!fs.existsSync(from)) { console.log(kind, 'not made'); continue; }
    const to = path.join(out, 'check ' + kind.split('.')[0]), folder = fs.statSync(from).isDirectory(), before = folder ? census(from) : fs.readFileSync(from), started = Date.now(); for (const dir of [to, to + '-components']) fs.rmSync(dir, { recursive: true, force: true });
    const report = await run({ ...(folder ? { from } : { package: from, password: PASSWORD }), to }), seconds = (Date.now() - started) / 1000, after = folder ? census(from) : fs.readFileSync(from), result = compare(to, plain, kind);
    if (folder ? JSON.stringify([...before].sort()) !== JSON.stringify([...after].sort()) : !before.equals(after)) result.problems.push('SOURCE CHANGED');
    console.log(JSON.stringify({ kind, seconds, records: report.records, rows: report.rows, files: report.files, attachments: report.attachments, skillVersions: report.skillVersions, complete: report.complete, unreadable: report.unreadable, gaps: report.gaps, links: report.links.length, aside: report.aside, ...result })); bad += result.problems.length;
  }
  return bad;
}

const [, , step, versionDir, out] = process.argv;
if (['seal', 'use', 'restore', 'leave', 'page'].includes(step)) old(step, versionDir, out).then(() => console.log('DONE ' + step), error => { console.error('FAILED', error); process.exitCode = 1; });
else if (step === 'check') check(path.resolve(out)).then(bad => { console.log(bad ? 'CHECK: ' + bad + ' PROBLEMS' : 'CHECK: ALL SAME'); process.exitCode = bad ? 1 : 0; }, error => { console.error('FAILED', error); process.exitCode = 1; });
else { console.error('usage: check - <output folder>, or seal|use|restore|leave|page <version folder> <output folder>'); process.exitCode = 1; }

module.exports = { PASSWORD };
