'use strict';

import { applyTranslations } from './i18n.js';
import { createMoves } from './look-moves.js';
import { stewardEscapeStack } from './steward-chips.js';

// The steward's four pages in the new look: 定时 · 约定 · 流水 · 记忆 are words in the line above his talk, where 过程 and 成果 stand for a thread, and open in the same column, beside
// the talk. As everywhere in this look nothing is drawn twice: three of them are sections of Settings (js/steward-settings.js), lent to the column while it shows them and back in their
// place when it shuts or Settings open; the fourth is the list of js/steward-agreements.js.
// While a page is open the thread beside him is put away as if its column were folded (js/steward-board.js asks stewardPageOpen), and stands there again afterwards.
const doc = globalThis.document;
const $ = id => doc.getElementById(id);
const PAGES = { schedule: 'cfgStewardGroupSchedule', agreed: '', decisions: 'cfgStewardGroupDecisions', memory: 'cfgStewardGroupMemory' };
let own = null, live = null;

// js/steward-shell.js: canEnter() · enter() to his view · agreed() → { body, load } · load(section) reads a list again · settle() the thread beside him comes or goes · away() one that lies over the talk shuts.
export function bindStewardPages(given) { own = given; }
export const stewardPageOpen = () => Boolean(live?.page());
// false: not here (the old look, a section that has no page, or the steward is switched off); then Settings show it.
export function openStewardPage(section) {
  if (!live || !own || !Object.hasOwn(PAGES, section)) return false;
  if (!own.canEnter()) { live.shut(false); return false; }
  live.show(section);
  return true;
}
export function shutStewardPage() { live?.shut(false); }   // somebody wants to see a thread: whoever asks for it puts it there
export function renewStewardPage() { live?.renew(); }      // he has said something: what he noted or did may stand in the list

