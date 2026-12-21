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
  RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1', WCW_TURN_IDLE_MS: '1200', WCW_STREAM_HEARTBEAT_MS: '8000' });
const srv = require('../ruyi-workbench/app/server.js');
(async () => {
  let mode = 'queue', heartbeats = 0;
  const fake = await startFakeProvider({ handler: async ctx => {
    if (mode === 'answer') return textFrames('recovered answer');
    ctx.open();
    heartbeats = 0;
    if (mode === 'half') ctx.sse({ choices: [{ delta: { content: 'half an answer' } }] });
    while (heartbeats < (mode === 'queue' ? 28 : 72) && !ctx.res.destroyed) {
      ctx.res.write(':ping\n\n');
      ctx.sse({ choices: [{ delta: { content: '' } }] });
      heartbeats++;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (mode === 'queue' && !ctx.res.destroyed) ctx.sse({ choices: [{ delta: { content: 'late answer' }, finish_reason: 'stop' }] });
    ctx.end();
  } });
  try {
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 13, permissionMode: 'bypass',
      defaultWorkspace: home, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false }, activeProvider: 'p',
      providers: [{ id: 'p', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }] }));
    const { id: sessionId } = await srv.createSession({ title: 'watchdog', cwd: home });
    const events = [];
    const turn = message => srv.runSessionTurn({ sessionId, message, cwd: home, onEvent: e => events.push(e) });
    // The watchdog looks every 5 s, the queue answers after about 7 s.
    const queued = await turn('wait in the queue');
    t.ok(heartbeats === 28 && queued?.ok !== false && !events.some(e => e.errorClass === 'idle_timeout')
      && JSON.stringify(await srv.loadSession(sessionId)).includes('late answer'), 'heartbeats keep a queued request alive until its first output');
    mode = 'half';
    const begun = Date.now();
    await turn('stop halfway');
    t.ok(heartbeats < 32 && Date.now() - begun < 8000 && events.some(e => e.errorClass === 'idle_timeout'),
      'heartbeats after the first output do not extend the turn: ' + heartbeats);
    events.length = 0; mode = 'stall';
    const first = await turn('wait for the source');
    t.ok(heartbeats > 1 && heartbeats < 72, 'idle watchdog interrupted continuing empty frames: ' + heartbeats);
    t.ok(first?.errorClass === 'idle_timeout' || events.some(e => e.errorClass === 'idle_timeout'),
      'provider stall classified as idle timeout');
    mode = 'answer';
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
