// The words and the thoughts of a turn. A stretch that is finished is drawn by one function, in the stored answer
// (chat-static-renderer.js) and in the running turn (chat-stream-runtime.js). One that is still being written is only added to, once for
// each picture, and is read as Markdown when it is finished, not before.
import { markedIn, quiet } from './turn-folds.js';

// Formatting is synchronous in marked / sanitizer / highlight.js. Beyond this size the words stay as they are, so that one answer cannot
// monopolize dragging and scrolling when it is finished or opened again.
export const MARKDOWN_SYNC_MAX_CHARS = 48_000;

// A finished stretch, into its bubble. bind(): what belongs between the words and their code blocks (where they are stored).
export function createWordsWriter({ renderMarkdown, highlightIn }) {
  return function writeWords(bubble, text, bind = () => {}) {
    if (text.length > MARKDOWN_SYNC_MAX_CHARS) { bubble.classList.add('plain'); bubble.textContent = text; return; }
    bubble.classList.add('md'); bubble.innerHTML = renderMarkdown(text); bind(); highlightIn(bubble);
  };
}

// When the person lets go of what he has marked in `node`: nothing in it is marked and the mouse is not down on it, he may be about to
// mark something else.
export function whenLetGo(node, work) {
  const over = new AbortController();
  const look = () => { if (over.signal.aborted || node.isConnected && (markedIn(node) || node.matches(':active'))) return; over.abort(); if (node.isConnected) work(); };
  for (const name of ['selectionchange', 'pointerup', 'pointercancel']) document.addEventListener(name, () => setTimeout(look, 0), { signal: over.signal });
}

