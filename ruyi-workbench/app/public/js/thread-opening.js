'use strict';

// thread-opening.js — 点了一条线程、它还没读出来的那一小段。
// 一点就有反应：线程头当场写上它的名字，左栏当场选中它；内容等服务端回话再换。
// 这段时间页面手上还是上一条（state.currentSession），所以：
//   · 线程头、对话、输入框旁边的按钮不收点击：写着乙的名字、改到甲身上，是真出过的错（session-experience.js openSession）；
//   · 接着打的字归刚点的那一条（composer-drafts.js 听 ruyi:thread-opening）；按了回车的，等它打开再说（chat-stream-runtime.js sendPrompt）。
// 没打开：名字、选中、字都回到上一条。
const HELD = ['#threadHead', '#messages', '#autonomyBar', '#missionBar', '#stepBar', '#resumeBanner', '#composerHint', '.composer-actions'];

export function createThreadOpening({ state, repaint, documentRef = globalThis.document }) {
  const rowOf = id => { const row = (state.sessions || []).find(item => item && item.id === id); return { id, title: row?.displayTitle || row?.title || '' }; };
  const say = (name, detail) => documentRef.dispatchEvent(new CustomEvent(name, { detail }));
  function hold(on) { for (const which of HELD) { const node = documentRef.querySelector(which); if (node) node.inert = on; } }
  function begin(id, seq) {
    if (state.currentSession?.id === id) { if (state.openingThread) fail(); return; }   // 又点回手上这条：没有要等的
    const before = state.openingThread, opening = { id, seq, row: rowOf(id) };
    opening.done = new Promise(resolve => { opening.settle = resolve; });
    state.openingThread = opening;
    before?.settle(false);
    hold(Boolean(state.currentSession));   // 手上还没有线程：没有会点错的
    say('ruyi:thread-opening', { id });
    repaint();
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
    state.openingThread = null;
    hold(false);
    setTimeout(() => opening.settle(landed), 0);   // 输入框换手排在上一拍（announceThreadShown），等它换完
  }
  // 按了「新建」：刚点的那条不等了。它的字由 composer-drafts.js 自己安置（ruyi:thread-creating）。
  function drop() { if (state.openingThread) { cancel(); repaint(); } }
  return Object.freeze({ begin, end, drop, waiting: () => state.openingThread?.done || null });
}
