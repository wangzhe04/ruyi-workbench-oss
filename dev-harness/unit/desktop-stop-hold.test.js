'use strict';
// What the workbench makes of a stop (13by): when it is one, how long it holds, whom it ends and when, and what a scheduled task keeps of it. The real
// functions, an invented data folder of the component, and invented turns. No component runs here; its side is in
// mcp/ai-computer-control/tests/smoke_stop_key_together.py, both together are in desktop-stop-key.e2e.js.
require('../lib/self-isolate-home');
const { test, afterEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-hands-')), FILE = path.join(DIR, 'hands-stopped.json'), CHOICE = path.join(DIR, 'hands.json');
process.env.WCW_DATA_DIR = DIR;
const api = require('../lib/server-internals').loadServerInternals(['DesktopHandsHooks', 'turnSettlers', 'activeAgentRuns', 'RUYI_EVENTS', 'SessionExecutionHooks',
  'readConfig', 'schedulerTurnOutcome', 'SCHEDULER_NOTICE_TEXT', 'ERROR_CLASSES', 'stewardFailureExplain'], { withEval: true });
const { DesktopHandsHooks: hands, turnSettlers, activeAgentRuns } = api;

const KEY = 'Ctrl+Alt+Esc', seconds = () => Date.now() / 1000, timeout = globalThis.setTimeout, sleep = ms => new Promise(resolve => timeout(resolve, ms));
const until = async (what, ms = 15000) => { for (const end = performance.now() + ms; performance.now() < end; await sleep(5)) { const got = what(); if (got) return got; } return null; };
const put = row => fs.writeFileSync(FILE, typeof row === 'string' ? row : JSON.stringify({ why: 'key', key: KEY, at: seconds(), ...row }));
const file = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; } };
const page = []; api.RUYI_EVENTS.subscribe((name, row) => { if (name === 'desktop.hands') page.push(row); });
// Which turns were stopped, and when; which components were ended.
const stops = [], ended = [];
api.__eval('stops => { requestSessionExecutionStop = id => { stops.push([id, performance.now()]); return { ok: true, stopped: true, alreadyRequested: true }; }; }')(stops);
api.__eval('logEvent = () => {}');     // the log needs a started server
api.__eval('ended => { invalidateMcpRuntime = id => { ended.push(id); }; }')(ended);

const COMPONENT = 'mcp__ai-computer-control__', click = (id = '1', name = COMPONENT + 'mouse_click') => ({ type: 'tool_use', id, name, input: { x: 1 } });
const said = (text, id = '1', more = {}) => ({ type: 'tool_result', id, content: [{ type: 'text', text: typeof text === 'string' ? text : JSON.stringify(text, null, 2) }], ...more });
const REFUSED = { ok: false, stopped_by_person: true, error: 'The person pressed the stop key.' }, TAKEN = { ...REFUSED, person_took_over: true };
const says = (...events) => { for (const event of events) hands.turnEvent({ id: 's' }, event); };
const turn = (id = 's') => { const owner = {}; turnSettlers.set(id, owner); return owner; };
const call = (answer, tool = 'mouse_click', serverId = 'ai-computer-control', sessionId = 's') => hands.around({ serverId, toolName: tool }, { x: 1 }, { sessionId }, async () => typeof answer === 'function' ? answer() : answer);
// One read of the file fails, as when a scanner has it.
const real = fs.readFileSync; let refusals = 0, refusing = FILE;
fs.readFileSync = function (name, ...rest) { if (refusals && String(name) === refusing) { refusals--; throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); } return real.call(this, name, ...rest); };

afterEach(async () => { refusals = 0; refusing = FILE; process.env.WCW_DATA_DIR = DIR; await hands.resume(); await sleep(110); turnSettlers.clear(); activeAgentRuns.clear(); page.length = stops.length = ended.length = 0; });

test('a turn counts as refused only by the answer of its call, and no longer when a later call goes through', async () => {
  put({ kept: true });
  const other = turn(); says(click('1', 'mcp__chrome-devtools__press_key'), said('Successfully pressed key: Enter'));
  assert.equal(other.desktopRefused, undefined, 'a tool of the same name in another connector has done its work');
  const older = turn(); says(click(), said({ ok: true }));
  assert.equal(older.desktopRefused, undefined, 'a component without a stop key has done its work too');
  const refused = turn(); says(click(), said(REFUSED));
  assert.equal(refused.desktopRefused, 'desktop_stopped');
  says(click('2'), said({ ok: false, error: 'no such window' }, '2'));
  assert.equal(refused.desktopRefused, 'desktop_stopped', 'a call that failed for another reason changes nothing');
  await hands.resume();
  says(click('3'), said({ ok: true }, '3'));
  assert.equal(refused.desktopRefused, undefined, 'allowed again, and done after all');

  // Another server that goes through says nothing about the one that refused.
  put({ kept: true }); const both = turn(); says(click('4'), said(REFUSED, '4'), click('5', 'mcp__chrome-devtools__press_key'), said('Successfully pressed key: Enter', '5'));
  assert.equal(both.desktopRefused, 'desktop_stopped', 'the click was not done');
  await hands.resume(); says(click('6'), said({ ok: true }, '6')); assert.equal(both.desktopRefused, undefined);
  put({ why: 'person', kept: true }); says(click('7', 'mcp__acc__mouse_click'), said(TAKEN, '7'), click('8'), said({ ok: true }, '8')); assert.equal(both.desktopRefused, 'person_took_over', 'the same the other way round');
  await hands.resume();

  // the same for the calls that Ruyi makes itself
  put({ kept: true }); const own = turn();
  assert.equal((await call(() => assert.fail('never reaches the component'))).stopped_by_person, true); assert.equal(own.desktopRefused, 'desktop_stopped');
  await hands.resume();
  await call({ ok: false, error: 'no such window' }); assert.equal(own.desktopRefused, 'desktop_stopped');
  await call({ ok: true }); assert.equal(own.desktopRefused, undefined);
  put({ kept: true }); assert.equal(hands.begin('s').stopped_by_person, true); assert.equal(own.desktopRefused, 'desktop_stopped', 'keyboard_send_keys');
  await hands.resume(); assert.equal(hands.begin('s'), null); assert.equal(own.desktopRefused, undefined);
});

