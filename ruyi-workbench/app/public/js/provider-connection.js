'use strict';
// Settings, card of a service: how it is connected (plan 167, table 3.2 and 3.3). Ordinary rows take one line of words; "change"
// opens the controls. What will be asked and what is wrong with a row is said by the server, with the functions that build the
// request (POST /api/provider/address): the page has no second set of rules.
//
// The draft `p` is the service as GET /api/status hands it out: values that are secrets are masked (••••abcd) and go back as they
// are while nobody touches them. p.connection is described at the top of 01w-provider-connection.js.
import { api } from './net.js';
import { el, toast } from './util.js';
import { t } from './i18n.js';
import { normalizeProviderApiStyle, providerApiStyleMeta } from './provider-api-styles.js';

const MASK = '••••';
export const KEY_PLACES = Object.freeze(['auto', 'bearer', 'x-api-key', 'api-key', 'header', 'none']);
const PLACE_NAMES = { bearer: 'Authorization: Bearer', 'x-api-key': 'x-api-key', 'api-key': 'api-key' };
const masked = value => String(value || '').startsWith(MASK);
const connectionOf = p => (p.connection && typeof p.connection === 'object' ? p.connection : {});
export const isExact = p => connectionOf(p).exact === true || String(p?.baseUrl || '').includes('#');
export function keyPlaceOf(p) {
  const connection = connectionOf(p);
  return { auth: connection.auth || (normalizeProviderApiStyle(p.apiStyle) === 'anthropic' && p.anthropicAuth) || 'auto', authHeader: connection.authHeader || '' };
}
function setConnection(p, change) {
  const next = { ...connectionOf(p), ...change };
  for (const [key, value] of Object.entries(next)) if (value === undefined || value === false || value === '' || (Array.isArray(value) && !value.length && key !== 'plainHeaders')) delete next[key];
  p.connection = next;
}
// 3.3 and earlier know two of these places for the Anthropic protocol only; they keep them in anthropicAuth.
export function setKeyPlace(p, auth, authHeader = '') {
  setConnection(p, { auth: auth === 'auto' ? undefined : auth, authHeader: auth === 'header' ? authHeader : undefined });
  if (['x-api-key', 'bearer'].includes(auth) && normalizeProviderApiStyle(p.apiStyle) === 'anthropic') p.anthropicAuth = auth; else delete p.anthropicAuth;
}
export function placeText(p) {
  const { auth, authHeader } = keyPlaceOf(p);
  return auth === 'auto' ? t('provider.connection.place.auto') : auth === 'none' ? t('provider.connection.place.none')
    : t('provider.connection.place.in', { name: PLACE_NAMES[auth] || authHeader || t('provider.connection.place.unnamed') });
}
export const problemText = ({ field, code, line }) => t(line ? 'provider.connection.problemAt' : 'provider.connection.problemIn', { line, field: t('provider.connection.field.' + field), problem: t('provider.connection.problem.' + code) });
export const problemsText = problems => (Array.isArray(problems) ? problems : []).slice(0, 5).map(problemText).join(' ');

// ── Rows of names and values: headers and address parameters ──
const KINDS = {
  extraHeaders: {
    read: p => Object.entries(p.extraHeaders || {}).map(([name, value]) => ({ name, value: String(value ?? ''), secret: !(connectionOf(p).plainHeaders || []).some(mark => mark.toLowerCase() === name.toLowerCase()) })),
    write: (p, rows) => {
      p.extraHeaders = Object.fromEntries(rows.map(row => [row.name.trim(), row.value]));
      setConnection(p, { plainHeaders: rows.filter(row => !row.secret).map(row => row.name.trim()) });
    },
  },
  query: {
    read: p => (connectionOf(p).query || []).map(row => ({ name: row.name, value: String(row.value ?? ''), secret: row.plain !== true })),
    write: (p, rows) => setConnection(p, { query: rows.map(row => ({ name: row.name.trim(), value: row.value, ...(row.secret ? {} : { plain: true }) })) }),
  },
};
// "Name: value", one per line, as documents of a company write headers. A line without a colon stays visible and is refused.
export function headerLines(text) {
  return String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const cut = line.search(/[:：]/);
    return cut > 0 ? { name: line.slice(0, cut).trim(), value: line.slice(cut + 1).trim(), secret: true } : { name: line, value: '', secret: true, noColon: true };
  });
}
const used = rows => rows.filter(row => row.name.trim() || row.value);
const summaryOf = (kind, rows) => (!rows.length ? t('provider.connection.none') : kind === 'query'
  ? rows.map(row => row.name + '=' + (row.secret ? MASK : row.value)).join(t('common.listSeparator')) : t('provider.connection.count', { count: rows.length, names: rows.map(row => row.name).join(t('common.listSeparator')) }));

