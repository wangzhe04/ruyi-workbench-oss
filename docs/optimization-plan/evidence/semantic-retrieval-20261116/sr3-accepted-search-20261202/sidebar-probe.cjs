'use strict';
// node sidebar-probe.cjs <repository> <extracted-package> <evidence-directory>
// Packaged server, packaged Gemma and a real Edge/Chrome document. CDP observes existing
// network traffic. Only keyboard/mouse input drives the application.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
if (process.argv.length !== 5) throw Error('Expected repository, extracted package and evidence directory');
const [repo, workbenchRoot, output] = process.argv.slice(2).map(p => path.resolve(p));
const harness = name => path.join(repo, 'dev-harness', 'lib', name);
require(harness('self-isolate-home.js'));
const { startBrowserFixture, request, sleep } = require(harness('browser-fixture.js'));
const { createRunner } = require(harness('harness.js'));
const runner = createRunner('SR3 PACKAGED SIDEBAR');
const target = 'sess_sr3_target';
const decoy = 'sess_sr3_decoy';
const query = 'powersell here string';
const original = '把 powershell 脚本里的多行字符串改成 here-string';
const rowSelector = '#railList li[data-session-id="' + target + '"]';
const receipt = { started: new Date().toISOString(), target, query, original, checks: {}, network: [], notices: [], sourceReads: [] };
let fixture;

function seed({ home, work }) {
  const dir = path.join(home, 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  // Sixteen subsequent messages put the first message above the default bottom viewport.
  const unrelated = '这次讨论印刷用纸。纸张按重量分类，明天下午再核对装订批次。';
  const messages = [original, ...Array.from({ length: 16 }, (_, i) => '记录 ' + i + '。' + unrelated.repeat(2))];
  for (const [id, title, contents, age] of [[target, '早期记录', messages, 240000], [decoy, '近期记录', ['整理这周的发票，按商店区分。'], 120000]]) {
    const stamp = new Date(Date.now() - age).toISOString();
    const header = { schemaVersion: 4, storageVersion: 2, id, missionId: id, kind: 'quick_ask', title, summary: '', cwd: work,
      pinned: false, createdAt: stamp, updatedAt: stamp, turnSeq: contents.length, messageCount: contents.length, providerHistoryCount: 0, mission: null };
    // Old sessions lack the intrinsic id field. The public reference must rebind the physical ordinal.
    const rows = contents.map((content, i) => JSON.stringify({
      role: i % 2 ? 'assistant' : 'user', content, messageId: id + '-m' + i, createdAt: stamp, turnSeq: i + 1,
    }));
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(header));
    fs.writeFileSync(path.join(dir, id + '.messages.ndjson'), rows.join('\n') + '\n');
    fs.writeFileSync(path.join(dir, id + '.provider.ndjson'), '');
  }
}

function check(key, value) {
  receipt.checks[key] = runner.ok(Boolean(value), key);
}

function expression(fn, arg) {
  return '(' + fn.toString() + ')(' + (arg === undefined ? '' : JSON.stringify(arg)) + ')';
}

async function click(selector) {
  const point = await fixture.evaluate(expression(sel => {
    const element = document.querySelector(sel);
    if (!element) return null;
    element.scrollIntoView({ block: 'nearest' });
    const r = element.getBoundingClientRect();
    return r.width && r.height ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  }, selector));
  if (!point) throw Error('Cannot click ' + selector);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await fixture.cdp.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
}

