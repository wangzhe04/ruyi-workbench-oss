'use strict';
// Every name in the page and in the server is declared somewhere (undeclared-names.js), and the tool notices one that is not.
const { test } = require('node:test'), assert = require('node:assert/strict'), { spawnSync } = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = path.resolve(__dirname, '../..'), app = path.join(root, 'ruyi-workbench/app'), SERVER = ['require', 'module', 'exports', '__dirname', '__filename'];
const ask = (at, ...names) => { const run = spawnSync(process.execPath, ['--expose-internals', path.join(root, 'dev-harness/undeclared-names.js'), at, ...names], { encoding: 'utf8', timeout: 120000, windowsHide: true }); return { code: run.status, said: run.stdout + run.stderr }; };

test('the page and the server use no name that nobody declares', () => {
  for (const [at, ...names] of [[path.join(app, 'public/js')], [path.join(app, 'public/app.js')], [path.join(app, 'server.js'), ...SERVER]]) { const { code, said } = ask(at, ...names); assert.equal(code, 0, said); assert.match(said, /undeclared: 0/); }
});

test('the tool finds a name that lives only inside of another function, and lets one behind typeof pass', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-names-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.js'), "export function make(el) { return el('p'); }\nfunction card() { return el('div'); }\nif (typeof wanted === 'function') wanted();\nexport default card;\n");
    const { code, said } = ask(dir); assert.equal(code, 1); assert.match(said, /a\.js:2 el /); assert.match(said, /undeclared: 1/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
