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
let last = null; beforeEach(() => { last?.pick.clear(); last = null; doc.body.replaceChildren(); });   // one page for all of them: whoever still has something chosen would take the Escape of the next

// Threads a–f; r runs. calls says what the page was asked to do, answer what comes back.
async function several(answer = {}) {
  last?.pick.clear();
  const { createRailPick } = await page.load('rail-pick.js'), calls = [], said = [], spoken = [], ids = ['a', 'b', 'c', 'd', 'r'], rows = new Map(ids.map(id => [id, { sessionId: id, task: id === 'a' ? 'old' : '' }]));
  const side = el('div', 'look-rail'), list = el('div'); list.id = 'railList'; side.append(list); doc.body.append(side);
  const ask = (name, ...all) => { calls.push([name, ...all]); return answer[name]?.(...all); };
  const pick = createRailPick({ el, t, byId: id => doc.getElementById(id), rowOf: id => rows.get(id) || null, isLive: row => row?.sessionId === 'r', taskOf: row => row.task || '', tasks: () => [{ id: 'old', title: 'Old' }, { id: 'new', title: 'New' }],
    refresh: async () => { calls.push(['refresh']); }, toast: (text, kind, all) => { const by = word => all.find(one => one.label === word) || null; said.push({ text, kind, action: by('撤销'), which: by('看看是哪些') }); }, fail: error => said.push({ failed: error.message }),
    nameOf: id => 'Name ' + id, chosen: li => { spoken.push(li.dataset.sessionId); },
    calls: { unsent: id => answer.unsent?.(id) || false, archive: async (go, away, alone) => ask('archive', go, away, ...(alone ? ['alone'] : [])) || { done: go, same: [], left: [] }, remove: async go => ask('remove', go) || { gone: go.map(one => one.id), stays: [] }, sure: async names => ask('sure', names) ?? true, make: async title => ask('make', title) || 'made', dissolve: async (task, title) => ask('dissolve', task, title),
      attach: async (id, task, from) => ask('attach', id, task, ...(from ? [from] : [])) || { changed: true, previousMissionId: rows.get(id)?.task || id }, detach: async (id, task) => ask('detach', id, task) || { changed: true } } });
  for (const id of ids) { const li = el('li', 'steward-board-thread'); li.dataset.sessionId = id; const tick = el('span', 'rail-tick'), name = el('button', 'steward-board-thread-title', id); li.append(tick, name); list.append(li); pick.mark(li); }
  pick.hear(list); pick.draw();
  const line = id => list.querySelector(`[data-session-id="${id}"]`);
  return last = { pick, calls, said, spoken, rows, line, list, press: (id, more) => fire(line(id).querySelector('.steward-board-thread-title'), 'click', more), bar: what => side.querySelector(`.rail-picks [data-pick="${what}"]`), chosen: () => ids.filter(id => line(id).classList.contains('is-picked')).join(''), count: () => side.querySelector('.rail-picks-count')?.textContent || '' };
}

test('Ctrl begins to choose, then a press alone does; Shift takes all from there to here; Escape ends it', async () => {
  const one = await several();
  assert.equal(one.press('a').defaultPrevented, false, 'nothing is chosen: a press opens the thread'); assert.equal(one.chosen(), '');
  one.press('b', { ctrlKey: true }); assert.equal(one.chosen(), 'b'); assert.equal(one.count(), '已选 1'); assert.equal(one.line('b').querySelector('.rail-tick').getAttribute('aria-checked'), 'true');
  one.press('d', { shiftKey: true }); assert.equal(one.chosen(), 'bcd'); one.press('c'); assert.equal(one.chosen(), 'bd');
  const event = fire(doc.body, 'keydown', { key: 'Escape' }); assert.ok(event.defaultPrevented); assert.equal(one.chosen(), ''); assert.equal(one.bar('archive'), null);
  assert.equal(fire(doc.body, 'keydown', { key: 'Escape' }).defaultPrevented, false, 'nothing is chosen: Escape is for the others');
});

