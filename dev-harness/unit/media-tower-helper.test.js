'use strict';
// 3.1 发布前复核(a0541aa9 媒体生成复核 #4 / #9):Tower Web 助手 RuyiTower.exe 的两条边界。真 server.js(loadServerInternals),
// 零外网、零真 exe:助手缺失用一个空目录当 externalRoot(真 spawn 得 ENOENT),其余场景把 child_process.spawn 换成内存假进程。
//   [Q] 自动提交名额(autoLimit):助手根本没收到 web.submit(exe 缺失 / 另一个 Tower 窗口占着)时这一次没发出去 —— 名额退回,
//       重试不该被报成「重复 / 超额,别再发」,提示要说清「没有发出任务」;助手已经收到 web.submit 之后的失败仍按「不确定」不退。
//   [B] 窗口占用:助手进程已退出、但孙进程(WebView2)继承了 stdout 使 'close' 迟迟不来时,后续任务不能永远报「另一个 Tower 窗口在运行」。
// testPlatform:'win32' 只替换 server.js 模块内看到的 process.platform(Linux CI 上也走到 spawn 那一步),真进程对象不动。
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test 本文件 → [Q] 第二次得 media.auto_duplicate,[B] 第二次得 web_busy。
require('../lib/self-isolate-home.js');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const cp = require('node:child_process');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tower-helper-'));
const data = path.join(root, 'data'), noHelper = path.join(root, 'no-helper');
for (const dir of [data, noHelper]) fs.mkdirSync(dir, { recursive: true });
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = data;
after(() => fs.rmSync(root, { recursive: true, force: true }));

const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['MediaGeneration'], { withEval: true, testPlatform: 'win32' });
app.__eval('externalRoot = () => ' + JSON.stringify(noHelper));

const model = 'gemini-nano-banana-2.1';
const towerBase = 'https://tower-ai.yottastudios.com/zi/proxy/v1';
function deps(turn, extra = {}) {
  return {
    provider: { id: 'tower', baseUrl: towerBase }, model, protocol: 'tower-web', base: towerBase, signal: null,
    assertAllowed() {}, getAsset: async () => { throw new Error('no download expected'); }, save: async () => { throw new Error('no save expected'); },
    autoLimit: 1, turn, initialRoute: { providerId: 'tower', model, protocol: 'tower-web', autoLimit: 1 }, ...extra,
  };
}
const submit = (turn, prompt, extra) => app.MediaGeneration.generate({ kind: 'image', dest: 'ref.png', prompt }, deps(turn, extra));

// In-memory helper process. reply(packet) returns the JSON line the helper would print, or undefined to stay silent.
// keepStdout:true models a WebView2 grandchild that inherited stdout: the helper exits but 'close' never comes.
function fakeHelper({ reply, keepStdout = false }) {
  const child = new EventEmitter();
  child.pid = 4242; child.exitCode = null; child.signalCode = null;
  child.stdin = new PassThrough(); child.stdout = new PassThrough();
  const exit = () => {
    if (child.exitCode != null) return;
    child.exitCode = 0;
    child.emit('exit', 0, null);
    if (!keepStdout) setImmediate(() => child.emit('close', 0, null));
  };
  child.kill = exit;
  let buffer = '';
  child.stdin.on('data', chunk => {
    buffer += chunk;
    for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
      const packet = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      const line = reply(packet);
      if (line !== undefined) child.stdout.write(JSON.stringify(line) + '\n');
    }
  });
  child.stdin.on('finish', exit);
  return child;
}
async function withSpawn(factory, body) {
  const real = cp.spawn, spawned = [];
  cp.spawn = (...args) => { spawned.push(args); return factory(); };
  try { return await body(spawned); } finally { cp.spawn = real; }
}

