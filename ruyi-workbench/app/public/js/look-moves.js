'use strict';

// A name that is too long loses its middle, never its end: the end says which of three alike it is.
export function cut(node) {
  // Measure all rows together, so each round of fitting needs just one layout even for a long list.
  const names = [...node.querySelectorAll('.look-cut')];
  for (const one of names) if (one.textContent !== one.dataset.name) one.textContent = one.dataset.name;
  let fitting = names.filter(one => one.clientWidth && one.scrollWidth > one.clientWidth).map(one => {
    const signs = [...one.dataset.name], tail = Math.min(12, signs.length >> 1);
    return { one, signs, tail, low: 2, high: signs.length - 1 };
  }).filter(row => row.high >= row.low);
  const write = ({ one, signs, tail }, n) => {
    const keep = Math.min(tail, n - 1);
    one.textContent = signs.slice(0, n - keep).join('').trimEnd() + '…' + signs.slice(-keep).join('');
  };
  while (fitting.length) {
    for (const row of fitting) write(row, row.mid = Math.ceil((row.low + row.high) / 2));
    for (const row of fitting) {
      if (row.one.scrollWidth > row.one.clientWidth) row.high = row.mid - 1;
      else row.low = row.mid;
    }
    for (const row of fitting) if (row.low >= row.high && row.mid !== row.low) write(row, row.low);
    fitting = fitting.filter(row => row.low < row.high);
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
