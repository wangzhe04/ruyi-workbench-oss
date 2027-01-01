'use strict';
// 4.0: several threads at once in the list on the left (public/js/rail-pick.js), and the hand that is in the list (rail-hand.js), in the page of the tests.
// As a person goes through it: rail-now.browser.e2e.js.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, PUBLIC } = require('../lib/page-dom');
const zh = require(PUBLIC + '/locales/zh-CN.json'), page = openPage({ api: () => ({ ok: true }) }), doc = page.document;
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? '')), later = (ms = 5) => new Promise(resolve => setTimeout(resolve, ms));
const el = (tag, name = '', text = '') => { const node = doc.createElement(tag); node.className = name; node.textContent = text; return node; };
const fire = (node, kind, more = {}) => { const event = new globalThis.Event(kind, { bubbles: true, cancelable: true }); for (const [name, value] of Object.entries(more)) Object.defineProperty(event, name, { value }); node.dispatchEvent(event); return event; };
beforeEach(() => doc.body.replaceChildren());

// Threads a–f; r runs. calls says what the page was asked to do, answer what comes back.
async function several(answer = {}) {
  const { createRailPick } = await page.load('rail-pick.js'), calls = [], said = [], ids = ['a', 'b', 'c', 'd', 'r'], rows = new Map(ids.map(id => [id, { sessionId: id, task: id === 'a' ? 'old' : '' }]));
  const side = el('div', 'look-rail'), list = el('div'); list.id = 'railList'; side.append(list); doc.body.append(side);
  const ask = (name, ...all) => { calls.push([name, ...all]); return answer[name]?.(...all); };
  const pick = createRailPick({ el, t, byId: id => doc.getElementById(id), rowOf: id => rows.get(id) || null, isLive: row => row?.sessionId === 'r', taskOf: row => row.task || '', tasks: () => [{ id: 'old', title: 'Old' }, { id: 'new', title: 'New' }],
    refresh: async () => { calls.push(['refresh']); }, toast: (text, kind, action) => said.push({ text, kind, action }), fail: error => said.push({ failed: error.message }),
    calls: { archive: async (go, away) => ask('archive', go, away) || { done: go, left: [] }, remove: async go => ask('remove', go) || go, sure: async n => ask('sure', n) ?? true, attach: async (id, task) => ask('attach', id, task), detach: async (id, task) => ask('detach', id, task), make: async title => ask('make', title) || 'made' } });
  for (const id of ids) { const li = el('li', 'steward-board-thread'); li.dataset.sessionId = id; const tick = el('span', 'rail-tick'), name = el('button', 'steward-board-thread-title', id); li.append(tick, name); list.append(li); pick.mark(li); }
  pick.hear(list); pick.draw();
  const line = id => list.querySelector(`[data-session-id="${id}"]`);
  return { pick, calls, said, rows, line, press: (id, more) => fire(line(id).querySelector('.steward-board-thread-title'), 'click', more), bar: what => side.querySelector(`.look-pick [data-pick="${what}"]`), chosen: () => ids.filter(id => line(id).classList.contains('is-picked')).join(''), count: () => side.querySelector('.look-pick-count')?.textContent || '' };
}

test('Ctrl begins to choose, then a press alone does; Shift takes all from there to here; Escape ends it', async () => {
  const one = await several();
  assert.equal(one.press('a').defaultPrevented, false, 'nothing is chosen: a press opens the thread'); assert.equal(one.chosen(), '');
  one.press('b', { ctrlKey: true }); assert.equal(one.chosen(), 'b'); assert.equal(one.count(), '已选 1'); assert.equal(one.line('b').querySelector('.rail-tick').getAttribute('aria-checked'), 'true');
  one.press('d', { shiftKey: true }); assert.equal(one.chosen(), 'bcd'); one.press('c'); assert.equal(one.chosen(), 'bd');
  const event = fire(doc.body, 'keydown', { key: 'Escape' }); assert.ok(event.defaultPrevented); assert.equal(one.chosen(), ''); assert.equal(one.bar('archive'), null);
  assert.equal(fire(doc.body, 'keydown', { key: 'Escape' }).defaultPrevented, false, 'nothing is chosen: Escape is for the others');
});

