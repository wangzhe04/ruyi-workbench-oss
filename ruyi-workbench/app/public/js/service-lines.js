'use strict';

// The services in Settings of the new look: one line for each, 「name · host · number of models · works / trouble」. A click opens its card (js/provider-settings.js) below the line.
// How a service is doing is never asked for here. It is what the program remembers of the last turn or test (src/13ce-service-states.js, with every /api/status), or the test the
// person has just made with what stands on the card. Of a service nobody has asked, or whose address or key was changed since, the line says nothing.
import { t } from './i18n.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { normalizeProviderApiStyle } from './provider-api-styles.js';
import { hostOf, nameFollowsAddress } from './service-names.js';
import { turnErrorView, turnSentence } from './turn-error.js';
import { CONFIG_CHANGED_EVENT, el } from './util.js';

const open = new Map();    // id of a service -> is its card open; outlives a new drawing of the list
const tests = new Map();   // id -> { as, at, ok, errorClass, status }: the last test on this page, and what was tested
// Everything a request is made of but the model, as the server sees it (13ce `asked`). An empty list or field is the same as none.
const as = p => JSON.stringify([p.baseUrl, p.apiKey, normalizeProviderApiStyle(p.apiStyle), p.connection, p.extraHeaders, p.extraBaseUrls], (key, one) => (one && (typeof one !== 'object' || Object.keys(one).length) ? one : undefined));
const httpStatus = text => Number(/\bHTTP (\d{3})\b/.exec(String(text || ''))?.[1]) || undefined;

export const openService = id => open.set(id, true);
export const forgetService = id => { open.delete(id); tests.delete(id); };
// Something on a closed card is about to get the focus, or to say that it is wrong.
export function showService(node) { const line = node?.querySelector?.(':scope > .service-line') || node?.closest?.('.service-line'); if (line) line.open = true; return node; }

export function serviceState(p, config, status) {
  const test = tests.get(p.id), saved = (config?.providers || []).find(one => one.id === p.id);
  const told = saved && as(saved) === as(p) ? status?.serviceStates?.[p.id] || null : null;
  return test?.as === as(p) && !(Date.parse(told?.at) > test.at) ? test : told;   // what came last
}
// What went wrong, in the words the card of a failed turn has for it.
export function serviceTrouble(p, known) {
  if (!known || known.ok) return '';
  const view = turnErrorView({ errorClass: known.errorClass, raw: known.status ? `HTTP ${known.status}` : '' });
  return view ? turnSentence(t, view.titleKey, p.label || p.id) : '';
}

// One for the page. paint(): the lines again, without drawing a card anew.
export function createServiceLines(state) {
  const cards = new Map();   // card -> how to redraw its line, how to fold and unfold it
  const list = () => [...cards].filter(([card]) => card.isConnected !== false || cards.delete(card) && false);
  const paint = () => { if (isNextLook()) for (const [, line] of list()) line.paint(); };
  let listens = false;
  function listen() {
    if (listens) return;
    listens = true;
    document.addEventListener(LOOK_EVENT, () => { for (const [, line] of list()) line.wear(); });
    document.addEventListener(CONFIG_CHANGED_EVENT, paint);   // every /api/status brings what is known by now
  }

  function put(card, p) {
    listen();
    const head = card.querySelector('.prov-head'), name = card.querySelector('.prov-label'), address = card.querySelector('[data-prov-field="baseUrl"]'), count = card.querySelector('.prov-modct'), id = card.querySelector('.prov-id');
    const said = card.querySelector('.prov-status');
    const line = el('details', 'service-line'), top = el('summary'), title = el('strong', 'service-name'), host = el('span', 'service-host'), works = el('span', 'service-state');
    const label = el('label', 'service-field'), caption = el('span', '', t('provider.name'));
    let told = '';   // what this line has said below the name; the result of a test stands in the same place and is left alone
    top.append(title, host, works);
    line.open = open.get(p.id) === true;
    line.addEventListener('toggle', () => { if (isNextLook()) open.set(p.id, line.open); });
    function repaint() {
      const known = serviceState(p, state.config, state.status), trouble = serviceTrouble(p, known);
      title.textContent = p.label || t('provider.unnamed'); title.classList.toggle('muted', !p.label);
      host.textContent = hostOf(p.baseUrl) || p.baseUrl || ''; host.title = host.textContent;
      works.textContent = known ? t(known.ok ? 'provider.works' : 'provider.trouble') : '';
      works.classList.toggle('bad', known?.ok === false); works.title = trouble;
      if (said.textContent && said.textContent !== told) return;
      said.textContent = told = trouble && t('provider.lastTime', { trouble }); said.classList.toggle('bad', Boolean(trouble));
    }
    function wear() {
      const next = isNextLook();
      if (next === (line.parentNode === card)) return;
      if (next) {
        label.append(caption, name); head.prepend(label); host.after(count);
        line.replaceChildren(top, ...card.childNodes); card.replaceChildren(line); repaint();
      } else {
        head.prepend(name); label.remove(); id.after(count);
        if (told && said.textContent === told) { said.textContent = ''; said.classList.remove('bad'); }
        told = '';
        card.replaceChildren(...[...line.childNodes].filter(node => node !== top));
      }
    }
    if (!(state.config?.providers || []).some(one => one.id === p.id)) nameFollowsAddress({ draft: p, name, address, services: () => state.providersDraft });
    for (const event of ['input', 'change']) card.addEventListener(event, () => { if (isNextLook()) repaint(); });
    cards.set(card, { paint: repaint, wear, address }); wear();
    return card;
  }
  // r: the answer of "test the connection". That no model was named yet is no answer of the service.
  function tested(p, r) {
    if (r && r.code !== 'provider.test_needs_model') tests.set(p.id, { as: as(p), at: Date.now(), ok: r.ok === true, errorClass: r.errorClass, status: httpStatus(r.detail || r.error) });
    paint();
  }
  // A new one: open, and the person begins with its address.
  function begin(id) { for (const [card, line] of list()) if (card.dataset.providerId === id && isNextLook()) line.address.focus(); }
  return { put, paint, tested, begin };
}
