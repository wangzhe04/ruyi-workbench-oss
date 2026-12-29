'use strict';

// The price rows of single models in the settings of a service. A row without a model or without a price is not saved.
// It is kept here by the id of its service, so that a card that is drawn again still shows it. Prices only, never a key.
const unfinished = new Map();

export function rateValue(input) {
  const value = input.value.trim(), number = Number(value);
  return value !== '' && Number.isFinite(number) ? Math.max(0, number) : null;
}

/** The finished rows of this service, as they are saved. Remembers the others. */
export function readModelPrices(id, box) {
  const models = [], open = [];
  for (const row of box.querySelectorAll('.prov-model-price-row')) {
    const model = String(row.querySelector('[data-model-price-model]')?.value || '').trim();
    const inputs = { inputPerM: '[data-model-price-input]', cachedInputPerM: '[data-model-price-cached]', outputPerM: '[data-model-price-output]' };
    const typed = {}, rates = {};
    for (const [name, place] of Object.entries(inputs)) {
      const input = row.querySelector(place), rate = rateValue(input);
      typed[name] = input.value;
      if (rate != null) rates[name] = rate;
    }
    if (model && Object.keys(rates).length) models.push({ model, ...rates });
    else open.push({ model, ...typed });
  }
  if (id && open.length) unfinished.set(id, open); else unfinished.delete(id);
  return models;
}

export const unfinishedPrices = id => unfinished.get(id) || [];
export const forgetUnfinishedPrices = id => { if (id === undefined) unfinished.clear(); else unfinished.delete(id); };
export function forgetPricesOfRemoved(providers) {
  for (const id of [...unfinished.keys()]) if (!providers.some(p => p?.id === id)) unfinished.delete(id);
}