test('the turns are stopped a moment after the press, when every component has let go, and before the model hears the answer', async () => {
  const owner = turn(), idle = {}; turnSettlers.set('other', idle);
  let pressed = 0;
  const answer = await call(() => { pressed = performance.now(); put({ pid: process.pid, created: 1 }); return REFUSED; });
  assert.equal(answer.stopped_by_person, true); assert.equal(owner.desktopRefused, 'desktop_stopped');
  assert.deepEqual(stops.map(row => row[0]), ['s'], 'the turn that used the desktop, and only that');
  const after = stops[0][1] - pressed; assert.ok(after >= 90 && after < 400, `after ${Math.round(after)} ms`);
  assert.ok(await until(() => file()?.kept), 'the stop is kept before the component can be gone');

  // Claude Code reported the click only after the stop was known: its turn is stopped all the same.
  await hands.resume(); turnSettlers.clear(); stops.length = 0;
  put({}); hands.status(); turn(); says(click());
  assert.ok(await until(() => stops.length)); assert.deepEqual(stops.map(row => row[0]), ['s']);
  // A takeover ends no turn.
  await hands.resume(); stops.length = 0; turn(); await call(() => { put({ why: 'person' }); return TAKEN; });
  await sleep(130); assert.equal(stops.length, 0);
});

test('the file cannot be written: the answer of the component is enough, and the button lets it go on', async () => {
  const owner = turn(); await call(REFUSED);     // its file never comes
  assert.equal(hands.status().stopped?.why, 'key'); assert.ok(page.some(row => row.stopped), 'the page shows the line with the button');
  assert.equal(owner.desktopRefused, 'desktop_stopped'); assert.deepEqual(stops.map(row => row[0]), ['s']);
  assert.ok(await until(() => file()?.kept), 'the workbench writes it');
  assert.equal((await hands.resume()).stopped, null); assert.deepEqual(ended, ['ai-computer-control'], 'a component that never saw the file does not see that it is gone: a new one is started');

  // The file comes after all, when the answer was already taken for the stop: that is the same press. A later one is another.
  const pressedAt = seconds(); turn(); await call(REFUSED); assert.ok(await until(() => stops.length && file()?.kept)); stops.length = 0;
  put({ at: pressedAt }); hands.status(); await sleep(150); assert.deepEqual(stops, [], 'its turns are not ended twice'); assert.ok(await until(() => file()?.kept));
  put({}); hands.status(); assert.ok(await until(() => stops.length)); await hands.resume(); stops.length = 0;

  process.env.WCW_DATA_DIR = path.join(DIR, 'full'); turn();      // nobody can write there
  says(click(), said(TAKEN)); assert.ok(await until(() => hands.status().stopped)); assert.equal(hands.status().stopped.why, 'person', 'the same for Claude Code');
  await sleep(150); assert.equal(hands.status().stopped?.why, 'person', 'it holds without a file');
  assert.equal((await call(() => assert.fail('refused'))).person_took_over, true);
  assert.equal((await hands.resume()).stopped, null); assert.equal(hands.status().stopped, null);

  // The person allows it while the answer of an older refusal is still on its way.
  process.env.WCW_DATA_DIR = DIR; put({});
  const late = hands.around({ serverId: 'ai-computer-control', toolName: 'mouse_click' }, {}, { sessionId: 'x' }, async () => { assert.fail('refused'); });
  assert.equal((await late).stopped_by_person, true); await hands.resume();
  const under = call(async () => { put({}); hands.status(); await hands.resume(); return REFUSED; }); await under;
  await sleep(60); assert.equal(hands.status().stopped, null, 'an old answer is no new press');
});

test('only a file that was read is a stop', async () => {
  turn(); await call({ ok: true });
  refusals = 1; assert.equal(hands.status().stopped, null); assert.equal(file(), null, 'nothing is written');
  put('{"why":"key","at"'); assert.equal(hands.status().stopped, null, 'half a file');
  put({ why: 'person' }); assert.equal(hands.status().stopped.why, 'person'); assert.ok(await until(() => file()?.kept));
  refusals = 1; assert.equal(hands.status().stopped.why, 'person', 'the last thing that was known holds'); assert.equal(stops.length, 0);
});

