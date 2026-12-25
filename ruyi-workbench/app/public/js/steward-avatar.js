'use strict';
// 管家的样子：一头卷发、两只眼睛，旁边一个小记号。换状态就换图，图形全部来自 steward-figure.js（由
// dev-harness/brand-generate.js 写入）；颜色与动作在 css/views/steward-avatar.css。
//
// 状态只由 steward-presence.js 的 derivePresence() 判，这里不判、也不记。画过「做好了」这一态，但页面不用它：
// 程序只知道一轮回答结束了，不知道事情做没做好 —— 见 docs/branding/source/README.md。
import { STEWARD_FIGURE } from './steward-figure.js';

const NS = 'http://www.w3.org/2000/svg';

function node(tag, attributes, children = []) {
  const out = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attributes)) out.setAttribute(name, value);
  out.append(...children);
  return out;
}

function buildFigure(state, size) {
  const drawing = STEWARD_FIGURE[size][state];
  const parts = [node('g', { class: 'sa-figure' }, [
    node('path', { class: 'sa-hair', d: drawing.hair }),
    node('g', { class: 'sa-look' }, drawing.eyes.map(d => node('path', { class: 'sa-eye', d }))),
  ])];
  if (drawing.sign) parts.push(node('path', { class: `sa-sign sa-${drawing.tone}`, d: drawing.sign }));
  return node('svg', { class: 'sa-svg', 'data-size': size, viewBox: STEWARD_FIGURE[size].viewBox, 'aria-hidden': 'true' }, parts);
}

// 把 host 里的人换成 state 的样子。sizes：L 用在 40px 以上、M 用在 24～39px、S 用在更小处；给两份时由样式层按所在位置显示一份。
// 同一状态再画一次什么都不做：轮询每一拍都会走到这里，重画会打断正在播的动作。
export function showStewardFigure(host, state, sizes = ['L', 'M']) {
  if (!host || typeof host.replaceChildren !== 'function') return '';
  const known = Object.hasOwn(STEWARD_FIGURE.L, state) && state !== 'viewBox' ? state : 'idle';
  if (host.dataset.figure === known) return known;
  host.replaceChildren(...sizes.map(size => buildFigure(known, size)));
  host.dataset.figure = known;
  return known;
}
