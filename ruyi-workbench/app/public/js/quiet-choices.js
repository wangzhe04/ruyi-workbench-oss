'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { getLocale } from './i18n.js';
import { button, clear, el, looksNonTextModel, resolveEngineRoute, stewardModelMenuView } from './steward-chips.js';
import { icon } from './icons.js';
import { modelStateOf } from './model-choice.js';

// The two sentences under the box of the new look (3.5 面6), and the menu behind each: which model and how long it thinks; what it asks about.
// They are the choices of js/steward-chips.js in other words: the same buttons, the same way to save. What is written here is only what they say and what the menus hold.
// Every sentence about the rights was held against the program (07 nativeToolGate, 06i stewardExemptDelegationVerdict, 13l); unit/quiet-choices.test.js asks the program again.
export const THINK = Object.freeze({ quick: 'low', usual: '', careful: 'high' });           // what is set when somebody presses one of the three
const NEAR = Object.freeze({ none: 'quick', minimal: 'quick', low: 'quick', '': 'usual', medium: 'usual', high: 'careful', xhigh: 'careful', max: 'careful' });
export const thinkOf = effort => NEAR[String(effort || '')] || 'usual';
export const LEVELS = Object.freeze(['plan', 'default', 'acceptEdits', 'auto', 'bypass']);
const ASKED = Object.freeze(['auto', 'bypass']);      // nobody comes to these two without a question (01e PERMISSION_MODES_REQUIRING_CONFIRM)
const ROWS = 5;                                       // so many models are in sight; the others stand behind one line

// The steward says yes in somebody's place only when he is on, when it is allowed in Settings, and when nobody has told him to leave this thread alone.
export const mayNod = (session, config) => config?.stewardEnabled !== false && config?.stewardExemptDelegationV1 === true && session?.stewardWatch !== false;
export const levelOf = (session, config) => { const mode = String(session?.permissionMode || config?.permissionMode || 'default'); return LEVELS.includes(mode) ? mode : 'default'; };
// A name that is too long loses its middle: the beginning says what it is, the end which one.
export const shortName = (name, most = 24) => { const all = [...String(name || '')]; return all.length <= most ? all.join('') : `${all.slice(0, most - 9).join('')}…${all.slice(-8).join('')}`; };
const here = provider => { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(String(provider?.baseUrl || '')).hostname); } catch { return false; } };

