'use strict';
// What the person hands over to Ruyi (13by, 4.0): when they are asked, what is written for the component, and when it ends. The real functions, an
// invented data folder of the component and invented turns. No component runs here; its side is in mcp/ai-computer-control/tests/smoke_hand_over.py,
// smoke_whose_window.py and smoke_lent_screen.py.
require('../lib/self-isolate-home');
const { test, afterEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-share-')), at = name => path.join(DIR, name);
process.env.WCW_DATA_DIR = DIR;
// What the workbench reads beside everything else answers at once: while a reading hangs, and on a busy computer one may, status() does not look itself.
const aside = fs.promises.readFile;
fs.promises.readFile = async function (name, ...rest) { return path.basename(String(name)) === 'hands-stopped.json' ? fs.readFileSync(name, ...rest) : aside.call(this, name, ...rest); };
const api = require('../lib/server-internals').loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'activeAgentRuns', 'RUYI_EVENTS', 'normalizeConfig'], { withEval: true });
const { DesktopHandsHooks: hands, turnSettlers, activeAgentRuns } = api, APP = path.resolve(__dirname, '../../ruyi-workbench/app');
api.__eval('logEvent = () => {}');
api.__eval('requestSessionExecutionStop = () => ({ ok: true, stopped: true, alreadyRequested: true })');
const settings = more => { api.__eval('more => { lastGoodConfig = { desktopStopKey: "ctrl-alt-esc", desktopSharing: true, ...more }; }')(more); api.RUYI_EVENTS.emit('config.written', {}); };
// Simulate both the resolved entry and the live MCP instance that answered.
const component = api.__eval(`(knows = true, ask = () => {}) => {
  const entry = { id: DESKTOP_MCP_SERVER_ID }, answer = knows !== false ? { version: '4', stop_key: { sharing: false } } : { version: '3' };
  const client = { callTool: async () => { ask(); return answer; } };
  awaitDesktopMcpKnown = async () => {}; resolveExternalMcpServers = () => [entry]; getMcpClient = async () => client;
  reconcileMcpEntryFingerprint(entry); mcpClients.set(entry.id, client);
  DesktopHandsHooks.learnSharing?.(entry, client, knows === null ? null : answer);
}`);
component();
const page = []; api.RUYI_EVENTS.subscribe((name, row) => { if (name === 'desktop.hands') page.push(row); });
const read = name => { try { return JSON.parse(fs.readFileSync(at(name), 'utf8')); } catch { return null; } }, given = () => read('hands-given.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// Long, for a busy computer: one look at the files that took 0.2 s makes the next one come 4 s later (13by next()).
const until = async (what, ms = 15000) => { for (const end = performance.now() + ms; performance.now() < end; await sleep(5)) { const got = await what(); if (got) return got; } return null; };
async function click(body) {      // like the page: with the number of the question that is on it
  body = { n: hands.status().share?.ask?.n, ...body };
  let out; const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', headers: { 'content-type': 'application/json' } });
  api.__eval('take => { send = (res, answer) => take(answer); }')(answer => { out = answer; });
  assert.equal(await hands.handleApiRoutes(req, {}, '/api/desktop-hands/give'), true);
  const text = out.body ?? out.payload ?? out;
  return { status: out.status || out.statusCode || 200, ...(typeof text === 'string' || Buffer.isBuffer(text) ? JSON.parse(String(text)) : text) };
}
const call = (answer, tool = 'ui_step', sessionId = 's') => hands.around({ serverId: 'ai-computer-control', toolName: tool }, { x: 1 }, { sessionId }, async () => typeof answer === 'function' ? answer() : answer);
const WINDOW = { handle: 4711, pid: 40, born: 1010.25, title: 'Book1 - Excel', process: 'EXCEL.EXE' }, HELD = { ok: false, held_back: 'window', window: WINDOW, error: 'x' };
const turn = (id = 's') => { const owner = {}; turnSettlers.set(id, owner); return owner; };

afterEach(async () => { component(); settings(); await hands.resume(); await click({ what: 'back' }).catch(() => {}); turnSettlers.clear(); activeAgentRuns.clear(); settings(); await sleep(20); page.length = 0; });

test('the settings reach the component; as shipped both are off, and only true switches them on', async () => {
  assert.deepEqual(['desktopSharing', 'desktopPresenting'].map(key => api.normalizeConfig(null).config[key]), [false, false]);
  for (const wrong of ['true', 1, null, {}]) assert.equal(api.normalizeConfig({ desktopSharing: wrong, desktopPresenting: wrong }).config.desktopSharing, false);
  settings({ desktopPresenting: true });
  assert.ok(await until(() => read('hands.json')?.sharing === true && read('hands.json').presenting === true && read('hands.json').stop_key === 'ctrl-alt-esc'));
  settings({ desktopSharing: false });
  assert.ok(await until(() => read('hands.json')?.sharing === false && read('hands.json').presenting === false));
  assert.equal('by' in read('hands.json'), false, 'without the rules nobody has to live for them');
  settings();
  assert.ok(await until(() => read('hands.json').by === process.pid));
  assert.ok(Math.abs(read('hands.json').by_since - (Date.now() / 1000 - process.uptime())) <= 2, 'the rules hold while this program runs');
  // A turn that runs has the settings from its beginning. They do not come back into the file with its next call.
  settings({ desktopSharing: false }); turn(); await until(() => read('hands.json').sharing === false);
  await hands.around({ serverId: 'ai-computer-control', toolName: 'press_key' }, {}, { sessionId: 's', config: { desktopStopKey: 'pause', desktopSharing: true } }, async () => {
    assert.deepEqual([read('hands.json').sharing, read('hands.json').stop_key], [false, 'ctrl-alt-esc']); return { ok: true };
  });
  // The first step after the person has switched it on: the component knows it before the step.
  settings();
  await call(() => { assert.equal(read('hands.json').sharing, true); return { ok: true }; }, 'press_key');
  // In a new installation there is no folder yet.
  fs.rmSync(DIR, { recursive: true, force: true });
  await call(() => { assert.equal(read('hands.json').sharing, true); return { ok: true }; }, 'press_key');
});

test('a change of the settings reaches the page, also when somebody has read the state just before', async () => {
  settings(); page.length = 0;
  for (const on of [true, false]) {
    api.__eval('on => { lastGoodConfig = { ...lastGoodConfig, desktopPresenting: on }; }')(on);
    assert.equal(hands.status().share.presenting, on);      // the settings are in force before it is said that they are written, and any page may ask meanwhile
    api.RUYI_EVENTS.emit('config.written', {});
    assert.equal(page.at(-1)?.share.presenting, on);
  }
  const heard = page.length; api.RUYI_EVENTS.emit('config.written', {});
  assert.equal(page.length, heard, 'nothing new, nothing said');
});

test('a window: the person is asked, and only a click hands it over', async () => {
  settings(); turn();
  assert.equal((await call(HELD)).held_back, 'window', 'the model gets the answer as it is');
  const { n, ...ask } = hands.status().share.ask;
  assert.ok(n > 0);
  assert.deepEqual(ask, { what: 'window', sessionId: 's', window: { title: 'Book1 - Excel', process: 'EXCEL.EXE' } });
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
  await click({ what: 'no' }); await call({ ok: false, held_back: 'not_lent', window: WINDOW }, 'window_screenshot');
  assert.equal(hands.status().share.ask.what, 'window', 'a window beside the lent screen that it wants to see: the same question');
  for (const other of [{ ok: false, held_back: 'busy' }, { ok: false, held_back: 'look_first' }, { ok: false, held_back: 'window', window: null }, { ok: false, held_back: 'window', window: { handle: '1', pid: 2 } }]) {
    await click({ what: 'no' }); await call(other); assert.equal(hands.status().share.ask, null, JSON.stringify(other));
  }
});

test('the click means what is on the page', async () => {
  settings(); turn();
  await call(HELD); const seen = hands.status().share.ask;
  await call({ ...HELD, window: { ...WINDOW, handle: 9, title: 'Bank' } });
  assert.notEqual(hands.status().share.ask.n, seen.n);
  assert.equal((await click({ what: 'window', n: seen.n })).status, 409, 'another question has come meanwhile: the click was not meant for that');
  assert.equal((await click({ what: 'desktop' })).status, 409, 'the whole desktop was not what it asked for');
  assert.equal((await click({ what: 'window', n: undefined })).status, 409);
  assert.deepEqual([given()?.windows?.length || 0, given()?.desktop ?? null], [0, null]);
  await call({ ...HELD, window: { ...WINDOW, handle: 9, title: 'Bank' } });
  const n = hands.status().share.ask.n; await call({ ...HELD, window: { ...WINDOW, handle: 9, title: 'Bank' } });
  assert.equal(hands.status().share.ask.n, n, 'the same question again stays the same');
  await call({ ...HELD, window: { ...WINDOW, title: 'A\u202Etxt.exe\u0007 ' + 'x'.repeat(300), process: 'chrome.exe' } });
  const { title, process: program } = hands.status().share.ask.window;
  assert.deepEqual([/[\p{C}]/u.test(title), title.length <= 120, program], [false, true, 'chrome.exe'], 'a page cannot hide which program it is');

  // It cannot be written: the question stays, and the person hears of it.
  await call(HELD); fs.writeFileSync(at('hands-given.json'), '{}'); const name = path.join(DIR, 'hands-given.json');
  const rename = fs.promises.rename; fs.promises.rename = async (from, to) => { if (to === name) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return rename(from, to); };
  let failed; try { failed = await click({ what: 'window' }); } finally { fs.promises.rename = rename; }
  assert.equal(failed.status, 500); assert.equal(hands.status().share.ask.what, 'window'); assert.deepEqual(hands.status().share.windows, []);
  assert.equal((await click({ what: 'window' })).ok, true, 'the next click hands it over');
});

test('a window that the person has used again, or that is gone', async () => {
  settings(); turn(); hands.serve(); await sleep(50);
  await call(HELD); await click({ what: 'window' });
  await call({ ...HELD, window: { ...WINDOW, handle: 5, title: 'Notes' } }); await click({ what: 'window' });
  fs.writeFileSync(at('hands-back.json'), JSON.stringify({ windows: [null, { handle: 4711, pid: 40, at: 5 }, { handle: 5, pid: 41, at: Date.now() / 1000 + 1 }] }));
  await sleep(300); assert.equal(given().windows.length, 2, 'an old note, or one for another program, takes nothing back');
  fs.writeFileSync(at('hands-back.json'), JSON.stringify({ windows: [{ handle: 4711, pid: 40, at: Date.now() / 1000 + 1 }] }));
  assert.ok(await until(() => given().windows.length === 1), 'the component has noticed it: the page does not go on saying that Ruyi has it');
  assert.ok(await until(() => page.at(-1).share.windows.length === 1));      // it hears of it right after the file is written
  assert.deepEqual([page.at(-1).share.windows.map(one => one.title), given().windows[0].handle], [['Notes'], 5]);
});

test('two Ruyis with one folder', async () => {
  const other = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
  try {
    settings();
    const theirs = { desktop: { at: Date.now() / 1000, by: other.pid }, windows: [{ handle: 1, pid: 2, by: other.pid, at: Date.now() / 1000 }, { handle: 3, pid: 4, by: 2 ** 22 + 1, at: 1 }], screen: null, asked: [] };
    fs.writeFileSync(at('hands-given.json'), JSON.stringify(theirs));
    hands.serve(); await sleep(150);
    assert.deepEqual([given().desktop?.by, given().windows.map(one => one.handle)], [other.pid, [1]], 'what the other one was given stays; what is left of one that has ended goes');
    turn(); await call({ ok: true }, 'press_key'); turnSettlers.clear(); await sleep(250);
    assert.equal(given().desktop?.by, other.pid, 'nor does it end with a turn of ours');
    fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
    await sleep(300); assert.ok(hands.status().stopped, 'and a touch while the other one works is a stop');
  } finally { other.kill(); await new Promise(done => other.once('exit', done)); }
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
  assert.ok(await until(() => page.at(-1).share.desktop === false), 'and the page hears it, right after the file is written');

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
  settings(); turn();
  await call({ ok: false, held_back: 'desktop' }); await click({ what: 'desktop' }); await call({ ok: true }, 'press_key'); turnSettlers.clear();
  assert.ok(await until(() => given().desktop === null && page.at(-1).share.desktop === false)); page.length = 0;
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  hands.status();
  assert.ok(await until(() => !fs.existsSync(at('hands-stopped.json')) && !hands.status().stopped));
  assert.ok(page.every(row => !row.stopped), 'and the page shows nothing');
  turn(); await call({ ok: true }, 'press_key');
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  await sleep(200);
  assert.ok(hands.status().stopped, 'with a turn at work it is a stop');
  await hands.resume(); turnSettlers.clear(); page.length = 0; await sleep(20);
  settings({ desktopSharing: false });
  fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1 }));
  await sleep(200);
  assert.ok(hands.status().stopped, 'without sharing it is as before');
});

