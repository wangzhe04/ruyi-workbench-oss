'use strict';
// 2026-12-22:管家往一条「刚发起、还没登记」的线程递话时,等待循环在微任务里空转满 5 秒 —— 整个服务被卡住,标记摘不掉,最后还把话退回来
// (「还在排队」)。CPU 采样抓到的,rc.13 就有。这里钉两件:等的时候别的事照常处理;线程一空出来就递进去。
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-relay-spin-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const s = require('../lib/server-internals').loadServerInternals(['stewardRelayDeliver', 'stewardLaunchingTurns', 'makeId']);
after(() => { try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {} });

test('waiting for a thread that is just starting leaves the server responsive, and the message goes in', async () => {
  const sid = s.makeId('sess'); let ticks = 0, launched = 0;
  s.stewardLaunchingTurns.add(sid);
  const beat = setInterval(() => { ticks += 1; }, 20);
  setTimeout(() => s.stewardLaunchingTurns.delete(sid), 300);
  const from = Date.now(), result = await s.stewardRelayDeliver({ sessionId: sid, message: '附录加封面', launch: async () => { launched += 1; return {}; } });
  clearInterval(beat);
  assert.deepEqual([result.ok, result.channel, launched], [true, 'turn', 1], JSON.stringify(result));
  assert.ok(ticks >= 5, `别的事照常处理(${ticks} 次心跳)`);
  assert.ok(Date.now() - from < 3000, `空出来就递(${Date.now() - from} ms)`);
});
