'use strict';

import { $, el } from './util.js';
import { getLocale, hasTranslation, t } from './i18n.js';
import { api } from './net.js';
import { confirmDanger } from './confirm-panel.js';

// How far the steward may go (4.0). The table, its words and the list of what is always asked come from the program (GET /api/steward/rights, src/06i stewardRightsShown):
// the page knows no cell by itself, so it cannot say anything else than the gates do.

const SWITCHES = Object.freeze({ cfgStewardAutoRetry: 'retry', cfgStewardAutoResume: 'resume', cfgStewardAutoRelay: 'relay', cfgStewardAutoNewThread: 'newThread', cfgStewardAutoAnswer: 'answer', cfgStewardAutoSchedule: 'schedule',
  cfgStewardAutoContinue: 'continueUnfinished', cfgStewardExemptDelegation: 'stewardExemptDelegationV1' });
export const LEVELS = Object.freeze(['careful', 'usual', 'free']);   // as in src/01e STEWARD_RIGHTS_LEVELS
export const stewardRightsLevel = config => (LEVELS.includes(config?.stewardRightsV1) ? config.stewardRightsV1 : 'usual');
// The single switches as they count now, the same as src/06i stewardSwitches (unit/steward-rights-page.test.js compares the two).
export function stewardSwitchesNow(config) {
  const level = stewardRightsLevel(config), auto = Object(config?.stewardAutoActions);
  if (level === 'usual') return { ...auto, stewardExemptDelegationV1: config?.stewardExemptDelegationV1 === true };
  const off = Array.isArray(config.stewardRightsOffV1) ? config.stewardRightsOffV1 : [];
  return Object.fromEntries(Object.values(SWITCHES).map(name => [name, level === 'free' && !off.includes(name)]));
}
// Puts the switches of the page of the steward where they count, in both looks. At 'careful' they are all off and cannot be pressed: he asks before each step.
// The sentences under the heading and under two of the switches speak of the level as it always was; at the two others one line says how it is now.
export function showStewardSwitches(config, byId = $) {
  const level = stewardRightsLevel(config), now = stewardSwitchesNow(config), group = byId('cfgStewardGroupAuto');
  // A value that is missing is on, except those that hand something over or answer for the person.
  const on = (name, value) => (['relay', 'answer'].includes(name) || level !== 'usual' ? value === true : value !== false);
  for (const [id, name] of Object.entries(SWITCHES)) {
    const box = byId(id); if (!box) continue;
    if (name === 'resume') {
      // With a free hand there is on and off only: "as the thread has it" would count as on. What is stored is not touched, it is offered and shown again at the other levels.
      const follow = [...box.options || []].find(one => !one.value); if (follow) follow.hidden = follow.disabled = level === 'free';
      box.value = now.resume === true ? 'on' : now.resume === false ? 'off' : '';
    }
    else box.checked = on(name, name === 'stewardExemptDelegationV1' && level === 'usual' ? config?.stewardExemptDelegationV1 : now[name]);
    box.disabled = level === 'careful';
  }
  if (!group?.querySelector) return;
  const usual = group.querySelector(':scope > .prov-hint[data-i18n]'); let note = group.querySelector('.rights-note');
  if (!note && level !== 'usual') { note = el('p', 'muted prov-hint rights-note'); group.insertBefore(note, usual?.nextSibling || group.firstChild); }
  if (note) { note.hidden = level === 'usual'; if (level !== 'usual') { note.dataset.i18n = `settings.steward.rights.single.${level}`; note.textContent = t(note.dataset.i18n); } }
  for (const line of [usual, ...['cfgStewardAutoAnswer', 'cfgStewardExemptDelegation'].map(id => byId(id)?.closest?.('label')?.nextElementSibling)]) if (line) line.hidden = level !== 'usual';
}

const key = (act, word) => `settings.steward.rights.${act}.${word}`;
// A cell has words of its own, or the three that many have (asks you, does it, cannot).
const saysCell = (act, word) => t(hasTranslation(key(act, word)) ? key(act, word) : `settings.steward.rights.${word}`);
// What asks in every case stands out, what cannot be is quiet, the rest is plain: half a yes reads as what it is, in its words.
const kind = word => (word === 'never' ? 'no' : word === 'ask' ? 'ask' : '');

// What an answer of the program was made from, to be held against what the page knows now.
const madeFrom = (level, switches) => JSON.stringify([level, Object.entries(Object(switches)).sort()]);
const write = (node, words) => { if (node.textContent !== words) node.textContent = words; };