const TALK = { desktopSharing: false, newLook: true, liveTalk: true }, rule = () => { const row = read('hands.json'); return [row?.sharing === true, row?.sharing_watch === true, row?.by === process.pid]; };
test('with live talk the windows are the person\'s while a turn runs in which they have spoken, and at no other time', async () => {
  assert.equal(api.normalizeConfig(null).config.desktopSharingInTalk, true); assert.equal(api.normalizeConfig({ desktopSharingInTalk: false }).config.desktopSharingInTalk, false);
  settings(TALK); turn('typed'); assert.ok(await until(() => String(rule()) === 'false,true,true'), 'typed and scheduled work is not held up; the component only keeps an eye on the windows');
  assert.equal((await call({ ok: true }, 'ui_step', 'typed')).ok, true); assert.equal(hands.status().share.on, false);
  turn('a'); await hands.spoken('a'); assert.deepEqual(rule(), [true, true, true], 'it stands in the file before the first step');
  turn('b'); await hands.spoken('b'); turnSettlers.delete('a'); await sleep(700); assert.equal(rule()[0], true, 'two at once: until the last one has ended');
  // Helpers in the background: the one of this turn outlives it (one that begins later has the mark from 09); one of an earlier turn in the same thread has nothing to do with it.
  Object.assign(turn('h'), { turnSeqAtStart: 4 }); activeAgentRuns.set('mine', { run: { sessionId: 'h', turnSeq: 5 } }); activeAgentRuns.set('older', { run: { sessionId: 'h', turnSeq: 4 } });
  await hands.spoken('h'); turnSettlers.clear(); await sleep(700); assert.equal(rule()[0], true, 'a helper of that turn goes on'); assert.deepEqual([...activeAgentRuns.values()].map(live => live.spoken === true), [true, false]);
  activeAgentRuns.delete('mine'); assert.ok(await until(() => String(rule()) === 'false,true,true'), 'and then it is put back, whatever has ended them');
  turn('c'); await hands.spoken('c'); settings({ ...TALK, liveTalk: false }); assert.ok(await until(() => String(rule()) === 'false,false,false'), 'live talk switched off in the middle');
  for (const [more, want] of [[{ desktopSharingInTalk: false }, false], [{ newLook: false }, false], [{ liveTalk: false }, false], [{ liveTalk: false, desktopSharing: true }, true], [{ desktopSharing: true, desktopSharingInTalk: false }, true]]) {
    settings({ ...TALK, ...more }); await until(() => rule()[0] === want); assert.equal(rule()[0], want, JSON.stringify(more));
  }
  turnSettlers.clear(); settings({ ...TALK, desktopSharing: true }); assert.ok(await until(() => rule()[0]), 'whoever switched it on themselves has it always');
});