// What is being written now. `live`: the row of the running turn. compact(live): steps and thoughts that are over fold.
// Where a stretch ends is the same as in turn-segments.js: where something new stands behind it, and at the end of a round.
export function createLiveWords({ el, writeWords, thinkingPanel, settleLiveThinking, compact, maybeScrollToBottom, keepPlace }) {
  function attachLiveTextNode(live, bubble) {
    bubble.textContent = '';
    bubble.classList.add('live-plain');
    live.bubble = bubble;
    live.textNode = document.createTextNode('');
    live.renderedChars = 0;
    live.pendingText = '';
    bubble.appendChild(live.textNode);
  }
  // perf(长回复):流式期间正文是 .live-plain 里的一个文本节点,每帧追加都让整段重新断行排版(4 万字时每帧 5 ms 以上,
  // 且随长度增长,maybeScrollToBottom 那一次读布局全数付清)。尾巴攒到 LIVE_TEXT_CHUNK_CHARS 且里面有换行时,把最后一个
  // 换行(含)之前的部分封进一个块级 div、插在尾巴前面 —— 之后每帧只重排尾巴那一小块。换行符留在前一块末尾:块尾单个换行
  // 不多出空行(实测各种换行组合高度逐像素相同),textContent 与单节点逐字相同。一整段没有换行时不切(与修前一样)。
  // 思维链面板(.think-body)同理:scheduleLiveThinkingFollow 每帧读 scrollHeight,15 万字时布局 2.4 s。
  // 用户正在尾巴里选字(双击 / 拖选)时不切 —— 挪走文本会把选区清掉;松手之后下一帧照常切(审查轮复现过)。
  const LIVE_TEXT_CHUNK_CHARS = 1500;
  function sealTextTailChunk(node) {
    const host = node && node.parentNode;
    if (!host || node.length < LIVE_TEXT_CHUNK_CHARS) return;
    const sel = typeof document.getSelection === 'function' ? document.getSelection() : null;
    if (sel && sel.rangeCount && !sel.isCollapsed && (host.contains(sel.anchorNode) || host.contains(sel.focusNode))) return;
    const cut = node.data.lastIndexOf('\n');
    if (cut < 0) return;
    const chunk = document.createElement('div');
    chunk.className = 'live-chunk';
    chunk.textContent = node.data.slice(0, cut + 1);
    node.deleteData(0, cut + 1);
    host.insertBefore(chunk, node);
  }
  function sealLiveTextChunk(live) { if (live.bubble) sealTextTailChunk(live.textNode); }
  function startLiveTextSegment(live) {
    if (!live || !live.narrative) return null;
    compact(live);
    const bubble = el('div', 'bubble md stream-cursor');
    live.bufferText = ''; attachLiveTextNode(live, bubble);
    live.narrative.appendChild(bubble);
    return bubble;
  }
  function ensureLiveTextSegment(live) {
    return live && live.bubble && live.bubble.isConnected ? live.bubble : startLiveTextSegment(live);
  }
  function sealLiveTextSegment(live, dropIfText, planBody) {
    if (!live || !live.bubble) return;
    if (live.rafId) { cancelAnimationFrame(live.rafId); live.rafId = 0; }
    live.rafPending = false;
    const bubble = live.bubble;
    const text = String(live.bufferText || ''), rest = live.renderedChars ? live.pendingText : text;
    live.pendingText = '';
    let read = !rest;   // all of it has been on the screen: a screen reader has it
    const drop = dropIfText != null && text.trim() === String(dropIfText || '').trim();
    const write = () => { keepPlace(bubble); if (read) quiet(bubble); bubble.classList.remove('md', 'live-plain'); writeWords(bubble, text); };
    bubble.classList.remove('stream-cursor');
    if (text && drop && planBody) {
      const replace = () => { keepPlace(bubble); if (read) quiet(planBody); bubble.remove(); planBody.hidden = false; };
      if (markedIn(bubble)) { live.textNode.appendData(rest); read = true; planBody.hidden = true; whenLetGo(bubble, replace); }
      else replace();
    } else if (!text || drop) bubble.remove();
    else {
      bubble.madeFrom = `words ${text}`;
      // Something in it is marked: only the formatting waits. What was not drawn yet is appended, which leaves his mark alone.
      if (markedIn(bubble)) { live.textNode.appendData(rest); read = true; whenLetGo(bubble, write); } else write();
    }
    live.bubble = null; live.textNode = null; live.bufferText = ''; live.renderedChars = 0;
  }
  function addWords(live, text) {
    ensureLiveTextSegment(live);
    live.bufferText += text;
    live.pendingText += text;
    scheduleRender(live);
  }
  function scheduleRender(live) {
    if (live.rafPending) return;
    live.rafPending = true;
    live.rafId = requestAnimationFrame(() => {
      live.rafPending = false;
      live.rafId = 0;
      const pending = live.pendingText;
      live.pendingText = '';
      if (pending && live.textNode) { live.textNode.appendData(pending); sealLiveTextChunk(live); }
      live.renderedChars = live.bufferText.length;
      // EC-D 57: 正文/思考/工具统一走聊天滚动控制器；DOM 增长不再伪装成用户 scroll。
      maybeScrollToBottom();
    });
  }
  // A thought goes on until something new stands behind it. The card of a helper that works in the background may come at any time: it is
  // no new step of the turn.
  function thoughtGoesOn(live) {
    for (let next = live.thinkingPanelObj.d.nextElementSibling; next; next = next.nextElementSibling) {
      if (next !== live.bubble && !next.matches('.sa-background, [data-behind]') || next === live.bubble && live.bufferText) return false;
    }
    return true;
  }
  function endThought(live) {
    if (!live.thinkingActive) return;
    flushThinkingBuffer(live); // 面板收拢前把合批中的思维链增量写进 DOM，摘要字数才准确
    live.thinkingPanelObj.d.madeFrom = `thought ${live.thinkingEl.textContent}`;
    keepPlace(); settleLiveThinking(live); compact(live);
    // 思考面板折叠是一次大幅高度塌陷：同任务内立即重新跟随，否则塌陷帧先画出、
    // 下一个事件才把视口拽回底部，表现为页面先跳上去再跳下来（上下抖动）。
    maybeScrollToBottom();
  }
  // After every event: has it put something new behind the thought?
  function lookAtThought(live) { if (live?.thinkingActive && !thoughtGoesOn(live)) endThought(live); }
  // The answer of this round is complete. More on the same stream belongs to the next one.
  function endRound(live) { endThought(live); if (live.bufferText) sealLiveTextSegment(live); live.steps.close(); }
  function addThought(live, text) {
    if (!live.thinkingActive) {
      sealLiveTextSegment(live);
      const tp = thinkingPanel('', true); // live shimmer summary "思考中…"
      live.thinkingEl = tp.body; live.thinkingPanelObj = tp;
      live.thinkingEl.textContent = '';
      live.thinkingNode = document.createTextNode(''); live.thinkingEl.appendChild(live.thinkingNode);
      // Respect a manual toggle when this reasoning phase settles.
      tp.summary.addEventListener('click', () => { tp.userToggled = true; });
      live.narrative.appendChild(tp.d); tp.d.open = true;
      live.thinkingActive = true;
    }
    // 超长超快思维链合批：事件只入 buffer，DOM 写与滚动跟随收敛到每帧最多一次。
    // 正文 assistant_delta 已有 scheduleRender 合批；思维链此前每事件同步 appendData +
    // 读一次布局 + 起一个 setTimeout(0)（内部再读布局写两个容器），事件风暴下形成
    // "读-写-读"布局抖动（单 textNode 全文换行重排 O(n·L)），是长链卡死的根源。
    live.thinkingBuffer = (live.thinkingBuffer || '') + text;
    scheduleLiveThinkingFollow(live);
  }
  // 思维链流式渲染的 rAF 合批入口：thinking_delta 事件只累加 buffer，渲染收敛到每帧一次。
  // 后台标签页 rAF 会暂停，但回合结束时 flush 会把全部 buffer 落盘、切回前台后 rAF 恢复继续，
  // 内容不丢（原 setTimeout 方案的"后台也逐事件渲染"对不可见的页面没有价值）。
  function scheduleLiveThinkingFollow(live) {
    if (!live || live.thinkingRafId) return;
    live.thinkingRafId = requestAnimationFrame(() => {
      live.thinkingRafId = 0;
      // 内层 think-body 跟随：每帧读一次布局。先看位置、再添字：一帧里来了好几行，也不会被当成他往上翻了。
      // 用户已上滑（距底 ≥36px）则不打扰，说完了也不收 —— 他正在里面读。刚摆上来的那一帧还没人看见过它，不用问。
      const body = live.thinkingEl, panel = live.thinkingPanelObj, open = Boolean(body && panel?.d.open), follows = open && (!panel.shown || body.scrollHeight - body.scrollTop - body.clientHeight < 36);
      if (panel) panel.shown = true;
      flushThinkingBuffer(live);
      if (follows) body.scrollTop = body.scrollHeight; else if (open) panel.userToggled = true;
      // 外层消息区跟随同样收敛到每帧一次（原实现在每个 thinking_delta 事件上各起一个
      // setTimeout(0)，事件风暴下产生大量定时器与重复布局读）。
      maybeScrollToBottom();
    });
  }
  // 把累积的思维链文本一次性写入 DOM 文本节点。所有 settle/flush 路径之前必须调用，
  // 确保折叠摘要字数（读 body.textContent）与面板正文一致。
  function flushThinkingBuffer(live) {
    if (!live || !live.thinkingBuffer) return;
    if (live.thinkingNode) { live.thinkingNode.appendData(live.thinkingBuffer); sealTextTailChunk(live.thinkingNode); }
    live.thinkingBuffer = '';
  }
  return { startLiveTextSegment, ensureLiveTextSegment, sealLiveTextSegment, scheduleRender, addWords, addThought, lookAtThought, endThought, endRound };
}