test('an old file counts only when the program that wrote it still runs', { skip: process.platform !== 'win32' && 'only Windows is asked when a program was started; the desktop component runs nowhere else' }, async () => {
  const days = 3 * 86400, born = seconds() - process.uptime(), seen = async () => { hands.status(); await sleep(50); return until(() => hands.status().stopped, 20000); };
  put({ at: seconds() - days, pid: 999999, created: 1 }); assert.equal(hands.status().stopped, null, 'it is gone');
  put({ at: seconds() + 3600, pid: 999999, created: 1 }); assert.equal(hands.status().stopped, null, 'gone, and the clock was set back');
  const began = performance.now(); put({ at: seconds() - days, pid: process.pid, created: Math.round(born * 100) / 100 }); assert.equal((await seen())?.why, 'key', 'it is the same program: the stop holds');
  const asked = performance.now() - began; await hands.resume();     // so long Windows takes to say when a program was started
  put({ at: seconds() - days, pid: process.pid, created: 1 });
  assert.equal(hands.status().stopped, null); await sleep(asked * 2 + 200); assert.equal(hands.status().stopped, null, 'its number belongs to another program now'); assert.equal(file().kept, undefined);
  put({ pid: 999999, created: 1 }); assert.equal(hands.status().stopped?.why, 'key', 'one that ended just after the press');
});

test('only the button ends a stop: a file that goes in another way comes back', async () => {
  put({}); hands.status(); const { at } = await until(() => file()?.kept && file());
  fs.rmSync(FILE);
  assert.equal(hands.status().stopped?.why, 'key'); const again = await until(file); assert.deepEqual([again.why, again.kept, again.at], ['key', true, at]);
  assert.equal(page.filter(row => row.stopped === null).length, 0, 'the line in the page stays');
  // The button of another Ruyi that uses the same component.
  fs.writeFileSync(CHOICE, JSON.stringify({ stop_key: 'pause', allowed: at })); fs.rmSync(FILE);
  assert.equal(hands.status().stopped, null); await sleep(50); assert.equal(file(), null); assert.equal(page.at(-1).stopped, null);
  // Our own button leaves the same word for the other one, beside the settings.
  put({ at: at + 1 }); hands.status(); await hands.resume();
  assert.deepEqual(JSON.parse(fs.readFileSync(CHOICE, 'utf8')), { stop_key: 'pause', allowed: at + 1 }); await sleep(1100); assert.equal(file(), null, 'and nobody writes it again');
});

test('the settings beside the mark survive a file that cannot be read for a moment', async () => {
  const at = seconds(), choice = () => JSON.parse(real(CHOICE, 'utf8')), MINE = { stop_key: 'pause', pause_on_person: true, lang: 'zh' };
  fs.writeFileSync(CHOICE, JSON.stringify(MINE)); put({ at, kept: true }); hands.status();
  refusing = CHOICE; refusals = 1; await hands.resume(); assert.deepEqual(choice(), { ...MINE, allowed: at });
  // It stays unreadable: then what the person chose is known here.
  await api.readConfig(); put({ at: at + 1, kept: true }); hands.status();
  refusals = 1e6; await hands.resume(); refusals = 0;
  assert.deepEqual(choice(), { stop_key: 'ctrl-alt-esc', pause_on_person: false, sharing: false, presenting: false, ...(choice().lang ? { lang: choice().lang } : {}), allowed: at + 1 });
  // Another Ruyi lifted it, and at this look nobody can read that: the stop is not written again.
  put({ at: at + 2, kept: true }); hands.status(); fs.writeFileSync(CHOICE, JSON.stringify({ ...MINE, allowed: at + 2 })); fs.rmSync(FILE);
  refusals = 1; assert.equal(hands.status().stopped?.why, 'key', 'as it was known'); await sleep(60); assert.equal(file(), null);
  assert.equal(hands.status().stopped, null, 'the next look can read it');
});

test('the disk takes nothing: the stop holds here, and nobody says that the component has let go', async () => {
  turn(); await call({ ok: true }); let free; const moved = fs.renameSync, undo = api.__eval('gate => { const write = atomicWriteJson; atomicWriteJson = async (...all) => { await gate; return write(...all); }; return () => { atomicWriteJson = write; }; }')(new Promise(go => { free = go; }));
  fs.renameSync = (from, to) => { if (to === FILE) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); moved(from, to); };
  try {
    const out = await hands.quiet(); assert.deepEqual([out.letGo, out.late], [false, true]); assert.equal(hands.status().stopped?.said, true); assert.equal(file(), null);
    assert.equal(page.at(-1).stopped.stopping, true);
  } finally { fs.renameSync = moved; free(); undo(); }
  assert.ok(await until(() => file()?.said && page.at(-1).stopped.stopping === false), 'the page hears when the disk takes it');
});

