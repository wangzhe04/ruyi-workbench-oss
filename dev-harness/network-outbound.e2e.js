'use strict';
// Settings 「网络」 (11h) against a real server:
//   C  company certificates: a local HTTPS service under an own certificate is refused with a code that leads to the switch; switched on,
//      it answers. The certificate is handed to the server as "the list of Windows" by a preload; nothing is installed in Windows.
//   P  proxy: off / of this computer / typed in, against a proxy that records everything it is given. Nothing for this computer,
//      a private address, a name without a dot or *.local ever reaches it. A password in its address is masked and in no log.
require('./lib/self-isolate-home.js');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), https = require('https'), net = require('net');
const { spawn, execFileSync } = require('child_process');
const { createRunner } = require('./lib/harness');
const { getFreePort } = require('./free-port.js');
const { killOwnTree } = require('./lib/kill-own-tree');

const t = createRunner('NETWORK OUTBOUND');
const { ok } = t;
const ROOT = path.join(__dirname, '..');
const BASE = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-net-'));
const HOME = path.join(BASE, 'home'), DATA = path.join(BASE, 'data'), TOOLBOX = path.join(BASE, 'toolbox');
for (const dir of [path.join(HOME, 'AppData', 'Local'), path.join(HOME, 'AppData', 'Roaming'), DATA, TOOLBOX]) fs.mkdirSync(dir, { recursive: true });
const FAR = 'models.corp.example';   // a name that only the proxy knows
const PASSWORD = 'pw-4f9c-secret';

