'use strict';
import { icon } from './icons.js';
import { closePopover, popover } from './popover.js';
import { buildModal } from './modal.js';
import { inSight, menuKeys } from './rail-hand.js';

// Several threads at once (4.0, the list on the left in the new look). A press with Ctrl, or on the small box that stands in place of the mark, chooses a
// thread; with Shift all from the last one to this one. While something is chosen a press chooses, and a bar takes the place of the foot: put away, move to
// a task, delete. Only what is certainly at rest is touched, and only what was looked at is deleted: what runs, waits for the person, went on since, has words
// that were not sent or cannot be read stays, and the page says which ones and why. One of those goes in its own menu. The service decides
// (13cg-thread-archive.js), for what the page knows is older than the press; words that were not sent are known here alone. Each answer says what was really
// changed, and only that is taken back.
//   calls   archive(ids, away, alone) → { done, same, left: [{ sessionId, reason }] }   sure(names) → is the person sure   unsent(id) → words or files nobody has received
//           remove([{ id, turnSeq }]) → { gone: [id], stays: [{ id, reason }] }   turnSeq: the last round this page knew of   (the reasons: 13cg)
//           attach(id, task, from), detach(id, task) → { changed, previousMissionId }   make(title) → the id of the new task   dissolve(task, title): if it is empty and still has this name
//   rows    rowOf(id), nameOf(id), isLive(row), tasks() → [{ id, title }], taskOf(row) → its task or ''
//   chosen  (li) a line was chosen or let go: what it says aloud
const STAYS = { live: 'left', asks: 'asks', draft: 'draft', unseen: 'unseen', went_on: 'wentOn', unread: 'unread', damaged: 'damaged', gone: 'gone' }, AGAIN = ['unread', 'failed', 'notDone'], NAMED = 3;
const NOT_HERE = '.steward-board-more, .steward-board-actions, .steward-board-chips, .rail-job-add, .popover', AT_ONCE = 200;
export function createRailPick({ el, t, byId, rowOf = () => null, nameOf = id => id, isLive = () => false, tasks = () => [], taskOf = () => '', calls = {}, apply = () => {}, refresh = async () => {}, toast = () => {}, fail = () => {}, works = () => true, isAway = () => false, chosen = () => {} }) {
  const picked = new Set();
  let from = '', bar = null, busy = null, heard = null;
  const host = () => byId('railList'), rail = () => host()?.closest?.('.look-rail') || null;

  /* ───── choosing ───── */
  function mark(li) {
    const id = li.dataset.sessionId, yes = picked.has(id), tick = li.querySelector('.rail-tick');
    if (tick && tick.getAttribute('aria-checked') !== String(yes)) tick.setAttribute('aria-checked', String(yes));
    if (li.classList.contains('is-picked') !== yes) { li.classList.toggle('is-picked', yes); chosen(li); }
  }
  function changed() { if (!picked.size) from = ''; for (const li of host()?.querySelectorAll('li.steward-board-thread[data-session-id]') || []) mark(li); draw(); }
  function toggle(id) { if (!picked.delete(id)) picked.add(id); from = id; changed(); }
  // From the last one to this one, as they stand on the page. Lines of a part that is shut do not stand there, and where a choice that is over began counts no more.
  function reach(a, b) {
    const ids = [...(host()?.querySelectorAll('li.steward-board-thread[data-session-id]') || [])].filter(inSight).map(li => li.dataset.sessionId), x = ids.indexOf(a || from), y = ids.indexOf(b);
    if (y < 0) return;
    if (x < 0) { picked.add(b); from = b; } else for (const id of ids.slice(Math.min(x, y), Math.max(x, y) + 1)) picked.add(id);
    changed();
  }
  const ours = () => Boolean(bar?.contains(globalThis.document.activeElement));
  // The bar had the keyboard and is gone, or its buttons rested meanwhile: to the bar that is there now, or to the list.
  function home() {
    const at = globalThis.document.activeElement; if (at && at !== globalThis.document.body && at.isConnected && !at.disabled) return;
    const there = [...(host()?.querySelectorAll('.steward-board-thread-title, .rail-job-fold') || [])].filter(inSight);   // not the small box: with nothing chosen it is not to be seen
    (bar?.querySelector('button') || there.find(node => node.getAttribute('tabindex') === '0') || there[0])?.focus({ preventScroll: true });
  }
  function clear() {
    if (!picked.size) return false;
    const inside = ours(); picked.clear(); changed(); if (inside) home();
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
      bar?.remove(); bar = el('div', 'rail-picks'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', t('rail.pick.bar')); bar.dataset.away = String(away);
      const count = el('b', 'rail-picks-count'), shut = button('rail.pick.end', () => clear(), 'icon-btn'), cross = icon('close', 16);
      count.setAttribute('role', 'status'); shut.textContent = ''; if (cross) shut.append(cross); shut.title = t('rail.pick.end'); shut.setAttribute('aria-label', shut.title);
      bar.append(count, button(away ? 'rail.pick.back' : 'rail.pick.archive', () => void put([...picked], !away)), ...(away ? [] : [button('rail.pick.move', event => choose(event.currentTarget))]), button('rail.pick.delete', () => void remove([...picked]), 'look-danger'), shut);
      side.append(bar);
    }
    const text = t('rail.pick.count', { n: picked.size }); if (bar.firstChild.textContent !== text) bar.firstChild.textContent = text;
    for (const node of bar.querySelectorAll('button')) node.disabled = Boolean(busy);
  }

  /* ───── what is done with them ───── */
  // Says what came of it: [key, ids] each, what was done first and then what stayed, with the first three names; all of them in a window when there are more.
  // A name is taken before anything is done: afterwards its line may be gone.
  const teller = (ids, hint = '') => {   // hint: what the person can do about one that stayed
    const names = new Map(ids.map(id => [id, nameOf(id)])), listed = some => some.map(id => names.get(id) || '').filter(Boolean);
    return (did, stays, undo = null) => {
      const what = ([key, some, more]) => t('rail.pick.' + key, { n: some.length, ...more }), rest = stays.filter(([, some]) => some.length), bad = rest.some(([key]) => AGAIN.includes(key));
      const text = [...did.filter(([, some]) => some.length).map(what), ...rest.map(part => t('rail.pick.named', { what: what(part), names: listed(part[1].slice(0, NAMED)).join(t('common.listSeparator')) + (part[1].length > NAMED ? ' …' : '') }))].join(t('rail.pick.and'));
      const which = rest.some(([, some]) => some.length > NAMED) && { label: t('rail.pick.which'), onClick: () => window_(rest.map(part => [what(part), listed(part[1])]), hint) };
      if (text) toast(text, bad ? 'err' : '', [undo, which].filter(Boolean));
    };
  };
  function window_(parts, hint) {
    const body = el('div', 'confirm-body'), shut = el('button', '', t('common.close')); shut.type = 'button';
    for (const [title, names] of parts) { const list = el('ul', 'confirm-list'); for (const name of names) list.append(el('li', '', name)); body.append(el('p', '', title), list); }
    if (hint) body.append(el('p', 'muted', hint)); const modal = buildModal({ title: t('rail.pick.stayed'), body, foot: shut }); shut.onclick = () => modal.close();
  }
  // left: [{ id, reason }] → [[key, ids]], one for each reason; other: the word for what just did not work.
  function sorted(left, other) { const all = new Map(); for (const { id, reason } of left) { const key = STAYS[reason] || other; all.set(key, [...(all.get(key) || []), id]); } return [...all]; }
  const again = stays => stays.filter(([key]) => AGAIN.includes(key)).flatMap(([, ids]) => ids);
  // One thing at a time. A second press in the bar while the first is on its way does nothing, its buttons rest; "undo" stands elsewhere and waits for its turn.
  async function once(work, waits = false) {
    while (busy) { if (!waits) return; await busy; }
    const inside = ours(); busy = (async () => { try { await work(); } catch (error) { fail(error); } })(); draw();
    await busy; busy = null; draw(); if (inside) home();
  }
  const undo = work => ({ label: t('rail.pick.undo'), onClick: () => void once(work, true) });
  // These are done with; what did not work stays chosen, for another press. What the person chose meanwhile stays, too.
  const settle = async (ids, failed = []) => { for (const id of ids) if (!failed.includes(id)) picked.delete(id); changed(); apply(); await refresh(); apply(); };
  async function archive(ids, away, alone = false) {
    const tell = teller(ids), done = [], same = [], left = [];
    for (let at = 0; at < ids.length; at += AT_ONCE) {
      const part = ids.slice(at, at + AT_ONCE);
      try { const got = await calls.archive(part, away, alone); done.push(...got.done); same.push(...got.same || []); left.push(...got.left.filter(one => one.reason !== 'gone').map(one => ({ id: one.sessionId, reason: one.reason }))); }
      catch (error) { left.push(...ids.slice(at).map(id => ({ id, reason: 'failed' }))); if (!done.length) fail(error); break; }
    }
    const stays = sorted(left, 'notDone'); await settle(ids, again(stays));
    tell([[away ? 'archived' : 'returned', done], [away ? 'already' : 'alreadyBack', same]], stays, away && done.length ? undo(() => archive(done, false)) : null);
  }
  const put = (ids, away, alone = false) => once(() => archive(ids, away, alone));
  const remove = ids => once(async () => {
    const tell = teller(ids, t('rail.pick.alone')), why = id => (isLive(rowOf(id)) ? 'live' : calls.unsent(id) ? 'draft' : '');
    if (ids.some(id => isLive(rowOf(id)))) await refresh();   // perhaps only this page does not know yet that it has ended
    let go = ids.filter(id => !why(id)); const left = ids.filter(why).map(id => ({ id, reason: why(id) }));
    if (!go.length) return tell([], sorted(left, 'failed'));
    const known = new Map(go.map(id => [id, rowOf(id)?.turnSeq]));   // as it stood when the person was asked
    if (!await calls.sure(go.map(nameOf))) return;
    const late = go.filter(calls.unsent); left.push(...late.map(id => ({ id, reason: 'draft' }))); go = go.filter(id => !late.includes(id));   // something was written in another window meanwhile
    const { gone, stays } = go.length ? await calls.remove(go.map(id => ({ id, turnSeq: known.get(id) }))) : { gone: [], stays: [] }, kept = sorted([...left, ...stays], 'failed');
    await settle(ids, again(kept)); tell([['deleted', gone]], kept);
  });
  // fresh: the task was made for this. Nothing got into it, or all was taken back: it goes again.
  async function move(ids, task, title, fresh = false) {
    const tell = teller(ids), moved = [], failed = [];
    for (const id of ids) try { const got = await calls.attach(id, task); if (got.changed) moved.push([id, got.previousMissionId]); } catch { failed.push(id); }
    if (fresh && !moved.length) await calls.dissolve(task, title).catch(() => {});
    await settle(ids, failed);
    tell([['moved', moved.map(([id]) => id), { task: title }]], [['notDone', failed]], moved.length ? undo(async () => {
      const back = [], stuck = [];
      for (const [id, before] of moved) try { if ((await (before && before !== id ? calls.attach(id, before, task) : calls.detach(id, task))).changed) back.push(id); } catch { stuck.push(id); }
      if (fresh) await calls.dissolve(task, title).catch(() => {});
      await settle([]); tell([['movedBack', back]], [['notDone', stuck]]);
    }) : null);
  }
  // Which task: those that are there, the one used last first, and a new one by its name.
  function choose(anchor) {
    const ids = [...picked];
    popover(anchor, () => {
      const menu = el('div', 'look-list rail-tasks-menu'), make = el('form', 'rail-task-new'), name = el('input'), go = el('button', 'look-word', t('rail.pick.make'));
      for (const task of tasks()) { const item = el('button', 'look-item', task.title); item.type = 'button'; item.title = task.title; item.onclick = () => { closePopover(); void once(() => move(ids.filter(id => taskOf(rowOf(id) || {}) !== task.id), task.id, task.title)); }; menu.append(item); }
      name.type = 'text'; name.maxLength = 80; name.placeholder = t('rail.pick.newTask'); name.setAttribute('aria-label', name.placeholder); go.type = 'submit';
      make.append(name, go); make.onsubmit = event => { event.preventDefault(); const title = name.value.trim(); if (!title) { name.focus(); return; } closePopover(); void once(async () => move(ids, await calls.make(title), title, true)); };
      const box = el('div', 'rail-move'); box.append(...(menu.firstChild ? [menuKeys(menu)] : []), make); return box;
    }, { onOpen: node => { node.classList.add('rail-pop'); node.querySelector('button, input')?.focus(); } });
  }
  return Object.freeze({ hear, mark, toggle, reach, clear, draw, put, has: id => picked.has(id), on: () => picked.size > 0, size: () => picked.size });
}

