'use strict';
import { icon } from './icons.js';
import { closePopover, popover } from './popover.js';
import { menuKeys } from './rail-hand.js';

// Several threads at once (4.0, the list on the left in the new look). A press with Ctrl, or on the small box that stands in place of the mark, chooses a
// thread; with Shift all from the last one to this one. While something is chosen a press chooses, and a bar takes the place of the foot: put away, move to
// a task, delete. What runs, stands in line or waits for the person is neither put away nor deleted, and the page says how many were left.
//   calls   archive(ids, away) → { done, left: [{ sessionId, reason }] }   remove(ids) → ids that are gone   sure(n) → is the person sure
//           attach(id, task), detach(id, task)   make(title) → the id of the new task
//   rows    rowOf(id), isLive(row), tasks() → [{ id, title }], taskOf(row) → its task or ''
const NOT_HERE = '.steward-board-more, .steward-board-actions, .steward-board-chips, .rail-job-add, .popover';
export function createRailPick({ el, t, byId, rowOf = () => null, isLive = () => false, tasks = () => [], taskOf = () => '', calls = {}, apply = () => {}, refresh = async () => {}, toast = () => {}, fail = () => {}, works = () => true, isAway = () => false }) {
  const picked = new Set();
  let from = '', bar = null, busy = false, heard = null;
  const host = () => byId('railList'), rail = () => host()?.closest?.('.look-rail') || null, shown = () => [...(host()?.querySelectorAll('li.steward-board-thread[data-session-id]') || [])].map(li => li.dataset.sessionId);

  /* ───── choosing ───── */
  function mark(li) {
    const id = li.dataset.sessionId, yes = picked.has(id), tick = li.querySelector('.rail-tick');
    if (li.classList.contains('is-picked') !== yes) li.classList.toggle('is-picked', yes);
    if (tick && tick.getAttribute('aria-checked') !== String(yes)) tick.setAttribute('aria-checked', String(yes));
  }
  function changed() { for (const li of host()?.querySelectorAll('li.steward-board-thread[data-session-id]') || []) mark(li); draw(); }
  function toggle(id) { if (!picked.delete(id)) picked.add(id); from = id; changed(); }
  // From the last one to this one, as they stand on the page.
  function reach(a, b) {
    const ids = shown(), x = ids.indexOf(a || from), y = ids.indexOf(b);
    if (y < 0) return; for (const id of x < 0 ? [b] : ids.slice(Math.min(x, y), Math.max(x, y) + 1)) picked.add(id);
    changed();
  }
  function clear() {
    if (!picked.size) return false;
    const inside = bar?.contains(globalThis.document.activeElement); picked.clear(); changed();
    if (inside) host()?.querySelector('.steward-board-thread [tabindex="0"]')?.focus({ preventScroll: true });
    return true;
  }
  function press(event) {
    const li = works() && event.target.closest?.('li.steward-board-thread'), id = li && li.dataset.sessionId, many = event.ctrlKey || event.metaKey;
    if (!li || event.target.closest(NOT_HERE) || !(many || event.shiftKey || id && (picked.size || event.target.closest('.rail-tick')))) return;
    event.preventDefault(); event.stopPropagation();
    if (!id) { const ids = (li.dataset.threads || '').split(' ').filter(Boolean), all = ids.every(one => picked.has(one)); for (const one of ids) if (all) picked.delete(one); else picked.add(one); changed(); }   // a task: all that open beneath it
    else if (event.shiftKey) reach(from, id); else toggle(id);
  }
  // Escape closes one layer: choosing lies on top of everything but a menu or a window.
  function escape(event) {
    if (event.key !== 'Escape' || event.isComposing || !picked.size || !works() || globalThis.document.querySelector('.modal-backdrop:not(.hidden), .popover, .is-actions-open')) return;
    if (clear()) { event.preventDefault(); event.stopImmediatePropagation(); }
  }
  function hear(node) {
    if (heard === node || !node?.addEventListener) return;
    heard = node; node.addEventListener('click', press, true); globalThis.document.addEventListener('keydown', escape, true);
  }

  /* ───── the bar ───── */
  function button(key, run, name = '') { const node = el('button', ('look-word ' + name).trim(), t(key)); node.type = 'button'; node.dataset.pick = key.slice(key.lastIndexOf('.') + 1); node.onclick = run; return node; }
  function draw() {
    for (const id of picked) if (!rowOf(id)) picked.delete(id);   // deleted in another window
    const side = rail(), on = picked.size > 0 && works() && Boolean(side);
    side?.classList.toggle('is-picking', on);
    if (!on) { bar?.parentNode?.classList.remove('is-picking'); bar?.remove(); bar = null; return; }   // another look: the list is no longer where it was
    const away = isAway();
    if (!bar || bar.parentNode !== side || bar.dataset.away !== String(away)) {
      bar?.remove(); bar = el('div', 'look-pick'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', t('rail.pick.bar')); bar.dataset.away = String(away);
      const count = el('b', 'look-pick-count'), shut = button('rail.pick.end', () => clear(), 'icon-btn'), cross = icon('close', 16);
      count.setAttribute('role', 'status'); shut.textContent = ''; if (cross) shut.append(cross); shut.title = t('rail.pick.end'); shut.setAttribute('aria-label', shut.title);
      bar.append(count, button(away ? 'rail.pick.back' : 'rail.pick.archive', () => void put([...picked], !away)), ...(away ? [] : [button('rail.pick.move', event => choose(event.currentTarget))]), button('rail.pick.delete', () => void remove([...picked]), 'look-danger'), shut);
      side.append(bar);
    }
    const text = t('rail.pick.count', { n: picked.size }); if (bar.firstChild.textContent !== text) bar.firstChild.textContent = text;
    for (const node of bar.querySelectorAll('button')) node.disabled = busy;
  }

  /* ───── what is done with them ───── */
  const live = ids => ids.filter(id => isLive(rowOf(id)));
  const say = (key, n, left) => [n ? t(key, { n }) : '', left ? t('rail.pick.left', { n: left }) : ''].filter(Boolean).join(' ');
  // One thing at a time: a second press while the first is on its way does nothing.
  async function once(work) {
    if (busy) return; busy = true; draw();
    try { await work(); } catch (error) { fail(error); } finally { busy = false; draw(); }
  }
  const settle = async () => { picked.clear(); changed(); apply(); await refresh(); apply(); };
  const put = (ids, away) => once(async () => {
    const left = away ? live(ids) : [], go = ids.filter(id => !left.includes(id)), { done = [], left: refused = [] } = go.length ? await calls.archive(go, away) : {}, stay = left.length + refused.filter(one => one.reason !== 'gone').length;
    if (done.length) await settle();
    toast(say(away ? 'rail.pick.archived' : 'rail.pick.returned', done.length, stay), '', away && done.length ? { label: t('rail.pick.undo'), onClick: () => void put(done, false) } : null);
  });
  const remove = ids => once(async () => {
    const left = live(ids), go = ids.filter(id => !left.includes(id));
    if (!go.length) return toast(say('', 0, left.length));
    if (!await calls.sure(go.length)) return;
    const gone = await calls.remove(go); await settle();
    toast([say('rail.pick.deleted', gone.length, left.length), gone.length < go.length ? t('rail.pick.failed', { n: go.length - gone.length }) : ''].filter(Boolean).join(' '), gone.length < go.length ? 'err' : '');
  });
  const move = (ids, task, title) => once(async () => {
    const was = ids.map(id => [id, taskOf(rowOf(id) || {})]).filter(([, before]) => before !== task);
    for (const [id] of was) await calls.attach(id, task);
    await settle(); if (!was.length) return;
    toast(t('rail.pick.moved', { n: was.length, task: title }), '', { label: t('rail.pick.undo'), onClick: () => void once(async () => { for (const [id, before] of was) await (before ? calls.attach(id, before) : calls.detach(id, task)); await settle(); }) });
  });
  // Which task: those that are there, the one used last first, and a new one by its name.
  function choose(anchor) {
    const ids = [...picked];
    popover(anchor, () => {
      const menu = el('div', 'look-list rail-tasks-menu'), make = el('form', 'rail-task-new'), name = el('input'), go = el('button', 'look-word', t('rail.pick.make'));
      for (const task of tasks()) { const item = el('button', 'look-item', task.title); item.type = 'button'; item.title = task.title; item.onclick = () => { closePopover(); void move(ids, task.id, task.title); }; menu.append(item); }
      name.type = 'text'; name.maxLength = 80; name.placeholder = t('rail.pick.newTask'); name.setAttribute('aria-label', name.placeholder); go.type = 'submit';
      make.append(name, go); make.onsubmit = event => { event.preventDefault(); const title = name.value.trim(); if (!title) { name.focus(); return; } closePopover(); void once(async () => { const id = await calls.make(title); busy = false; await move(ids, id, title); }); };
      const box = el('div', 'rail-move'); box.append(...(menu.firstChild ? [menuKeys(menu)] : []), make); return box;
    }, { onOpen: node => { node.classList.add('rail-pop'); node.querySelector('button, input')?.focus(); } });
  }
  return Object.freeze({ hear, mark, toggle, reach, clear, draw, put, has: id => picked.has(id), on: () => picked.size > 0, size: () => picked.size });
}

// What was put away: how many there are (the list says it with each answer), and their rows while the person looks at them in place of the list.
export function createAway({ read = async () => [], changed = () => {} } = {}) {
  let count = 0, rows = null, asked = 0;
  async function ask() { const mine = asked += 1, got = await read().catch(() => null); if (mine === asked && rows && got) { rows = got.length ? got : null; count = got.length; changed(); } }   // the last one was put back: the list itself again
  return Object.freeze({
    count: () => count, rows: () => rows,
    told(number) { count = Math.max(0, Number(number) || 0); if (rows && count !== rows.length) void ask(); },
    show(on) { if (Boolean(rows) === on) return; rows = on ? [] : null; asked += 1; changed(); if (on) void ask(); },
  });
}
