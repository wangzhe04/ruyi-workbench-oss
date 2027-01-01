'use strict';

import { describeTurnNotice } from './turn-activity.js';
// 151 阶段 1E：历史消息的记忆尾标与实时回合同一个纯模块（同一样式、同一份文案），同样不经组合根注入。
import { appendStaticMemoryBadge } from './memory-check-badge.js';
import { withReadAloud } from './read-aloud.js';
// A failed tool_call card names the tool that was meant (pure leaf function, no deps).
import { toolCardName } from './chat-render-primitives.js';
import { createFailureCard, wasStopped } from './turn-error.js';
import { createLiveSteps, createStretchRecords } from './turn-folds.js';
import { growPieces, keepOr, renewPieces, standsFor, takeAlong, takeOver } from './turn-row.js';
import { getLocale } from './i18n.js';
import { changesFrom, normalizeTurnSegments } from './turn-narrative.js';
import { createStateCards, createSteerSegment, createTurnPieces } from './turn-pieces.js';
import { createWordsWriter } from './turn-words.js';
import { folderNoteLine } from './folder-wait.js';
import { quietLive, standsAlone } from './look-answers.js';

// One message of a thread that cannot be drawn must not take the others with it: a sentence stands in its place, and its words as they are.
function guardStoredMessage(draw, { messageShell, el, t }) {
  return (msg, key, signature, options = {}) => {
    try { return draw(msg, key, signature, options); }
    catch (error) {
      if (!Number.isSafeInteger(options.messageIndex)) throw error;
      console.error('a stored message could not be drawn', error);
      const { row, main } = messageShell('system', null, null);
      main.appendChild(el('div', 'msg-note', t('chat.unreadableMessage')));
      if (typeof msg?.content === 'string' && msg.content.trim()) main.appendChild(el('div', 'bubble plain', msg.content));
      if (key) row.dataset.messageKey = key;
      if (signature) row.dataset.renderSignature = signature;
      return row;
    }
  };
}