// What was put away: how many there are (the list says it with each answer), and their rows while the person looks at them in place of the list.
//   read(more) → { missions, archived, older, archivedMark }: the newest part and so many more. The mark is another one as soon as one of them is another, has
//   another name or went on, also when their number is the same: then they are read again.
//   state      loading | failed | ready; the way back is there in each of them (rail-list.js)
const MORE = 500, MOST = 2000;
export function createAway({ read = async () => null, changed = () => {} } = {}) {
  let count = 0, mark = '', drawn = '', rows = null, state = '', asked = 0, reading = 0, more = 0, left = 0;
  async function ask() {
    const mine = reading = asked += 1, before = mark; if (!rows.length && state !== 'loading') { state = 'loading'; changed(); }
    const got = await Promise.resolve().then(() => read(more)).catch(() => null); if (mine !== asked || !rows) return;
    reading = 0;
    if (!Array.isArray(got?.missions)) { state = 'failed'; changed(); return; }
    count = Number(got.archived) || 0; drawn = got.archivedMark || ''; left = Number(got.older) || 0; state = 'ready'; rows = count ? got.missions : null; changed();   // the last one was put back: the list itself again
    if (rows && mark !== before && mark !== drawn) void ask();   // one more change came while it was read
  }
  return Object.freeze({
    count: () => count, rows: () => rows, state: () => state, left: () => left, full: () => more >= MOST,
    told(number, now = '') { count = Math.max(0, Number(number) || 0); mark = String(now); if (rows && !reading && (state === 'failed' || mark !== drawn)) void ask(); },
    show(on) { if (on && rows) { if (state === 'failed') void ask(); return; } if (!on && !rows) return; rows = on ? [] : null; state = ''; more = left = reading = 0; asked += 1; if (on) void ask(); else changed(); },
    again() { if (rows) void ask(); },
    older() { if (rows && left && more < MOST) { more += MORE; void ask(); } },
  });
}
