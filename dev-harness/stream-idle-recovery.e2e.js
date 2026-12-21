'use strict';
// Exercise the actual stream reader and watchdog against a local event stream
// that sends data continuously without generating a single token.
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const t = createRunner('STREAM IDLE RECOVERY');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-stream-idle-'));
Object.assign(process.env, { RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home,
  RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1', WCW_TURN_IDLE_MS: '1200' });
const srv = require('../ruyi-workbench/app/server.js');
(async () => {
  let stall = true, heartbeats = 0;
  const fake = await startFakeProvider({ handler: async ctx => {
    if (!stall) return textFrames('recovered answer');
    ctx.open();
    while (heartbeats < 36 && !ctx.res.destroyed) {
      ctx.res.write(':ping\n\n');
      ctx.sse({ choices: [{ delta: { content: '' } }] });
      heartbeats++;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    ctx.end();
  } });
  try {
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 13, permissionMode: 'bypass',
      defaultWorkspace: home, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false }, activeProvider: 'p',
      providers: [{ id: 'p', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }] }));
    const { id: sessionId } = await srv.createSession({ title: 'watchdog', cwd: home });
    const events = [];
    const turn = message => srv.runSessionTurn({ sessionId, message, cwd: home, onEvent: e => events.push(e) });
    const first = await turn('wait for the source');
    t.ok(heartbeats > 1 && heartbeats < 36, 'idle watchdog interrupted continuing empty frames: ' + heartbeats);
    t.ok(first?.errorClass === 'idle_timeout' || events.some(e => e.errorClass === 'idle_timeout'),
      'provider stall classified as idle timeout');
    stall = false;
    await turn('continue in this session');
    const saved = await srv.loadSession(sessionId);
    t.ok(saved.messages.some(m => m.role === 'assistant' && JSON.stringify(m).includes('recovered answer')),
      'the next turn in the same session completed and persisted');
  } catch (error) { t.fail(String(error.stack || error)); }
  finally {
    await fake.close();
    if (path.dirname(home) !== path.resolve(os.tmpdir()) || !path.basename(home).startsWith('ruyi-stream-idle-')) throw Error('unexpected temp path');
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
  t.done({ exit: true });
})().catch(error => { console.error(error); process.exit(1); });