export function createChatStaticRenderer(deps = {}) {
  const {
    attachmentImageUrl,
    buildStaticToolGroup,
    el,
    highlightIn,
    icon,
    messageShell,
    metaFromMessage,
    msgActions,
    renderMarkdown,
    t,
    tCount,
    thinkingPanel,
    toolCard,
    turnSummaryCard,
    usageLine,
    wrapPreWithCopy,
    humanizeToolName = name => name,   // 走查 #5/#12:待决权限卡说人话动词、就地给「允许／拒绝」
    decidePermission = null, permissionView = () => null, openPrompt = null,
    bindMermaidDocument = () => {},
    privacyFailure = () => null,
    errorCard = () => null, cliMissingCard = () => null,
    resumeTurn = () => {},
    bindDisclosureSource = () => {},
  } = deps;
  const writeWords = createWordsWriter({ renderMarkdown, highlightIn });   // the same function as while the turn ran (turn-words.js)
  const turnFailureCard = createFailureCard({ errorCard, cliMissingCard, privacyFailure }), { compactNarrativeProcessRuns } = createStretchRecords({ el, t, tCount, icon });
  const buildNarrativeSteerSegment = createSteerSegment({ el, t, attachmentStrip: messageAttachmentStrip }), { narrativeQuestionCard, narrativeSemanticCard } = createStateCards({ el, t, tCount, humanizeToolName, decidePermission, permissionView, openPrompt });
  // 第54波 EC-D: one persisted ordered narrative for both engines (turn-pieces.js). `segments` is additive; old
  // sessions keep the legacy content -> toolCalls -> turnSummary path below without guessed chronology.
  const { turnPieces, drawPieces, recordCard } = createTurnPieces({ ...deps, writeWords, bindMermaidDocument, bindDisclosureSource, turnFailureCard, compact: compactNarrativeProcessRuns,
    questionCard: narrativeQuestionCard, semanticCard: narrativeSemanticCard, steerSegment: buildNarrativeSteerSegment });

  function revealNarrativeTarget(target) {
    if (!target) return;
    const ancestors = [];
    for (let node = target.parentElement; node; node = node.parentElement) {
      if (node.tagName === 'DETAILS') ancestors.push(node);
    }
    for (const details of ancestors.reverse()) details.open = true;
    if (target.tagName === 'DETAILS') target.open = true;
    // Opening nested details changes layout. Wait for that layout before scrolling and focusing the tool.
    requestAnimationFrame(() => {
      target.tabIndex = -1;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
      target.classList.add('narrative-located');
      setTimeout(() => target.classList.remove('narrative-located'), 1400);
    });
  }
  function turnToolIndexCard(items, scopeHost, held) {
    // 一两步就在上面看得见，不再另列一张索引。
    if (!Array.isArray(items) || items.length < 4) return null;
    const from = 'record ' + JSON.stringify(items.map(item => [item.anchorId, item.status, item.tc?.status, toolCardName(item.tc?.name, item.tc?.input)]));
    return keepOr(held, from, () => buildToolIndex(items, scopeHost));
  }
  function buildToolIndex(items, scopeHost) {
    const details = el('details', 'turn-record');
    const summary = el('summary', 'turn-record-head', t('chat.turnRecord', { count: items.length }));
    details.append(summary);
    const body = el('div', 'turn-record-body');
    for (const item of items) {
      const row = el('div', 'turn-record-tool');
      const name = String(item.tc && toolCardName(item.tc.name, item.tc.input) || 'tool');
      const status = item.tc?.status === 'cancelled' ? t('status.stopped') : item.status === 'error' ? t('status.error') : (item.status === 'running' ? t('status.running') : t('status.done'));
      row.append(el('span', 'turn-record-tool-name', name), el('span', `turn-record-tool-status ${item.tc?.status === 'cancelled' || item.status === 'error' ? 'err' : 'ok'}`, status));
      if (item.anchorId && item.anchorId !== 'turn-tool-') {
        const jump = el('button', 'turn-record-jump', t('chat.jumpToTool'));
        jump.type = 'button';
        jump.onclick = () => {
          const target = scopeHost
            ? scopeHost.querySelector(`#${CSS.escape(item.anchorId)}`)
            : document.getElementById(item.anchorId);
          revealNarrativeTarget(target);
        };
        row.append(jump);
      }
      body.append(row);
    }
    details.append(body);
    return details;
  }

  // 已发送附件回显:用户消息里展示「发了什么」——图片出缩略图(点击看大图),其余文件出名片。
  // 数据源是持久化的 msg.attachments(两引擎都在 user 消息上存),乐观行与历史重渲染同源。
  const ATTACHMENT_IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
  function messageAttachmentStrip(msg) {
    const list = Array.isArray(msg.attachments) ? msg.attachments.filter(a => a && (a.name || a.path)) : [];
    if (!list.length) return null;
    const strip = el('div', 'msg-attachment-strip');
    for (const att of list) {
      const name = String(att.name || att.path || '');
      if (ATTACHMENT_IMAGE_RE.test(name) && typeof attachmentImageUrl === 'function') {
        const btn = el('button', 'msg-attachment-thumb');
        btn.type = 'button';
        btn.title = name;
        btn.setAttribute('aria-label', t('chat.attachmentView', { name }));
        const img = document.createElement('img');
        img.alt = name;
        img.loading = 'lazy';
        btn.appendChild(img);
        attachmentImageUrl(att).then(url => {
          if (!url || !btn.isConnected) return;
          img.src = url;
        }).catch(() => {});
        img.addEventListener('error', () => { if (btn.isConnected) btn.replaceWith(attachmentChip(att, name)); });
        btn.onclick = () => { if (img.src) attachmentImageUrl(att).then(url => openAttachmentViewer(name, url, btn)).catch(() => {}); };   // 再问一次地址：放掉过的这时重取
        strip.appendChild(btn);
      } else {
        strip.appendChild(attachmentChip(att, name));
      }
    }
    return strip;
  }
  function attachmentChip(att, name) {
    const chip = el('span', 'msg-attachment-chip');
    chip.appendChild(icon('paperclip', 13));
    chip.appendChild(el('span', 'msg-attachment-name', name));
    chip.title = String(att.path || name);
    return chip;
  }
  function openAttachmentViewer(name, url, trigger) {
    const backdrop = el('div', 'attachment-viewer-backdrop');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', t('chat.attachmentViewerAria'));
    backdrop.tabIndex = -1;   // 打开时把焦点放进来(键盘用户不会还停在背后的缩略图上),关闭时再还给它
    const figure = el('figure', 'attachment-viewer');
    const img = document.createElement('img');
    img.src = url;
    img.alt = name;
    const caption = el('figcaption', 'attachment-viewer-caption', name);
    figure.append(img, caption);
    backdrop.appendChild(figure);
    const opener = trigger || document.activeElement;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      // 焦点还给触发它的缩略图(它可能已随会话重画被换掉,那就不动)。
      if (opener && opener.isConnected && typeof opener.focus === 'function') { try { opener.focus(); } catch { /* ignore */ } }
    };
    // document 捕获相位 + stopPropagation(同 help-viewer):app.js 的全局 Esc 兜底挂在 window 冒泡相位,
    // 修前这里只在冒泡相位听、不拦,按一下 Esc 关大图的同时会把正在跑的回合也停掉。
    const onKey = e => {
      if (e.key === 'Tab') { e.preventDefault(); return; }   // 里面没有别的可聚焦件,别让 Tab 把焦点漏到背后的页面
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      close();
    };
    backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    try { backdrop.focus(); } catch { /* ignore */ }
  }

  // Only Provider markers have this estimate and retention contract. Keep native measurements,
  // external model/reset notices and older plain-text records intact. Never read a model summary.
  function compactRecord(msg) {
    if (msg.source !== 'compact'
        || !['auto', 'provider-manual'].includes(msg.compactKind)) return null;
    const meta = msg.compactMeta;
    const positive = n => Number.isSafeInteger(n) && n > 0;
    if (!positive(meta?.beforeTokens) || !positive(meta.afterTokens)
        || (!positive(meta.evaporated) && meta.reseeded !== true)) return null;
    const details = el('details', 'turn-record compact-record');
    const heading = msg.compactKind === 'auto' ? 'chat.compactRecord.auto' : 'chat.compactRecord.manual';
    const uiLocale = document.documentElement.lang || undefined;
    details.appendChild(el('summary', 'turn-record-head', t(heading, {
      before: meta.beforeTokens.toLocaleString(uiLocale), after: meta.afterTokens.toLocaleString(uiLocale),
    })));
    const body = el('div', 'turn-record-body');
    const add = text => body.appendChild(el('div', 'field-help', text));
    if (positive(meta.passes) && meta.passes > 1) add(t('chat.compactRecord.passes', { count: meta.passes }));
    if (positive(meta.evaporated)) add(tCount('chat.compactRecord.folded', meta.evaporated));
    if (meta.reseeded === true) {
      add(t('chat.compactRecord.summary'));
      if (positive(meta.retainedInstructions)) add(tCount('chat.compactRecord.instructions', meta.retainedInstructions));
      if (positive(meta.retainedToolCalls)) add(tCount('chat.compactRecord.tools', meta.retainedToolCalls));
    }
    if ((meta.todosDone === 0 || positive(meta.todosDone)) && (meta.todosOpen === 0 || positive(meta.todosOpen))
        && (meta.todosDone || meta.todosOpen)) {
      add(t('chat.compactRecord.tasks', { done: meta.todosDone, open: meta.todosOpen }));
    }
    details.appendChild(body);
    return details;
  }

  // 停下来的那一轮在原地说一句，最后一条上带「接着做」（修前只有一闪而过的提示，之后看不出这段话没说完）。
  function stoppedNote(by) {
    const note = el('div', 'msg-note turn-stopped', t(by === 'key' ? 'chat.stoppedByKey' : 'chat.stoppedByYou') + ' ');
    const resume = el('button', 'turn-stopped-resume', t('error.turn.resume'));
    resume.type = 'button';
    resume.dataset.act = 'resume';
    resume.onclick = () => resumeTurn();
    note.append(resume);
    return note;
  }

  // options.row: a row on the page that shows this message already, or that has drawn its answer while it was given. What it has in common
  // with the message stays as it stands there. If it can take on all of it, it is the one that comes back (turn-row.js).
  function renderStaticMessage(msg, messageKey, renderSignature, options = {}) {
    const sourceLocator = options.sessionId && Number.isSafeInteger(options.messageIndex) ? {
      sessionId: options.sessionId, messageIndex: options.messageIndex,
      messageIdentity: { id: msg.id || '', role: msg.role, createdAt: msg.createdAt || '', turnSeq: msg.turnSeq ?? null },
      messageSnapshot: JSON.stringify(msg), shown: options.shown,
    } : null;
    // 后台代理唤醒(服务端 10 scheduleAgentWake):那条 user 消息是工作台替模型起回合的系统通知,不是用户说的话 ——
    // 画成一行系统提示(本地化的短句),不出「编辑重发 / 重试 / 回溯」这些只对用户原话有意义的按钮。
    if (msg.role === 'user' && msg.meta && msg.meta.origin === 'agent_wake') {
      const { row, main } = messageShell('system', msg.createdAt, null);
      row.classList.add('agent-wake');
      const runs = Array.isArray(msg.meta.runIds) ? msg.meta.runIds.length : 0;
      const note = el('div', 'bubble plain', tCount('chat.agentWake', Math.max(1, runs), { n: Math.max(1, runs) }));
      note.title = String(msg.content || '');
      main.appendChild(note);
      if (messageKey) row.dataset.messageKey = messageKey;
      if (renderSignature) row.dataset.renderSignature = renderSignature;
      return row;
    }
    const meta = msg.role === 'assistant' ? metaFromMessage(msg) : null, spoken = getLocale(), before = options.row?.drawn?.locale === spoken ? options.row : null;
    const made = msg.role === 'assistant' && normalizeTurnSegments(msg).length ? turnPieces(msg, { idScope: options.idScope, source: sourceLocator, reading: options.reading }) : null;
    // It has heard only a part of the answer, or several answers: this one is drawn from the thread.
    const complete = before?.drawn.whole && !(before.answers?.size > 1);
    const renewed = made && complete && renewPieces(before.querySelector('.turn-narrative'), made.pieces, options.prepare);
    const held = complete && (!made || renewed) ? before : null;
    const { row, main } = messageShell(msg.role, msg.createdAt, meta), host = held ? held.querySelector('.msg-main') : main, add = node => { if (node) main.appendChild(node); };
    if (options.sessionId) row.dataset.sessionId = options.sessionId; if (msg.role === 'assistant' && msg.traceId) row.dataset.answer = msg.traceId;
    // 50d(02 Phase D):插话卡静态重渲染 -- steered:true 消息(刷新/重进会话后从 session.messages 读出)
    //   统一在此加「插话」徽章,与流式期 renderSteeredMessage 同源(后者也传 steered:true 走此路径)。
    // v1.9.1: 同步设 data-steered,让全量重渲染的行也能被 renderSteeredMessage 幂等检查 + steered 事件闪绿匹配覆盖。
    if (msg.steered) main.appendChild(el('span', 'steered-badge', t('chat.steer')));
    if (msg.steered) row.dataset.steered = 'true'; // v1.9.1: 让全量重渲染的行也能被 renderSteeredMessage 幂等检查 + steered 事件闪绿匹配覆盖
    if (msg.steered && msg.attachments?.length) row.dataset.steerAttachments = JSON.stringify(msg.attachments.map(a => [a.id || '', a.name || '']));
    const nativeAgents = Array.isArray(msg.nativeAgents) ? msg.nativeAgents : [];
    const visibleToolCalls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls.filter(tc => !nativeAgents.length || !['Agent', 'Task', 'TaskOutput'].includes(tc && tc.name))
      : [];
    if (renewed) add(standsFor(host.querySelector('.turn-narrative')));
    else if (made) add(drawPieces(made.pieces, true, before ? takeAlong(before, msg.traceId) : undefined));
    else {
      if (msg.thinking) { const { d } = thinkingPanel(msg.thinking); main.appendChild(d); }
      const files = msg.role === 'user' && Array.isArray(msg.attachments) && msg.attachments.some(file => file && (file.name || file.path));
      if (files) add(keepOr(held, 'files ' + JSON.stringify(msg.attachments.map(file => [file?.id, file?.name, file?.path])), () => messageAttachmentStrip(msg)));
      const content = String(msg.content || '');
      const record = msg.role === 'system' ? compactRecord(msg) || folderNoteLine(msg.folderNote, { el, t }) : null;
      if (record) main.appendChild(record);
      else if (content || !files) {
        const silent = msg.role === 'assistant' && !content && !msg.thinking && !visibleToolCalls.length && !nativeAgents.length;
        if (!silent || msg.source !== 'aborted' && !msg.budgetGuard) {
          const bind = bubble => sourceLocator && bindMermaidDocument(bubble, { ...sourceLocator, slot: 'content' }, content);
          const words = keepOr(held, `${msg.role} ${content}`, () => {
            const bubble = el('div', 'bubble');
            if (silent) bubble.textContent = t('chat.noTextOutput');
            else if (msg.role === 'assistant') writeWords(bubble, content, () => bind(bubble));
            else { bubble.classList.add('plain'); bubble.textContent = content; }
            return bubble;
          });
          if (words.stands && msg.role === 'assistant') bind(words.stands);
          add(words);
        }
      }
    }
    if (!made && visibleToolCalls.length) {
      // v1.0.2 (G4): >3 top-level tool cards → collapse them all into one <details.tool-group>. ≤3 render flat.
      const cardEls = visibleToolCalls.map(tc => toolCard(tc, sourceLocator && { ...sourceLocator, toolIndex: msg.toolCalls.indexOf(tc), toolId: tc.id, toolName: tc.name }).d);
      const group = buildStaticToolGroup(cardEls);
      if (group) main.appendChild(group);
      else for (const c of cardEls) main.appendChild(c);
    }
    for (const record of made ? made.agentsLeft : nativeAgents.filter(Boolean)) main.appendChild(recordCard(record));
    if (made) add(turnToolIndexCard(made.pieces.flatMap(piece => piece.record || []), host, held));
    if (msg.role === 'assistant' && msg.budgetGuard) main.appendChild(el('div', msg.budgetGuard.state === 'tripped' ? 'msg-note turn-budget-stop' : 'msg-note', describeTurnNotice({ key: 'budget_guard', data: msg.budgetGuard }, t)));
    if (msg.turnSummary && !options.readonly) add(keepOr(held, changesFrom(msg.turnSummary), () => turnSummaryCard(msg.turnSummary, options.sessionId, visibleToolCalls)));
    if (msg.role === 'assistant' && wasStopped(msg)) main.appendChild(stoppedNote(msg.stoppedBy));
    if (msg.steered && msg.unheard && !options.running) main.appendChild(el('div', 'msg-note steer-unread', t(msg.unheard === 'maybe' ? 'chat.steerMaybe' : 'chat.steerUnread')));   // 05b: it goes along with the next message
    // 151 阶段 1E：记忆尾标随消息落盘（message.memoryCheck），重载与切语言后的静态重绘照样画出来。
    const usageRow = msg.usage ? usageLine(msg.usage, meta) : null;
    if (usageRow) main.appendChild(usageRow);
    if (msg.role === 'assistant' && msg.memoryCheck) appendStaticMemoryBadge(main, msg, usageRow, { t });
    if (!options.readonly) main.appendChild(msg.role === 'assistant' && messageKey ? withReadAloud(msgActions(msg), messageKey) : msgActions(msg));
    if (messageKey) row.dataset.messageKey = messageKey;
    if (renderSignature) row.dataset.renderSignature = renderSignature;
    const now = held ? takeOver(held, row) : row;
    if (sourceLocator) bindDisclosureSource(now, { ...sourceLocator, slot: 'content' }, String(msg.content || ''));
    now.drawn = { whole: true, locale: spoken, message: msg, index: options.messageIndex };
    return now;
  }
  // A turn that runs and is seen as snapshots (session-experience.js): `host` takes on the next one. Its steps lie together as in a turn that
  // this page hears. false: there is nothing to be seen of it yet.
  function renderRunningTurn(host, msg, moving) {
    const { pieces } = turnPieces(msg, { idScope: 'live', over: false }); let narrative = host.querySelector('.turn-narrative');
    if (!narrative) { narrative = el('div', 'turn-narrative'); narrative.steps = createLiveSteps(narrative, { el, label: count => tCount('tool.group.completed', count), moving, apart: standsAlone }); host.append(narrative); }
    growPieces(narrative, pieces, { steps: narrative.steps, compact: () => compactNarrativeProcessRuns(narrative, { moving }) }); quietLive(host);
    return pieces.length > 0;
  }


  return {
    stoppedNote,
    buildNarrativeSteerSegment,
    compactNarrativeProcessRuns,
    narrativeQuestionCard,
    narrativeSemanticCard,
    renderStaticMessage: guardStoredMessage(renderStaticMessage, deps), renderRunningTurn, turnFailureCard,
    turnToolIndexCard,
  };
}
