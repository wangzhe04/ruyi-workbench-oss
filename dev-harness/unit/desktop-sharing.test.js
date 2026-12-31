'use strict';
// What the person hands over to Ruyi (13by, 4.0): when they are asked, what is written for the component, and when it ends. The real functions, an
// invented data folder of the component and invented turns. No component runs here; its side is in mcp/ai-computer-control/tests/smoke_hand_over.py,
// smoke_whose_window.py and smoke_lent_screen.py.
require('../lib/self-isolate-home');
const { test, afterEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-share-')), at = name => path.join(DIR, name);
process.env.WCW_DATA_DIR = DIR;
const api = require('../lib/server-internals').loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'activeAgentRuns', 'RUYI_EVENTS', 'normalizeConfig'], { withEval: true });
const { DesktopHandsHooks: hands, turnSettlers, activeAgentRuns } = api, APP = path.resolve(__dirname, '../../ruyi-workbench/app');
api.__eval('logEvent = () => {}');
api.__eval('requestSessionExecutionStop = () => ({ ok: true, stopped: true, alreadyRequested: true })');
const settings = more => { api.__eval('more => { lastGoodConfig = { desktopStopKey: "ctrl-alt-esc", desktopSharing: true, ...more }; }')(more); api.RUYI_EVENTS.emit('config.written', {}); };
const page = []; api.RUYI_EVENTS.subscribe((name, row) => { if (name === 'desktop.hands') page.push(row); });
const read = name => { try { return JSON.parse(fs.readFileSync(at(name), 'utf8')); } catch { return null; } }, given = () => read('hands-given.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 3000) => { for (const end = performance.now() + ms; performance.now() < end; await sleep(5)) { const got = await what(); if (got) return got; } return null; };
async function click(body) {
  let out; const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', headers: { 'content-type': 'application/json' } });
  api.__eval('take => { send = (res, answer) => take(answer); }')(answer => { out = answer; });
  assert.equal(await hands.handleApiRoutes(req, {}, '/api/desktop-hands/give'), true);
  const text = out.body ?? out.payload ?? out;
  return { status: out.status || out.statusCode || 200, ...(typeof text === 'string' || Buffer.isBuffer(text) ? JSON.parse(String(text)) : text) };
}
const call = (answer, tool = 'ui_step', sessionId = 's') => hands.around({ serverId: 'ai-computer-control', toolName: tool }, { x: 1 }, { sessionId }, async () => typeof answer === 'function' ? answer() : answer);
const WINDOW = { handle: 4711, pid: 40, born: 1010.25, title: 'Book1 - Excel', process: 'EXCEL.EXE' }, HELD = { ok: false, held_back: 'window', window: WINDOW, error: 'x' };
const turn = (id = 's') => { const owner = {}; turnSettlers.set(id, owner); return owner; };

afterEach(async () => { await hands.resume(); await click({ what: 'back' }).catch(() => {}); turnSettlers.clear(); activeAgentRuns.clear(); settings(); await sleep(20); page.length = 0; });

test('the settings reach the component; as shipped both are off, and only true switches them on', async () => {
  assert.deepEqual(['desktopSharing', 'desktopPresenting'].map(key => api.normalizeConfig(null).config[key]), [false, false]);
  for (const wrong of ['true', 1, null, {}]) assert.equal(api.normalizeConfig({ desktopSharing: wrong, desktopPresenting: wrong }).config.desktopSharing, false);
  settings({ desktopPresenting: true });
  assert.ok(await until(() => read('hands.json')?.sharing === true && read('hands.json').presenting === true && read('hands.json').stop_key === 'ctrl-alt-esc'));
  settings({ desktopSharing: false });
  assert.ok(await until(() => read('hands.json')?.sharing === false && read('hands.json').presenting === false));
});

test('a window: the person is asked, and only a click hands it over', async () => {
  settings(); turn();
  assert.equal((await call(HELD)).held_back, 'window', 'the model gets the answer as it is');
  assert.deepEqual(hands.status().share.ask, { what: 'window', sessionId: 's', window: { title: 'Book1 - Excel', process: 'EXCEL.EXE' } });
  assert.equal(page.at(-1).share.ask.what, 'window', 'the page hears it at once');
  assert.equal(given()?.windows?.length || 0, 0, 'nothing is handed over by asking');
  assert.equal(turnSettlers.get('s').desktopRefused, undefined, 'and it is no stop');
  const out = await click({ what: 'window', window: { handle: 1, pid: 1, title: 'another one' } });
  assert.equal(out.ok, true);
  const [row, ...rest] = given().windows;
  assert.deepEqual([row.handle, row.pid, row.born, rest.length], [4711, 40, 1010.25, 0], 'the window that Ruyi was refused, whatever the page names');
  assert.ok(Math.abs(row.at - Date.now() / 1000) < 5);
  assert.deepEqual([out.share.ask, out.share.windows], [null, [{ title: 'Book1 - Excel', process: 'EXCEL.EXE' }]]);
  assert.equal((await click({ what: 'window' })).status, 409, 'a second click finds nothing to hand over');
  await call(HELD); await click({ what: 'window' });
  assert.equal(given().windows.length, 1, 'the same window again: once in the list');
  turnSettlers.clear(); await sleep(250);
  assert.equal(given().windows.length, 1, 'it stays when the turn is over');
  await click({ what: 'back', part: 'windows' });
  assert.deepEqual(given().windows, []);
  await call(HELD); await click({ what: 'no' });
  assert.equal(hands.status().share.ask, null);
  assert.deepEqual(given().windows, [], '"no" hands nothing over');
});

test('a call of a command-line engine asks as well, and so does the last step of a batch', async () => {
  settings(); turn();
  hands.turnEvent({ id: 's' }, { type: 'tool_use', id: '1', name: 'mcp__ai-computer-control__press_key', input: { key: 'a' } });
  hands.turnEvent({ id: 's' }, { type: 'tool_result', id: '1', content: [{ type: 'text', text: JSON.stringify({ ok: false, held_back: 'desktop', error: 'x' }) }] });
  assert.equal(hands.status().share.ask.what, 'desktop');
  await click({ what: 'no' });
  await hands.around({ serverId: 'ai-computer-control', toolName: 'batch_actions' }, { actions: [{ tool: 'press_key', args: { key: 'a' } }] }, { sessionId: 's' }, async () => ({ ok: false, held_back: 'window', window: WINDOW }));
  assert.equal(hands.status().share.ask.window.title, 'Book1 - Excel');
  for (const other of [{ ok: false, held_back: 'busy' }, { ok: false, held_back: 'look_first' }, { ok: false, held_back: 'window', window: null }, { ok: false, held_back: 'window', window: { handle: '1', pid: 2 } }]) {
    await click({ what: 'no' }); await call(other); assert.equal(hands.status().share.ask, null, JSON.stringify(other));
  }
});

test('the desktop: for one piece of work, and it ends with the turn that used it', async () => {
  settings(); turn();
  await call({ ok: false, held_back: 'desktop' });
  assert.equal((await click({ what: 'desktop' })).share.desktop, true);
  assert.ok(given().desktop.at > 0);
  turnSettlers.clear(); await sleep(250);
  assert.ok(given().desktop, 'the turn that asked is over: the next one is to use it');
  turn(); await call({ ok: true }, 'press_key'); await sleep(250);
  assert.ok(given().desktop, 'while it runs');
  turn('other');
  turnSettlers.delete('s');
  assert.ok(await until(() => given().desktop === null), 'over with that turn, whatever others do');
  assert.equal(page.at(-1).share.desktop, false);

  // a touch of the person: told to go on, the next turn has it again
  await call({ ok: false, held_back: 'desktop' }); await click({ what: 'desktop' });
  const first = given().desktop.at; turn(); await call({ ok: true }, 'press_key');
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  assert.ok(await until(() => hands.status().stopped)); turnSettlers.clear(); await sleep(250);
  assert.ok(given().desktop, 'stopped, but not taken back');
  await hands.resume();
  assert.ok(await until(() => given().desktop?.at > first));
  await sleep(250); assert.ok(given().desktop);

  // the stop key takes it back
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'key', key: 'Pause', at: Date.now() / 1000, pid: 1 }));
  assert.ok(await until(() => hands.status().stopped)); assert.ok(await until(() => given().desktop === null));
});