test('"stop" is said while an earlier stop is being lifted and the disk hangs: the new one stays', async () => {
  turn(); await call({ ok: true }); put({ why: 'person', kept: true }); assert.ok(hands.status().stopped); let free;
  const undo = api.__eval('gate => { const write = atomicWriteJson; atomicWriteJson = async (file, ...rest) => { if (/hands\\.json$/.test(file)) await gate; return write(file, ...rest); }; return () => { atomicWriteJson = write; }; }')(new Promise(go => { free = go; }));
  api.__eval('lastGoodConfig = { desktopStopKey: "ctrl-alt-esc" }');
  try { const lifting = hands.resume(), from = performance.now(); await hands.quiet(); assert.ok(performance.now() - from < 6000, 'and it does not wait for ever'); free(); await lifting; } finally { undo(); }
  await sleep(1000); assert.equal(hands.status().stopped?.said, true); assert.equal(file()?.said, true);
});

test('the same when the earlier one was said, too, or was the key, and when the file itself cannot be removed yet', async () => {
  for (const first of [{ why: 'person', said: true }, { why: 'key' }]) for (const hangs of ['hands.json', 'hands-stopped.json']) {
    const what = `${first.why}, ${hangs} hangs`, at = seconds() - 3; turnSettlers.clear(); turn(); await call({ ok: true }); put({ ...first, at, kept: true }); assert.ok(hands.status().stopped, what); let free;
    const gate = new Promise(go => { free = go; }), remove = fs.promises.rm, undo = hangs === 'hands.json' ? api.__eval('gate => { const write = atomicWriteJson; atomicWriteJson = async (file, ...rest) => { if (/hands\\.json$/.test(file)) await gate; return write(file, ...rest); }; return () => { atomicWriteJson = write; }; }')(gate) : () => { fs.promises.rm = remove; };
    if (hangs !== 'hands.json') fs.promises.rm = async (file, ...rest) => { if (file === FILE) await gate; return remove(file, ...rest); };
    api.__eval('lastGoodConfig = { desktopStopKey: "ctrl-alt-esc" }');
    try { const lifting = hands.resume(); await sleep(50); const out = await hands.quiet(); assert.ok(out.letGo || out.late, what); free(); const end = await lifting; assert.ok(end.stopped, 'the button was for the one before: ' + what); } finally { free(); undo(); }
    turnSettlers.clear(); turn(); assert.equal((await call(() => assert.fail('never reaches the component'))).stopped_by_person, true, what);
    await sleep(700); assert.deepEqual([hands.status().stopped?.said, file()?.said, file()?.at > at], [true, true, true], what); await hands.resume(); assert.equal(file(), null, what);
  }
});

test('a second press that is seen before the end of the first one counts as a press', async () => {
  const at = seconds(); put({ at, kept: true }); hands.status(); await sleep(120); turn().usedDesktop = true; stops.length = 0;
  fs.writeFileSync(CHOICE, JSON.stringify({ allowed: at })); put({ at: at + 5 }); hands.status();     // lifted elsewhere, pressed again, one look
  assert.ok(await until(() => stops.length), 'its turns are stopped'); assert.ok(await until(() => file()?.kept)); assert.equal(file().at, at + 5);
  fs.rmSync(FILE); assert.equal(hands.status().stopped?.why, 'key', 'the mark of the first one does not lift the second'); assert.ok(await until(file));
  // The same without a mark: the file was deleted by something else, and the person pressed again within a second.
  stops.length = 0; put({ at: at + 9 }); hands.status(); assert.ok(await until(() => stops.length)); assert.ok(await until(() => file()?.kept && file().at === at + 9));
});

test('the key is pressed after a takeover, and a scanner has the file of that in use: the turns end at once, and the file follows', async () => {
  const BESIDE = path.join(DIR, 'hands-stopped-key.json'), beside = row => fs.writeFileSync(BESIDE, JSON.stringify({ why: 'key', key: KEY, at: seconds(), pid: process.pid, ...row }));
  const rename = fs.promises.rename, readFile = fs.promises.readFile; let held = false, unreadable = false;
  const inUse = () => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  fs.promises.rename = async (from, to) => { if (held && String(to) === FILE) throw inUse(); return rename.call(fs.promises, from, to); };
  fs.promises.readFile = async (name, ...rest) => { if (unreadable && String(name) === FILE) throw inUse(); return readFile.call(fs.promises, name, ...rest); };
  try {
    for (const nobodyReads of [false, true]) {
      put({ why: 'person', kept: true, at: seconds() - 1 }); hands.status(); turn(); says(click());
      await sleep(1000); assert.deepEqual([hands.status().stopped.why, stops.length], ['person', 0], 'a takeover ends no turn');
      held = true; unreadable = nobodyReads; const at = performance.now(); beside();
      assert.ok(await until(() => stops.length, 3000), 'the turn is ended'); assert.ok(performance.now() - at < 2000, Math.round(performance.now() - at) + ' ms');
      assert.equal(page.at(-1).stopped.why, 'key', 'and the page says that it was the key'); assert.equal(file().why, 'person', 'although the file does not say so yet');
      held = unreadable = false; refusals = 0;
      assert.ok(await until(() => file()?.why === 'key' && file().kept, 4000), 'the file says it as soon as it can');
      await hands.resume(); assert.deepEqual([hands.status().stopped, fs.existsSync(FILE), fs.existsSync(BESIDE)], [null, false, false], 'the button takes both away');
      await sleep(110); turnSettlers.clear(); stops.length = 0;
    }
    // What is left over from an earlier stop says nothing: not to a later takeover, and not without a stop.
    beside({ at: seconds() - 60 }); put({ why: 'person', kept: true }); hands.status(); turn(); says(click()); await sleep(1600);
    assert.deepEqual([hands.status().stopped.why, stops.length], ['person', 0]); await hands.resume();
    beside(); hands.status(); await sleep(1600); assert.deepEqual([hands.status().stopped, stops.length], [null, 0]);
    // Allowed a moment ago, and the file beside could not be deleted: also while nobody can read the other one.
    const at = seconds(); beside({ at }); fs.writeFileSync(CHOICE, JSON.stringify({ allowed: at })); put({ why: 'person', at: at - 1 }); unreadable = true; refusals = 1e9;
    turn(); says(click()); await sleep(1600); assert.deepEqual([hands.status().stopped, stops.length], [null, 0], 'it does not stop anything again');
    unreadable = false; refusals = 0; fs.rmSync(FILE, { force: true });
  } finally { fs.promises.rename = rename; fs.promises.readFile = readFile; fs.rmSync(BESIDE, { force: true }); }
});

