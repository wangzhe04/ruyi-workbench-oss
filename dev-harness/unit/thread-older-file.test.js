'use strict';
// The files of a thread are replaced while the program runs: by a copy from another day, or by a head that is built anew from the words. The program remembers later
// rounds, a rewind, what was seen and where the thread stood (02 sessionRoundHighWater, sessionRewindGenHighWater, sessionSeenHighWater, sessionPlaceNotes). That is
// there for copies in its own memory which are older than the file; it is no reason to take a new round for an old one.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-older-file-')); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
fs.mkdirSync(path.join(root, 'data'), { recursive: true }); fs.writeFileSync(path.join(root, 'data', 'config.json'), JSON.stringify({ configSchema: 7, defaultWorkspace: root, externalMcpServers: [], desktopMcp: { enabled: false } }));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'createSession', 'saveSession', 'loadSession', 'sessionWriteChains', 'flushSessionIndex', 'flushWorkbenchLogs', 'sessionSeenHighWater', 'sessionRewindGenHighWater', 'sessionRoundHighWater', 'notePlace', 'changeSessionHead', 'sessionIsArchived'], { withEval: true }), test = (name, body) => runner.test(name, { timeout: 60000 }, body);
const settle = async () => { await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); };
runner.after(async () => { await settle(); await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const at = (id, end = '.json') => path.join(api.paths.sessions, id + end), ENDS = ['.json', '.messages.ndjson', '.provider.ndjson'];
const head = id => JSON.parse(fs.readFileSync(at(id), 'utf8')), lines = (id, end) => fs.readFileSync(at(id, end), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line).content);
const words = id => [lines(id, '.messages.ndjson').join(), lines(id, '.provider.ndjson').join()];   // what the page shows, what the model is given
// A round as the program does it: read, the words of the person with the next number, then the answer.
async function round(id, said, { numbers = true } = {}) {
  const chat = await api.loadSession(id); chat.turnSeq += 1; const of = numbers ? { turnSeq: chat.turnSeq } : {};
  chat.messages.push({ role: 'user', content: said, ...of }); chat.providerHistory.push({ role: 'user', content: said }); await api.saveSession(chat);
  const told = chat.providerHistory.some(one => one.content === said);   // what goes to the model now
  chat.messages.push({ role: 'assistant', content: said + '!', ...of }); chat.providerHistory.push({ role: 'assistant', content: said + '!' }); await api.saveSession(chat); return told;
}
async function thread(rounds, from = 1, options) { const { id } = await api.createSession({ title: 'x', cwd: root }); for (let n = from; n <= rounds; n += 1) await round(id, 'r' + n, options); await settle(); return id; }
const copy = id => ENDS.map(end => [end, fs.readFileSync(at(id, end))]), putBack = async (id, files) => { await settle(); for (const [end, bytes] of files) fs.writeFileSync(at(id, end), bytes); };

const wider = { title: 'later', permissionMode: 'auto', desktopTools: true, stewardWatch: true, stewardWatchNote: 'later',
  engineRoute: { engine: 'openai', providerId: 'later', model: 'other' }, engineRouteScope: 'thread', threadEffort: 'high' };
const choices = one => Object.fromEntries([...Object.keys(wider), 'titleSource', 'threadBrief', 'memoriesExplicit', 'memoryPins', 'memoryExclusions'].map(key => [key, one[key]]));
const meta = async (id, { threadEffort, ...patch }) => { const update = api.__eval('updateSessionMeta'); if (threadEffort !== undefined) await update(id, { threadEffort }); return update(id, patch); };
const live = api.__eval('withLiveChoices'), memories = api.__eval('threadWithMemoriesNow');
test('taking an older file tells open windows once even when all choices revert to defaults', async () => {
  const id = await thread(1);
  await api.changeSessionHead(id, row => { delete row.engineRoute; });
  const old = copy(id);
  await meta(id, wider); await round(id, 'later'); await putBack(id, old);
  const events = [], off = api.__eval('RUYI_EVENTS').subscribe((name, body) => {
    if (body?.sessionId === id && ['thread.choices', 'thread.memory', 'thread.state'].includes(name)) events.push([name, body]);
  });
  try {
    const restored = await api.loadSession(id); await api.loadSession(id);
    assert.deepEqual(events.map(([name]) => name).sort(), ['thread.choices', 'thread.memory', 'thread.state']);
    const data = Object.fromEntries(events), row = data['thread.choices'];
    assert.deepEqual([row.permissionMode, row.engineRoute, row.threadEffort, row.stewardWatch, row.desktopTools, row.engineRouteScope], [null, null, null, null, null, null]);
    assert.ok(row.choicesAt > 0); assert.equal(data['thread.state'].restored, true);
    assert.equal(data['thread.memory'].rev, api.__eval('threadMemoryRev')(restored));
    const frames = api.__eval('eventStreamRing'), title = () => frames.find(frame => frame.data?.sessionId === id && frame.event === 'thread.state' && frame.data.restored);
    for (let n = 0; n < 100 && !title(); n++) await new Promise(done => setTimeout(done, 10));
    assert.equal(title()?.data.title, 'x');
  } finally { off(); }
});

test('a restored head replaces every live choice, including absent fields, while another thread keeps its own', async () => {
  const other = await thread(1); await meta(other, wider);
  for (const older of [{ permissionMode: 'plan', desktopTools: false, stewardWatch: false, engineRoute: { ...wider.engineRoute, model: 'old' }, threadEffort: '' }, {}]) {
    const id = await thread(1);
    await api.changeSessionHead(id, row => { Object.assign(row, older, { memoriesExplicit: true, memoryExclusions: [{ scope: 'global', id: 'away' }] }); delete row.titleSource; });
    const old = copy(id), expected = choices(head(id));
    await meta(id, wider);
    await api.__eval('storeThreadMemories')(id, [{ act: 'auto' }, { act: 'give', entry: { scope: 'global', id: 'later' } }], root, []);
    const late = await api.loadSession(id), changed = api.__eval('memoryWatch')(late);
    assert.equal(late.memoryPins[0].id, 'later'); await round(id, 'r2'); await putBack(id, old);
    const restored = await api.loadSession(id);
    assert.deepEqual(choices(await memories(live(restored))), expected);
    assert.equal(changed(), true);
    assert.equal(api.__eval('stewardWatchOf')(late), older.stewardWatch);
    assert.equal(live({ ...late }).stewardWatch, older.stewardWatch);
    assert.deepEqual((await memories(late)).memoryExclusions, expected.memoryExclusions);
    await api.saveSession(late); assert.deepEqual(choices(head(id)), expected);
    await meta(id, { title: 'after', permissionMode: 'default' }); await api.saveSession(restored);
    assert.deepEqual([head(id).title, head(id).permissionMode], ['after', 'default']);
    assert.deepEqual(choices(live(await api.loadSession(other))), choices(head(other)));
  }
});

test('a save can discover the replacement inside the queue and another waiting snapshot must follow it', async () => {
  const id = await thread(1), old = copy(id), expected = choices(head(id));
  await meta(id, wider); const a = await api.loadSession(id), b = await api.loadSession(id);
  await round(id, 'r2'); await putBack(id, old);
  await Promise.all([api.saveSession(a), api.saveSession(b, { threadEffort: 'high', threadMemory: true })]);
  assert.deepEqual(choices(head(id)), expected);
});

test('the restored file can be ahead of a waiting writer but behind the last saved round', async () => {
  const id = await thread(1), waiting = await api.loadSession(id);
  await round(id, 'r2'); const old = copy(id), expected = choices(head(id));
  await meta(id, wider); await round(id, 'r3'); await putBack(id, old);
  await api.saveSession(waiting);
  assert.deepEqual(choices(head(id)), expected);
  assert.equal(head(id).turnSeq, 2);
});

test('a live patch stays live until the file goes back, then its deferred replay leaves the restored choices alone', async () => {
  const id = await thread(1), old = copy(id), expected = choices(head(id)), settlers = api.__eval('turnSettlers');
  await round(id, 'r2'); const gate = Promise.withResolvers(); settlers.set(id, { promise: gate.promise });
  try {
    await meta(id, wider);
    assert.equal(live(await api.loadSession(id)).stewardWatch, true);
    await putBack(id, old); await api.loadSession(id);
  } finally { settlers.delete(id); gate.resolve(); await api.__eval('sessionMetaDeferChains').get(id); }
  assert.deepEqual(choices(head(id)), expected);
});

test('an older file is put back: the next rounds reach the page and the model, each of them', async () => {
  const id = await thread(2), old = copy(id); for (let n = 3; n <= 9; n += 1) await round(id, 'r' + n); await putBack(id, old);
  assert.equal(await round(id, 'new1'), true, 'the model is asked with these words'); assert.equal(await round(id, 'new2'), true);
  const all = 'r1,r1!,r2,r2!,new1,new1!,new2,new2!'; assert.deepEqual([words(id), head(id).turnSeq], [[all, all], 4]);
  // Somebody had read the thread before, and is the first to save it after the file was replaced.
  const two = await thread(2), before = copy(two); await api.changeSessionHead(two, now => { now.missionId = 'later'; }, () => api.notePlace(two, { missionId: 'later' })); const chat = await api.loadSession(two); assert.equal(chat.missionId, 'later'); await round(two, 'r3'); await putBack(two, before); for (const part of [chat.messages, chat.providerHistory]) part.push({ role: 'user', content: 'new' });
  await api.saveSession(chat); assert.deepEqual([words(two), head(two).missionId], [['r1,r1!,r2,r2!,new', 'r1,r1!,r2,r2!,new'], two], 'no task: it stands for itself, as in the file');
});

test('a head that is built anew from words without numbers goes on behind the last round, with the words in both places', async () => {
  const id = await thread(6, 1, { numbers: false }); await settle(); fs.writeFileSync(at(id), Buffer.alloc(900)); assert.equal(await round(id, 'new'), true);
  const [page, model] = words(id); assert.ok(page.endsWith('new,new!') && model.endsWith('r6,r6!,new,new!'), model); assert.equal(head(id).turnSeq, 7, 'no number is used twice');
});

test('a thread that is taken from its copy of the old kind goes on the same way, with the words as they were last', async () => {
  const row = n => [{ role: 'user', content: 'r' + n }, { role: 'assistant', content: 'r' + n + '!' }], file = (id, rows) => JSON.stringify({ id, title: 'x', cwd: root, turnSeq: rows.length / 2, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', messages: rows, providerHistory: rows });
  const damage = async (id, old) => { await settle(); fs.writeFileSync(at(id) + '.v1bak', old); fs.writeFileSync(at(id), Buffer.alloc(900)); }; fs.mkdirSync(api.paths.sessions, { recursive: true });
  const id = 'sess_old_kind', old = file(id, [...row(1), ...row(2)]); fs.writeFileSync(at(id), old); for (let n = 3; n <= 6; n += 1) await round(id, 'r' + n, { numbers: false }); await damage(id, old);
  assert.equal(await round(id, 'new'), true); const [page, model] = words(id); assert.ok(page.endsWith('r6,r6!,new,new!') && model.endsWith('r6,r6!,new,new!'), page + ' | ' + model); assert.equal(head(id).turnSeq, 7);
  // Rewound since then: the copy is longer, and older.
  const two = 'sess_old_kind_2', long = file(two, [...row(1), ...row(2), ...row(3)]); fs.writeFileSync(at(two), long); await rewind(two, 2, 0); await damage(two, long);
  let now = await api.loadSession(two); assert.deepEqual([now.messages.length, now.providerHistory.length, now.providerHistoryCursor], [2, 0, 0], 'the model gets the words that are left, and no others'); assert.deepEqual([words(two), head(two).rewindGen], [['r1,r1!', ''], 1]);
  await round(two, 'other'); await damage(two, long); await round(two, 'new'); assert.deepEqual(words(two), ['r1,r1!,other,other!,new,new!', 'other,other!,new,new!']);
  // Not rewound, and the body lost its end: the copy has it.
  const three = 'sess_old_kind_3', whole = file(three, [...row(1), ...row(2)]); fs.writeFileSync(at(three), whole); await api.loadSession(three); await damage(three, whole); fs.writeFileSync(at(three, '.messages.ndjson'), fs.readFileSync(at(three, '.messages.ndjson'), 'utf8').split('\n').slice(0, 2).join('\n') + '\n');
  now = await api.loadSession(three); assert.equal(now.messages.length, 4); await round(three, 'new'); assert.equal(words(three)[0], 'r1,r1!,r2,r2!,new,new!');
});

test('what was seen later, and where the thread was put later, is not about the older file', async () => {
  for (const last of [3, 9]) {   // 3: the next round has the same number as the last one that the program remembers
    const id = await thread(2); await api.saveSession(Object.assign(await api.loadSession(id), { seenTurnSeq: 1, missionId: 'one' })); await settle(); const old = copy(id); for (let n = 3; n <= last; n += 1) await round(id, 'r' + n);
    api.sessionSeenHighWater.set(id, last); api.notePlace(id, { archivedTurnSeq: last, missionId: 'two' }); await api.saveSession(await api.loadSession(id)); assert.deepEqual([head(id).seenTurnSeq, api.sessionIsArchived(head(id)), head(id).missionId], [last, true, 'two']);
    await putBack(id, old); await round(id, 'new'); assert.deepEqual([head(id).turnSeq, head(id).seenTurnSeq, api.sessionIsArchived(head(id)), head(id).missionId], [3, 1, false, 'one'], 'the new answer was not looked at, and the thread is in the list');
  }
  // Moved and put away after that: two that had read it before take neither back.
  const id = await thread(2); await api.saveSession(Object.assign(await api.loadSession(id), { missionId: 'one' })); await settle(); const old = copy(id); await round(id, 'r3'); await putBack(id, old);
  const both = [await api.loadSession(id), await api.loadSession(id)]; await api.changeSessionHead(id, now => { now.missionId = 'two'; now.archivedTurnSeq = 2; }, () => api.notePlace(id, { missionId: 'two', archivedTurnSeq: 2 })); for (const one of both) await api.saveSession(one);
  assert.deepEqual([head(id).missionId, api.sessionIsArchived(head(id))], ['two', true]);
});

const rewind = async (id, count, told = count) => { const chat = await api.loadSession(id); chat.messages.length = count; chat.providerHistory.length = told; if (!told) chat.providerHistoryCursor = 0; return api.saveSession(chat, { rewindBump: true, throwIfStale: true }); };
test('an older file from before a rewind: what is said is kept, and it can be rewound', async () => {
  const id = await thread(2), old = copy(id); await round(id, 'r3'); await rewind(id, 4); assert.equal(head(id).rewindGen, 1); await putBack(id, old); await round(id, 'new'); const all = 'r1,r1!,r2,r2!,new,new!'; assert.deepEqual(words(id), [all, all]);
  await rewind(id, 4); assert.deepEqual([words(id)[0], head(id).rewindGen], ['r1,r1!,r2,r2!', 1]); await putBack(id, old); await rewind(id, 2); assert.equal(words(id)[0], 'r1,r1!', 'also when it is the first thing that is done');
});

test('a rewind that stands in line is no older file, whoever reads the thread just then', async () => {
  const id = await thread(3), now = await api.loadSession(id); now.messages.length = 2; now.providerHistory.length = 2;
  let free, reads = 0; const real = api.__eval('readSessionHeadText'), set = api.__eval('(work => { readSessionHeadText = work; })'), line = new Promise(done => { free = done; }); api.sessionWriteChains.set(id, line);
  const goes = api.saveSession(now, { rewindBump: true }); for (const end = Date.now() + 5000; !api.sessionRewindGenHighWater.get(id) && Date.now() < end;) await new Promise(setImmediate);
  set(one => { reads += 1; return real(one); }); const late = api.loadSession(id); try { for (const end = Date.now() + 5000; !reads && Date.now() < end;) await new Promise(setImmediate); await new Promise(done => setTimeout(done, 300)); } finally { set(real); free(); }
  await goes; assert.ok(reads); assert.equal(api.sessionRewindGenHighWater.get(id), 1); assert.equal((await late).messages.length, 2); assert.deepEqual(words(id), ['r1,r1!', 'r1,r1!']);
});

test('a round that is just being written is no older file either', async () => {
  const id = await thread(3), now = await api.loadSession(id); now.turnSeq = 4; now.messages.push({ role: 'user', content: 'r4', turnSeq: 4 }); now.providerHistory.push({ role: 'user', content: 'r4' });
  // The head is read before it is written anew, and looked at when the number of the new one is known and the writing has not ended.
  const mark = () => api.sessionRoundHighWater.get(id), hooks = ['writeSessionHead', 'retireBodyBackup', 'readSessionHeadText'], real = Object.fromEntries(hooks.map(name => [name, api.__eval(name)])), set = api.__eval('(all => { ({ writeSessionHead, retireBodyBackup, readSessionHeadText } = all); })');
  const until = async look => { for (const end = Date.now() + 5000; !look() && Date.now() < end;) await new Promise(setImmediate); }; let begun = false, had = false, over = false;
  set({ async writeSessionHead(...all) { begun = true; await until(() => had); return real.writeSessionHead(...all); }, async retireBodyBackup(...all) { await until(() => over); return real.retireBodyBackup(...all); },
    async readSessionHeadText(one) { const text = await real.readSessionHeadText(one); if (begun && !had) { had = true; await until(() => mark() === 4); } return text; } });
  try { const goes = api.saveSession(now); await until(() => begun); await Promise.race([api.loadSession(id), new Promise(done => setTimeout(done, 500))]); assert.ok(had); assert.equal(mark(), 4); over = true; await goes; } finally { over = true; set(real); }
  await settle(); assert.equal(mark(), 4); assert.equal(words(id)[1], 'r1,r1!,r2,r2!,r3,r3!,r4');
});

test('a round that begins while the words before it are still being written is no older file: the live choices stay', async () => {
  const id = await thread(2), chat = await api.loadSession(id), settlers = api.__eval('turnSettlers'), gate = Promise.withResolvers(), watch = api.__eval('stewardWatchOf');
  const real = api.__eval('writeSessionHead'), set = api.__eval('(work => { writeSessionHead = work; })');
  settlers.set(id, { promise: gate.promise });
  try {
    await meta(id, { stewardWatch: true }); assert.equal(head(id).stewardWatch, undefined, 'the head hears of it after the round');
    set(async (...all) => { chat.turnSeq = 3; return real(...all); });      // the number that the next save will carry
    try { await api.saveSession(chat); } finally { set(real); }
    await api.loadSession(id); assert.equal(watch(head(id)), true, 'the file is the one that was written last');
  } finally { settlers.delete(id); gate.resolve(); await api.__eval('sessionMetaDeferChains').get(id); }
  assert.equal(head(id).stewardWatch, true);
});

test('a copy in memory that is older than the file still takes nothing back', async () => {
  const id = await thread(2), stale = await api.loadSession(id); stale.messages[0].content = 'r1 heard'; await round(id, 'r3'); stale.pinned = true; await api.saveSession(stale);
  const all = 'r1,r1!,r2,r2!,r3,r3!'; assert.deepEqual([words(id), head(id).turnSeq, head(id).pinned], [[all + ',r1 heard', all], 3, true]);
  const late = await api.loadSession(id); await rewind(id, 2); late.messages.push({ role: 'user', content: 'late' }); await api.saveSession(late); assert.deepEqual(words(id), ['r1,r1!', 'r1,r1!'], 'read before the rewind');
});
