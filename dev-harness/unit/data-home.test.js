'use strict';
// Switching and moving the data. Moving back is offered in the plain case only (no links, one disk, nobody else at work
// there). After a kill at any step the next start either finishes the exchange or takes everything back, the current data
// and works are always complete, and what somebody saved in between is never removed.
const { test, assert, fs, fsp, path, DataHome, code, put, read, copy, idOf, HOUR, win, activeOf, which, CURRENT, OLD, ctx, world, real, restore, killedAt, names, GENERATION } = require('../lib/data-home-world');
const { startTasks, task } = require('../lib/restored-tasks-start'), { DataFolders } = require('../lib/data-backup-modules').loadDataBackup(['DataFolders']);

test('moving back puts the current data into the usual place, takes the older works along and keeps every old copy', async t => {
  for (const setup of ['restored', 'generation']) {
    const w = world(t, { setup }), me = await w.serve(), result = await me.api.bringHome({}, ctx()); assert.equal(result.target, w.usual); assert.equal(which(w.usual), CURRENT); assert.equal(me.root, w.usual); assert.equal(me.open, false); assert.equal(me.api.restart().reason, 'moved'); assert.ok(me.api.takeLease());
    assert.equal(read(w.record), null); assert.deepEqual(fs.readdirSync(path.join(w.user, '.ruyi')), ['data-old-copies-v1.json']); assert.equal(read(path.join(w.usual + '-components', 'song.wav')), 'song'); if (w.away) { assert.equal(read(path.join(w.usual + '-components', 'old.wav')), 'old'); assert.ok(fs.existsSync(path.join(w.usual, 'hyperlink', 'old.json'))); }
    await assert.rejects(w.serve(), error => error.code === 'DATA_ROOT_IN_USE', 'nobody starts there before this program has ended'); me.end();
    const next = await w.serve(); assert.equal(next.result, null); assert.ok((await next.api.where()).atHome); assert.ok((await next.api.oldCopies()).every(row => !row.removable && row.why === 'unmeasured')); const rows = await next.api.oldCopies({ measure: true }); assert.equal(rows.length, w.away ? 4 : 2); assert.ok(rows.every(row => row.removable && row.bytes > 0), JSON.stringify(rows));
    await assert.rejects(next.api.bringHome({}, ctx()), code('already_home'));
  }
});

test('it refuses, before anything is changed, whatever is not the plain case, and names the reason', { skip: !win }, async t => {
  const far = w => { const dir = path.join(w.dir, 'platte F'); fs.mkdirSync(dir, { recursive: true }); return dir; }, link = (w, from, name) => { const to = path.join(far(w), name); if (fs.existsSync(from)) fs.renameSync(from, to); else fs.mkdirSync(to); fs.symlinkSync(to, from, 'junction'); return to; };
  const cases = [
    ['the usual place is a link', 'move_link', w => link(w, w.usual, 'Ruyi')], ['its works are a link', 'move_link', w => link(w, w.usual + '-components', 'Werke')], ['the works of the data are a link', 'move_link', w => link(w, w.start + '-components', 'Werke')], ['the data is a link', 'move_link', w => link(w, w.start, 'Daten')],
    ['the linked disk is away', 'move_link', w => { const to = link(w, w.start + '-components', 'Werke'); fs.renameSync(to, to + ' weg'); }],
    ['a link inside the data', 'move_links_inside', w => link(w, path.join(w.start, 'uploads'), 'up')], ['a link inside the works', 'move_links_inside', w => link(w, path.join(w.start + '-components', 'voice'), 'v')], ['a dead link inside the data', 'move_links_inside', w => { const to = link(w, path.join(w.start, 'uploads'), 'up'); fs.renameSync(to, to + ' weg'); }], ['a link in what is taken along from the usual place', 'move_links_inside', w => link(w, path.join(w.usual, 'agent-worktrees'), 'trees')],
    ['another Ruyi works in the usual place', 'move_in_use', w => { w.locked.set(w.usual.toLowerCase(), 'another'); }],
  ];
  for (const [name, reason, change] of cases) { const w = world(t); change(w); const before = names(w), me = w.boot(); me.root = w.start; await assert.rejects(me.api.bringHome({}, ctx()), error => { assert.ok(error.params.path, name); assert.equal(error.params.encrypted, false); return code(reason)(error); }, name); assert.equal(names(w), before, name); assert.equal(me.open, true); assert.ok(!me.requests, name + ': nothing was copied'); const place = await me.api.where(); if (reason === 'move_link') assert.equal(place.obstacle.code, 'data_backup.move_link', 'the page knows it before'); }
  for (const [options, reason] of [[{ legacy: true, setup: 'generation' }, 'move_legacy'], [{ setup: 'generation', explicit: true, desktop: true }, 'move_window']]) { const me = world(t, options).boot(); assert.equal((await me.api.where()).obstacle.code, 'data_backup.' + reason); await assert.rejects(me.api.bringHome({}, ctx()), code(reason)); }
  // Links in what stays behind in the old folder of the usual place do not matter.
  const w = world(t); link(w, path.join(w.usual, 'skills'), 'skills'); await (await w.serve()).api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
});

test('a second disk is an obstacle: simulated by another volume number', async t => {
  const w = world(t), me = w.boot(), lstat = fsp.lstat; t.after(() => { fsp.lstat = lstat; }); fsp.lstat = async (file, ...rest) => { const stat = await lstat(file, ...rest); if (String(file).startsWith(w.start)) Object.defineProperty(stat, 'dev', { value: 77n }); return stat; };
  assert.equal((await me.api.where()).obstacle.code, 'data_backup.move_volume'); await assert.rejects(me.api.bringHome({}, ctx()), code('move_volume')); fsp.lstat = lstat;
});

test('while it moves nobody else can start in the copy or in the usual place, until the end or the complete undo', async t => {
  const w = world(t), me = await w.serve(); let seen = null; me.duringCopy = async request => { seen = [w.locked.get(w.usual.toLowerCase()) === me, w.locked.get(request.to.toLowerCase()) === me]; throw Object.assign(Error('x'), { code: 'converter.source_changed' }); };
  await assert.rejects(me.api.bringHome({}, ctx())); assert.deepEqual(seen, [true, true]); assert.equal(w.locked.size, 1, 'only its own folder again'); me.duringCopy = null; await me.api.bringHome({}, ctx()); assert.ok(w.locked.has(w.usual.toLowerCase()) && w.locked.size === 3);
});

test('two starts after a kill: one finishes, the other does not run on the former folder', async t => {
  const w = world(t), me = await w.serve(); await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && to === w.usual); me.end();
  const slow = w.boot(), quick = await w.serve(); assert.equal(quick.result.finished, true); assert.equal(quick.root, w.usual); await assert.rejects(slow.start(), error => ['DATA_ROOT_IN_USE', 'data_backup.place_changed'].includes(error.code)); quick.end(); await assert.rejects(slow.start(), code('place_changed')); assert.equal(which((await w.serve()).root), CURRENT);
});

test('a copy that somebody deleted between two renames: the former folder comes back, nothing empty is opened', async t => {
  for (const setup of ['restored', 'generation']) for (const step of ['before the first rename', 'between the two renames of the data']) {
    const w = world(t, { setup }), me = await w.serve(); await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && (step.startsWith('between') ? to === w.usual : /-old-\d/.test(to))); me.end(); for (const name of fs.readdirSync(w.user)) if (/\.incoming-[a-f0-9]{8}$/.test(name)) fs.rmSync(path.join(w.user, name), { recursive: true });
    const next = await w.serve(); assert.deepEqual(next.result, { cancelled: true }, setup + step); assert.equal(which(next.root), CURRENT, setup + step); assert.equal(next.api.notice().kind, 'move-cancelled'); assert.equal(read(path.join(next.root + '-components', 'song.wav')), 'song'); if (w.away) assert.equal(which(w.usual), OLD); next.end(); const third = await w.serve(); assert.equal(third.result, null); await third.api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
  }
});

test('a folder that some program has open undoes everything and opens the interface again', { skip: !win }, async t => {
  for (const [setup, blocked] of [['restored', 'config.json'], ['restored', 'old.wav'], ['generation', '.work-data/active-v1.json'], ['generation', 'song.wav']]) {
    const w = world(t, { setup }), me = await w.serve(), fd = fs.openSync(blocked.endsWith('.wav') ? path.join(w.usual + '-components', blocked) : path.join(w.usual, ...blocked.split('/')), 'r'), before = names(w);
    await assert.rejects(me.api.bringHome({}, ctx()), code('folder_busy')); fs.closeSync(fd); const bare = list => list.split(',').filter(name => name !== '.ruyi').join(); assert.equal(bare(names(w)), bare(before), setup + blocked); assert.equal(which(me.root), CURRENT); assert.equal(me.root, w.start); assert.equal(me.open, true); assert.equal(me.api.restart(), null); assert.equal(w.resolve(), w.start); assert.equal(w.locked.size, 1);
    await me.api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
  }
});