test('the first spoken words find out whether the component knows the rule, before they are handed on; and a file that could not be written is written later', async () => {
  settings(TALK); turn(); let asks = 0;
  component(null, () => { asks += 1; });
  const undo = api.__eval('((write) => () => { atomicWriteJson = write; })(atomicWriteJson)');
  try {
    await hands.spoken('s'); assert.deepEqual([asks, hands.denied(), rule()[0]], [1, [], true]);
    const fails = api.__eval(`count => { const write = atomicWriteJson; atomicWriteJson = async (file, ...rest) => { if (/hands\.json$/.test(file) && count.left-- > 0) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return write(file, ...rest); }; }`), count = { left: 2 };
    fails(count); turnSettlers.clear(); assert.ok(await until(() => count.left < 0 && rule()[0] === false, 5000), 'put back at the third try');
    // And a turn that begins before that does not go by the rule of the one that has just ended.
    turn('a'); await hands.spoken('a'); assert.equal(rule()[0], true); turnSettlers.clear(); turn('typed'); await hands.ready(); assert.equal(rule()[0], false);
  } finally { undo(); }
});

test('no answer to diagnostics holds the next step of a spoken turn', async () => {
  settings(TALK); turn(); component(null);
  api.__eval('getMcpClient = async () => null');
  await hands.spoken('s');
  const refused = await call({ ok: true });
  assert.equal(refused.ok, false); assert.ok(refused.error);
  assert.ok(hands.denied().includes('press_key')); assert.equal(hands.begin('s')?.held_back, 'desktop');
  const steps = [{ tool: 'message_box', args: { text: 'test' } }];
  const batch = await hands.around({ serverId: 'ai-computer-control', toolName: 'batch_actions' }, { actions: steps }, {}, async () => ({ ok: true }));
  assert.equal(batch.ok, false, 'the same rule covers a message inside a batch');
});

