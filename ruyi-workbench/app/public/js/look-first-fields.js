'use strict';

import { el, presetDisplayLabel } from './util.js';
import { t } from './i18n.js';
import { splitAddress } from './first-service.js';
import { providerApiStyleMeta, stripProviderEndpointSuffix } from './provider-api-styles.js';

function fold(key, ...parts) {
  const node = el('details');
  node.append(el('summary', '', t(key)), ...parts);
  return node;
}

// Lend the actual network controls to the page. They still save the application-wide settings.
function networkControls() {
  const section = document.getElementById('setcatOutbound');
  if (!section) return null;
  const here = document.createComment('network');
  section.replaceWith(here);
  const proxy = section.querySelector('#setcat_networkProxyMode'), trust = section.querySelector('#setcat_trustSystemCertificates');
  const summary = () => [proxy?.selectedOptions?.[0]?.textContent, trust?.checked && t('settings.catalog.trustSystemCertificates')].filter(Boolean).join(' · ');
  const node = proxy ? summaryRow('settings.catalog.outbound.title', summary, section) : fold('settings.catalog.outbound.title', section);
  return { node, restore: () => here.replaceWith(node.querySelector('#setcatOutbound') || section) };
}

function field(key, input, control = input) {
  const group = el('div', 'first-field'), label = el('label', '', t(key));
  input.id = 'first-' + key.replaceAll('.', '-');
  input.autocomplete = 'off'; input.spellcheck = false;
  label.htmlFor = input.id;
  group.append(label, control);
  return group;
}

// Filled rows show the value until opened. Keep the editable control and its validation in one place.
function summaryRow(key, value, ...controls) {
  const row = el('details', 'first-summary'), head = el('summary'), name = el('span', 'prov-conn-name', t(key));
  const shown = el('span', 'first-value'), refresh = () => { shown.textContent = value() || t('provider.connection.none'); };
  head.append(name, shown, el('span', 'prov-conn-act', t('provider.connection.change')), el('span', 'prov-conn-act', t('provider.connection.close')));
  row.append(head, ...controls);
  row.addEventListener('toggle', refresh);
  refresh();
  return row;
}

export function firstFields(p, create, changed, { local, presets, switchLocal, compact, simple }) {
  const host = el('div', 'first-fields');
  const { bi, ki, keyWrap, styleLbl, conn, urlNote, anthropicBox, labelIn, mi, more } = create(p, changed);
  labelIn.maxLength = 80;
  const model = el('input'), list = el('datalist');
  list.id = 'first-models'; model.setAttribute('list', list.id);
  model.value = p.model; model.placeholder = t('look.first.findModel');
  const fill = () => list.replaceChildren(...(p.models || []).map(m => new Option(m.label || m.id, m.id)));
  function syncModel() {
    model.value = p.model;
    const summary = model.closest('.first-summary')?.querySelector('.first-value');
    if (summary) summary.textContent = p.model || model.placeholder;
    fill();
  }
  fill();
  model.oninput = () => { p.model = model.value.trim(); };
  model.onchange = () => {
    if (p.model && ![...mi.options].some(option => option.value === p.model)) mi.add(new Option(p.model, p.model));
    mi.value = p.model; mi.onchange();
  };
  more[0].addEventListener('change', syncModel);
  // Move address parameters out of the field before the address can be shown or sent.
  const separate = () => {
    const parts = splitAddress(bi.value.trim());
    if (!parts) return;
    const exact = stripProviderEndpointSuffix(parts.baseUrl) !== parts.baseUrl.replace(/\/+$/, '');
    if (!parts.query.length && !exact) return;
    p.baseUrl = bi.value = parts.baseUrl;
    if (parts.query.length) p.connection.query = [...(p.connection.query || []).filter(old => !parts.query.some(row => row.name === old.name)), ...parts.query];
    if (exact) p.connection.exact = true;
    conn.redraw();
  };
  bi.addEventListener('input', event => { if (event.inputType === 'insertFromPaste') separate(); });
  bi.addEventListener('change', separate, true);
  keyWrap.querySelector('button').setAttribute('aria-label', t('provider.toggleApiKeyVisibility'));
  styleLbl.querySelector('select').setAttribute('aria-label', t('provider.apiStyle'));
  if (local) {
    const choose = el('select');
    for (const preset of presets) choose.append(new Option(presetDisplayLabel('provider', preset) || preset.id, preset.baseUrl));
    choose.value = p.baseUrl;
    choose.onchange = () => switchLocal(presets.find(preset => preset.baseUrl === choose.value));
    host.append(field('look.first.local', choose));
  }
  const network = networkControls();
  const advanced = fold('look.first.more', field('provider.displayNamePlaceholder', labelIn), ...more);
  for (const block of advanced.querySelectorAll('.field-block')) {
    const input = block.querySelector(':scope > input, :scope > select, :scope > textarea'), label = block.querySelector(':scope > label');
    if (input && label && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label.textContent);
  }
  const namePrices = () => {
    for (const row of advanced.querySelectorAll('.prov-model-price-row')) {
      row.querySelector('select').setAttribute('aria-label', t('provider.pricing.modelPlaceholder'));
      for (const input of row.querySelectorAll('input')) input.setAttribute('aria-label', input.placeholder);
    }
  };
  advanced.querySelector('.prov-model-pricing-add').addEventListener('click', namePrices);
  namePrices();
  const address = field('provider.connection.field.baseUrl', bi), key = field('provider.apiKey', ki, keyWrap);
  const modelField = field('onboarding.wizard.provider.model', model);
  let options;
  if (compact) {
    host.classList.add('compact');
    const addressRow = summaryRow('provider.connection.field.baseUrl', () => p.baseUrl, address, conn.exact, urlNote);
    const styleRow = summaryRow('provider.apiStyle', () => t(providerApiStyleMeta(p.apiStyle).labelKey), styleLbl, anthropicBox);
    const keyRow = summaryRow('provider.apiKey', () => p.apiKey && '••••' + (p.apiKey.length > 8 ? p.apiKey.slice(-4) : ''), key);
    const modelRow = summaryRow('onboarding.wizard.provider.model', () => p.model || t('look.first.findModel'), modelField);
    host.append(addressRow, conn.real, conn.general, styleRow, keyRow, conn.rows, modelRow, list);
  } else if (simple) {
    options = fold('look.first.company', conn.exact, urlNote, styleLbl, anthropicBox, conn.rows);
    host.append(address, conn.real, conn.general, key, modelField, list, options);
  } else {
    host.append(address, conn.exact, conn.real, conn.general, urlNote, key, modelField, list, styleLbl, anthropicBox, conn.rows);
  }
  if (network) (options || host).append(network.node);
  (options || host).append(advanced);
  host.addEventListener('input', changed);
  host.addEventListener('change', changed);
  function mark(input) {
    for (const node of [bi, ki, model]) {
      node.setAttribute('aria-invalid', String(node === input));
      node.closest('.first-field')?.classList.toggle('bad', node === input);
      node.closest('.first-summary')?.classList.toggle('bad', node === input);
    }
    host.querySelector('[data-conn="place"]')?.classList.toggle('bad', input === ki);
  }
  return { host, bi, ki, model, conn, network, options, mark, syncModel, restore: () => network?.restore() };
}
