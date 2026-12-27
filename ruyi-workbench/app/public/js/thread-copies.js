'use strict';

// thread-copies.js — 点回刚看过的线程：手上那几条消息不再取一遍。
// 离开一条线程时留下它的消息；再打开时带上服务端给它们的戳去问（chat-stream-runtime.js knownMessagesFor），服务端说前面没变，只回后来多的几条；
// 说不出（历史被改写过、隐私还原着、没有戳）就回整份。所以手上这份从不自己作数，线程的其余部分每次都是新的。
// 没有留下的，走条件 GET：管家右栏读的是同一个地址，它刚读过、没变，就不再传一遍。

import { knownMessagesFor, spliceSessionDelta } from './chat-stream-runtime.js';
import { estimateMessageRenderWeight } from './turn-narrative.js';

export const KEPT_THREADS = 6;
export const KEPT_CHARS = 24_000_000;   // 文字大约这么多就不再多留；一条很长的线程可以占去全部

export function createThreadCopies({ api, documentRef = globalThis.document, later = run => setTimeout(run, 0), most = KEPT_THREADS, chars = KEPT_CHARS }) {
  const kept = new Map();   // id → { session, weight }，最久没用的在前面
  // 数一条长线程有多少字要走一遍它的消息：等新的那条画出来以后再数。
  function trim() {
    let total = 0;
    for (const [id, copy] of [...kept].reverse()) {
      copy.weight ??= estimateMessageRenderWeight(copy.session.messages, chars + 1);
      const first = !total;
      total += copy.weight;
      if (total > chars && !first) kept.delete(id);
    }
  }
  function keep(session) {
    const id = String(session?.id || '');
    if (!id) return;
    kept.delete(id);
    if (!knownMessagesFor(session)) return;   // 没有服务端的戳：留着也没法问
    kept.set(id, { session: { id, messages: session.messages }, weight: null });
    while (kept.size > most) kept.delete(kept.keys().next().value);
    later(trim);
  }
  // 回来的与 GET /api/sessions/:id?view=transcript 同形。会话对象和消息数组是调用方自己的：页面会改它们，条件 GET 记着的那份不能跟着变。
  async function read(id) {
    const ask = typeof api.conditional === 'function' ? api.conditional : api, path = `/api/sessions/${encodeURIComponent(id)}?view=transcript`;
    const mine = kept.get(String(id))?.session, known = mine && knownMessagesFor(mine);
    if (known) {
      const prefix = mine.messages, res = spliceSessionDelta(prefix, await ask(`${path}&fromIndex=${known.count}&prefixStamp=${encodeURIComponent(known.stamp)}`));
      if (res) return own(res);
    }
    return own(await ask(path));
  }
  function own(res) {
    const messages = res?.session?.messages;
    if (!Array.isArray(messages)) return res;
    const stamp = res.messagesStamp || knownMessagesFor(res.session)?.stamp;
    return { ...res, ...(stamp ? { messagesStamp: stamp } : {}), session: { ...res.session, messages: messages.slice() } };
  }
  documentRef?.addEventListener?.('ruyi:thread-gone', event => { kept.delete(String(event.detail?.id || '')); });
  return Object.freeze({ keep, read, held: () => [...kept.keys()] });
}
