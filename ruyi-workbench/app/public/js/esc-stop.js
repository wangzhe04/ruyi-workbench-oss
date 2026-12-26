'use strict';
// Esc closes things. It does not end work by itself: with nothing open, one press shows a line, and only a second press within a moment
// stops the run. The second one counts only after the line could be read; a press before that begins the moment again, so hammering on
// the key stops nothing. While the thread on the screen waits for an answer Esc never stops it: closing its window is a habit, and the
// next press would throw the work away.
export function createEscStop({ thread, waits, stop, say, now = Date.now, readable = 400, within = 3000 }) {
  let asked = { id: '', at: -Infinity };
  return () => {
    const id = thread(), at = now(), past = asked.id === id ? at - asked.at : Infinity;
    if (!id) { say('toast.noVisibleThread'); return; }
    if (waits(id)) { asked = { id: '', at: -Infinity }; say('chat.escWaiting'); return; }
    asked = { id, at };
    if (past < readable) return;
    if (past > within) { say('chat.escAgain'); return; }
    asked = { id: '', at: -Infinity }; stop();
  };
}
