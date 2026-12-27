'use strict';

// One question of the ask window: its choices, its text box or its control, what it answers, and what it keeps of a half-written
// answer. It only draws and reads. Who asks, where the answer goes and when it is sent is the business of interaction-prompts.js.
// A control (a number, a date, a switch, a list that is searched) stands where the server has asked for one (04m `input`). No
// rule about a value is here: the server judges what is sent, the same way as what was typed into a text box.
import { el } from './util.js';
import { t } from './i18n.js';
import { pageAddress, questionText } from './direct-question.js';

const modeOf = (q, options) => {
  const asked = String(q.answerMode || '').toLowerCase();
  const mode = ['single', 'multiple', 'text'].includes(asked) ? asked : (options.length ? (q.multiSelect ? 'multiple' : 'single') : 'text');
  return !options.length && mode !== 'text' ? 'text' : mode;
};

// A radio button or a checkbox as a card: the input, its mark, its words.
function optionCard(type, name, value, label, description, cls = 'ask-option-card') {
  const wrap = el('label', cls), input = document.createElement('input');
  input.type = type; input.name = name; input.value = value;
  const indicator = el('span', 'ask-option-indicator'); indicator.setAttribute('aria-hidden', 'true');
  const copy = el('span', 'ask-option-copy');
  copy.appendChild(el('span', 'ask-option-label', label));
  if (description) copy.appendChild(el('span', 'ask-option-description', description));
  wrap.append(input, indicator, copy);
  return { wrap, input };
}

function textBox(q, rows, label) {
  const box = document.createElement('textarea');
  box.className = 'ask-text-input'; box.rows = rows; box.maxLength = 4000;
  box.placeholder = q.otherPlaceholder || t(rows > 2 ? 'ask.textPlaceholder' : 'ask.otherPlaceholder');
  box.setAttribute('aria-label', label);
  return box;
}

// The offered choices, and the card for an answer of one's own.
function choiceList(q, mode, name) {
  const list = el('div', 'ask-option-list'), type = mode === 'multiple' ? 'checkbox' : 'radio';
  const options = q.options.map((opt, index) => {
    const label = typeof opt === 'string' ? opt : (opt.label || opt.value || JSON.stringify(opt));
    const id = String((opt && typeof opt === 'object' && opt.id) || `option_${index + 1}`);
    const { wrap, input } = optionCard(type, name, id, label, typeof opt === 'object' ? String(opt.description || '') : '');
    list.appendChild(wrap);
    return { id, label, input, wrap };
  });
  if (q.allowOther === false) return { list, options, other: null };
  const card = el('div', 'ask-other-card');
  const { wrap, input } = optionCard(type, name, '__other__', q.otherLabel || t('ask.other'), t('ask.otherDescription'), 'ask-option-card ask-other-choice');
  const text = textBox(q, 2, q.otherLabel || t('ask.other'));
  text.classList.add('ask-other-input');
  text.disabled = true;
  card.append(wrap, text);
  list.appendChild(card);
  return { list, options, other: { wrap, input, text } };
}

const limitWords = input => (input.limits || []).map(([need, limit]) => t('error.need.' + need, { limit })).join(t('ask.direct.comma'));
const hintLine = text => el('div', 'ask-field-hint', text);

// Every control: `node`; `read` gives a string ('' = nothing there); `write` puts it back; `listen` tells of a change.
function lineField(input, label) {
  const node = el('div', 'ask-field'), box = el('input', 'ask-text-input ask-field-line');
  box.type = { date: 'date', datetime: 'datetime-local' }[input.kind] || 'text';
  if (input.kind === 'number') {   // not type="number": it would swallow the full-width digits that the server understands
    box.setAttribute('inputmode', input.integer ? 'numeric' : 'decimal');
    box.maxLength = 100;
  }
  box.setAttribute('aria-label', label);
  box.value = input.value || '';
  node.appendChild(box);
  if (input.limits?.length) node.appendChild(hintLine(limitWords(input)));
  // The browser's box gives nothing until both halves are filled in, and the button would stay grey without a word why.
  if (input.kind === 'datetime') node.appendChild(hintLine(t('ask.dayAndTime')));
  return { node, read: () => String(box.value || '').trim(), write: value => { box.value = value; }, listen: changed => box.addEventListener('input', changed) };
}