test('a journal or list that cannot be written changes nothing', async t => {
  for (const what of [/data-move-[a-f0-9]+\.json\.\d+\./]) { const w = world(t), me = await w.serve(), before = names(w); fsp.open = async (file, ...rest) => { if (what.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); }; await assert.rejects(me.api.bringHome({}, ctx()), code('disk_full')); restore(); assert.equal(names(w), before); assert.equal(which(w.resolve()), CURRENT); assert.equal(me.open, true); assert.equal(w.locked.size, 1); }
  // A list that cannot be written after the exchange is made up for by the next start.
  const w = world(t), me = await w.serve(); fsp.open = async (file, ...rest) => { if (/data-old-copies/.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); }; assert.equal((await me.api.bringHome({}, ctx())).target, w.usual); restore(); me.end(); const next = await w.serve(); assert.equal(next.result?.finished ?? true, true); assert.equal(which(next.root), CURRENT); assert.equal((await next.api.oldCopies()).length, 4);
});

test('a cancel before the last step undoes everything; the last step says that it is one', async t => {
  const w = world(t), me = await w.serve(), stop = new AbortController(), phases = [], before = names(w); me.duringCopy = async () => stop.abort(Object.assign(new Error('x'), { name: 'AbortError' }));
  await assert.rejects(me.api.bringHome({}, ctx({ signal: stop.signal, phase: name => { phases.push(name); } })), error => error.name === 'AbortError'); assert.equal(names(w), before); assert.ok(!phases.includes('exchanging')); assert.equal(w.locked.size, 1); me.duringCopy = null; await me.api.bringHome({}, ctx({ phase: name => { phases.push(name); } })); assert.equal(phases.at(-1), 'exchanging');
});

test('works that a component finishes late are taken along by the program that has them now, also when a move is taken back', async t => {
  for (const [setup, explicit] of [['restored', false], ['generation', false], ['generation', true]]) {
    const w = world(t, { setup, explicit }), me = await w.serve(); await me.api.bringHome({}, ctx()); const old = w.away ? w.start + '-components' : path.join(w.user, fs.readdirSync(w.user).find(name => /-old-[\d-]+-components$/.test(name))); put(path.join(old, 'voice', 'fertig.wav'), 'finished late'); me.end();
    // Another Ruyi of the user starts before the restart; it has other works.
    const second = path.join(w.user, 'zweites'); put(path.join(second, 'config.json'), '{}'); const other = DataHome.create({ home: w.user, now: Date.now, dataRoot: () => second, usual: () => second, legacy: () => false, explicit: () => 'RUYI_HOME', works: () => second + '-components', preference: { inspect: async () => ({ present: false }) }, adopt() {}, own: async () => async () => {}, desktop: () => false }); await other.finishAtStart(); assert.equal((await other.oldCopies({ measure: true })).find(row => row.path === old).removable, false);
    const next = await w.serve(); assert.equal(read(path.join(w.usual + '-components', 'voice', 'fertig.wav')), 'finished late'); assert.equal(read(path.join(w.usual + '-components', 'song.wav')), 'song'); assert.equal((await next.api.oldCopies({ measure: true })).find(row => row.path === old).removable, true);
  }
  // Written after the last look of the converter, then killed between works and data; an older version makes the next start take it back.
  const w = world(t, { setup: 'generation', explicit: true }), me = await w.serve(); me.duringCopy = async () => { put(path.join(w.usual + '-components', 'late.wav'), 'late'); }; await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && /-old-\d/.test(to) && !/components/.test(to)); me.end();
  put(path.join(w.usual, '.work-data', 'generations', GENERATION, 'sessions', 'neu.json'), 'older version', Date.now() + 5000); put(path.join(w.usual + '-components', 'zwischen.wav'), 'older version', Date.now() + 5000); const next = await w.serve(); assert.deepEqual(next.result, { cancelled: true }); for (const name of ['late.wav', 'song.wav', 'zwischen.wav']) assert.ok(read(path.join(w.usual + '-components', name)), name); assert.equal(read(path.join(activeOf(w.usual), 'sessions', 'neu.json')), 'older version');
});

test('a locked late work is taken along later; what the user deleted meanwhile stays deleted', { skip: !win }, async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const old = w.start + '-components', works = w.usual + '-components'; put(path.join(old, 'eins.wav'), 'late one'); put(path.join(old, 'zwei.wav'), 'late two');
  const lock = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:F,'Open','ReadWrite','None');'offen';[void][Console]::In.ReadLine();$f.Close()"], { env: { ...process.env, F: path.join(old, 'zwei.wav') }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); await new Promise(resolve => lock.stdout.once('data', resolve));
  const next = await w.serve(); assert.equal(read(path.join(works, 'eins.wav')), 'late one'); assert.equal(read(path.join(works, 'zwei.wav')), null); next.end(); fs.rmSync(path.join(works, 'eins.wav')); lock.stdin.end('\n'); await new Promise(resolve => lock.once('close', resolve)); await w.serve(); assert.equal(read(path.join(works, 'zwei.wav')), 'late two'); assert.equal(read(path.join(works, 'eins.wav')), null, 'deleted by the user');
});

test('switching writes the start record, locks the new folder, can be undone, and is not possible with a fixed place', async t => {
  const w = world(t), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); const me = await w.serve(); await me.api.switchTo({ target: other }, ctx()); assert.equal(w.resolve(), other); assert.equal(me.open, false); assert.ok(w.locked.has(other.toLowerCase())); await assert.rejects(me.api.bringHome({}, ctx()), code('restart_first'));
  await me.api.undoSwitch(); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.equal(w.locked.size, 1); assert.deepEqual((await me.api.oldCopies()).map(row => [row.path, row.reason]), [[w.usual, 'usual']]); await assert.rejects(me.api.undoSwitch(), code('nothing_to_undo')); w.locked.set(other.toLowerCase(), 'another'); await assert.rejects(me.api.switchTo({ target: other }, ctx()), code('folder_in_use')); w.locked.delete(other.toLowerCase());
  await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'gibt es nicht') }, ctx()), code('target_invalid')); fs.mkdirSync(path.join(w.user, 'leer')); await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'leer') }, ctx()), code('target_invalid')); await assert.rejects((await world(t, { setup: 'generation', explicit: true }).serve()).api.switchTo({ target: other }, ctx()), code('place_is_set'));
  // The writer of the start record reports an error although the record is there.
  let once = true; fsp.rename = async (from, to) => { await real.rename(from, to); if (once && to === w.record) { once = false; throw Object.assign(Error('late'), { code: 'EIO' }); } }; await assert.rejects(me.api.switchTo({ target: other }, ctx())); restore(); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.equal(w.locked.size, 1);
});

test('back to former data: a run that the data in use already made is not due there any more, one that nobody made still is', async t => {
  const file = root => path.join(root, 'scheduler', 'tasks-v1.json'), due = '2026-05-05T00:00:00.000Z', rows = root => JSON.parse(read(file(root))).tasks, tasks = JSON.stringify({ schema: 1, tasks: [{ id: 'a', title: 'mail', state: { enabled: true, nextFireAt: due, queuedOccurrence: { dueMs: 1 }, lastFiredAt: 'x' } }, null] });
  const run = async ({ here = tasks, config = '{}', generation = false }) => {
    const w = world(t), other = path.join(w.user, 'zweite'), data = generation ? path.join(other, '.work-data', 'generations', GENERATION) : other; if (generation) put(path.join(other, '.work-data', 'active-v1.json'), JSON.stringify({ schema: 1, generation: 1, id: GENERATION, mode: 'plain', activeRoot: 'generations/' + GENERATION }));
    put(path.join(data, 'config.json'), '{"which":"other"}'); put(file(data), tasks); put(path.join(w.start, 'config.json'), config); if (here) put(file(w.start), here);
    const me = await w.serve(); await me.api.switchTo({ target: other }, ctx()); assert.equal(w.resolve(), other); assert.equal(read(file(w.start)), here || null, 'the data that is left keeps its times'); return rows(data)[0];
  };
  const without = { id: 'a', title: 'mail', state: { enabled: true, lastFiredAt: 'x' } }, before = JSON.parse(tasks).tasks[0];
  assert.deepEqual(await run({}), without); assert.deepEqual(await run({ config: '{damaged' }), without); assert.deepEqual(await run({ here: '{damaged' }), without, 'in doubt nothing runs twice'); assert.deepEqual(await run({ generation: true }), without);
  // Scheduled tasks were off, or there were none: nobody made the run.
  assert.deepEqual(await run({ config: '{"schedulerEnabledV1":false}' }), before); assert.deepEqual(await run({ here: null }), before); assert.deepEqual(await run({ here: '{"schema":1,"tasks":[]}' }), before);
});

