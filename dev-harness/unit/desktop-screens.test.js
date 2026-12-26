'use strict';
// Several screens, as the workbench sees them. The desktop component numbers the arrangement of the screens and clicks nothing with an old number; the workbench
// hands each thread's own number along (13by), because one component serves many threads. And its own screenshot says which screen it shows (12).
// The component's side is in mcp/ai-computer-control/tests/smoke_screens.py and smoke_screens_tools.py. No screen is read here and no program started.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.WCW_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-screens-'));
const { DesktopHandsHooks: hands, turnSettlers, buildDesktopScreenshotScript, screenshotPlaces } = require('../lib/server-internals')
  .loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'buildDesktopScreenshotScript', 'screenshotPlaces']);
const TOOLS = path.resolve(__dirname, '../../mcp/ai-computer-control/src/ai_computer_control/tools');

// What reached the component, and what it answered.
const sent = [];
const call = (toolName, input, answer, ctx = { sessionId: 'a' }, serverId = 'ai-computer-control') =>
  hands.around({ serverId, toolName }, input, ctx, async given => { sent.push(given); return answer; });
const last = () => sent.at(-1);

test('a click takes along the number of the arrangement that its own thread saw last', async () => {
  turnSettlers.set('a', {}); turnSettlers.set('b', {});
  await call('mouse_click', { x: 1, y: 2 }, { ok: true });
  assert.deepEqual(last(), { x: 1, y: 2 }, 'nothing was looked at yet, and an older component gives no numbers');
  await call('screenshot', {}, { ok: true, arrangement: 111111 });
  await call('screenshot', {}, { ok: true, arrangement: 222222 }, { sessionId: 'b' });
  const input = { x: 1, y: 2 };
  await call('mouse_click', input, { ok: true });
  assert.deepEqual(last(), { x: 1, y: 2, arrangement: 111111 }, 'another thread has looked since the screens changed, and that says nothing about this place');
  assert.deepEqual(input, { x: 1, y: 2 }, 'what the page shows of the call stays as the model wrote it');
  await call('act_and_verify', { action: { type: 'click', x: 1, y: 2 } }, { ok: true, arrangement: 222222 }, { sessionId: 'b' });
  assert.equal(last().arrangement, 222222);
  await call('mouse_click', { x: 1, y: 2, arrangement: 333333 }, { ok: true });
  assert.equal(last().arrangement, 333333, 'a number that the model gives itself stays');
  await call('type_text', { text: 'x' }, { ok: true });
  assert.deepEqual(last(), { text: 'x' }, 'typing has no place');
  await call('mouse_click', { x: 1 }, { ok: true }, { sessionId: 'a', runId: 'helper' });
  assert.deepEqual(last(), { x: 1 }, 'a helper has looked at nothing yet');
  await call('mouse_click', { x: 1 }, { ok: true }, { sessionId: 'a' }, 'another-server');
  assert.deepEqual(last(), { x: 1 }, 'another connector with a tool of the same name');
});

test('a refusal is no look; the next picture is one', async () => {
  await call('observe', {}, { ok: true, arrangement: 111111 });
  await call('mouse_click', { x: 1 }, { ok: false, arrangement_changed: true, arrangement: 444444 });
  await call('mouse_click', { x: 1 }, { ok: false, arrangement_changed: true, arrangement: 444444 });
  assert.equal(last().arrangement, 111111, 'the same old place is refused again');
  await call('ui_find', {}, { ok: true, arrangement: 444444 });
  await call('mouse_click', { x: 1 }, { ok: true });
  assert.equal(last().arrangement, 444444);
});

test('the steps of a batch take the number too, those of a recorded macro keep their own', async () => {
  await call('screenshot', {}, { ok: true, arrangement: 111111 });
  const actions = [{ tool: 'mouse_click', args: { x: 1 } }, { tool: 'press_key', args: { key: 'a' } }, { tool: 'scroll_at', arguments: { x: 1, amount: 2 } }, { tool: 'screenshot' }, null];
  await call('batch_actions', { actions, on_error: 'stop' }, { ok: false, results: [{ ok: true, result: { ok: true, arrangement: 555555 } }, { ok: false, result: { ok: false, arrangement: 666666 } }] });
  assert.deepEqual(last(), { on_error: 'stop', actions: [{ tool: 'mouse_click', args: { x: 1, arrangement: 111111 } }, actions[1], { tool: 'scroll_at', arguments: { x: 1, amount: 2, arrangement: 111111 } }, actions[3], null] });
  await call('macro_run', { steps: [{ tool: 'mouse_click', args: { x: 1 } }] }, { ok: true });
  assert.deepEqual(last(), { steps: [{ tool: 'mouse_click', args: { x: 1 } }] });
  await call('mouse_move', { x: 1 }, { ok: true });
  assert.equal(last().arrangement, 555555, 'a picture inside the batch was a look, a step that failed was none');
});

