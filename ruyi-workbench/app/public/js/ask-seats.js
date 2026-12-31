'use strict';

// Where that what waits for the person stands in the new look (3.5 面4). The queue of js/prompt-queue.js stays the one list of all of it (what came first, what has little time left, what
// was settled elsewhere); in the page of today it opens windows and a list in the corner, here it hands the list to paint() and each thing gets its place:
//   the talk      what the open thread asks stands at its end, and the large box below answers it
//   the card      what another thread asks, above the box, when somebody wants to answer it here. The box keeps the words for the thread one is in
//   the column    the steward's view: what the thread beside him asks
//   the line      above the box, for all other threads (js/look-knock.js); from there one comes to the card
// Nothing opens by itself, nothing takes the keyboard, and Esc shuts the card and answers nothing.
import { isHard } from './talk-words.js';
import { createAskCard } from './ask-card.js';
import { isPlain, modeOfQuestion, onlyYou, questionsOf } from './ask-words.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { createKnock, waitTime } from './look-knock.js';
import { createReturnSeat } from './look-return.js';
import { consentLasts } from './permission-summary.js';
import { PRESS_SETTLE_MS } from './prompt-press.js';
import { shortName } from './quiet-choices.js';
import { questions } from './thread-say.js';
import { el } from './util.js';

export const ASKS_EVENT = 'ruyi:asks';   // what stands in the talk has changed: the box below says something else (js/look-talk.js)
const doc = globalThis.document, $ = id => doc.getElementById(id);
const HEARTBEAT_MS = 30000;

// Only identical calls can share the single preview above the button.
function identicalCalls(item, list) {
  const call = ({ payload: p }) => JSON.stringify([p.toolName, p.tier, p.input, p.displayTarget, p.fileImpact, p.revertible, p.ownFolder, p.exemptCategories, p.consentMark]);
  if (!consentLasts(item.payload) || item.payload.job) return [];
  const key = call(item);
  return list.filter(one => one.sessionId === item.sessionId && one.type === 'permission' && consentLasts(one.payload) && !one.payload.job && call(one) === key);
}