function switchField(input, label, words) {
  const node = el('label', 'ask-switch'), box = document.createElement('input'), word = el('span', 'ask-switch-word');
  box.type = 'checkbox'; box.checked = input.value === true;
  box.setAttribute('role', 'switch'); box.setAttribute('aria-label', label);
  const show = () => { word.textContent = words(box.checked ? input.on : input.off); };
  show();
  node.append(box, word);
  return { node, read: () => (box.checked ? 'on' : 'off'), write: value => { box.checked = value === 'on'; show(); },
    listen: changed => box.addEventListener('change', () => { show(); changed(); }) };
}

// What one answer can carry on its way (04 normalizeQuestionAnswer, and the text boxes here): more would arrive cut short.
const ANSWER_ROOM = 4000;

// A long list: a search box above the names. What is picked stays picked while the search shows other names, and is named below.
function listField(input, label, name) {
  const node = el('div', 'ask-field ask-pick'), search = el('input', 'ask-text-input ask-field-line'), list = el('div', 'ask-pick-list'), status = hintLine('');
  search.type = 'search'; search.placeholder = t('ask.search'); search.setAttribute('aria-label', t('ask.search'));
  list.setAttribute('role', input.multiple ? 'group' : 'radiogroup'); list.setAttribute('aria-label', label);
  status.setAttribute('role', 'status');
  const rows = input.choices.map((text, index) => {
    const row = el('label', 'ask-pick-row'), box = document.createElement('input');
    box.type = input.multiple ? 'checkbox' : 'radio'; box.name = name; box.value = String(index);
    row.append(box, el('span', '', text));
    list.appendChild(row);
    return { row, box, text };
  });
  const plain = text => String(text).normalize('NFKC').toLowerCase().trim();
  const picked = () => rows.filter(one => one.box.checked).map(one => one.text);
  const read = () => picked().join('\n'), fits = () => read().length <= ANSWER_ROOM;
  const show = () => {
    const wanted = plain(search.value);
    for (const one of rows) one.row.hidden = !plain(one.text).includes(wanted);
    const names = picked();
    status.textContent = [fits() ? '' : t('ask.tooMany'), rows.every(one => one.row.hidden) ? t('ask.noMatch') : '', names.length ? t('ask.chosen', { names: names.join(t('ask.direct.comma')) }) : '', limitWords(input)].filter(Boolean).join('\n');
  };
  const write = value => { const wanted = String(value).split('\n'); for (const one of rows) one.box.checked = wanted.includes(one.text); show(); };
  write((input.value || []).join('\n'));
  node.append(search, list, status);
  return { node, read, fits, write,
    listen: changed => {
      search.addEventListener('input', show);
      for (const one of rows) one.box.addEventListener('change', () => { show(); changed(); });
    } };
}

// A question with a control. "Leave this out" (an optional field) is a box of its own below: filling the control takes it back.
function controlPart(input, q, label, name) {
  const offered = Array.isArray(q.options) ? q.options : [];
  const words = id => offered.find(option => option.id === id)?.label || '';
  const field = input.kind === 'switch' ? switchField(input, label, words) : input.kind === 'list' ? listField(input, label, name) : lineField(input, label);
  const node = el('div', 'ask-option-list');
  node.appendChild(field.node);
  const skips = offered.filter(option => option.id !== input.on && option.id !== input.off).map(option => {
    const card = optionCard('checkbox', name + '-skip', option.id, option.label, option.description, 'ask-option-card ask-field-skip');
    node.appendChild(card.wrap);
    return { id: option.id, label: option.label, ...card };
  });
  const left = () => skips.filter(skip => skip.input.checked);
  const given = () => (left().length ? '' : field.read());
  const picked = () => {
    if (left().length) return left();
    if (input.kind !== 'switch') return [];
    const id = field.read() === 'on' ? input.on : input.off;
    return [{ id, label: words(id) }];
  };
  return {
    node, picked,
    written: () => (input.kind === 'switch' ? '' : given()),
    sync() {
      for (const skip of skips) skip.wrap.classList.toggle('selected', skip.input.checked);
      return left().length > 0 || !!field.read() && (field.fits?.() ?? true);
    },
    draft: () => ({ skip: left().length > 0, field: field.read() }),
    restore(saved) { for (const skip of skips) skip.input.checked = !!saved.skip; field.write(saved.field || ''); },
    listen(changed) {
      for (const skip of skips) skip.input.addEventListener('change', changed);
      field.listen(() => { for (const skip of skips) skip.input.checked = false; changed(); });
    },
  };
}

