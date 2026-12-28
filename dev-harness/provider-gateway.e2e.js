'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E (offline): a company gateway that is connected in an unusual way (plan 167, 接1). The gateway here is a bare socket: it keeps
// every byte that arrives and answers only what is exactly right.
//  W1 address parameters typed behind the address, key in `api-key`, a header: test and a real turn send exactly these bytes;
//  W2 "use this address as it is": the conversation goes there, the list of models does not; no list, model written by hand;
//  W3 an own header name for the key; no key at all, only headers; a token of 3,000 characters arrives whole;
//  W4 an address that ends with '#' works as before; the page is told that it counts as "as it is";
//  W5 the gateway answers with another address: the test and the turn stop, name it, and nobody asks there;
//  W6 "try another way": other places for the key at the same address only, at most six questions, and what works is kept;
//  W7 every failure has its own code; the report for the IT names address, headers and reply and holds no secret;
//  W8 GET /api/status, the refusals and the logs show no value; what cannot be sent is refused with its line and nothing is written;
//  W9 3.4 -> older version -> 3.4: the service still answers. RUYI_OLD_APPS=<app folder;app folder> runs real older versions in
//     between (with and without encrypted keys); without it the file is changed the way those versions change it;
//  W10 encrypted keys, deleting a service, and the package of credentials carry the parameters like the key;
//  W11 a service that is deleted and added again with the same id in one save starts from nothing;
//  W12 a renamed header whose value is hidden: the refusal names that header, not the key.
// The parameter has characters that an address writes in more than one way ( ~ ! / ( ) = + and a space ).
const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');
const APP = path.resolve(__dirname, '../ruyi-workbench/app');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-gateway-')), HOME = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'work');
fs.mkdirSync(HOME); fs.mkdirSync(WORK);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const t = createRunner('PROVIDER GATEWAY'), { ok } = t;
const KEY = 'corp-' + 'S3cretKey-' + '4411', HEAD = 'dept-' + 'S3cretHead-' + '4422', CORE = 'S3cret' + 'Par', PARAM = 'sig+~' + CORE + '!/(44 33)=', LONG = 'eyJ' + 'aB3'.repeat(999) + '.end', MODEL = 'corp-chat-large';
const SENT = new URLSearchParams([['sig', PARAM]]).toString();
const SECRETS = [KEY, HEAD, CORE, LONG];   // whatever the spelling of the parameter, its middle is in it