test('back to former data: a task that only the former data knows was made by nobody, and is made up', async t => {
  // Set after the backup that was restored: the data that is left has the daily task only.
  const eight = new Date(2026, 4, 5, 8, 0, 0).getTime(), daily = task('daily', { kind: 'daily', at: '08:00', tz: 'local' }, eight), once = task('set-after-backup', { kind: 'once', date: '2026-05-05', at: '08:00', tz: 'local' }, eight);
  const w = world(t), other = path.join(w.user, 'zweite'), file = root => path.join(root, 'scheduler', 'tasks-v1.json'); put(path.join(other, 'config.json'), '{"schedulerEnabledV1":true}'); put(file(other), JSON.stringify({ schema: 1, tasks: [daily, once] })); put(file(w.start), JSON.stringify({ schema: 1, tasks: [daily] }));
  const me = await w.serve(); await me.api.switchTo({ target: other }, ctx()); assert.deepEqual(startTasks(other, { now: eight + 2 * HOUR }).runs, [['set-after-backup', 'late', new Date(eight).toISOString()]]);
});

test('"Do not switch" and a start record that cannot be written leave the tasks of the other copy as they were', async t => {
  const tasks = JSON.stringify({ schema: 1, tasks: [{ id: 'a', title: 'mail', state: { enabled: true, nextFireAt: '2026-05-05T00:00:00.000Z' } }] }), file = root => path.join(root, 'scheduler', 'tasks-v1.json');
  const w = world(t); put(file(w.start), tasks); const twin = path.join(w.user, 'wiederhergestellt'); copy(w.start, twin); copy(w.start + '-components', twin + '-components');
  const me = await w.serve(); await me.api.switchTo({ target: twin }, ctx()); me.end(); const next = await w.serve(); assert.equal(next.root, twin); put(file(twin), tasks.replace('"enabled":true', '"enabled":true,"lastFiredAt":"x"'));
  // The old copy is known by the size and time of its files. An odd time shows whether the time is really the same again.
  fs.utimesSync(file(w.start), 1777777777.123457, 1777777777.123457); const state = path.join(w.user, '.ruyi', 'data-old-copies-v1.json'), list = JSON.parse(read(state)); list.items.find(row => row.path === w.start).seen = DataFolders.fingerprint(await DataFolders.list(w.start)); fs.writeFileSync(state, JSON.stringify(list));
  const look = async () => [(await next.api.oldCopies({ measure: true })).find(row => row.path === w.start).removable, read(file(w.start))]; assert.deepEqual(await look(), [true, tasks]);
  await next.api.switchTo({ target: w.start }, ctx()); assert.equal(read(file(w.start)).includes('nextFireAt'), false); await next.api.undoSwitch(); assert.equal(w.resolve(), twin); assert.deepEqual(await look(), [true, tasks]);
  fsp.rename = async (from, to) => { if (to === w.record) throw Object.assign(Error('no'), { code: 'EIO' }); return real.rename(from, to); }; await assert.rejects(next.api.switchTo({ target: w.start }, ctx())); restore(); assert.equal(w.resolve(), twin); assert.deepEqual(await look(), [true, tasks]);
});

test('a copy whose tasks differ only in the times that were taken out still has everything; another task counts', async t => {
  const tasks = (title, state) => JSON.stringify({ schema: 1, tasks: [{ id: 'a', title, state: { enabled: true, ...state } }] }, null, 2), file = root => path.join(root, 'scheduler', 'tasks-v1.json');
  for (const [title, removable] of [['mail', true], ['another', false]]) {
    const w = world(t); put(file(w.start), tasks(title, { nextFireAt: '2026-05-05T00:00:00.000Z' })); const twin = path.join(w.user, 'wiederhergestellt'); copy(w.start, twin); copy(w.start + '-components', twin + '-components'); put(file(twin), tasks('mail', {}));
    const me = await w.serve(); await me.api.switchTo({ target: twin }, ctx()); me.end(); const next = await w.serve(), row = (await next.api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.removable, row.only], removable ? [true, undefined] : [false, 'scheduler/tasks-v1.json']);
  }
});

test('converting into a new folder works where moving does not, and a result with gaps keeps the former folder', async t => {
  const w = world(t, { setup: 'generation' }), me = await w.serve(), target = path.join(w.user, 'neu'); me.complete = false; assert.equal((await me.api.convertTo({ target }, ctx())).target, target); assert.equal(w.resolve(), target); me.end(); const next = await w.serve(); assert.equal(next.root, target); assert.equal(which(target), CURRENT);
  const rows = await next.api.oldCopies({ measure: true }); assert.ok(rows.length && rows.length === 2 && rows.every(row => !row.removable && !row.usable && row.why === 'kind' && row.reason === 'gaps'), JSON.stringify(rows)); { await next.api.bringHome({}, ctx()); next.end(); const home = await w.serve(), aside = (await home.api.oldCopies({ measure: true })).find(row => /workbench-old-[\d-]+$/.test(row.path)); assert.deepEqual([aside.reason, aside.removable, aside.usable], ['gaps', false, false], 'gaps stay gaps when the folder is put aside'); } const v = world(t, { setup: 'generation' }), two = await v.serve(); two.complete = false; await two.api.bringHome({}, ctx()); two.end(); assert.ok((await (await v.serve()).api.oldCopies({ measure: true })).filter(row => !/components/.test(row.path)).every(row => row.reason === 'gaps' && !row.removable));
});

test('a converted folder that is not used after all is shown and never offered for removal', async t => {
  const w = world(t, { setup: 'generation' }), me = await w.serve(), target = path.join(w.user, 'neu'); await me.api.convertTo({ target }, ctx()); await me.api.undoSwitch(); assert.equal(w.resolve(), w.usual); assert.equal(me.open, true);
  const rows = await me.api.oldCopies({ measure: true }); assert.deepEqual(rows.map(row => [row.path, row.reason, row.removable]), [[target, 'restored', false], [target + '-components', 'restored', false]]); assert.ok(me.api.known().includes(target), 'the file tools of the model stay out of it');
});

test('only what this program replaced can be removed, and only while it holds nothing newer than the data in use', async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), list = () => next.api.oldCopies({ measure: true }), row = async dir => (await list()).find(item => item.path === dir), aside = (await list()).find(item => /workbench-old-[\d-]+$/.test(item.path)).path;
  assert.equal((await row(aside)).removable, true); put(path.join(aside, 'logs', 'x.ndjson'), 'log', Date.now() + 60000); assert.equal((await row(aside)).removable, true, 'what a program writes by itself does not count');
  // Somebody (RUYI_HOME) worked in it after it was replaced.
  put(path.join(aside, 'sessions', 'später.json'), 'x', Date.now() + 60000); { const item = await row(aside); assert.deepEqual([item.removable, item.why, item.only], [false, 'only', 'sessions/später.json']); } await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_not_removable')); fs.rmSync(path.join(aside, 'sessions'), { recursive: true });
  // After going back to an older backup, the former data holds the newer chats.
  const older = path.join(w.user, 'altes Backup'); put(path.join(older, 'config.json'), '{"which":"backup"}'); put(path.join(older, 'sessions', 'chat.json'), 'old chat', Date.now() - 48 * HOUR); await next.api.switchTo({ target: older }, ctx()); next.end(); const then = await w.serve(); assert.equal(then.root, older); assert.deepEqual((await then.api.oldCopies({ measure: true })).filter(item => item.path === w.usual).map(item => [item.reason, item.removable, item.usable]), [['usual', false, true]], 'the usual place is shown as the way back, never as an old copy');
  // Then that backup is moved home. The chat goes on in both; the older data's one is newer, and it is not in the other.
  put(path.join(older, 'sessions', 'chat.json'), 'old chat, and one more line', Date.now() + HOUR); await then.api.bringHome({}, ctx()); then.end(); const home = await w.serve(), replaced = (await home.api.oldCopies({ measure: true })).filter(item => /workbench-old-[\d-]+$/.test(item.path) && item.path !== aside); assert.deepEqual(replaced.map(item => [item.removable, item.why, item.only]), [[false, 'only', 'sessions/chat.json']]);
  // Restored, unfinished and unknown folders are shown with their path, never offered.
  const restored = path.join(w.user, 'nur wiederhergestellt'); put(path.join(restored, 'config.json'), '{}', Date.now() - HOUR); await home.api.noteRestored([restored]); fs.mkdirSync(w.usual + '.incoming-0123abcd.incomplete'); home.end(); const last = await w.serve(), rows = await last.api.oldCopies({ measure: true }); for (const [dir, reason] of [[restored, 'restored'], [w.usual + '.incoming-0123abcd.incomplete', 'unfinished']]) { const item = rows.find(one => one.path === dir); assert.deepEqual([item.reason, item.removable, item.why, item.usable], [reason, false, 'kind', reason === 'restored']); await assert.rejects(last.api.removeOld({ paths: [dir] }), code('old_copy_not_removable')); }
});