test('the first step waits for a failed rule change to be retried, even when sharing is being switched off', async () => {
  settings(); await hands.ready(); assert.equal(rule()[0], true);
  const undo = api.__eval('((write) => { atomicWriteJson = async () => { throw new Error("busy"); }; return () => { atomicWriteJson = write; }; })(atomicWriteJson)');
  try {
    settings({ desktopSharing: false }); await hands.apply();
    assert.ok(hands.denied().includes('press_key'));
    assert.equal(hands.begin('s')?.ok, false);
    const answer = await call({ ok: true }); assert.equal(answer.ok, false); assert.ok(answer.error);
  } finally { undo(); }
  assert.equal((await call({ ok: true })).ok, true); assert.equal(rule()[0], false);
});

test('settings that cannot be written do not take the desktop from a person who has none of the rules on', async () => {
  settings({ desktopSharing: false }); await hands.apply(); turn();
  const undo = api.__eval('((write) => { atomicWriteJson = async () => { throw Object.assign(new Error("read only"), { code: "EPERM" }); }; return () => { atomicWriteJson = write; }; })(atomicWriteJson)');
  try {
    settings({ desktopSharing: false, desktopStopKey: 'pause' }); await hands.apply();
    assert.equal((await call({ ok: true }, 'press_key')).ok, true, 'the other stop key is not known to the component, and that is all');
    assert.deepEqual([hands.denied(), hands.begin('s')], [[], null]);
    settings({ desktopPresenting: true, desktopSharing: false });
    assert.equal((await call(() => assert.fail('the component has not heard that the person presents'), 'press_key')).ok, false);
  } finally { undo(); }
});