test('a spoken stop holds locally before any wait, without a synchronous write or rename', async () => {
  turn(); await call({ ok: true }); page.length = 0;
  const moved = fs.renameSync, write = fs.writeFileSync, sync = [];
  fs.renameSync = (from, to) => { if (to === FILE) sync.push(to); return moved(from, to); };
  fs.writeFileSync = (name, ...rest) => { if (String(name).startsWith(FILE)) sync.push(name); return write(name, ...rest); };
  try {
    const word = hands.quiet(), immediate = page.at(-1)?.stopped?.said;
    assert.equal((await word).letGo, true);
    assert.deepEqual([immediate, sync], [true, []]);
  } finally { fs.renameSync = moved; fs.writeFileSync = write; }
  assert.ok(await until(() => file()?.kept && file().said));
  assert.deepEqual(fs.readdirSync(DIR).filter(name => name.endsWith('.said')), []);
});

test('a disk without links takes a spoken stop all the same', async () => {
  turn(); await call({ ok: true }); const fsp = require('node:fs/promises'), link = fsp.link;      // exFAT, some network folders
  fsp.link = async () => { throw Object.assign(new Error('EISDIR: illegal operation on a directory, link'), { code: 'EISDIR' }); };
  try { assert.equal((await hands.quiet()).letGo, true); assert.deepEqual([file()?.why, file()?.said], ['person', true]); } finally { fsp.link = link; }
});

test('a stop key pressed while the spoken stop is being written wins', async () => {
  turn().usedDesktop = true;
  const gate = Promise.withResolvers(), undo = api.__eval('gate => { const write = atomicWriteJson; atomicWriteJson = async (...all) => { await gate; return write(...all); }; return () => { atomicWriteJson = write; }; }')(gate.promise);
  try {
    const word = hands.quiet(); await sleep(25); put({ at: seconds() + 1 });
    assert.ok(await until(() => stops.length, 1800), 'the key stops the turn even while the write is held');
    gate.resolve(); await word;
    assert.ok(await until(() => file()?.kept && file().why === 'key' && stops.length, 2000));
    assert.equal(hands.status().stopped.why, 'key');
  } finally { gate.resolve(); undo(); }
});