// The part 管家权限 of the page, in the new look only: three buttons over the table, what is always asked, and the single switches under a fold.
// The buttons are there at once, stay the same three, and go by the settings; the cells are drawn from one answer, and only when it was made from the settings that are shown.
// visit: createMoves() of the visit to the settings (js/look-settings.js). save(patch) → true when it is stored
export function rightsTable({ visit, state, save, read = () => api('/api/steward/rights'), ask = () => confirmDanger({ name: 'stewardFreeHand' }) }) {
  const { add, move, set, later } = visit, group = $('cfgStewardGroupAuto'), before = $('cfgStewardGroupPersona'); if (!group || !before) return () => {};
  const part = add(el('section', 'steward-settings-group steward-rights'), before.parentNode, before), heading = el('h4', 'settings-subhead'); part.id = 'cfgStewardRights'; heading.id = 'cfgStewardRightsHeading'; heading.dataset.i18n = 'settings.steward.group.rights'; part.setAttribute('aria-labelledby', heading.id);
  const says = () => { const line = el('p', 'field-help'); line.hidden = true; line.setAttribute('role', 'status'); return line; }, unsaved = says(), trouble = says();
  const table = el('table', 'rights'), head = el('thead'), body = el('tbody'), always = el('div', 'rights-always'); table.setAttribute('aria-labelledby', heading.id); table.append(head, body);
  const fold = el('details', 'rights-single'), name = el('summary'); name.dataset.i18n = 'settings.steward.rights.single'; fold.append(name); part.append(heading, unsaved, trouble, table, always, fold);
  // The switches stay who they are, with whoever fills and saves them (js/steward-settings.js); they only stand under the fold now, without a heading of their own.
  move(group, fold); set(group, 'class', 'rights-switches'); set(group.querySelector('.settings-subhead'), 'hidden', '');
  const buttons = LEVELS.map(one => { const button = el('button', 'btn btn-sm'); button.type = 'button'; button.dataset.level = one; button.onclick = () => choose(one); return button; }), line = el('tr');
  line.append(el('td'), ...buttons.map(button => { const cell = el('th'); cell.scope = 'col'; cell.append(button); return cell; })); head.append(line);
  let facts = '', shown = null, names = [], refused = '', closed = false, asked = 0; later(() => { closed = true; });
  const level = () => stewardRightsLevel(state.config);
  const stored = () => { const config = state.config || {}; return JSON.stringify([config.stewardRightsV1, config.stewardRightsOffV1, config.stewardAutoActions, config.stewardExemptDelegationV1]); };

  async function choose(to) {
    if (to === level() || table.hasAttribute('aria-busy')) return;
    if (to === 'free' && !await ask()) return;
    table.setAttribute('aria-busy', 'true'); refused = ''; heads();
    let saved = false;
    try { saved = await save({ stewardRightsV1: to, ...(to === 'free' ? { confirm: true } : {}) }); } catch { /* said beside the buttons */ } finally { table.removeAttribute('aria-busy'); }
    if (closed) return;
    if (!saved) refused = stored();   // it holds until the settings are others
    void paint();
  }
  // Nothing is drawn anew that says the same already: whoever goes through the table with the keyboard, or has it read out, keeps the place.
  const signs = new Map(), draws = (node, sign, make) => { if (signs.get(node) === sign) return; signs.set(node, sign); node.replaceChildren(...make()); };
  function heads() {
    for (const node of [heading, name]) write(node, t(node.dataset.i18n));
    for (const button of buttons) { const on = String(button.dataset.level === level()); write(button, t(`settings.steward.rights.level.${button.dataset.level}`)); if (button.getAttribute('aria-pressed') !== on) button.setAttribute('aria-pressed', on); }
    unsaved.hidden = !refused || refused !== stored(); write(unsaved, unsaved.hidden ? '' : t('settings.steward.rights.notSaved', { level: t(`settings.steward.rights.level.${level()}`) }));
    write(trouble, trouble.hidden ? '' : t('settings.steward.rights.failed'));
  }
  function draw() {
    heads(); if (body.hasAttribute('aria-busy')) return;   // the cells belong to what was there before, and another answer is on its way
    const at = LEVELS.indexOf(level()), rows = shown?.rows || [];
    draws(body, JSON.stringify([getLocale(), at, rows]), () => rows.map(({ act, words }) => {
      const row = el('tr'), title = el('th', '', t(`settings.steward.rights.${act}`)); title.scope = 'row'; row.dataset.act = act;
      row.append(title, ...words.map((word, i) => { const cell = el('td', [kind(word), i === at && 'on'].filter(Boolean).join(' '), saysCell(act, word)); cell.dataset.word = word; return cell; })); return row;
    }));
    if (names.length) draws(always, JSON.stringify([getLocale(), names]), () => {
      const list = el('ul'); list.append(...names.map(one => el('li', '', t(`settings.steward.rights.always.${one}`))));
      return [el('h5', '', t('settings.steward.rights.always')), list, el('p', 'field-help', t('settings.steward.rights.always.note'))];
    });
  }
  async function paint() {
    if (closed) return;
    const now = stored(); showStewardSwitches(state.config || {});
    if (now === facts) return draw();   // only the language can be another one
    facts = now; const turn = ++asked; let got = null;
    body.setAttribute('aria-busy', 'true'); draw();
    try { got = await read(); } catch { /* said below */ }
    if (closed || turn !== asked) return;
    // Not read, or made from other settings (another window was quicker): no cells under a heading they do not belong to. The next paint asks again.
    shown = got?.rows && madeFrom(got.level, got.switches) === madeFrom(level(), stewardSwitchesNow(state.config)) ? got : null;
    if (shown) names = shown.always; else facts = '';
    trouble.hidden = Boolean(shown); body.removeAttribute('aria-busy'); draw();
  }
  void paint();
  return paint;
}
