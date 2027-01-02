'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { getLocale } from './i18n.js';
import { activeCliRoute, answers, button, clear, el, followAsks, looksNonTextModel, newTasksSay, otherKindSays, resolveEngineRoute, saidForGood, stewardModelMenuView, together } from './steward-chips.js';
import { enabledServices, modelName, serviceName, shortServiceName } from './model-catalog.js';
import { chatProviders } from './util.js';
import { icon } from './icons.js';
import { modelStateOf } from './model-choice.js';
import { stewardRightsLevel, stewardSwitchesNow } from './steward-rights.js';
import { effortForThread, effortName } from './thread-effort.js';

// The two sentences under the box of the new look (3.5 面6), and the menu behind each: which model and how long it thinks; what it asks about.
// They are the choices of js/steward-chips.js in other words: the same buttons, the same way to save. What is written here is only what they say and what the menus hold.
// Every sentence about the rights was held against the program (07 nativeToolGate, 06i stewardExemptDelegationVerdict, 13l, 05 buildArgs); unit/quiet-choices.test.js asks the program again.
export const LEVELS = Object.freeze(['plan', 'default', 'acceptEdits', 'auto', 'bypass']);
const ASKED = Object.freeze(['auto', 'bypass']);      // nobody comes to these two without a question (01e PERMISSION_MODES_REQUIRING_CONFIRM)
const ROWS = 5;                                       // up to here it is a short list; with more models there is a field to search, and below these the others by service

// Claude Code is started without a way to ask at 危险的才问 (05 buildArgs): there it judges by itself, and nothing comes to anybody to say yes to. Some sentences are others then.
const itself = (session, config) => activeCliRoute(resolveEngineRoute(session, config));
const OWN = Object.freeze({ auto: 'auto.self', 'auto.you': 'auto.self', 'auto.hint': 'auto.self.hint', 'plan.hint': 'plan.self.hint', 'bypass.ask': 'bypass.self.ask' });
// The steward says yes in somebody's place only when he is on, when it is allowed in Settings, and when nobody has told him to leave this thread alone.
const nodding = config => config?.stewardEnabledV1 === true && stewardSwitchesNow(config).stewardExemptDelegationV1 === true;
// With a free hand (4.0) he answers also for the threads that ask at every step, Claude Code's as well.
const freeHand = (session, config) => config?.stewardEnabledV1 === true && stewardRightsLevel(config) === 'free' && session?.stewardWatch !== false;
export const mayNod = (session, config) => nodding(config) && session?.stewardWatch !== false && !itself(session, config);
export const levelOf = (session, config) => { const mode = String(session?.permissionMode || config?.permissionMode || 'default'); return LEVELS.includes(mode) ? mode : 'default'; };
// A name that is too long loses its middle: the beginning says what it is, the end which one.
export const shortName = (name, most = 24) => { const all = [...String(name || '')]; return all.length <= most ? all.join('') : `${all.slice(0, most - 9).join('')}…${all.slice(-8).join('')}`; };
// With the service beside it the name of a model has less room; the whole of it is in the tooltip.
export const shortModel = name => ({ model: shortName(name.label, name.ambiguous ? 14 : 24), from: name.ambiguous ? ' · ' + name.shortService(text => shortName(text, 14)) : '' });
const here = provider => { try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(String(provider?.baseUrl || '')).hostname); } catch { return false; } };