test('put away: the service says what stays, and that is said; taken back with one press', async () => {
  const one = await several({ archive: (go, away) => (away ? { done: ['a', 'c'], same: [], left: [{ sessionId: 'r', reason: 'live' }] } : null) }); for (const id of ['a', 'r', 'c']) one.pick.toggle(id);
  one.bar('archive').click(); await later(); assert.deepEqual(one.calls, [['archive', ['a', 'r', 'c'], true], ['refresh']]); assert.equal(one.said[0].text, '已归档 2 条；1 条在运行或等你，没有动：Name r'); assert.equal(one.chosen(), ''); assert.equal(one.said[0].which, null, 'its name is said already');
  one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls[2], ['archive', ['a', 'c'], false]); assert.equal(one.said[1].action, null);
  one.pick.put(['b'], true, true); await later(); assert.deepEqual(one.calls.at(-2), ['archive', ['b'], true, 'alone'], 'in its own menu');
});

test('only what runs is to be deleted: the list is read again, for perhaps it has ended; if not, nobody is asked and that is said', async () => {
  const one = await several(); one.pick.toggle('r'); one.bar('delete').click(); await later(); assert.deepEqual(one.calls, [['refresh']]); assert.equal(one.said[0].text, '1 条在运行或等你，没有动：Name r'); assert.equal(one.chosen(), 'r');
});

test('words that were not sent, also those written while the person is asked: such a thread stays', async () => {
  let asked = false; const one = await several({ unsent: id => id === 'a' || id === 'b' && asked, sure: () => { asked = true; } }); for (const id of ['a', 'b', 'c']) one.pick.toggle(id); one.bar('delete').click(); await later();
  assert.deepEqual(one.calls, [['sure', ['Name b', 'Name c']], ['remove', [{ id: 'c', turnSeq: undefined }]], ['refresh']]); assert.equal(one.said[0].text, '已删除 1 条；2 条还有没发出的话，没有删：Name a、Name b'); assert.equal(one.said[0].kind, '');
});

test('each reason is said for itself, and a window has all the names', async () => {
  const reasons = ['live', 'asks', 'unseen', 'went_on', 'unread', 'damaged', 'failed', 'gone', 'unseen', 'unseen', 'unseen'], one = await several({ remove: go => ({ gone: [], stays: go.map((row, n) => ({ id: row.id, reason: reasons[n] })) }) });
  for (let n = 0; n < reasons.length; n += 1) { one.rows.set('x' + n, { sessionId: 'x' + n }); one.pick.toggle('x' + n); } one.bar('delete').click(); await later();
  for (const word of ['1 条在运行或等你', '1 条的班组还有事等你定', '4 条的结果你还没看，没有删：Name x2、Name x8、Name x9 …', '1 条刚又跑了一轮', '1 条暂时读不出来', '1 条的记录坏了', '1 条没有删掉', '1 条已经不在了']) assert.ok(one.said[0].text.includes(word), word);
  assert.equal(one.said[0].kind, 'err'); assert.equal(one.pick.size(), 2, 'what may work another time stays chosen'); one.said[0].which.onClick();
  const window_ = doc.querySelector('.modal-backdrop'); assert.ok([...window_.querySelectorAll('li')].some(li => li.textContent === 'Name x10')); assert.match(window_.textContent, /请用它自己的菜单/); window_.querySelector('.modal-foot button, button').click();
});

test('deleting asks once, with the number of those that go; no: nothing happens; one that could not be deleted is said', async () => {
  const no = await several({ sure: () => false }); no.pick.toggle('a'); no.pick.toggle('b'); no.pick.toggle('r'); no.bar('delete').click(); await later(); assert.deepEqual(no.calls, [['refresh'], ['sure', ['Name a', 'Name b']]]); assert.equal(no.chosen(), 'abr'); doc.body.replaceChildren();
  const yes = await several({ remove: () => ({ gone: ['a'], stays: [{ id: 'b', reason: 'storage.read_failed' }] }) }); yes.rows.get('a').turnSeq = 4; yes.pick.toggle('a'); yes.pick.toggle('b'); yes.bar('delete').click(); yes.bar('delete').click(); await later();
  assert.deepEqual(yes.calls, [['sure', ['Name a', 'Name b']], ['remove', [{ id: 'a', turnSeq: 4 }, { id: 'b', turnSeq: undefined }]], ['refresh']], 'a second press meanwhile does nothing');
  assert.equal(yes.said[0].text, '已删除 1 条；1 条没有删掉：Name b'); assert.equal(yes.said[0].kind, 'err'); assert.equal(yes.chosen(), 'b', 'it stays chosen, for another press');
});

