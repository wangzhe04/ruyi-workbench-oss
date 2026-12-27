'use strict';

// command-palette.js — 命令面板（Ctrl+K）的排序与分组。纯函数，不碰 DOM；画法与各条动作仍在 navigation-controls.js。
// 修前面板是一条平的清单：十几条引擎排在前面，线程只列最近 12 条、还埋在最底下，也看不出哪条在等你。
// 现在它首先是「去哪条线程」：等你的排最前，其次在跑的、最近的；动作、设置各一组；模型放最后。

export const PALETTE_GROUPS = Object.freeze(['waiting', 'threads', 'actions', 'settings', 'models', 'search']);
export const PALETTE_RECENT_THREADS = 8;   // 没输入时只列最近这么多条；一输入就在全部线程里找

const fold = text => String(text || '').toLowerCase();
// 空格分开的每个词都要命中；名字以它开头的排前面，其余保持原来的次序。
export function paletteScore(entry, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const label = fold(entry.label), hay = label + ' ' + fold(entry.keywords);
  if (!words.every(word => hay.includes(word))) return -1;
  return label.startsWith(words[0]) ? 2 : label.includes(words[0]) ? 1 : 0;
}

// entries: [{ group, label, hint?, keywords?, state?, typed?, run }]，已按各组自己的先后排好。
export function rankPalette(entries, query = '') {
  const q = String(query || '').trim();
  const out = [];
  for (const group of PALETTE_GROUPS) {
    let rows = entries.filter(entry => entry && entry.group === group);
    if (!q) {
      if (group === 'search') continue;
      rows = rows.filter(entry => !entry.typed);   // only for who looks for it by name
      if (group === 'threads') rows = rows.filter(entry => !entry.current).slice(0, PALETTE_RECENT_THREADS);   // 你就在这条里，不用再列它；第一条于是是「上一条」
    } else if (group !== 'search') {
      rows = rows.map((entry, index) => ({ entry, index, score: paletteScore(entry, q) })).filter(row => row.score >= 0)
        .sort((a, b) => (b.score - a.score) || (a.index - b.index)).map(row => row.entry);
    }
    out.push(...rows);
  }
  return out;
}
