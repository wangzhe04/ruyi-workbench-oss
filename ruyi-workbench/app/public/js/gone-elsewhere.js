'use strict';

// A thread that is open here has been deleted in another window, or by the steward (new look). It does not go on standing there as if one could write to it: it makes room, like one that
// is deleted here, and the page says so. But where somebody is writing to it nothing moves under the hands: the words stay in the box, where they can be taken along.
// An archived thread is none of this: it can be read and gone on with.
import { isNextLook } from './look.js';
import { t } from './i18n.js';
import { toast } from './util.js';

// here(): the open thread. leaving(id): it is being deleted from this page, which looks after that itself. close(id): makes room. files(): some stand in its box or are on their way there.
export function createGoneElsewhere({ here, leaving, name, close, files = () => false }) {
  let kept = '';   // deleted, and somebody was at it: it goes when the words have been taken along
  const words = () => Boolean(document.getElementById('promptInput')?.value.trim()) || files();
  const writes = () => { const at = document.activeElement; return words() || Boolean(document.hasFocus?.() && /^(INPUT|TEXTAREA)$/.test(at?.tagName || '') && at.closest('.app-shell')); };
  const again = () => setTimeout(() => { if (kept && kept !== here()) kept = ''; if (kept && !writes()) { const id = kept; kept = ''; close(id); } }, 0);   // the focus has arrived by then
  for (const type of ['focusout', 'input', 'click']) document.addEventListener(type, () => { if (kept) again(); });
  return ({ sessionId } = {}) => {
    const id = String(sessionId || '');
    if (!id || !isNextLook() || id !== here() || leaving(id)) return;
    toast(t(words() ? 'session.goneElsewhere.words' : 'session.goneElsewhere', { thread: name(id) }), 'err');
    if (writes()) kept = id; else close(id);
  };
}
