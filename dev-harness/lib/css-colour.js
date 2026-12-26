'use strict';
// Colours of the page, worked out from the style sheets without a browser: the variables of a theme (and of a look), var(), color-mix(in srgb, …), and WCAG contrast.
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

// The variables that hold for one page: every plain `:root…` rule outside of @media whose attributes all fit. Later and more exact rules win, as in the browser.
function tokensFor(css, attributes) {
  const rules = [];
  const text = strip(css);
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      if (depth === 0) {
        const selector = text.slice(start, i).trim(), end = selector.startsWith('@') ? -1 : text.indexOf('}', i);
        if (end > 0) { rules.push([selector, text.slice(i + 1, end)]); i = end; start = i + 1; continue; }
      }
      depth += 1;
    } else if (text[i] === '}') { depth -= 1; if (depth === 0) start = i + 1; } else if (text[i] === ';' && depth === 0) start = i + 1;
  }
  const found = [];
  for (const [selectors, body] of rules) for (const one of selectors.split(',').map(part => part.trim())) {
    if (!/^:root(\[[^\]]+\])*$/.test(one)) continue;
    const wants = [...one.matchAll(/\[([\w-]+)="([^"]*)"\]/g)];
    if (wants.every(([, name, value]) => attributes[name] === value)) found.push([wants.length, found.length, body]);
  }
  const out = {};
  for (const [, , body] of found.sort((a, b) => a[0] - b[0] || a[1] - b[1])) for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+)(?:;|$)/g)) out[name] = value.trim();
  return out;
}

function parts(text) {   // splits at the commas outside of brackets
  const out = []; let depth = 0, last = 0;
  for (let i = 0; i < text.length; i++) { if (text[i] === '(') depth += 1; else if (text[i] === ')') depth -= 1; else if (text[i] === ',' && !depth) { out.push(text.slice(last, i)); last = i + 1; } }
  return [...out, text.slice(last)].map(part => part.trim());
}
// A colour as [r, g, b, a]; null when it is none (a gradient, a shadow).
function colour(value, tokens, seen = 0) {
  const text = String(value || '').trim();
  if (seen > 20 || !text) return null;
  const name = /^var\((--[\w-]+)(?:\s*,\s*([\s\S]+))?\)$/.exec(text);
  if (name) return colour(tokens[name[1]] ?? name[2], tokens, seen + 1);
  if (text === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) { const h = hex[1].length === 3 ? [...hex[1]].map(x => x + x).join('') : hex[1]; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1); }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(text);
  if (rgb) { const [r, g, b, a = 1] = rgb[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [r, g, b, a]; }
  const mix = /^color-mix\(in srgb,([\s\S]+)\)$/.exec(text);
  if (!mix) return null;
  const [one, two] = parts(mix[1]).map(part => { const share = /\s([\d.]+)%$/.exec(part); return { c: colour(part.replace(/\s[\d.]+%$/, ''), tokens, seen + 1), p: share ? Number(share[1]) / 100 : null }; });
  if (!one?.c || !two?.c) return null;
  const p = one.p ?? (two.p === null ? 0.5 : 1 - two.p), a = one.c[3] * p + two.c[3] * (1 - p);
  return a ? [0, 1, 2].map(i => (one.c[i] * one.c[3] * p + two.c[i] * two.c[3] * (1 - p)) / a).concat(a) : [0, 0, 0, 0];
}
const over = (top, ground) => [0, 1, 2].map(i => top[i] * top[3] + ground[i] * (1 - top[3])).concat(1);
const light = ([r, g, b]) => { const f = c => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
// Contrast of a text on a ground; both may let something shine through (`page` lies below them).
function contrast(text, ground, tokens, page = 'var(--panel)') {
  const below = colour(page, tokens), under = over(colour(ground, tokens), below), top = over(colour(text, tokens), under), [a, b] = [light(top), light(under)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
module.exports = { colour, contrast, strip, tokensFor };