test('what began to run or went on since: the service left it alone, and the page names it', async () => {
  const one = await several({ remove: () => ({ gone: ['a'], stays: [{ id: 'b', reason: 'live' }, { id: 'c', reason: 'went_on' }] }) }); for (const id of ['a', 'b', 'c', 'r']) one.pick.toggle(id); one.bar('delete').click(); await later();
  assert.equal(one.said[0].text, '已删除 1 条；2 条在运行或等你，没有动：Name r、Name b；1 条刚又跑了一轮，没有删：Name c'); assert.equal(one.said[0].kind, ''); assert.equal(one.chosen(), '');
});

test('only what this press has put away is taken back; what could not be written stays chosen', async () => {
  const one = await several({ archive: (go, away) => (away ? { done: ['a'], same: ['b'], left: [{ sessionId: 'c', reason: 'live' }, { sessionId: 'd', reason: 'busy' }] } : null) }); for (const id of ['a', 'b', 'c', 'd']) one.pick.toggle(id); one.bar('archive').click(); await later();
  assert.equal(one.said[0].text, '已归档 1 条；1 条本来就已归档；1 条在运行或等你，没有动：Name c；1 条没有动成：Name d'); assert.equal(one.chosen(), 'd'); one.calls.length = 0; one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls[0], ['archive', ['a'], false]);
  doc.body.replaceChildren(); const other = await several({ archive: () => ({ done: [], same: ['a'], left: [] }) }); other.pick.toggle('a'); other.bar('archive').click(); await later(); assert.deepEqual([other.said[0].text, other.said[0].action, other.chosen()], ['1 条本来就已归档', null, ''], 'another window had done it: this press did not');
});

test('hundreds at once go in parts; when one part fails, what was done is said and can be taken back, and the others stay chosen', async () => {
  let n = 0; const one = await several({ archive: () => { if ((n += 1) === 2) throw new Error('no answer'); } }); for (let i = 0; i < 450; i += 1) { one.rows.set('x' + i, { sessionId: 'x' + i }); one.pick.toggle('x' + i); }
  one.bar('archive').click(); await later(20); assert.deepEqual(one.calls.filter(([name]) => name === 'archive').map(([, ids]) => ids.length), [200, 200]); assert.match(one.said[0].text, /^已归档 200 条；250 条没有动成：/); assert.equal(one.pick.size(), 250); one.said[0].action.onClick(); await later(); assert.equal(one.calls.at(-2)[1].length, 200);
});

test('moved to a task: taken back, each goes where it really was, and only if it is still there', async () => {
  const one = await several({ attach: (id, task, from) => (id === 'b' && !from ? { changed: true, previousMissionId: 'elsewhere' } : null) }); one.pick.toggle('a'); one.pick.toggle('b'); one.pick.toggle('c'); one.bar('move').click(); await later(); const items = [...doc.querySelectorAll('.rail-tasks-menu .look-item')]; assert.deepEqual(items.map(node => node.textContent), ['Old', 'New']);
  items[1].click(); await later(); assert.deepEqual(one.calls, [['attach', 'a', 'new'], ['attach', 'b', 'new'], ['attach', 'c', 'new'], ['refresh']]); one.calls.length = 0;
  one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls, [['attach', 'a', 'old', 'new'], ['attach', 'b', 'elsewhere', 'new'], ['detach', 'c', 'new'], ['refresh']]); assert.equal(one.said[1].text, '已移回 3 条');
});

test('one of them cannot be moved: the others are, the list is read anew, and just they are taken back', async () => {
  const one = await several({ attach: id => { if (id === 'b') throw new Error('gone'); } }); for (const id of ['b', 'c', 'd']) one.pick.toggle(id); one.bar('move').click(); await later(); doc.querySelectorAll('.rail-tasks-menu .look-item')[1].click(); await later();
  assert.equal(one.said[0].text, '已把 2 条移到「New」；1 条没有动成：Name b'); assert.ok(one.calls.some(([name]) => name === 'refresh')); assert.equal(one.chosen(), 'b'); one.calls.length = 0; one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls, [['detach', 'c', 'new'], ['detach', 'd', 'new'], ['refresh']]);
});

