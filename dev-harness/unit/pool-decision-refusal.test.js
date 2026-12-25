'use strict';
// The approve button of a crew. When the decision is refused, /api/agent-runs/:id used to pass on only the server's English
// sentence ("run is stopping"), without the code that says which refusal it is, so the Chinese page showed it as it was.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pool-refusal-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['handleApi', 'RUNTIME', 'createSession', 'registerIntervention', 'activeAgentRuns', 'readInterventions', 'flushWorkbenchLogs']);
after(async () => { try { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* still in use */ } });

const pub = path.join(__dirname, '../../ruyi-workbench/app/public');
const esm = rel => import('data:text/javascript;base64,' + fs.readFileSync(path.join(pub, rel)).toString('base64'));
// The page's own way from a reply to the words of the toast.
async function toast(locale, body) {
  const { createApiErrorPresenter } = await esm('js/api-error-i18n.js'), net = await esm('js/net.js');
  const catalog = JSON.parse(fs.readFileSync(path.join(pub, 'locales', locale + '.json'), 'utf8'));
  const t = (key, params = {}) => String(catalog[key] ?? '[' + key + ']').replace(/{{\s*([\w.-]+)\s*}}/g, (m, k) => (params[k] == null ? m : String(params[k])));
  return createApiErrorPresenter({ t, apiErrorInfo: net.apiErrorInfo, rawApiErrText: net.apiErrText, privacyFailure: () => null })(new Error(JSON.stringify(body)));
}

test('a refused approval says why in the language of the page', async t => {
  app.RUNTIME.token = 't';
  const web = http.createServer((req, res) => app.handleApi(req, res, req.url.split('?')[0]));
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve)); t.after(() => { web.closeAllConnections(); web.close(); });
  const session = await app.createSession({ title: 'Crew', cwd: root });
  const CASES = [
    // [name, the live run, the code]
    ['the crew is stopping', { stopRequested: true }, {}, 'intervention.run_stopping'],
    ['the crew takes no proposed tasks', {}, { poolPolicy: 'off' }, 'intervention.pool_off'],
  ];
  for (const [index, [name, live, run, code]] of CASES.entries()) {
    const runId = 'run-' + index, poolId = 'pool-' + index;
    app.activeAgentRuns.set(runId, { ...live, ctrl: new AbortController(), run: { id: runId, sessionId: session.id, status: 'running', nodes: [], taskPool: [{ id: poolId, status: 'proposed', task: 'one more thing', proposedBy: '' }], ...run } });
    app.registerIntervention(session.id, 'pool', poolId, { runId, proposedBy: '', task: 'one more thing' });
    for (let i = 0; i < 100 && !(await app.readInterventions(session.id)).some(iv => iv.id === poolId); i++) await new Promise(r => setTimeout(r, 50));
    const reply = await fetch(`http://127.0.0.1:${web.address().port}/api/agent-runs/${runId}`, { method: 'POST', headers: { 'x-wcw-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: session.id, action: 'pool_approve', poolId }) });
    const body = await reply.json();
    app.activeAgentRuns.delete(runId);
    assert.equal(reply.status, 409, name);
    assert.equal(body.error?.code, code, `${name}: ${JSON.stringify(body)}`);
    const zh = await toast('zh-CN', body), en = await toast('en-US', body);
    assert.ok(/[一-鿿]/.test(zh) && !/[A-Za-z]{3}/.test(zh), `${name}, Chinese page: ${zh}`);
    assert.ok(!/[一-鿿]|\[error\./.test(en) && en !== body.error.message, `${name}, English page: ${en}`);
  }
});

test('every refusal the button can meet has its own sentence in both languages', async () => {
  const { apiErrorCopyKey } = await esm('js/api-error-i18n.js');
  for (const reason of ['run_stopping', 'run_state_changed', 'pool_item_unavailable', 'already_terminal', 'not_pending', 'persist_failed', 'pool_off', 'turn_budget_exhausted', 'turn_budget_unavailable', 'execution_failed']) {
    const key = apiErrorCopyKey('intervention.' + reason);
    assert.ok(key, reason);
    for (const locale of ['zh-CN', 'en-US']) assert.ok(JSON.parse(fs.readFileSync(path.join(pub, 'locales', locale + '.json'), 'utf8'))[key], `${locale} ${reason}`);
  }
});
