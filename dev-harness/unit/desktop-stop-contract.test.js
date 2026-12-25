'use strict';
// The stop key lives in two programs: the desktop component (Python) holds it, the workbench offers it and stops the turns. They share the names of
// the keys, two files and the list of tools that act. Each side is tested on its own; here they are compared.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { pathToFileURL } = require('url');
const { loadServerInternals } = require('../lib/server-internals');

const ROOT = path.resolve(__dirname, '../..'), APP = path.join(ROOT, 'ruyi-workbench/app');
const python = fs.readFileSync(path.join(ROOT, 'mcp/ai-computer-control/src/ai_computer_control/utils/hands.py'), 'utf8');
const { normalizeConfig } = require(path.join(APP, 'server.js'));
const cut = (from, to) => { const at = python.indexOf(from); assert.notEqual(at, -1, from); return python.slice(at, python.indexOf(to, at)); };
const names = [...cut('KEYS = {', '\n}').matchAll(/^ {4}"([^"]+)":/gm)].map(m => m[1]);

test('the settings offer exactly the keys that the component knows, and "off"', async () => {
  const { catalogFields } = await import(pathToFileURL(path.join(APP, 'public/js/settings-catalog.js')).href);
  const field = catalogFields().find(f => f.key === 'desktopStopKey');
  assert.deepEqual(field.options, [...names, 'off']);
  for (const key of field.options) assert.equal(normalizeConfig({ desktopStopKey: key }).config.desktopStopKey, key);
  const first = normalizeConfig(null).config.desktopStopKey;
  assert.equal(first, /^DEFAULT_KEY, SECOND_KEY = "([^"]+)"/m.exec(python)[1]);
  assert.equal(field.fallback, first);
  for (const wrong of ['ctrl-alt-del', '', null, 7]) assert.equal(normalizeConfig({ desktopStopKey: wrong }).config.desktopStopKey, first, 'a wrong value never means "no key"');
});

test('a tool that the component refuses after a stop is one that the workbench counts as acting, and the other way round', () => {
  const { ACC_DESKTOP_WRITE_TOOLS } = loadServerInternals(['ACC_DESKTOP_WRITE_TOOLS']);
  const acts = new Set([...cut('ACTS = frozenset({', '})').matchAll(/"([a-z_]+)"/g)].map(m => m[1]));
  // a batch is judged by its steps; a message to the person is no hand on the mouse
  const apart = ['batch_actions', 'macro_run', 'message_box', 'show_notification'];
  assert.deepEqual([...acts].sort(), [...ACC_DESKTOP_WRITE_TOOLS].filter(name => !apart.includes(name)).sort());
});

test('both sides read and write the same files', () => {
  const server = fs.readFileSync(path.join(APP, 'src/13bw-desktop-hands.js'), 'utf8');
  for (const text of ['hands-stopped.json', 'hands.json', 'kept', 'stop_key', 'pause_on_person', 'stopped_by_person', 'person_took_over', 'instead_of']) {
    assert.ok(python.includes(text), 'component: ' + text);
    assert.ok(server.includes(text), 'workbench: ' + text);
  }
});