test('"stop" is said before the first step: that step is not taken, and nothing is shown until then', async () => {
  const clock = performance.now; let ahead = 0; performance.now = () => clock.call(performance) + ahead;
  const quietly = () => { ahead += 31000; };      // the desktop was last used more than half a minute ago
  try {
    quietly(); turn(); assert.equal((await hands.quiet()).letGo, false); assert.equal(hands.status().stopped, null); assert.equal(file(), null, 'the model still thinks: nothing to let go of');
    assert.equal((await call(() => assert.fail('never reaches the component'))).stopped_by_person, true);
    assert.equal(hands.status().stopped.said, true); assert.ok(await until(() => file()?.kept && file().said));
    await hands.resume(); assert.equal((await call({ ok: true })).ok, true, 'after the button it is over');

    // A command-line engine calls the component itself: the file is there at once.
    quietly(); turnSettlers.clear(); turn(); await hands.quiet(); says(click()); assert.equal(hands.status().stopped?.said, true); assert.ok(await until(file));
    // keyboard_send_keys of our own
    await hands.resume(); quietly(); turnSettlers.clear(); turn(); await hands.quiet(); assert.equal(hands.begin('s').stopped_by_person, true);

    // Not the next turn, not after two minutes, not reading the screen, and not when nothing was at work.
    await hands.resume(); quietly(); turnSettlers.clear(); turn(); await hands.quiet(); turnSettlers.clear(); turn(); assert.equal((await call({ ok: true })).ok, true, 'a turn that began after the word');
    quietly(); turnSettlers.clear(); turn(); await hands.quiet(); ahead += 121000; assert.equal((await call({ ok: true })).ok, true, 'long ago');
    quietly(); turnSettlers.clear(); turn(); await hands.quiet(); assert.equal((await call({ ok: true }, 'screenshot')).ok, true, 'looking is allowed'); assert.equal(hands.status().stopped, null);
    assert.equal((await call(() => assert.fail('never reaches the component'))).stopped_by_person, true, 'and the word still holds for the first step');

    // The button ends every word that was said before it. One thread heard it before its first step, another was stopped at once, and the person lets Ruyi go on.
    await hands.resume(); quietly(); turnSettlers.clear(); turn('early'); await hands.quiet(); turn('s'); await call({ ok: true }); assert.equal((await hands.quiet()).letGo, true);
    await hands.resume(); assert.equal((await call({ ok: true }, 'mouse_click', 'ai-computer-control', 'early')).ok, true, 'nor does it come back from the thread that had not begun');
    // The page says it once more when the thread has taken the sentence before the word. Was the button pressed in between, it is over.
    quietly(); turnSettlers.clear(); const first = await hands.quiet(); turn(); await hands.quiet(first.lifts); assert.equal((await call(() => assert.fail('never reaches the component'))).stopped_by_person, true, 'the turn that began after the word');
    const second = await hands.quiet(); await hands.resume(); turnSettlers.clear(); turn(); assert.equal((await hands.quiet(second.lifts)).letGo, false); assert.equal((await call({ ok: true })).ok, true, 'after the button');
    // Said while the steward still looks for somebody to do it: it is meant for the turn that he starts afterwards, too, and not for what he does after the next sentence.
    const does = (answer, id) => call(answer, 'mouse_click', 'ai-computer-control', id);
    quietly(); turnSettlers.clear(); turn('steward'); await hands.quiet(); turn('t1'); hands.follows('t1', 'steward');
    assert.equal((await does(() => assert.fail('the first step is not taken'), 't1')).stopped_by_person, true); assert.equal(hands.status().stopped.said, true);
    // A helper in the background that begins after the word: said to its turn is said to it.
    await hands.resume(); quietly(); turnSettlers.clear(); turn().turnSeqAtStart = 3; await hands.quiet(); const live = { run: { sessionId: 's', background: true, turnSeq: 4 } }, old = { run: { sessionId: 's', background: true, turnSeq: 3 } }; hands.joins(live); hands.joins(old);
    activeAgentRuns.set('old', old); assert.equal((await hands.around({ serverId: 'ai-computer-control', toolName: 'mouse_click' }, {}, { sessionId: 's', runId: 'old', config: {} }, async () => ({ ok: true }))).ok, true, 'one of an earlier turn that is taken up again has not'); activeAgentRuns.clear(); quietly(); activeAgentRuns.set('later', live);
    assert.equal((await hands.around({ serverId: 'ai-computer-control', toolName: 'mouse_click' }, {}, { sessionId: 's', runId: 'later', config: {} }, async () => assert.fail('never reaches the component'))).stopped_by_person, true); activeAgentRuns.delete('later');
    await hands.resume(); quietly(); turnSettlers.clear(); turn('steward'); await hands.quiet(); turn('steward'); turn('t2'); hands.follows('t2', 'steward'); assert.equal((await does({ ok: true }, 't2')).ok, true);
  } finally { performance.now = clock; }
});

test('a scheduled task: stopped by the key while it ran is no failure, and the person looks first', () => {
  const halted = { ok: true, turnSeq: 1, result: { ok: false, aborted: true } }, seen = options => { const { outcome, error, patch } = api.schedulerTurnOutcome(halted, options); return [outcome, error, patch.errorClass, patch.aborted]; };
  assert.deepEqual(seen({ stoppedByKey: true }), ['needs_you', 'desktop_stopped', 'desktop_stopped', true]);
  const well = options => { const { outcome, error, patch } = api.schedulerTurnOutcome({ ok: true, turnSeq: 1, result: { ok: true } }, options); return [outcome, error, patch.ok]; };
  assert.deepEqual(well({ stoppedByKey: true }), ['succeeded', '', true], 'the key came when the turn had ended well and was being saved');
  assert.deepEqual(well({ stoppedByKey: true, desktopRefused: 'person_took_over' }), ['needs_you', 'person_took_over', false], 'what it had been refused before still counts');
  assert.equal(seen({})[0], 'failed', 'the Stop button of the page: as before');
  assert.equal(seen({ desktopRefused: 'desktop_stopped' })[0], 'failed', 'refused once, then stopped in the page');
  // The end of a turn hands over what stopped it.
  const got = []; for (const owner of [{ stopReason: 'stop_key' }, { stopReason: 'stopped', desktopRefused: 'person_took_over' }, {}]) {
    api.SessionExecutionHooks.turnOutcome({ session: { id: 'sess_x', turnSeq: 2 }, owner, body: { schedulerOutcome: row => { got.push([row.desktopRefused, row.stoppedByKey]); return null; } }, source: 'scheduler', result: { ok: false, aborted: true }, stillOwned: true });
  }
  assert.deepEqual(got, [[undefined, true], ['person_took_over', false], [undefined, false]]);

  for (const reason of ['desktop_stopped', 'person_took_over']) {
    const notice = api.SCHEDULER_NOTICE_TEXT.needs_you('日报', reason), explained = api.stewardFailureExplain(reason);
    assert.match(notice, /先打开线程看它做到了哪里/); assert.doesNotMatch(notice, /批准/);
    assert.ok(api.ERROR_CLASSES[reason].zh && /先打开线程/.test(explained) && /不要直接重跑/.test(explained), explained);
  }
});