// Called by js/look-talk.js while it fills the menu of his name: as narrow as a phone, that is where the four stand.
export function furnishStewardPages({ later, make, add, listen }, menu) {
  const shell = $('stewardShell'), root = doc.documentElement, settings = $('settingsModal'), pocket = $('railPocket');
  const nav = make('nav', 'look-sides look-his-words', { id: 'lookHisWords', 'data-i18n-attr': 'aria-label:shell.lens.steward' }), words = new Map();
  const body = make('div', 'look-his-body', { id: 'lookHisBody' }), pane = make('aside', 'look-his', { id: 'lookHis', hidden: '' }, body);
  const inMenu = make('div', 'look-his-menu');
  let now = '', opener = null, lent = null, agreed = null;
  for (const section of Object.keys(PAGES)) {
    const label = () => make('span', '', { 'data-i18n': 'look.his.' + section });
    const word = make('button', 'look-word look-side', { type: 'button', 'data-page': section, 'aria-controls': 'lookHis', 'aria-expanded': 'false', id: 'lookHis-' + section }, label(), make('small', ''));
    const item = make('button', 'look-item', { type: 'button', 'data-page': section }, label());
    word.onclick = () => (now === section ? shut() : show(section)); item.onclick = () => show(section);
    words.set(section, word); nav.append(word); inMenu.append(item);
  }
  const fold = make('button', 'look-word look-his-shut', { type: 'button', id: 'lookHisShutBtn', 'data-i18n': 'look.side.shut' });
  fold.onclick = () => (now ? shut() : $('stewardSideToggleBtn').click());   // the same word shuts the thread that stands there
  nav.append(fold); menu.append(inMenu);
  add(nav, shell); add(pane, shell);

  const here = () => root.getAttribute('data-shell-mode') === 'steward', seen = node => Boolean(node?.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
  let coming = false;
  function lend() {
    lent = createMoves(doc);
    if (now === 'agreed') { agreed = own.agreed(); lent.add(agreed.body, body); return; }
    const section = $(PAGES[now]), note = $('cfgStewardNote');
    if (note) { note.textContent = ''; lent.move(note, body); lent.later(() => { note.textContent = ''; }); }
    lent.move(section, body);
    // The list first, and below it what is done with all of it.
    if (now === 'memory') lent.move($('cfgStewardMemoryPanel'), section, section.querySelector('.prov-hint'));
    if (now === 'decisions') lent.move($('cfgStewardDecisionsMoreBtn'), section);
  }
  function giveBack() { lent?.back(); lent = agreed = null; }
  const load = quiet => { if (agreed) void agreed.load('', quiet); else if (lent) void own.load(now); };
  function paint() {
    pane.hidden = !now; shell.classList.toggle('has-page', Boolean(now)); $('appBody')?.classList.toggle('has-his', Boolean(now));
    for (const [section, word] of words) word.setAttribute('aria-expanded', String(section === now));
    if (now) pane.setAttribute('aria-labelledby', words.get(now).id);
  }
  function show(section) {
    if (!now) { opener = doc.activeElement; own.away(); }
    const other = now !== section;
    if (other) { giveBack(); now = section; if (section === 'agreed' || !settingsUp()) lend(); body.scrollTop = 0; }
    paint();
    if (other) own.settle();
    load(false);
    if (here()) land(); else { coming = true; own.enter(); }
  }
  const land = () => words.get(now).focus({ preventScroll: true });
  // From the workbench: his view comes first, and it may take a moment.
  const arrival = new MutationObserver(() => { if (coming && now && here()) { own.settle(); land(); } if (here()) coming = false; });
  arrival.observe(root, { attributes: true, attributeFilter: ['data-shell-mode'] });
  // back: the person shut it, so the thread comes back and the keyboard goes where it was. Whoever writes in the talk goes on writing there.
  function shut(back = true) {
    if (!now) return;
    const at = doc.activeElement, inside = !at || at === doc.body || pane.contains(at) || nav.contains(at), word = words.get(now);
    if (pane.contains(at)) at.blur();   // what was written in a note is kept when the keyboard leaves it
    now = ''; paint(); giveBack();
    if (!back) return;
    own.settle();   // the thread that comes back may take the keyboard
    if (!inside) { if (doc.activeElement !== at) at.focus({ preventScroll: true }); return; }
    const name = menu.previousElementSibling, way = opener?.closest?.('#appGearMenu') ? $('appGearBtn') : menu.contains(opener) ? name : opener;
    ([way === doc.body ? null : way, word, name].find(seen) || $('stewardComposerInput')).focus({ preventScroll: true });
  }
  // Settings show the same sections: they have them for as long as they are open.
  const settingsUp = () => Boolean(settings) && !settings.classList.contains('hidden');
  const swap = new MutationObserver(() => { if (!now || now === 'agreed') return; if (settingsUp()) giveBack(); else if (!lent) { lend(); load(); } });
  if (settings) swap.observe(settings, { attributes: true, attributeFilter: ['class'] });
  // The numbers are those of the foot of the list (js/rail-pocket.js): how many are planned, and whether he has noted something new about the person.
  const tell = () => { for (const [section, part] of [['schedule', 'n'], ['memory', 'new']]) {
    const text = pocket?.querySelector(`[data-pocket="${section}"] .rail-pocket-${part}`)?.textContent || '', mark = words.get(section).lastChild;
    if (mark.textContent !== text) mark.textContent = text;
  } };
  const count = new MutationObserver(tell); if (pocket) count.observe(pocket, { childList: true, characterData: true, subtree: true });
  // Where the page lies over the talk the box stays in sight below it (css/looks/next.css).
  const clear = () => { const box = $('stewardComposer'); if (seen(box)) pane.style.setProperty('--his-clear', `${Math.round(shell.getBoundingClientRect().bottom - box.getBoundingClientRect().top)}px`); };
  const sizes = globalThis.ResizeObserver ? new ResizeObserver(clear) : null; for (const node of [shell, $('stewardComposer')]) if (node) sizes?.observe(node);

  listen(nav, 'keydown', event => {
    const all = [...nav.children].filter(seen), at = all.indexOf(doc.activeElement), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined || at < 0) return;
    event.preventDefault(); all[(to + all.length) % all.length].focus();
  });
  // Esc closes one layer: what lies above the page, a question in it, then the page.
  listen(doc, 'keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !now || !here()) return;
    if (doc.querySelector('.modal-backdrop:not(.hidden), .popover, #appGearMenu:not([hidden]), .look-menu:not([hidden]), .look-queue:not([hidden]), .app-frame.rail-open, .steward-drawer:not([hidden])')) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (stewardEscapeStack.handleEscape()) return;
    const no = [...body.querySelectorAll('[data-confirm="cancel"]')].find(seen);
    if (no) no.click(); else shut();
  });
  listen(globalThis, 'i18n:change', () => { if (agreed) void agreed.load('', true); });
  const translate = () => { for (const node of [nav, inMenu]) applyTranslations(node); };
  live = { page: () => now, show, shut, renew: () => { if (lent && body.scrollTop < 40 && !body.contains(doc.activeElement)) load(true); } };   // not under the eyes or the hands of the person
  later(() => { arrival.disconnect(); swap.disconnect(); count.disconnect(); sizes?.disconnect(); now = ''; giveBack(); shell.classList.remove('has-page'); $('appBody')?.classList.remove('has-his'); live = null; });
  tell(); translate();
}
