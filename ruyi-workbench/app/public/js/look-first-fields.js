'use strict';

import { el, presetDisplayLabel } from './util.js';
import { t } from './i18n.js';
import { splitAddress } from './first-service.js';
import { stripProviderEndpointSuffix } from './provider-api-styles.js';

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
  const node = fold('settings.catalog.outbound.title', section);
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

export function firstFields(p, create, changed, local, presets) {
  const host = el('div', 'first-fields');
  const { bi, ki, keyWrap, styleLbl, conn, urlNote, anthropicBox, labelIn, mi, more } = create(p, changed);
  const model = el('input'), list = el('datalist');
  list.id = 'first-models'; model.setAttribute('list', list.id);
  model.value = p.model; model.placeholder = t('look.first.findModel');
  const fill = () => list.replaceChildren(...(p.models || []).map(m => new Option(m.label || m.id, m.id)));
  fill();
  model.oninput = () => { p.model = model.value.trim(); };
  model.onchange = () => {
    if (p.model && ![...mi.options].some(option => option.value === p.model)) mi.add(new Option(p.model, p.model));
    mi.value = p.model; mi.onchange();
  };
  more[0].addEventListener('change', () => { model.value = p.model; fill(); });
  // Move address parameters out of the field before the address can be shown or sent.
  const separate = () => {
    if (!bi.value.includes('?')) return;
    const parts = splitAddress(bi.value.trim());
    if (!parts?.query.length) return;
    p.baseUrl = bi.value = parts.baseUrl;
    p.connection.query = [...(p.connection.query || []).filter(old => !parts.query.some(row => row.name === old.name)), ...parts.query];
    if (stripProviderEndpointSuffix(p.baseUrl) !== p.baseUrl.replace(/\/+$/, '')) p.connection.exact = true;
    conn.redraw();
  };
  bi.addEventListener('input', event => { if (event.inputType === 'insertFromPaste') separate(); });
  bi.addEventListener('change', separate);
  keyWrap.querySelector('button').setAttribute('aria-label', t('provider.toggleApiKeyVisibility'));
  styleLbl.querySelector('select').setAttribute('aria-label', t('provider.apiStyle'));
  if (local) {
    const choose = el('select');
    for (const preset of presets) choose.append(new Option(presetDisplayLabel('provider', preset) || preset.id, preset.baseUrl));
    choose.value = p.baseUrl;
    choose.onchange = () => { p.label = labelIn.value = choose.selectedOptions[0].textContent; bi.value = choose.value; bi.dispatchEvent(new Event('input', { bubbles: true })); bi.focus(); };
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
  host.append(field('provider.connection.field.baseUrl', bi), conn.exact, conn.real, conn.general, urlNote,
    field('provider.apiKey', ki, keyWrap), field('onboarding.wizard.provider.model', model), list,
    styleLbl, anthropicBox, conn.rows);
  if (network) host.append(network.node);
  host.append(advanced);
  host.addEventListener('input', changed);
  host.addEventListener('change', changed);
  return { host, bi, ki, model, conn, network, restore: () => network?.restore() };
}