function observeNetwork() {
  const requests = new Map();
  const pending = new Set();
  fixture.cdp.on('Network.requestWillBeSent', event => {
    const url = new URL(event.request.url);
    const search = url.pathname === '/api/sessions/search' && url.searchParams.get('q') === query;
    if (!search && url.pathname !== '/api/sessions/' + target) return;
    const tokenPresent = Object.keys(event.request.headers).some(key => key.toLowerCase() === 'x-wcw-token');
    requests.set(event.requestId, { search, path: url.pathname + url.search, tokenPresent, method: event.request.method });
  });
  fixture.cdp.on('Network.responseReceived', event => {
    const item = requests.get(event.requestId);
    if (item) item.status = event.response.status;
  });
  fixture.cdp.on('Network.loadingFinished', event => {
    const item = requests.get(event.requestId);
    if (!item) return;
    requests.delete(event.requestId);
    const capture = fixture.cdp.send('Network.getResponseBody', { requestId: event.requestId }).then(body => {
      const data = JSON.parse(body.base64Encoded ? Buffer.from(body.body, 'base64').toString() : body.body);
      const { search, ...http } = item;
      if (search) {
        const { complete, indexedSessions, sessions } = data.coverage || {};
        const results = (data.results || []).map(row => {
          const reference = { ...row.reference };
          if (reference.session) reference.session = { id: reference.session.id };
          return { id: row.id, snippet: row.snippet, matchMode: row.matchMode, reference };
        });
        receipt.network.push({ ...http, ok: data.ok, coverage: { complete, indexedSessions, sessions }, semantic: data.semantic, results });
      } else {
        const session = data.session;
        const sourceIndex = session?.messages?.findIndex(m => m.content === original);
        receipt.sourceReads.push({ ...http, id: session?.id, sourceIndex, source: session?.messages?.[sourceIndex] });
      }
    }).catch(error => { receipt.networkError = String(error); }).finally(() => pending.delete(capture));
    pending.add(capture);
  });
  return pending;
}

function searchView(selector) {
  const status = document.getElementById('sessionSearchCoverage');
  const next = document.getElementById('sessionSearchContinue');
  const snippet = document.querySelector(selector + ' .rail-search-snippet');
  return { text: status.textContent, shown: !status.hidden, continueVisible: !next.hidden,
    row: snippet?.textContent || null, matchMode: snippet?.querySelector('[data-match-mode]')?.dataset.matchMode || null };
}

function messageView(content) {
  const box = document.querySelector('#messages');
  const rows = [...box.querySelectorAll('[data-message-key]')];
  const row = rows.find(r => r.innerText.includes(content));
  const bounds = box.getBoundingClientRect();
  const item = row?.getBoundingClientRect();
  return { rowKey: row?.dataset.messageKey, text: row?.innerText, rendered: Boolean(row), messageCount: rows.length,
    sourceInChatViewport: Boolean(item && item.top >= Math.max(bounds.top, 0) - 1 && item.bottom <= Math.min(bounds.bottom, innerHeight) + 1),
    chatTop: bounds.top, chatBottom: bounds.bottom, sourceTop: item?.top, sourceBottom: item?.bottom,
    scrollTop: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight };
}

function lastComplete() {
  return receipt.network.findLast(r => r.semantic?.status === 'ready' && r.semantic.coverage === 'complete');
}

