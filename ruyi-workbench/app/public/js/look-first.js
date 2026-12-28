'use strict';

import { agentCliShown, agentCliState } from './agent-cli-registry.js';
import { buildRuyiMark } from './brand-mark.js';
import { askFirstService, containsSecret, readService, serviceIssue } from './first-service.js';
import { t } from './i18n.js';
import { firstFields } from './look-first-fields.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { buildModal } from './modal.js';
import { mergeModels, refreshModelSelects } from './model-catalog.js';
import { api } from './net.js';
import { ONBOARDING_VERSION, shouldShowOnboarding } from './onboarding-wizard.js';
import { failureActions, problemsText, setKeyPlace } from './provider-connection.js';
import { networkSettingButtons, normalizeProviderDraftEndpoint, providerDraftFromPreset, providerTestErrorText } from './provider-settings.js';
import { chatProviders, CONFIG_CHANGED_EVENT, el } from './util.js';

const words = name => t('look.first.' + name);
function button(label, run, style = 'ghost') {
  const node = el('button', style, label);
  node.type = 'button'; node.onclick = run;
  return node;
}
function issueText(code) {
  return code.startsWith('key') && code !== 'keyEmpty' ? t('onboarding.wizard.validate.' + code) : words(code);
}

export function offerFirstService(options, automatic = false) {
  const { state } = options;
  const offer = () => {
    const { config, sessions, status } = state;
    if (!isNextLook() || !Array.isArray(config?.providers) || chatProviders(config).length || document.querySelector('.look-first')) return false;
    if (automatic && (!shouldShowOnboarding(config, sessions) || state.currentSession || document.querySelector('.modal-backdrop:not(.hidden)'))) return false;
    if (automatic && agentCliShown(config)) {
      const cli = agentCliState(config, status, config.agentCliType);
      if (cli === 'ready') return false;
      if (cli === 'searching') {
        document.addEventListener(CONFIG_CHANGED_EVENT, offer, { once: true });
        return false;
      }
    }
    openFirstService(options);
    return true;
  };
  return offer();
}

