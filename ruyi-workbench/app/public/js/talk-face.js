'use strict';
// Live talk (4.0): what one sees of it, in the new look only. Four places, all of them there already, so nothing moves:
//   the edge    on the upper edge of the box: to whom, and whether it listens. The name is a button: somebody else
//   the words   in the box, where typed words stand. They lie over the field; what was typed is under them and comes back
//   the line    above the box, one at a time: what became of a sentence, and what one can do about it
//   the ring    round the microphone, thick while every sentence is taken, thin while only the name is listened for
// It decides nothing (js/talk.js does) and keeps nothing but what it has drawn.
import { icon } from './icons.js';
import { closePopover, popover } from './popover.js';
import { TALK_TIMES } from './talk.js';
import { el } from './util.js';

const LINES = 108;   // three lines of words at most, then the end of them

// seat() → { box, field, mic, above } of the view that is in front, or null.
export function createTalkFace({ t, seat, field = () => null, onTargets, later = (run, ms) => setTimeout(run, ms), drop = clearTimeout }) {
  const edge = el('div', 'talk-edge'), to = el('button', 'talk-to'), name = el('span', 'talk-name'), state = el('span', 'talk-state'), words = el('div', 'talk-words'), line = el('div', 'talk-line');
  const lead = el('span', 'talk-lead'), down = icon('caret', 12);
  to.type = 'button'; to.setAttribute('aria-haspopup', 'menu'); to.append(name); if (down) to.append(down);
  edge.append(lead, to, state); line.setAttribute('role', 'status'); words.setAttribute('aria-hidden', 'true');   // the sentence itself arrives in the conversation, where it is read out
  let clock = null, tall = null;
  to.addEventListener('click', () => onTargets(to));

  function level(now) {
    const field = seat()?.field;
    if (tall && tall !== field) { tall.style.minHeight = ''; tall = null; }
    if (!field || !now) { if (tall) { tall.style.minHeight = ''; tall = null; } return; }
    words.style.left = `${field.offsetLeft}px`; words.style.width = `${field.offsetWidth}px`;
    words.style.maxHeight = `${LINES}px`;
    tall = field; field.style.minHeight = `${Math.min(LINES, words.scrollHeight)}px`;
    words.style.top = `${field.offsetTop}px`; words.style.height = `${field.offsetHeight}px`;
    words.scrollTop = words.scrollHeight;
  }
  const button = act => { const node = el('button', 'look-word act', act.label); node.type = 'button'; node.addEventListener('click', () => { closePopover(); note(null); act.run(); }); return node; };
  // The line stands in the place of what is there else, for as long as it is there.
  function seatLine(above) { line.parentNode?.classList.remove('is-talk'); if (above) { above.append(line); above.classList.add('is-talk'); } else line.remove(); }
  function note(says) {
    drop(clock); clock = null;
    if (!says) { seatLine(null); return; }
    const now = seat(); if (!now) return;
    line.replaceChildren(el('span', 'talk-line-text', says.text), ...(says.acts || []).map(button));
    line.classList.toggle('is-quiet', says.quiet === true);
    if (line.parentNode !== now.above) seatLine(now.above);
    if (!says.lasts && !says.quiet) clock = later(() => seatLine(null), says.ms || TALK_TIMES.note);
  }
  // A list of whom it can be for. pick(one), or none().
  function targets(all, pick, none = () => {}, anchor = null) {
    const now = seat(); if (!now) return none();
    let taken = false;
    popover(anchor || now.mic, close => {
      const list = el('div', 'talk-list'); list.setAttribute('role', 'menu');
      for (const one of all) {
        const row = el('button', 'look-item', one.label); row.type = 'button'; row.setAttribute('role', 'menuitem');
        row.addEventListener('click', () => { taken = true; close(); pick(one); }); list.append(row);
      }
      return list;
    }, { placement: anchor ? 'bottom-start' : 'bottom-end', onOpen: node => node.querySelector('button')?.focus(), onClose: () => { if (!taken) none(); } });
    return undefined;
  }

  return {
    // info: { to, state: open | name | away | held | starting, minutes, name } or null: it does not listen.
    edge(info) {
      const now = seat();
      for (const mic of document.querySelectorAll('.composer-voice')) { if (info && mic === now?.mic) mic.dataset.talk = info.state; else delete mic.dataset.talk; }
      if (!info || !now) { edge.remove(); return; }
      lead.textContent = t('talk.to'); if (name.textContent !== info.to) name.textContent = info.to;
      to.title = t('talk.toHint');
      const says = [t(`talk.state.${info.state === 'away' ? 'name' : info.state}`, { name: info.name }), info.service || '', info.minutes > 0 && info.state !== 'held' ? t('talk.minutes', { n: info.minutes }) : ''].filter(Boolean).join(' · ');
      if (state.textContent !== says) state.textContent = says;
      if (edge.parentNode !== now.box) now.box.append(edge);
      if (line.isConnected && line.parentNode !== now.above) seatLine(now.above);     // the other view is in front now
    },
    // null: the same words, only paler or not. '': none.
    words(text, { pale = false } = {}) {
      const now = seat();
      if (text === '' || !now) { words.remove(); words.textContent = ''; level(false); return; }
      if (text !== null) words.textContent = text;
      words.classList.toggle('is-pale', pale);
      if (!words.textContent) return;
      if (words.parentNode !== now.box) now.box.append(words);
      level(true);
    },
    note, targets,
    // Words that nobody was given stay with the person: in the box, to be changed and sent by hand.
    // half: its first words, which stand there already. When they do not any more, they were changed or sent, and that counts.
    keep(text, half = '') {
      const into = seat()?.field || field(); if (!into) return;          // the look may have been changed just now: the box is there all the same
      const stands = String(into.value || '').trimEnd(), lines = stands.split('\n'), at = lines.lastIndexOf(half);
      if (half && at < 0) return;
      if (half) lines[at] = text;
      into.value = half ? lines.join('\n') : [stands, text].filter(Boolean).join('\n');
      into.dispatchEvent(new Event('input', { bubbles: true }));
    },
    // The first press: what is the microphone to do from now on?
    ways(pick) {
      const now = seat(); if (!now) return;
      popover(now.mic, close => {
        const list = el('div', 'talk-list talk-ways'); list.setAttribute('role', 'menu'); list.append(el('p', 'talk-ask', t('talk.menu.title')));
        for (const way of ['live', 'box']) {
          const row = el('button', 'look-item'); row.type = 'button'; row.setAttribute('role', 'menuitem'); row.dataset.way = way;
          const text = el('span'); text.append(el('b', '', t(`talk.menu.${way}`)), el('small', '', t(`talk.menu.${way}Hint`))); row.append(text);
          row.addEventListener('click', () => { close(); pick(way); }); list.append(row);
        }
        return list;
      }, { onOpen: node => node.querySelector('button')?.focus() });
    },
    // The look is taken off, or live talk is switched off.
    leave() { note(null); edge.remove(); words.remove(); level(false); for (const mic of document.querySelectorAll('.composer-voice')) delete mic.dataset.talk; },
  };
}
