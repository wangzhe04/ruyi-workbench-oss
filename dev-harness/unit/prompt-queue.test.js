#!/usr/bin/env node
'use strict';

// 135（用户 2026-09-23「多个提问/权限弹窗依次排序、最小化到右下角、显示等待时长」）：
// js/prompt-queue.js 的排队语义。纯函数部分直接断真值表；队列本体用假 openItem + 一个【不露小窗】的视角
// （零 DOM），只看「弹了谁、没弹谁、谁出了队」。2026-09-24 起管家视角也露小窗（用户要求），所以这里的
// 「不渲染」视角从 'steward' 换成一个两壳之外的名字 —— 断言一条没动，换的只是夹具的前提。
//
// 钉住的六件事（每一条都对应修前的一处真毛病或一条拍板）：
//   ① 同时来两条：只弹一个，第二条排队 —— 修前第二条提问会把第一条 __cancel 掉；
//   ② 同一个 id 再来一次（事件重放 / 对账）不重弹；已决过的 id 永远不复活；
//   ③ 答完 / 决定完一条（done）自动轮到下一条；
//   ④ 「稍后处理」（minimize）之后不再自动弹，直到队列清空；
//   ⑤ 排序：先来先答，剩余 <30 s 的按截止时刻置顶，已过期的不插队；
//   ⑥ 「都允许」只给只读/编辑档、同一工具 ≥2 条；执行档永远逐条按。

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MODULE_PATH = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', 'prompt-queue.js');
let modulePromise;
const load = () => (modulePromise ||= import(pathToFileURL(MODULE_PATH).href));

function fakeDoc() {
  return {
    hidden: false,
    addEventListener() {},
    querySelectorAll() { return []; },
    body: { classList: { add() {}, remove() {} }, style: { getPropertyValue() { return ''; }, setProperty() {}, removeProperty() {} } },
  };
}

// 每条用例结束把队列清空:队列有条目时 1 s 的计时器常驻,不清空 node --test 就退不出去。
const liveQueues = [];
afterEach(() => { for (const q of liveQueues.splice(0)) for (const item of q.list()) q.settle(item.id); });

function makeQueue(mod, clock) {
  const opened = [];
  const handles = new Map();
  const queue = mod.createPromptQueue({
    api: null,                       // 不对账
    t: key => key,
    el: () => { throw new Error('这个视角下不该渲染小窗'); },
    shellMode: () => 'no-dock',
    now: () => clock.now,
    doc: fakeDoc,
    openItem: (item, ctx) => {
      opened.push(item.id);
      const handle = { closed: false, ctx, close() { this.closed = true; } };
      handles.set(item.id, handle);
      return handle;
    },
    allowToolForThread: async () => {},
  });
  liveQueues.push(queue);
  return { queue, opened, handles };
}

const perm = (id, sessionId, extra = {}) => ({ id, type: 'permission', sessionId, payload: { requestId: id, toolName: 'file_write', tier: 'edit' }, ...extra });

it('the new look waits for every page before removing a prompt missing from the first page', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let now = 0, fail = false, degraded = false;
  const api = async url => {
    if (degraded) return { pending: [{ id: 'other', type: 'permission', sessionId: 's' }], index: { degraded: { active: true } } };
    if (!url.includes('cursor=second')) return { pending: [], nextCursor: 'second' };
    if (fail) throw new Error('incomplete');
    return { pending: [{ id: 'late', type: 'question', sessionId: 's', questions: [{ question: 'Ready?' }] }] };
  };
  const queue = createPromptQueue({ api, doc: fakeDoc, now: () => now, seats: { on: () => true, paint() {}, viewing: () => [] } });
  await queue.reconcile(); assert.ok(queue.has('late'));
  now += 10000; fail = true; await queue.reconcile();
  assert.ok(queue.has('late') && !queue.isSettled('late'));
  degraded = true; await queue.reconcile();
  assert.ok(queue.has('other') && queue.has('late'), 'an incomplete index can add a request but cannot close one');
});