async function run() {
  const files = ['app/server.js', 'runtime/node/node.exe', 'app/public/app.js', 'app/public/js/session-experience.js',
    'app/public/js/session-search-state.js', 'app/public/js/steward-board.js', 'app/public/js/turn-narrative.js',
    'app/public/locales/zh-CN.json', 'app/public/locales/en-US.json', 'resources/gemma2/portable-lock.json'];
  receipt.bindings = Object.fromEntries(files.map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(path.join(workbenchRoot, file))).digest('hex')]));
  fixture = await startBrowserFixture({
    workbenchRoot, prefix: 'ruyi-sr3-ui-', beforeServe: seed,
    ok: (ok, label) => { check(label, ok); if (!ok) throw Error(label); },
    evidenceObserver: { beforeStart: fx => { fixture = fx; }, child() {}, cleanup() {}, provider() {} },
    prepare: async fx => {
      const response = await request(fx.appPort, 'GET', '/api/sessions/search?q=sample');
      check('no-token-403', response?.status === 403);
    },
  });
  const pending = observeNetwork();
  await fixture.cdp.send('Network.enable');
  await fixture.setLens('classic');
  const selected = sid => expression(id => window.state.currentSession?.id === id, sid);
  if (!await fixture.waitForEval(selected(decoy), 120)) {
    await click('#railList li[data-session-id="' + decoy + '"] .steward-board-thread-title');
  }
  if (!await fixture.waitForEval(selected(decoy))) throw Error('Expected unrelated thread before the search');
  await sleep(800);
  await click('#sessionSearch');
  const focused = 'document.activeElement?.id === "sessionSearch"';
  if (!await fixture.evaluate(focused)) await fixture.key('k', { code: 'KeyK', keyCode: 75, modifiers: 2 });
  if (!await fixture.waitForEval(focused, 35)) throw Error('Search input did not receive focus');
  await fixture.cdp.send('Input.insertText', { text: query });
  if (!await fixture.waitForEval(expression(q => document.getElementById('sessionSearch').value === q, query), 40)) throw Error('Query not entered');
  const deadline = Date.now() + 180000;
  let view;
  do {
    view = await fixture.evaluate(expression(searchView, rowSelector));
    if (JSON.stringify(view) !== JSON.stringify(receipt.notices.at(-1))) receipt.notices.push(view);
    if (view.matchMode === 'both' && lastComplete()) break;
    if (view.continueVisible && !receipt.continued) {
      await click('#sessionSearchContinue');
      receipt.continued = true;
    }
    await sleep(100);
  } while (Date.now() < deadline);
  const finished = lastComplete();
  const hit = finished?.results.find(row => row.id === target);
  check('browser-authorized-search', receipt.network.length && receipt.network.every(r => r.status === 200 && r.tokenPresent));
  check('partial-receipt', receipt.network.some(r => r.semantic?.coverage === 'partial'));
  check('partial-ui', receipt.notices.some(n => n.shown && /正在加载本地语义模型|结果可能不全/.test(n.text)));
  check('complete-model-response', finished?.semantic?.admission?.policyId === 'embeddinggemma2-global-eligible-k1-cos070-window-v1' && Boolean(finished.semantic.modelFingerprint));
  check('correct-hit-with-original-snippet', hit?.snippet === original && hit?.matchMode === 'both');
  check('rendered-original', view.matchMode === 'both' && view.row.includes(original));
  fs.writeFileSync(path.join(output, 'result.png'), await fixture.screenshot());
  const readsBeforeClick = receipt.sourceReads.length;
  await click(rowSelector + ' .steward-board-thread-title');
  check('opened-correct-session', await fixture.waitForEval(selected(target)));
  await sleep(950);
  receipt.opened = await fixture.evaluate(expression(messageView, original));
  await Promise.allSettled([...pending]);
  const fresh = receipt.sourceReads.slice(readsBeforeClick).find(read => read.tokenPresent && read.status === 200 && read.id === target && read.sourceIndex === 0);
  check('read-correct-message', fresh?.source?.content === original && receipt.opened.rendered);
  const ref = hit?.reference;
  check('reference-matches-authorized-source', ref?.session?.id === target && ref.sessionId === target
    && ref.messageOrdinal === fresh?.sourceIndex && ref.source === 'content' && ref.coordinate === 'utf16'
    && ref.turnSeq === fresh?.source?.turnSeq && ref.messageIdBasis === 'physical-ordinal' && ref.messageId === 'legacy-ordinal:0'
    && Number.isInteger(ref.snippetStart) && Number.isInteger(ref.snippetEnd)
    && fresh?.source?.content.slice(ref.snippetStart, ref.snippetEnd) === hit.snippet);
  check('message-in-viewport-after-result-click', receipt.opened.sourceInChatViewport);
  fs.writeFileSync(path.join(output, 'opened.png'), await fixture.screenshot());
  receipt.browserExceptions = fixture.exceptions;
  check('browser-and-network-capture-clean', !receipt.networkError && fixture.exceptions.length === 0);
}

fs.mkdirSync(output, { recursive: true });
const file = path.join(output, 'receipt.json');
if (fs.existsSync(file)) throw Error('Choose a fresh evidence directory');
run().catch(error => {
  receipt.error = error.message;
  runner.fail(error.stack);
}).finally(async () => {
  try {
    if (fixture) await fixture.close();
  } catch (error) { runner.fail(String(error)); }
  receipt.ended = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(receipt, null, 2) + '\n');
  runner.done();
});
