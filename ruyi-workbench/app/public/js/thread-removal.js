'use strict';
import { apiErrorInfo } from './net.js';
import { NEW_TASK, newTaskOpen } from './new-task.js';

// Threads are deleted: one in its own menu, or several at once (rail-pick.js). What the page does about it is the same.
//   refresh()  the lists from the service    render()  the list on the left as it is now    after()  the middle of the page once more
//   syncPresence()  no thread is open any more    emptied()  what stands there instead, at this moment: later the person can have begun something else
//   drafts()  what is written (composer-drafts.js); null in the look of today, where it goes with the thread    elsewhere(id)  the open one turns out to have gone a while ago (gone-elsewhere.js)
// → true, or the code of what stood in the way. state.sessionRemoval is what the list on the left draws by (steward-board.js removalOf).

// A single thread was not deleted because it is at work, and the page has said so. Who deletes it once more within a minute means it.
const toldNotDeleted = new Map(), toldLately = id => { const at = toldNotDeleted.get(id); toldNotDeleted.delete(id); return Date.now() - at < 60000; };
const PART = 50;

export function createThreadRemoval({ api, t, toast, state, apiErrText, refresh, render, syncPresence = () => {}, emptied = () => {}, drafts = () => null, elsewhere = () => {}, after = () => {} }) {
  // 128f-⑫（用户 2026-09-19「删除线程没有及时的界面反馈，要点别处才刷新消失」）：删除要有三拍反馈 ——
  // 点下去这一行立刻变灰（请求在飞）；服务端删完立刻不画（不等 /api/missions）；删不掉就恢复原样并说清原因。
  // 修前三拍都没有：请求在飞时行一动不动；删完左栏按旧行重画（管家视角还不补拉）；失败是一个没人接的 rejection。
  // 状态记在 state.sessionRemoval（左栏那一份渲染 steward-board.js 读它，见 removalOf 头注）。
  function sessionRemoval() {
    if (!state.sessionRemoval || !(state.sessionRemoval.pending instanceof Set) || !(state.sessionRemoval.done instanceof Set)) {
      state.sessionRemoval = { pending: new Set(), done: new Set() };
    }
    return state.sessionRemoval;
  }
  // What stood in its box when "delete" was pressed goes with it. What is written or added after that was not meant for a thread that goes (the files: attachment-tray.js).
  const written = new Map(), wordsFor = id => drafts()?.draftOf(id) || '';
  function leaves(ids) {
    for (const id of ids) { sessionRemoval().pending.add(id); written.set(id, wordsFor(id)); }
    if (drafts()) document.dispatchEvent(new CustomEvent('ruyi:thread-leaves', { detail: { ids } })); render();
  }
  function remains(id) { sessionRemoval().pending.delete(id); heard.delete(id); if (!unsure.has(id)) written.delete(id); }
  // It is gone: its line at once, and with it what this page keeps for it (drafts, files, being there). 走查 S-04：当前会话没了，在场信号别停在已删的线程上
  function threadGone(id) {
    const open = state.currentSession?.id === id, later = written.has(id) && written.get(id) !== wordsFor(id) ? wordsFor(id) : '';
    remains(id); unsure.delete(id); sessionRemoval().done.add(id); state.sessions = (state.sessions || []).filter(row => row.id !== id);
    if (open) { state.currentSession = null; syncPresence(); }
    document.dispatchEvent(new CustomEvent('ruyi:thread-gone', { detail: { id } }));
    if (open) emptied();
    if (later) if (open && newTaskOpen()) drafts().goesAlong(); else drafts().write(NEW_TASK, [wordsFor(NEW_TASK), later].filter(Boolean).join('\n'));   // it stays in the box, or waits for the next task where another thread comes now
  }
  // No answer came. Then only the service can say which are gone: by its news (heard), or by a list that it gives now. One that could not be had says nothing, and
  // neither does one that never had them (it leaves out what is damaged). One that is still there can go yet: it is asked for again when the connection is back.
  const unsure = new Set(), heard = new Set(), hear = ({ sessionId } = {}) => { if (sessionRemoval().pending.has(sessionId)) heard.add(sessionId); };
  async function goneOf(ids, again = false) {
    const known = new Set([state.currentSession, ...state.sessions || []].map(row => row?.id)), asked = ids.filter(id => !heard.has(id) && (again || known.has(id)));
    const there = asked.length ? await api('/api/sessions').then(got => new Set(got.sessions.map(row => row.id))).catch(() => null) : null;
    for (const id of asked) if (there && (again || !there.has(id))) unsure.delete(id); else unsure.add(id);
    return ids.filter(id => heard.has(id) || there && asked.includes(id) && !there.has(id));   // the news can have come while the list was asked for
  }
  async function askAgain() {
    const gone = unsure.size ? await goneOf([...unsure], true) : [], open = state.currentSession?.id; if (!gone.length) return;
    for (const id of gone) if (id === open) elsewhere(id); else threadGone(id);
    render(); await refresh().catch(() => {});
  }
  // resting, turnSeq: only while it rests, and only if it has not gone on since this round; the service looks at it again (13cg). Only "it is at work" is
  // overruled by pressing once more; that it went on, or cannot be read, is asked anew each time. → true, or the code of what stood in the way
  async function removeSession(id, { resting = false, turnSeq } = {}) {
    if (sessionRemoval().pending.has(id)) return 'pending';
    leaves([id]);
    try {
      await api(`/api/sessions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-http-method': 'DELETE' }, body: JSON.stringify(resting && !toldLately(id) ? { resting, turnSeq } : {}) });
    } catch (e) {
      const code = apiErrorInfo(e).code || 'failed', stays = ['session.at_work', 'session.went_on', 'session.unread_now'].includes(code);
      if (stays || !(await goneOf([id])).length) {
        remains(id); render(); if (code === 'session.at_work') toldNotDeleted.set(id, Date.now());
        toast(stays ? apiErrText(e) : t('session.delete.failed', { reason: apiErrText(e) }), stays ? '' : 'err'); if (stays) { void refresh().catch(() => {}); document.dispatchEvent(new CustomEvent('ruyi:rows-stale')); }   // the row that was pressed knew less than the service
        return code;
      }
    }
    threadGone(id); render(); await refresh().catch(() => {}); await after();
    return true;
  }
  // Several at once (rail-pick.js, which says what came of it): the service judges each in the step that deletes it (13cg).
  async function removeThreads(threads) {
    const gone = [], stays = []; leaves(threads.map(one => one.id));
    try {
      for (let at = 0; at < threads.length; at += PART) {
        const got = await api('/api/session/remove', { method: 'POST', body: JSON.stringify({ threads: threads.slice(at, at + PART).map(({ id, turnSeq }) => ({ sessionId: id, turnSeq: Number(turnSeq) || 0 })) }) });
        for (const id of got.done) { threadGone(id); gone.push(id); }
        for (const { sessionId: id, reason } of got.left) { if (reason === 'gone') threadGone(id); else remains(id); stays.push({ id, reason }); }
      }
    } catch { /* below */ }
    const told = new Set([...gone, ...stays.map(one => one.id)]), lost = threads.map(one => one.id).filter(id => !told.has(id)), went = lost.length ? await goneOf(lost) : [];
    for (const id of lost) if (went.includes(id)) { threadGone(id); gone.push(id); } else { remains(id); stays.push({ id, reason: 'failed' }); }
    render(); await refresh().catch(() => {}); await after();
    return { gone, stays };
  }
  return Object.freeze({ sessionRemoval, threadGone, removeSession, removeThreads, askAgain, hear });
}