it('a complete read retires visit entries answered before the queue saw them', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let degraded = true, finish;
  const api = async url => url.includes('cursor=last') ? new Promise(resolve => { finish = resolve; })
    : { pending: [], index: { degraded: { active: degraded } }, nextCursor: 'last' };
  const seats = { on: () => true, paint() {}, viewing: () => [], reported: () => ['answered', 'plan', 'late'] };
  const queue = createPromptQueue({ api, doc: fakeDoc, seats });
  const last = { pending: [{ id: 'plan', type: 'plan', sessionId: 's' }] };
  let reading = queue.reconcile();
  await Promise.resolve(); finish(last); await reading;
  assert.ok(!queue.isSettled('answered'));
  degraded = false; reading = queue.reconcile(); await Promise.resolve();
  queue.offer(perm('late', 's'));
  finish(last); await reading;
  assert.ok(queue.isSettled('answered'));
  assert.ok(!queue.isSettled('plan'));
  assert.ok(queue.has('late'));
});

it('undeliverable requests leave both the report and the live queue after a complete read', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const pending = ['question', 'permission', 'plan'].map(type => ({ id: type, sessionId: 's', type, deliverable: false }));
  const seats = { on: () => true, paint() {}, viewing: () => [], reported: () => ['question', 'plan', 'late'] };
  let active = true;
  const queue = createPromptQueue({ api: async () => ({ pending, index: { degraded: { active } } }), seats, doc: fakeDoc });
  queue.offer(perm('permission', 's'));
  await queue.reconcile();
  assert.ok(queue.has('permission') && !queue.isSettled('question'));
  active = false;
  const reading = queue.reconcile();
  queue.offer(perm('late', 's'));
  pending.push({ id: 'late', sessionId: 's', type: 'permission', deliverable: false });
  await reading;
  for (const id of ['question', 'permission', 'plan']) assert.ok(queue.isSettled(id), id);
  assert.deepEqual(queue.list().map(item => item.id), ['late'], 'an older read cannot retire a new live prompt');
});

it('a slow final page cannot settle a live question offered during reconciliation', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let now = 1000, finish;
  const api = async url => url.includes('cursor=last') ? new Promise(resolve => { finish = resolve; }) : { pending: [], nextCursor: 'last' };
  const queue = createPromptQueue({ api, doc: fakeDoc, now: () => now, seats: { on: () => true, paint() {}, viewing: () => [] } });
  queue.offer(perm('old', 's', { deadlineAt: 60000 }));
  now += 10000;
  const reading = queue.reconcile();
  await Promise.resolve();
  queue.offer({ id: 'live', type: 'question', sessionId: 's', deadlineAt: 60000, payload: { questions: [{ question: 'Ready?' }] } });
  now += 10000; finish({ pending: [] }); await reading;
  assert.ok(queue.isSettled('old'));
  assert.ok(queue.has('live') && !queue.isSettled('live'));
});

it('reconciliation fills a missing CLI display target even without an overwrite list', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const input = { from: 'report.txt', to: 'final.txt' }, displayTarget = { name: 'file_move', input };
  const iv = { id: 'move', sessionId: 's', type: 'permission', toolName: 'mcp__ruyi__file_move', input };
  const queue = createPromptQueue({ api: async () => ({ pending: [{ ...iv, displayTarget }] }), doc: fakeDoc,
    seats: { on: () => true, paint() {}, viewing: () => [] } });
  queue.offer({ ...iv, payload: { toolName: iv.toolName, input } });
  await queue.reconcile();
  assert.deepEqual(queue.list()[0].payload.displayTarget, displayTarget);
  queue.settle(iv.id);
});

it('two windows fill missing file facts once and drop a settled request even on replay', async context => {
  const { createPromptQueue } = await load();
  context.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const fileImpact = { kind: 'delete', paths: ['a.pdf', 'b.pdf'], bytes: 10, partial: false };
  const iv = { id: 'files', sessionId: 's', type: 'permission', toolName: 'file_delete', input: { paths: fileImpact.paths } };
  let now = 1000, pending = [iv];
  const open = () => createPromptQueue({ api: async () => ({ pending }), doc: fakeDoc, now: () => now,
    seats: { on: () => true, paint() {}, viewing: () => [] } });
  const a = open(), b = open();
  await a.reconcile(); await b.reconcile();
  const event = { ...iv, payload: { toolName: iv.toolName, input: iv.input, fileImpact } };
  a.offer(event);
  pending = [{ ...iv, fileImpact }];
  await b.reconcile();
  for (const queue of [a, b]) {
    queue.offer({ ...event, payload: { fileImpact: { paths: [] } } });
    assert.deepEqual(queue.list()[0].payload.fileImpact, fileImpact);
  }
  a.settle(iv.id);
  pending = []; now += 10000; await b.reconcile();
  for (const queue of [a, b]) {
    queue.offer(event);
    assert.ok(queue.isSettled(iv.id) && !queue.has(iv.id));
  }
});