// A question without a control: the offered choices with a box for an answer of one's own, or one text box.
function plainPart(q, offered, mode, label, name) {
  const box = offered.length && mode !== 'text' ? null : textBox(q, 3, label);
  const { list = box, options = [], other = null } = box ? {} : choiceList({ ...q, options: offered }, mode, name);
  const picked = () => options.filter(option => option.input.checked);
  const written = () => String((mode === 'text' ? box.value : other?.input.checked ? other.text.value : '') || '').trim();
  return {
    node: list, picked, written,
    // Shows what is picked, and says whether the question is answered.
    sync() {
      for (const option of options) option.wrap.classList.toggle('selected', option.input.checked);
      if (other) { other.wrap.classList.toggle('selected', other.input.checked); other.text.disabled = !other.input.checked; }
      const otherReady = !!other?.input.checked && !!written();
      return mode === 'text' ? !!written() : (picked().length > 0 || otherReady) && (!other?.input.checked || otherReady);
    },
    draft: () => ({ selected: picked().map(option => option.id), otherChecked: Boolean(other?.input.checked), otherText: String(other?.text.value || ''), text: String(box?.value || '') }),
    restore(saved) {
      for (const option of options) option.input.checked = !!saved.selected?.includes(option.id);
      if (other) { other.input.checked = saved.otherChecked; other.text.value = saved.otherText; }
      if (box) box.value = saved.text;
    },
    listen(changed) {
      for (const option of options) option.input.addEventListener('change', changed);
      other?.input.addEventListener('change', changed);
      other?.text.addEventListener('input', () => {
        if (String(other.text.value || '').trim()) other.input.checked = true;
        changed();
      });
      box?.addEventListener('input', changed);
    },
  };
}

export function drawQuestion(q, number, qid) {
  const offered = Array.isArray(q.options) ? q.options : [], mode = modeOf(q, offered);
  const input = q.from?.input || q.input || null;   // for a connector it stands beside its words
  const block = document.createElement('fieldset');
  block.className = 'ask-question-card';
  const legend = document.createElement('legend');
  legend.className = 'ask-question-legend';
  const many = input ? !!input.multiple : mode === 'multiple', free = input ? ['number', 'date', 'datetime'].includes(input.kind) : mode === 'text';
  legend.append(el('span', 'ask-question-kicker', q.header || t('ask.questionLabel', { number: number + 1 })));
  // A switch is already set one way or the other: there is nothing to choose or to write, and no hint.
  if (input?.kind !== 'switch') legend.appendChild(el('span', 'ask-mode-hint', many ? t('ask.chooseMany') : (free ? t('ask.writeAnswer') : t('ask.chooseOne'))));
  const words = input?.lead || questionText(q) || t('ask.questionLabel', { number: number + 1 });
  block.append(legend, el('div', 'ask-question-text', words));
  if (q.from?.page) block.appendChild(pageAddress(q.from));
  const questionId = String(q.id || `question_${number + 1}`), question = questionText(q) || `q${number}`, name = `ask-${qid}-q${number}`;
  const part = input ? controlPart(input, q, q.header || words, name) : plainPart(q, offered, mode, words, name);
  block.appendChild(part.node);
  return {
    questionId, block,
    answer() {
      const selected = part.picked(), text = part.written();
      return {
        questionId, question,
        selectedOptionIds: selected.map(option => option.id),
        otherText: text,
        // Legacy field keeps older Workbench servers/clients interoperable during overlay upgrades.
        answer: [...selected.map(option => option.label), ...(text ? [text] : [])],
      };
    },
    sync() {
      const answered = part.sync();
      block.classList.toggle('needs-answer', !answered);
      return answered;
    },
    draft: part.draft, restore: part.restore, listen: part.listen,
  };
}