// A server of its own that has just begun, with a folder of its own. Nobody has used the desktop, so it looks at the file only now and then. The time of these
// tests is moved by hand, ten milliseconds after the other, and how busy the computer is does not matter. What a reading of the file aside says is what was there
// when it began. `reads.how` is asked at each one: so many milliseconds it takes, or HANGS until free(), or it fails. A reading for which the whole program stands
// still takes as long by the real clock, 1.5 s at most.
const HANGS = Infinity, FOLDER = "String(process.env.WCW_DATA_DIR || '').trim()", servers = [], before = fs.readFileSync, aside = fs.promises.readFile;
let clock = 0, tick = null;
function server() {
  const dir = fs.mkdtempSync(path.join(DIR, 'late-')), stop = path.join(dir, 'hands-stopped.json'), heard = [], reads = { stop, other: path.join(dir, 'hands-stopped-key.json'), otherHangs: false, aside: [], still: 0, open: 0, most: 0, held: [], how: null };
  const { __eval, DesktopHandsHooks, RUYI_EVENTS } = require('../lib/server-internals').loadServerInternals(['DesktopHandsHooks', 'RUYI_EVENTS'],
    { withEval: true, transform: source => { assert.equal(source.split(FOLDER).length, 2); return source.replace(FOLDER, JSON.stringify(dir)); } });
  __eval('logEvent = () => {}');
  RUYI_EVENTS.subscribe((name, row) => { if (name === 'desktop.hands') heard.push({ at: clock, stopped: row.stopped }); });
  servers.push(reads);
  const press = more => { fs.writeFileSync(stop, JSON.stringify({ why: 'key', key: KEY, at: seconds(), pid: process.pid, ...more })); return clock; };
  const file = () => { try { return JSON.parse(before(stop, 'utf8')); } catch { return null; } };
  // The button, in a folder that answers the program when it asks itself: only the readings aside still hang.
  const resume = async () => { const how = reads.how; reads.how = null; let out; DesktopHandsHooks.resume().then(row => { out = row; }); await disk(() => out); reads.how = how; return out; };
  return { hands: DesktopHandsHooks, dir, heard, reads, press, file, resume, free: () => { reads.how = null; for (const end of reads.held.splice(0)) end(); }, state: () => DesktopHandsHooks.status().stopped?.why };
}
fs.readFileSync = function (name, ...rest) {
  const reads = servers.find(one => one.stop === name); if (!reads) return before.call(this, name, ...rest);
  reads.still += 1; const ms = reads.how?.() || 0;
  if (ms) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(ms, 1500));
  return before.call(this, name, ...rest);
};
fs.promises.readFile = async function (name, ...rest) {
  const reads = servers.find(one => one.stop === name);
  const other = servers.find(one => one.other === name && one.otherHangs);
  if (other) { await new Promise(end => other.held.push(end)); return aside.call(this, name, ...rest); }
  // In the tests above it answers at once: while a reading hangs, and on a busy computer one may, status() does not look itself.
  if (!reads) return path.basename(String(name)) === 'hands-stopped.json' ? before(name, ...rest) : aside.call(this, name, ...rest);
  reads.aside.push(clock); reads.most = Math.max(reads.most, reads.open += 1);
  try {
    let text, error; try { text = before(name, 'utf8'); } catch (one) { error = one; }
    const ms = reads.how?.() || 0;
    if (ms) await new Promise(end => { if (ms === HANGS) reads.held.push(end); else globalThis.setTimeout(end, ms); });
    if (error) throw error;
    return text;
  } finally { reads.open -= 1; }
};
// The time goes on until `what`, for `most` milliseconds of it. For what is written to the disk `disk` waits as long as it really takes, and the time goes on
// too: a file that somebody has open is tried again after a moment.
const moves = () => { clock += 10; tick(10); };
async function goes(what, most = 10000) {
  for (const end = clock + most; ; ) { const got = what(); if (got || clock >= end) return got; moves(); await new Promise(setImmediate); }
}
const disk = what => until(() => what() || void moves());
const passes = ms => goes(() => false, ms), fails = code => { throw Object.assign(new Error(code), { code }); };
const byHand = work => async t => { t.mock.timers.enable({ apis: ['setTimeout'] }); tick = ms => t.mock.timers.tick(ms); try { await work(); } finally { for (const reads of servers) { reads.how = null; for (const end of reads.held.splice(0)) end(); } } };

