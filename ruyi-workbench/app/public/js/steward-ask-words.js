'use strict';

// 管家右栏「你的回答」里写了一半的话，是写给哪一道题的（3.3 走查 switches 第 3 条）。
// 题会在手底下换：在别的窗口答掉了、管家答了、到点了，线程接着问下一道。框还是那一个、字也还在，修前回车就把写给上一题的话当成
// 这一题的答案交了，模型立刻收到，收不回来。现在：第一个字落下时记住那道题；换了题，字留着、写明是回答哪一题的，回车不送。
// 人看过新题，按「就用它回答这一题」才算数。换线程时连同字一起存（steward-drawer.js 的草稿）。
//
// 一道题 = { id, text }。只有口头问句时没有 id；同一道题先看见字、后拿到 id，算同一道。
import { el } from './util.js';
import { t } from './i18n.js';

const same = (a, b) => Boolean(a && b) && (a.id && b.id ? a.id === b.id : a.text === b.text);
const OLD_TEXT_MAX = 120;
// ask：卡片上摆的（asksYouFrom）；pending：手上那条正式待决的原件。
export const askOfBox = (ask, pending) => ask && ['question', 'soft'].includes(ask.kind)
  ? { id: String(pending?.type) === 'question' ? String(pending.id || '') : '', text: ask.texts.join(' ') } : null;

export function createAskWords({ byId, now }) {
  const box = () => byId('stewardDrawerAskInput'), line = () => byId('stewardDrawerAskOld');
  let begun = null, shown = null;   // 这些字写给谁；框上面此刻（或最后一次）摆的是哪一道
  const written = () => String(box()?.value || '').trim();
  function settle(ask) {
    if (!written()) begun = null;
    else if (!begun) begun = shown || ask;   // 字是代码放进去的（没有按键）：算写给摆着的那一道
    if (begun && ask && same(begun, ask)) begun = ask;
    if (ask) shown = ask;
  }
  const strange = (ask = now()) => { settle(ask); return Boolean(begun && ask && !same(begun, ask)); };
  function paint() {
    const ask = now(), host = line(), other = strange(ask);
    if (!host) return;
    host.hidden = !other;
    const key = other ? JSON.stringify([begun, ask]) : '';
    if (host.dataset.words === key) return;
    host.dataset.words = key;
    if (!other) { host.replaceChildren(); return; }
    const text = begun.text.length > OLD_TEXT_MAX ? begun.text.slice(0, OLD_TEXT_MAX) + '…' : begun.text;
    const use = el('button', 'steward-drawer-link', t('stewardShell.drawer.askWordsUse'));
    use.type = 'button'; use.onclick = () => { begun = shown; paint(); box()?.focus({ preventScroll: true }); };
    host.replaceChildren(el('span', '', t(text ? 'stewardShell.drawer.askWordsOther' : 'stewardShell.drawer.askWordsEarlier', { question: text })), document.createTextNode(' '), use);
  }
  return {
    paint, strange,
    typed: () => settle(null),
    // 草稿：离开一条线程时连同字一起带走（{ text, words } 或 null），回来时放回。
    take: () => { settle(null); const text = String(box()?.value || ''), words = begun; begun = shown = null; if (box()) box().value = ''; return text ? { text, words } : null; },
    put: kept => { if (box() && !box().value) { box().value = kept?.text || ''; begun = kept?.words || null; shown = null; } },
  };
}