test('the person goes on with their own work right after the end: nothing has to be allowed again', async () => {
  settings(); turnSettlers.clear();
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  hands.status();
  assert.ok(await until(() => !fs.existsSync(at('hands-stopped.json')) && !hands.status().stopped));
  assert.ok(page.every(row => !row.stopped), 'and the page shows nothing');
  turn(); await call({ ok: true }, 'press_key');
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  await sleep(200);
  assert.ok(hands.status().stopped, 'with a turn at work it is a stop');
  await hands.resume();
  settings({ desktopSharing: false }); turnSettlers.clear();
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  await sleep(200);
  assert.ok(hands.status().stopped, 'without sharing it is as before');
});

test('a second screen: asked once for each arrangement', async () => {
  settings(); turn();
  const offer = { ok: true, arrangement: 123456, screens_to_lend: { arrangement: 123456, screens: [{ id: 'DEL41A8-1a2b', index: 1, width: 1920, height: 1080, x: -1920, y: 0 }] } };
  await call(offer, 'screenshot');
  assert.equal(hands.status().share.ask.screens[0].id, 'DEL41A8-1a2b');
  assert.equal((await click({ what: 'screen', screen: 'ANOTHER' })).status, 409);
  await click({ what: 'screen', screen: 'DEL41A8-1a2b' });
  assert.deepEqual([given().screen.id, given().screen.arrangement], ['DEL41A8-1a2b', 123456]);
  await call({ ok: false, held_back: 'screen' });
  assert.equal(hands.status().share.ask.what, 'lost', 'it was unplugged: said, with the way to take it back');
  await click({ what: 'back', part: 'screen' }); await click({ what: 'no' });
  assert.equal(given().screen, null);
  await call(offer, 'screenshot'); await click({ what: 'no' }); await call(offer, 'screenshot');
  assert.equal(hands.status().share.ask, null, '"no" holds for these screens');
  await call({ ...offer, screens_to_lend: { ...offer.screens_to_lend, arrangement: 654321 } }, 'screenshot');
  assert.equal(hands.status().share.ask.what, 'screen', 'other screens: asked again');
});

