'use strict';
// Several screens, as the workbench sees them. The desktop component numbers the arrangement of the screens and clicks nothing with an old number; the workbench
// hands each thread's own number along (13by), because one component serves many threads. And its own screenshot says which screen it shows (12).
// The component's side is in mcp/ai-computer-control/tests/smoke_screens.py and smoke_screens_tools.py. No screen is read here: the script of
// the own screenshot runs with invented screens, and only up to where it has chosen one.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
process.env.WCW_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-screens-'));
const { DesktopHandsHooks: hands, turnSettlers, buildDesktopScreenshotScript, screenshotPlaces, toolCall } = require('../lib/server-internals')
  .loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'buildDesktopScreenshotScript', 'screenshotPlaces', 'toolCall']);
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
  for (const filler of [0, 1, -1, 99999, 1000000, '', 'latest', null]) {
    await call('mouse_click', { x: 1, y: 2, arrangement: filler }, { ok: true });
    assert.equal(last().arrangement, 111111, `a model that fills every field with ${JSON.stringify(filler)} has given none`);
  }
  assert.match(fs.readFileSync(path.join(TOOLS, '../utils/screens.py'), 'utf8'), /100000 <= number <= 999999/, 'the component draws the same line');
  for (const action of [{ type: 'click', x: 1, y: 2, arrangement: 333333 }, '{"type":"click","x":1,"y":2,"arrangement":333333}']) {
    await call('act_and_verify', { action }, { ok: true });
    assert.deepEqual(last(), { action }, 'one inside the action is that of the place, and none is put beside it');
  }
  await call('act_and_verify', { action: { type: 'click', x: 1, y: 2, arrangement: 0 } }, { ok: true });
  assert.equal(last().arrangement, 111111);
  await call('focus_window', { title: 'x' }, { ok: true });
  await call('mouse_click', { x: 1, y: 2 }, { ok: true });
  assert.equal(last().arrangement, 111111, 'a tool that shows nothing of the screens gives no number, and the place is as old as before');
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

test('steps that come as text are steps', async () => {
  const text = JSON.stringify([{ tool: 'mouse_click', args: { x: 1 } }]);
  await call('screenshot', {}, { ok: true, arrangement: 111111 }, { sessionId: 'text' });
  turnSettlers.set('text', {});
  await call('batch_actions', { actions: text }, { ok: true }, { sessionId: 'text' });
  assert.deepEqual(last(), { actions: [{ tool: 'mouse_click', args: { x: 1, arrangement: 111111 } }] });
  assert.equal(turnSettlers.get('text').usedDesktop, true, 'and the stop key stops the turn that sent them');
  await call('batch_actions', { actions: '[{"tool":"screenshot"}]' }, { ok: true }, { sessionId: 'text' });
  assert.deepEqual(last(), { actions: '[{"tool":"screenshot"}]' }, 'without a click they go as they came');
  await call('batch_actions', { actions: 'not a list' }, { ok: false }, { sessionId: 'text' });
  assert.deepEqual(last(), { actions: 'not a list' });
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
  const monitors = [{ x: 0, y: 0, width: 2560, height: 1440, primary: true }, { x: -1920, y: 360, width: 1920, height: 1080, primary: false }];
  const line = said => `C:\\shot.png\r\nRUYI-SCREENS ${JSON.stringify(said)}\r\n`;
  const picture = { ok: true, path: 'C:\\shot.png', width: 1600, height: 900 };
  let r = screenshotPlaces({ ...picture, stdout: line({ x: 0, y: 0, width: 2560, height: 1440, monitors }) });
  assert.deepEqual([r.origin, r.scale, r.monitors, r.stdout], [{ x: 0, y: 0 }, 0.625, monitors, 'C:\\shot.png\r\n']);
  assert.match(r.note, /one of 2 monitors, the one at 0,0\..*the point where you did it: monitor='x,y'/);
  assert.ok(!('monitor' in r) && !r.monitors.some(m => 'monitor' in m || 'index' in m), 'no numbers: those of the desktop component are other ones after a screen was plugged in');
  r = screenshotPlaces({ ...picture, stdout: line({ x: -1920, y: 360, width: 1920, height: 1080, monitors }) });
  assert.deepEqual(r.origin, { x: -1920, y: 360 }, 'a screen left of the main one has negative numbers');
  assert.match(r.note, /the one at -1920,360/);
  r = screenshotPlaces({ ...picture, stdout: line({ x: -1920, y: 0, width: 4480, height: 1440, monitors }) });
  assert.deepEqual([r.origin, r.note], [{ x: -1920, y: 0 }, undefined], 'all of them');
  r = screenshotPlaces({ ...picture, stdout: line({ x: 0, y: 0, width: 2560, height: 1440, monitors: monitors.slice(0, 1) }) });
  assert.deepEqual([r.monitors, r.note], [undefined, undefined], 'with one screen there is nothing to say');
  const old = { ...picture, stdout: 'C:\\shot.png\r\n' };
  assert.equal(screenshotPlaces(old), old, 'without the line the answer is what it was');
  assert.equal(screenshotPlaces({ ...old, stdout: 'x\nRUYI-SCREENS {broken}\n' }).stdout, 'x\n');
});