test('the time at which this program was started is one number, however the clock moves', async () => {
  settings(); turn(); await hands.ready(); const clock = Date.now; let at = 0;
  try {
    for (const ms of [0, 400, 800, 1200, 1600, 2000]) {      // between the writing of the rule and the look at it: the clock was set, or only a rounding the other way
      await hands.ready(); at = ms; Date.now = () => clock() + at;
      assert.deepEqual(hands.denied(), [], `${ms} ms later`);
    }
  } finally { Date.now = clock; }
});

test('what was asked for during a spoken turn can still be given when the component has ended meanwhile', async () => {
  settings(TALK); const one = turn(); await hands.spoken('s'); await call(HELD); assert.equal(hands.status().share.ask?.what, 'window');
  one.spoken = false; turnSettlers.clear(); api.__eval('mcpClients.get(DESKTOP_MCP_SERVER_ID).dead = true');
  try {
    assert.equal(hands.status().share.ask?.what, 'window', 'the line stays'); assert.equal((await click({ what: 'window' })).status, 200);
    settings(TALK); await sleep(30); assert.equal(given().windows.length, 1, 'and another setting that is saved takes nothing back');
  } finally { component(); }
});

test('a Claude Code thread that runs keeps its desktop tools when the component of the workbench has ended and its rights are looked at again', async () => {
  settings(); await hands.ready(); api.__eval('LiveRightsHooks.readConfig = async () => lastGoodConfig');
  const rights = api.__eval('claudeHelperRights')({ config: api.__eval('lastGoodConfig'), parentSession: { id: 's' }, role: null, tier: 'exec', roleMode: '', given: 'bypass', off: [] });
  api.__eval(`(() => { const old = mcpClients.get(DESKTOP_MCP_SERVER_ID); old.dead = true; getMcpClient = async entry => { const next = { callTool: old.callTool }; mcpClients.set(entry.id, next); return next; }; })()`);
  assert.deepEqual((await rights.wanted()).off.filter(name => /__press_key$/.test(name)), []);
});

test('an older component was refused in a spoken turn: the line says so until it was read, also after the turn', async () => {
  settings(TALK); turn(); component(false); await hands.spoken('s'); assert.equal((await call({ ok: true })).held_back, 'old_component'); turnSettlers.clear();
  assert.equal(hands.status().share.ask?.what, 'old'); assert.equal((await click({ what: 'no' })).status, 200); assert.equal(hands.status().share.ask ?? null, null);
  settings(); turn(); await call({ ok: true }); assert.equal(hands.status().share.ask?.what, 'old'); component(); await call({ ok: true }); assert.equal(hands.status().share.ask ?? null, null, 'a newer one has come: nothing says so any more');
});

test('a permission refusal marks the owning turn before delivery and a spoken yes never approves', async () => {
  const log = [], undo = api.__eval(`log => {
    const was = [decideIntervention, DesktopHandsHooks.spoken, send];
    pendingPermissions.set('card', { sessionId: 'owner' }); send = () => true;
    DesktopHandsHooks.spoken = async id => { log.push(id); };
    decideIntervention = async row => { log.push(row.payload.action); return { status: 200 }; };
    return () => { [decideIntervention, DesktopHandsHooks.spoken, send] = was; pendingPermissions.delete('card'); };
  }`)(log);
  try {
    for (const [behavior, spoken, expected] of [['deny', true, ['owner', 'deny']], ['allow', true, []], ['deny', false, ['deny']], ['allow', false, ['allow']]]) {
      const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify({ requestId: 'card', sessionId: 'other', behavior, spoken }))]), { method: 'POST', headers: { 'content-type': 'application/json' } });
      await api.__eval('req => handleInterventionApiRoutes(req, {}, "/api/permission/decision")')(req);
      assert.deepEqual(log.splice(0), expected);
    }
  } finally { undo(); }
});

