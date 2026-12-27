'use strict';
// index.html with the settings forms drawn into it, as markup. Those fields come from public/js/settings-catalog.js
// (SETTINGS_FORMS) and take the place of <template data-form="...">; a static check that reads the markup of a field reads this.
const fs = require('node:fs');
const path = require('node:path');

const escape = value => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/\n/g, '&#10;');
const element = tag => ({
  tagName: tag.toUpperCase(), attributes: {}, childNodes: [],
  setAttribute(name, value) { this.attributes[name] = String(value); },
  appendChild(node) { this.childNodes.push(node); return node; },
  append(...nodes) { this.childNodes.push(...nodes); },
  set id(value) { this.attributes.id = value; },
  set className(value) { this.attributes.class = value; },
  set value(value) { this.attributes.value = value; },
  set textContent(value) { this.childNodes = [value]; },
});
const serialize = node => {
  if (typeof node === 'string') return escape(node);
  const tag = node.tagName.toLowerCase();
  const open = `<${tag}${Object.entries(node.attributes).map(([name, value]) => ` ${name}="${escape(value)}"`).join('')}>`;
  return tag === 'input' ? open : `${open}${node.childNodes.map(serialize).join('')}</${tag}>`;
};

function drawnIndex(publicDir = path.join(__dirname, '../../ruyi-workbench/app/public')) {
  const zh = JSON.parse(fs.readFileSync(path.join(publicDir, 'locales', 'zh-CN.json'), 'utf8'));
  const { mountSettingsForms } = require(path.join(publicDir, 'js', 'settings-catalog.js'));
  const drawn = new Map();
  mountSettingsForms({
    t: key => zh[key] ?? `[${key}]`,
    doc: { createElement: element, querySelector: selector => ({ replaceWith: (...nodes) => drawn.set(/"(.+)"/.exec(selector)[1], nodes.map(serialize).join('\n')) }) },
  });
  return fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8').replace(/<template data-form="([\w-]+)"><\/template>/g, (place, id) => drawn.get(id) ?? place);
}

module.exports = { drawnIndex };
