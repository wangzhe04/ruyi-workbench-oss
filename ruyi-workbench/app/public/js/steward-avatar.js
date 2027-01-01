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

// 一次性的动作：放一个类，它自己的动画播完就摘掉。只认自己那段动画的结束 —— 眼睛与记号的动画也会冒泡到 host 上，
// 不认名字的话，点头会被别的动作截断。摘掉之后，头像搬到最新一条话旁边时不会再播一遍。
const ONCE = Object.freeze({ 'sa-arrive': 'is-arriving', 'sa-pulse': 'pulse', 'sa-shake': 'shake', 'sa-nod': 'is-nudged', 'sa-still': 'is-nudged' });
const watched = new WeakSet();
function watch(host) {
  if (watched.has(host)) return;
  watched.add(host);
  host.addEventListener('animationend', event => { if (ONCE[event.animationName]) host.classList.remove(ONCE[event.animationName]); });
  host.addEventListener('animationstart', repeat);
}
// 会重复的动作（眨眼、看一眼、抬一下）只有动的那一段是动画，播完再把它排到下一轮：从这一轮开始的时刻往后整数轮，已经错过的跳过。
// 中间那几秒没有动画在跑，浏览器不用每一帧重算样式；不用计时器，页面藏起来、动作被别的状态换掉时它自己就停了。
// 页面藏着或卡住时，一段动作可能没被画出来就播完了，开始和结束这时才一起报到：播完的也要接着排（样式里的 forwards 让它还找得到），
// 也不能从「知道它播完」那一刻算起，不然几个动作会挤到一起。
const repeating = new WeakSet();
function repeat({ target, animationName }) {
  const every = Number(getComputedStyle(target).getPropertyValue('--sa-every'));
  const one = every > 0 && !ONCE[animationName] && target.getAnimations?.().find(animation => animation.animationName === animationName);
  if (!one || repeating.has(one)) return;
  repeating.add(one);
  const again = () => {
    if (!target.isConnected || one.playState !== 'finished') return;   // 已经排好下一轮的那一段，它的 finish 还可能再到一次
    const { delay, endTime } = one.effect.getComputedTiming(), now = document.timeline.currentTime, began = one.startTime ?? now - endTime;
    one.play(); one.startTime = began + every * Math.max(1, Math.ceil((now - began - delay) / every));
  };
  one.addEventListener('finish', again);
  if (one.playState === 'finished') again();
}
function playOnce(host, name) {
  watch(host);
  host.classList.remove(name);
  void host.offsetWidth;   // 同一帧里摘了又加，不重排的话动画不会重放
  host.classList.add(name);
}
// 线程回报时点一下头。它不是又一个状态，data-state 一个字不变。
export function nodStewardFigure(host) {
  if (!host) return false;
  playOnce(host, 'is-nudged');
  return true;
}
// 刚进入「等你」或「出错」时的那一下。
export function greetStewardState(host, state) {
  host.classList.remove('pulse', 'shake');
  if (state === 'waiting_you') playOnce(host, 'pulse');
  else if (state === 'error') playOnce(host, 'shake');
}

// 把 host 里的人换成 state 的样子，并把 data-state 写上（颜色与动作照它选）。sizes：L 用在 40px 以上、M 用在 24～39px、S 用在更小处；给两份时由样式层按所在位置显示一份。
// 同一状态再画一次什么都不做：轮询每一拍都会走到这里，重画会打断正在播的动作。
export function showStewardFigure(host, state, sizes = ['L', 'M']) {
  const known = Object.hasOwn(STEWARD_FIGURE.L, state) && state !== 'viewBox' ? state : 'idle';
  host.dataset.state = known;
  watch(host);
  if (host.dataset.figure === known) return;
  if (host.dataset.figure) playOnce(host, 'is-arriving');
  host.replaceChildren(...sizes.map(size => buildFigure(known, size)));
  host.dataset.figure = known;
}