test('another turn takes the place of the one they were spoken into, while the rule is written: the words go to that one, and it counts as spoken', async () => {
  settings(TALK); turnSettlers.clear(); turn('s'); await until(() => rule()[0] === false); let free, held = false; const gate = new Promise(go => { free = go; });
  const undo = api.__eval('(gate, seen) => { const write = atomicWriteJson; atomicWriteJson = async (file, ...rest) => { if (/hands\\.json$/.test(file)) { seen(); await gate; } return write(file, ...rest); }; return () => { atomicWriteJson = write; }; }')(gate, () => { held = true; });
  try { const done = hands.spoken('s'); assert.ok(await until(() => held)); const next = turn('s'); free(); await done; assert.equal(next.spoken, true); assert.equal(rule()[0], true, 'and the rule holds before it gets them'); } finally { undo(); }
  turnSettlers.clear();
});

test('an answer to a question that was said counts as said, before the turn goes on with it', async () => {
  const log = [], undo = api.__eval(`log => { const was = [decideIntervention, stewardRelayChannelFor, DesktopHandsHooks.spoken]; decideIntervention = async () => { log.push('answered'); return { status: 200, body: { ok: true } }; };
    stewardRelayChannelFor = () => ({ channel: 'answer', questionId: 'q', questions: [{ question: 'which?' }] }); DesktopHandsHooks.spoken = async id => { log.push('spoken ' + id); };
    pendingQuestions.set('q', { sessionId: 'sess_a', questions: [{ question: 'which?' }] });
    return () => { [decideIntervention, stewardRelayChannelFor, DesktopHandsHooks.spoken] = was; pendingQuestions.delete('q'); }; }`)(log);
  try {
    for (const spoken of [undefined, true]) {
      const out = await api.__eval('spoken => stewardRelayDeliver({ sessionId: "sess_a", message: "the second", person: true, asked: ["q"], spoken })')(spoken); assert.equal(out.ok, true, JSON.stringify(out)); assert.deepEqual(log.splice(0), spoken ? ['spoken sess_a', 'answered'] : ['answered']);
      const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify({ sessionId: 'sess_a', questionId: 'q', answers: [{ question: 'which?', answer: ['x'] }], spoken }))]), { method: 'POST', headers: { 'content-type': 'application/json' } });
      await api.__eval('req => { send = () => true; return handleInterventionApiRoutes(req, {}, "/api/chat/answer"); }')(req).catch(error => assert.fail(error)); assert.deepEqual(log.splice(0), spoken ? ['spoken sess_a', 'answered'] : ['answered']);
    }
  } finally { undo(); }
  Object.assign(turn('sess_a'), { turnSeqAtStart: 6 }); const said = api.__eval('turnWasSpoken'), row = turnSeq => ({ id: 'sess_a', turnSeq, messages: [{ role: 'user', turnSeq }] }); assert.equal(said(row(7)), false);
  await hands.spoken('sess_a'); assert.deepEqual([said(row(6)), said(row(7)), said(row(8))], [false, true, false], 'and the buttons go by it, in this turn');
});

test('what the spoken turn has asked for can be given after it has ended, and holds for the next one', async () => {
  settings(TALK); turn(); await hands.spoken('s'); assert.equal((await call(HELD)).held_back, 'window'); assert.equal(hands.status().share.ask?.what, 'window');
  turnSettlers.clear(); assert.ok(await until(() => rule()[0] === false)); assert.equal(hands.status().share.ask?.what, 'window', 'the question stays on the page');
  const out = await click({ what: 'window' }); assert.equal(out.status, 200, JSON.stringify(out)); assert.equal(given().windows.length, 1);
  await sleep(700); assert.equal(given().windows.length, 1); assert.deepEqual([hands.status().share.on, hands.status().share.windows.length], [true, 1], 'the page says what Ruyi has');
  settings({ ...TALK, liveTalk: false }); assert.ok(await until(() => given().windows.length === 0), 'without live talk nothing is given any more');
});

test('an older desktop control cannot act during a spoken turn that requires sharing', async () => {
  settings(TALK); turn(); component(false); await hands.spoken('s');
  assert.equal((await call({ ok: true })).ok, false); assert.ok(hands.denied().includes('press_key'));
  assert.equal(hands.status().share.old, true); component(); assert.equal(hands.status().share.old, undefined);
  component(false); settings(); assert.equal((await call({ ok: true })).held_back, 'old_component');
});