export function createQuietChoices({ t, state, saveEffort = () => null, openSettings = () => {}, api = async () => null, toast = () => {}, tidy = () => {}, room = () => null, showRoom = () => {} }) {
  const config = () => state?.config || {};
  const providerOf = route => (config().providers || []).find(one => one?.id === route.providerId) || null;
  const effortOf = route => (route.engine === 'openai' ? providerOf(route)?.reasoningEffort : config().claudeThinkingEffort) || '';
  const engineName = route => (route.engine === 'openai' ? String(providerOf(route)?.label || route.providerId) : agentCliMeta(route.agentCliType).label);
  const line = (...children) => { const node = el('div', 'look-line'); node.append(...children); return node; };
  const heading = (words, aside) => { const node = el('h4', 'look-head'); node.append(el('span', '', words), el('span', 'look-aside', aside)); return node; };
  const option = (words, { on = null, aside = '', run }) => {
    const node = button('steward-chip-option look-option', '', run); node.setAttribute('role', on === null ? 'menuitem' : 'menuitemradio');
    const tick = el('span', 'look-tick'); if (on !== null) { node.setAttribute('aria-checked', String(on)); if (on) { const glyph = icon('check', 14); if (glyph) tick.append(glyph); } }
    node.append(tick, el('span', 'look-option-name', words)); if (aside) node.append(el('span', 'look-aside', aside)); return node;
  };

  /* what the two sentences say */
  const is = route => one => one.id === route.model && one.group === (route.engine === 'openai' ? route.providerId : 'agent:' + route.agentCliType);
  function value(kind, own, chip) {
    const session = own.session();
    if (kind === 'permission') { const level = levelOf(session, config()); chip.dataset.level = level; return t(ASKED.includes(level) ? `look.rights.${level}.you` : `look.rights.${level}`); }
    if (kind !== 'model' || modelStateOf(session, config()) !== 'ready') return null;
    const route = resolveEngineRoute(session, config()), name = own.options(route).find(is(route))?.label || route.model || engineName(route);
    return t('look.model.sentence', { model: shortName(name), think: t(`look.think.${thinkOf(effortOf(route))}`) }).replace(/, (\w)/, (all, first) => ', ' + first.toLowerCase());
  }

  /* how long it thinks, which model, how much room is left */
  function modelMenu(menu, own) {
    const session = own.session(), route = resolveEngineRoute(session, config()), now = effortOf(route), chosen = thinkOf(now);
    const title = heading(t('look.think.title'), t('look.think.scope', { name: engineName(route) })), three = el('div', 'look-seg'); title.id = 'lookThinkTitle';
    three.setAttribute('role', 'group'); three.setAttribute('aria-labelledby', title.id); three.title = t('modelMenu.effortRebillHint');
    for (const [name, effort] of Object.entries(THINK)) {
      const one = button('', t(`look.think.${name}`), async () => { for (const other of three.children) other.disabled = true; if (await saveEffort(route, effort) !== false) own.again(); else for (const other of three.children) other.disabled = false; });
      one.setAttribute('aria-pressed', String(name === chosen)); one.dataset.think = name; three.append(one);
    }
    const exact = now !== THINK[chosen] ? ' ' + t('look.think.exact', { value: t(route.engine === 'openai' ? `provider.reasoningEffort.${now}` : `thinkingEffort.${now}`) }) : '';
    menu.append(title, three, el('p', 'look-note', t(`look.think.${chosen}.hint`) + exact), heading(t('look.model.title'), t('look.model.scope')));
    // In sight: the one in use, the usual one, what was used last, then the first of the list, in the order of the list.
    const usual = resolveEngineRoute(null, config()), all = own.options(route).filter(one => one.id && (!looksNonTextModel(one.id) || one.id === route.model)), key = one => one.group + '\n' + one.id;
    const last = stewardModelMenuView({ options: all, usage: own.usage() }).recent, seen = new Set([...all.filter(is(route)), ...all.filter(is(usual)), ...last, ...all].map(key).filter((name, i, list) => list.indexOf(name) === i).slice(0, ROWS));
    for (const one of all.filter(row => seen.has(key(row)))) {
      const provider = route.engine === 'openai' ? (config().providers || []).find(item => item.id === one.group) : null, twice = all.some(other => other !== one && other.label === one.label);
      const row = option(shortName(one.label, 30), { on: is(route)(one), aside: is(usual)(one) ? t('look.model.usual') : here(provider) ? t('look.model.here') : twice ? one.groupLabel : '',
        run: () => own.pick(route.engine === 'openai' ? { engine: 'openai', providerId: one.group, model: one.id } : { ...route, model: one.id }) });
      row.title = one.label; row.dataset.modelId = one.id; menu.append(row);
    }
    const more = option(t('look.model.all'), { run: () => { clear(menu); menu.classList.add('is-all'); own.old('model', menu); own.place(menu); menu.querySelector('input, .steward-chip-option')?.focus(); } }); more.dataset.chipAction = 'all';
    const used = room(), left = button('look-quiet', used === null || used < 50 ? t('look.room.wide') : t('ctx.plain.used', { pct: used }), () => { own.close(); showRoom(); }); left.title = t('ctx.plain.hint');
    menu.append(more, el('hr'), line(left, button('look-act', t('look.room.tidy'), () => { own.close(); tidy(); })));
    own.focus(menu.querySelector('[aria-checked="true"]') || more);
  }

  /* what it asks about */
  const ways = (session, level) => {
    const nods = mayNod(session, config()), table = el('span', 'look-ways');
    if (level !== 'auto') return null;
    for (const [name, words] of [['does', 'does.what'], ...(nods ? [['nods', 'nods.what'], ['waits', 'waits.what']] : [['waits', 'waits.all']])]) table.append(el('span', 'look-way', t(`look.rights.${name}`)), el('span', '', t(`look.rights.${words}`)));
    return table;
  };
  function rightsMenu(menu, own) {
    const session = own.session(), level = levelOf(session, config()), usual = levelOf(null, config()), mine = Boolean(session?.permissionMode);
    for (const one of LEVELS) {
      const row = option(t(`look.rights.${one}`), { on: one === level, run: () => (ASKED.includes(one) && one !== level ? ask(menu, own, one) : choose(own, one)) }), more = one === level && ways(session, one);
      row.classList.add('look-level'); row.dataset.permissionMode = one; if (one === 'bypass') row.classList.add('is-lost');
      row.append(more || el('span', 'look-level-says', t(`look.rights.${one}.hint`))); menu.append(row);
    }
    const change = button('look-act', t('look.rights.change'), () => { own.close(); openSettings('steward'); });
    const whole = !mine ? null : usual === level ? button('look-act', t('look.rights.follow'), () => { own.close(); own.patch({ permissionMode: null }); }) : button('look-act', t('look.rights.everywhere'), () => { if (ASKED.includes(level)) ask(menu, own, level, true); else void everywhere(own, level); });
    menu.append(el('hr'), line(el('span', '', t(mayNod({}, config()) ? 'look.rights.nodsOn' : 'look.rights.nodsOff')), change), line(el('span', '', t(mine ? 'look.rights.own' : 'look.rights.follows')), ...(whole ? [whole] : [])));
    own.focus(menu.querySelector('[aria-checked="true"]'));
  }
  const choose = (own, level, sure = false) => { own.close(); if (own.session()?.permissionMode !== level) own.patch({ permissionMode: level, ...(sure ? { confirm: true } : {}) }); };
  // The two levels that ask least are asked about first, in the page of today and here; the program wants to be told that somebody was (13d).
  // all: new threads are to begin with it, too.
  function ask(menu, own, level, all = false) {
    clear(menu); const pair = el('div', 'look-pair'), no = button('look-even', t('look.rights.no'), own.close), yes = button('look-even', t(`look.rights.${level}.yes`), () => (all ? void everywhere(own, level) : choose(own, level, true)));
    no.dataset.confirm = 'cancel'; yes.dataset.confirm = 'ok'; pair.append(no, yes); menu.classList.add('is-question');
    menu.append(el('p', 'look-ask', t(`look.rights.${level}`) + (all ? ' · ' + t('look.rights.everywhere') : '')), level === 'auto' ? ways(own.session(), 'auto') : el('p', 'look-ask-more', t('look.rights.bypass.ask')), pair); own.place(menu); no.focus();
  }
  async function everywhere(own, level) {
    own.close();
    try {
      const saved = await api('/api/config', { method: 'POST', body: JSON.stringify({ permissionMode: level, ...(ASKED.includes(level) ? { confirm: true } : {}) }) });
      if (!saved?.config) throw new Error(''); own.adopt(saved.config); toast(t('look.rights.everywhereDone'), 'ok');
    } catch (error) { own.sorry(error); }
  }

  // false: this one has no menu of its own here, the one of the page of today is shown.
  function menu(kind, node, own) {
    node.classList.remove('is-all', 'is-question');
    // It begins where its sentence begins, and does not stand out beyond the box.
    const wide = kind !== 'permission' ? 368 : getLocale() === 'en-US' ? 520 : 440; node.style.setProperty('--menu-left', `${Math.max(0, Math.min(node.parentNode.offsetLeft, node.closest('.look-say').offsetWidth - wide))}px`);
    if (kind === 'permission') rightsMenu(node, own); else if (kind === 'model' && modelStateOf(own.session(), config()) === 'ready') modelMenu(node, own); else return false;
    return true;
  }
  return Object.freeze({ value, menu });
}
