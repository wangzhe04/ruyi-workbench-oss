'use strict';
import { apiErrorInfo } from './net.js';

// Threads are deleted: one in its own menu, or several at once (rail-pick.js). What the page does about it is the same.
//   refresh()  the lists from the service    render()  the list on the left as it is now    syncPresence()  no thread is open any more    after()  the middle of the page
// → true, or the code of what stood in the way. state.sessionRemoval is what the list on the left draws by (steward-board.js removalOf).

// A single thread was not deleted because it is at work, and the page has said so. Who deletes it once more within a minute means it.
const toldNotDeleted = new Map(), toldLately = id => { const at = toldNotDeleted.get(id); toldNotDeleted.delete(id); return Date.now() - at < 60000; };
const PART = 50;

export function createThreadRemoval({ api, t, toast, state, apiErrText, refresh, render, syncPresence = () => {}, after = async () => {} }) {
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
  // It is gone: its line at once, and with it what this page keeps for it (drafts, files, being there). 走查 S-04：当前会话没了，在场信号别停在已删的线程上
  function threadGone(id) {
    const removal = sessionRemoval(); removal.pending.delete(id); removal.done.add(id);
    if (state.currentSession?.id === id) { state.currentSession = null; syncPresence(); }
    document.dispatchEvent(new CustomEvent('ruyi:thread-gone', { detail: { id } }));
  }
  // resting, turnSeq: only while it rests, and only if it has not gone on since this round; the service looks at it again (13cg). Only "it is at work" is
  // overruled by pressing once more; that it went on, or cannot be read, is asked anew each time. → true, or the code of what stood in the way
  async function removeSession(id, { resting = false, turnSeq } = {}) {
    const removal = sessionRemoval(); if (removal.pending.has(id)) return 'pending';
    removal.pending.add(id);
    render();
    try {
      await api(`/api/sessions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-http-method': 'DELETE' }, body: JSON.stringify(resting && !toldLately(id) ? { resting, turnSeq } : {}) });
    } catch (e) {
      removal.pending.delete(id);
      render(); const code = apiErrorInfo(e).code || 'failed', stays = ['session.at_work', 'session.went_on', 'session.unread_now'].includes(code);
      if (code === 'session.at_work') toldNotDeleted.set(id, Date.now());
      toast(stays ? apiErrText(e) : t('session.delete.failed', { reason: apiErrText(e) }), stays ? '' : 'err'); if (stays) { void refresh().catch(() => {}); document.dispatchEvent(new CustomEvent('ruyi:rows-stale')); }   // the row that was pressed knew less than the service
      return code;
    }
    threadGone(id); await refresh(); await after();
    return true;
  }
  // Several at once (rail-pick.js, which says what came of it): the service judges each in the step that deletes it (13cg). No answer: then the list says which are gone.
  async function removeThreads(threads) {
    const removal = sessionRemoval(), gone = [], stays = []; for (const { id } of threads) removal.pending.add(id);
    render();
    try {
      for (let at = 0; at < threads.length; at += PART) {
        const got = await api('/api/session/remove', { method: 'POST', body: JSON.stringify({ threads: threads.slice(at, at + PART).map(({ id, turnSeq }) => ({ sessionId: id, turnSeq: Number(turnSeq) || 0 })) }) });
        for (const id of got.done) { threadGone(id); gone.push(id); }
        for (const { sessionId: id, reason } of got.left) { if (reason === 'gone') threadGone(id); else removal.pending.delete(id); stays.push({ id, reason }); }
      }
    } catch { /* below */ }
    await refresh().catch(() => {}); await after().catch(() => {}); const told = new Set([...gone, ...stays.map(one => one.id)]), there = new Set(state.sessions.map(one => one.id));
    for (const { id } of threads) if (!told.has(id)) { if (there.has(id)) { removal.pending.delete(id); stays.push({ id, reason: 'failed' }); } else { threadGone(id); gone.push(id); } }
    render(); return { gone, stays };
  }
  return Object.freeze({ sessionRemoval, threadGone, removeSession, removeThreads });
}