test('a chat that only an old copy has keeps it, however new the present data is; what the user deleted does not', async t => {
  // The usual place has a chat that was written there while the restored data was in use elsewhere.
  const w = world(t); put(path.join(w.usual, 'sessions', 'nur hier.json'), 'only here', Date.now() - HOUR / 2); const me = await w.serve(); put(path.join(w.start, 'sessions', 'spät.json'), 'later', Date.now() - 60000); await me.api.bringHome({}, ctx()); me.end();
  const next = await w.serve(), at = async name => (await next.api.oldCopies({ measure: true })).find(item => name.test(item.path)), aside = await at(/workbench-old-[\d-]+$/); assert.deepEqual([aside.removable, aside.why, aside.only], [false, 'only', 'sessions/nur hier.json']); await assert.rejects(next.api.removeOld({ paths: [aside.path] }), code('old_copy_not_removable'));
  // The former data went into the present one completely: a chat that is missing now was deleted by the user.
  fs.rmSync(path.join(w.usual, 'sessions', 'spät.json')); assert.equal((await at(/restored$/)).removable, true); put(path.join(w.start, 'sessions', 'danach.json'), 'x', Date.now() + 60000); assert.equal((await at(/restored$/)).why, 'only'); fs.rmSync(path.join(w.start, 'sessions', 'danach.json'));
  // After a switch to other data that is no longer true: now it is compared file by file.
  const other = path.join(w.user, 'altes Backup'); put(path.join(other, 'config.json'), '{"which":"backup"}'); put(path.join(other, 'sessions', 'neu.json'), 'x', Date.now() + HOUR); await next.api.switchTo({ target: other }, ctx()); next.end(); const then = await w.serve(), rows = await then.api.oldCopies({ measure: true }); assert.equal(rows.find(item => item.path === w.start).why, 'only');
  // And if that data is moved home, what went into it is in the new place.
  await then.api.bringHome({}, ctx()); then.end(); const last = await w.serve(), after = await last.api.oldCopies({ measure: true }); assert.equal(after.find(item => item.path === other).removable, true); assert.equal(after.find(item => item.path === w.start).removable, false);
});

test('what is known about a folder is not overwritten by a guess from its name', async t => {
  const w = world(t), copyDir = w.usual + '.incoming-0123abcd'; put(path.join(copyDir, 'config.json'), '{}', Date.now() - HOUR); put(path.join(w.start, 'x'), 'x'); put(w.record, JSON.stringify({ base: copyDir, baseIdentity: idOf(copyDir) })); const me = await w.serve(); assert.equal(me.root, copyDir); await me.api.switchTo({ target: w.start }, ctx()); me.end(); assert.equal((await (await w.serve()).api.oldCopies()).find(row => row.path === copyDir).reason, 'switched');
});

test('removing takes exactly the recorded folders, never one in use, replaced, needed by a link or named by one', { skip: !win }, async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies()).find(row => /workbench-old-[\d-]+$/.test(row.path)).path;
  for (const paths of [[w.usual], [w.user], [path.join(aside, 'hyperlink')], [], ['relative']]) await assert.rejects(next.api.removeOld({ paths }), error => /^data_backup\.(old_copy_not_removable|nothing_chosen)$/.test(error.code));
  // The present data uses the copy through a link, or a link of it only leads through the copy.
  fs.symlinkSync(path.join(aside, 'hyperlink'), path.join(w.usual, 'uploads'), 'junction'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_linked')); fs.rmdirSync(path.join(w.usual, 'uploads')); const far = path.join(w.dir, 'platte F'); put(path.join(far, 'x.txt'), 'x'); fs.symlinkSync(far, path.join(aside, 'durch'), 'junction'); assert.equal((await next.api.oldCopies({ measure: true })).find(row => row.path === aside).only, 'durch', 'a link that only the copy has'); fs.symlinkSync(far, path.join(w.usual, 'durch'), 'junction'); fs.symlinkSync(path.join(aside, 'durch'), path.join(w.usual, 'skills'), 'junction'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_linked')); fs.rmdirSync(path.join(w.usual, 'skills'));
  w.locked.set(aside.toLowerCase(), 'another'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_not_removable')); w.locked.delete(aside.toLowerCase()); await next.api.removeOld({ paths: [aside] }); assert.ok(!fs.existsSync(aside)); assert.equal(read(path.join(far, 'x.txt')), 'x', 'a link inside is not followed');
  fs.renameSync(w.start, w.start + '2'); put(path.join(w.start, 'neu.txt'), 'x'); const row = (await next.api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.removable, row.why, row.changed], [false, 'changed', true]); put(w.record, JSON.stringify({ base: w.start + '-components', baseIdentity: idOf(w.start + '-components') })); assert.equal((await next.api.oldCopies({ measure: true })).find(item => item.path === w.start + '-components').why, 'held', 'the next start would open it');
});

test('an old copy is compared by content: the same name and a newer time prove nothing', async t => {
  const same = 'x'.repeat(3 * 1024 * 1024), cases = [
    ['a list that only the key of the withdrawn encryption can read', 'checkpoints/chat/observation-owners-v1.json', '{"schema":1}', null, true],
    ['a chat that went on in both', 'sessions/chat2.json', 'one, two, three', 'one, other two, other three, more', false], ['another note of the same length', 'memory/global/note.md', 'alt', 'neu', false], ['the present one is shorter', 'usage/2026-12.jsonl', 'a\nb\n', 'a\n', false],
    ['rows were added', 'usage/2026-12.jsonl', 'a\nb\n', 'a\nb\nc\n', true], ['the same content with another time', 'uploads/f/big.bin', same, same, true], ['a difference at the very end', 'uploads/f/big.bin', same + '1', same + '2', false],
    ['settings are written anew by a restore', 'config.json', '{"a":1}', '{"b":2}', true], ['a picture that a tool made', 'generated/screenshot-1.png', 'png', null, false], ['a skill version of the withdrawn encryption', '.work-data/skill-backups/v1/SKILL.md', 'v1', null, false], ['something that did not fit', 'not-converted/a', 'x', null, false],
  ];
  for (const [name, rel, mine, present, removable] of cases) {
    const w = world(t); put(path.join(w.usual, rel), mine, Date.now() - 3 * HOUR); if (present !== null) put(path.join(w.start, rel), present, Date.now() - HOUR); const me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), row = (await next.api.oldCopies({ measure: true })).find(item => /workbench-old-[\d-]+$/.test(item.path));
    assert.deepEqual([row.removable, row.only], removable ? [true, undefined] : [false, rel], name); if (!removable) await assert.rejects(next.api.removeOld({ paths: [row.path] }), code('old_copy_not_removable')); next.end();
  }
  // Works of the same name: the current one wins, and the older one stays in its folder.
  const w = world(t); put(path.join(w.usual + '-components', 'song.wav'), 'another song', Date.now() - 3 * HOUR); const me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const row = (await (await w.serve()).api.oldCopies({ measure: true })).find(item => /-old-[\d-]+-components$/.test(item.path)); assert.deepEqual([row.removable, row.only], [false, 'song.wav']);
});

