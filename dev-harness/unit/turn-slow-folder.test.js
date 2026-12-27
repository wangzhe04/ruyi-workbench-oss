'use strict';
// Full provider turn, with an in-process model and a local directory standing in for a disconnected drive.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-slow-folder-'));
const cwd = path.join(root, 'away');
fs.mkdirSync(cwd);
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.WCW_TEST_NO_NET_ANCHORS = '1';
const app = loadServerInternals(['createSession', 'runSessionTurn', 'loadSession', 'flushWorkbenchLogs'], { withEval: true });
after(async () => { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({
  configSchema: 13, defaultWorkspace: cwd, locale: 'en-US', stewardEnabledV1: true, stewardThreadBriefV1: false,
  autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false }, searchBackend: { type: 'none' },
  activeProvider: 'fixture', providers: [{ id: 'fixture', type: 'openai-compat', label: 'Fixture', model: 'fixture', baseUrl: 'http://127.0.0.1:1' }],
}));
app.__eval(`
  capabilitiesForSessionTurn = async () => null;
  collectBridgedToolsForTurn = async () => ({ tools: [], route: new Map() });
  providerFetch = async () => { throw Error('unexpected request'); };
  openAiStreamOnce = async ({ onEvent, body }) => {
    module.exports.lastBody = JSON.stringify(body);
    onEvent({ type: 'assistant_delta', text: 'First answer' });
    return { text: 'First answer', toolCalls: [], finishReason: 'stop' };
  };`);

test('a disconnected working folder costs one timeout and one line, then the model answers', async t => {
  const session = await app.createSession({ title: 'Slow folder', cwd });
  fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), 'FOLDER-NOTES-RETURNED');
  const below = at => String(at) === cwd || String(at).startsWith(cwd + path.sep);
  const sync = [], pending = [], events = [];
  const native = fs.realpathSync.native;
  t.mock.method(fs.realpathSync, 'native', (at, ...args) => {
    if (below(at)) sync.push(at);
    return native(at, ...args);
  });
  for (const name of ['realpath', 'stat', 'lstat', 'readdir', 'readFile']) {
    const read = fs.promises[name];
    t.mock.method(fs.promises, name, (at, ...args) => {
      if (!below(at)) return read(at, ...args);
      pending.push([name, path.relative(cwd, at)]);
      return new Promise(() => {});
    });
  }
  const turn = () => app.runSessionTurn({ sessionId: session.id, message: 'Hello', onEvent: event => events.push(event) });
  let timer;
  try {
    await Promise.race([turn(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('Still waiting for ' + JSON.stringify(pending))), 10000);
    })]);
  } finally { clearTimeout(timer); }
  const text = events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('');
  assert.match(text, /First answer/, JSON.stringify(events.filter(e => e.type === 'error')));
  assert.equal(text.split('\n').filter(line => /folder.*(respond|answer)/i.test(line)).length, 1, text);
  assert.deepEqual(sync, []);
  assert.ok(pending.length > 0 && pending.length < 4, 'leave room in the filesystem pool');
  assert.equal((await app.loadSession(session.id)).cwd, cwd);
  assert.doesNotMatch(app.__eval('module.exports.lastBody'), /FOLDER-NOTES-RETURNED/);
  t.mock.restoreAll();
  events.length = 0;
  await turn();
  assert.match(app.__eval('module.exports.lastBody'), /FOLDER-NOTES-RETURNED/);
  assert.ok(!events.some(e => e.type === 'assistant_delta' && /folder.*respond/i.test(e.text)));
});
