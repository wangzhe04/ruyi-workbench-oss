'use strict';

// One drawing for whatever waits for the person in the new look (3.5 面4): a question of the program, or a request for permission. The same piece stands at the end of the
// talk, in the card above the box and in the steward's column; where it stands is the business of js/ask-seats.js, what a request says that of js/ask-words.js.
//   a question   one after the other in the same place, each answered by one press; choices with a picture stand side by side. What was chosen stays here until the last one is answered
//   a request    what will happen, red if it cannot be brought back, the names in a box that ends in the middle of a line, two answers of the same width: no before yes
// Answers and new grants wait 0.6 s after a change. A checked grant can always be cleared (js/prompt-press.js).
// The figures choose only among the choices of a question. A request has none, and Enter never says yes to one: that takes the pointer, or the space bar on the button.
import { drawQuestion } from './form-fields.js';
import { askedBy, askIntro, declineButton, oneAnswer, protectedNotice } from './direct-question.js';
import { inPictures, isPlain, modeOfQuestion, optionsOf, questionsOf, requestWords, untilWords } from './ask-words.js';
import { buildModal } from './modal.js';
import { consentLasts, visibleText } from './permission-summary.js';
import { getLocale, t } from './i18n.js';
import { apiErrorInfo } from './net.js';
import { icon } from './icons.js';
import { createPressGuard } from './prompt-press.js';
import { autoGrow, el, toast } from './util.js';

const TAKEN_MS = 180;                                  // so long one sees which one was taken
const NAMES = Object.freeze({ talk: 6, card: 6, side: 4, row: 6 });   // so many names are in sight before one asks for all
const calm = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

// A long name gives up letters in its middle. The whole list is measured in rounds, so a long batch takes one layout per round.
function fitNames(node) {
  const rows = [...node.querySelectorAll('.look-cut')].map(one => ({ one, room: one.clientWidth }))
    .filter(({ one, room }) => room && one.dataset.fit !== String(room));
  for (const { one, room } of rows) {
    one.dataset.fit = String(room);
    if (one.textContent !== one.dataset.name) one.textContent = one.dataset.name;
  }
  let pending = rows.filter(({ one, room }) => one.scrollWidth > room).map(({ one, room }) => {
    const chars = [...one.dataset.name];
    return { one, room, chars, low: 0, high: chars.length - 1, best: '…' };
  });
  while (pending.length) {
    for (const row of pending) {
      const keep = row.keep = Math.ceil((row.low + row.high) / 2);
      const tail = Math.min(12, row.chars.length >> 1, Math.max(1, keep - 1));
      row.one.textContent = row.chars.slice(0, keep - tail).join('').trimEnd() + '…' + row.chars.slice(row.chars.length - tail).join('');
    }
    for (const row of pending) {
      if (row.one.scrollWidth > row.room) row.high = row.keep - 1;
      else { row.low = row.keep; row.best = row.one.textContent; }
    }
    for (const row of pending) if (row.low >= row.high) row.one.textContent = row.best;
    pending = pending.filter(row => row.low < row.high);
  }
}

// To whom an answer goes, and whether it arrived. js/interaction-prompts.js (the window of the page of today) sends through here, too.
export async function sendAnswer(api, { sessionId, id }, answers, more = {}) {
  const content = answers.map(one => `${one.question}: ${one.answer.join(', ')}`).join('\n');
  const r = await api('/api/chat/answer', { method: 'POST', body: JSON.stringify({ sessionId, questionId: id, window: true, answers, content, ...more }) });
  if (!r?.ok || !(r.delivered || r.pendingDelivery)) throw new Error('answer was not delivered');
}
export const answerFailed = (error, say) => (error?.message === 'answer was not delivered' ? t('toast.answerNotDelivered') : t('toast.answerFail', { p1: say(error) }));

