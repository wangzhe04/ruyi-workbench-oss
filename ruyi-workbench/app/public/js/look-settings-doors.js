'use strict';

// People look in Settings for things that are somewhere else: what was put away, what was used, the keys, the manual. These stand under 「更多」 on the left, and the search of the
// settings finds them there: pressing such a line shuts the settings and opens that menu with the line under the hand. Nothing is pressed for the person, for one of them deletes.
// The size of the letters is no setting at all; the search says how the whole page is made larger.
import { otherNames, rankOf } from './look-settings-search.js';

const ELSEWHERE = new Set(['openSettingsBtn', 'themeToggle', 'uiModeToggle']);   // the settings themselves, and two that are in them
const wordsOf = item => (item.querySelector('.rail-pocket-label, .mm-label, span') || item).textContent.replace(/\s+/g, ' ').trim();

export function moreDoors(doc, t, query) {
  return [...doc.querySelectorAll('#appGearMenu [role="menuitem"]')].filter(item => !ELSEWHERE.has(item.id) && !item.hidden && !item.classList.contains('hidden'))
    .map(item => ({ item, name: wordsOf(item) })).filter(({ item, name }) => name && rankOf(query, name, otherNames(t, item.dataset.pocket || item.id)) >= 0);
}
export const sizeNote = (t, query) => (rankOf(query, '', otherNames(t, 'size')) >= 0 ? t('look.settings.size') : '');

// close(later): navigation-controls.js closeModal(). With something unsaved in the settings it asks first (false): then the menu opens once they are saved or thrown
// away, and not at all when the person stays.
export function openDoor(doc, close, item) { const go = () => openMenuAt(doc, item); if (close(go) !== false) go(); }
function openMenuAt(doc, item) {
  const gear = doc.getElementById('appGearBtn'), menu = doc.getElementById('appGearMenu'), sheet = doc.getElementById('railOpenBtn');
  if (sheet?.getClientRects().length && sheet.getAttribute('aria-expanded') !== 'true') sheet.click();   // as narrow as a phone: the list, and the menu in it, is behind that word
  if (menu.hidden) gear.click();
  item.focus();
  item.classList.add('is-found');   // after a click with the mouse a browser draws no ring round what gets the focus
  item.addEventListener('blur', () => item.classList.remove('is-found'), { once: true });
}
