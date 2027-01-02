'use strict';

// One line above both views for somebody who had the look before 4.0 and never chose one: this is the new look, this is how to go back. The server notes that the page has
// changed (config.newLookSince: 'due', 01-config); the first page that shows the line says when, and it stands there for a day from then on, in every window, until one
// click: back to the old look, or away with it. A new installation has nothing to go back to, and whoever has chosen a look, this one or the other, hears nothing.
import { $, CONFIG_CHANGED_EVENT, el } from './util.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { t } from './i18n.js';

const DAY = 24 * 60 * 60 * 1000;
// How long the line still stands: 0, not at all.
export function sayNewLook(config, now = Date.now()) {
  if (config?.newLook !== true || !config.newLookSince) return 0;
  const past = config.newLookSince === 'due' ? 0 : now - Date.parse(config.newLookSince); return past >= 0 && past < DAY ? DAY - past : 0;
}

// save(patch): the settings of the page; true when they are saved.
export function bindLookNote({ state, save }) {
  const bar = $('lookNoteBar'); if (!bar) return;
  const words = el('span', 'look-note-words'), back = el('button', 'look-word'), place = el('span', 'look-note-place'), shut = el('button', 'look-note-shut', '×'); let busy = false, told = false, over = 0;
  const done = async patch => { if (busy) return; busy = true; try { if (await save({ newLookSince: '', ...patch })) paint(); } finally { busy = false; } };
  back.type = shut.type = 'button';
  back.onclick = () => done({ newLook: false }); shut.onclick = () => done({});
  bar.append(words, back, place, shut);
  function paint() {
    const left = isNextLook() ? sayNewLook(state.config) : 0, show = left > 0; clearTimeout(over); if (show) {
      over = setTimeout(paint, left + 1000); over.unref?.();   // a window can stay open longer than the day
      if (state.config.newLookSince === 'due' && !told) { told = true; void save({ newLookSince: new Date().toISOString() }); }
      for (const [node, key] of [[words, 'look.note'], [back, 'look.note.back'], [place, 'look.note.place']]) if (node.textContent !== t(key)) node.textContent = t(key);
      shut.title = t('common.gotIt'); shut.setAttribute('aria-label', shut.title);
    }
    if (bar.hidden === show) bar.hidden = !show;
  }
  document.addEventListener(CONFIG_CHANGED_EVENT, paint); document.addEventListener(LOOK_EVENT, paint); window.addEventListener('i18n:change', paint); paint();
}
