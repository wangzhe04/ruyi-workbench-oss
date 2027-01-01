'use strict';

import { agentCliShown, agentCliState } from './agent-cli-registry.js';
import { buildRuyiMark } from './brand-mark.js';
import { askFirstService, containsSecret, readService, serviceIssue, serviceTarget } from './first-service.js';
import { t } from './i18n.js';
import { firstFields } from './look-first-fields.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { buildModal } from './modal.js';
import { mergeModels } from './model-catalog.js';
import { api } from './net.js';
import { ONBOARDING_VERSION, shouldShowOnboarding } from './onboarding-wizard.js';
import { failureActions, problemsText, setKeyPlace } from './provider-connection.js';
import { networkSettingButtons, providerDraftFromPreset, providerTestErrorText } from './provider-settings.js';
import { nameNewService } from './service-names.js';
import { chatProviders, CONFIG_CHANGED_EVENT, el } from './util.js';

const words = (name, values) => t('look.first.' + name, values);
function button(label, run, style = 'ghost') {
  const node = el('button', style, label);
  node.type = 'button'; node.onclick = run;
  return node;
}
function issueText(code) {
  return code.startsWith('key') && code !== 'keyEmpty' ? t('onboarding.wizard.validate.' + code) : words(code);
}

function receipt(p, sample) {
  const lines = el('div', 'first-receipt'), endpoint = new URL(p.baseUrl).host;
  const tail = p.connection?.auth !== 'none' && p.apiKey?.length > 8 ? words('keyTail', { tail: p.apiKey.slice(-4) }) : '';
  const line = text => {
    const row = el('p'), check = el('span', '', '✓');
    check.setAttribute('aria-hidden', 'true'); row.append(check, text); lines.append(row);
  };
  line([endpoint, p.model, tail].filter(Boolean).join(' · '));
  line(sample ? words('reply', { reply: sample }) : words('answered'));
  return lines;
}

