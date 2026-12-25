'use strict';

// One question of the ask window: its choices or its text box, what it answers, and what it keeps of a half-written answer.
// It only draws and reads. Who asks, where the answer goes and when it is sent is the business of interaction-prompts.js.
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

export function drawQuestion(q, number, qid) {
  const offered = Array.isArray(q.options) ? q.options : [], mode = modeOf(q, offered);
  const block = document.createElement('fieldset');
  block.className = 'ask-question-card';
  const legend = document.createElement('legend');
  legend.className = 'ask-question-legend';
  legend.append(el('span', 'ask-question-kicker', q.header || t('ask.questionLabel', { number: number + 1 })),
    el('span', 'ask-mode-hint', mode === 'multiple' ? t('ask.chooseMany') : (mode === 'text' ? t('ask.writeAnswer') : t('ask.chooseOne'))));
  const words = questionText(q) || t('ask.questionLabel', { number: number + 1 });
  block.append(legend, el('div', 'ask-question-text', words));
  if (q.from?.page) block.appendChild(pageAddress(q.from));
  const questionId = String(q.id || `question_${number + 1}`), question = questionText(q) || `q${number}`;
  let options = [], other = null, box = null;
  if (offered.length && mode !== 'text') {
    const drawn = choiceList({ ...q, options: offered }, mode, `ask-${qid}-q${number}`);
    ({ options, other } = drawn);
    block.appendChild(drawn.list);
  } else block.appendChild(box = textBox(q, 3, words));

  const picked = () => options.filter(option => option.input.checked);
  const written = () => String((mode === 'text' ? box.value : other?.input.checked ? other.text.value : '') || '').trim();
  return {
    questionId, block,
    answer() {
      const selected = picked(), text = written();
      return {
        questionId, question,
        selectedOptionIds: selected.map(option => option.id),
        otherText: text,
        // Legacy field keeps older Workbench servers/clients interoperable during overlay upgrades.
        answer: [...selected.map(option => option.label), ...(text ? [text] : [])],
      };
    },
    // Shows what is picked, and says whether the question is answered.
    sync() {
      for (const option of options) option.wrap.classList.toggle('selected', option.input.checked);
      if (other) { other.wrap.classList.toggle('selected', other.input.checked); other.text.disabled = !other.input.checked; }
      const otherReady = !!other?.input.checked && !!written();
      const answered = mode === 'text' ? !!written() : (picked().length > 0 || otherReady) && (!other?.input.checked || otherReady);
      block.classList.toggle('needs-answer', !answered);
      return answered;
    },
    draft: () => ({ selected: picked().map(option => option.id), otherChecked: Boolean(other?.input.checked), otherText: String(other?.text.value || ''), text: String(box?.value || '') }),
    restore(saved) {
      for (const option of options) option.input.checked = saved.selected.includes(option.id);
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
