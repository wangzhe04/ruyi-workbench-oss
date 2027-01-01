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

const KEY = 'Ctrl+Alt+Esc', seconds = () => Date.now() / 1000, sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 3000) => { for (const end = performance.now() + ms; performance.now() < end; await sleep(5)) { const got = what(); if (got) return got; } return null; };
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

test('a second press that is seen before the end of the first one counts as a press', async () => {
  const at = seconds(); put({ at, kept: true }); hands.status(); await sleep(120); turn().usedDesktop = true; stops.length = 0;
  fs.writeFileSync(CHOICE, JSON.stringify({ allowed: at })); put({ at: at + 5 }); hands.status();     // lifted elsewhere, pressed again, one look
  assert.ok(await until(() => stops.length), 'its turns are stopped'); assert.ok(await until(() => file()?.kept)); assert.equal(file().at, at + 5);
  fs.rmSync(FILE); assert.equal(hands.status().stopped?.why, 'key', 'the mark of the first one does not lift the second'); assert.ok(await until(file));
  // The same without a mark: the file was deleted by something else, and the person pressed again within a second.
  stops.length = 0; put({ at: at + 9 }); hands.status(); assert.ok(await until(() => stops.length)); assert.ok(await until(() => file()?.kept && file().at === at + 9));
});

test('a spoken stop stands in the file at once, before the disk has confirmed it', async () => {
  turn(); await call({ ok: true }); const word = hands.quiet();
  assert.deepEqual([file()?.why, file()?.said, file()?.kept], ['person', true, undefined], 'in the same moment: the component goes by this file'); assert.equal((await word).letGo, true); assert.equal(file().kept, true, 'and then it is kept');
  assert.deepEqual(fs.readdirSync(DIR).filter(name => name.endsWith('.said')), []);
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
test.after(() => { fs.rmSync(DIR, { recursive: true, force: true }); });