function pairEditor(kind, p, changed) {
  const box = el('div', 'prov-conn-pairs'), store = KINDS[kind], rows = store.read(p), label = t('provider.connection.field.' + kind);
  let lines = [], fromServer = [];
  const own = () => used(rows).map((row, i, all) => (row.noColon ? 'line_without_colon' : !row.name.trim() ? 'name_empty'
    : kind === 'extraHeaders' && all.slice(0, i).some(other => other.name.trim().toLowerCase() === row.name.trim().toLowerCase()) ? 'name_twice' : ''));
  const mark = () => {
    const mine = own(), kept = used(rows);
    lines.forEach(({ row, name, value, note }) => {
      const at = kept.indexOf(row), code = at < 0 ? '' : mine[at] || fromServer.find(problem => problem.line === at + 1)?.code || '';
      const inValue = /^value_/.test(code);
      name.setAttribute('aria-invalid', String(Boolean(code) && !inValue)); value.setAttribute('aria-invalid', String(inValue));
      note.textContent = code ? problemText({ field: kind, line: at + 1, code }) : ''; note.hidden = !code;
      // A hidden value belongs to its name. Under another name the field is empty and asks for the value; the old name brings it back.
      const shown = code === 'value_again' && masked(row.value) ? '' : row.value; if (value.value !== shown) value.value = shown;
    });
  };
  const write = () => { if (!own().some(code => code === 'name_twice')) store.write(p, used(rows).filter(row => row.name.trim())); mark(); changed(); };
  function paint(focus) {
    lines = rows.map((row, i) => {
      const line = el('div', 'prov-conn-pair'), name = el('input'), value = el('input'), check = el('input'), secret = el('label', 'check'), drop = el('button', 'btn-sm', t('provider.connection.remove')), note = el('p', 'field-help prov-conn-bad');
      name.type = 'text'; name.value = row.name; name.placeholder = t('provider.connection.name.' + kind); name.setAttribute('aria-label', label + ' · ' + t('provider.connection.name'));
      const show = () => { value.type = row.secret ? 'password' : 'text'; value.value = row.value; value.placeholder = t('provider.connection.value'); };
      value.autocomplete = 'off'; value.setAttribute('aria-label', label + ' · ' + (row.name || t('provider.connection.value'))); show();
      name.dataset.provField = kind + 'Name'; value.dataset.provField = kind + 'Value';
      name.oninput = () => { row.name = name.value; row.noColon = false; write(); };
      value.onfocus = () => { if (masked(value.value)) value.select(); };
      value.oninput = () => { row.value = value.value; row.noColon = false; write(); };
      if (kind === 'extraHeaders') name.onpaste = event => {
        const pasted = event.clipboardData?.getData('text') || '';
        if (!/[\r\n:：]/.test(pasted.trim())) return;
        event.preventDefault(); rows.splice(i, row.name || row.value ? 0 : 1, ...headerLines(pasted)); paint(); write();
      };
      check.type = 'checkbox'; check.checked = row.secret;
      // A hidden value is not shown by calling it "no password": it has to be typed again.
      check.onchange = () => { row.secret = check.checked; if (!row.secret && masked(row.value)) { row.value = ''; toast(t('provider.connection.typeAgain')); } show(); write(); };
      secret.append(check, ' ' + t('provider.connection.secret'));
      drop.type = 'button'; drop.setAttribute('aria-label', t('provider.connection.removeOne', { name: row.name || String(i + 1) }));
      drop.onclick = () => { rows.splice(rows.indexOf(row), 1); paint(); write(); };
      line.append(name, value, secret, drop); note.hidden = true;
      return { row, name, value, note, nodes: [line, note] };
    });
    const add = el('button', 'btn-sm', t('provider.connection.add.' + kind)); add.type = 'button';
    add.onclick = () => { rows.push({ name: '', value: '', secret: true }); paint(true); };
    box.replaceChildren(...lines.flatMap(line => line.nodes), add); mark();
    if (focus) lines.at(-1)?.name.focus();
  }
  if (!rows.length) rows.push({ name: '', value: '', secret: true });
  paint();
  return { box, invalid: () => own().some(Boolean), problems: list => { fromServer = list.filter(problem => problem.field === kind); mark(); } };
}

