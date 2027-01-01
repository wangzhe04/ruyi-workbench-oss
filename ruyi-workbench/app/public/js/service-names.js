'use strict';

// What a service is called that a person adds on the new page: as the host of its address, from the moment the address is there, with a number when another one has that
// name already. Ollama and LM Studio bring an address of their own and are called what they are called. Whatever the person types stays, and so do the names of the services that
// are saved. The old look keeps the name of the template.
import { isNextLook } from './look.js';
import { presetDisplayLabel } from './util.js';

const plain = name => String(name || '').trim();

export function hostOf(address) {
  try { const url = new URL(plain(address)); return /^https?:$/.test(url.protocol) ? url.host : ''; } catch { return ''; }
}

const LONGEST = 80;   // the server keeps no more of a name (05 sanitizeProvider); the number has to be in it
export function freeName(name, taken) {
  const names = new Set(taken.map(one => plain(one).toLowerCase()));
  let free = name.slice(0, LONGEST);
  for (let n = 2; names.has(free.toLowerCase()); n++) free = `${name.slice(0, LONGEST - 1 - String(n).length)} ${n}`;
  return free;
}

const namesBeside = (draft, services) => (services || []).filter(one => one && one !== draft && one.id !== draft.id).map(one => one.label || one.id);
const byAddress = (draft, address, services) => { const host = hostOf(address); return host && freeName(host, namesBeside(draft, services)); };

// A new entry as it comes from its template. "Ollama (本机模型,免 Key)" is the line of a menu; the name is the word before the bracket.
export function nameNewService(draft, preset, services) {
  if (!draft || !isNextLook()) return draft;
  const own = preset?.baseUrl && plain(String(presetDisplayLabel('provider', preset) || preset.label || preset.id).split(/[(（]/)[0]);
  draft.label = own ? freeName(own, namesBeside(draft, services)) : byAddress(draft, draft.baseUrl, services);
  return draft;
}

const typedNames = new WeakSet();   // entries whose name the person has typed, be it the very one it had; a card that is drawn again knows it, too

// The name follows the address as long as it is the one it had from the address, or none. A name of the person's own is left alone, for good.
export function nameFollowsAddress({ draft, name, address, services }) {
  let given = plain(name.value);
  if (given && given !== byAddress(draft, draft.baseUrl, services())) given = null;
  const follow = () => {
    const typed = plain(name.value);
    if (!isNextLook() || typed && (typed !== given || typedNames.has(draft))) return;
    given = byAddress(draft, address.value, services());
    name.value = draft.label = given;
  };
  name.addEventListener('input', () => { if (plain(name.value)) typedNames.add(draft); else typedNames.delete(draft); });
  address.addEventListener('input', follow);
  address.addEventListener('change', follow);
  name.addEventListener('change', follow);   // emptied: it has the name of the address again
}