describe('prompt-queue 纯函数', () => {
  it('formatDuration: m:ss 与 h:mm:ss', async () => {
    const { formatDuration } = await load();
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(65_000), '1:05');
    assert.equal(formatDuration(3_725_000), '1:02:05');
    assert.equal(formatDuration(-5), '0:00');
  });

  it('⑤ orderQueue: 先来先答;剩 <30 s 的按截止时刻置顶;已过期不插队', async () => {
    const { orderQueue } = await load();
    const now = 1_000_000;
    const items = [
      { id: 'old', requestedAt: 1, deadlineAt: now + 100_000 },
      { id: 'urgentLate', requestedAt: 5, deadlineAt: now + 20_000 },
      { id: 'urgentSoon', requestedAt: 9, deadlineAt: now + 5_000 },
      { id: 'expired', requestedAt: 2, deadlineAt: now - 1 },
      { id: 'noDeadline', requestedAt: 3, deadlineAt: 0 },
    ];
    assert.deepEqual(orderQueue(items, now).map(i => i.id), ['urgentSoon', 'urgentLate', 'old', 'expired', 'noDeadline']);
  });

  it('groupQueue: 组的次序跟着组内最靠前那一条', async () => {
    const { groupQueue } = await load();
    const groups = groupQueue([{ id: 1, sessionId: 'b' }, { id: 2, sessionId: 'a' }, { id: 3, sessionId: 'b' }]);
    assert.deepEqual(groups.map(g => [g.sessionId, g.rows.map(r => r.id)]), [['b', [1, 3]], ['a', [2]]]);
  });

  it('⑥b 网址带着大段数据的联网请求逐条按,不进「都允许」', async () => {
    const { bulkAllowCandidates } = await load(), ask = (id, carriesData) => ({ id, type: 'permission', payload: { toolName: 'web_fetch', tier: 'read', ...(carriesData ? { carriesData } : {}) } });
    assert.deepEqual(bulkAllowCandidates([ask('a', true), ask('b', true), ask('c')]), []);
    assert.deepEqual(bulkAllowCandidates([ask('a', true), ask('b'), ask('c')]).map(x => x.items.map(i => i.id)), [['b', 'c']]);
  });

  it('⑥ bulkAllowCandidates: 只读/编辑档、同一工具 ≥2 条;执行档与提问不算', async () => {
    const { bulkAllowCandidates } = await load();
    const rows = [
      perm('p1', 's'), perm('p2', 's'),
      { id: 'x1', type: 'permission', payload: { toolName: 'powershell_run', tier: 'exec' } },
      { id: 'x2', type: 'permission', payload: { toolName: 'powershell_run', tier: 'exec' } },
      { id: 'r1', type: 'permission', payload: { toolName: 'file_read', tier: 'read' } },
      { id: 'q1', type: 'question', payload: {} },
    ];
    const got = bulkAllowCandidates(rows);
    assert.deepEqual(got.map(c => [c.tool, c.items.map(i => i.id)]), [['file_write', ['p1', 'p2']]]);
  });

  it('a file request that needs details cannot be approved through a group shortcut', async () => {
    const { bulkAllowCandidates } = await load();
    const archives = ['a', 'b'].map(id => perm(id, 's', { payload: { toolName: 'archive_zip', tier: 'edit', revertible: true, input: { dest: id + '.zip' } } }));
    assert.deepEqual(bulkAllowCandidates(archives, () => ({ complete: false })), []);
    for (const fileImpact of [{ kind: 'delete', paths: [], partial: true }, { kind: 'delete', paths: ['a', 'b'] }, { kind: 'send', paths: ['file'] }]) {
      const rows = ['a', 'b'].map(id => perm(id, 's', { payload: { toolName: 'file_delete', tier: 'edit', fileImpact } }));
      assert.deepEqual(bulkAllowCandidates(rows), []);
    }
  });
});