test('the workbench gives the number to exactly the tools of the component that take one', () => {
  const take = [];
  for (const file of fs.readdirSync(TOOLS).filter(name => name.endsWith('.py'))) {
    const text = fs.readFileSync(path.join(TOOLS, file), 'utf8');
    for (const [, name, args] of text.matchAll(/^@mcp\.tool\([^\n]*\)\r?\n(?:async )?def (\w+)\(([\s\S]*?)\) -> dict:/gm)) if (/\barrangement: int \| None = None\b/.test(args)) take.push(name);
  }
  const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13by-desktop-hands.js'), 'utf8');
  const gives = [...source.slice(source.indexOf('const PLACED = new Set(['), source.indexOf(']', source.indexOf('const PLACED = new Set(['))).matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
  assert.ok(gives.length >= 6);
  assert.deepEqual(gives.sort(), take.sort());
});

test('the own screenshot says which screen it shows, where that lies, and that there are others', () => {
  const monitors = [{ monitor: 0, x: 0, y: 0, width: 2560, height: 1440, primary: true }, { monitor: 1, x: -1920, y: 360, width: 1920, height: 1080, primary: false }];
  const line = said => `C:\\shot.png\r\nRUYI-SCREENS ${JSON.stringify(said)}\r\n`;
  const picture = { ok: true, path: 'C:\\shot.png', width: 1600, height: 900 };
  let r = screenshotPlaces({ ...picture, stdout: line({ shown: 0, x: 0, y: 0, width: 2560, height: 1440, monitors }) });
  assert.deepEqual([r.monitor, r.origin, r.scale, r.monitors.length, r.stdout], [0, { x: 0, y: 0 }, 0.625, 2, 'C:\\shot.png\r\n']);
  assert.match(r.note, /monitor 0 of 2/);
  r = screenshotPlaces({ ...picture, stdout: line({ shown: 1, x: -1920, y: 360, width: 1920, height: 1080, monitors }) });
  assert.deepEqual([r.monitor, r.origin], [1, { x: -1920, y: 360 }], 'a screen left of the main one has negative numbers');
  r = screenshotPlaces({ ...picture, stdout: line({ shown: 'all', x: -1920, y: 0, width: 4480, height: 1440, monitors }) });
  assert.deepEqual([r.monitor, r.origin, r.note], ['all', { x: -1920, y: 0 }, undefined]);
  r = screenshotPlaces({ ...picture, stdout: line({ shown: 0, x: 0, y: 0, width: 2560, height: 1440, monitors: monitors.slice(0, 1) }) });
  assert.deepEqual([r.monitor, r.monitors, r.note], [0, undefined, undefined], 'with one screen there is nothing to say');
  const old = { ...picture, stdout: 'C:\\shot.png\r\n' };
  assert.equal(screenshotPlaces(old), old, 'without the line the answer is what it was');
  assert.equal(screenshotPlaces({ ...old, stdout: 'x\nRUYI-SCREENS {broken}\n' }).stdout, 'x\n');
});

test('the script sees every screen in its own pixels before it asks for one', () => {
  const script = buildDesktopScreenshotScript("C:\\it's.png", '1');
  const at = text => { const i = script.indexOf(text); assert.notEqual(i, -1, text); return i; };
  assert.ok(at('::SetProcessDpiAwarenessContext([IntPtr](-4))') < at('::SetProcessDPIAware()') && at('::SetProcessDPIAware()') < at('Add-Type -AssemblyName System.Windows.Forms'));
  assert.ok(at("$want = '1'") < at('$bounds = $screens[$shown].Bounds') && at('$bounds = $screens[$shown].Bounds') < at('CopyFromScreen'));
  assert.match(buildDesktopScreenshotScript('C:\\a.png'), /\$want = ''/, 'without a choice it is the main screen, as before');
});