test('[Q] 助手缺失(真 spawn 得 ENOENT):没有发出任务,自动名额退回,重试不被报成重复 / 超额', async () => {
  const turn = { id: 'turn-missing', turnSeq: 1 };
  const first = await submit(turn, 'red cube');
  assert.equal(first.code, 'media.web_unavailable', JSON.stringify(first));
  const retry = await submit(turn, 'red cube');
  assert.equal(retry.code, 'media.web_unavailable', '同一提示词重试:助手仍缺失,如实报不可用,而不是 auto_duplicate ' + JSON.stringify(retry));
  const other = await submit(turn, 'blue cube');
  assert.equal(other.code, 'media.web_unavailable', 'autoLimit 1 的另一条提示词:名额没被白占,而不是 auto_limit ' + JSON.stringify(other));
  for (const result of [first, retry, other]) {
    assert.match(result.hint, /No job was sent/);
    assert.doesNotMatch(result.hint, /Do not resubmit|Check the drawing topic/);
  }
});

test('[Q] 助手已收到 web.submit 之后的失败是「不确定」:名额不退,重试仍拒', async () => {
  const turn = { id: 'turn-ambiguous', turnSeq: 1 };
  await withSpawn(() => fakeHelper({ reply: packet => packet.op === 'web.submit' ? { status: 502, step: 'submitted', data: null } : undefined }), async spawned => {
    const first = await submit(turn, 'green cube');
    assert.equal(first.code, 'media.web_unavailable', JSON.stringify(first));
    assert.doesNotMatch(first.hint, /No job was sent/, '已经交给助手的提交不能说「没有发出」');
    const retry = await submit(turn, 'green cube');
    assert.equal(retry.code, 'media.auto_duplicate', JSON.stringify(retry));
    assert.equal(spawned.length, 1, '重试没有再起助手');
  });
});

test('[Q] 另一个 Tower 窗口占着:这一次没发出去,名额退回;占着的那一单名额照旧', async () => {
  const busyTurn = { id: 'turn-holder', turnSeq: 1 }, turn = { id: 'turn-busy', turnSeq: 1 };
  const ac = new AbortController();
  await withSpawn(() => fakeHelper({ reply: () => undefined }), async spawned => {
    const holding = submit(busyTurn, 'long job', { signal: ac.signal });
    try {
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(spawned.length, 1, '第一单已经起了助手');
      const busy = await submit(turn, 'yellow cube');
      assert.equal(busy.code, 'media.web_unavailable', JSON.stringify(busy));
      assert.match(busy.hint, /Another Tower window is running.*No job was sent/);
      const again = await submit(turn, 'yellow cube');
      assert.match(again.hint || '', /Another Tower window/, '重试仍按「窗口占用」如实报,不是 auto_duplicate ' + JSON.stringify(again));
    } finally {
      // Stop the silent first job even when an assertion fails, so its submit timer cannot keep the run alive.
      ac.abort();
      await holding;
    }
    assert.equal((await submit(busyTurn, 'long job')).code, 'media.auto_duplicate', '已交给助手的那一单不退名额');
    assert.equal(spawned.length, 1);
  });
});

test('[B] 助手退出但孙进程继承 stdout(close 不来):exit 即释放窗口占用,下一单照常起', async () => {
  const batches = { status: 200, data: [{ model: model + ':image', generations: [{ id: 'gen1', task: { status: 'error' } }] }] };
  await withSpawn(() => fakeHelper({ keepStdout: true, reply: packet => packet.op === 'generationBatch.getGenerationBatches' ? batches : undefined }), async spawned => {
    const resume = () => app.MediaGeneration.generate({ kind: 'image', dest: 'ref.png', taskId: 'gt_topic~gen1' }, deps(null, { autoLimit: undefined }));
    const first = await resume();
    assert.equal(first.code, 'media.task_failed', JSON.stringify(first));
    const second = await resume();
    assert.equal(second.code, 'media.task_failed', '第二单不能报 web_busy ' + JSON.stringify(second));
    assert.equal(spawned.length, 2);
  });
});