// ── The gateway: keeps the bytes of every request; rule(request) says what it answers ──
function gateway(rule) {
  const seen = [];
  const server = net.createServer(socket => {
    let buffer = Buffer.alloc(0);
    socket.on('error', () => {});
    socket.on('data', part => {
      buffer = Buffer.concat([buffer, part]);
      for (;;) {
        const end = buffer.indexOf('\r\n\r\n'); if (end < 0) return;
        const head = buffer.subarray(0, end).toString('latin1'), size = Number((/\r\ncontent-length: (\d+)/i.exec(head) || [])[1] || 0);
        if (buffer.length < end + 4 + size) return;
        const [line, ...rows] = head.split('\r\n'), body = buffer.subarray(end + 4, end + 4 + size).toString('utf8'); buffer = buffer.subarray(end + 4 + size);
        // What fetch adds itself is its own matter; every other line counts, with its spelling and its place.
        const own = rows.filter(row => !/^(?:host|connection|accept|accept-language|sec-fetch-mode|user-agent|accept-encoding|content-length): /i.test(row));
        const request = { line, own, body, json: (() => { try { return JSON.parse(body); } catch { return null; } })() }; seen.push(request);
        const reply = rule(request, socket);
        if (reply?.hold) continue;
        const { status = 200, headers = {}, text = '' } = reply || { status: 404 }, bytes = Buffer.from(text);
        socket.write(`HTTP/1.1 ${status} X\r\ncontent-type: application/json\r\n${Object.entries(headers).map(([name, value]) => `${name}: ${value}\r\n`).join('')}content-length: ${bytes.length}\r\n\r\n`); socket.write(bytes);
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ seen, port: server.address().port, url: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(done => { server.close(done); server.unref(); }) })));
}
const pong = request => ({ headers: {}, text: request.json?.stream ? '' : JSON.stringify({ choices: [{ message: { content: 'pong' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) });
const streamed = { headers: { 'content-type': 'text/event-stream' }, text: `data: ${JSON.stringify({ choices: [{ delta: { content: '你好，公司服务答上话了' } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n` };
const answer = request => (request.json?.stream ? { ...streamed } : pong(request));

let port = 0, token = '', child = null;
function call(method, route, body, signal) {
  return new Promise((resolve, reject) => {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: route, method, signal, timeout: 60000, headers: { 'x-wcw-token': token, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
      let text = ''; res.on('data', part => { text += part; }); res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* a page or a stream */ } resolve({ status: res.statusCode, json, text }); });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('timeout'))); if (raw) req.write(raw); req.end();
  });
}
async function start(app = APP) {
  port = await getFreePort(); token = '';
  child = cp.spawn(process.execPath, [path.join(app, 'server.js'), 'serve', '--port', String(port)], { cwd: path.dirname(app), windowsHide: true, stdio: 'ignore', env: { ...process.env, RUYI_HOME: HOME, WIN_CLAUDE_WORKBENCH_HOME: HOME } });
  for (let i = 0; i < 400; i++) { await sleep(100); const page = await call('GET', '/').catch(() => null); token = (page?.text.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || ''; if (token) return; }
  throw new Error('the server did not start: ' + app);
}
async function stop() { if (child) { const ended = new Promise(resolve => child.once('exit', resolve)); killOwnTree(child); await Promise.race([ended, sleep(8000)]); child = null; } }
const test = (provider, more) => call('POST', '/api/provider/test', { provider, ...more }).then(reply => reply.json);
const save = providers => call('POST', '/api/config', { providers, activeProvider: providers.at(-1)?.id || '' });
const saved = async id => (await call('GET', '/api/status')).json.config.providers.find(row => row.id === id);
async function turn(provider) {
  const session = await call('POST', '/api/sessions', { title: 'gateway', cwd: WORK, engine: 'openai', provider: provider.id, model: provider.model });
  const reply = await call('POST', '/api/chat/stream', { sessionId: session.json.session?.id || session.json.id, message: '你好' });
  return reply.text;
}
const clean = text => !SECRETS.some(value => text.includes(value));
const same = (request, line, own) => JSON.stringify([request?.line, request?.own]) === JSON.stringify([line, own]);
const base = (id, extra) => ({ id, label: id, type: 'openai-compat', apiStyle: 'chat', apiKey: KEY, model: MODEL, models: [{ id: MODEL, label: MODEL }], extraHeaders: {}, connection: {}, ...extra });

(async () => {
  const open = [];
  const listen = async rule => { const one = await gateway(rule); open.push(one); return one; };
  try {
    fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'default', defaultWorkspace: WORK, credentialEncryptionV1: false, providers: [] }));
    await start();
    // ── W1 ──
    const path1 = '/openai/v1/chat/completions?api-version=2024-10-21&' + SENT, own1 = ['content-type: application/json', 'api-key: ' + KEY, 'X-Department: ' + HEAD];
    const g1 = await listen(request => (same(request, `POST ${path1} HTTP/1.1`, own1) ? answer(request) : request.line.startsWith('GET ' + path1.replace('chat/completions', 'models')) && same(request, request.line, own1) ? { text: `{"data":[{"id":"${MODEL}"}]}` } : { status: 401, text: '{"error":"no"}' }));
    const one = base('w1', { baseUrl: `${g1.url}/openai/v1/?api-version=2024-10-21&sig=${encodeURIComponent(PARAM)}`, extraHeaders: { 'X-Department': HEAD }, connection: { auth: 'api-key' } });
    const w1 = await test(one);
    ok(w1?.ok === true && w1.answered === true && g1.seen.length === 2, 'W1 parameters, place of the key and header: the test asks the list and the model, both exactly right (' + JSON.stringify([w1?.code, g1.seen.map(row => row.line.replace(/sig=.*? /, 'sig=… '))]) + ')');
    ok((await save([one])).status === 200, 'W1 it is saved');
    const file = () => JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    ok(file().providers[0].baseUrl === g1.url + '/openai/v1' && !Object.hasOwn(file().providers[0], 'connection') && JSON.stringify(file().providerConnections.w1.keep.query) === JSON.stringify(['2024-10-21', PARAM]), 'W1 config.json holds the parameters beside the services, by id');
    g1.seen.length = 0; const said1 = await turn(one);
    ok(said1.includes('公司服务答上话了') && g1.seen.length >= 1 && g1.seen.filter(row => row.json?.stream).every(row => same(row, `POST ${path1} HTTP/1.1`, own1)), 'W1 a real turn sends the same address and headers, byte for byte (' + g1.seen.length + ' requests)');
    ok(clean(said1), 'W1 no value of the user is in the events of the turn');
    const shown = await saved('w1');
    ok(clean(JSON.stringify(shown)) && shown.connection.query.map(row => row.name).join() === 'api-version,sig' && shown.connection.auth === 'api-key', 'W1 GET /api/status shows names, no values');
    const again = await test(shown);
    ok(again?.ok === true, 'W1 the masked service as the page has it is tested with the real values (' + again?.code + ')');
    ok((await save([shown])).status === 200 && file().providerConnections.w1.keep.query[1] === PARAM && file().providers[0].apiKey === KEY, 'W1 saved again as the page has it, nothing is lost');

    // ── W2 ──
    const g2 = await listen(request => (request.line === 'POST /llm/gateway HTTP/1.1' ? answer(request) : { status: 404, text: '{"error":"no such path"}' }));
    const two = base('w2', { baseUrl: g2.url + '/llm/gateway', connection: { exact: true } });
    const w2 = await test(two); ok(w2?.ok === true && w2.modelsUnavailable === true && w2.answered === true, 'W2 the address as it is answers, without a list of models (' + JSON.stringify(w2) + ')');
    ok(g2.seen.map(row => row.line).join() === 'GET /llm/gateway/v1/models HTTP/1.1,POST /llm/gateway HTTP/1.1', 'W2 only the conversation asks the address itself');
    const wrong = await test({ ...two, connection: {} });
    ok(wrong?.code === 'provider.test_not_found' && wrong.address === g2.url + '/llm/gateway/v1/chat/completions' && wrong.canBeExact === true, 'W2 without the tick the failure says which address was asked (' + JSON.stringify([wrong?.code, wrong?.address]) + ')');
    await save([shown, two]); g2.seen.length = 0;
    ok((await turn(two)).includes('公司服务答上话了') && g2.seen.every(row => row.line === 'POST /llm/gateway HTTP/1.1'), 'W2 the turn asks that address and no other');

    // ── W3 ──
    const g3 = await listen(request => {
      const wanted = { '/own': ['content-type: application/json', 'X-Corp-Key: ' + KEY], '/none': ['content-type: application/json', 'X-Pass: ' + HEAD], '/long': ['content-type: application/json', 'authorization: Bearer ' + LONG] }[/^\S+ (\/\w+)\//.exec(request.line)?.[1]];
      return JSON.stringify(request.own) === JSON.stringify(wanted) ? answer(request) : { status: 401, text: '{}' };
    });
    const own = base('own', { baseUrl: g3.url + '/own', connection: { auth: 'header', authHeader: 'X-Corp-Key' } }), none = base('none', { baseUrl: g3.url + '/none', apiKey: '', extraHeaders: { 'X-Pass': HEAD }, connection: { auth: 'none' } }), long = base('long', { baseUrl: g3.url + '/long', apiKey: LONG });
    for (const provider of [own, none, long]) { const got = await test({ ...provider, connection: { ...provider.connection, exact: false } }); ok(got?.ok === true, `W3 ${provider.id}: exactly these headers (${JSON.stringify([got?.code, g3.seen.at(-1)?.own.map(row => row.slice(0, 40))])})`); }

    // ── W4 ──
    const g4 = await listen(request => (request.line === 'POST /raw/chat?tenant=7 HTTP/1.1' && same(request, request.line, ['content-type: application/json', 'authorization: Bearer ' + KEY]) ? answer(request) : { status: 404, text: '{}' }));
    const four = base('w4', { baseUrl: g4.url + '/raw/chat?tenant=7#' });
    ok((await test(four))?.ok === true && g4.seen.some(row => row.line === 'GET /raw/chat?tenant=7 HTTP/1.1'), "W4 an address with '#' is asked as it stands, also for the list, as before");
    const seen4 = (await call('POST', '/api/provider/address', { provider: four })).json;
    ok(seen4.exact === true && seen4.address === g4.url + '/raw/chat?tenant=7' && seen4.baseUrl.endsWith('#'), 'W4 the page is told that it counts as "as it is" (' + JSON.stringify(seen4) + ')');

    // ── W5 ──
    const other = await listen(answer), g5 = await listen(() => ({ status: 307, headers: { location: other.url + '/v1/chat/completions' } }));
    const five = base('w5', { baseUrl: g5.url }), w5 = await test(five);
    ok(w5?.code === 'provider.test_redirected' && w5.target === other.url && JSON.stringify(w5.error).includes(other.url), 'W5 the test stops and names the other address (' + JSON.stringify([w5?.code, w5?.target]) + ')');
    await save([shown, two, five]); const said5 = await turn(five);
    ok(said5.includes(other.url) && /provider\.redirected/.test(said5) && !said5.includes('公司服务答上话了'), 'W5 so does a turn'); ok(other.seen.length === 0, 'W5 nobody asked the other address');

    // ── W6 ──
    const g6 = await listen(request => (request.own.includes('api-key: ' + KEY) ? answer(request) : { status: 401, text: '{"error":"missing api-key header"}' }));
    const six = base('w6', { baseUrl: g6.url + '/v1' }), w6 = await test(six);
    ok(w6?.code === 'provider.test_key_place' && w6.others >= 1 && w6.others <= 6, 'W6 the reply says that it saw no key: the page can offer another way (' + JSON.stringify([w6?.code, w6?.others]) + ')');
    const missing = await test({ ...six, model: '', models: [] }, { single: true });
    ok(missing?.code === 'provider.test_needs_model' && !missing.others, 'W6 a model is needed before trying other headers');
    for (const otherPlaces of [false, true]) {
      const controller = new AbortController();
      let closed;
      const paused = await listen((request, socket) => {
        closed = new Promise(resolve => socket.once('close', () => resolve(true)));
        controller.abort();
        return { hold: true };
      });
      const provider = base('paused', { baseUrl: paused.url + '/v1' });
      const cancelled = await call('POST', '/api/provider/test', { provider, single: true, otherPlaces }, controller.signal)
        .catch(error => error.name === 'AbortError');
      ok(cancelled === true && await Promise.race([closed, sleep(3000)]) && paused.seen.length === 1,
        'W6 cancellation closes the pending ' + (otherPlaces ? 'alternative header request' : 'model list request'));
    }
    await save([shown, two, five, six]); g6.seen.length = 0;
    const found = await test(await saved('w6'), { otherPlaces: true });
    ok(found?.ok === true && found.auth === 'api-key' && found.remembered === true && g6.seen.length === found.asked && found.asked <= 6, 'W6 another way is found at the same address (' + JSON.stringify(found) + ')');
    ok((await saved('w6')).connection.auth === 'api-key' && file().providers.find(row => row.id === 'w6').apiKey === KEY && (await test(await saved('w6')))?.ok === true, 'W6 it is kept with the service');
    const g6b = await listen(() => ({ status: 401, text: '{"error":"invalid key"}' })), nothing = await test(base('w6b', { baseUrl: g6b.url }), { otherPlaces: true });
    ok(nothing?.code === 'provider.test_no_place' && nothing.asked <= 6 && g6b.seen.length === nothing.asked, 'W6 when nothing works it stops after at most six questions (' + nothing?.asked + ')');

    // ── W7 ──
    const g7 = await listen(request => ({ status: 401, text: JSON.stringify({ error: 'invalid api key', got: request.own, at: request.line, more: 'x'.repeat(600) }) }));
    const w7 = await test(base('w7', { baseUrl: g7.url + '/v1?tenant=blue&sig=' + encodeURIComponent(PARAM), extraHeaders: { 'X-Department': HEAD } }));
    ok(w7?.code === 'provider.test_unauthorized' && w7.request.address === g7.url + '/v1/models?tenant=••••&sig=••••' && w7.request.headers.join() === 'content-type,authorization,X-Department' && w7.request.status === 401 && w7.request.method === 'GET', 'W7 the report names address, method, headers and status (' + JSON.stringify({ ...w7?.request, reply: '' }) + ')');
    ok(w7.request.reply.length <= 300 && w7.request.reply.includes('invalid api key') && clean(JSON.stringify(w7)), 'W7 and the first 300 characters of the reply, without a secret');
    // A gateway that answers with the address it was asked, in its own spelling: the test, a turn, and everything a turn leaves behind.
    for (const [how, spell, status = 404] of [['as it was sent', at => at], ['with small letters in the codes', at => at.replace(/%[0-9A-F]{2}/g, code => code.toLowerCase())], ['decoded', at => decodeURIComponent(at.replace(/\+/g, ' '))], ['as PHP writes JSON', at => at.replace(/\//g, '\\/')], ['in an error with status 200', at => at, 200]]) {
      const text = request => `"Route ${spell(request.line.split(' ')[1])} not found"`, g = await listen(request => ({ status, text: status === 200 ? `{"error":{"message":${text(request)}}}` : `{"message":${text(request)},"statusCode":404}` })), echo = base('w7e', { baseUrl: g.url + '/v1?' + SENT });
      const tested = JSON.stringify(await test(echo)); await save([shown, echo]); const said = await turn(echo);
      ok(tested.includes('not found') && clean(tested) && said.includes('not found') && clean(said), 'W7 the asked address comes back ' + how + ': neither the test nor the turn shows the parameter (' + [tested, said].map(text => (/sig=.{0,60}/.exec(text.split('api-version').at(-1)) || [''])[0]).join(' | ') + ')');
    }
    await save([shown, two, five, await saved('w6') || six]);
    const closed = await getFreePort(), w7b = await test(base('w7b', { baseUrl: 'http://127.0.0.1:' + closed })); ok(w7b?.code === 'provider.test_unreachable' && w7b.errorClass === 'network_down', 'W7 nobody there: ' + w7b?.code);

    // ── W8 ──
    const before = fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'), status = (await call('GET', '/api/status')).json.config.providers;
    const refused = await save([...status, base('bad', { baseUrl: 'https://x.example', extraHeaders: { 'X-A': '1', 'X-B': '部门' } })]);
    ok(refused.status === 400 && refused.json.error.code === 'provider.connection_invalid' && JSON.stringify(refused.json.error.params.problems) === JSON.stringify([{ field: 'extraHeaders', code: 'value_characters', line: 2 }]), 'W8 a header that HTTP does not allow is refused with its line (' + JSON.stringify(refused.json?.error) + ')');
    const moved = await save(status.map(row => (row.id === 'w1' ? { ...row, connection: { ...row.connection, auth: 'bearer' } } : row)));
    ok(moved.status === 409 && moved.json.error.code === 'config.masked_secret_vector_changed', 'W8 another place for a saved key asks for the key again');
    ok(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8') === before, 'W8 neither wrote anything');
    const logs = path.join(HOME, 'logs'), written = fs.existsSync(logs) ? fs.readdirSync(logs).map(name => { try { return fs.readFileSync(path.join(logs, name), 'utf8'); } catch { return ''; } }).join('\n') : '';
    ok(written.length > 0 && clean(written), 'W8 no value is in the logs');
    const kept = fs.readdirSync(HOME, { recursive: true, withFileTypes: true }).filter(one => one.isFile() && !/^config\b/.test(one.name)).map(one => path.join(one.parentPath, one.name)).filter(name => !path.relative(HOME, name).startsWith('config'));
    const showing = kept.filter(name => { try { return !clean(fs.readFileSync(name, 'utf8')); } catch { return false; } }).map(name => path.relative(HOME, name));
    ok(kept.some(name => name.endsWith('.messages.ndjson')) && showing.length === 0, 'W8 nor in any file beside the settings (' + kept.length + ' files; ' + showing.join(', ') + ')');

    // ── W9 ──
    const longSaved = base('w9', { baseUrl: g3.url + '/long?' + 'v=1', apiKey: LONG, connection: {} });
    ok((await save([await saved('w1'), await saved('w2'), longSaved])).status === 200, 'W9 a token of 3,000 characters is saved beside the others');
    const answersAll = async what => { for (const id of ['w1', 'w2', 'w9']) { const got = await test(await saved(id)); ok(got?.ok === true, `W9 ${what}: ${id} still answers (${JSON.stringify([got?.code, got?.error])})`); } };
    await answersAll('before');
    const older = (process.env.RUYI_OLD_APPS || '').split(';').filter(Boolean);
    for (const sealed of older.length && process.platform === 'win32' ? [false, true] : [false]) {
      if (sealed) { const on = await call('POST', '/api/privacy/encryption', { enabled: true }); ok(on.json?.encryption === true && !SECRETS.some(value => fs.readFileSync(path.join(HOME, 'config.json'), 'utf8').includes(value)), 'W9 keys are encrypted from here on (' + on.status + ' ' + on.text.slice(0, 120) + ')'); }
      for (const app of older.length ? older : ['']) {
        await stop();
        if (app) {
          await start(app); const there = (await call('GET', '/api/status')).json;
          ok((await call('POST', '/api/config', { locale: there.config.locale === 'en-US' ? 'zh-CN' : 'en-US', providers: there.config.providers })).status === 200, `W9 ${there.version || app} reads the settings and writes them back`); await stop();
        } else {
          const next = file(); for (const row of next.providers) { row.apiKey = row.apiKey.slice(0, 400); } next.locale = 'en-US'; fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(next));
        }
        await start(); await answersAll('after ' + (app ? path.basename(path.resolve(app, '../..')) : 'an older version') + (sealed ? ', encrypted' : ''));
      }
    }

    // ── W11 ──
    const g11 = await listen(request => (request.line === 'POST /v1/chat/completions HTTP/1.1' && same(request, request.line, ['content-type: application/json', 'authorization: Bearer ' + KEY]) ? answer(request) : { status: 401, text: '{}' })), keep = [await saved('w1'), await saved('w2'), await saved('w9')];
    for (const [what, before] of Object.entries({ 'no key': { auth: 'none' }, 'a secret parameter': { query: [{ name: 'sig', value: PARAM }] }, 'an address as it is': { exact: true } })) {
      // The page says that nothing is set, also for the same address. Somebody else who does not know the field gets nothing along to a new address.
      for (const [who, where, more] of [['the page', '', { connection: {} }], ['somebody who does not know the field', '/old', { connection: undefined }]]) {
        await save([...keep, base('again', { baseUrl: g11.url + where, connection: before })]);
        const fresh = base('again', { baseUrl: g11.url, extraHeaders: undefined, ...more }), put = await save([...keep, fresh]); g11.seen.length = 0; const said = put.status === 200 ? await turn(fresh) : '';
        ok(put.status === 200 && said.includes('公司服务答上话了') && g11.seen.every(row => row.line === 'POST /v1/chat/completions HTTP/1.1'), `W11 before: ${what}; added again by ${who}: the typed key goes out as for any new service (${put.status} ${JSON.stringify(g11.seen.map(row => [row.line, row.own.length]))})`);
      }
    }
    // ── W12 ──
    await save([...keep, base('dept', { label: 'Dept', baseUrl: g11.url, extraHeaders: { 'X-Dept': HEAD } })]);
    const dept = await saved('dept'), under = name => ({ ...dept, extraHeaders: { [name]: dept.extraHeaders['X-Dept'] } });
    const renamed = await save([...keep, under('X-Department')]), sentence = renamed.json?.error?.message || '';
    ok(renamed.status === 409 && sentence.includes('Dept') && sentence.includes('请求头 X-Department') && !sentence.includes('密钥') && clean(renamed.text), 'W12 a renamed header: the refusal names it (' + sentence + ')');
    ok((await save([...keep, under('x-dept')])).status === 200 && file().providers.find(row => row.id === 'dept').extraHeaders['x-dept'] === HEAD, 'W12 other letters only, X-Dept as x-dept, keep the value');
    await save(keep);

    // ── W10 The package of credentials (Windows): what it brings back is the whole connection ──
    if (process.platform === 'win32') {
      ok((await call('POST', '/api/privacy/encryption', { enabled: true })).json?.encryption === true && !SECRETS.some(value => fs.readFileSync(path.join(HOME, 'config.json'), 'utf8').includes(value)), 'W10 with encrypted keys no value stands in config.json, parameters included');
      const password = 'a long password for the package', packed = (await call('POST', '/api/privacy/backup/export', { password })).json;
      await save([]); ok(Object.keys(file().providerConnections || {}).length === 0, 'W10 deleted services take their rows along');
      const preview = (await call('POST', '/api/privacy/backup/preview', { backup: packed.backup, password })).json;
      ok((await call('POST', '/api/privacy/backup/import', { ticket: preview.ticket })).json?.ok === true, 'W10 the package is read in'); await answersAll('after export and import');
    }
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally { await stop(); for (const one of open) one.close(); try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* best effort */ } }
  t.done({ exit: true });
})();