test('a task made for the move does not stay behind empty', async () => {
  const into = async one => { one.pick.toggle('b'); one.bar('move').click(); await later(); const form = doc.querySelector('.rail-task-new'); form.querySelector('input').value = 'Fresh'; form.onsubmit({ preventDefault() {} }); await later(); };
  const one = await several(); await into(one); assert.deepEqual(one.calls, [['make', 'Fresh'], ['attach', 'b', 'made'], ['refresh']]); one.said[0].action.onClick(); await later(); assert.deepEqual(one.calls.slice(3), [['detach', 'b', 'made'], ['dissolve', 'made', 'Fresh'], ['refresh']]);
  doc.body.replaceChildren(); const none = await several({ attach: () => { throw new Error('no'); } }); await into(none); assert.deepEqual(none.calls.map(([name]) => name), ['make', 'attach', 'dissolve', 'refresh']);
});

test('Shift begins where this choice began: not where one that is over did, and not in a part that is shut', async () => {
  const one = await several(); one.press('a', { ctrlKey: true }); fire(doc.body, 'keydown', { key: 'Escape' }); one.press('d', { shiftKey: true }); assert.equal(one.chosen(), 'd'); one.press('b', { shiftKey: true }); assert.equal(one.chosen(), 'bcd', 'and the next one goes on from there');
  one.bar('archive').click(); await later(); one.press('a', { shiftKey: true }); assert.equal(one.chosen(), 'a');
  one.line('b').checkVisibility = () => false; one.press('c', { shiftKey: true }); assert.equal(one.chosen(), 'ac'); one.pick.clear(); one.pick.toggle('b'); one.press('d', { shiftKey: true }); assert.equal(one.chosen(), 'bd', 'the beginning is out of sight: this one alone');
});

test('what the person chooses while the work is on its way stays chosen, and the keyboard is not lost', async () => {
  let go; const one = await several({ archive: async ids => { await new Promise(done => { go = done; }); return { done: ids, same: [], left: [] }; } }); 
  // As in the page (rail-list.js, rail-hand.js): the box of the line that Tab goes to can be reached, too, but with nothing chosen it is not to be seen.
  const tick = one.line('d').querySelector('.rail-tick'); tick.checkVisibility = () => one.pick.on(); for (const node of [tick, one.line('d').querySelector('button')]) node.setAttribute('tabindex', '0');
  one.pick.toggle('a'); one.bar('archive').focus(); one.bar('archive').click(); await later(); one.pick.toggle('c'); go(); await later(); assert.equal(one.chosen(), 'c'); assert.equal(doc.activeElement, one.bar('archive'));
  one.bar('archive').click(); await later(); go(); await later(); assert.equal(one.bar('archive'), null); assert.equal(doc.activeElement, one.line('d').querySelector('button'), 'the bar is gone: back in the list, on a name that is to be seen');
});

test('"undo" is pressed while something else is on its way: it waits for its turn', async () => {
  const go = []; const one = await several({ archive: async ids => { await new Promise(done => go.push(done)); return { done: ids, same: [], left: [] }; } }); one.pick.toggle('a'); one.bar('archive').click(); await later(); go.shift()(); await later(); const { action } = one.said[0];
  one.pick.toggle('b'); one.bar('archive').click(); await later(); action.onClick(); await later(); assert.equal(go.length, 1, 'one thing at a time'); go.shift()(); await later(); assert.equal(go.length, 1); go.shift()(); await later();
  assert.deepEqual(one.calls.filter(([name]) => name === 'archive'), [['archive', ['a'], true], ['archive', ['b'], true], ['archive', ['a'], false]]); assert.equal(one.said[2].text, '已放回 1 条');
});

test('chosen and let go: the line says so at once, each time it changes and not otherwise', async () => {
  const one = await several(); one.pick.toggle('a'); one.pick.toggle('b'); one.pick.toggle('a'); assert.deepEqual(one.spoken, ['a', 'b', 'a']);
  const { createKeys } = await page.load('rail-hand.js'), keys = createKeys({ pick: one.pick }), tick = one.line('c').querySelector('.rail-tick'); keys.settle(one.list, 'a');
  assert.ok(fire(tick, 'keydown', { key: ' ' }).defaultPrevented); assert.ok(one.pick.has('c')); assert.equal(fire(one.line('d').querySelector('button'), 'keydown', { key: ' ' }).defaultPrevented, false, 'on the name it opens the thread, as ever'); assert.ok(!one.pick.has('d'));
});