function fieldOf(editor, code = '') {
  if (code.startsWith('key') || ['provider.test_key_place', 'provider.test_unauthorized', 'provider.test_no_place'].includes(code)) return editor.ki;
  if (['address', 'provider.test_not_found', 'provider.test_redirected'].includes(code)) return editor.bi;
  if (['model', 'provider.test_needs_model', 'provider.test_model_rejected', 'silent', 'slow'].includes(code)) return editor.model;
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
  const draft = preset => nameNewService(providerDraftFromPreset(preset, state.config.providers.map(row => row.id)), preset, state.config.providers);
  let editor, service, pending, origin, collapsed, busy = false, closed = false;
  const paste = el('textarea'), box = el('div', 'first-box');
  const target = el('p', 'first-target');
  target.setAttribute('aria-live', 'polite');
  function showTarget(draft) {
    const to = draft && serviceTarget(draft);
    target.textContent = to ? words('target', to) : '';
    return to?.origin;
  }
  paste.autocomplete = 'off'; paste.spellcheck = false; paste.rows = 3;
  paste.placeholder = words('example'); paste.setAttribute('aria-label', words('paste'));
  paste.oninput = event => {
    paste.removeAttribute('aria-invalid'); say();
    const parsed = readService(paste.value), p = parsed.draft;
    if (event.inputType !== 'insertFromPaste' || !(p.apiKey || p.connection.query || Object.keys(p.extraHeaders).length)) return showTarget(p);
    take(parsed);
    edit(parsed.issue, false, parsed.unused);
    if (!parsed.issue) stage.querySelector('button.primary').focus();
  };
  const connect = () => button(words('connect'), () => void run(), 'primary');
  box.append(paste, target, connect());
  paste.onkeydown = event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); void run(); }
  };
  const company = button(words('company'), () => {
    if (editor?.local) { forget(); service = draft(custom); return edit(''); }
    if (editor) return start(true);
    if (collapsed && !paste.value.trim()) return edit('');
    const { issue, unused } = take();
    edit(issue || '', false, unused);
  });
  const local = button(words('local'), () => {
    if (editor?.local) return start();
    useLocal(locals[0]);
  });
  function useLocal(preset) { forget(); service = draft(preset); edit('', true); }
  links.append(company);
  if (locals.length) links.append(local);
  const help = el('details', 'first-help');
  help.append(el('summary', '', words('help')), el('p', '', words('getKey')));
  const exits = el('div', 'first-actions first-exits');
  exits.append(help, button(t('onboarding.wizard.start'), () => leave(guide)),
    button(t('onboarding.wizard.skip'), () => {
      if (shouldShowOnboarding(state.config, state.sessions)) void saveConfigPartial({ onboarding: { completedAt: null, version: ONBOARDING_VERSION, skipped: true } });
      leave();
    }), button(t('settings.title'), () => leave(settings), 'ghost first-settings'));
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
  }
  function forget() {
    paste.value = '';
    paste.removeAttribute('aria-invalid');
    collapsed?.restore();
    service = origin = collapsed = null;
    showTarget();
    clearEditor();
  }
  function dispose() {
    closed = true;
    pending?.abort();
    document.removeEventListener(LOOK_EVENT, lookChanged);
    forget();
  }
  function leave(next) { dispose(); frame.close(); next?.(); }
  function say(text = '', bad = false) {
    editor?.mark();
    stage.querySelector('.prov-report')?.remove();
    fixes.replaceChildren(); status.textContent = text; status.classList.toggle('bad', bad);
    if (bad) status.focus();
  }
  function start(keepCompany = false) {
    const back = editor && (editor.local ? local : company);
    if (keepCompany === true) {
      // Incomplete header rows live only in the controls until they pass validation.
      collapsed = editor; editor = null;
      stage.replaceChildren(); showTarget();
    } else forget();
    say();
    company.setAttribute('aria-expanded', 'false'); local.setAttribute('aria-expanded', 'false');
    page.insertBefore(links, exits);
    page.classList.remove('editing', 'simple'); box.insertBefore(target, box.querySelector('button')); stage.append(box);
    (back || paste).focus();
  }
  function take(parsed = paste.value.trim() ? readService(paste.value) : { issue: '' }) {
    collapsed?.restore();
    collapsed = origin = null;
    paste.value = '';
    service = nameNewService(Object.assign(draft(custom), parsed.draft), custom, state.config.providers);
    return parsed;
  }
  function edit(issue, here = false, unused = []) {
    clearEditor();
    page.classList.add('editing');
    const simple = collapsed ? !!collapsed.options : issue === 'address' || issue.startsWith('key');
    page.classList.toggle('simple', simple);
    company.setAttribute('aria-expanded', String(!here)); local.setAttribute('aria-expanded', String(here));
    page.insertBefore(links, simple ? exits : status);
    const changed = () => { say(); editor.conn.ask(); showTarget(service); };
    const compact = !here && !simple && !!service.baseUrl;
    editor = collapsed || firstFields(service, firstProviderFields, changed, { local: here, presets: locals, switchLocal: useLocal, compact, simple, services: () => state.config.providers });
    collapsed = null;
    editor.local = here;
    const actions = el('div', 'first-actions');
    actions.append(connect(), button(words('save'), () => void run('save'), ''), el('span', 'first-untested', words('untested')),
      button(words('preview'), () => void run('preview')), button(words('back'), start));
    stage.append(editor.host, target, actions);
    const destination = showTarget(service);
    origin ||= destination;
    say(issue ? issueText(issue) : '', !!issue && !unused.length);
    editor.mark(fieldOf(editor, issue));
    if (unused.length) fixes.append(el('p', '', words('unused')), el('code', 'first-unused', unused.join('\n')));
    if (issue) status.focus();
    else (here ? editor.host.querySelector('select') : editor.bi.closest('.first-summary')?.querySelector('summary') || editor.bi).focus();
  }
  function fail(message, result, code = result?.code) {
    if (!editor) edit('');
    say(message, true);
    editor.mark(fieldOf(editor, code));
    if (!result) return;
    if (result.request?.method === 'POST' && result.request.address) {
      editor.conn.real.querySelector('code').textContent = result.request.address;
      editor.conn.real.hidden = false;
    }
    const again = () => void run();
    if (editor.network) fixes.append(...networkSettingButtons(result, () => {
      if (editor.options) editor.options.open = true;
      editor.network.node.open = true;
    }));
    fixes.append(
      ...failureActions({ payload: result, sentence: message, p: service, again, showReport: true, tryPlaces: () => void run('other'),
        useExact: () => { service.connection.exact = true; editor.conn.redraw(); } }));
    const report = fixes.querySelector('.prov-report');
    if (report) stage.append(report);
  }
  function done(answered, p, sample) {
    forget(); say();
    page.classList.remove('editing', 'simple'); page.classList.add('finished');
    title.textContent = words(answered ? 'connected' : 'saved');
    modal.setAttribute('aria-label', title.textContent);
    hint.textContent = words(answered ? 'ready' : 'unverified');
    if (answered) stage.append(receipt(p, sample));
    const finish = button(words(answered ? 'begin' : 'manage'), () => leave(answered ? null : settings), 'primary');
    stage.append(finish); links.remove(); exits.remove(); cost.remove();
    stage.inert = false; finish.focus();
  }

  async function run(action = 'test', confirmed = false) {
    if (busy || closed) return;
    if (!editor) {
      if (!paste.value.trim()) {
        say(words('empty'), true); paste.setAttribute('aria-invalid', 'true'); paste.focus();
        return;
      }
      const { issue, unused } = take();
      if (issue) {
        edit(issue, false, unused);
        if (issue === 'review' && !serviceIssue(service)) void editor.conn.askNow(AbortSignal.timeout(5000));
        return;
      }
    }
    const issue = serviceIssue(service, action !== 'preview' && action !== 'save');
    if (issue) return fail(issueText(issue), null, issue);
    if (editor?.conn.invalid()) {
      if (editor.options) editor.options.open = true;
      return fail(t('provider.connection.fixFirst'));
    }
    const to = serviceTarget(service);
    if (!confirmed && action !== 'preview' && (to.insecure || to.mismatch || to.secret && origin && origin !== to.origin)) {
      if (!editor) edit('');
      say(words(to.insecure ? 'insecure' : to.mismatch ? 'mismatch' : 'moved', to), true);
      fixes.append(button(words(action === 'save' ? 'confirmSave' : 'confirm'), () => void run(action, true)));
      return;
    }
    if (action !== 'preview') origin = to.origin;
    busy = true;
    pending = new AbortController();
    const signal = AbortSignal.any([pending.signal, AbortSignal.timeout(action === 'other' ? 100000 : 50000)]);
    stage.inert = links.inert = exits.inert = true;
    say(action === 'test' || action === 'other' ? t('onboarding.wizard.provider.testing') : words('checking'));
    fixes.append(button(t('common.cancel'), frame.cancel));
    status.focus();
    try {
      if (editor) {
        const check = await editor.conn.askNow(signal);
        if (closed) return;
        if (!check) throw new Error();
        if (check.problems?.length) {
          if (editor.options) editor.options.open = true;
          return fail(problemsText(check.problems));
        }
        if (action === 'preview') { say(); stage.inert = false; editor.conn.real.tabIndex = -1; editor.conn.real.focus(); return; }
      }
      // The form has already resolved the address. Inferring the protocol again can undo a manual choice.
      const p = structuredClone(service);
      if (p.connection.auth === 'none') p.apiKey = '';
      let sample;
      if (action !== 'save') {
        const result = await askFirstService(p, body => {
          if (closed) throw new Error();
          return api('/api/provider/test', { method: 'POST', body: JSON.stringify(body), signal });
        }, action === 'other', service);
        if (closed) return;
        if (!result.ok && containsSecret(service, [result.detail, result.target, result.proxy, result.address, result.problems,
          result.request?.address, result.request?.headers, result.request?.reply, result.request?.cause])) return fail(words('failed'));
        if (!service.model && p.model) service.model = p.model;
        if (result.models?.length) service.models = mergeModels(result.models, service.models);
        editor?.syncModel();
        if (!result.ok) {
          const message = result.code === 'provider.test_unauthorized' ? words('rejected') : result.code ? providerTestErrorText({ ...result, error: '' }) : words('failed');
          return fail(message, result);
        }
        if (result.answered !== true || !p.model) {
          const code = result.modelSlow ? 'slow' : 'silent';
          return fail(words(code), null, code);
        }
        sample = result.sample;
        if (action === 'other') {
          if (containsSecret(service, result.authHeader)) return fail(words('failed'));
          setKeyPlace(p, result.auth, result.authHeader);
          if (result.auth === 'none') p.apiKey = '';
        }
        p.models = service.models;
      }
      const current = (await api('/api/status', { signal })).config;
      if (closed) return;
      if (!Array.isArray(current?.providers) || chatProviders(current).length || current.providers.some(row => row.id === p.id)) return fail(words('changed'));
      fixes.replaceChildren();
      const saved = await saveConfigPartial({ addFirstProvider: true, providers: [p], selectFirstChatProvider: action !== 'save' });
      if (closed) return;
      if (!saved) return fail(words('notSaved'));
      done(action !== 'save', p, sample); updated();
    } catch (error) {
      if (!closed) fail(words(error.status === 409 ? 'changed' : signal.aborted ? 'slow' : 'failed'));
    } finally {
      pending = null;
      busy = false;
      stage.inert = links.inert = exits.inert = false;
    }
  }
}