// A form keeps its fields between ticks. A language change restores the draft and any pending confirmation.
// kit: what the card shares with it. It stands apart from the card, which has enough to do with questions and requests.
function drawForm({ own, head, button, mind, press, byPress, drafts, edited, memory, failed }, item, at, node) {
  const all = questionsOf(item.payload), from = askedBy(all), body = el('div', 'look-form'); head(node, from ? t('ask.direct.title', { name: from.name }) : String(all[0].question || all[0].header || ''), '');
  if (from) body.append(askIntro(from, own.engine()));
  const states = all.map((one, i) => { const drawn = drawQuestion(one, i, item.id + at); body.append(drawn.block); return drawn; });
  const m = mind(item), submit = button('look-even', t('ask.submit'), 'submit'), decline = from ? [declineButton(() => { void send({ isError: true, declined: true }); })] : [];
  const one = oneAnswer(submit, decline), hint = el('span', 'look-asked-hint'), foot = el('div', 'look-asked-links');
  const guard = (control, key, run = control.onclick) => {
    press.watch(control, item.id + key);
    control.onclick = byPress(item, key, () => {
      // Disabling the button or removing the confirmation would send focus to the body.
      if (document.activeElement === control) node.focus({ preventScroll: true });
      run();
    });
  };
  if (from) guard(decline[0], 'decline');
  const sync = () => { let ready = states.length > 0; for (const state of states) ready = state.sync() && ready; submit.disabled = one.sending || !ready; hint.textContent = t(ready ? 'ask.ready' : 'ask.answerAll'); };
  const restore = () => {
    const saved = own.drafts.get(item.id);
    for (const state of states) if (saved?.[state.questionId]) state.restore(saved[state.questionId]);
    if (m.sending !== one.sending) { if (m.sending) one.begin(); else one.failed(); }
    if (!m.warning) body.querySelector('.ask-direct-protected')?.remove();
    sync();
  };
  drafts.set(node, restore);
  for (const state of states) state.listen(() => {
    m.warning = null; body.querySelector('.ask-direct-protected')?.remove();
    sync(); own.drafts.set(item.id, Object.fromEntries(states.map(each => [each.questionId, each.draft()]))); edited(node);
  });
  const values = () => states.map(state => state.answer());
  function showWarning() {
    if (!m.warning) return;
    const { error, answers } = m.warning, same = () => JSON.stringify(values()) === JSON.stringify(answers);
    if (!same()) { m.warning = null; return; }
    if (!protectedNotice(body, error, () => { if (same()) void send({ confirmed: true }); })) return;
    press.changed();
    guard(body.querySelector('.ask-direct-protected button'), 'confirm');
  }
  async function send(more = {}) {
    const answers = more.declined ? [] : values();   // what was filled in halfway does not leave with a no
    if (m.sending || !one.begin()) return;
    m.sending = true; m.warning = null;
    body.querySelector('.ask-direct-protected')?.remove(); edited(node);
    try { await sendAnswer(own.api, item, answers, more); own.answered(item, { left: more.declined === true }); }
    catch (error) {
      const { code } = apiErrorInfo(error);
      if (memory.get(item.id) !== m) {
        if (code === 'question.not_pending') toast(t('error.api.questionNotPending'), 'err');
        return;
      }
      m.sending = false;
      if (code === 'question.value_protected') m.warning = { error, answers };
      else toast(failed(item, error), 'err');
      if (body.isConnected) { one.failed(); sync(); showWarning(); edited(node); }
      else { m.retry = (m.retry || 0) + 1; own.changed(); }
    }
  }
  guard(submit, 'submit', () => { if (!submit.disabled) void send(); });
  foot.append(submit, ...decline, hint); if (item.deadlineAt > 0) { const left = el('span', 'look-asked-left'); left.dataset.left = 'question'; foot.append(left); }
  node.append(body, foot); restore(); showWarning();
}