test('restored and switched at once: the former data can be removed later, although the chats went on', async t => {
  const w = world(t, { setup: 'generation' }), one = await w.serve(); await one.api.bringHome({}, ctx()); one.end(); const twin = path.join(w.user, 'wiederhergestellt'); copy(w.usual, twin); copy(w.usual + '-components', twin + '-components');
  const me = await w.serve(); await me.api.switchTo({ target: twin }, ctx()); me.end(); const there = await w.serve(); put(path.join(twin, 'sessions', 'chat.json'), 'went on', Date.now()); fs.rmSync(path.join(twin + '-components', 'song.wav')); await there.api.bringHome({}, ctx()); there.end();
  const next = await w.serve(), rows = (await next.api.oldCopies({ measure: true })).filter(item => /-old-/.test(item.path)); assert.ok(rows.length >= 3); assert.ok(rows.every(item => item.removable), JSON.stringify(rows));
});

test('what cannot be read now is not removable, and does not hide the other copies', async t => {
  const w = world(t), me = await w.serve(); put(path.join(w.usual, 'sessions', 'nur hier.json'), 'x'); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), all = await next.api.oldCopies(), aside = all.find(item => /workbench-old-[\d-]+$/.test(item.path)).path, readdir = fsp.readdir; t.after(() => { fsp.readdir = readdir; });
  for (const locked of [path.join(aside, 'sessions'), aside, path.join(w.usual, 'sessions')]) {
    fsp.readdir = async (dir, ...rest) => { if (path.resolve(String(dir)) === locked) throw Object.assign(Error('busy'), { code: 'EBUSY' }); return readdir(dir, ...rest); };
    const rows = await next.api.oldCopies({ measure: true }), row = rows.find(item => item.path === aside); assert.equal(row.removable, false, locked); if (locked !== path.join(w.usual, 'sessions')) assert.equal(row.why, 'unread', locked); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_not_removable')); assert.equal(rows.filter(item => item.removable).length, 3, 'the others: ' + JSON.stringify(rows)); fsp.readdir = readdir;
  }
});

test('a removal that is interrupted anywhere, or on a full disk, can be finished', async t => {
  let ended = false; for (let stop = 1; !ended; stop++) {
    assert.ok(stop < 60); const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies()).find(item => /workbench-old-[\d-]+$/.test(item.path)).path, out = await killedAt(stop, () => next.api.removeOld({ paths: [aside] })); if (out instanceof Error) throw out; ended = out === 'done'; next.end();
    const last = await w.serve(), row = (await last.api.oldCopies({ measure: true })).find(item => item.path.startsWith(aside) && !item.path.includes('-components')); if (row) { assert.equal(row.removable, true, stop + ' ' + JSON.stringify(row)); await last.api.removeOld({ paths: [row.path] }); } assert.ok(!fs.readdirSync(w.user).some(name => name.startsWith(path.basename(aside)) && !name.includes('-components')), stop + ': ' + names(w)); assert.equal((await last.api.oldCopies()).length, 3); assert.equal(which(w.usual), CURRENT);
  }
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies()).find(item => /workbench-old-[\d-]+$/.test(item.path)).path; put(path.join(aside + '.removing', 'fremd.txt'), 'x');
  fsp.open = async (file, ...rest) => { if (/data-old-copies/.test(String(file)) && /^[wa]/.test(String(rest[0]))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); }; await next.api.removeOld({ paths: [aside] }); restore(); assert.ok(!fs.existsSync(aside)); assert.equal(read(path.join(aside + '.removing', 'fremd.txt')), 'x', 'a folder of that name that is not ours'); assert.equal((await next.api.oldCopies()).length, 3);
});

test('a record of the move that is busy stops the start, a damaged one shows the folders; nothing empty is made', async t => {
  const half = async setup => { const w = world(t, { setup }), me = await w.serve(); await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && to === w.usual); me.end(); return { w, file: path.join(w.user, '.ruyi', fs.readdirSync(path.join(w.user, '.ruyi')).find(name => /^data-move/.test(name))) }; };
  { const { w, file } = await half('generation'), readFile = fsp.readFile; t.after(() => { fsp.readFile = readFile; }); fsp.readFile = async (name, ...rest) => { if (String(name) === file) throw Object.assign(Error('busy'), { code: 'EBUSY' }); return readFile(name, ...rest); }; await assert.rejects(w.boot().start(), code('move_journal_busy')); fsp.readFile = readFile; assert.ok(!fs.existsSync(w.usual)); assert.equal(which((await w.serve()).root), CURRENT); }
  { const { w, file } = await half('generation'); fs.writeFileSync(file, '{"schema":2,'); await assert.rejects(w.boot().start(), error => { assert.ok(error.params.names.some(name => /^\.ruyi-workbench-old-/.test(name)) && error.params.names.some(name => /incoming/.test(name)), JSON.stringify(error.params)); return code('move_journal_damaged')(error); }); assert.ok(!fs.existsSync(w.usual));
    // What the message says: give the put aside folder its name again.
    fs.renameSync(path.join(w.user, fs.readdirSync(w.user).find(name => /^\.ruyi-workbench-old-/.test(name))), w.usual); const me = await w.serve(); assert.equal(which(me.root), CURRENT); assert.equal(me.api.notice().kind, 'move-unreadable'); assert.ok((await me.api.oldCopies()).some(row => /incoming/.test(row.path))); await me.api.bringHome({}, ctx()); me.end(); assert.equal((await w.serve()).api.notice(), null); }
  { const { w, file } = await half('restored'); fs.writeFileSync(file, 'x'); const me = await w.serve(); assert.equal(which(me.root), CURRENT); assert.ok((await me.api.oldCopies()).some(row => /workbench-old-[\d-]+$/.test(row.path) && row.why === 'kind')); }
});

// 3.3: the program does not rewrite the messages of the former bots any more, so an old folder can hold the only copy.
test('messages of the former bots count when folders are compared, their keys do not', async t => {
  for (const [changed, removable] of [['external-bots/state-v1.json', false], ['external-bot-credentials.json', true]]) {
    const w = world(t), other = path.join(w.user, 'zweites'); for (const name of ['external-bots/state-v1.json', 'external-bot-credentials.json']) put(path.join(w.start, ...name.split('/')), '{"seit":"Dienstag"}');
    copy(w.start, other); put(path.join(other, ...changed.split('/')), '{"seit":"Montag"}'); const me = await w.serve(); assert.equal(me.root, w.start); await me.api.switchTo({ target: other }, ctx()); me.end();
    const row = (await (await w.serve()).api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.removable, row.only], removable ? [true, undefined] : [false, changed], changed);
  }
});

test('a registered folder on a disk that is away is still known after a switch', async t => {
  const w = world(t), away = w.start + ' weg'; fs.renameSync(w.start, away); const other = path.join(w.user, 'anderes'); put(path.join(other, 'config.json'), '{"which":"other"}'); const me = await w.serve(); assert.equal(me.root, w.usual); await me.api.switchTo({ target: other }, ctx()); me.end(); fs.renameSync(away, w.start);
  const row = (await (await w.serve()).api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.reason, row.removable, row.why], ['switched', false, 'only']);
});

test('something that another program writes at the last moment stops the move, or its folder is kept', async t => {
  // While the copy is made, after the converter looked: the move is undone.
  const w = world(t), me = await w.serve(), before = names(w); me.duringCopy = async () => { put(path.join(w.start, 'memory', 'global', 'notiz.md'), 'x'); }; await assert.rejects(me.api.bringHome({}, ctx()), error => error.code === 'converter.source_changed'); assert.equal(names(w), before); assert.equal(me.open, true); assert.equal(w.locked.size, 1); me.duringCopy = null;
  // After the very last look: the note is not in the data in use, so the former folder says that it alone has it.
  const late = path.join(w.start, 'memory', 'global', 'später.md'); fsp.rename = async (from, to) => { if (/-old-\d/.test(to) && !fs.existsSync(late)) put(late, 'y'); return real.rename(from, to); }; await me.api.bringHome({}, ctx()); restore(); me.end(); const next = await w.serve(), row = (await next.api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.removable, row.why, row.only], [false, 'only', 'memory/global/später.md']);
  // The same for a conversion into a new folder.
  const v = world(t, { setup: 'generation' }), two = await v.serve(), target = path.join(v.user, 'neu'); two.duringCopy = async () => { put(path.join(activeOf(v.usual), 'notiz.md'), 'x'); }; await assert.rejects(two.api.convertTo({ target }, ctx()), error => error.code === 'converter.source_changed'); assert.ok(!fs.existsSync(target)); assert.equal(two.open, true); assert.equal(v.resolve(), v.usual); assert.deepEqual(await two.api.oldCopies(), []);
});