describe('prompt-queue 队列本体', () => {
  it('① 两条同时来:只弹第一条,第二条排队', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    queue.offer({ id: 'q', type: 'question', sessionId: 's2', requestedAt: 2, payload: { questions: [] } });
    assert.deepEqual(opened, ['a']);
    assert.equal(queue.size(), 2);
    assert.equal(queue.activeId(), 'a');
  });

  // 反向验证抓到的缺口:上一条里第二条恰好排在后面,「正开着就不换」那道闸删掉也照样绿。
  // 真正要钉的是:排在前面的新来者(对账补进来的更早申请、快超时的)也不许把你正在看的那个抢走。
  it('①b 正在看的弹窗不被「排在前面」的新来者抢走(更早的 / 快超时的都一样)', async () => {
    const mod = await load();
    const clock = { now: 100_000 };
    const { queue, opened, handles } = makeQueue(mod, clock);
    queue.offer(perm('current', 's1', { requestedAt: 90_000 }));
    queue.offer(perm('older', 's2', { requestedAt: 1 }));
    queue.offer(perm('urgent', 's3', { requestedAt: 95_000, deadlineAt: clock.now + 5_000 }));
    assert.deepEqual(opened, ['current']);
    assert.equal(handles.get('current').closed, false);
    handles.get('current').ctx.done();
    assert.deepEqual(opened, ['current', 'urgent'], '轮到下一条时快超时的先来');
  });

  it('② 同一 id 再来不重弹;已决过的不复活;管家会话不入队', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1'));
    queue.offer(perm('a', 's1'));
    assert.deepEqual(opened, ['a']);
    queue.settle('a');
    assert.equal(queue.offer(perm('a', 's1')), false);
    assert.equal(queue.isSettled('a'), true);
    assert.equal(queue.offer(perm('z', 'steward')), false);
    assert.equal(queue.size(), 0);
  });

  it('③ 决定完一条自动轮到下一条,且关掉的是那一条自己的弹窗', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened, handles } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    queue.offer(perm('b', 's2', { requestedAt: 2 }));
    handles.get('a').ctx.done();
    assert.equal(handles.get('a').closed, true);
    assert.deepEqual(opened, ['a', 'b']);
    assert.equal(queue.size(), 1);
  });

  it('④ 稍后处理:不替用户决定、不再自动弹;队列清空后恢复自动弹', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened, handles } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    handles.get('a').ctx.minimize();
    queue.offer(perm('b', 's2', { requestedAt: 2 }));
    assert.deepEqual(opened, ['a'], '最小化之后新来的只进角标');
    assert.equal(queue.size(), 2, '最小化的那条仍在队里(没被拒绝)');
    queue.openById('b');
    assert.deepEqual(opened, ['a', 'b'], '从小窗点开指定的那一条');
    queue.settle('a'); queue.settle('b');
    queue.offer(perm('c', 's3'));
    assert.deepEqual(opened, ['a', 'b', 'c'], '清空之后恢复「空闲就弹」');
  });

  it('决定在别处做了(settle 一条正开着的):关掉它并轮到下一条', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened, handles } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    queue.offer(perm('b', 's1', { requestedAt: 2 }));
    queue.settle('a');
    assert.equal(handles.get('a').closed, true);
    assert.deepEqual(opened, ['a', 'b']);
  });
});

