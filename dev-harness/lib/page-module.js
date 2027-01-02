'use strict';
// A module of the page (public/js) in a small world of its own, for tests that bring their own page and need a fresh module each
// time. (With one page for the whole file, lib/page-dom.js is simpler: it imports the module as the browser does.)
//
//   const load = pageModules({ document, window }, { './attachment-tray.js': { prepareProtectedImages } });
//   const { createChatStreamRuntime } = load('chat-stream-runtime.js');
//
// What a module imports is loaded into the same world, apart from what the second argument gives. So a test does not know how a
// module is written, nor what it imports.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { PUBLIC } = require('./page-dom');

const NAMES = /^import\s+\{([^}]*)\}\s+from\s+'(\.\/[^']+)';/gm, PASSED_ON = /^export\s+\{([^}]*)\}\s+from\s+'(\.\/[^']+)';/gm, RENAMED = /^export\s+\{([^}]*)\};/gm, OWN = /^export\s+(?=(?:async\s+)?(?:function\*?|const|let|class)\s+([\w$]+))/gm;
const pairs = list => list.split(',').map(one => one.trim()).filter(Boolean).map(one => one.split(/\s+as\s+/)).map(([from, to = from]) => [from, to]);
function pageModules(world, given = {}) {
  const context = vm.isContext(world) ? world : vm.createContext(world), known = new Map();
  return function load(name) {
    const file = './' + name.replace(/^\.\//, '');
    if (given[file]) return given[file];
    if (known.has(file)) return known.get(file);
    const out = {}, names = [], renamed = []; known.set(file, out);
    const source = fs.readFileSync(path.join(PUBLIC, 'js', file), 'utf8')
      .replace(NAMES, (_, list, from) => `const {${pairs(list).map(([a, b]) => `${a}: ${b}`).join(', ')}} = __load('${from}');`)
      .replace(PASSED_ON, (_, list, from) => pairs(list).map(([a, b]) => `__out.${b} = __load('${from}').${a};`).join(' '))
      .replace(RENAMED, (_, list) => { renamed.push(...pairs(list)); return ''; })
      .replace(OWN, (_, own) => { names.push(own); return ''; }).replaceAll('import.meta.url', () => JSON.stringify(pathToFileURL(path.join(PUBLIC, 'js', file)).href));
    if (/^(?:import|export)\b/m.test(source)) throw new Error('page-module: a kind of import or export that is not known here, in ' + name);
    vm.runInContext(`(function (__load, __out) { ${source}\n${[...names.map(own => [own, own]), ...renamed].map(([own, as]) => `__out.${as} = ${own};`).join('')} })`, context, { filename: name })(load, out);
    return out;
  };
}
module.exports = { pageModules };