test('one place that answers with an error does not take the list away', async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), lstat = fsp.lstat; t.after(() => { fsp.lstat = lstat; }); fsp.lstat = async (file, ...rest) => { if (String(file).startsWith(w.start)) throw Object.assign(Error('locked'), { code: 'UNKNOWN' }); return lstat(file, ...rest); };
  for (const measure of [false, true]) { const rows = await next.api.oldCopies({ measure }); assert.equal(rows.length, 4); assert.deepEqual(rows.filter(row => row.path.startsWith(w.start)).map(row => [row.removable, row.why]), [[false, 'unread'], [false, 'unread']]); assert.equal(rows.filter(row => row.removable).length, measure ? 2 : 0); } fsp.lstat = lstat;
});

test('after a switch the former data stays known and can be used again, also when the program is killed in between', async t => {
  for (const setup of ['restored', 'generation']) for (let stop = 1, ended = false; !ended; stop++) {
    assert.ok(stop < 60); const w = world(t, { setup, oldWorks: false }), other = path.join(w.user, 'anderes'); put(path.join(other, 'config.json'), OLD); put(path.join(other, 'sessions', 'älter.json'), 'x'); const me = await w.serve(), out = await killedAt(stop, () => me.api.switchTo({ target: other }, ctx())); if (out instanceof Error) throw out; ended = out === 'done'; me.end();
    const next = await w.serve(), at = setup + ' step ' + stop; if (next.root === w.start) { assert.ok(!(await next.api.oldCopies()).some(row => row.path === w.start), at); next.end(); continue; } assert.equal(next.root, other, at);
    const row = (await next.api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row?.removable, row?.usable], [false, true], at + ' ' + JSON.stringify(row)); await next.api.switchTo({ target: w.start }, ctx()); next.end(); const back = await w.serve(); assert.equal(back.root, w.start, at); assert.equal(which(back.root), CURRENT, at); assert.equal(read(w.record) === null, setup === 'generation', 'the usual place needs no start record'); back.end();
  }
  // The way back is there after a move too, and it can be taken back like every switch.
  const w = world(t); put(path.join(w.usual, 'sessions', 'nur hier.json'), 'x'); const me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies({ measure: true })).find(row => /workbench-old-[\d-]+$/.test(row.path)); assert.equal(aside.usable, true); await next.api.switchTo({ target: aside.path }, ctx()); next.end(); const old = await w.serve(); assert.equal(which(old.root), OLD); await old.api.switchTo({ target: w.usual }, ctx()); await old.api.undoSwitch(); assert.equal(w.resolve(), aside.path); await old.api.switchTo({ target: w.usual }, ctx()); old.end(); assert.equal(which((await w.serve()).root), CURRENT);
});

test('the way back: with its own works, through a link, and never into data that is still encrypted', { skip: !win }, async t => {
  // What a move put aside is used again with the works that belong to it.
  { const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies()).find(row => /workbench-old-[\d-]+$/.test(row.path)); await next.api.switchTo({ target: aside.path }, ctx()); next.end(); const old = await w.serve(); assert.equal(which(old.root), OLD); assert.equal(read(path.join(old.root + '-components', 'old.wav')), 'old'); assert.equal(read(path.join(old.root + '-components', 'song.wav')), null, 'not those of the other data'); }
  // The usual place is a link to another disk: moving is refused, switching back is not.
  { const w = world(t), far = path.join(w.dir, 'platte F'); fs.mkdirSync(far); fs.renameSync(w.usual, path.join(far, 'Ruyi')); fs.symlinkSync(path.join(far, 'Ruyi'), w.usual, 'junction'); const me = await w.serve(), row = (await me.api.oldCopies())[0]; assert.deepEqual([row.path, row.usable], [w.usual, true]); await me.api.switchTo({ target: row.path }, ctx()); assert.equal(read(w.record), null); assert.ok(w.locked.has(path.join(far, 'Ruyi').toLowerCase())); await me.api.undoSwitch(); assert.equal(w.resolve(), w.start); await me.api.switchTo({ target: row.path }, ctx()); me.end(); assert.equal(which((await w.serve()).root), OLD); }
  // The command line converted encrypted data and switched to it; the list knows nothing of the original.
  const key = w => put(path.join(w.usual, 'work-data-key-v1.json'), '{"instanceId":"x"}');
  for (const [name, seal] of [['written encrypted', w => { put(path.join(w.usual, 'config.json'), '{"workDataEncryptionV1":true}'); key(w); }], ['a sealed record is left', w => put(path.join(w.usual, 'sessions', 'zu.json'), '{"workData":2,"x":1}')],
    ['one record deep inside, beside a key file', w => { put(path.join(w.usual, 'agent-runs', 'sess_a', 'run_1.json'), '{"workData":2,"x":1}'); key(w); }]]) {
    const w = world(t); seal(w); const me = await w.serve(), row = (await me.api.oldCopies())[0]; assert.deepEqual([row.path, row.reason, row.usable], [w.usual, 'usual', false], name); await assert.rejects(me.api.switchTo({ target: w.usual }, ctx()), code('target_encrypted'), name); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.equal(w.locked.size, 1);
  }
  // The start decides, and nobody else: an old switch without a key file, or a key file alone, stops no start. A key file that a program holds: later again.
  for (const seal of [w => put(path.join(w.usual, 'config.json'), '{"which":"old","workDataEncryptionV1":true}'), key]) { const w = world(t); seal(w); const me = await w.serve(); assert.equal((await me.api.oldCopies())[0].usable, true); await me.api.switchTo({ target: w.usual }, ctx()); me.end(); assert.match(which((await w.serve()).root), /"which":"old"/); }
  { const w = world(t), me = await w.serve(), readFile = fsp.readFile; key(w); fsp.readFile = async (file, ...rest) => { if (/work-data-key/.test(String(file))) throw Object.assign(Error('EBUSY'), { code: 'EBUSY', syscall: 'open', path: String(file) }); return readFile(file, ...rest); }; try { await assert.rejects(me.api.switchTo({ target: w.usual }, ctx()), code('folder_busy')); assert.equal(me.open, true); } finally { fsp.readFile = readFile; } }
  // An unfinished job of 3.1 says nothing about the data: the list is written in one step, so what it names is whole. Ruyi starts on it (3.3).
  { const w = world(t), job = path.join(w.usual, '.work-data', 'maintenance-v1.json'); put(job, '{}'); const me = await w.serve(), row = (await me.api.oldCopies())[0]; assert.deepEqual([row.path, row.reason, row.usable], [w.usual, 'usual', true]); await me.api.switchTo({ target: w.usual }, ctx()); me.end(); assert.equal(which((await w.serve()).root), OLD); assert.equal(read(job), '{}'); }
  // A start record that is gone although its remover reports an error is put back.
  { const w = world(t), me = await w.serve(), unlink = fsp.unlink; fsp.unlink = async file => { await unlink(file); if (file === w.record) throw Object.assign(Error('late'), { code: 'EIO' }); }; await assert.rejects(me.api.switchTo({ target: w.usual }, ctx())); fsp.unlink = unlink; assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.deepEqual((await me.api.oldCopies()).map(row => row.reason), ['usual']); }
});

test('files that chats name below a former place are found below the present one', async t => {
  const w = world(t), me = w.boot(); put(path.join(w.start, 'data-origin-v1.json'), JSON.stringify({ roots: ['C:\\Früher\\data', path.join(w.dir, 'weg')] })); put(path.join(w.start, 'uploads', 'file_1', 'bild.png'), 'p'); const here = path.join(w.start, 'uploads', 'file_1', 'bild.png');
  assert.equal(await me.api.current('C:\\Früher\\data\\uploads\\file_1\\bild.png'), here); assert.equal(await me.api.current('C:\\Früher\\data\\.work-data\\generations\\' + 'b'.repeat(48) + '\\uploads\\file_1\\bild.png'), here); for (const other of ['C:\\Früher\\data\\config.json', 'C:\\Anderes\\uploads\\file_1\\bild.png', 'C:\\Früher\\data\\uploads\\..\\config.json', 'C:\\Früher\\data2\\uploads\\file_1\\bild.png', 'uploads\\file_1\\bild.png']) assert.equal(await me.api.current(other), null, other);
  // Windows does not tell apart letters and slashes, on the computer where the chat was written; and a former place of this one.
  assert.equal(await me.api.current('c:/früher/DATA/uploads/file_1/bild.png'), here); assert.equal(await me.api.current(path.join(w.dir, 'weg', 'uploads', 'file_1', 'bild.png')), here);
});

