'use strict';

// A name that is too long loses its middle, never its end: the end says which of three alike it is.
export function cut(node) {
  for (const one of node.querySelectorAll('.look-cut')) {
    const whole = one.dataset.name, signs = [...whole], room = one.clientWidth; one.textContent = whole; if (!room || one.scrollWidth <= room) continue;
    let keep = Math.min(12, signs.length >> 1);
    const short = () => signs[0] + '…' + signs.slice(-keep).join('');
    one.textContent = short();
    while (keep > 1 && one.scrollWidth > room) { keep--; one.textContent = short(); }
    const tail = signs.slice(-keep).join(''); let low = 1, high = signs.length - keep - 1;
    while (low < high) { const middle = (low + high + 1) >> 1; one.textContent = signs.slice(0, middle).join('').trimEnd() + '…' + tail; if (one.scrollWidth > room) high = middle - 1; else low = middle; }
    one.textContent = signs.slice(0, low).join('').trimEnd() + '…' + tail;
  }
}

// How a piece of index.html comes to stand somewhere else in the new look (3.5): it is MOVED, with its id, its listeners and its menu, and every step is noted,
// so that back() puts the page of today back exactly as it was. js/look-places.js does this for the list, js/look-talk.js for the talk.
export function createMoves(doc = globalThis.document) {
  const undo = [];
  const later = step => { undo.push(step); };
  const make = (tag, className, attributes = {}, ...children) => {
    const node = doc.createElement(tag); node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children); return node;
  };
  const named = key => `title:${key};aria-label:${key}`;
  const word = (id, key, className = 'look-word') => make('button', className, { type: 'button', id, 'data-i18n': key });
  const add = (node, parent, before = null) => { parent.insertBefore(node, before); later(() => node.remove()); return node; };
  const move = (node, parent, before = null) => { const mark = doc.createComment('look'); node.before(mark); parent.insertBefore(node, before); later(() => mark.replaceWith(node)); return node; };
  const set = (node, name, value) => { const was = node.getAttribute(name); if (value === null) node.removeAttribute(name); else node.setAttribute(name, value); later(() => { if (was === null) node.removeAttribute(name); else node.setAttribute(name, was); }); };
  const listen = (node, kind, run, first = false) => { node.addEventListener(kind, run, first); later(() => node.removeEventListener(kind, run, first)); };
  return { later, make, named, word, add, move, set, listen, back: () => { while (undo.length) undo.pop()(); } };
}
