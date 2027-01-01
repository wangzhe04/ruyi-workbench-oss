'use strict';

// What ends in "…" because there is no room says its whole text when one points at it (4.0). One ear for the whole page: the name of a thread, a folder, a step, a service.
// What has a hint of its own keeps it, and the hint is gone again when the hand moves on, so that nothing that is measured or compared finds it.
const LAYERS = 3;   // from what lies under the hand outwards: the word, its line, the button

// The whole text of a node that is cut, else ''. `data-name`: look-moves.js cut() has taken the middle out of it.
export function wholeOf(node, styleOf = globalThis.getComputedStyle) {
  if (node.dataset?.name && node.textContent !== node.dataset.name) return node.dataset.name;
  if (!(node.clientWidth > 0 && node.scrollWidth > node.clientWidth) || styleOf(node).textOverflow !== 'ellipsis') return '';
  return node.textContent.replace(/\s+/g, ' ').trim();
}

export function sayWhole({ later, listen }, doc = globalThis.document, styleOf) {
  let said = null;
  const forget = () => { said?.removeAttribute('title'); said = null; };
  listen(doc, 'mouseover', event => {
    if (said?.contains(event.target)) return;
    forget();
    let node = event.target;
    for (let n = 0; n < LAYERS && node?.nodeType === 1; n++, node = node.parentElement) {
      if (node.getAttribute('title')) return;
      const whole = wholeOf(node, styleOf);
      if (whole) { node.title = whole; said = node; return; }
    }
  });
  later(forget);
}