test('a stop that was spoken stays, also right after the end of the work: only the button lifts it', async () => {
  const person = more => fs.writeFileSync(at('hands-stopped.json'), JSON.stringify({ why: 'person', key: '', at: Date.now() / 1000, pid: 1, ...more }));
  for (const word of ['spoken here', 'spoken to another Ruyi', 'spoken right after a touch']) {
    settings(); const one = turn();
    await call({ ok: false, held_back: 'desktop' }); await click({ what: 'desktop' }); await call({ ok: true }, 'press_key'); turnSettlers.delete('s');
    assert.ok(await until(() => given().desktop === null && page.at(-1).share.desktop === false)); page.length = 0;
    // The last turn has ended a moment ago: a touch of the mouse would allow itself again (the test above), the word does not.
    if (word === 'spoken right after a touch') { person(); hands.status(); }      // it is being allowed again by itself
    if (word !== 'spoken to another Ruyi') assert.equal((await hands.quiet()).letGo, true); else { person({ said: true }); hands.status(); }
    await sleep(300);
    assert.equal(hands.status().stopped?.said, true, word); assert.equal(read('hands-stopped.json')?.kept, true, 'and the component goes by the file');
    assert.ok(page.some(row => row.stopped?.said), 'the page shows the line with the button');
    // A touch of the mouse after the word does not lift it either.
    person(); await sleep(1200); assert.ok(hands.status().stopped, word + ', then the mouse was touched');
    turn(); assert.equal((await call(() => assert.fail('never reaches the component'), 'press_key')).stopped_by_person, true); assert.ok(one);
    await hands.resume(); assert.equal(hands.status().stopped, null); turnSettlers.clear(); await sleep(20);
  }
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
  await click({ what: 'back', part: 'screen' });
  assert.deepEqual([given().screen, hands.status().share.ask], [null, null], 'one click, and the line is gone');
  await call(offer, 'screenshot'); await click({ what: 'no' }); await call(offer, 'screenshot');
  assert.equal(hands.status().share.ask, null, '"no" holds for these screens');
  await call({ ...offer, screens_to_lend: { ...offer.screens_to_lend, arrangement: 654321 } }, 'screenshot');
  assert.equal(hands.status().share.ask.what, 'screen', 'other screens: asked again');
  // Something else is asked first, and the look was that of a command-line engine: the offer comes after it.
  await click({ what: 'no' }); await call(HELD);
  hands.turnEvent({ id: 's' }, { type: 'tool_use', id: '9', name: 'mcp__ai-computer-control__screenshot', input: {} });
  hands.turnEvent({ id: 's' }, { type: 'tool_result', id: '9', content: [{ type: 'text', text: JSON.stringify({ ...offer, screens_to_lend: { ...offer.screens_to_lend, arrangement: 777777 } }) }] });
  assert.equal(hands.status().share.ask.what, 'window'); await click({ what: 'no' });
  assert.equal(hands.status().share.ask?.what, 'screen');
  await click({ what: 'screen', screen: 'DEL41A8-1a2b' });
  assert.equal(hands.looks().held_back, 'not_lent', 'the picture of the workbench itself shows all screens');
  settings({ desktopSharing: false });
  assert.ok(await until(() => given().screen === null), 'switched off: the screen is the person\'s again'); assert.equal(hands.looks(), null);
});

test('what does not go through the component, what is off, and a new start', async () => {
  settings(); turn();
  assert.equal(hands.begin('s').held_back, 'desktop', 'the keys of the workbench itself cannot be told from those of the person');
  assert.equal(turnSettlers.get('s').desktopRefused, undefined);
  settings({ desktopSharing: false, desktopPresenting: true }); assert.equal(hands.begin('s').held_back, 'presenting');
  assert.equal(hands.shows().held_back, 'presenting', 'nor does the workbench open a document or a page');
  settings(); assert.equal(hands.shows(), null);
  settings({ desktopSharing: false }); await hands.apply(); assert.equal(hands.begin('s'), null);
  await call(HELD); assert.equal(hands.status().share.ask, undefined);
  settings(); await call(HELD); await click({ what: 'window' }); await call({ ok: false, held_back: 'desktop' }); await click({ what: 'desktop' });
  settings({ desktopSharing: false });
  assert.ok(await until(() => given().desktop === null && !given().windows.length), 'switched off: everything is taken back');
  fs.writeFileSync(at('hands-given.json'), JSON.stringify({ desktop: { at: 1 }, windows: [{ handle: 1, pid: 1 }], screen: { id: 'S', arrangement: 1 }, asked: [7] }));
  hands.serve();
  assert.ok(await until(() => given().desktop === null && !given().windows.length && given().screen?.id === 'S' && given().asked[0] === 7), 'a new start takes back what nobody remembers');
});

