'use strict';
require('./lib/self-isolate-home.js');
// Stop must finish the turn while an in-flight native operation retains its lease and write tracker.
// Exercise the real provider loop. Gates stand in for slow I/O, never for the lease or receipt logic.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');

const t = createRunner('TURN STOP LEASES');
const { ok } = t;
async function until(label, ready) {
  const end = Date.now() + 20000;
  while (!ready()) {
    if (Date.now() >= end) throw new Error('timed out waiting for ' + label);
    await delay(10);
  }
}
async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-stop-leases-'));
  const cwd = path.join(root, 'work'), data = path.join(root, 'data');
  fs.mkdirSync(cwd); fs.mkdirSync(data);
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1' });
  const publish = Promise.withResolvers(), proceed = Promise.withResolvers();
  const reads = new Map(['left.txt', 'right.txt'].map(file => [file, Promise.withResolvers()]));
  const unhandled = [];
  process.on('unhandledRejection', error => unhandled.push(error));
  let writing = false, peerReady = false, peerResult, cancelledDispatches = 0;
  const entered = new Set();
  const fake = await startFakeProvider({ async handler(req) {
    const text = JSON.stringify(req.messages.filter(m => m.role === 'user'));
    const answer = req.messages.find(m => m.role === 'tool');
    if (answer) {
      if (text.includes('STALE-PEER')) peerResult = JSON.parse(answer.content);
      return textFrames('done');
    }
    if (text.includes('LATE-WRITE')) return toolCallFrames('file_write', { path: 'report.txt', content: 'first' }, 'first');
    if (text.includes('GROUP-CHANGED')) return toolCallFrames('powershell_run', { command: 'Get-Content report.txt' }, 'look');
    if (text.includes('STOP-AT-CHECK')) return toolCallFrames('file_write', { path: 'cancelled.txt', content: 'never' }, 'cancel');
    if (text.includes('STALE-PEER')) {
      peerReady = true;
      await proceed.promise;
      return toolCallFrames('file_write', { path: 'report.txt', content: 'stale' }, 'second');
    }
    if (text.includes('PARALLEL-READS')) return toolCallFrames([
      { name: 'file_read', args: { path: 'left.txt' }, id: 'left' },
      { name: 'tool_invoke_read', args: { name: 'file_read', arguments: { path: 'right.txt' } }, id: 'right' },
    ]);
    return textFrames('ok');
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
    configSchema: 14, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: cwd, folderNewsV1: false,   // the results are read as JSON here
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    semanticRetrievalV1: false, workDataEncryptionV1: false, schedulerEnabledV1: false, activeProvider: 'fake',
    providers: [{ id: 'fake', label: 'Fixture', type: 'openai-compat', baseUrl: fake.url, apiKey: 'fixture-key', model: 'test-model' }],
  }));
  const srv = loadServerInternals(['createSession', 'runSessionTurn', 'stopSession', 'resourceBlockers',
    'normalizeAgentResources', 'resourceLeases', 'sharedWorkspaceWrites', 'killAllMcpClients'], { withEval: true });
  const held = file => srv.resourceBlockers('peer', srv.normalizeAgentResources(['file:' + file], cwd)).length;
  async function start(message) {
    const { id } = await srv.createSession({ title: message, cwd });
    const turn = { id, events: [], finished: false };
    turn.done = srv.runSessionTurn({ sessionId: id, message, cwd, source: 'http', onEvent: e => turn.events.push(e) })
      .finally(() => { turn.finished = true; });
    return turn;
  }
  // Suspend publication between the native write and the real tracker.observe. Delay each parallel
  // invocation independently so that a late error and a late success have to release different leases.
  srv.__eval(`(hooks => {
    const change = withNativeFileChange, call = toolCall;
    withNativeFileChange = (ctx, name, paths, work) => change(ctx, name, paths, async () => {
      const result = await work();
      if (name === 'file_write' && result.ok) await hooks.beforeReceipt();
      return result;
    });
    toolCall = async (name, args, ctx) => {
      if (name === 'powershell_run') throw Error('Unexpected command dispatch');
      if (name === 'file_read') await hooks.beforeRead(args.path);
      if (name === 'file_write' && args.path === 'cancelled.txt') hooks.called();
      return call(name, args, ctx);
    };
  })`)({
    beforeReceipt() { writing = true; return publish.promise; },
    beforeRead(file) { entered.add(file); return reads.get(file)?.promise; },
    called() { cancelledDispatches++; },
  });
  try {
    const first = await start('LATE-WRITE');
    await until('first write', () => writing);
    srv.stopSession(first.id, 'stopped');
    await until('stop without waiting for the receipt', () => first.finished);
    await first.done;
    ok(first.events.some(e => e.type === 'result' && e.aborted) &&
      first.events.filter(e => e.type === 'tool_result' && e.id === 'first' && e.content?.aborted).length === 1,
      'a stopped write returns a single paired result before its receipt');
    ok(held('report.txt') === 1 && !held('other.txt'), 'only the destination is busy after Stop');
    const peer = await start('STALE-PEER');
    await until('peer turn joined', () => peerReady);
    publish.resolve();
    await until('write settled', () => !held('report.txt'));
    proceed.resolve();
    await peer.done;
    ok(peerResult?.code === 'workspace_file_changed' && fs.readFileSync(path.join(cwd, 'report.txt'), 'utf8') === 'first',
      'a turn started after Stop observes the late receipt and cannot overwrite it');
    ok(first.events.filter(e => e.type === 'tool_result' && e.id === 'first').length === 1, 'no late write result reaches the stopped turn');

    for (const file of reads.keys()) fs.writeFileSync(path.join(cwd, file), 'data');
    const parallel = await start('PARALLEL-READS');
    await until('parallel native and proxy reads', () => entered.size === 2);
    srv.stopSession(parallel.id, 'stopped');
    await until('parallel turn stopped', () => parallel.finished);
    await parallel.done;
    ok(held('left.txt') && held('right.txt'), 'both dispatched reads retain their shared leases against writers');
    reads.get('right.txt').reject(new Error('late read failed'));
    await until('late rejection released', () => !held('right.txt'));
    ok(held('left.txt') && !unhandled.length, 'late rejection releases only its own lease and is observed');
    reads.get('left.txt').resolve();
    await until('late read completed', () => !held('left.txt') && !srv.sharedWorkspaceWrites.joined.size);

    // Stop in the permission recheck immediately before the scheduled dispatch. No I/O has started.
    const { id } = await srv.createSession({ title: 'cancel at recheck', cwd });
    let checks = 0, stopped = false;
    await srv.runSessionTurn({ sessionId: id, message: 'STOP-AT-CHECK', cwd, source: 'scheduler', onEvent() {},
      requestMeta: { taskId: 'lease', runId: 'lease-run', occurrenceKey: 'lease@1' },
      executionAuthority: { assertCurrent() {}, async revalidate() {
        if (held('cancelled.txt') && ++checks === 2) stopped = srv.stopSession(id, 'stopped');
      } },
    });
    ok(stopped && !cancelledDispatches && !fs.existsSync(path.join(cwd, 'cancelled.txt')),
      'Stop inside the final permission check prevents the tool from starting');
    const member = await srv.createSession({ title: 'Group change', cwd }), events = [];
    ok(srv.__eval('ThreadWorkspace').join(member, 'shared'), 'the thread starts in a workspace group');
    const restore = srv.__eval(`(() => {
      const ask = askTurnFolder;
      askTurnFolder = async (cwd, config, owner) => {
        const result = await ask(cwd, config, owner);
        ThreadWorkspace.leave(owner.sessionId);
        return result;
      };
      return () => { askTurnFolder = ask; };
    })()`);
    try {
      await srv.runSessionTurn({ sessionId: member.id, message: 'GROUP-CHANGED', cwd, source: 'http', onEvent: e => events.push(e) });
      ok(events.some(e => e.type === 'assistant_delta' && /协作组.*变|group membership changed/i.test(e.text)),
        'the turn explains that workspace group membership changed');
      ok(events.some(e => e.type === 'tool_result' && e.id === 'look' && e.content?.code === 'workspace_file_busy'),
        'a command without a lease still waits for verified folder access');
    } finally { restore(); }
    ok(!srv.resourceLeases.size && !unhandled.length && !fake.errors.length, 'all leases and participants drain without late errors');
  } finally {
    publish.resolve(); proceed.resolve();
    for (const gate of reads.values()) gate.resolve();
    srv.killAllMcpClients();
    await fake.close();
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows handles may close later */ }
  }
}
main().catch(error => t.fail(error.stack || String(error))).finally(() => t.done({ exit: true }));