test('the page hears of a stop within about a second, also when a reading of the file is slow, hangs, or fails', byHand(async () => {
  for (const [name, most, act] of [
    ['nothing is wrong', 700, async ({ press }) => press()],
    ['one reading took long, and then it was pressed', 800, async ({ reads, press }) => { let long; reads.how = () => long ? 0 : (long = 400); assert.ok(await goes(() => long && !reads.open)); return press(); }],
    ['pressed while a reading hangs', 350, async ({ reads, press }) => { let hangs; reads.how = () => hangs ? 0 : (hangs = HANGS); assert.ok(await goes(() => hangs)); return press(); }],
    ['every reading takes long', 800, async ({ reads, press }) => { reads.how = () => 400; assert.ok(await goes(() => reads.aside.length > 3)); return press(); }],
    ['the other file hangs, and then it was pressed', 800, async ({ reads, press }) => { reads.otherHangs = true; reads.how = () => fails('EBUSY'); assert.ok(await goes(() => reads.aside.length > 5), 'the file of the key is still read'); reads.how = null; return press(); }],
    ['a reading fails just after it was pressed', 100, async ({ reads, press }) => { let at; reads.how = () => { if (at) return 0; at = press(); return fails('EBUSY'); }; assert.ok(await goes(() => at)); return at; }],
  ]) {
    const one = server(); one.hands.serve();
    const pressed = await act(one), row = await goes(() => one.heard.find(said => said.stopped), 10000);
    assert.ok(row && row.at - pressed <= most, `${name}: after ${row ? row.at - pressed + ' ms' : 'more than 10 s'}`);
    one.free(); await one.resume();
  }
  // It fails again and again: then it is asked as often as ever, also when the other file takes long.
  for (const otherHangs of [false, true]) {
    const one = server(); one.reads.otherHangs = otherHangs; one.hands.serve(); one.reads.how = () => fails('EACCES'); await goes(() => one.reads.aside.length > 8);
    assert.deepEqual(one.reads.aside.slice(0, 9).map((at, i, all) => i && at - all[i - 1]), [0, 100, 100, 100, 100, 100, 700, 700, 700], `otherHangs ${otherHangs}`);
  }
}));

test('a folder that does not answer: two readings wait and no more, nobody else waits, and the button still counts', byHand(async () => {
  const one = server(); one.hands.serve();
  const rounds = async n => { const { still, aside: { length } } = one.reads; assert.ok(await goes(() => one.reads.aside.length >= length + n)); assert.equal(one.reads.still, still, 'nothing new: the program does not stand still for the file'); };
  await rounds(3); assert.equal(one.reads.aside[2] - one.reads.aside[1], 700); one.press();
  assert.ok(await goes(() => one.heard.at(-1)?.stopped)); assert.ok(await disk(() => one.file()?.kept)); await passes(800); await rounds(2);
  const known = () => { const { still } = one.reads, why = one.state(); return [why, one.reads.still - still]; };
  // One hangs, the next ones answer.
  let first; one.reads.how = () => first ? 0 : (first = HANGS);
  assert.ok(await goes(() => first)); await rounds(3); assert.equal(one.reads.open, 1);
  assert.deepEqual(known(), ['key', 0], 'the state is told without a reading that may hang too');
  one.reads.how = () => HANGS; assert.ok(await goes(() => one.reads.open === 2)); await passes(2000); assert.equal(one.reads.most, 2);
  assert.deepEqual(known(), ['key', 0]);
  // Pressed once more while the person allows it: that is another stop, and nothing else would find it now.
  one.press({ at: seconds() + 5 }); assert.equal((await one.resume()).stopped?.why, 'key'); assert.ok(await disk(() => one.file()?.kept));
  // Allowed, and only then the two say what the file was before.
  assert.equal((await one.resume()).stopped, null);
  const from = one.heard.length; one.free(); await passes(1000);
  assert.deepEqual(known(), [undefined, 1], 'the folder answers again, and the file is asked');
  assert.deepEqual(one.heard.slice(from).filter(said => said.stopped), [], 'not for a moment either'); assert.equal(one.file(), null);
  const pressed = one.press(); assert.ok(await goes(() => one.heard.at(-1).stopped)); assert.ok(one.heard.at(-1).at - pressed <= 700, 'and the next press is seen as ever');
  await one.resume();
}));

test('a voice-only stop never asks the disk', async () => {
  const one = server();
  assert.equal((await one.hands.quiet()).letGo, false);
  assert.deepEqual([one.reads.still, one.reads.aside.length], [0, 0]);
});

test('"stop" is said while the file cannot be read: nobody waits for it, and the stop holds', byHand(async () => {
  const one = server(); one.hands.serve(); one.hands.begin('s'); one.reads.how = () => HANGS; const still = one.reads.still, from = clock;
  let out; one.hands.quiet().then(row => { out = row; }); assert.ok(await disk(() => out)); assert.equal(out.letGo, true); assert.equal(one.reads.still, still, 'the program does not stand still for the file');
  assert.ok(clock - from <= 1000 || one.file(), `after ${clock - from} ms`); assert.equal(one.state(), 'person'); assert.ok(await disk(() => one.file()?.said && one.file().kept), 'and the component gets it as soon as the disk takes it');
  one.free(); await one.resume();
}));

test('what a reading says too late is old: another Ruyi has lifted that stop meanwhile', byHand(async () => {
  const one = server(); one.hands.serve(); const at = seconds(); let read;
  one.press({ at }); one.reads.how = () => (read = HANGS); assert.ok(await goes(() => read)); await passes(300);
  fs.writeFileSync(path.join(one.dir, 'hands.json'), JSON.stringify({ allowed: at })); fs.rmSync(one.reads.stop);
  one.free(); await passes(1000);
  assert.deepEqual(one.heard.filter(said => said.stopped), [], 'the page hears nothing of it'); assert.equal(one.file(), null, 'and it is not written again');
}));
test.after(() => { fs.readFileSync = real; fs.promises.readFile = aside; fs.rmSync(DIR, { recursive: true, force: true }); });