function openssl(args) {
  const known = ['openssl', 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe', 'C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe'];
  for (const exe of known) {
    try { execFileSync(exe, args, { cwd: BASE, stdio: 'pipe' }); return; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw new Error('openssl was not found (it comes with Git for Windows)');
}
function makeCertificate() {
  fs.writeFileSync(path.join(BASE, 'ext.cnf'), `subjectAltName=DNS:${FAR},IP:127.0.0.1\nbasicConstraints=CA:FALSE\n`);
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', 'ca.key', '-out', 'ca.pem', '-subj', '/CN=Ruyi test company root', '-addext', 'basicConstraints=critical,CA:TRUE']);
  openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', `/CN=${FAR}`]);
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', 'lone.key', '-out', 'lone.pem', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1']);
  openssl(['x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-out', 'server.pem', '-extfile', 'ext.cnf']);
}
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
function answer(req, res) {
  req.resume();
  const body = /\/models$/.test(req.url) ? { data: [{ id: 'corp-model' }] } : { choices: [{ message: { role: 'assistant', content: 'pong' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

(async () => {
  let child = null, out = '';
  const servers = [], seen = [];
  try {
    makeCertificate();
    const secure = https.createServer({ key: fs.readFileSync(path.join(BASE, 'server.key')), cert: fs.readFileSync(path.join(BASE, 'server.pem')) }, answer);
    const plain = http.createServer(answer);
    const securePort = await listen(secure), plainPort = await listen(plain);
    // The recording proxy: everything it is given is written down; FAR leads to the local services.
    const proxy = http.createServer((req, res) => {
      seen.push({ method: req.method, target: req.url, auth: req.headers['proxy-authorization'] || '' });
      answer(req, res);
    });
    proxy.on('connect', (req, socket, head) => {
      seen.push({ method: 'CONNECT', target: req.url, auth: req.headers['proxy-authorization'] || '' });
      const [host, port] = req.url.split(':');
      if (host !== FAR) { socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
      const up = net.connect(Number(port), '127.0.0.1', () => { socket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) up.write(head); up.pipe(socket); socket.pipe(up); });
      up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy());
    });
    const proxyPort = await listen(proxy);
    // a proxy that wants a password nobody typed, and a service under a certificate that Windows does not know either
    const locked = http.createServer((req, res) => { req.resume(); res.writeHead(407, { 'proxy-authenticate': 'Basic realm="corp"' }); res.end(); });
    locked.on('connect', (req, socket) => socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="corp"\r\n\r\n'));
    const lone = https.createServer({ key: fs.readFileSync(path.join(BASE, 'lone.key')), cert: fs.readFileSync(path.join(BASE, 'lone.pem')) }, answer);
    const lockedPort = await listen(locked), lonePort = await listen(lone);
    servers.push(secure, plain, proxy, locked, lone);
    const proxyUrl = `http://127.0.0.1:${proxyPort}`;
    const sawFar = () => seen.filter(row => row.target.includes(FAR));
    // Ruyi itself looks now and then whether there is a network at all (06 NETWORK_ANCHORS). Public addresses, so the proxy is right for
    // them; when that happens has nothing to do with the step that is being checked.
    const ownLook = row => /^(?:www\.baidu\.com|cn\.bing\.com):443$/.test(row.target), asked = () => seen.filter(row => !ownLook(row)).length;
    const sawNear = () => seen.filter(row => !row.target.includes(FAR) && !ownLook(row));

    const preload = path.join(BASE, 'windows-certificates.js');
    fs.writeFileSync(preload, `const tls = require('tls'), real = tls.getCACertificates;\nconst pem = require('fs').readFileSync(${JSON.stringify(path.join(BASE, 'ca.pem'))}, 'utf8');\ntls.getCACertificates = type => (type === 'system' ? [pem] : real(type));\n`);
    const port = await getFreePort();
    const env = { ...process.env, USERPROFILE: HOME, HOME, APPDATA: path.join(HOME, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(HOME, 'AppData', 'Local'),
      RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA, RUYI_TOOLBOX_HOME: TOOLBOX, RUYI_BUNDLED_COMPONENTS: '0',
      HTTPS_PROXY: proxyUrl, HTTP_PROXY: proxyUrl, ALL_PROXY: '', NO_PROXY: '' };
    for (const name of ['https_proxy', 'http_proxy', 'all_proxy', 'no_proxy', 'NODE_USE_ENV_PROXY', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_SYSTEM_CA']) delete env[name];
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false }, permissionMode: 'bypass', defaultWorkspace: HOME }));
    const start = async () => {
      child = spawn(process.execPath, ['--require', preload, path.join(ROOT, 'ruyi-workbench', 'app', 'server.js'), 'serve', '--port', String(port)], { env, windowsHide: true });
      child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
      for (let i = 0; i < 300; i += 1) {
        try { if ((await call('GET', '/health')).status === 200) return; } catch { /* not listening yet */ }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('server did not start: ' + out.slice(-2000));
    };
    let token = '';
    const call = (method, route, body) => new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const req = http.request({ host: '127.0.0.1', port, path: route, method, agent: false,
        headers: { ...(data ? { 'content-type': 'application/json', 'content-length': data.length } : {}), ...(token ? { 'x-wcw-token': token } : {}) } }, res => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, json, text }); });
      });
      req.on('error', reject);
      req.setTimeout(60000, () => req.destroy(new Error('timeout ' + route)));
      req.end(data);
    });
    const login = async () => { token = ''; token = (await call('POST', '/api/bootstrap', {})).json.token; };
    const save = patch => call('POST', '/api/config', patch);
    const test = async baseUrl => (await call('POST', '/api/provider/test', { provider: { id: 'corp', type: 'openai-compat', baseUrl, apiKey: 'k', model: 'corp-model' } })).json;

    await start(); await login();
    const status = (await call('GET', '/api/status')).json;
    ok(status.network && status.network.certificates === true && status.network.proxy === true, 'S1 status says that this Node can do both');
    ok(status.config.trustSystemCertificates === false && status.config.networkProxyMode === 'off', 'S2 both are off as shipped');

    // ── certificates ─────────────────────────────────────────────────────────────────────────────────────────
    const local = `https://127.0.0.1:${securePort}/v1`;
    let r = await test(local);
    ok(r.ok === false && r.code === 'provider.test_certificate' && r.setting === 'trustSystemCertificates', 'C1 an unknown certificate: a code and the setting that helps → ' + JSON.stringify(r));
    await save({ trustSystemCertificates: true });
    r = await test(local);
    ok(r.ok === true, 'C2 switched on, the service answers, without a restart → ' + JSON.stringify(r));

    r = await test(`https://127.0.0.1:${lonePort}/v1`);
    ok(r.ok === false && r.code === 'provider.test_certificate_unknown' && !r.setting, 'C3 switched on and still unknown: the sentence about IT, no button → ' + r.code);

    // ── proxy ────────────────────────────────────────────────────────────────────────────────────────────────
    const far = `https://${FAR}:${securePort}/v1`;
    r = await test(far);
    ok(r.ok === false && r.code === 'provider.test_unreachable_proxy' && r.setting === 'networkProxyMode' && r.proxy === `127.0.0.1:${proxyPort}`, 'P1 off: cannot connect while the computer has a proxy → ' + JSON.stringify(r));
    ok(seen.length === 0, 'P2 off: the proxy was given nothing, although the environment names it');

    await save({ networkProxyMode: 'system' });
    r = await test(far);
    ok(r.ok === true && sawFar().some(row => row.method === 'CONNECT'), 'P3 the proxy of this computer: the service answers through it → ' + JSON.stringify(r));

    const before = asked();
    for (const base of [local, `http://127.0.0.1:${plainPort}/v1`, `http://localhost:${plainPort}/v1`, `http://[::1]:9/v1`, `http://tool.localhost:9/v1`,
      'http://ruyi-nas:9/v1', 'http://printer.local:9/v1', 'http://10.255.255.1:9/v1', `http://0.0.0.0:${plainPort}/v1`]) await test(base);
    ok(asked() === before && sawNear().length === 0, 'P4 this computer, private addresses, short names and *.local never reach the proxy → ' + JSON.stringify(sawNear()));

    const tool = async (name, args) => (await call('POST', '/api/tools/' + name, args)).json.result || {};
    let mark = asked();
    let got = await tool('http_request', { url: far + '/models' });
    ok(got.ok === true && got.viaProxy === true && asked() > mark, 'P5 http_request follows the setting → ' + JSON.stringify(got).slice(0, 300));
    mark = asked();
    got = await tool('http_request', { url: `http://127.0.0.1:${plainPort}/v1/models` });
    ok(got.ok === true && !got.viaProxy && asked() === mark, 'P6 http_request to this computer goes direct');
    mark = asked();
    got = await tool('web_fetch', { url: `http://127.0.0.1:${plainPort}/` });
    ok(got.ok === false && asked() === mark, 'P7 web_fetch keeps refusing this computer, with a proxy set as without');

    mark = seen.length;
    await save({ externalMcpServers: [{ id: 'far', label: 'far', transport: 'http', url: `http://${FAR}:9/mcp` }, { id: 'near', label: 'near', transport: 'http', url: `http://127.0.0.1:${plainPort}/mcp` }] });
    await call('GET', '/api/mcp/connectors?probe=1');
    ok(seen.slice(mark).some(row => row.target.includes(FAR)) && sawNear().length === 0, 'P8 a remote connector follows it too, a local one does not → ' + JSON.stringify(seen.slice(mark)));
    await save({ externalMcpServers: [] });

    // ── typed in, with a password ────────────────────────────────────────────────────────────────────────────
    const typed = `http://ann:${PASSWORD}@127.0.0.1:${proxyPort}`;
    const saved = await save({ networkProxyMode: 'manual', networkProxyUrl: typed });
    ok(saved.json.ok && saved.json.config.networkProxyUrl === `http://ann:••••@127.0.0.1:${proxyPort}`, 'M1 the answer shows the address with the password masked → ' + saved.json.config.networkProxyUrl);
    mark = seen.length;
    r = await test(far);
    ok(r.ok === true && seen.slice(mark).some(row => row.auth === 'Basic ' + Buffer.from('ann:' + PASSWORD).toString('base64')), 'M2 the typed proxy is used, with its password');
    const shown = (await call('GET', '/api/status'));
    ok(!shown.text.includes(PASSWORD), 'M3 the password is not in /api/status');
    await save({ networkProxyUrl: shown.json.config.networkProxyUrl });
    const stored = () => JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8')).networkProxyUrl;
    ok(stored() === typed, 'M4 the shown form saved back keeps the password');
    const moved = await save({ networkProxyUrl: `http://ann:••••@other.example:8080` });
    ok(moved.status === 409 && stored() === typed, 'M5 another address with the masked password is refused and nothing is written');
    mark = asked();
    await save({ networkProxyBypass: FAR });
    r = await test(far);
    ok(r.ok === false && asked() === mark, 'M6 an address of the exception list goes direct');
    await save({ networkProxyBypass: '', networkProxyMode: 'off' });
    mark = seen.length;
    r = await test(far);
    ok(r.ok === false && seen.length === mark, 'M7 off again: nothing goes through the proxy');

    // ── a proxy that is in use and fails ───────────────────────────────────────────────────────────────────
    const through = async (port, base) => { await save({ networkProxyMode: 'manual', networkProxyUrl: `http://127.0.0.1:${port}` }); return test(base); };
    const failed = (got, code, port) => got.ok === false && got.code === code && got.setting === 'networkProxyMode' && got.proxy === `127.0.0.1:${port}`;
    const dead = await getFreePort();
    r = await through(dead, far);
    ok(failed(r, 'provider.test_proxy_failed', dead), 'F1 the proxy does not answer: said, with the setting beside it → ' + JSON.stringify(r).slice(0, 600));
    r = await through(proxyPort, `https://other.corp.example:${securePort}/v1`);
    ok(failed(r, 'provider.test_proxy_refused', proxyPort), 'F2 the proxy does not let the request through → ' + JSON.stringify(r).slice(0, 600));
    r = await through(lockedPort, far);
    ok(failed(r, 'provider.test_proxy_password', lockedPort), 'F3 the proxy wants a password (https) → ' + JSON.stringify(r).slice(0, 600));
    r = await through(lockedPort, `http://${FAR}:8009/v1`);
    ok(failed(r, 'provider.test_proxy_password', lockedPort), 'F4 the proxy wants a password (http) → ' + JSON.stringify(r).slice(0, 600));
    r = await through(proxyPort, `https://${FAR}:${lonePort}/v1`);
    ok(r.ok === false && r.code === 'provider.test_certificate_unknown', 'F5 an unknown certificate behind the proxy stays a matter of the certificate → ' + JSON.stringify(r).slice(0, 600));
    await save({ networkProxyMode: 'off', networkProxyUrl: '' });

    // ── the next start ───────────────────────────────────────────────────────────────────────────────────────
    await save({ networkProxyMode: 'system' });
    killOwnTree(child); await new Promise(resolve => setTimeout(resolve, 500));
    await start(); await login();
    r = await test(far);
    ok(r.ok === true, 'N1 both hold after a restart, from the start on → ' + JSON.stringify(r));

    const logged = [];
    // The server is still running: a .tmp that was listed may have become its real file a moment later.
    const contentOf = file => { try { return fs.readFileSync(file); } catch (error) { if (error.code === 'ENOENT') return ''; throw error; } };
    const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else if (!entry.name.startsWith('config.json') && contentOf(file).includes(PASSWORD)) logged.push(file); } };
    walk(DATA);
    ok(logged.length === 0 && !out.includes(PASSWORD), 'M8 the password is in no log and no file but the settings → ' + logged.join(', '));
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
    console.log(out.slice(-2000));
  } finally {
    if (child) killOwnTree(child);
    for (const server of servers) { server.closeAllConnections?.(); server.close(); }
    try { fs.rmSync(BASE, { recursive: true, force: true }); } catch { /* the server may still hold a file */ }
  }
  t.done({ exit: true });
})();