test('put away: what runs stays and that is said; taken back with one press', async () => {
  const one = await several(); for (const id of ['a', 'r', 'c']) one.pick.toggle(id);
  one.bar('archive').click(); await later(); assert.deepEqual(one.calls, [['archive', ['a', 'c'], true], ['refresh']]); assert.match(one.said[0].text, /2 条.*1 条/); assert.equal(one.chosen(), '');
  one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls[2], ['archive', ['a', 'c'], false]); assert.equal(one.said[1].action, null);
});

test('only what runs is chosen: nothing is asked of the server, and that is said', async () => {
  const one = await several(); one.pick.toggle('r'); one.bar('archive').click(); await later(); one.bar('delete').click(); await later();
  assert.deepEqual(one.calls, []); assert.equal(one.said.length, 2); for (const { text } of one.said) assert.match(text, /^1 条/); assert.equal(one.chosen(), 'r');
});

test('deleting asks once, with the number of those that go; no: nothing happens; one that could not be deleted is said', async () => {
  const no = await several({ sure: () => false }); no.pick.toggle('a'); no.pick.toggle('b'); no.pick.toggle('r'); no.bar('delete').click(); await later(); assert.deepEqual(no.calls, [['sure', 2]]); assert.equal(no.chosen(), 'abr'); doc.body.replaceChildren();
  const yes = await several({ remove: () => ['a'] }); yes.pick.toggle('a'); yes.pick.toggle('b'); yes.bar('delete').click(); yes.bar('delete').click(); await later(); assert.deepEqual(yes.calls, [['sure', 2], ['remove', ['a', 'b']], ['refresh']], 'a second press meanwhile does nothing'); assert.equal(yes.said[0].kind, 'err'); assert.match(yes.said[0].text, /1 条.*1 条/);
});

test('moved to a task: taken back, each goes where it was', async () => {
  const one = await several(); one.pick.toggle('a'); one.pick.toggle('b'); one.bar('move').click(); await later(); const items = [...doc.querySelectorAll('.rail-tasks-menu .look-item')]; assert.deepEqual(items.map(node => node.textContent), ['Old', 'New']);
  items[1].click(); await later(); assert.deepEqual(one.calls, [['attach', 'a', 'new'], ['attach', 'b', 'new'], ['refresh']]); one.calls.length = 0;
  one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls, [['attach', 'a', 'old'], ['detach', 'b', 'new'], ['refresh']]);
});

test('a chosen thread that another window has deleted is no longer counted', async () => {
  const one = await several(); one.pick.toggle('a'); one.pick.toggle('b'); one.rows.delete('a'); one.pick.draw(); assert.equal(one.count(), '已选 1'); one.rows.delete('b'); one.pick.draw(); assert.equal(one.count(), '');
});

test('another look while something is chosen: the bar goes, too', async () => {
  const one = await several(), side = doc.querySelector('.look-rail'); one.pick.toggle('a'); side.classList.remove('look-rail'); one.pick.clear(); one.pick.draw(); assert.equal(side.querySelector('.look-pick'), null); assert.ok(!side.classList.contains('is-picking'));
});

test('the hand: the mouse as long as it stands there, the keyboard as long as the focus is inside, the finger a moment longer', async () => {
  const { createHand } = await page.load('rail-hand.js'); let now = 1000, left = 0; const hand = createHand({ leave: () => { left += 1; }, now: () => now }), list = el('div'), inside = el('button'), outside = el('button'); list.append(inside); doc.body.append(list, outside);
  hand.hear(list); assert.equal(hand.on(), false);
  fire(inside, 'keydown', { key: 'Control' }); inside.focus(); assert.equal(hand.on(), false, 'Ctrl alone, held for a press of the mouse, is no hand');
  fire(inside, 'keydown', { key: 'ArrowDown' }); assert.equal(hand.on(), true); fire(inside, 'pointerdown', { pointerType: 'mouse' }); assert.equal(hand.on(), false, 'a press of the mouse gives the focus, too: that holds nothing');
  fire(inside, 'keydown', { key: 'ArrowDown' }); outside.focus(); fire(inside, 'focusout', { relatedTarget: outside }); await later(); assert.equal(hand.on(), false); assert.equal(left, 1);
  hand.draws(() => fire(inside, 'keydown', { key: 'x' })); assert.equal(hand.byKey(), false, 'what the page does while it draws is not the person');
  fire(inside, 'pointerdown', { pointerType: 'touch' }); now += 60000; assert.equal(hand.on(), true); fire(doc, 'pointerup'); now += 1000; assert.equal(hand.on(), true); now += 1000; assert.equal(hand.on(), false);
});
