'use strict';
// Which model the steward answers with, under his box in the new look (4.0). Settings has it too, and both save the same two values; here one sees it
// without looking for it. The name follows the rule of a thread: short, and with its service as soon as another service has a model of that name.
// The list is the one of the roles and the workflows, a plain select lying unseen on the words, so the keyboard and a screen reader know it.
import { CONFIG_CHANGED_EVENT, chatProviders, el, stewardChatProviders, stewardNonChatKind } from './util.js';
import { bindModelSelect, modelName, providerModels, readServiceModel } from './model-catalog.js';
import { icon } from './icons.js';
import { LOOK_EVENT } from './look.js';
import { shortModel } from './quiet-choices.js';

export function bindStewardModel({ state, t, save }) {
  const select = el('select'), words = el('span', 'look-model-words'), pick = el('span', 'look-model-pick'), before = el('span');
  words.setAttribute('aria-hidden', 'true'); before.setAttribute('aria-hidden', 'true'); pick.append(select, words);
  const caret = icon('caret', 12); if (caret) { caret.classList.add('steward-shield-caret'); pick.append(caret); }   // as beside it: what new tasks may do
  const config = () => state.config || {}, named = (providerId, model) => modelName(chatProviders(config()), { providerId, model });
  const known = id => chatProviders(config()).some(one => one.id === id && one.enabled !== false && id !== 'claude-cli');
  // Only services he can talk to, and of those only the models that answer in words.
  const services = () => stewardChatProviders(config()).filter(one => one.baseUrl).map(one => ({ ...one,
    hiddenModels: [...(one.hiddenModels || []), ...providerModels(one).filter(stewardNonChatKind).map(model => model.id)] }));
  const followed = () => { const main = String(config().activeProvider || ''); return t('settings.steward.providerFollow') + (known(main) ? ' · ' + named(main, '').text : ''); };
  const saved = () => { const { stewardProviderId: id = '', stewardModel: model = '' } = config(); return id || model ? JSON.stringify([id, model]) : ''; };

  function paint() {
    const seat = document.querySelector('.look-steward-model'), { providers, activeProvider, stewardProviderId, stewardModel } = config();
    if (!seat) return;
    if (pick.parentNode !== seat) seat.append(before, pick);
    seat.hidden = !Array.isArray(providers); if (seat.hidden) return;
    const id = stewardProviderId || activeProvider, name = known(id) ? named(id, stewardModel) : null, short = name && shortModel(name);
    before.textContent = t('look.stewardModel');
    words.textContent = name ? short.model + short.from : t('modelChoice.noneShort');
    pick.title = name ? name.full : ''; select.setAttribute('aria-label', t('settings.steward.model'));
    bindModelSelect(select, { services, value: saved(), emptyLabel: followed, t });
  }
  select.addEventListener('change', async () => {
    const { providerId, model } = readServiceModel(select.value);
    await save({ stewardProviderId: providerId, stewardModel: model });
    paint();   // also when it was not saved: then the list goes back to what holds
  });
  for (const [target, kind] of [[document, CONFIG_CHANGED_EVENT], [document, LOOK_EVENT], [window, 'i18n:change']]) target.addEventListener(kind, paint);
  paint();
}
