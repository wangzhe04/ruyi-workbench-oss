'use strict';
// The page reads an Office preview through GET /api/file/office. A preview left open when its file is deleted or
// renamed must be answered 404 "the file is gone", not with an empty path that reads as a damaged document.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const { word } = require('../lib/office-preview-fixtures');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-office-route-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = root;
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 15, defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false } }));
const app = require('../lib/server-internals').loadServerInternals(['handleApi', 'sendError', 'RUNTIME', 'flushWorkbenchLogs']);
let server;
after(async () => {
  try { server?.closeAllConnections(); server?.close(); await app.flushWorkbenchLogs(); } catch { /* best effort */ }
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

test('a file deleted after its office preview opened is answered 404 as gone, not as an unreadable document', async () => {
  app.RUNTIME.token = 't';
  server = http.createServer((req, res) => { app.handleApi(req, res, req.url.split('?')[0]).catch(error => app.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  Object.assign(app.RUNTIME, { host: '127.0.0.1', port: server.address().port });
  const file = path.join(root, 'report.docx');
  fs.writeFileSync(file, word());
  const ask = async () => {
    const answer = await fetch('http://127.0.0.1:' + server.address().port + '/api/file/office?path=' + encodeURIComponent(file), { headers: { 'x-wcw-token': 't' } });
    return { status: answer.status, body: await answer.json() };
  };
  const opened = await ask();
  assert.equal(opened.status, 200, JSON.stringify(opened.body).slice(0, 200));
  assert.equal(opened.body.ok, true);
  assert.equal(opened.body.blocks[0].text, '季度报告');
  fs.rmSync(file);
  const gone = await ask();
  assert.equal(gone.status, 404, JSON.stringify(gone.body).slice(0, 200));
  assert.equal(gone.body.ok, false);
  assert.equal(gone.body.error.code, 'file.missing');
  assert.notEqual(gone.body.unavailable, true, 'a file that is gone is not reported as a document that could not be read');
});
