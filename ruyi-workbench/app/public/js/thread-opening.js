'use strict';

// thread-opening.js — 点了一条线程、它还没读出来的那一小段。
// 一点就有反应：线程头当场写上它的名字，左栏当场选中它；内容等服务端回话再换。
// 这段时间页面手上还是上一条（state.currentSession），所以：
//   · 线程头、对话、输入框旁边的按钮不收点击：写着乙的名字、改到甲身上，是真出过的错（session-experience.js openSession）；
//   · 接着打的字归刚点的那一条（composer-drafts.js 听 ruyi:thread-opening）；按了回车的，等它打开再说（chat-stream-runtime.js sendPrompt）。
// 没打开：名字、选中、字都回到上一条。
// 等了 patience 毫秒还没读出来：名字、选中、按钮先还给手上这条（它可能正在跑，要停得下来），打给那条的字留在那条名下；读出来了照样换过去。
const HELD = ['#threadHead', '#lookProcessBtn', '#lookResultBtn', '.look-say', '#composerMoreBtn', '#messages', '#autonomyBar', '#missionBar', '#stepBar', '#resumeBanner', '#composerHint', '.composer-actions', '#turnActivityBar', '#threadConsent', '#secondFolderLine', '#memoryFolderLine', '#ownCopyLine', '#modelLine', '#memoryFolderPanel', '#memoryOtherList'];

// 屏上是哪条线程的对话：点了、还没读出来的那一条不算，手上的上一条也不算（人正要离开它）。
export const talkOnScreen = state => { const own = state?.currentSession, next = state?.openingThread; return own && (!next || next.id === own.id) ? { id: own.id, turnSeq: roundsHeld(own, state.resumable) } : null; };
// 读出来的一份对话说完了几轮：读的时候还在跑的那一轮，回答还没写完，不算。
export function roundsHeld(session, resumable) { return Number(session?.turnSeq) - (resumable?.live === true ? 1 : 0); }

export function createThreadOpening({ state, repaint, documentRef = globalThis.document, patience = 4000 }) {
  const rowOf = id => { const row = (state.sessions || []).find(item => item && item.id === id); return { id, title: row?.displayTitle || row?.title || '' }; };
  const say = (name, detail) => documentRef.dispatchEvent(new CustomEvent(name, { detail, cancelable: name === 'ruyi:thread-slow' }));
  function hold(on) { for (const which of HELD) { const node = documentRef.querySelector(which); if (node) node.inert = on; } }
  let coming = null;   // 要等的那一次。打开了、输入框还没换手的那一拍也算在内：框里那时还是上一条的话
  function begin(id, seq) {
    if (state.currentSession?.id === id) { if (state.openingThread) back(); return; }   // 又点回手上这条：没有要等的
    const before = state.openingThread, opening = { id, seq, row: rowOf(id) };
    opening.done = new Promise(resolve => { opening.settle = resolve; });
    state.openingThread = coming = opening;
    clearTimeout(before?.limit); before?.settle(false);
    const stands = Boolean(state.currentSession || state.newTask);   // 新任务那一页也算：在那里选模型、权限会给它建一条，人点的却是另一条
    hold(stands);   // 什么都没有：没有会点错的
    say('ruyi:thread-opening', { id });
    const late = () => { if (say('ruyi:thread-slow', { id }) !== false) back(); else opening.limit = setTimeout(late, patience); };   // js/thread-beside.js：管家旁边原来没有线程，就没有可还的那一条
    if (stands) opening.limit = setTimeout(late, patience);
    repaint();
  }
  // 不等了，回到手上这条：刚才接着打的字、贴的文件仍是给点过的那条的，和又去点了第三条时一样。
  function back() {
    say('ruyi:thread-opening', { id: state.currentSession?.id || '' });
    fail();
  }
  // 打开了、没打开、或者被「新建」取代。只认自己那一次：后点的那条开始时，前一次已经不作数。
  function end(seq) {
    const opening = state.openingThread;
    if (!opening || opening.seq !== seq) return;
    const landed = state.currentSession?.id === opening.id;
    if (landed) cancel(true); else fail();
  }
  function fail() {
    cancel();
    say('ruyi:thread-not-created');   // 接着打的字回到原来那条
    repaint();
  }
  function cancel(landed = false) {
    const opening = state.openingThread;
    if (!opening) return;
    state.openingThread = null; clearTimeout(opening.limit); if (!landed) coming = null;
    hold(false);
    setTimeout(() => { if (coming === opening) coming = null; opening.settle(landed); }, 0);   // 输入框换手排在上一拍（announceThreadShown），等它换完
  }
  // 按了「新建」：刚点的那条不等了。它的字由 composer-drafts.js 自己安置（ruyi:thread-creating）。
  function drop() { if (state.openingThread) { cancel(); repaint(); } }
  return Object.freeze({ begin, end, drop, waiting: () => coming?.done || null });
}