test('what does not go through the component, what is off, and a new start', async () => {
  settings(); turn();
  assert.equal(hands.begin('s').held_back, 'desktop', 'the keys of the workbench itself cannot be told from those of the person');
  assert.equal(turnSettlers.get('s').desktopRefused, undefined);
  settings({ desktopSharing: false, desktopPresenting: true }); assert.equal(hands.begin('s').held_back, 'presenting');
  settings({ desktopSharing: false }); assert.equal(hands.begin('s'), null);
  await call(HELD); assert.equal(hands.status().share.ask, undefined);
  settings(); await call(HELD); await click({ what: 'window' }); await call({ ok: false, held_back: 'desktop' }); await click({ what: 'desktop' });
  settings({ desktopSharing: false });
  assert.ok(await until(() => given().desktop === null && !given().windows.length), 'switched off: everything is taken back');
  fs.writeFileSync(at('hands-given.json'), JSON.stringify({ desktop: { at: 1 }, windows: [{ handle: 1, pid: 1 }], screen: { id: 'S', arrangement: 1 }, asked: [7] }));
  hands.serve();
  assert.ok(await until(() => given().desktop === null && !given().windows.length && given().screen?.id === 'S' && given().asked[0] === 7), 'a new start takes back what nobody remembers');
});

test('an older component does not know the rules: it does not act, instead of acting without asking', async () => {
  settings(); turn(); hands.knowsSharing = false;
  assert.equal((await call(() => assert.fail('never reaches the component'))).held_back, 'old_component');
  assert.equal(hands.status().share.ask.what, 'old');
  assert.equal((await call({ ok: true, arrangement: 123456 }, 'screenshot')).ok, true, 'looking is as before');
  settings({ desktopSharing: false }); assert.equal((await call({ ok: true })).ok, true, 'without the rules it works as it always did');
  hands.knowsSharing = true; settings(); assert.equal((await call({ ok: true })).ok, true);
  delete hands.knowsSharing;
});

test('the line on the page: what is asked goes before what Ruyi has', async () => {
  global.document ??= { getElementById: () => null, documentElement: {}, createElement: () => ({}), addEventListener() {} };
  global.localStorage ??= { getItem: () => null, setItem() {} }; global.window ??= global; global.location ??= { search: '', hash: '', href: 'http://x/' };
  const { shareLine } = await import(pathToFileURL(path.join(APP, 'public/js/desktop-hands.js')).href);
  const on = more => ({ on: true, presenting: false, desktop: false, windows: [], screen: null, ask: null, ...more });
  assert.equal(shareLine(null), null); assert.equal(shareLine(on()), null); assert.equal(shareLine(on({ screen: { id: 'S' } })), null, 'a lent screen alone is quiet');
  assert.deepEqual(shareLine(on({ desktop: true, ask: { what: 'window', window: { title: 'A' } } })).buttons.map(b => b.body), [{ what: 'window' }, { what: 'no' }]);
  assert.deepEqual(shareLine(on({ ask: { what: 'screen', screens: [{ id: 'S', width: 1, height: 2 }] } })).buttons.map(b => b.body), [{ what: 'screen', screen: 'S' }, { what: 'no' }]);
  assert.deepEqual(shareLine(on({ desktop: true })).buttons[0].body, { what: 'back', part: 'desktop' });
  assert.deepEqual(shareLine(on({ windows: [{ title: 'A' }] })).buttons[0].body, { what: 'back', part: 'windows' });
  assert.deepEqual(shareLine({ on: false, presenting: true }).buttons[0], { label: 'desktopShare.presented', body: { desktopPresenting: false }, path: '/api/config' });
  const zh = JSON.parse(fs.readFileSync(path.join(APP, 'public/locales/zh-CN.json'), 'utf8'));
  const source = fs.readFileSync(path.join(APP, 'public/js/desktop-hands.js'), 'utf8');
  for (const [, key] of source.matchAll(/'(desktopShare\.[a-zA-Z]+)'/g)) assert.ok(zh[key], key);
});

test('both sides mean the same: the reasons, the files and their fields', () => {
  const python = fs.readFileSync(path.resolve(__dirname, '../../mcp/ai-computer-control/src/ai_computer_control/utils/sharing.py'), 'utf8');
  const server = fs.readFileSync(path.join(APP, 'src/13by-desktop-hands.js'), 'utf8');
  for (const text of ['hands-given.json', 'held_back', 'screens_to_lend', 'arrangement', 'sharing', 'presenting', 'desktop', 'windows', 'screen', 'handle', 'pid', 'born']) {
    assert.ok(python.includes(text), 'component: ' + text); assert.ok(server.includes(text), 'workbench: ' + text);
  }
  for (const why of ['window', 'desktop', 'screen', 'presenting']) assert.match(python, new RegExp(`^ {4}"${why}": `, 'm'), why);
});