// 2026-09-24（用户：「默认提问/权限改成无限久，超过一段时间之后（管家也没批的话）就自动最小化收起」）：
//   ⑦ 截止时刻远在一周之外（后端「不限时」落在 ~24.8 天后）一律当「没有截止」：不显示倒计时、不置顶；
//   ⑧ 弹出来的那一条 2 分钟没人碰 → 收进小窗（= 稍后处理），条目仍在队里、不替用户做决定；
//   ⑨ 弹窗里有过点按／键入，就从那一刻重新计时。
describe('prompt-queue 不限时与自动收起', () => {
  const tick = () => new Promise(resolve => setTimeout(resolve, 1150));   // 队列的 1 s 计时器走一拍

  it('⑦ promptDeadline：一周内的截止时刻原样保留，更远的与缺席的都归 0', async () => {
    const { promptDeadline } = await load();
    const now = 1_000_000;
    assert.equal(promptDeadline(now + 60_000, now), now + 60_000);
    assert.equal(promptDeadline(now + 7 * 24 * 3600 * 1000, now), now + 7 * 24 * 3600 * 1000);
    assert.equal(promptDeadline(now + 2_147_000_000, now), 0, '不限时（~24.8 天）不是真截止');
    assert.equal(promptDeadline(0, now), 0);
    assert.equal(promptDeadline(undefined, now), 0);
    const clock = { now };
    const { queue } = makeQueue(await load(), clock);
    queue.offer(perm('far', 's1', { deadlineAt: now + 2_147_000_000 }));
    assert.equal(queue.list()[0].deadlineAt, 0, '入队时就归一，小窗与弹窗都不会画 596 小时的倒计时');
    assert.equal(/remain/.test(queue.timeText('far')), false, '只剩「已等多久」');
  });

  it('⑧ 弹出 2 分钟没人碰：自动收进小窗，条目还在、新来的只进角标', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const { queue, opened, handles } = makeQueue(mod, clock);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    assert.equal(queue.activeId(), 'a');
    clock.now += 119_000;
    await tick();
    assert.equal(queue.activeId(), 'a', '不到 2 分钟不收');
    clock.now += 2_000;
    await tick();
    assert.equal(queue.activeId(), '', '到点收起');
    assert.equal(handles.get('a').closed, true);
    assert.equal(queue.size(), 1, '只是收起，没有替用户决定');
    queue.offer(perm('b', 's2', { requestedAt: 2 }));
    assert.deepEqual(opened, ['a'], '收起之后新来的不再自动弹（与「稍后处理」同一个效果）');
  });

  it('⑩ 刚发出一句话（框空了）不算「正在打字」：权限马上弹；框里还有字才让（体验走查 #5）', async () => {
    const mod = await load();
    const clock = { now: 1000 };
    const listeners = {};
    const doc = () => ({ ...fakeDoc(), addEventListener(type, fn) { (listeners[type] ||= []).push(fn); } });
    const opened = [];
    const queue = mod.createPromptQueue({
      api: null, t: key => key, el: () => { throw new Error('no dock'); }, shellMode: () => 'no-dock',
      now: () => clock.now, doc,
      openItem: item => { opened.push(item.id); return { close() {} }; },
      allowToolForThread: async () => {},
    });
    liveQueues.push(queue);
    const type = value => (listeners.input || []).forEach(fn => fn({ target: { tagName: 'TEXTAREA', value } }));
    type('');                           // 回车发出去之后框是空的
    queue.offer(perm('p1', 's1'));
    assert.deepEqual(opened, ['p1'], '框空了：不等 2.5 s，立刻弹');
    queue.settle('p1');
    type('还没写完的草稿');             // 框里还有字 = 真在打字
    queue.offer(perm('p2', 's1'));
    assert.deepEqual(opened, ['p1'], '框里有字：先不抢');
  });

  it('⑨ 弹窗里点过／打过字：从那一刻重新计时', async () => {
    const mod = await load();
    const clock = { now: 10_000 };
    const listeners = {};
    const doc = () => ({
      ...fakeDoc(),
      addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    });
    const opened = [];
    const queue = mod.createPromptQueue({
      api: null, t: key => key, el: () => { throw new Error('不该渲染'); }, shellMode: () => 'no-dock',
      now: () => clock.now, doc,
      openItem: (item) => { opened.push(item.id); return { close() {} }; },
      allowToolForThread: async () => {},
    });
    liveQueues.push(queue);
    queue.offer(perm('a', 's1', { requestedAt: 1 }));
    clock.now += 100_000;
    const inModal = { closest: sel => (sel === '.prompt-queue-modal' ? {} : null), tagName: 'BUTTON' };
    for (const fn of listeners.pointerdown || []) fn({ target: inModal });
    clock.now += 60_000;   // 距弹出 160 s，距最后一次点按 60 s
    await tick();
    assert.equal(queue.activeId(), 'a', '有人在处理就不收');
    clock.now += 61_000;
    await tick();
    assert.equal(queue.activeId(), '', '停手满 2 分钟再收');
  });
});