function backupEditor(p, changed) {
  const box = el('div', 'prov-conn-pairs'), rows = (p.extraBaseUrls || []).map(url => ({ url, exact: (connectionOf(p).exactBackups || []).includes(url) }));
  let notes = [];
  const kept = () => rows.filter(row => row.url.trim());
  const write = () => { p.extraBaseUrls = kept().map(row => row.url.trim()); setConnection(p, { exactBackups: kept().filter(row => row.exact).map(row => row.url.trim()) }); changed(); };
  function paint(focus) {
    notes = rows.map((row, i) => {
      const line = el('div', 'prov-conn-pair'), url = el('input'), exact = el('label', 'check'), check = el('input'), drop = el('button', 'btn-sm', t('provider.connection.remove')), note = el('p', 'field-help prov-conn-bad');
      url.type = 'text'; url.value = row.url; url.placeholder = 'https://'; url.dataset.provField = 'backupUrl'; url.setAttribute('aria-label', t('provider.connection.field.extraBaseUrls') + ' ' + (i + 1));
      url.oninput = () => { row.url = url.value; write(); };
      check.type = 'checkbox'; check.checked = row.exact || row.url.includes('#'); check.onchange = () => { row.exact = check.checked; write(); }; exact.append(check, ' ' + t('provider.connection.exact'));
      drop.type = 'button'; drop.onclick = () => { rows.splice(rows.indexOf(row), 1); paint(); write(); };
      line.append(url, exact, drop); note.hidden = true;
      return { row, url, note, nodes: [line, note] };
    });
    const add = el('button', 'btn-sm', t('provider.connection.add.extraBaseUrls')); add.type = 'button'; add.hidden = rows.length >= 3;
    add.onclick = () => { rows.push({ url: '', exact: false }); paint(true); };
    box.replaceChildren(...notes.flatMap(line => line.nodes), add, el('p', 'field-help muted', t('provider.connection.backupHint')));
    if (focus) notes.at(-1)?.url.focus();
  }
  if (!rows.length) rows.push({ url: '', exact: false });
  paint();
  return { box, problems: list => notes.forEach(({ row, url, note }) => {
    const at = kept().indexOf(row), problem = at < 0 ? null : list.find(one => one.field === 'extraBaseUrls' && one.line === at + 1);
    url.setAttribute('aria-invalid', String(Boolean(problem))); note.textContent = problem ? problemText(problem) : ''; note.hidden = !problem;
  }) };
}

function placeEditor(p, changed) {
  const box = el('div', 'prov-conn-pairs'), line = el('div', 'prov-conn-pair'), select = el('select'), name = el('input'), note = el('p', 'field-help muted'), bad = el('p', 'field-help prov-conn-bad');
  for (const value of KEY_PLACES) { const option = el('option', '', PLACE_NAMES[value] || t('provider.connection.place.' + (value === 'header' ? 'own' : value))); option.value = value; select.append(option); }
  const now = keyPlaceOf(p); select.value = now.auth; name.type = 'text'; name.value = now.authHeader; name.placeholder = 'X-Company-Key';
  select.dataset.provField = 'keyPlace'; name.dataset.provField = 'keyPlaceName';
  select.setAttribute('aria-label', t('provider.connection.field.place')); name.setAttribute('aria-label', t('provider.connection.field.authHeader'));
  const sync = () => { name.hidden = select.value !== 'header'; note.textContent = select.value === 'none' ? t('provider.connection.place.noneHint') : masked(p.apiKey) && select.value !== now.auth ? t('provider.connection.keyAgain') : t('provider.connection.place.hint'); };
  const write = () => { setKeyPlace(p, select.value, name.value.trim()); sync(); changed(); };
  select.onchange = write; name.oninput = write; bad.hidden = true; sync();
  line.append(select, name); box.append(line, bad, note);
  return { box, problems: list => { const problem = list.find(one => one.field === 'authHeader'); name.setAttribute('aria-invalid', String(Boolean(problem))); bad.textContent = problem ? problemText(problem) : ''; bad.hidden = !problem; } };
}

