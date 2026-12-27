'use strict';
// 165 point 100: one conversation with an empty head (a power cut, a copy of a sync program) made every search in all conversations fail.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-search-broken-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['handleApi', 'sendError', 'RUNTIME', 'createSession', 'sessionPath']);

test('100: the others are found, and the answer says that one was left out', async () => {
  const server = http.createServer((req, res) => { app.handleApi(req, res, req.url.split('?')[0]).catch(error => app.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); Object.assign(app.RUNTIME, { token: 't', host: '127.0.0.1', port: server.address().port });
  const find = async words => { const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/sessions/search?limit=10&q=${words}`, { headers: { 'x-wcw-token': 't' } }); return { status: answer.status, ...await answer.json() }; };
  try {
    const ids = []; for (let i = 0; i < 4; i++) ids.push((await app.createSession({ title: 'talk ' + i, cwd: root, messages: [{ role: 'user', content: 'the zebra number ' + i }] })).id);
    let all; for (let i = 0; i < 50 && all?.results?.length !== 4; i++) { all = await find('zebra'); await new Promise(done => setTimeout(done, 100)); } assert.equal(all.results?.length, 4);
    fs.writeFileSync(app.sessionPath(ids[1]), '');
    for (const words of ['zebra', 'talk']) {
      const found = await find(words); assert.equal(found.status, 200, JSON.stringify(found).slice(0, 300));
      assert.deepEqual(found.results.map(row => row.id).sort(), ids.filter(id => id !== ids[1]).sort(), words);
      assert.equal(found.coverage.complete, false, 'it does not claim to have read everything'); assert.equal(found.coverage.background.skippedSessions, 1);
    }
  } finally { server.closeAllConnections(); server.close(); }
});
