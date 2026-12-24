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