function openFirstService({ state, firstProviderFields, saveConfigPartial, settings, guide, updated }) {
  const page = el('div', 'first-page'), title = el('h1', '', words('title')), mark = buildRuyiMark(56, 'var(--accent)');
  mark.setAttribute('aria-hidden', 'true');
  const hint = el('p', 'first-hint', words('hint')), stage = el('div'), status = el('p', 'first-status'), fixes = el('div', 'first-actions');
  status.setAttribute('role', 'status'); status.tabIndex = -1;
  const cost = el('p', 'first-cost', words('cost')), links = el('div', 'first-actions first-links');
  const frame = buildModal({ body: page, title: title.textContent, extraClass: 'look-first', onCancel: dispose });
  const { backdrop } = frame, modal = backdrop.querySelector('.modal');
  const presets = state.status?.providerPresets || [], locals = presets.filter(row => row.keyOptional && row.baseUrl);
  const custom = presets.find(row => !row.keyOptional) || { id: 'openai-compatible' };
  const draft = preset => providerDraftFromPreset(preset, state.config.providers.map(row => row.id));
  let editor, service, busy = false, closed = false;
  const paste = el('textarea'), box = el('div', 'first-box');
  paste.autocomplete = 'off'; paste.spellcheck = false; paste.rows = 3;
  paste.placeholder = words('example'); paste.setAttribute('aria-label', words('paste'));
  const connect = () => button(words('connect'), () => void run(), 'primary');
  box.append(paste, connect());
  paste.onkeydown = event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); void run(); }
  };
  const company = button(words('company'), () => {
    if (editor?.local) { forget(); service = draft(custom); return edit(''); }
    if (editor) return start();
    const { issue } = take();
    edit(issue ? issueText(issue) : '');
  });
  const local = button(words('local'), () => {
    if (editor?.local) return start();
    forget(); service = draft(locals[0]); edit('', true);
  });
  links.append(company);
  if (locals.length) links.append(local);
  const exits = el('div', 'first-actions first-exits');
  exits.append(button(t('settings.title'), () => leave(settings)), button(t('onboarding.wizard.start'), () => leave(guide)),
    button(t('onboarding.wizard.skip'), () => {
      if (shouldShowOnboarding(state.config, state.sessions)) void saveConfigPartial({ onboarding: { completedAt: null, version: ONBOARDING_VERSION, skipped: true } });
      leave();
    }));
  page.append(mark, title, hint, status, fixes, stage, cost, links, exits);
  document.addEventListener(LOOK_EVENT, lookChanged);
  backdrop.addEventListener('keydown', event => {
    if (event.key === '?' || (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') event.stopPropagation();
    if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented || event.keyCode === 229) return;
    const fold = event.target.closest('details[open]'), row = event.target.closest('.prov-conn-row')?.querySelector('[aria-expanded="true"]');
    if (row) { row.click(); row.focus(); }
    else if (fold) { fold.open = false; fold.querySelector('summary').focus(); }
    else if (editor && !busy) start();
    else return;
    event.preventDefault(); event.stopPropagation();
  });
  start();

  function lookChanged() { if (!isNextLook()) leave(); }
  function clearEditor() {
    editor?.restore(); editor = null;
    stage.replaceChildren();
    refreshModelSelects();
  }
  function forget() {
    paste.value = '';
    service = null;
    clearEditor();
  }
  function dispose() {
    closed = true;
    document.removeEventListener(LOOK_EVENT, lookChanged);
    forget();
  }
  function leave(next) { dispose(); frame.close(); next?.(); }
  function say(text = '', bad = false) {
    fixes.replaceChildren(); status.textContent = text; status.classList.toggle('bad', bad);
    if (bad) status.focus();
  }
  function start() {
    const back = editor && (editor.local ? local : company);
    forget(); say();
    company.setAttribute('aria-expanded', 'false'); local.setAttribute('aria-expanded', 'false');
    page.insertBefore(links, exits);
    page.classList.remove('editing'); stage.append(box);
    (back || paste).focus();
  }
  function take() {
    const source = paste.value.trim();
    paste.value = '';
    service = draft(custom);
    if (!source) return { issue: '' };
    const parsed = readService(source);
    Object.assign(service, parsed.draft);
    return parsed;
  }
  function edit(message, here = false) {
    clearEditor();
    page.classList.add('editing');
    company.setAttribute('aria-expanded', String(!here)); local.setAttribute('aria-expanded', String(here));
    page.insertBefore(links, status);
    const changed = () => { say(); editor.conn.real.hidden = true; };
    editor = firstFields(service, firstProviderFields, changed, here, locals);
    editor.local = here;
    const actions = el('div', 'first-actions');
    actions.append(connect(), button(words('save'), () => void run('save'), ''), button(words('preview'), () => void run('preview')), button(words('back'), start));
    stage.append(editor.host, actions);
    say(message, !!message);
    if (!message) (here ? editor.host.querySelector('select') : editor.bi).focus();
  }
  function fail(message, result) {
    if (!editor) edit(message); else say(message, true);
    if (!result) return;
    const again = () => void run();
    if (editor.network) fixes.append(...networkSettingButtons(result, () => { editor.network.node.open = true; }));
    fixes.append(
      ...failureActions({ payload: result, sentence: message, p: service, again, tryPlaces: () => void run('other'),
        useExact: () => { service.connection.exact = true; editor.conn.redraw(); } }));
  }
  function done(answered) {
    forget(); say();
    page.classList.remove('editing');
    title.textContent = words(answered ? 'connected' : 'saved');
    modal.setAttribute('aria-label', title.textContent);
    hint.textContent = words(answered ? 'answered' : 'unverified');
    const finish = button(words(answered ? 'begin' : 'manage'), () => leave(answered ? null : settings), 'primary');
    stage.append(finish); links.remove(); exits.remove(); cost.remove();
    stage.inert = false; finish.focus();
  }

  async function run(action = 'test') {
    if (busy || closed) return;
    if (!editor) {
      const { issue } = take();
      if (issue) return edit(issueText(issue));
    }
    const issue = serviceIssue(service, action !== 'preview' && action !== 'save');
    if (issue) return fail(issueText(issue));
    if (editor?.conn.invalid()) return fail(words('review'));
    busy = true;
    stage.inert = links.inert = exits.inert = true;
    say(action === 'test' || action === 'other' ? t('onboarding.wizard.provider.testing') : words('checking'));
    fixes.append(button(t('common.cancel'), frame.cancel));
    status.focus();
    try {
      if (editor) {
        const check = await editor.conn.askNow();
        if (closed) return;
        if (!check) throw new Error();
        if (check.problems?.length) return fail(problemsText(check.problems));
        if (action === 'preview') { say(); stage.inert = false; editor.conn.real.tabIndex = -1; editor.conn.real.focus(); return; }
      }
      const p = normalizeProviderDraftEndpoint(structuredClone(service));
      if (action !== 'save') {
        const result = await askFirstService(p, body => {
          if (closed) throw new Error();
          return api('/api/provider/test', { method: 'POST', body: JSON.stringify(body) });
        }, action === 'other');
        if (closed) return;
        if (containsSecret(p, JSON.stringify(result))) return fail(words('failed'));
        if (!service.model && p.model) {
          service.model = p.model;
          if (editor) editor.model.value = p.model;
        }
        if (!result.ok) {
          const message = result.code === 'provider.test_unauthorized' ? words('rejected') : result.code ? providerTestErrorText({ ...result, error: '' }) : words('failed');
          return fail(message, result);
        }
        if (result.answered !== true || !p.model) return fail(words(result.modelSlow ? 'slow' : 'silent'));
        if (action === 'other') setKeyPlace(p, result.auth, result.authHeader);
        p.models = mergeModels(result.models, p.models);
      }
      const current = (await api('/api/status')).config;
      if (closed) return;
      if (!Array.isArray(current?.providers) || chatProviders(current).length || current.providers.some(row => row.id === p.id)) return fail(words('changed'));
      fixes.replaceChildren();
      const saved = await saveConfigPartial({ providers: [...current.providers, p], ...(action === 'save' ? {} : { activeProvider: p.id }) });
      if (closed) return;
      if (!saved) return fail(words('notSaved'));
      done(action !== 'save'); updated();
    } catch {
      if (!closed) fail(words('failed'));
    } finally {
      busy = false;
      stage.inert = links.inert = exits.inert = false;
    }
  }
}