test('what was put away: read again when one of them is another, also with the same number; the way back is there while it is read and when that fails', async () => {
  const { createAway } = await page.load('rail-pick.js'); let asked = 0, lastMore = 0, answer = () => ({ missions: [{ sessionId: 'x' }], archived: 1, older: 0, archivedMark: 'm1' });
  const away = createAway({ read: async more => { asked += 1; lastMore = more; return answer(); } });
  away.told(1, 'm1'); assert.equal(asked, 0); away.show(true); assert.deepEqual([away.rows(), away.state()], [[], 'loading']); await later(); assert.deepEqual([away.rows().length, away.state(), asked], [1, 'ready', 1]);
  away.told(1, 'm1'); await later(); assert.equal(asked, 1, 'nothing has changed'); answer = () => ({ missions: [{ sessionId: 'y' }], archived: 1, older: 700, archivedMark: 'm2' }); away.told(1, 'm2'); await later(); assert.deepEqual([away.rows()[0].sessionId, asked, away.left()], ['y', 2, 700]);
  away.older(); await later(); assert.equal(lastMore, 500); answer = () => { throw new Error('no'); }; away.told(1, 'm3'); await later(); assert.deepEqual([away.state(), away.rows().length], ['failed', 1]);
  away.show(false); assert.equal(away.rows(), null); away.show(true); await later(); assert.deepEqual([away.state(), away.rows()], ['failed', []]); answer = () => ({ missions: [{ sessionId: 'z' }], archived: 1, older: 0, archivedMark: 'm3' }); away.show(true); await later(); assert.equal(away.state(), 'ready', 'pressed again: read again');
  answer = () => ({ missions: [], archived: 0, older: 0, archivedMark: 'm4' }); away.told(0, 'm4'); await later(); assert.equal(away.rows(), null, 'the last one was put back: the list itself again');
});

test('a chosen thread that another window has deleted is no longer counted', async () => {
  const one = await several(); one.pick.toggle('a'); one.pick.toggle('b'); one.rows.delete('a'); one.pick.draw(); assert.equal(one.count(), '已选 1'); one.rows.delete('b'); one.pick.draw(); assert.equal(one.count(), '');
});

test('another look while something is chosen: the bar goes, too', async () => {
  const one = await several(), side = doc.querySelector('.look-rail'); one.pick.toggle('a'); side.classList.remove('look-rail'); one.pick.clear(); one.pick.draw(); assert.equal(side.querySelector('.rail-picks'), null); assert.ok(!side.classList.contains('is-picking'));
});

test('the hand: the mouse as long as it stands there, the keyboard as long as the focus is inside, the finger a moment longer', async () => {
  const { createHand } = await page.load('rail-hand.js'); let now = 1000, left = 0; const hand = createHand({ leave: () => { left += 1; }, now: () => now }), list = el('div'), inside = el('button'), outside = el('button'); list.append(inside); doc.body.append(list, outside);
  hand.hear(list); assert.equal(hand.on(), false);
  fire(inside, 'keydown', { key: 'Control' }); inside.focus(); assert.equal(hand.on(), false, 'Ctrl alone, held for a press of the mouse, is no hand');
  fire(inside, 'keydown', { key: 'ArrowDown' }); assert.equal(hand.on(), true); fire(inside, 'pointerdown', { pointerType: 'mouse' }); assert.equal(hand.on(), false, 'a press of the mouse gives the focus, too: that holds nothing');
  fire(inside, 'keydown', { key: 'ArrowDown' }); outside.focus(); fire(inside, 'focusout', { relatedTarget: outside }); await later(); assert.equal(hand.on(), false); assert.equal(left, 1);
  hand.draws(() => fire(inside, 'keydown', { key: 'x' })); assert.equal(hand.byKey(), false, 'what the page does while it draws is not the person');
  fire(inside, 'pointerdown', { pointerType: 'touch' }); now += 20000; assert.equal(hand.on(), true); fire(doc, 'pointerup'); now += 1000; assert.equal(hand.on(), true); now += 1000; assert.equal(hand.on(), false);
  // Nobody hears the end of a touch when the page or another window takes it.
  for (const end of [() => fire(doc, 'lostpointercapture'), () => fire(doc, 'visibilitychange'), () => fire(globalThis.window, 'blur')]) { fire(inside, 'pointerdown', { pointerType: 'touch' }); end(); now += 1600; assert.equal(hand.on(), false); }
  fire(inside, 'pointerdown', { pointerType: 'touch' }); now += 31000; assert.equal(hand.on(), false, 'and not even that is heard');
});