export function createQuietChoices({ t, state, openSettings = () => {}, api = async () => null, toast = () => {}, tidy = () => {}, room = () => null, showRoom = () => {}, runs = () => false, late = () => '', cliRuns = () => null, waived = () => false }) {
  const config = () => state?.config || {}, rights = (session, what) => t(`look.rights.${itself(session, config()) && OWN[what] || what}`);
  // Who is at work now is not always who answers the next turn (cliRuns; null: nobody has said).
  const turnsTo = session => runs() && cliRuns() !== null && cliRuns() !== itself(session, config());
  const providerOf = id => (config().providers || []).find(one => one?.id === id);
  // An empty model on a service follows its current model. Keep the stored route empty.
  function answering(session) {
    const route = resolveEngineRoute(session, config());
    if (route.engine === 'openai' && !route.model) route.model = providerOf(route.providerId)?.model || '';
    return route;
  }
  function thinking(session, route) {
    const effective = (state?.newTask || config().newLook && !state?.sessions?.length) && !session?.id ? { threadEffort: config().lastThreadEffort, ...session } : session;
    return effortForThread(effective, route, config());
  }
  function effort(own) {
    const session = own.session(), route = resolveEngineRoute(session, config());
    if (modelStateOf(session, config()) !== 'ready') return null;
    const choice = thinking(session, route);
    if (choice.off) return choice;
    const save = value => {
      const receipt = t(runs() ? 'modelMenu.effortChangedNextTurn' : 'modelMenu.effortChanged', { effort: value ? effortName(choice.row, value) : t(choice.providerMode ? 'provider.reasoningEffort.default' : 'thinkingEffort.default') });
      return own.patch({ threadEffort: value }, receipt);
    };
    return { ...choice, save };
  }
  const serviceOf = id => (providerOf(id) ? serviceName(enabledServices(chatProviders(config())), providerOf(id)) : String(id));
  const engineName = route => (route.engine === 'openai' ? serviceOf(route.providerId) : agentCliMeta(route.agentCliType).label);
  const line = (...children) => { const node = el('div', 'look-line'); node.append(...children); return node; };
  const heading = kind => {
    const node = el('h4', 'look-head'), aside = el('span', 'look-aside', t(`look.${kind}.${runs() ? 'scopeNext' : 'scope'}`));
    aside.dataset.scope = kind;
    node.append(el('span', '', t(`look.${kind}.title`)), aside); return node;
  };
  const option = (words, { on = null, aside = '', run }) => {
    const node = button('steward-chip-option look-option', '', run); node.setAttribute('role', on === null ? 'menuitem' : 'menuitemradio');
    const tick = el('span', 'look-tick'); if (on !== null) { node.setAttribute('aria-checked', String(on)); if (on) { const glyph = icon('check', 14); if (glyph) tick.append(glyph); } }
    node.append(tick, el('span', 'look-option-name', words)); if (aside) node.append(el('span', 'look-aside', aside)); return node;
  };

  /* what the two sentences say */
  const is = route => one => one.id === route.model && one.group === (route.engine === 'openai' ? route.providerId : 'agent:' + route.agentCliType);
  function value(kind, own, chip) {
    const session = own.session();
    if (kind === 'permission') {
      const level = levelOf(session, config()), says = rights(session, ASKED.includes(level) ? `${level}.you` : level); chip.dataset.level = level;
      // A turn that Claude Code is in the middle of has not taken the change over (05 followClaudeTurn); or the other kind of engine was chosen while it runs, and this level is not the same there.
      return late() === 'asked' ? t('look.rights.telling', { level: says }) : late() || level === 'auto' && turnsTo(session) ? t('look.rights.next', { level: says }) : says;
    }
    if (kind !== 'model' || modelStateOf(session, config()) !== 'ready') return null;
    const route = answering(session), selected = own.options(route).find(is(route));
    const name = modelName(chatProviders(config()), { ...route, modelLabel: selected?.label, agentCliLabel: route.engine === 'agent' ? engineName(route) : '' }, engineName(route));
    const choice = thinking(session, route);
    const think = choice.off ? t('look.think.off') : choice.shown && effortName(choice.row, choice.shown), says = model => (think ? t('look.model.sentence', { model, think }) : model);
    const full = says(name.full), { model, from } = shortModel(name);
    if (chip.dataset.modelTitle !== full) chip.dataset.modelTitle = full;
    if (chip.dataset.modelName !== model) chip.dataset.modelName = model;
    return says(model + from);
  }

  /* which model, how long it thinks, how much room is left */
  // One row with the levels this model has, in the words of its service, nothing else. The one that works is filled in, also when it is only the default of the
  // model; pressing the one that was chosen goes back to that default.
  function appendLevels(menu, own) {
    const { off, row, levels, current, shown, refused, save } = effort(own);
    if (off) return menu.append(el('p', 'look-note', t('look.think.off.hint')));
    if (!levels.length) return;
    const all = el('div', 'look-seg look-levels');
    const label = t('look.think.label'), heading = el('div', 'look-thinking', label);
    if (!shown) heading.append(el('span', '', t('provider.reasoningEffort.default')));
    menu.append(heading);
    all.setAttribute('role', 'group'); all.setAttribute('aria-label', shown ? label : label + ' · ' + t('provider.reasoningEffort.default')); all.title = t('modelMenu.effortRebillHint');
    for (const level of levels) {
      const next = level === current ? '' : level, one = button('', effortName(row, level), async () => {
        if (all.hasAttribute('aria-busy')) return;
        all.dataset.effort = next;   // thread-head.js: the news of this very change does not shut the menu
        all.setAttribute('aria-busy', 'true');
        const saved = await save(next);
        all.removeAttribute('aria-busy');
        if (all.parentNode === menu && (saved || own.session()?.threadEffort === next)) own.again();
      });
      if (level === shown) {
        const tick = el('span', 'look-picked'); tick.setAttribute('aria-hidden', 'true');
        one.prepend(tick);
      }
      one.setAttribute('aria-pressed', String(level === shown)); one.dataset.level = level; if (level === current) one.title = t('look.think.again'); all.append(one);
    }
    menu.append(all);
    if (refused) menu.append(el('p', 'look-note', t('look.think.refused', { level: effortName(row, refused) })));
  }
  // More models than one sees at a glance: a field to search, what was used on top, all others by service, each of them once. Only the list scrolls; the levels below it stay in sight.
  function searchable(all, top, rowOf) {
    const field = el('input', 'steward-chip-search'), list = el('div', 'steward-chip-list look-models'), groups = new Map();
    field.type = 'search'; field.dataset.chipSearch = 'model'; field.placeholder = t('stewardShell.chips.searchLabel'); field.setAttribute('aria-label', field.placeholder);
    for (const one of all) { if (!groups.has(one.group)) groups.set(one.group, []); groups.get(one.group).push(one); }
    const part = (words, rows, grouped) => { if (rows.length) list.append(el('p', 'steward-chip-group', words), ...rows.map(one => rowOf(one, grouped))); };
    const draw = () => {
      const words = field.value.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = one => words.every(word => [one.label, one.id, one.groupLabel].join(' ').toLowerCase().includes(word));
      clear(list);
      if (!words.length) part(t('stewardShell.chips.groupRecent'), top, false);
      for (const rows of groups.values()) part(rows[0].groupLabel || t('look.model.title'), rows.filter(one => (words.length ? hit(one) : !top.includes(one))), true);
      if (!list.children.length) { const none = el('p', 'look-note', t('stewardShell.chips.noMatch')); none.setAttribute('role', 'status'); list.append(none); }
      list.scrollTop = 0;
    };
    field.value = ''; field.oninput = draw; draw();
    return [field, list];
  }
  function modelMenu(menu, own) {
    const session = own.session(), route = answering(session);
    const purpose = own.purpose?.(); if (purpose) menu.setAttribute('aria-label', purpose.words); else menu.removeAttribute('aria-label'); menu.append(purpose ? el('h4', 'look-head', purpose.words) : heading('model'));
    // In sight: the one in use, the usual one, what was used last, then the first of the list, in the order of the list.
    const current = is(route), usual = is(answering(null)), candidates = own.options(route);
    const all = candidates.filter(one => one.id && (!looksNonTextModel(one.id) || current(one))), key = one => JSON.stringify([route.engine, one.group, one.id]);
    const last = stewardModelMenuView({ options: all, usage: own.usage() }).recent, seen = new Set(), names = new Map();
    for (const one of all) {
      const name = shortName(one.label, 30);
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(one);
    }
    const many = all.length > ROWS;   // then only what was really used stands on top, the first of the list follow in their groups
    for (const one of [...all.filter(current), ...all.filter(usual), ...last, ...(many ? [] : all)]) {
      seen.add(key(one)); if (seen.size === ROWS) break;
    }
    if (!candidates.length) menu.append(el('p', 'look-note', t('stewardShell.chips.noModels')));
    const rowOf = (one, grouped = false) => {
      const name = shortName(one.label, 30), same = names.get(name).filter(other => other !== one);
      let detail = '';
      if (same.some(other => other.group === one.group)) detail = same.some(other => other.group !== one.group) ? one.id + ' · ' + one.groupLabel : one.id;
      else if (same.length) detail = providerOf(one.group) ? shortServiceName(enabledServices(chatProviders(config())), providerOf(one.group), text => shortName(text, 18)) : one.groupLabel;
      const local = route.engine === 'openai' && here(providerOf(one.group));
      if (grouped && detail && detail !== one.id) detail = detail.startsWith(one.id + ' · ') ? one.id : '';   // the service is the heading
      const aside = detail ? shortName(detail, 18) : grouped ? '' : usual(one) ? t('look.model.usual') : local ? t('look.model.here') : '';
      const row = option(name, { on: current(one), aside,
        run: () => current(one) && !purpose ? own.close() : own.pick(route.engine === 'openai' ? { engine: 'openai', providerId: one.group, model: one.id } : { ...route, model: one.id }) });
      row.title = [...new Set([one.label, one.id, one.groupLabel, detail].filter(Boolean))].join(' · ');
      row.setAttribute('aria-label', aside && !detail ? row.title + ' · ' + aside : row.title);
      row.dataset.providerId = one.group; row.dataset.modelId = one.id; return row;
    };
    const top = all.filter(one => seen.has(key(one)));
    if (many) menu.append(...searchable(all, top, rowOf)); else menu.append(...top.map(one => rowOf(one)));
    const more = option(t(many ? 'look.model.more' : 'look.model.all'), { run: () => {
      clear(menu); menu.classList.add('is-all'); if (purpose) menu.append(el('h4', 'look-head', purpose.words)); own.old('model', menu); own.place(menu);
      (menu.querySelector('input') || menu.querySelector('.steward-chip-option'))?.focus();
    } });
    more.dataset.chipAction = 'all';
    // Nobody knows it before the first answer, and again after the model was changed; only then, with nothing said yet, it is roomy for sure.
    const used = room(), begun = (state?.currentSession?.messages || []).some(one => one?.role === 'assistant');
    const left = button('look-quiet', used === null && begun ? t('look.room.unknown') : used === null || used < 50 ? t('look.room.wide') : t('ctx.plain.used', { pct: used }), () => { own.close(); showRoom(); }); left.title = t('ctx.plain.hint');
    menu.append(more); appendLevels(menu, own);
    if (begun || used !== null) menu.append(el('hr'), line(left, button('look-act', t('look.room.tidy'), () => { own.close(); tidy(); })));   // before anything was said there is nothing to tidy up
    own.focus(menu.querySelector('.steward-chip-search') || menu.querySelector('[aria-checked="true"]') || more);
  }

  /* what it asks about */
  const ways = session => {
    const nods = mayNod(session, config()), table = el('span', 'look-ways');
    if (itself(session, config())) { table.classList.add('is-text'); table.textContent = t('look.rights.auto.self.what'); return table; }
    for (const [name, words] of [['does', 'does.what'], ...(nods ? [['nods', freeHand(session, config()) ? 'nods.free' : 'nods.what'], ['waits', 'waits.what']] : [['waits', 'waits.all']])]) table.append(el('span', 'look-way', t(`look.rights.${name}`)), el('span', '', t(`look.rights.${words}`)));
    table.append(el('span', 'look-way-note', t('look.rights.waits.note'))); return table;
  };
  function rightsMenu(menu, own) {
    const session = own.session(), level = levelOf(session, config()), usual = levelOf(null, config()), mine = Boolean(session?.permissionMode);
    for (const one of LEVELS) {
      // The line with the tick is where one is already: pressing it shuts the menu and changes nothing.
      const row = option(rights(session, one), { on: one === level, run: () => (one === level ? own.close() : ASKED.includes(one) ? ask(menu, own, one) : choose(own, one)) }), more = one === level && one === 'auto' && ways(session);
      row.classList.add('look-level'); row.dataset.permissionMode = one; if (one === 'bypass') row.classList.add('is-lost');
      row.append(more || el('span', 'look-level-says', rights(session, `${one}.hint`))); menu.append(row);
    }
    // What the lines above do not say of this moment: what need not be asked again, that Claude Code does not change its level in the middle of a turn for sure, and that they speak of another
    // engine than the one at work.
    const besides = together([(saidForGood(config(), resolveEngineRoute(session, config())) || waived()) && t('look.rights.waived'), runs() && (cliRuns() ?? itself(session, config())) && t('look.rights.running.cli'), turnsTo(session) && t('look.rights.running.other')]); if (besides) menu.append(el('p', 'look-note', besides));
    // "Yes for you" has a meaning at one level only, and not for Claude Code: there the line and its way into Settings.
    const free = freeHand(session, config()), nods = level === 'auto' ? !itself(session, config()) : free && ['default', 'acceptEdits'].includes(level);
    // With a free hand and that switch off he says yes to ordinary steps only; a thread that asks before risky steps asks about no others, so there he says yes to nothing.
    const said = nodding(config()) ? free ? 'nodsFree' : 'nodsOn' : free && level !== 'auto' ? 'nodsFreeLess' : 'nodsOff';
    const change = () => { own.close(); openSettings('steward'); field(config().stewardEnabledV1 !== true ? 'cfgStewardEnabled' : stewardRightsLevel(config()) === 'usual' ? 'cfgStewardExemptDelegation' : 'cfgStewardRights'); };
    // Back to what new tasks have: always there for a thread that has a level of its own, and it says which level that is now. In one state this
    // makes eight things to press (risky steps, another default): the approved menu has the way into Settings and "new tasks, too" there, and nowhere else can a thread be told to follow again.
    const wide = followAsks(session, config()), whole = []; if (mine) whole.push(button('look-act', t('look.rights.follow', { level: rights(session, usual) }) + (wide ? '…' : ''), () => { if (wide) ask(menu, own, wide, 'follow'); else { own.close(); own.patch({ permissionMode: null }); } }));
    if (mine && usual !== level) whole.push(button('look-act', t('look.rights.everywhere'), () => ask(menu, own, level, 'all')));
    menu.append(el('hr'), ...(nods ? [line(el('span', '', t(`look.rights.${said}`)), button('look-act', t('look.rights.change'), change))] : []), line(el('span', '', t(mine ? 'look.rights.own' : 'look.rights.follows')), ...whole));
    own.focus(menu.querySelector('[aria-checked="true"]'));
  }
  // The page of the steward in Settings is long: go to the switch itself.
  const field = id => setTimeout(() => { const node = globalThis.document?.getElementById(id), fold = node?.closest('details'); if (fold) fold.open = true; node?.scrollIntoView({ block: node.matches('section') ? 'start' : 'center' }); (node?.matches('section') ? node.querySelector('[data-level][aria-pressed="true"]') : node)?.focus({ preventScroll: true }); }, 0);
  const choose = (own, level, sure = false) => { own.close(); own.patch({ permissionMode: level, ...(sure ? { confirm: true } : {}) }); };
  // The two levels that ask least are asked about first, in the page of today and here; the program wants to be told that somebody was (13d).
  // 'all': new tasks are to begin with it, too. Then every level is asked about: threads without a level of their own change with it (01e, 02d), and what is said is about the engine new tasks begin with.
  // 'follow': the thread goes back to what new tasks have, and that is one of the two. The program is told which level was asked about: if another window has changed it in between, it says no.
  function ask(menu, own, level, how = '') {
    const all = how === 'all', agreed = () => (all ? void everywhere(own, level) : how ? (own.close(), own.patch({ permissionMode: null, confirm: true, follows: level })) : choose(own, level, true));
    clear(menu); const about = all ? null : own.session(), says = words => el('p', 'look-ask-more', words), pair = el('div', 'look-pair'), no = button('look-even', t('look.rights.no'), own.close), yes = button('look-even', t(`look.rights.${level === 'bypass' ? level : 'auto'}.yes`), agreed);
    no.dataset.confirm = 'cancel'; yes.dataset.confirm = 'ok'; pair.append(no, yes); menu.classList.add('is-question');
    menu.append(el('p', 'look-ask', t({ all: 'look.rights.askAll', follow: 'look.rights.askFollow' }[how] || 'look.rights.ask', { level: rights(about, level) })), level === 'auto' ? ways(about) : says(rights(about, level === 'bypass' ? 'bypass.ask' : `${level}.hint`)));
    const more = [...(all ? [otherKindSays(level, config(), state, own.session()), ...newTasksSay(config(), state, own.session())] : []), ASKED.includes(level) && answers(about, config()) && 'look.rights.answers', level === 'auto' && 'look.rights.auto.undo'];
    if (more.some(Boolean)) menu.append(says(together(more.map(key => key && t(key)))));
    menu.append(pair); own.place(menu); no.focus();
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
    if (kind === 'permission') rightsMenu(node, own);
    else if (kind === 'model' && modelStateOf(own.session(), config()) === 'ready') modelMenu(node, own);
    else { if (kind === 'model') node.classList.add('is-all'); return false; }
    return true;
  }
  return Object.freeze({ value, menu, effort });
}