test('a copy that 3.1 made to try its encryption and left behind is shown and can be removed, whatever is in it; a folder with a similar name is not touched', async t => {
  const w = world(t), beside = name => path.join(path.dirname(w.start), name), left = beside('.ruyi-work-data-rehearsal-' + 'c'.repeat(48)), alike = ['.ruyi-work-data-rehearsal-' + 'c'.repeat(47), '.ruyi-work-data-rehearsal-mein', 'x.ruyi-work-data-rehearsal-' + 'c'.repeat(48)].map(beside), old = Date.now() - 24 * HOUR;
  for (const dir of [left, ...alike]) { put(path.join(dir, 'config.json'), '{}', old); put(path.join(dir, 'sessions', 'nur hier.json'), 'only here', old); } fs.utimesSync(left, new Date(old), new Date(old));
  // The disk keeps the time finer than a millisecond, and setting it can end up just below: whole milliseconds are taken as the program takes them.
  const at = Number(fs.statSync(left, { bigint: true }).mtimeMs); assert.ok(Math.abs(at - old) <= 1);
  const me = await w.serve(), rows = (await me.api.oldCopies({ measure: true })).filter(row => /rehearsal/.test(row.path)); assert.deepEqual(rows.map(row => [row.path, row.reason, row.removable, row.usable, row.createdAt]), [[left, 'rehearsal', true, false, new Date(at).toISOString()]]); assert.ok(me.api.known().includes(left), 'the file tools of the model stay out of it');
  // A version 3.2 beside this one that still works in it keeps it.
  w.locked.set(path.resolve(left).toLowerCase(), {}); await assert.rejects(me.api.removeOld({ paths: [left] }), code('old_copy_not_removable')); assert.ok(fs.existsSync(path.join(left, 'config.json'))); w.locked.clear();
  assert.deepEqual((await me.api.removeOld({ paths: [left] }, ctx())).removed, [left]); assert.ok(!fs.existsSync(left)); for (const dir of alike) assert.equal(read(path.join(dir, 'config.json')), '{}');
});

test('such a copy is found, too, when the data has moved since: beside the usual place and beside a former folder on another disk', async t => {
  const w = world(t), name = n => '.ruyi-work-data-rehearsal-' + String(n).repeat(48), far = path.join(w.dir, 'platte F'), former = path.join(far, 'früher'), gone = path.join(w.dir, 'weg', 'daten'); put(path.join(former, 'config.json'), '{}');
  const moved = path.join(w.dir, 'platte G', 'neu'); fs.mkdirSync(path.dirname(moved)); fs.renameSync(w.start, moved); fs.renameSync(w.start + '-components', moved + '-components'); put(w.record, JSON.stringify({ base: moved, baseIdentity: idOf(moved) }));
  put(path.join(w.user, '.ruyi', 'data-old-copies-v1.json'), JSON.stringify({ schema: 1, items: [{ path: gone, dev: '1', ino: '1', reason: 'converted' }, { path: former, ...idOf(former), reason: 'converted' }], late: [] })); const left = [path.join(w.user, name(1)), path.join(far, name(2)), path.join(w.dir, 'platte G', name(3))]; for (const dir of left) put(path.join(dir, 'config.json'), '{}');
  const me = await w.serve(), rows = (await me.api.oldCopies({ measure: true })).filter(row => row.reason === 'rehearsal'); assert.deepEqual(rows.map(row => row.path).sort(), [...left].sort()); assert.ok(rows.every(row => row.removable && me.api.known().includes(row.path))); assert.deepEqual((await me.api.removeOld({ paths: left }, ctx())).removed, left); me.end();
});

test('a start that stops before the data is opened finishes a move, but changes no list; the next one that opens it catches up', async t => {
  const w = world(t), copyDir = w.usual + '.incoming-0123abcd', list = path.join(w.user, '.ruyi', 'old-data-folders-v1.json'); put(path.join(copyDir, 'config.json'), '{}'); const control = () => fs.readdirSync(path.join(w.user, '.ruyi')).sort().map(name => [name, read(path.join(w.user, '.ruyi', name))]), before = control();
  const stops = w.boot(); assert.equal(await stops.api.finishAtStart(), null); stops.end(); assert.deepEqual(control(), before);
  const opens = await w.serve(); assert.ok((await opens.api.oldCopies()).some(row => row.path === copyDir && row.reason === 'unfinished'), list); const after = control(); await opens.api.tidyAtStart(); assert.deepEqual(control(), after, 'only once for each start');
});

// Every start takes the lock of its data folder for a few milliseconds before it does anything else. Two starts at the same moment
// after a kill saw each other's, and both passed over the move. held(): the lock of a folder is somebody else's for so many looks.
const held = (w, dir, looks) => { const key = path.resolve(dir).toLowerCase(), has = w.locked.has.bind(w.locked); w.locked.has = root => root === key && looks-- > 0 || has(root); };
const killedMove = async (t, setup, hit) => { const w = world(t, { setup }), me = await w.serve(); assert.equal(await killedAt(1, () => me.api.bringHome({}, ctx()), hit(w)), 'killed'); me.end(); return w; };
const atRecord = w => (name, file) => name === 'unlink' && file === w.record, between = w => (name, from, to) => name === 'rename' && to === w.usual;

test('two starts at the same moment after a kill: the move is finished, not passed over', async t => {
  for (const [setup, hit] of [['restored', atRecord], ['restored', between], ['generation', between]]) {
    const w = await killedMove(t, setup, hit); assert.equal(fs.existsSync(w.usual), hit === atRecord); held(w, w.away ? w.start : w.usual, 1);
    const me = await w.serve(), at = setup + ' ' + hit.name; assert.equal(me.root, w.usual, at); assert.equal(which(me.root), CURRENT, at + ': no empty folder'); assert.equal(read(path.join(activeOf(me.root), 'sessions', 'chat.json')), 'chat', at);
    assert.ok(!fs.readdirSync(path.join(w.user, '.ruyi')).some(name => name.startsWith('data-move')), at + ': finished'); me.end();
  }
});

test('a folder that stays in use: the start goes on with the former data, but makes no folder where the data is only missing for the moment', async t => {
  const there = await killedMove(t, 'restored', atRecord); held(there, there.start, Infinity); assert.equal(await there.boot().api.finishAtStart(), null); assert.equal(which(there.start), CURRENT);
  const gone = await killedMove(t, 'generation', between), before = names(gone); held(gone, gone.usual, Infinity); await assert.rejects(gone.boot().api.finishAtStart(), code('move_unfinished')); assert.equal(names(gone), before);
});

const tidy = w => !fs.readdirSync(path.join(w.user, '.ruyi')).some(name => name.startsWith('data-move'));
// Another start does all of it while this one waits. ends: it is closed again before this one gets the locks.
const meanwhile = (w, me, { ends = false } = {}) => { me.beforeOwn = async () => { if (me.other) return; me.other = w.boot(); me.other.result = await me.other.start(); if (ends) me.other.end(); }; return me; };

test('the start that comes second opens nothing, and every copy stays known', async t => {
  for (const [setup, hit] of [['restored', atRecord], ['restored', between], ['generation', between]]) {
    const w = await killedMove(t, setup, hit), two = meanwhile(w, w.boot()), at = setup + ' ' + hit.name; await assert.rejects(two.start(), error => ['data_backup.place_changed', 'DATA_ROOT_IN_USE'].includes(error.code));
    const known = [w.usual, w.usual + '-components', ...(await two.other.api.oldCopies()).map(row => row.path)]; assert.equal(two.other.root, w.usual, at); assert.deepEqual(fs.readdirSync(w.user).filter(name => name !== '.ruyi' && !known.includes(path.join(w.user, name))), [], at + ': not in the list');
  }
});

test('the start that has finished the move runs, although another one holds its folder for a moment right after it', async t => {
  for (const [setup, hit] of [['restored', atRecord], ['restored', between], ['generation', between]]) {
    const w = await killedMove(t, setup, hit), me = w.boot(), drop = w.locked.delete.bind(w.locked), at = setup + ' ' + hit.name; let once = true;
    w.locked.delete = key => { const gone = drop(key); if (once && key === path.resolve(w.usual).toLowerCase()) { once = false; held(w, w.usual, 1); } return gone; };
    assert.equal((await me.start()).finished, true, at); assert.equal(once, false, at); assert.equal(me.root, w.usual, at); assert.equal(which(me.root), CURRENT, at); me.end();
  }
});