// The cards are drawn whenever the settings are filled, also while nobody looks: ask for the address once a card is on the screen.
function whenSeen(node, run) {
  if (typeof IntersectionObserver !== 'function') { run(); return; }
  const watch = new IntersectionObserver(seen => { if (seen.some(one => one.isIntersecting)) { watch.disconnect(); run(); } });
  watch.observe(node);
}
const openRows = new Map();   // service id -> open rows; kept while the cards are drawn again
export function forgetConnectionRows(id) { openRows.delete(id); }

// The parts of one card. addressInput is the Base URL field of the card, keyInput its key field; changed() lights the save bar.
export function connectionParts({ p, addressInput, keyInput, changed = () => {}, manual = false }) {
  const real = el('p', 'field-help prov-real'), said = el('code'), general = el('p', 'field-help prov-conn-bad'), exact = el('label', 'check prov-exact'), check = el('input'), rows = el('div', 'prov-conn');
  const open = manual ? new Set() : openRows.get(p.id) || new Set();
  if (!manual) openRows.set(p.id, open);
  let asked = 0, timer = null, wrong = [];
  real.append(t('provider.connection.asks'), said); real.hidden = true; real.setAttribute('aria-live', 'polite');
  check.type = 'checkbox'; check.dataset.provField = 'exact'; check.checked = isExact(p); exact.append(check, ' ' + t('provider.connection.exact'));
  exact.title = t('provider.connection.exactHint');
  check.onchange = () => {
    if (!check.checked && String(p.baseUrl || '').includes('#')) { p.baseUrl = p.baseUrl.replace(/#.*$/, ''); addressInput.value = p.baseUrl; }
    setConnection(p, { exact: check.checked && !isExact(p) || undefined }); touched();
  };
  const EDITORS = { place: placeEditor, extraHeaders: (one, done) => pairEditor('extraHeaders', one, done), query: (one, done) => pairEditor('query', one, done), extraBaseUrls: backupEditor };
  const SUMMARIES = { place: () => placeText(p), extraHeaders: () => summaryOf('extraHeaders', KINDS.extraHeaders.read(p)), query: () => summaryOf('query', KINDS.query.read(p)),
    extraBaseUrls: () => ((p.extraBaseUrls || []).length ? p.extraBaseUrls.join(t('common.listSeparator')) : t('provider.connection.none')) };
  let drawn = [];
  function draw() {
    drawn = Object.keys(EDITORS).map(id => {
      const row = el('div', 'prov-conn-row'), head = el('button', 'prov-conn-head'), value = el('span', 'prov-conn-value'), act = el('span', 'prov-conn-act'), body = el('div', 'prov-conn-body');
      row.dataset.conn = id; head.type = 'button'; head.append(el('span', 'prov-conn-name', t('provider.connection.field.' + id)), value, act);
      const previous = manual && drawn.find(item => item.id === id)?.one.editor;
      const one = { id, editor: previous?.invalid?.() ? previous : null };
      one.say = () => { value.textContent = SUMMARIES[id](); };
      one.show = () => {
        const isOpen = open.has(id); head.setAttribute('aria-expanded', String(isOpen)); act.textContent = t(isOpen ? 'provider.connection.close' : 'provider.connection.change'); body.hidden = !isOpen;
        if (isOpen) { one.editor ||= EDITORS[id](p, touched); body.replaceChildren(one.editor.box); one.editor.problems(wrong); }
        else if (!manual || !one.editor?.invalid?.()) { one.editor = null; body.replaceChildren(); }
      };
      head.onclick = () => { if (open.has(id)) open.delete(id); else open.add(id); one.show(); };
      row.append(head, body); one.say(); one.show();
      return { ...one, one, row };
    });
    rows.replaceChildren(...drawn.map(({ row }) => row)); keySwitch();
  }
  const keySwitch = () => { keyInput.disabled = keyPlaceOf(p).auth === 'none'; };
  function touched() { drawn.forEach(({ one }) => one.say()); keySwitch(); changed(); ask(); }
  // The answer of the server for the draft as it is: the address and what is wrong. A later question makes an earlier answer void
  // (undefined); null = no answer.
  async function askNow(signal) {
    const mine = ++asked; clearTimeout(timer);
    if (!String(p.baseUrl || '').trim()) { real.hidden = true; return null; }
    const answer = await api('/api/provider/address', { method: 'POST', body: JSON.stringify({ provider: p }), signal }).catch(() => null);
    if (mine !== asked) return undefined;
    if (!answer?.address) return null;
    said.textContent = answer.address; real.hidden = false; check.checked = answer.exact === true;
    wrong = Array.isArray(answer.problems) ? answer.problems : [];
    general.textContent = problemsText(wrong.filter(problem => !problem.line && problem.field !== 'authHeader')); general.hidden = !general.textContent;   // the key, the address, too many rows
    for (const { id, one } of drawn) { if (wrong.some(problem => problem.field === id || id === 'place' && problem.field === 'authHeader') && !open.has(id)) { open.add(id); one.show(); } one.editor?.problems(wrong); }
    return answer;
  }
  const ask = () => {
    if (manual) { ++asked; real.hidden = true; return; }
    clearTimeout(timer); timer = setTimeout(() => void askNow(), 250);
  };
  // The address was left: parameters typed behind the '?' move into their row. When something else was asked in between, the draft
  // has changed: ask once more, however slow the server is.
  let left = 0;
  async function addressLeft() {
    const typed = String(p.baseUrl || '');
    if (manual || !typed.includes('?')) { ask(); return; }
    const mine = ++left; let answer;
    do answer = await askNow(); while (answer === undefined && mine === left && p.baseUrl === typed);
    if (!answer || mine !== left || p.baseUrl !== typed || answer.baseUrl === typed || answer.baseUrl.includes(MASK)) return;
    p.baseUrl = answer.baseUrl; addressInput.value = answer.baseUrl; setConnection(p, answer.connection);
    open.add('query'); draw(); changed(); toast(t('provider.connection.taken'));
  }
  draw(); general.hidden = true; keyInput.addEventListener('input', () => { if (String(p.apiKey || '').length > 400) ask(); });
  if (!manual) whenSeen(rows, () => void askNow());
  function invalid() {
    const bad = drawn.find(({ one }) => one.editor?.invalid?.());
    if (bad) { open.add(bad.id); bad.one.show(); }
    return !!bad;
  }
  return { real, exact, rows, general, ask, askNow, addressLeft, invalid,
    redraw: () => { check.checked = isExact(p); draw(); ask(); } };
}

// ── A failed test ──
// What a person can send to the IT of the company. The server has already taken the secrets out.
export function reportText(payload, sentence) {
  const { method, address, apiStyle, headers = [], status, reply, cause } = payload.request;
  const line = (key, value) => t('provider.report.' + key, { value });
  return [line('title', sentence), line('address', address), line('way', method + ', ' + t(providerApiStyleMeta(apiStyle).labelKey)), line('headers', headers.join(t('common.listSeparator')) || t('provider.connection.none')),
    line('reply', [status || '', reply || cause || t('provider.report.nothing')].filter(Boolean).join(' '))].join('\n');
}
// The next steps beside the sentence. again() tests once more, tryPlaces() asks with other places for the key.
export function failureActions({ payload, sentence, p, again, tryPlaces, useExact, showReport = false }) {
  const out = [], button = (key, run, params) => { const node = el('button', 'btn-sm', t(key, params)); node.type = 'button'; node.onclick = () => run(node); out.push(node); return node; };
  if (payload.code === 'provider.test_not_found' && payload.canBeExact && !isExact(p)) button('provider.fix.exact', () => { useExact(); again(); }).dataset.fix = 'exact';
  if (Number(payload.others) > 0) button('provider.fix.otherPlace', node => { node.disabled = true; tryPlaces(); }, { count: Number(payload.others) }).dataset.fix = 'place';
  if (!payload.request) return out;
  const report = el('div', 'prov-report'), box = el('pre', '', reportText(payload, sentence)); report.hidden = true;
  const copy = el('button', 'btn-sm', t('provider.report.copy')); copy.type = 'button';
  copy.onclick = async () => { try { await navigator.clipboard.writeText(box.textContent); toast(t('common.copied')); } catch { toast(t('toast.copyFail'), 'err'); } };
  report.append(box, el('p', 'field-help muted', t('provider.report.note')), copy);
  if (showReport) { report.hidden = false; copy.textContent = t('provider.report.show'); return [...out, report]; }
  const show = button('provider.report.show', () => { report.hidden = !report.hidden; show.setAttribute('aria-expanded', String(!report.hidden)); }); show.setAttribute('aria-expanded', 'false'); show.dataset.fix = 'report';
  return [...out, report];
}
