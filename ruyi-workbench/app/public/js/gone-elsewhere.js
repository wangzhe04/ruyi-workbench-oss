'use strict';

// A thread that is open here has been deleted in another window, or by the steward (new look). It does not go on standing there as if one could write to it: it makes room, like one that
// is deleted here, and the page says so. But where somebody is writing to it nothing moves under the hands: the words stay in the box, where they can be taken along.
// An archived thread is none of this: it can be read and gone on with.
import { isNextLook } from './look.js';
import { t } from './i18n.js';
import { toast } from './util.js';

// here(): the open thread. leaving(id): it is being deleted from this page, which looks after that itself. close(id): makes room.
export function createGoneElsewhere({ here, leaving, name, close }) {
  return ({ sessionId } = {}) => {
    const id = String(sessionId || ''), at = document.activeElement;
    if (!id || !isNextLook() || id !== here() || leaving(id)) return;
    const words = Boolean(document.getElementById('promptInput')?.value.trim());
    const writes = words || document.hasFocus?.() && /^(INPUT|TEXTAREA)$/.test(at?.tagName || '') && Boolean(at.closest('.app-shell'));
    toast(t(words ? 'session.goneElsewhere.words' : 'session.goneElsewhere', { thread: name(id) }), 'err');
    if (!writes) close(id);
  };
}
