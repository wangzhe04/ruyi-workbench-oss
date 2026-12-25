'use strict';
// The stop key lives in two programs: the desktop component (Python) holds it, the workbench offers it and stops the turns. They share the names of
// the keys, two files and the list of tools that act. Each side is tested on its own; here they are compared.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), os = require('os');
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

// What a command-line engine or a helper says it is doing is all the workbench has of its calls (13bw turnEvent).
test('a call of a command-line engine or of a helper is noted on the turn or the helper it belongs to', () => {
  process.env.WCW_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-hands-'));
  const { DesktopHandsHooks: hands, turnSettlers, activeAgentRuns } = loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'activeAgentRuns']);
  const NAME = 'mcp__ai-computer-control__', click = { type: 'tool_use', id: 'a', name: NAME + 'mouse_click', input: { x: 1 } };
  const turnAfter = events => { const turn = {}; turnSettlers.set('s', turn); for (const event of events) hands.turnEvent({ id: 's' }, event); turnSettlers.delete('s'); return turn; };
  const steps = { actions: [{ tool: 'mouse_click', args: { x: 1 } }] };
  assert.equal(turnAfter([click]).usedDesktop, true);
  assert.equal(turnAfter([{ type: 'tool_use', id: 'a', name: NAME + 'batch_actions', input: {} }, { type: 'tool_use_update', id: 'a', name: NAME + 'batch_actions', input: steps }]).usedDesktop, true, 'the steps come with the update');
  assert.equal(turnAfter([{ type: 'tool_use', id: 'a', name: 'KimiTool', input: {} }, { type: 'tool_use_update', id: 'a', name: NAME + 'mouse_click', input: { x: 1 } }]).usedDesktop, true, 'the name comes with the update');
  assert.equal(turnAfter([{ ...click, name: 'mcp__acc__mouse_click' }]).usedDesktop, true, 'the component under another name');
  assert.equal(turnAfter([{ ...click, name: 'mcp__acc__screenshot' }, { ...click, name: 'mcp__files__read_file' }]).usedDesktop, undefined);

  // the person took over during the call: the engine reads it in the answer, the workbench in the same one
  const answer = { type: 'tool_result', id: 'a', content: [{ type: 'text', text: JSON.stringify({ ok: false, stopped_by_person: true, person_took_over: true }) }] };
  assert.equal(turnAfter([click, answer]).desktopRefused, 'person_took_over');
  assert.equal(turnAfter([click, { ...answer, id: 'other' }]).desktopRefused, undefined, 'only the answer of a call of the component');

  // a helper: itself, and the turn only when the turn waits for it
  for (const background of [false, true]) {
    const turn = {}, live = { run: { background } };
    turnSettlers.set('s', turn); activeAgentRuns.set('r', live);
    hands.turnEvent({ id: 's' }, { ...click, subagentId: 'sub' }, 'r');
    assert.equal(live.usedDesktop, true);
    assert.equal(turn.usedDesktop === true, !background);
    if (background) { hands.turnEvent({ id: 's' }, { ...click, subagentId: 'sub', background: true }); assert.equal(turn.usedDesktop, undefined, 'its events pass the turn that started it too'); }
    turnSettlers.delete('s'); activeAgentRuns.delete('r');
  }
});

test('both sides read and write the same files', () => {
  const server = fs.readFileSync(path.join(APP, 'src/13bw-desktop-hands.js'), 'utf8');
  for (const text of ['hands-stopped.json', 'hands.json', 'kept', 'stop_key', 'pause_on_person', 'stopped_by_person', 'person_took_over', 'instead_of']) {
    assert.ok(python.includes(text), 'component: ' + text);
    assert.ok(server.includes(text), 'workbench: ' + text);
  }
});