// own: api · state · queue() · describe(item) · toolName(name) · title(item) · folder(item) · engine() · drafts · decide(item, behavior, extra) · lasting(item, how) · canAlways(item) · settle(item)
//      column() → the thread beside the steward | '' · open(sessionId) · attending() · errorText(error)
export function createAskSeats(own) {
  if (!doc) return Object.freeze({ on: () => false, paint() {}, forget() {} });   // no page: a test asks only for the words
  const narrow = globalThis.matchMedia?.('(max-width: 760px)');   // as narrow as a phone: the box has room for a short sentence only
  let list = [], shown = '', opened = '', talk = null, beside = null, card = null, words = '', heart = null;
  const steward = () => doc.documentElement.getAttribute('data-shell-mode') === 'steward', here = () => (steward() ? '' : String(own.state.currentSession?.id || ''));
  let selected = '', target = null, opening = '';
  const lastByThread = new Map();
  const byId = id => list.find(item => item.id === id) || null;
  const first = id => id && (byId(selected)?.sessionId === id ? byId(selected) : list.find(item => item.sessionId === id)) || null;
  const threadOf = id => { const one = [own.state.currentSession, ...(own.state.sessions || [])].find(each => each && String(each.id) === id); return one ? { ...one, origin: knock.origin(id) || one.origin } : null; };
  const knock = createKnock({ on: isNextLook, uncover: () => cards.uncover(), place: () => above(), answer: id => { opened = id; repaint(); card?.focus({ preventScroll: true }); }, open: id => own.open(id), redraw: () => own.queue().redraw(), focusComposer: () => focusComposer(true) });
  const needsField = item => own.activeTurns?.get(item.sessionId)?.claudeInteractive === false;
  const cards = createAskCard({ ...own, needsField, peers: item => identicalCalls(item, list),
    nobodyElse: item => onlyYou(threadOf(item.sessionId), own.state.config), answered, changed });
  const welcome = createReturnSeat({ cards, redraw: repaint, rows: knock.rows, waitTime, settled: id => own.queue().isSettled(id),
    unavailable: id => own.queue().unavailable?.(id),
    select: id => { selected = id; opening = narrow?.matches ? id : ''; } });
  const feed = $('stewardFeed'), frame = $('appFrame');
  const sliding = globalThis.matchMedia?.('(min-width: 1000px) and (max-width: 1180px)');
  const columnId = () => sliding?.matches && !frame?.classList.contains('side-open') ? '' : own.column();
  const visible = node => node?.isConnected && !node.closest('[inert]') && node.checkVisibility({ visibilityProperty: true });
  let pendingFrame = false;
  function refreshVisible() {
    if (!pendingFrame && isNextLook() && steward()) {
      pendingFrame = true;
      requestAnimationFrame(() => { pendingFrame = false; own.queue().redraw(); });
    }
  }
  feed?.addEventListener('scroll', refreshVisible, { passive: true });
  globalThis.addEventListener?.('resize', () => {
    if (!isNextLook()) return;
    for (const names of doc.querySelectorAll('.look-asked .look-names')) cards.cut(names);
  });
  sliding?.addEventListener('change', refreshVisible);
  if (feed && globalThis.ResizeObserver) new ResizeObserver(refreshVisible).observe(feed);

  /* ───── the talk ───── */
  // Always the last thing in it, whatever is drawn before. While it stands there, the short card that the talk has for the same thing is not shown (css/looks/next.css, .has-ask).
  function seatInTalk(item) {
    const box = $('messages');
    if (!item) { talk?.remove(); talk = null; box?.classList.remove('has-ask'); return; }
    talk ||= el('div', 'look-asking'); const end = box.scrollHeight - box.scrollTop - box.clientHeight < 120, came = talk.firstChild?.dataset.id !== item.id, height = talk.offsetHeight;
    const old = came ? null : talk.firstChild, piece = cards.draw(old, item, 'talk'), more = list.filter(one => one.sessionId === item.sessionId).length - 1, behind = more ? t('promptQueue.modal.queued', { count: more }) : '';
    if (piece !== old) talk.replaceChildren(piece);
    if ((talk.children[1]?.textContent || '') !== behind) { talk.children[1]?.remove(); if (behind) talk.append(el('p', 'look-asked-behind', behind)); }
    if (!box.classList.contains('has-ask')) box.classList.add('has-ask');
    const seated = box.lastElementChild === talk;
    if (!seated) {
      const active = talk.contains(doc.activeElement) ? doc.activeElement : null;
      box.append(talk);
      active?.focus({ preventScroll: true });
    }
    if (!seated || came) cards.cut(piece);
    // Whoever follows the end sees it; if it is higher than the window, from its first line.
    if (end && (!seated || came || talk.offsetHeight !== height)) box.scrollTop = talk.offsetHeight > box.clientHeight ? box.scrollTop + talk.getBoundingClientRect().top - box.getBoundingClientRect().top - 8 : box.scrollHeight;
  }
  /* ───── the steward's column ───── */
  let overview;
  function seatBeside(item) {
    const column = $('stewardDrawer'), old = $('stewardDrawerAsk');
    if (!item || !old) {
      if (beside?.isConnected) beside.remove();
      overview?.remove(); beside = overview = null; column?.removeAttribute('data-look-asked'); return;
    }
    const piece = cards.draw(beside?.dataset.id === item.id ? beside : null, item, 'side');
    if (piece !== beside || !piece.isConnected) {
      beside?.remove(); overview?.remove(); beside = piece;
      overview = el('button', 'look-word look-show-thread'); overview.type = 'button';
      overview.setAttribute('aria-expanded', 'false');
      overview.onclick = () => {
        const expanded = overview.getAttribute('aria-expanded') !== 'true';
        overview.setAttribute('aria-expanded', String(expanded));
        overview.textContent = t(expanded ? 'look.side.shut' : 'promptQueue.row.details');
        if (expanded) column.querySelector('.steward-drawer-body').scrollTop = 0;
      };
      old.before(piece, overview); cards.cut(piece);
    }
    const word = t(overview.getAttribute('aria-expanded') === 'true' ? 'look.side.shut' : 'promptQueue.row.details');
    if (overview.textContent !== word) overview.textContent = word;
    column.setAttribute('data-look-asked', item.id);
  }
  /* ───── the card above the box ───── */
  const above = () => (steward() ? $('stewardAbove') : doc.querySelector('.chat-pane .look-above')), field = () => $(steward() ? 'stewardComposerInput' : 'promptInput');
  function seatCard(item) {
    const place = item && above();
    if (!place) { if (card) { cards.uncover(); card.remove(); card = null; } return; }
    if (card?.dataset.id !== item.id) {
      card?.remove(); card = el('section', 'look-card'); card.dataset.id = item.id; card.tabIndex = -1; card.setAttribute('role', 'dialog');
      const from = el('div', 'look-card-from'), go = el('button', 'look-word look-card-go'), shut = el('button', 'look-word', t('look.side.shut')), arrow = icon('caret', 12);
      shut.dataset.i18n = 'look.side.shut';
      go.type = shut.type = 'button'; go.append(el('span', '')); if (arrow) go.append(arrow); go.onclick = () => { const id = card.dataset.thread; close(false); own.open(id); }; shut.onclick = () => close(true); from.append(go, shut); card.append(from);
      card.onkeydown = event => { if (event.target === card) card.lastChild.onkeydown?.({ ...pressed(event), target: card.lastChild }); };
    }
    const name = own.title(item) || t('promptQueue.thread.unknown'), go = card.firstChild.firstChild; card.dataset.thread = item.sessionId;
    const count = knock.moreButton(), was = card.firstChild.querySelector('.look-knock-more'); if ((count?.textContent || '') !== (was?.textContent || '')) { was?.remove(); if (count) go.after(count); }
    if (go.firstChild.textContent !== name) { go.firstChild.textContent = go.title = name; card.setAttribute('aria-label', name); }
    const old = card.children[1] || null, piece = cards.draw(old, item, 'card'); if (!old) card.append(piece);
    if (card.parentNode !== place) { place.append(card); cards.cut(piece); }
  }
  const pressed = event => ({ key: event.key, keyCode: event.keyCode, repeat: event.repeat, isComposing: event.isComposing, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey, preventDefault: () => event.preventDefault() });
  let returned = null;
  function focusComposer(guardEnter) {
    const box = field();
    if (guardEnter) returned = { box, at: Date.now() };
    box?.focus({ preventScroll: true });
  }
  function close(back) { opened = ''; repaint(); if (back) focusComposer(true); }

  // A held key can outlast a warning. Guard the receiving box before either view handles Enter.
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || !isNextLook()) return;
    if (!['promptInput', 'stewardComposerInput', 'stewardDrawerInput'].includes(event.target?.id)) return;
    if (event.repeat || returned?.box === event.target && Date.now() - returned.at < PRESS_SETTLE_MS) {
      event.preventDefault(); event.stopImmediatePropagation();
    }
  }, true);

  /* ───── all of them ───── */
  function repaint() {
    const now = here(), side = steward() ? columnId() : '', where = `${steward()} ${now}`;
    if (where !== shown) {
      shown = where; opened = ''; selected = '';
      if (steward()) opening = '';
      else if (byId(opening)?.sessionId === now) { selected = opening; opening = ''; }
    }
    if (opened && (!byId(opened) || [now, side].includes(byId(opened).sessionId))) opened = '';
    seatInTalk(isNextLook() ? first(now) : null); seatBeside(isNextLook() ? first(side) : null);
    if (isNextLook()) {
      const deadlines = steward() ? welcome.paint(list) : null;
      // Suppress duplicates across the report, except for urgent rows outside the feed viewport.
      const listed = steward() ? welcome.visible(true) : [];
      const shownIds = new Set(listed.map(slot => slot.row.id));
      const shownThreads = new Set(listed.map(slot => slot.row.sessionId));
      const asks = list.filter(item => ![now, side].includes(item.sessionId) && !shownIds.has(item.id)).map(item => ({ id: item.id, sessionId: item.sessionId, name: own.title(item) || t('promptQueue.thread.unknown'), says: cards.inShort(item), since: item.requestedAt, until: deadlines?.get(item.id) || item.deadlineAt }));
      knock.paint(knock.who(asks, steward() ? side : now, !steward()).filter(one => one.later || one.does === 'answer' || !shownThreads.has(one.sessionId)), opened);
    } else knock.leave();
    seatCard(isNextLook() ? byId(opened) : null);
    cards.checkPictures();
    const item = isNextLook() && first(now || side), step = item && cards.step(item);
    if (target?.item !== item || target?.step !== step) {
      target = item ? { item, step, since: Date.now() } : null;
      if (item) lastByThread.set(item.sessionId, { id: item.id, type: item.type });
    }
    const says = isNextLook() ? boxWords(first(now)) : ''; if (says !== words) { words = says; doc.dispatchEvent(new CustomEvent(ASKS_EVENT)); }
    if (!heart && list.some(item => item.type === 'question' && item.deadlineAt > 0)) heart = setInterval(beat, HEARTBEAT_MS);
  }
  // What stands in the empty box while the thread asks something: only what the program does with the words (13br, js/ask-card.js take).
  function boxWords(item) {
    if (!item) return '';
    if (item.type !== 'question' && needsField(item)) return 'look.ask.pick';
    if (item.type !== 'question') return narrow?.matches ? 'look.ask.insteadShort' : item.payload?.toolName === 'file_delete' ? 'look.ask.insteadFiles' : 'look.ask.insteadBox';
    const all = questionsOf(item.payload), now = all[cards.step(item)]; if (!isPlain(all) || needsField(item)) return 'look.ask.above';
    return modeOfQuestion(now) === 'text' ? 'look.ask.ownOnly' : now.allowOther === false ? 'look.ask.pick' : narrow?.matches ? 'look.ask.ownShort' : 'look.ask.own';
  }
  // The piece has changed by what the person did in it: the next question stands in the same place, a list has opened. The keyboard stays with it, on its name and on no answer.
  function changed({ stepped = null, opened: grown = null } = {}) {
    const where = stepped && [card?.children[1], talk?.firstChild, beside, ...welcome.cards()].find(one => one?.isConnected && one.dataset.id === stepped.id && (one.contains(doc.activeElement) || one.parentNode === card && doc.activeElement === card));
    repaint();
    if (where) (where.parentNode === card ? card : where).focus({ preventScroll: true });
    if (!grown) return;
    const piece = seatFor(grown.id), box = piece === card ? card : piece === talk?.firstChild ? $('messages') : null;
    if (box && piece?.isConnected) {
      const answers = piece.querySelector('.look-asked-does');
      const over = answers.getBoundingClientRect().bottom + 12 - box.getBoundingClientRect().bottom;
      if (over > 0) box.scrollTop += over;
    }
  }
  const seatFor = id => [card, talk?.firstChild, beside].find(one => one?.dataset.id === id);
  // said: the answer. no: a step was refused. left: a service asked, and the person did not want to answer. gone: it was settled elsewhere already.
  function answered(item, { said = '', selected, no = false, left = false, gone = false } = {}) {
    const elsewhere = opened === item.id, lostFocus = doc.activeElement === doc.body && seatFor(item.id), name = own.title(item) || t('promptQueue.thread.unknown');
    if (elsewhere) opened = '';
    welcome.answered(item, { said: item.type === 'permission' ? cards.wordsOf(item)[no ? 'no' : 'yes'] : said, selected, gone });
    own.settle(item);
    if (elsewhere && !gone) knock.say(no ? t('look.ask.toldNo', { name }) : left ? t('look.ask.toldLeft', { name }) : said ? t('look.ask.told', { name, answer: shortName(said) }) : t('look.ask.toldYes', { name }));
    if (lostFocus) focusComposer(elsewhere);
  }
  // While somebody is at a question, its time does not run out (04 extendUserQuestion). Nobody at the computer and nothing begun: it does.
  function beat() {
    if (!list.some(item => item.type === 'question' && item.deadlineAt > 0)) { clearInterval(heart); heart = null; return; }
    if (!isNextLook()) return;   // the window of the page of today does it itself
    for (const id of new Set([talk, card, beside, ...(steward() ? welcome.visible().map(s => s.card) : [])].filter(visible).map(one => (one === talk ? talk.firstChild : one).dataset.id))) {
      const item = byId(id); if (!item || item.type !== 'question' || !(item.deadlineAt > 0) || !(own.attending() || cards.begun(id) || item.sessionId === here() && $('promptInput').value.trim())) continue;
      own.api('/api/question/heartbeat', { method: 'POST', body: JSON.stringify({ sessionId: item.sessionId, questionId: id }) }).then(got => { const next = Number(got?.deadlineAt) || 0; if (next > 0) item.deadlineAt = next; }).catch(() => {});
    }
  }

  // A draft left behind by a closed card must not start a new turn on the same press.
  function forget(id) {
    if (opening === id) opening = '';
    // The stream can settle the question before the answer request returns.
    if (seatFor(id)?.contains(doc.activeElement)) focusComposer(card?.dataset.id === id);
    cards.forget(id);
    // A draft follows its thread. Only the prompt it could answer counts, even while away.
    const last = lastByThread.get(byId(id)?.sessionId);
    if (last?.id === id) last.at = Date.now();
  }
  // A queued question can be old when it first appears. Check the visible step before accepting a draft.
  questions.take = async (sessionId, message, begun, hasFiles = false, no = false) => {
    if (!isNextLook()) return false;
    if (!target || target.item.sessionId !== sessionId) {
      const ended = lastByThread.get(sessionId);
      if (ended?.at != null && begun <= ended.at && (!ended.warned || Date.now() - ended.warned < PRESS_SETTLE_MS)) {
        ended.warned ||= Date.now();
        throw Object.assign(new Error(t(ended.type === 'question' ? 'error.api.questionNotPending' : 'permission.request.gone')), { status: 409 });
      }
      return false;
    }
    if (hasFiles) throw Object.assign(new Error(t('look.ask.textOnly')), { status: 409 });
    const { item, since } = target;
    if (item.type === 'question' && begun <= since + 800) {
      const all = questionsOf(item.payload), now = all[target.step];
      if (isPlain(all) && (modeOfQuestion(now) === 'text' || now.allowOther !== false)) {
        if (target.retry !== message) { target.retry = message; target.warned = Date.now(); }
        if (Date.now() - target.warned < PRESS_SETTLE_MS) throw Object.assign(new Error(t('error.code.threadWaitsAnswer')), { status: 409 });
      }
    }
    return cards.take(item, message, no);
  };
  questions.box = () => words;
  questions.asks = sessionId => { const item = isNextLook() && first(sessionId); return !item ? '' : item.type !== 'question' ? 'permission' : isHard(JSON.stringify(questionsOf(item.payload))) ? 'hard' : 'question'; };
  // A separate message to this thread can answer only a single, visible, free-text question.
  questions.visible = (sessionId, begun) => {
    if (!isNextLook()) return null;
    if (!target || target.item.sessionId !== sessionId || target.item.type !== 'question' || begun <= target.since + 800) return [];
    const all = questionsOf(target.item.payload);
    return all.length === 1 && isPlain(all) && (modeOfQuestion(all[0]) === 'text' || all[0].allowOther !== false) ? [target.item.id] : [];
  };
  // Esc belongs to what lies on top: the list behind the number first, then the card, then everything below (the steward's column has an Esc of its own).
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || doc.querySelector('.modal-backdrop:not(.hidden), .popover, .look-menu:not([hidden]), .look-queue:not([hidden]), .steward-chip-menu:not([hidden]), .app-shell.tools-open')) return;
    const inCard = visible(card), piece = inCard ? card.querySelector('.is-permit') : event.target?.closest?.('.look-asked.is-permit');
    const expanded = visible(piece) && piece.querySelectorAll('.look-asked-links [aria-expanded="true"]');
    if (expanded?.length) {
      event.preventDefault(); event.stopImmediatePropagation();
      const back = [...expanded].find(link => link.dataset.focus === piece.dataset.lastToggle) || expanded[0];
      if (!event.repeat) { back.focus(); back.click(); }
      return;
    }
    if (!inCard) return;
    event.preventDefault(); event.stopImmediatePropagation(); if (!event.repeat) close(true);
  }, true);
  // From the empty box upwards to the answers.
  doc.addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' || event.target?.id !== 'promptInput' || event.target.value || event.isComposing || !talk?.isConnected) return;
    const answer = talk.querySelector('.look-choice:not(:disabled), .look-pair button:not(:disabled)'); if (answer) { event.preventDefault(); answer.focus(); }
  });
  narrow?.addEventListener('change', () => repaint()); doc.addEventListener('ruyi:thread-shown', () => repaint()); doc.addEventListener(LOOK_EVENT, () => own.queue().redraw());
  doc.addEventListener('keydown', event => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key?.toLowerCase() !== 'j' || event.isComposing || event.defaultPrevented) return;
    if (!isNextLook() || doc.querySelector('.modal-backdrop:not(.hidden)')) return;
    if (doc.querySelector('.popover, .look-menu:not([hidden])')) return;   // something lies open over the page: first that
    const name = steward() ? feed?.querySelector('.look-return-wait:not(.past) .look-return-name') : null;
    if (!opened && visible(name) && !doc.querySelector('.look-queue:not([hidden])')) { event.preventDefault(); name.focus(); return; }
    if (knock.next()) event.preventDefault();
  });
  globalThis.addEventListener('i18n:change', () => { if (isNextLook()) repaint(); });
  if (globalThis.MutationObserver) {
    new MutationObserver(() => repaint()).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-shell-mode'] });
    const box = $('messages'), column = $('stewardDrawer');
    if (frame) new MutationObserver(refreshVisible).observe(frame, { attributes: true, attributeFilter: ['class'] });
    if (box) new MutationObserver(() => { if (talk && first(here()) && isNextLook() && box.lastElementChild !== talk) repaint(); }).observe(box, { childList: true });
    if (column) new MutationObserver(() => repaint()).observe(column, { attributes: true, attributeFilter: ['hidden', 'data-session-id'] });
  }

  return Object.freeze({
    on: isNextLook,
    paint(all) { list = all; repaint(); },
    // From a button elsewhere: the steward's list, a card of the talk.
    open(item) {
      cards.uncover();
      doc.querySelector('.steward-decisions-modal')?.__cancel?.();
      if (item.sessionId === here() || steward() && item.sessionId === columnId()) { selected = item.id; repaint(); }
      const seat = item.sessionId === here() ? talk?.firstChild : steward() && item.sessionId === columnId() ? beside : null;
      if (seat) { seat.scrollIntoView({ block: 'nearest' }); seat.focus({ preventScroll: true }); return; }
      opened = item.id; repaint(); card?.focus({ preventScroll: true });
    },
    escape() { if (!visible(card)) return false; close(true); return true; },
    // What stands in front of the person now; the column says so itself (js/interaction-prompts.js viewingCandidates).
    viewing() {
      const ids = [];
      if (visible(talk)) ids.push(here());
      if (visible(card)) ids.push(card.dataset.thread);
      for (const slot of steward() ? welcome.visible() : []) {
        if (slot.node.contains(doc.activeElement)) ids.unshift(slot.row.sessionId);
        else ids.push(slot.row.sessionId);
      }
      return ids;
    },
    reported: welcome.reported, forget, inShort: cards.inShort,
  });
}
