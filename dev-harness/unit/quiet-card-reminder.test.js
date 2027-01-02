'use strict';
// 3.2.1:到点的提醒在两个视角里都要看得见;静默时段里先收着,时段过了再出。
// 修前:quiet-card.js 只在工作台出卡(默认视角是管家,提醒一张都看不到,历史却记「成功」),静默时段里的直接丢掉。
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public');
const load = () => import(pathToFileURL(path.join(PUBLIC, 'js', 'quiet-card.js')).href);
const reminder = (extra = {}) => ({ quiet: true, kind: 'reminder', sessionId: '', taskId: 't1', ask: '给张工打电话', ...extra });

describe('quietCardEligible:提醒不分视角,其余几类照旧', () => {
  it('管家视角里出提醒;坐在它指的那条线程上也出', async () => {
    const { quietCardEligible } = await load();
    assert.equal(quietCardEligible(reminder(), { shellMode: 'steward' }), true);
    assert.equal(quietCardEligible(reminder(), { shellMode: 'classic' }), true);
    assert.equal(quietCardEligible(reminder({ sessionId: 's1' }), { shellMode: 'steward', currentSessionId: 's1' }), true);
  });
  it('其余几类只在工作台、且不是当前那条;没有线程、没打 quiet、认不出是哪条的都不出', async () => {
    const { quietCardEligible } = await load();
    const ask = { quiet: true, kind: 'needs_you', sessionId: 's1' };
    assert.equal(quietCardEligible(ask, { shellMode: 'classic', currentSessionId: 's2' }), true);
    assert.equal(quietCardEligible(ask, { shellMode: 'classic', currentSessionId: 's1' }), false);
    assert.equal(quietCardEligible(ask, { shellMode: 'steward' }), false);
    assert.equal(quietCardEligible({ quiet: true, kind: 'failed', sessionId: '', taskId: 't1' }, { shellMode: 'classic' }), false);
    assert.equal(quietCardEligible(reminder({ quiet: false }), { shellMode: 'classic' }), false);
    assert.equal(quietCardEligible(reminder({ taskId: '' }), { shellMode: 'classic' }), false);
  });
  it('同一条线程上的两条提醒是两张卡', async () => {
    const { quietCardIdentity } = await load();
    assert.notEqual(quietCardIdentity(reminder({ sessionId: 's1' })), quietCardIdentity(reminder({ sessionId: 's1', taskId: 't2' })));
    assert.equal(quietCardIdentity({ kind: 'needs_you', sessionId: 's1', taskId: 't2' }), 's1');
  });
  it('样式表在管家视角里只藏提醒以外的卡,不藏整个挂点', () => {
    const css = fs.readFileSync(path.join(PUBLIC, 'css', 'views', 'quiet-card.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /data-shell-mode="steward"\]\s*#quietCardHost\s*\{/);
    assert.match(css, /data-shell-mode="steward"\]\s*#quietCardHost \.quiet-card:not\(\[data-kind="reminder"\]\)\s*\{\s*display:\s*none/);
  });
});

// 只够 createQuietCard 画卡用的一点 DOM。
function stubPage() {
  const node = () => ({
    children: [], dataset: {}, style: { setProperty() {} }, textContent: '', parent: null,
    classList: { add() {} },
    get firstChild() { return this.children[0] || null; },
    appendChild(child) { child.remove(); child.parent = this; this.children.push(child); return child; },
    prepend(child) { child.remove(); child.parent = this; this.children.unshift(child); },
    removeChild(child) { this.children = this.children.filter(one => one !== child); child.parent = null; },
    remove() { if (this.parent) this.parent.removeChild(this); },
    setAttribute() {},
  });
  const host = node();
  globalThis.document = {
    createElement: node, createElementNS: node, querySelector: () => null,
    getElementById: id => (id === 'quietCardHost' ? host : null),
    documentElement: { dataset: { shellMode: 'classic' } },
  };
  return host;
}
const walk = node => [node, ...node.children.flatMap(walk)];
const textOf = node => walk(node).map(one => one.textContent).join(' ');
const goOf = node => walk(node).find(one => String(one.className).includes('quiet-card-btn-go'));

async function cardsOnPage() {
  const { createQuietCard } = await load();
  const host = stubPage(), opened = [], handlers = {}, clock = { at: 1000000 }, seated = { currentSession: null };
  const card = createQuietCard({ state: seated, openSession: id => { opened.push(id); }, now: () => clock.at, notifySettingsOf: () => ({ enabled: false }) });
  card.bind({ on: (name, fn) => { handlers[name] = fn; } });
  return { card, host, opened, handlers, clock, seated };
}
const notice = (extra = {}) => reminder({ notice: 'needs_you', ask: '要你批准', sessionId: 's1', ...extra });
const due = (extra = {}) => reminder({ notice: 'due', sessionId: 's1', ...extra });

describe('createQuietCard:到点提醒与定时任务的通知', () => {
  it('同一条任务的两次运行是两张卡,「去看」各开各的线程;最新的在最下面', async () => {
    const { card, host, opened } = await cardsOnPage();
    card.onFrame(notice({ ask: '第一次' }));
    card.onFrame(notice({ ask: '第二次', sessionId: 's2' }));
    assert.equal(card.cardCount(), 2);
    assert.match(textOf(host.children[0]), /第二次/);
    goOf(host.children[0]).onclick();
    goOf(host.children[0]).onclick();
    assert.deepEqual(opened, ['s2', 's1']);
  });
  it('任务的通知跟着事情走:坐到那条线程上、线程收工或删掉、放过了时候就撤', async () => {
    const { card, handlers, clock, seated } = await cardsOnPage();
    for (const gone of ['thread.done', 'thread.removed']) {
      card.onFrame(notice());
      handlers[gone]({ sessionId: 's1' });
      assert.equal(card.cardCount(), 0, gone);
    }
    card.onFrame(notice());
    seated.currentSession = { id: 's1' };
    card.dismissCurrent();
    assert.equal(card.cardCount(), 0, '坐到那条线程上');
    card.onFrame(notice({ sessionId: 's3' }));
    clock.at += 6 * 60 * 1000;
    card.onFrame(notice({ sessionId: 's4' }));
    assert.equal(card.cardCount(), 1, '过了五分钟的那张撤了');
  });
  it('到点提醒只由人收起;线程删了,卡还在,只是没有「去看」', async () => {
    const { card, host, handlers, clock, seated } = await cardsOnPage();
    card.onFrame(due());
    handlers['thread.done']({ sessionId: 's1' });
    seated.currentSession = { id: 's1' };
    card.dismissCurrent();
    clock.at += 6 * 60 * 1000;
    card.onFrame(due({ taskId: 't2', sessionId: '' }));
    assert.equal(card.cardCount(), 2);
    assert.ok(goOf(host.children[1]));
    handlers['thread.removed']({ sessionId: 's1' });
    assert.equal(card.cardCount(), 2);
    assert.equal(goOf(host.children[1]), undefined);
    assert.match(textOf(host.children[1]), /给张工打电话/);
  });
  it('到点提醒与同一条任务的通知不并成一张', async () => {
    const { card } = await cardsOnPage();
    card.onFrame(due({ sessionId: '' }));
    card.onFrame(notice({ notice: 'skipped', sessionId: '' }));
    assert.equal(card.cardCount(), 2);
  });
});

describe('createQuietCard:用户在演示时', () => {
  it('卡照出,屏幕上不冒系统通知;演示完了,新的照常冒', async () => {
    const { createQuietCard } = await load();
    stubPage();
    const shown = [];
    class Balloon { constructor(title) { shown.push(title); } }
    Balloon.permission = 'granted';
    let presenting = true;
    const noon = new Date(2027, 0, 1, 12).getTime();   // noon where this computer is: with notices on, the cards of the night (22:00 to 08:00) wait
    const card = createQuietCard({ state: { currentSession: null }, now: () => noon, notifySettingsOf: () => ({ enabled: true }), notificationApi: Balloon, presentingOf: () => presenting });
    card.onFrame(notice());
    assert.deepEqual([card.cardCount(), shown.length], [1, 0]);
    presenting = false;
    card.onFrame(notice({ sessionId: 's2' }));
    assert.deepEqual([card.cardCount(), shown.length], [2, 1]);
  });
});

describe('createQuietHold:静默时段里的提醒,时段过了再出', () => {
  it('时段里只看不出,过了按先后全出;一次只挂一个定时器', async () => {
    const { createQuietHold, QUIET_CARD_HOLD_CHECK_MS } = await load();
    let quiet = true;
    const timers = [], shown = [];
    const hold = createQuietHold({ suppressed: () => quiet, show: f => shown.push(f), setTimer: (fn, ms) => timers.push({ fn, ms }) });
    hold('a'); hold('b');
    assert.equal(timers.length, 1);
    assert.equal(timers[0].ms, QUIET_CARD_HOLD_CHECK_MS);
    timers.shift().fn();                       // 还在时段里
    assert.deepEqual(shown, []);
    assert.equal(timers.length, 1);
    quiet = false;
    timers.shift().fn();
    assert.deepEqual(shown, ['a', 'b']);
    assert.equal(timers.length, 0);
    quiet = true;
    hold('c');                                 // 第二天夜里照样能收
    assert.equal(timers.length, 1);
    quiet = false;
    timers.shift().fn();
    assert.deepEqual(shown, ['a', 'b', 'c']);
  });
});