for (const [locale, advice] of [
  ['zh-CN', /告诉用户.*更新.*组件.*自行.*设置.*关闭/],
  ['en-US', /tell the user.*update.*component.*themselves.*settings/i],
]) test('old component explains the choices to the person via the model in ' + locale, async () => {
  settings({ locale }); turn(); component(false);
  const reply = await call(() => assert.fail('must not act'));
  assert.equal(reply.held_back, 'old_component');
  assert.match(reply.error, advice);
});

test('an older component does not know the rules: it does not act, instead of acting without asking', async () => {
  settings(); turn(); component(false);
  assert.equal((await call(() => assert.fail('never reaches the component'))).held_back, 'old_component');
  assert.equal(hands.status().share.ask.what, 'old');
  assert.equal((await call({ ok: true, arrangement: 123456 }, 'screenshot')).ok, true, 'looking is as before');
  assert.deepEqual(['press_key', 'message_box', 'launch_application', 'browser_open', 'screenshot'].map(name => hands.denied().includes(name)), [true, true, true, true, false], 'a command-line engine calls it by itself: it does not get these tools');
  const switched = config => api.__eval('claudeSwitchedOffTools')(config, true);
  assert.ok(switched(api.normalizeConfig(null).config).some(name => /__press_key$/.test(name)));
  await click({ what: 'no' });
  component(null); api.__eval('getMcpClient = async () => { throw new Error("no component"); }');
  assert.equal((await call(() => assert.fail('nobody knows whether it asks'))).held_back, 'old_component');
  component(false);
  assert.equal((await call(() => assert.fail('one from before 4.0'))).held_back, 'old_component');
  component(null);
  assert.equal((await call({ ok: true })).ok, true, 'it says that it knows them');
  assert.deepEqual(hands.denied(), []); assert.ok(!switched(api.normalizeConfig(null).config).some(name => /__press_key$/.test(name)));
  component(false); settings({ desktopSharing: false }); assert.equal((await call({ ok: true })).ok, true, 'without the rules it works as it always did'); assert.deepEqual(hands.denied(), []);
  settings({ desktopSharing: false, desktopPresenting: true });
  assert.deepEqual([(await call(null, 'message_box')).held_back, hands.status().share.ask?.what], ['old_component', 'old'], 'the same while the person presents');
});

test('the line on the page: what is asked goes before what Ruyi has', async () => {
  global.document ??= { getElementById: () => null, documentElement: {}, createElement: () => ({}), addEventListener() {} };
  global.localStorage ??= { getItem: () => null, setItem() {} }; global.window ??= global; global.location ??= { search: '', hash: '', href: 'http://x/' };
  const { shareLine } = await import(pathToFileURL(path.join(APP, 'public/js/desktop-hands.js')).href);
  const on = more => ({ on: true, presenting: false, desktop: false, windows: [], screen: null, ask: null, ...more });
  assert.equal(shareLine(null), null); assert.equal(shareLine(on()), null); assert.equal(shareLine(on({ screen: { id: 'S' } })), null, 'a lent screen alone is quiet');
  assert.deepEqual(shareLine(on({ desktop: true, ask: { what: 'window', n: 7, window: { title: 'A' } } })).buttons.map(b => b.body), [{ what: 'window', n: 7 }, { what: 'no', n: 7 }]);
  assert.ok(shareLine(on({ ask: { what: 'window', n: 1, window: { title: 'A', process: 'b.exe' } } })).text.length > 0);
  const source0 = fs.readFileSync(path.join(APP, 'public/js/desktop-hands.js'), 'utf8'); assert.match(source0, /\[one\.title, one\.process\]/, 'the title never hides the program');
  assert.deepEqual(shareLine(on({ ask: { what: 'lost', n: 3 } })).buttons.map(b => b.body), [{ what: 'back', part: 'screen' }]);
  assert.equal(shareLine({ on: false, presenting: true, ask: { what: 'old', n: 4 } }).buttons[0].body.n, 4);
  assert.deepEqual(shareLine(on({ ask: { what: 'screen', n: 8, screens: [{ id: 'S', width: 1, height: 2 }] } })).buttons.map(b => b.body), [{ what: 'screen', screen: 'S', n: 8 }, { what: 'no', n: 8 }]);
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
  for (const text of ['hands-given.json', 'hands-back.json', 'by_since', 'held_back', 'screens_to_lend', 'arrangement', 'sharing', 'presenting', 'desktop', 'windows', 'screen', 'handle', 'pid', 'born']) {
    assert.ok(python.includes(text), 'component: ' + text); assert.ok(server.includes(text), 'workbench: ' + text);
  }
  for (const why of ['window', 'desktop', 'screen', 'presenting']) assert.match(python, new RegExp(`^ {4}"${why}": `, 'm'), why);
});
