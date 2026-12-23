'use strict';
// prompt-press.js — 「允许／拒绝」按得准。
// 名单会自己变（新来一条、别处批掉一条），按钮就可能在手底下换成另一条的。规矩两条：
//   · 名单刚变的 PRESS_SETTLE_MS 之内按了不算（双击的第二下、手已经在半路上的那一下都落在这里）；
//   · 鼠标／手指：按下那一刻指着谁，松开时才算谁。键盘与读屏没有「按下」这一刻，只看前一条。
// 小窗（prompt-queue.js）与管家右栏（steward-drawer.js）共用。零 DOM 查询、零计时器。

export const PRESS_SETTLE_MS = 600;

export function createPressGuard({ now = () => Date.now(), settleMs = PRESS_SETTLE_MS } = {}) {
  let changedAt = -Infinity, down = null;
  const settled = () => now() - changedAt >= settleMs;
  return Object.freeze({
    settled,
    // 屏上的名单换过了：按钮挪过位置，或换了主人。
    changed() { changedAt = now(); down = null; },
    watch(button, id) { button.onpointerdown = () => { down = settled() ? String(id) : ''; }; return button; },
    // event 缺席 = 程序自己调的（不是有人按下去的）。
    accepts(id, event) {
      const pressed = down;
      down = null;
      if (!event) return true;
      if (!settled()) return false;
      return !event.detail || pressed === String(id);
    },
  });
}