test('the script sees every screen in its own pixels before it asks for one', () => {
  const script = buildDesktopScreenshotScript("C:\\it's.png", '-1000,500');
  const at = text => { const i = script.indexOf(text); assert.notEqual(i, -1, text); return i; };
  assert.ok(at('::SetProcessDpiAwarenessContext([IntPtr](-4))') < at('::SetProcessDPIAware()') && at('::SetProcessDPIAware()') < at('Add-Type -AssemblyName System.Windows.Forms'));
  assert.ok(at("$want = '-1000,500'") < at('$bounds = $there') && at('$bounds = $there') < at('CopyFromScreen'));
  assert.match(buildDesktopScreenshotScript('C:\\a.png'), /\$want = ''/, 'without a choice it is the main screen, as before');
});

test('the script takes the screen that shows the place, wherever that screen lies', { skip: process.platform !== 'win32' }, () => {
  const rects = ['0, 0, 2560, 1440', '-1920, 360, 1920, 1080', '3000, -200, 1920, 1080'];
  const invented = rects.map((rect, i) => `[pscustomobject]@{ Primary = $${i === 0}; Bounds = [System.Drawing.Rectangle]::new(${rect}) }`).join(', ');
  const choose = (place, i) => {
    const script = buildDesktopScreenshotScript('C:\\never.png', place), from = script.indexOf('$want = '), to = script.indexOf('$bmp = New-Object');
    assert.ok(from > 0 && from < to);
    const part = script.slice(from, to).replace('[System.Windows.Forms.Screen]::AllScreens', '$screens').replace('[System.Windows.Forms.Screen]::PrimaryScreen', '$screens[0]')
      .replace('[System.Windows.Forms.SystemInformation]::VirtualScreen', "'the whole desktop'").replace('[Console]::Error.WriteLine', '[Console]::Out.WriteLine').replace('exit 1', 'return');
    assert.ok(!part.includes('System.Windows.Forms'), 'no real screen is read');
    return `& {\n${part}\n[Console]::Out.WriteLine('${i} ' + $bounds + ' of ' + $list.Count)\n}`;
  };
  const whole = buildDesktopScreenshotScript('C:\\never.png', '1,1').replaceAll("'", "''");
  const file = path.join(process.env.WCW_DATA_DIR, 'choose.ps1');
  fs.writeFileSync(file, '\ufeff' + ['Add-Type -AssemblyName System.Drawing', `$screens = @(${invented})`,
    ...['', 'all', '100,100', '-1,360', '-1920,1439', '3000,-200', '2559,1439', '2700,500', '0,-1'].map(choose),
    `$wrong = $null; [void][System.Management.Automation.Language.Parser]::ParseInput('${whole}', [ref]$null, [ref]$wrong)`, "[Console]::Out.WriteLine('errors in the whole script: ' + $wrong.Count)"].join('\n'));
  const said = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.equal(said.stderr, '');
  const [main, left, right] = rects.map(rect => { const [x, y, w, h] = rect.split(', '); return `{X=${x},Y=${y},Width=${w},Height=${h}} of 3`; });
  const none = place => `no monitor shows the point ${place}; there are 2560 x 1440 at 0,0; 1920 x 1080 at -1920,360; 1920 x 1080 at 3000,-200`;
  assert.deepEqual(said.stdout.trim().split(/\r?\n/), [`0 ${main}`, '1 the whole desktop of 3', `2 ${main}`, `3 ${left}`, `4 ${left}`, `5 ${right}`, `6 ${main}`,
    none('2700,500'), none('0,-1'), 'errors in the whole script: 0']);
});

test('the own screenshot takes a place, and says so to a model that gives the number of a screen', async () => {
  for (const monitor of ['1', 1, '0', '1,', '1,2,3', "0,0'; x", 'second']) {
    const r = await toolCall('desktop_screenshot', { monitor }, { config: {} });
    assert.equal(r.ok, false, String(monitor));
    if (typeof monitor === 'string') assert.equal(r.code, 'invalid_args');
  }
  const r = await toolCall('desktop_screenshot', { monitor: '1' }, { config: {} });
  assert.match(r.error, /'x,y'.*不认屏幕序号/);
});
