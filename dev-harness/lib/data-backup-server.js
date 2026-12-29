'use strict';
// A real server on the default data place of an invented home folder (no RUYI_HOME), for the backup tests.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), http = require('node:http');
const { releaseEnvironment } = require('./release-checks'), { killOwnTree } = require('./kill-own-tree'), { getFreePort } = require('../free-port');
const SERVER = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'server.js'), sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function call(rt, method, route, body) {
  return new Promise((resolve, reject) => {
    const bytes = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port: rt.port, path: route, method, agent: false, headers: { 'x-wcw-token': rt.token || '', connection: 'close', ...(bytes ? { 'content-type': 'application/json', 'content-length': bytes.length } : {}) } }, res => {
      const parts = []; res.on('data', part => parts.push(part)); res.on('error', reject); res.on('end', () => { const raw = Buffer.concat(parts).toString('utf8'); let value = null; try { value = JSON.parse(raw); } catch { /* not JSON */ } resolve({ status: res.statusCode, value, raw }); }); });
    req.setTimeout(30000, () => req.destroy(Error('timeout ' + route))); req.on('error', reject); req.end(bytes);
  });
}
// The folder of a run. `usual` is where the program keeps its data by default.
function home(prefix = 'ruyi 备份 e2e-') { const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix)), user = path.join(dir, 'user'); fs.mkdirSync(user); return { dir, user, usual: path.join(user, '.ruyi-workbench') }; }
async function serve(place, { env = {}, root, wait = 60000, server = SERVER } = {}) {
  const full = releaseEnvironment(place.user, place.usual); delete full.RUYI_HOME; delete full.WIN_CLAUDE_WORKBENCH_HOME; full.RUYI_BUNDLED_COMPONENTS = '0'; Object.assign(full, env);
  const port = await getFreePort(), child = cp.spawn(process.execPath, [server, 'serve', '--host', '127.0.0.1', '--port', String(port)], { cwd: path.dirname(server), env: full, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { output = (output + part).slice(-6000); });
  const closed = new Promise(resolve => child.once('close', code => resolve(code))), until = Date.now() + wait; let ended = false; void closed.then(() => { ended = true; });
  while (Date.now() < until && !ended) {
    const line = /Data: (.+)/.exec(output), base = root || line?.[1].trim().replace(/[\\/]\.work-data[\\/]generations[\\/][a-f0-9]{48}$/, '');
    if (base && line) { let rt = null; try { rt = JSON.parse(fs.readFileSync(path.join(base, 'runtime.json'), 'utf8')); } catch { /* not yet */ } if (rt?.pid === child.pid) return { ...rt, child, closed, data: line[1].trim(), output: () => output, call: (method, route, body) => call(rt, method, route, body), stop: async () => { killOwnTree(child); await closed; } }; }
    await sleep(100);
  }
  if (!ended) { killOwnTree(child); await closed; } throw Object.assign(Error('server did not start: ' + output.slice(-1500)), { output });
}
// Starts a job of the backup page and waits for its end.
async function job(rt, body, { wait = 120000, watch } = {}) {
  const sent = await rt.call('POST', '/api/data-backup/jobs', body); if (sent.status !== 202) throw Object.assign(Error('refused: ' + sent.raw), { code: sent.value?.error?.code });
  for (const until = Date.now() + wait; Date.now() < until;) { const now = (await rt.call('GET', '/api/data-backup/status')).value.job; if (watch) await watch(now); if (now.state !== 'running') return now; await sleep(150); }
  throw Error('job did not end: ' + JSON.stringify((await rt.call('GET', '/api/data-backup/status')).value.job));
}
module.exports = { home, serve, call, job, sleep, SERVER };
