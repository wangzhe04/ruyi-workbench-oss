'use strict';
// 165 point 64: after one short fault of the main address every thread stayed on the backup address, also when that one refused everything.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-backup-')), clock = Date.now.bind(Date); let ahead = 0; Date.now = () => clock() + ahead; after(() => { Date.now = clock; });
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'runSessionTurn']);

test('64: a backup that refuses is given up for the main address, and after five minutes the main one is asked anyway', { timeout: 90000 }, async () => {
  const asked = [], says = { main: 200, backup: 200 };
  const serve = name => new Promise(done => { const server = http.createServer((req, res) => { req.resume(); asked.push(name); if (says[name] !== 200) { res.writeHead(says[name]); return res.end('{"error":{"message":"no such model"}}'); }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end('data: ' + JSON.stringify({ choices: [{ delta: { content: 'from ' + name }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n'); }); server.listen(0, '127.0.0.1', () => done(server)); });
  const [main, backup] = [await serve('main'), await serve('backup')], url = server => `http://127.0.0.1:${server.address().port}/v1`;
  try {
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false }, activeProvider: 'two',
      providers: [{ id: 'two', label: 'Two', type: 'openai-compat', baseUrl: url(main), extraBaseUrls: [url(backup)], apiKey: 'k', model: 'm' }] }));
    const session = await app.createSession({ title: 't', cwd: root, engineRoute: { engine: 'openai', providerId: 'two', model: 'm' } });
    const say = async () => { asked.length = 0; const turn = await app.runSessionTurn({ sessionId: session.id, message: 'hello', source: 'http', onEvent() {} }); return [turn.result.ok, ...new Set(asked)].join(); };
    assert.equal(await say(), 'true,main'); says.main = 502; assert.equal(await say(), 'true,main,backup');
    says.main = 200; assert.equal(await say(), 'true,backup', 'for a while it stays where it was served');
    says.backup = 404; assert.equal(await say(), 'true,backup,main', 'the backup knows no such model: back to the main address'); assert.equal(await say(), 'true,main');
    Object.assign(says, { main: 502, backup: 200 }); await say(); says.main = 200; ahead = 6 * 60000; assert.equal(await say(), 'true,main', 'after five minutes the main one gets its chance');
    says.main = 404; assert.equal(await say(), 'false,main', 'what the main address refuses is not asked elsewhere, as before');
  } finally { for (const server of [main, backup]) { server.closeAllConnections(); server.close(); } }
});
