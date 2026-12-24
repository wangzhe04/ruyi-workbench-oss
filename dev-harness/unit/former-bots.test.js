'use strict';
// 3.3: the QQ and Feishu bots are gone (13w and its neighbours). What must hold:
//   - none of the 16 addresses does anything any more, and no tool, prompt or page module is left;
//   - what they left on the disk is not touched: the messages, the keys (13y still knows the form, for encrypted data);
//   - whoever had a bot is told where it lies, whoever had none is not (13 formerBots, page formerBotsEntry);
//   - an agent still may not read either file.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-former-bots-')), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
fs.mkdirSync(path.join(data, 'external-bots'), { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['formerBots', 'handleApi', 'authorizeRoute', 'ROUTE_AUTH', 'RUNTIME', 'TOOL_HANDLERS', 'guardFileToolPath', 'flushWorkbenchLogs']);
after(async () => { try { await s.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still in use */ } });
const STATE = path.join(data, 'external-bots', 'state-v1.json'), KEYS = path.join(data, 'external-bot-credentials.json');
const put = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
const json = value => JSON.parse(JSON.stringify(value));

test('who had a bot is told where everything lies; who had none is not', async () => {
  const said = async (state, keys) => { for (const file of [STATE, KEYS]) fs.rmSync(file, { force: true }); if (state !== undefined) put(STATE, state); if (keys !== undefined) put(KEYS, keys); return json(await s.formerBots()); };
  const connection = { id: 'a', platform: 'qq' };
  assert.equal(await said(), null, 'nothing there');
  assert.equal(await said({ schema: 7, connections: [], items: [] }), null, 'only looked at the settings once');
  const key = { binding: { connectionId: 'a', platform: 'qq' }, revision: 'r', cipher: 'c2VhbGVk', present: ['botSecret'] };
  assert.equal(await said(undefined, { schema: 1, records: [] }), null, 'an empty key file');
  assert.equal(await said(undefined, { schema: 1, records: [{ ...key, cipher: '', present: [] }] }), null, 'the keys were removed, only the record is left');
  assert.deepEqual(await said({ schema: 7, connections: [connection], items: [{ id: 1 }, { id: 2 }] }), { file: STATE, keys: false, connections: 1, messages: 2 });
  assert.deepEqual(await said({ schema: 7, connections: [], items: [{ id: 1 }] }, { schema: 1, records: [key] }), { file: STATE, keys: true, connections: 0, messages: 1 });
  // Encrypted or damaged: there was something, how much cannot be told.
  assert.deepEqual([await said({ sealed: 'x' }), await said('{ broken'), await said(undefined, { sealed: 'x' })], [{ file: STATE, keys: false }, { file: STATE, keys: false }, { file: '', keys: true }]);
});

test('all sixteen addresses are unknown now, with and without the token', async t => {
  s.RUNTIME.token = 't';
  const web = http.createServer((req, res) => { const refused = s.authorizeRoute(req, req.method, req.url.split('?')[0]); if (refused) { res.writeHead(403); return res.end(refused); } return s.handleApi(req, res, req.url.split('?')[0]); });
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve)); t.after(() => { web.closeAllConnections(); web.close(); });
  const ask = async (method, address, token) => { const r = await fetch(`http://127.0.0.1:${web.address().port}${address}`, { method, headers: { ...(token ? { 'x-wcw-token': token } : {}), 'content-type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}) }); return r.status; };
  const gone = ['GET connections', 'POST connections', 'GET setup', 'POST setup', 'POST credentials', 'POST discover', 'GET inbox', 'POST inbox/read', 'GET deliveries', 'POST deliveries/archive', 'POST deliveries/cancel', 'POST deliveries/retry', 'POST retention/preview', 'POST retention/commit', 'POST callback/qq?connectionId=a', 'POST callback/feishu?connectionId=a'];
  put(STATE, { schema: 7, connections: [{ id: 'a', platform: 'qq', enabled: true }], items: [] }); const before = fs.readFileSync(STATE);
  for (const token of ['t', '']) { const unknown = { GET: await ask('GET', '/api/no-such-thing', token), POST: await ask('POST', '/api/no-such-thing', token) };
    for (const row of gone) { const [method, name] = row.split(' '); assert.equal(await ask(method, '/api/external-bots/' + name, token), unknown[method], `${row} ${token ? 'with' : 'without'} token`); } }
  assert.deepEqual(fs.readFileSync(STATE), before);
  assert.deepEqual([s.ROUTE_AUTH.some(row => /external/.test(row.p + row.auth)), Object.keys(s.TOOL_HANDLERS).some(name => /bot/.test(name))], [false, false]);
});

test('an agent may still read neither the messages nor the keys', async () => {
  put(STATE, { connections: [], items: [{ text: 'private' }] }); put(KEYS, { schema: 1, records: [] });
  for (const file of [STATE, KEYS]) for (const write of [false, true]) { const got = await s.guardFileToolPath(file, { session: { id: 'x', cwd: data }, config: { permissionMode: 'bypass', workspaces: [{ path: data, read: true, write: true }] } }, { write, tool: 'file_read' }); assert.equal(got.ok, false, path.basename(file)); }
});

test('the sentence names only what there is, in both languages', async () => {
  const fs2 = require('node:fs'), vm = require('node:vm'), { constBlock, functionBlock } = require('../lib/source-slice'), app = path.resolve(__dirname, '../../ruyi-workbench/app/public');
  const page = fs2.readFileSync(path.join(app, 'js/provider-settings.js'), 'utf8');
  for (const lang of ['zh-CN', 'en-US']) {
    const catalog = JSON.parse(fs2.readFileSync(path.join(app, 'locales', lang + '.json'), 'utf8')), words = (key, params = {}) => { assert.ok(Object.hasOwn(catalog, key), key); return catalog[key].replace(/{{(\w+)}}/g, (m, name) => String(params[name])); };
    const say = bots => vm.runInNewContext([constBlock(page, 'FORMER_BOTS_READ'), functionBlock(page, 'formerBotsEntry'), 'formerBotsEntry(bots)'].join(';\n'), { bots, localStorage: { getItem: () => null }, t: words, tCount: (key, count) => words(key + (count === 1 ? '.one' : '.other'), { count }) });
    const N = 'startNotice.formerBots', all = say({ file: 'F', keys: true, connections: 2, messages: 3 });
    assert.equal(all.text, [words(N), words(N + 'Connections.other', { count: 2 }), words(N + 'Messages.other', { count: 3 }), words(N + 'File', { file: 'F' }), words(N + 'Keys')].join(' ')); assert.equal(all.next, words(N + 'Next'));
    assert.equal(say({ file: 'F', keys: false, connections: 1, messages: 0 }).text, [words(N), words(N + 'Connections.one', { count: 1 }), words(N + 'File', { file: 'F' })].join(' '), 'a prepared bot without messages');
    assert.ok(!/0/.test(say({ file: 'F', keys: false, connections: 0, messages: 7 }).text), 'the connection is deleted, the messages are kept');
    assert.equal(say({ file: 'F', keys: false }).text, [words(N), words(N + 'Plain'), words(N + 'File', { file: 'F' })].join(' '), 'encrypted or damaged: no number is made up');
    assert.equal(say({ file: '', keys: true }).text, [words(N), words(N + 'Keys')].join(' ')); assert.equal(say(null), null);
  }
});