// own: api · describe(item) · toolName(name) · folder(item) · nobodyElse(item) · engine() · drafts (Map) · decide(item, behavior, extra) → 'told' | 'gone' | '' · lasting(item, { thread, always })
//      canAlways(item) · peers(item) → [item] · answered(item, { said, no, left, gone }) · changed({ stepped, opened }) · errorText(error)
export function createAskCard(own) {
  const memory = new Map(), drawn = new WeakMap(), press = createPressGuard(); let large = null;
  const mind = item => { if (!memory.has(item.id)) memory.set(item.id, { at: 0, given: [], chosen: new Set(), text: '', row: {}, sending: false, taken: '', thread: false, always: false }); return memory.get(item.id); };
  // The same request may be visible in the report and the drawer. Share edits, but keep each list's height independent.
  const drafts = new WeakMap();
  function edited(node) {
    for (const other of document.querySelectorAll('.look-asked')) {
      if (node !== other && other.dataset.id === node.dataset.id) drafts.get(other)?.();
    }
  }
  const say = (key, params) => t('look.ask.' + key, params);
  const button = (cls, words, focus, run) => { const node = el('button', cls, words); node.type = 'button'; node.dataset.focus = focus; if (run) node.onclick = run; return node; };
  const forget = id => { memory.delete(String(id)); if (large?.id === String(id)) large.close(); };
  const refused = message => Object.assign(new Error(message), { status: 409 });
  function failed(item, error) {
    if (apiErrorInfo(error).code === 'question.not_pending') {
      own.answered(item, { gone: true });
      return t('error.api.questionNotPending');
    }
    return answerFailed(error, own.errorText);
  }

  /* ───── a question ───── */
  function picture(item, path) {
    const m = mind(item), pictures = m.pictures ||= new Map(), key = path;
    if (!pictures.has(key)) pictures.set(key, own.api(`/api/file/preview?path=${encodeURIComponent(path)}&relativeToSession=1&sessionId=${encodeURIComponent(item.sessionId)}`).then(got => (got?.kind === 'image' ? got.dataUri : ''), () => { pictures.delete(key); return ''; }));
    const frame = el('span', 'look-pic');
    void pictures.get(key).then(source => { if (source) { const image = el('img'); image.alt = ''; image.src = source; frame.append(image); } else frame.append(el('span', 'look-pic-none', say('noPicture'))); });
    return frame;
  }
  const answerOf = (question, at, chosen, words) => ({ questionId: String(question.id || `question_${at + 1}`), question: String(question.question || question.header || ''), selectedOptionIds: chosen.map(one => one.id), otherText: words, answer: [...chosen.map(one => one.label), ...(words ? [words] : [])] });
  async function settle(item, chosen, words, typed = false) {
    const m = mind(item), all = questionsOf(item.payload), at = m.at, repaint = () => own.changed();
    if (m.sending) return false;
    press.changed(); m.sending = true; m.taken = chosen.length === 1 ? chosen[0].id : ''; m.given[at] = answerOf(all[at], at, chosen, words); repaint();
    if (m.taken && !typed && !calm()) await new Promise(go => setTimeout(go, TAKEN_MS));
    if (memory.get(item.id) !== m) return false;
    if (at + 1 < all.length) { Object.assign(m, { at: at + 1, sending: false, taken: '', text: '' }); m.chosen.clear(); own.changed({ stepped: item }); return true; }
    try { await sendAnswer(own.api, item, m.given.slice(0, all.length), m.spoken ? { spoken: true } : {}); }
    catch (error) {
      Object.assign(m, { sending: false, taken: '' });
      const message = failed(item, error); repaint();
      if (typed) throw refused(message);
      toast(message, 'err'); return false;
    }
    const answer = m.given.at(-1);
    own.answered(item, { said: answer.answer.join(t('common.listSeparator')), ...(inPictures(all[at]) ? { selected: answer.selectedOptionIds } : {}) });
    return true;
  }
  const byPress = (item, key, run) => event => {
    const target = event?.currentTarget;
    if (target && (!target.isConnected || target.disabled) || !memory.has(item.id) || !press.accepts(item.id + key, event || {})) return;
    run(event);
  };

  // The large pictures are for inspection. Only the word beneath each picture gives the answer.
  function larger(item, options, choices) {
    const body = el('div', 'look-large'), question = questionsOf(item.payload)[mind(item).at];
    for (const [at, one] of options.entries()) {
      const figure = el('figure', 'look-large-one'), words = el('figcaption'), choice = choices.children[at];
      const take = button('look-even', say('take'), 'take' + at, byPress(item, 'large' + at, () => {
        large?.close();
        if (choice.isConnected && choice.getAttribute('aria-pressed') !== 'true') choice.onclick({ detail: 0, currentTarget: choice });
        press.changed();
      }));
      press.watch(take, item.id + 'large' + at); take.setAttribute('aria-label', `${say('take')} ${one.label}`);
      const text = el('span', 'look-choice-text'); text.append(el('b', '', one.label), el('span', '', one.description)); words.append(text, take); figure.append(picture(item, one.image), words); body.append(figure);
    }
    press.changed(); const shown = buildModal({ title: String(question.question || question.header || ''), body, size: 'large', extraClass: 'dynamic look-larger', onCancel: () => { large = null; press.changed(); } });
    large = { id: item.id, choices, close: () => { large = null; shown.close(); } };
  }

  function question(item, at, m, node) {
    const all = questionsOf(item.payload), step = Math.min(m.at, all.length - 1), now = all[step], mode = modeOfQuestion(now), options = mode === 'text' ? [] : optionsOf(now), pics = inPictures(now), free = now.allowOther !== false || mode === 'text';
    const words = String(now.question || now.header || ''), context = String(item.payload.context || '').trim();
    head(node, words, all.length > 1 ? say('nth', { n: step + 1, all: all.length }) : '');
    if ((at === 'card' || at === 'row') && context) { const why = el('p', 'look-asked-why', context); why.title = context; node.append(why); }
    const given = () => options.filter(one => m.chosen.has(one.id)), send = () => { const text = free ? m.text.trim() : ''; if (given().length || text) void settle(item, given(), text); };
    let done = null;
    if (options.length) {
      const list = el('div', `look-choices${pics ? ' is-pics' : ''}`); list.setAttribute('role', 'group'); list.dataset.many = String(Math.min(3, options.length === 4 ? 2 : options.length)); if (m.sending) list.dataset.gone = '1';
      for (const [i, one] of options.entries()) {
        const choice = button('look-choice' + (m.taken === one.id ? ' taken' : ''), '', 'choice' + i), text = el('span', 'look-choice-text'); text.append(el('b', '', one.label)); if (one.description) text.append(el('span', '', one.description));
        if (pics) choice.append(picture(item, one.image));
        choice.append(text); choice.disabled = m.sending; choice.dataset.option = one.id;
        press.watch(choice, item.id + 'choice' + i);
        if (mode === 'multiple') choice.setAttribute('aria-pressed', String(m.chosen.has(one.id)));
        choice.onclick = byPress(item, 'choice' + i, () => {
          if (mode !== 'multiple') { void settle(item, [one], ''); return; }
          if (!m.chosen.delete(one.id)) m.chosen.add(one.id);
          choice.setAttribute('aria-pressed', String(m.chosen.has(one.id))); done.disabled = !given().length; edited(node);
        });
        list.append(choice);
      }
      node.append(list);
    }
    const inline = at !== 'talk' || own.needsField?.(item) || m.text;
    const links = el('div', 'look-asked-links'), last = step + 1 === all.length, hint = !options.length ? (inline ? '' : say('below')) : mode === 'multiple' ? say('several') : !last ? say('oneNext') : say(pics ? 'onePicture' : 'one');
    if (mode === 'multiple') { done = button('look-even', say('done'), 'done', byPress(item, 'done', send)); press.watch(done, item.id + 'done'); done.disabled = m.sending || !given().length; links.append(done); }
    if (pics) { const zoom = button('look-word', say('larger', { n: options.length }), 'larger', () => larger(item, options, node.querySelector('.look-choices'))); zoom.disabled = m.sending; links.append(zoom); }
    if (step > 0) { const back = button('look-word', say('back'), 'back', () => { m.at = step - 1; m.chosen = new Set(m.given[m.at].selectedOptionIds); m.text = m.given[m.at].otherText; own.changed({ stepped: item }); }); back.disabled = m.sending; links.append(back); }
    const says = el('span', 'look-asked-hint', hint); links.append(says); if (item.deadlineAt > 0) { const left = el('span', 'look-asked-left'); left.dataset.left = 'question'; links.append(left); }
    node.append(links);
    if (free && inline) {
      const field = el('div', 'look-asked-field'), box = document.createElement('textarea'), go = button('look-asked-send', '', 'send', byPress(item, 'send', send)), glyph = icon('arrowUp', 16);
      press.watch(go, item.id + 'send');
      box.rows = 1; box.maxLength = 4000; box.value = m.text; box.placeholder = String(now.otherPlaceholder || say(options.length ? 'own' : 'ownOnly')); box.setAttribute('aria-label', box.placeholder); box.dataset.focus = 'own'; box.disabled = m.sending; if (glyph) go.append(glyph);
      go.title = say('send'); go.setAttribute('aria-label', say('send')); go.disabled = m.sending; box.oninput = () => { m.text = box.value; autoGrow(box); edited(node); };
      box.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); if (!event.repeat && press.settled()) send(); } };
      field.append(box, go); node.append(field);
      if (at === 'row' && pics && !m.text) {
        const write = button('look-word', say('ownShort'), 'write', () => {
          field.hidden = false; write.remove(); box.focus(); press.changed();
        });
        write.disabled = m.sending; field.hidden = true; links.insertBefore(write, says);
      }
    }
    drafts.set(node, () => {
      const box = node.querySelector('textarea');
      if (box && box.value !== m.text) {
        if (m.text && box.parentNode.hidden) { box.parentNode.hidden = false; node.querySelector('[data-focus="write"]')?.remove(); }
        box.value = m.text; autoGrow(box);
      }
      if (!done) return;
      const choices = node.querySelectorAll('.look-choice');
      options.forEach((one, i) => choices[i].setAttribute('aria-pressed', String(m.chosen.has(one.id))));
      done.disabled = m.sending || !given().length;
    });
  }

  const form = (item, at, node) => drawForm({ own, head, button, mind, press, byPress, drafts, edited, memory, failed }, item, at, node);

  /* ───── a request for permission ───── */
  const wordsOf = item => requestWords(item.payload, { t, view: own.describe(item) || {}, humanizeToolName: own.toolName, nobodyElse: own.nobodyElse(item), threadFolder: own.folder(item) });
  // → 'told' | 'gone' | '', as own.decide
  async function decide(item, yes, said = '', spoken = false) {
    const m = mind(item); if (m.sending) return '';
    const current = yes && m.thread && own.pending?.(item.sessionId, item.payload);
    press.changed(); m.sending = true; m.taken = yes ? 'yes' : 'no'; own.changed();
    const got = await own.decide(item, yes ? 'allow' : 'deny', yes ? (m.thread ? { scope: 'session' } : undefined) : { message: said ? say('instead', { words: said }) : t('permission.request.denied'), ...(spoken ? { spoken: true } : {}) });
    if (!got) { Object.assign(m, { sending: false, taken: '' }); own.changed(); return ''; }
    if (got === 'told' && yes && (!current || current())) own.lasting(item, { thread: m.thread, always: m.always });
    own.answered(item, { no: !yes, gone: got === 'gone' });
    return got;
  }
  // The same thing asked for more than once in this thread (reading and editing only): one yes for those that stand there now, no more.
  async function allowAll(peers) {
    if (peers.some(one => mind(one).sending)) return;
    press.changed(); for (const one of peers) mind(one).sending = true; own.changed();
    await Promise.all(peers.map(async one => { const m = mind(one), got = await own.decide(one, 'allow', undefined); if (got) own.answered(one, { gone: got === 'gone' }); else Object.assign(m, { sending: false, taken: '' }); }));
    own.changed();
  }
  function request(item, at, m, node) {
    const view = at === 'row' ? m.row : m;
    const w = wordsOf(item), most = NAMES[at], peers = own.peers(item), raw = view.raw ?? w.bare; head(node, w.title, '');
    if (w.lost) node.append(el('p', 'look-asked-lost', w.lost));
    if (w.notes.length) node.append(el('p', 'look-asked-note', w.notes.join(getLocale() === 'en-US' ? ' ' : '')));
    const namesId = 'lookNames-' + at + (at === 'row' ? '-' + item.id : '');
    if (w.names.length > 1 || w.showChecked) {
      const box = el('div', 'look-names' + (view.all ? ' is-all' : '')); box.id = namesId;
      box.setAttribute('role', 'list'); box.setAttribute('aria-label', say(w.partial || !view.all && w.names.length > most ? 'checkedNames' : 'allNames'));
      for (const one of view.all ? w.names : w.names.slice(0, most)) {
        const name = el('span', 'look-cut', one.name);
        name.dataset.name = one.name; name.dataset.title = name.title = one.title;
        name.setAttribute('role', 'listitem'); name.setAttribute('aria-label', one.title); box.append(name);
      }
      if (view.all) {
        box.tabIndex = 0; box.dataset.focus = 'names';
        box.onscroll = () => { if (box.isConnected) view.listTop = box.scrollTop; };
      } else view.listTop = 0;
      node.append(box);
      // A change from two columns to one can give a long name more space even in a narrower window.
      if (globalThis.ResizeObserver) new ResizeObserver(([entry]) => cut(entry.target)).observe(box);
    }
    const block = (text, cls = '') => { const pre = el('pre', `look-pre ${cls}`.trim(), text); pre.tabIndex = 0; pre.dataset.focus = 'pre' + cls; return pre; };
    if (w.command) node.append(block(w.command)); if (w.sent) node.append(block(w.sent, 'is-sent'));
    // Enter is what the hand does by habit. It says yes to nothing; it only says how one does it.
    const hold = el('span', 'look-asked-hold', w.hold), notByEnter = event => {
      if (event.key === ' ' && (!press.settled() || event.repeat)) event.preventDefault();
      if (event.key !== 'Enter') return;
      event.preventDefault(); hold.dataset.left = ''; hold.setAttribute('role', 'alert'); hold.textContent = say('notEnter');
    };
    const links = el('div', 'look-asked-links');
    const toggle = (key, label, expanded) => {
      const link = button('look-word', label, key, () => { view[key] = !expanded; view.lastToggle = key; own.changed({ opened: item }); });
      link.setAttribute('aria-expanded', String(Boolean(expanded)));
      if (key === 'all') link.setAttribute('aria-controls', namesId);
      links.append(link);
    };
    if (w.names.length > most) toggle('all', view.all ? say('fewer') : say(w.partial ? 'checked' : 'all', { n: w.names.length }), view.all);
    toggle('raw', say(raw ? 'rawShut' : 'raw'), raw);
    node.dataset.lastToggle = view.lastToggle || '';
    if (peers.length > 1 && !m.thread) { const all = button('look-word', say('peers', { n: peers.length }), 'peers', byPress(item, 'peers', () => { void allowAll(peers); })); press.watch(all, item.id + 'peers'); all.disabled = m.sending; all.onkeydown = notByEnter; links.append(all); }
    node.append(links);
    if (raw) {
      const sent = own.describe(item)?.sent || item.payload.input;
      const args = typeof sent === 'string' ? sent : JSON.stringify(sent ?? {}, null, 2);
      node.append(block(visibleText([item.payload.toolName, args].join('\n')), 'is-raw'));
    }
    const does = el('div', 'look-asked-does'), pair = el('span', 'look-pair'); if (item.deadlineAt > 0) hold.dataset.left = 'request';
    for (const [name, words, yes] of [['no', w.no, false], ['yes', w.yes, true]]) {
      const answer = button('look-even' + (m.taken === name ? ' taken' : ''), words, name, byPress(item, name, () => { void decide(item, yes); })); answer.dataset.answer = name; answer.disabled = m.sending; press.watch(answer, item.id + name); pair.append(answer);
    }
    if (m.sending) pair.dataset.gone = '1';
    pair.lastChild.onkeydown = notByEnter;
    does.append(pair, hold); node.append(does);
    if (consentLasts(item.payload)) {
      const lasting = el('details', 'look-asked-lasting'), tool = own.toolName(item.payload.toolName);
      const summary = el('summary', '', say(m.always ? 'lastingAll' : m.thread ? 'lastingHere' : 'lasting', { tool }));
      summary.dataset.focus = 'lasting';
      lasting.append(summary);
      lasting.open = Boolean(m.expanded);
      lasting.ontoggle = () => {
        if (!lasting.isConnected || lasting.open === m.expanded) return;
        m.expanded = lasting.open;
        press.changed();
        if (lasting.open && at === 'talk') own.changed({ opened: item });
      };
      const tick = (key, words) => {
        const line = el('label', 'look-tick-line'), box = document.createElement('input');
        box.type = 'checkbox'; box.checked = m[key]; box.disabled = m.sending; box.dataset.focus = key;
        press.watch(line, item.id + key);
        line.onclick = event => { if (!press.accepts(item.id + key, event) && !m[key]) event.preventDefault(); };
        box.onchange = () => {
          m[key] = box.checked;
          if (key === 'always' && box.checked) m.thread = true;
          if (!m.thread) m.always = false;
          own.changed();
        };
        line.append(box, el('span', '', words)); return line;
      };
      lasting.append(tick('thread', say('thread', { tool }))); if (own.canAlways(item)) lasting.append(tick('always', say('always', { tool })));
      if (item.payload.job) lasting.append(el('span', 'look-asked-hint', t('permission.motion.lasting')));
      node.append(lasting);
    }
  }

  /* ───── the piece ───── */
  function head(node, words, aside) {
    const title = el('h3', 'look-asked-title'), sign = el('i', 'look-asked-sign'), text = el('span', '', words); sign.setAttribute('aria-hidden', 'true'); text.id = `lookAsked-${node.dataset.at}`; title.append(sign, text); if (aside) title.append(el('small', '', aside));
    if (node.dataset.at === 'row') text.id += '-' + node.dataset.id;
    node.setAttribute('aria-labelledby', text.id); node.append(title);
  }
  const factsOf = (item, at) => {
    const m = mind(item), of = [getLocale(), item.id, m.sending, m.taken];
    if (item.type === 'question') return isPlain(questionsOf(item.payload)) ? [...of, m.at, item.deadlineAt > 0, at === 'talk' && own.needsField?.(item)] : [getLocale(), item.id, m.retry];
    const view = at === 'row' ? m.row : m;
    return [...of, view.all, view.raw, m.thread, m.always, item.deadlineAt > 0, own.peers(item).map(one => one.id), wordsOf(item)];
  };
  // node: what this function gave last time, or null. It is touched only when something in it has changed; the keyboard stays where it was.
  function draw(node, item, at) {
    const facts = JSON.stringify(factsOf(item, at));
    if (node && drawn.get(node) === facts) { tick(node, item); return node; }
    const fresh = node || el('section', 'look-asked'), active = document.activeElement, focus = fresh.contains(active) ? active.dataset.focus || '' : '', spot = focus === 'own' ? [active.selectionStart, active.selectionEnd] : null, scrolled = fresh.querySelector('.look-names')?.scrollTop || 0;
    // The browser updates open before it dispatches toggle.
    const lasting = fresh.querySelector('.look-asked-lasting');
    if (lasting) mind(item).expanded = lasting.open;
    drawn.set(fresh, facts); Object.assign(fresh.dataset, { at, id: item.id, kind: item.type }); fresh.setAttribute('role', 'group'); fresh.tabIndex = -1; fresh.replaceChildren(); fresh.classList.toggle('is-permit', item.type !== 'question');
    if (item.type !== 'question') request(item, at, mind(item), fresh); else if (isPlain(questionsOf(item.payload))) question(item, at, mind(item), fresh); else form(item, at, fresh);
    if (scrolled && fresh.querySelector('.look-names')) fresh.querySelector('.look-names').scrollTop = scrolled;
    if (focus) { const again = fresh.querySelector(`[data-focus="${focus}"]:not(:disabled)`) || fresh; again.focus({ preventScroll: true }); if (spot) again.setSelectionRange?.(...spot); }
    fresh.onkeydown = event => keys(event, fresh, item);
    if (!mind(item).sending) press.changed();
    tick(fresh, item); cut(fresh);
    return fresh;
  }
  // The seconds run without anything else being touched.
  function tick(node, item) { for (const one of node.querySelectorAll('[data-left]')) if (one.dataset.left && item.deadlineAt > 0) { const text = untilWords(Math.max(0, item.deadlineAt - Date.now()), t, one.dataset.left === 'question'); if (one.textContent !== text) one.textContent = text; } }
  function keys(event, node, item) {
    const list = event.target.closest?.('.look-choices') || (event.target === node ? node.querySelector('.look-choices') : null), pair = event.target.closest?.('.look-pair');
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey) return;
    if (list && /^[1-9]$/.test(event.key)) { const choice = list.children[event.key - 1]; if (choice && !choice.disabled) { event.preventDefault(); if (!event.repeat) choice.onclick({ detail: 0, currentTarget: choice }); } return; }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]; if (!step || !(list || pair)) return;
    const all = [...(list || pair).querySelectorAll('button:not(:disabled)')]; if (!all.length) return;
    const here = all.indexOf(event.target); event.preventDefault(); all[here < 0 ? 0 : (here + step + all.length) % all.length].focus();
  }
  function cut(node) {
    const m = memory.get(node.dataset.id), top = (node.dataset.at === 'row' ? m?.row : m)?.listTop;
    const list = top && node.isConnected && node.querySelector('.look-names.is-all');
    if (list) list.scrollTop = top;
    fitNames(node);
  }

  // Send to the displayed question by id, including any checked options.
  // To a request they say what to do instead: a no with a reason, never a yes. "Yes, go on" would be a no as well, so it is said first, and the same words count when they are sent again.
  // → what is to be said of it ('' = the page shows it itself), or false: these words are not for this piece.
  // no: they are a plain no, spoken (js/talk.js). There is nothing to misunderstand, so it counts at once.
  async function take(item, words, no = false, spoken = false) {
    if (item.type !== 'question') {
      const m = mind(item), w = wordsOf(item);
      if (!no && (m.words !== words || !press.settled())) { m.words = words; press.changed(); throw Object.assign(new Error(say('insteadFirst', { no: w.no, yes: w.yes })), { status: 409 }); }
      if (await decide(item, false, words, spoken) !== 'told') throw Object.assign(new Error(say('notTold')), { status: 409 });   // it stays in the box
      return say('toldInstead');
    }
    const all = questionsOf(item.payload), m = memory.get(item.id);
    if (!m) return false;
    const now = all[m.at], mode = modeOfQuestion(now);
    if (!isPlain(all) || mode !== 'text' && now.allowOther === false) throw refused(t('error.code.threadChooseOnCard'));
    if (words.length > 4000) throw refused(t('error.code.threadAnswerTooLong', { maxChars: 4000 }));
    const chosen = mode === 'multiple' ? optionsOf(now).filter(one => m.chosen.has(one.id)) : [];
    m.spoken ||= spoken;      // one answer of several that was said, and the turn goes on with it: 13by
    const last = m.at + 1 === all.length; if (!await settle(item, chosen, words, true)) throw refused(t('toast.answerNotDelivered'));
    return last ? say('toldYes', { name: own.title(item) }) : '';
  }
  // The short form, for one line: what is asked, and whether it can be brought back.
  const inShort = item => {
    if (item.type === 'question') {
      const all = questionsOf(item.payload), now = all[Math.min(mind(item).at, all.length - 1)];
      return String(now?.question || now?.header || '');
    }
    const w = wordsOf(item);
    return w.lostShort ? say('shortLost', { what: w.title, lost: w.lostShort }) : w.title;
  };
  function checkPictures() { if (large && !large.choices.isConnected) { large.close(); press.changed(); } }
  return Object.freeze({ draw, cut, forget, inShort, wordsOf, take, checkPictures, uncover: press.changed, step: item => mind(item).at, extended: item => mind(item).thread, begun: id => { const m = memory.get(id); return Boolean(m && (m.at || m.text || m.chosen.size)) || own.drafts.has(id); } });
}