test('a folder of the former product name is not opened instead of data that is being moved', async t => {
  const older = async () => { const w = await killedMove(t, 'generation', between), old = path.join(w.user, '.win-claude-workbench'); put(path.join(old, 'config.json'), OLD); return { w, me: w.boot({ old }), old }; };
  { const { w, me } = await older(); meanwhile(w, me); await assert.rejects(me.start(), { code: 'DATA_ROOT_IN_USE' }); assert.equal(me.root, w.usual, 'the other one has finished'); }
  { const { w, me, old } = await older(); held(w, w.usual, Infinity); await assert.rejects(me.api.finishAtStart(), code('move_unfinished')); assert.deepEqual(fs.readdirSync(old), ['config.json']); }
  { const { w, me } = await older(); held(w, w.usual, 1); await me.start(); assert.equal(me.root, w.usual); assert.equal(which(me.root), CURRENT); }
});

test('a start record that cannot be removed for a moment does not lead a second start to the former data', async t => {
  const w = await killedMove(t, 'restored', atRecord), one = w.boot(); let busy = true; fsp.unlink = async file => { if (busy && file === w.record) { busy = false; throw Object.assign(Error('busy'), { code: 'EBUSY' }); } return real.unlink(file); };
  try { await one.start(); } finally { restore(); } assert.equal(busy, false); assert.equal(one.root, w.usual); assert.ok(read(w.record) && !tidy(w)); put(path.join(one.root, 'sessions', 'neu.json'), 'written after the move');
  await assert.rejects(w.boot().start(), { code: 'DATA_ROOT_IN_USE' }); one.end();
  const next = await w.serve(); assert.equal(next.result.finished, true); assert.equal(next.root, w.usual); assert.equal(read(path.join(next.root, 'sessions', 'neu.json')), 'written after the move'); assert.ok(!read(w.record) && tidy(w)); next.end();
  // The other way round: an older version works in the former data. Nobody opens the moved data beside it.
  const x = await killedMove(t, 'restored', atRecord); held(x, x.start, Infinity); const me = x.boot(); assert.equal(await me.api.finishAtStart(), null); assert.equal(me.root, x.start);
  // It changes no list, but it knows the old copies: the file tools stay out of them.
  { const list = path.join(x.user, '.ruyi', 'data-old-copies-v1.json'), older = path.join(x.dir, 'noch älter'), before = JSON.stringify({ schema: 1, items: [{ path: older, dev: '1', ino: '1', reason: 'converted' }], late: [] }); put(list, before); const start = x.boot(); await start.api.finishAtStart(); assert.deepEqual(start.api.known(), [older]); await start.api.tidyAtStart(); assert.equal(read(list), before); }
  // The same while a third start holds the usual place for a moment, just when this one asks for that lock alone.
  let once = true; const beside = x.boot(); beside.beforeOwn = dirs => { if (once && dirs.length === 1 && dirs[0] === x.usual) { once = false; held(x, x.usual, 1); } }; assert.equal(await beside.api.finishAtStart(), null); assert.deepEqual([once, beside.root], [false, x.start]);
  // Neither of the two is taken at this moment (the other start is between two locks): it is the moved data then, whatever the record says.
  const y = await killedMove(t, 'restored', atRecord), [journal] = fs.readdirSync(path.join(y.user, '.ruyi')).filter(name => name.startsWith('data-move')); held(y, JSON.parse(read(path.join(y.user, '.ruyi', journal))).data.incoming, Infinity);
  const last = y.boot(); await last.start(); assert.equal(last.root, y.usual); assert.equal(which(last.root), CURRENT); last.end();
  // Three starts: another one holds the former folder for a moment only. That is no older version at work.
  const z = await killedMove(t, 'restored', atRecord), [open] = fs.readdirSync(path.join(z.user, '.ruyi')).filter(name => name.startsWith('data-move')); held(z, JSON.parse(read(path.join(z.user, '.ruyi', open))).data.incoming, Infinity); held(z, z.start, 1);
  const third = z.boot(); await third.start(); assert.equal(third.root, z.usual, 'a short hold');
});

test('a move whose data is in its place is not taken back because of what happens in the former folder or to the works', async t => {
  const changes = { 'chats deleted in the old copy': (w, old) => fs.rmSync(path.join(activeOf(old), 'sessions'), { recursive: true }), 'a note written into the old copy': (w, old) => put(path.join(activeOf(old), 'memory', 'global', 'note.md'), 'by a tool that still names it'), 'the works deleted': w => fs.rmSync(w.usual + '-components', { recursive: true }) };
  for (const setup of ['restored', 'generation']) for (const [what, change] of Object.entries(changes)) {
    // The disk is full at the very end: the list cannot be written, so the journal stays. Then a day of work.
    const w = await killedMove(t, setup, between), one = w.boot(), at = setup + ', ' + what; fsp.open = async (file, ...rest) => { if (/data-old-copies/.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); };
    try { await one.start(); } finally { restore(); } assert.ok(!tidy(w) && !read(w.record), at); assert.equal(one.root, w.usual); put(path.join(one.root, 'sessions', 'day.json'), 'a day of work'); one.end();
    const old = w.away ? w.start : path.join(w.user, fs.readdirSync(w.user).find(name => /-old-[\d-]+$/.test(name))); change(w, old);
    const next = await w.serve(); assert.equal(next.result.finished, true, at); assert.equal(next.root, w.usual, at); assert.equal(read(path.join(next.root, 'sessions', 'day.json')), 'a day of work', at); assert.equal(read(path.join(next.root, 'sessions', 'chat.json')), 'chat', at); assert.ok(tidy(w), at);
    if (/note/.test(what)) { const row = (await next.api.oldCopies({ measure: true })).find(item => item.path === old); assert.deepEqual([row.removable, row.why], [false, 'only'], at); } next.end();
  }
});

test('looking again ends after three seconds, also when one look is slow or the clock is set back', async t => {
  for (const [step, most] of [[1000, 6], [-HOUR, 25]]) { const w = await killedMove(t, 'restored', atRecord), me = w.boot(); let clock = Date.now(), looks = 0; held(w, w.start, Infinity); w.now = () => clock; me.beforeOwn = async () => { looks++; clock += step; }; await me.api.finishAtStart(); assert.ok(looks > 1 && looks <= most, step + ' ms: ' + looks); }
});

test('a move that another start has ended before this one has the locks is not ended once more', async t => {
  const w = await killedMove(t, 'generation', between); for (const name of fs.readdirSync(w.user)) if (/incoming-[a-f0-9]{8}$/.test(name)) fs.rmSync(path.join(w.user, name), { recursive: true });
  const two = meanwhile(w, w.boot(), { ends: true }); assert.equal(await two.start(), null); assert.deepEqual(two.other.result, { cancelled: true }); assert.equal(two.api.notice(), null); assert.equal(which(two.root), CURRENT);
});

test('a data folder on a drive that is away: the start ends instead of looking for the folder above the drive for ever', { skip: !win }, () => {
  const root = [...'QYZXWVUTSRPONMLKJI'].map(letter => letter + ':\\').find(dir => !fs.existsSync(dir)) + 'ruyi', home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi 搬家-'));
  const script = `const { DataHome } = require(process.argv[1]).loadDataBackup(['DataHome']), root = process.argv[2];
    DataHome.create({ home: process.argv[3], now: Date.now, dataRoot: () => root, usual: () => root, legacy: () => false, works: () => root + '-components', own: async () => null, preference: { inspect: async () => ({ present: false }) } }).finishAtStart().then(result => console.log('ended', result));`;
  try { const out = require('node:child_process').spawnSync(process.execPath, ['--max-old-space-size=300', '-e', script, path.join(__dirname, '../lib/data-backup-modules.js'), root, home], { encoding: 'utf8', timeout: 20000, windowsHide: true }); assert.equal(out.stdout.trim(), 'ended null', String(out.error?.code || '') + out.stderr.slice(-300)); } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

// 165 point 158: "Cancel" while old copies are removed. The one that is being removed goes, the rest stays.
test('old copies: after "Cancel" no further folder is removed', { skip: !win }, async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), paths = (await next.api.oldCopies({ measure: true })).filter(row => row.removable).map(row => row.path); assert.ok(paths.length >= 2, String(paths.length));
  const gone = new AbortController(), said = await next.api.removeOld({ paths }, { signal: gone.signal, phase() { gone.abort(); } });
  assert.deepEqual(said.removed, [paths[0]]); assert.deepEqual(paths.map(dir => fs.existsSync(dir)), paths.map((dir, i) => i > 0));
});
