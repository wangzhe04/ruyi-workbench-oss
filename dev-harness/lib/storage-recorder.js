'use strict';
// Child process of ../storage-differential.js: works on one data folder with ONE version of server.js and writes down what can be seen:
// every answer, every change of a file in its order (what, where, which bytes), and which files were opened to be read.
//   node storage-recorder.js <job.json>     job: { server, root, part, fault, out, seed, rounds, who, count }
// part   'work'   the calls of the program that write each kind of file, one after the other (STEPS below)
//        'after'  a new start on a folder that `work` left behind, perhaps in the middle of a write: read everything, write everything again
//        'stores' the shared layer alone, with every kind of old file, and logs with random steps
//        'together' one of several programs at the same time in the same folder; the parent counts the rows afterwards
// fault  { kind: 'die' | 'dieAfter' | 'full', path, nth }   at the nth change of this file: the program is gone after half of the bytes, or right
//        after the change; or the disk is full after half of the bytes, for this one change
//        { kind: 'held', path, step }                      another program holds this file as long as the step lasts
// Clock and random numbers are fixed, so that only the version differs.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib');
const { releaseEnvironment } = require('./release-checks'), { dice } = require('./turn-scripts'), maker = require('./sealed-data-maker');

const START = Date.UTC(2027, 2, 3, 2, 0, 0), clock = { now: START };
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16);
// With which of its codes sealed data is refused, a complete one or one that was cut off, is no difference.
const REFUSED = /work_data_(?:key\.absent|store\.(?:downgrade_refused|chunked_unsupported|corrupt)|journal\.downgrade_refused)/;
// What is made of the time or the number that Windows gives a file is another one in every run: the note of a folder, the place of a file that can be
// undone, and in the overview the stamps of its sources.
const steady = (name, bytes) => /\/folder\.json$/.test(name) ? Buffer.from(bytes.toString('utf8').replace(/"(file|born)": "\d+"/g, '"$1": "x"'))
  : /^checkpoints\/.*\/(?:index|reverts)\.json$/.test(name) ? Buffer.from(bytes.toString('utf8').replace(/"(\w*[tT]arget\w*)":"[0-9a-f]{64}"/g, '"$1":"x"'))
    : /projection-index\.json$/.test(name) ? withoutStamps(bytes) : /^logs\//.test(name) ? Buffer.from(bytes.toString('utf8').replace(new RegExp(REFUSED, 'g'), 'refused')) : bytes;
const withoutStamps = bytes => { try { return Buffer.from(JSON.stringify(JSON.parse(bytes.toString('utf8')), (key, value) => /^(?:sources|\w*[sS]tamp|\w*[rR]evision|estimatedBytes)$/.test(key) ? undefined : value)); } catch { return bytes; } };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ----- a fixed clock, fixed ids -----------------------------------------------------------------------------------------------------
function fixTheWorld(seed) {
  const Real = Date, realBytes = crypto.randomBytes; let names, temps, chance; const again = from => { names = dice(from); temps = dice(from + 1); chance = dice(from + 2); }; again(seed);
  global.Date = class Date extends Real { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } };
  Math.random = () => chance.upTo(2 ** 30) / 2 ** 30;
  // Four bytes are the name of a temporary file. They come out of their own box: a write more or less does not change an id.
  crypto.randomBytes = (n, done) => { if (done) return realBytes(n, done); const from = n === 4 ? temps : names, out = Buffer.alloc(n); for (let i = 0; i < n; i++) out[i] = from.upTo(256); return out; };
  crypto.randomUUID = () => crypto.randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  return again;
}

// ----- every change of a file goes through here ---------------------------------------------------------------------------------------
function watchFiles(job, data) {
  const log = [], seen = new Map(), reads = new Set(), state = { step: '', log, reads, fault: job.fault || null, hit: false, fresh() { seen.clear(); log.length = 0; } };
  const clean = name => name.replace(/\.\d+\.[0-9a-f]{8}\.tmp$/, '.TMP');
  const inside = file => { if (typeof file !== 'string') return null; const rel = path.relative(data, file); return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? clean(rel.split(path.sep).join('/')) : null; };
  // The temporary file of a write counts as the file that it will be.
  const base = rel => rel.replace(/\.TMP$/, '');
  const held = rel => {
    if (state.fault?.kind !== 'held' || state.fault.step !== state.step || base(rel) !== state.fault.path) return false;
    state.hit = true;
    return true;
  };
  const busy = code => Object.assign(new Error(code + ': held by another program'), { code });
  const gone = () => { process.reallyExit(77); };
  const note = (op, rel, bytes) => {
    const key = base(rel), at = state.step + '\0' + key, nth = (seen.get(at) || 0) + 1; seen.set(at, nth);
    const same = bytes === null ? null : steady(key, bytes); log.push([state.step, op, rel, same === null ? '' : same.length + ':' + sha(same)]);
    const f = state.fault, hit = f && state.step && f.path === key && f.nth === nth && f.kind !== 'held'; if (hit) state.hit = true;
    return hit ? f.kind : '';
  };
  const bytesOf = async value => typeof value === 'string' ? Buffer.from(value) : value && typeof value[Symbol.asyncIterator] === 'function' ? Buffer.concat(await (async () => { const parts = []; for await (const part of value) parts.push(Buffer.from(part)); return parts; })()) : Buffer.from(value);
  const real = { ...fsp };
  const put = (op, how) => async (file, value, options) => {
    const rel = inside(file); if (rel === null) return real[how](file, value, options);
    if (held(rel) && !rel.endsWith('.TMP')) throw busy('EBUSY');
    const bytes = await bytesOf(value), fault = note(op, rel, bytes);
    if (fault === 'die' || fault === 'full') { await real[how](file, bytes.subarray(0, bytes.length >> 1), options); if (fault === 'die') gone(); throw busy('ENOSPC'); }
    await real[how](file, bytes, options); if (fault === 'dieAfter') gone();
  };
  const move = (op, where = 0) => async (...args) => {
    const rel = inside(args[where]); if (rel === null) return real[op](...args);
    if (held(rel) || typeof args[1] === 'string' && inside(args[0]) && held(inside(args[0]))) throw busy(op === 'rename' ? 'EPERM' : 'EBUSY');
    const from = op === 'rename' && inside(args[0]), fault = note(op, rel, op === 'truncate' ? Buffer.from(String(args[1] || 0)) : from ? Buffer.from(from) : null);
    if (fault === 'die') gone(); if (fault === 'full') throw busy('ENOSPC');
    const answer = await real[op](...args); if (fault === 'dieAfter') gone(); return answer;
  };
  const look = how => async (file, ...rest) => { const rel = inside(file); if (rel !== null) { if (held(rel)) throw busy('EBUSY'); reads.add(state.step + '\0' + rel); } return real[how](file, ...rest); };
  fsp.writeFile = put('write', 'writeFile'); fsp.appendFile = put('append', 'appendFile');
  for (const op of ['unlink', 'rm', 'rmdir', 'truncate']) fsp[op] = move(op);
  for (const op of ['rename', 'copyFile', 'link']) fsp[op] = move(op, 1);
  fsp.readFile = look('readFile');
  fsp.open = async (file, flags = 'r', mode) => {
    const rel = inside(file); if (rel === null || flags === 'r') return look('open')(file, flags, mode);
    if (held(rel)) throw busy('EBUSY');
    const handle = await real.open(file, flags, mode), write = handle.writeFile.bind(handle);
    const truncate = handle.truncate.bind(handle);
    handle.truncate = async length => {
      const fault = note('truncate', rel, Buffer.from(String(length || 0)));
      if (fault === 'full') throw busy('ENOSPC');
      await truncate(length);
      if (fault === 'dieAfter') gone();
    };
    handle.writeFile = async (value, options) => { const bytes = await bytesOf(value), fault = note('write', rel, bytes); if (fault === 'die' || fault === 'full') { await write(bytes.subarray(0, bytes.length >> 1), options); if (fault === 'die') gone(); throw busy('ENOSPC'); } await write(bytes, options); if (fault === 'dieAfter') gone(); };
    return handle;
  };
  return state;
}

// ----- the program ----------------------------------------------------------------------------------------------------------------------
const NAMES = ['paths', 'readConfig', 'writeConfig', 'ensureDirs', 'createSession', 'loadSession', 'saveSession', 'mutateSession', 'deleteSession', 'listSessions', 'flushSessionIndex', 'invalidateSessionIndex', 'sessionPath', 'sessionBodyPaths',
  'sessionBodyState', 'readCommittedSessionMessageTail', 'readSessionScratchpad', 'updateSessionScratchpad', 'writeSessionNotes', 'readSessionNotes', 'appendMissionChangeRecord', 'readMissionChangesWithMeta', 'missionChangeFilePath', 'appendIntervention', 'readInterventions',
  'compactInterventionJournal', 'interventionFilePath', 'journalRecord', 'journalRecordMany', 'journalReadIndex', 'journalBytesImage', 'journalReadBefore', 'journalReadHistory', 'journalDropEntries', 'journalRollback', 'journalRevertLogRead', 'journalRevertNoticesPeek', 'journalRevertNoticesAck', 'journalGlobalSweep', 'journalDir',
  'writeHistorySnapshot', 'rewindSession', 'saveMemory', 'readMemoryItem', 'loadMemoryRegistry', 'deleteMemory', 'touchMemoryUsage', 'proposeMemoryRelation', 'confirmMemoryRelation', 'readMemoryRelations', 'readMemoryProposalState', 'writeMemoryProposalState', 'syncAgentInstructionImports',
  'saveUserPlaybook', 'loadAllPlaybooks', 'deleteUserPlaybook', 'saveAgentWorkflow', 'getAgentWorkflowLayers', 'deleteAgentWorkflow', 'createMissionContainer', 'patchMissionContainer', 'listMissionContainers', 'missionContainerPath', 'saveAgentRun', 'listAgentRuns', 'listAgentRunDigests', 'agentRunFile',
  'appendAgentRunEvent', 'flushAgentRunEvents', 'readAgentRunEvents', 'syncRunEventSeq', 'agentRunEventsFile', 'EventStreamHooks', 'logEvent', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'storageSweep', 'recordEngineTranscript', 'engineTranscriptCwd', 'voiceLexiconUpdate', 'voiceLexiconRead',
  'persistBackgroundJob', 'readBackgroundJobs', 'writeWebCache', 'readWebCache', 'writeSkillImportRecord', 'readSkillImportRecord', 'setProxyModelsCache', 'getProxyModelsCache', 'writeMigrationLog', 'migrationLogs', 'getPretenderProjectionIndex', 'pretenderIndexPath', 'pretenderIndexRuntime', 'writePretenderIndexFile',
  'stewardLoadState', 'stewardAppendInboxRows', 'stewardReadInboxRows', 'stewardInboxCounts', 'stewardMaintainInbox', 'stewardSaveCursor', 'stewardRuntime', 'stewardInboxPath', 'stewardAppendDecision', 'stewardDecisionsRead', 'stewardMutateMemory', 'stewardReadMemoryStore', 'stewardArchiveConversation',
  'ensureStewardSession', 'schedulerLoad', 'schedulerSaveTasks', 'schedulerAppendFire', 'schedulerReadFireRows', 'schedulerFirePreflight', 'schedulerRuntime', 'schedulerTasksPath', 'schedulerFiresPath', 'normalizeSchedulerTask', 'refuseSealedSessionHead', 'markInterruptedInterventions', 'safeJsonParse'];
function program(job) {
  const { loadServerInternals } = require('./server-internals'), source = fs.readFileSync(job.server, 'utf8');
  return loadServerInternals(NAMES, { withEval: true, transform: () => source });
}

const at = n => new Date(START + n * 1000).toISOString();
const chat = (n, text) => ({ role: n % 2 ? 'assistant' : 'user', id: 'm' + n, turnSeq: 1 + (n >> 1), createdAt: at(n), content: text || 'line ' + n + ' 中文 ' + 'x'.repeat(n % 3 ? 20 : 6000) });
const run = (session, id, status, n) => ({ id, sessionId: session, status, title: id, nodes: [{ id: 'n1', status }], createdAt: at(n), updatedAt: at(n), completedAt: at(n) });
const task = n => ({ id: 'task_' + n, title: 'task ' + n, enabled: true, payload: { kind: 'reminder', text: 'look ' + n }, schedule: { kind: 'daily', at: '09:0' + n, tz: 'UTC' }, createdAt: at(n), updatedAt: at(n) });
const inbox = (n, session) => ({ inboxSeq: n, at: at(n), kind: n % 2 ? 'done' : 'failed', sessionId: session, payload: { summary: 'row ' + n } });

// Each step returns what the caller gets. `s` goes from one step to the next; everything in it can also be found again after a new start.
const STEPS = {
  async chats(a, s) {
    const one = await a.createSession({ title: 'first', cwd: s.work }); s.one = one.id;
    for (let n = 0; n < 6; n++) { one.messages.push(chat(n)); one.providerHistory.push({ role: chat(n).role, content: chat(n).content }); if (n % 2) await a.saveSession(one); }
    one.messages[3].content = 'changed in the middle'; await a.saveSession(one);
    a.sessionBodyState.delete(one.id); const back = await a.loadSession(one.id); back.messages.push(chat(6)); await a.saveSession(back);
    await a.mutateSession(one.id, fresh => { fresh.title = 'renamed'; });
    const tail = await a.readCommittedSessionMessageTail(one.id, 9000);
    return [back.messages.length, tail && [tail.complete, tail.messages.length], (await a.loadSession(one.id)).messages.map(m => m.content.length)];
  },
  async oldChat(a, s) {
    const id = 'sess_' + 'a'.repeat(16); s.old = id;
    fs.writeFileSync(a.sessionPath(id), JSON.stringify({ id, title: 'of 1.8', cwd: s.work, createdAt: at(1), updatedAt: at(1), messages: [chat(0), chat(1)], providerHistory: [{ role: 'user', content: 'x' }] }, null, 1));
    await a.invalidateSessionIndex(); const loaded = await a.loadSession(id); await a.saveSession(loaded); await a.loadSession(id); const again = await a.loadSession(id);
    return [again.messages.length, again.storageVersion, (await a.listSessions()).length];
  },
  async list(a, s) {
    for (let n = 0; n < 3; n++) { const made = await a.createSession({ title: 'more ' + n, cwd: s.work }); if (n === 2) s.last = made.id; }
    await a.flushSessionIndex(); await a.deleteSession(s.last); await a.flushSessionIndex(); return (await a.listSessions()).map(row => [row.id, row.title]);
  },
  async notes(a, s) {
    const session = { id: s.one };
    await a.updateSessionScratchpad(session, rows => ({ changed: true, entries: [...rows, { key: 'k1', text: 'draft', at: at(1) }] }));
    await a.updateSessionScratchpad(session, rows => ({ changed: true, entries: [...rows, { key: 'k2', text: 'zwei\nlines', at: at(2) }] }));
    await a.writeSessionNotes(s.one, '# notes\n- one'); return [await a.readSessionScratchpad(s.one), await a.readSessionNotes(s.one)];
  },
  async sideLogs(a, s) {
    for (let n = 1; n <= 3; n++) await a.appendMissionChangeRecord(s.one, { seq: n, type: 'progress', at: at(n), text: 'change ' + n });
    for (let n = 1; n <= 3; n++) await a.appendIntervention(s.one, { id: 'iv' + (n % 2), sessionId: s.one, type: 'question', status: n === 3 ? 'answered' : 'pending', requestedAt: at(n), interventionVersion: n });
    fs.appendFileSync(a.interventionFilePath(s.one), '{"id":"half'); fs.appendFileSync(a.missionChangeFilePath(s.one), '{"seq":4,"ha');
    await a.appendIntervention(s.one, { id: 'iv3', sessionId: s.one, type: 'question', status: 'pending', requestedAt: at(9), interventionVersion: 1 });
    await a.appendMissionChangeRecord(s.one, { seq: 4, type: 'progress', at: at(4), text: 'change 4' });
    const packed = await a.compactInterventionJournal(s.one, { force: true }); return [packed, await a.readInterventions(s.one), await a.readMissionChangesWithMeta(s.one, 4)];
  },
  async undo(a, s) {
    const file = path.join(s.work, 'a.txt'), other = path.join(s.work, 'b.txt'); fs.writeFileSync(file, 'one'); fs.writeFileSync(other, 'b');
    const answers = [await a.journalRecord(s.one, 1, 'file_write', file, 'modify', Buffer.from('one'))]; fs.writeFileSync(file, 'two');
    answers.push(await a.journalRecordMany(s.one, 1, [{ tool: 'file_write', filePath: other, op: 'delete', beforeContent: 'b' }, { tool: 'file_write', filePath: path.join(s.work, 'c.txt'), op: 'create', beforeContent: null }]));
    const sure = path.join(s.work, 'e.txt'); fs.writeFileSync(sure, 'e2'); answers.push(await a.journalRecordMany(s.one, 1, [{ tool: 'file_write', filePath: sure, op: 'modify', beforeContent: Buffer.from('e1'), confirmed: true, afterImage: a.journalBytesImage(Buffer.from('e2')) }]));
    answers.push(await a.journalDropEntries(s.one, 1, 'file_write', [path.join(s.work, 'c.txt')], [2]));
    answers.push(await a.writeHistorySnapshot(s.one, 1, [chat(0), chat(1)], false), await a.writeHistorySnapshot(s.one, 1, [chat(0), chat(2)], true));
    const index = await a.journalReadIndex(s.one); answers.push(index.map(row => [row.turnSeq, row.entrySeq, row.op]), String(await a.journalReadBefore(s.one, 1, 0)));
    answers.push(await a.journalRollback(s.one, 1, 0), fs.readFileSync(file, 'utf8'), await a.journalRollback(s.one, 1, 3), fs.readFileSync(sure, 'utf8'), await a.journalRevertNoticesPeek(s.one).catch(error => error.code), await a.journalGlobalSweep());
    return answers;
  },
  async rewind(a, s) {
    const two = await a.createSession({ title: 'to undo', cwd: s.work }); s.two = two.id; const file = path.join(s.work, 'd.txt'); fs.writeFileSync(file, 'before'); two.turnSeq = 2; two.messages.push(chat(0), chat(1), chat(2), chat(3)); await a.saveSession(two);
    fs.writeFileSync(file, 'after'); await a.journalRecordMany(two.id, 2, [{ tool: 'file_write', filePath: file, op: 'modify', beforeContent: Buffer.from('before'), confirmed: true, afterImage: a.journalBytesImage(Buffer.from('after')) }]); const answer = await a.rewindSession(two.id, 2, true);
    return [answer.ok, answer.error, (await a.loadSession(two.id)).messages.length, fs.readFileSync(file, 'utf8')];
  },
  async memories(a, s) {
    for (const id of ['one', 'two', 'three']) await a.saveMemory({ id, scope: 'global', name: id, body: 'body "workData": 2 ' + id }, s.work);
    await a.saveMemory({ id: 'mine', scope: 'project', name: 'mine', body: 'body mine' }, s.work); await a.saveMemory({ id: 'one', scope: 'global', name: 'one', body: 'second body' }, s.work);
    const made = await a.proposeMemoryRelation({ type: 'supports', from: 'one', to: 'two', scope: 'global' }, s.work); await a.confirmMemoryRelation(made.relation?.id, s.work);
    await a.touchMemoryUsage([{ id: 'one', scope: 'global' }], s.work); await a.deleteMemory('three', 'global', s.work);
    await a.writeMemoryProposalState(s.one, { lastEvaluatedTurn: 2, current: { id: 'p1', text: 'x' }, history: [{ id: 'p0' }] }); fs.writeFileSync(path.join(process.env.CODEX_HOME, 'AGENTS.md'), '# Rules\n\nAlways test.\n');
    const imported = await a.syncAgentInstructionImports({ auto: true });
    return [(await a.loadMemoryRegistry(s.work)).map(row => row.id).sort(), await a.readMemoryItem('one', 'global', s.work), await a.readMemoryRelations('global', s.work), await a.readMemoryProposalState(s.one), (imported.sources || []).map(row => [row.key, row.status])];
  },
  async plans(a, s) {
    await a.saveUserPlaybook({ id: 'book-one', title: 'one', promptTemplate: 'do', description: 'x' }); await a.saveUserPlaybook({ id: 'book-one', title: 'again', promptTemplate: 'do', description: 'x' }); await a.saveUserPlaybook({ id: 'book-two', title: 'two', promptTemplate: 'do', description: 'x' }); await a.deleteUserPlaybook('book-two');
    await a.saveAgentWorkflow('personal', s.work, { id: 'flow-one', title: 'one', nodes: [{ id: 'n1', task: 'x', role: 'general' }] });
    const made = await a.createMissionContainer({ title: 'm1', cwd: s.work }); await a.patchMissionContainer(made.mission.missionId, { title: 'm1 changed', acceptance: [{ text: 'done', done: true }] });
    return [(await a.loadAllPlaybooks()).filter(row => !row.builtin).map(row => row.title), (await a.getAgentWorkflowLayers(s.work)).saved, (await a.listMissionContainers()).map(row => row.title)];
  },
  async runs(a, s) {
    const live = run(s.one, 'run_a1', 'running', 1); await a.saveAgentRun(live);
    for (let n = 0; n < 4; n++) a.appendAgentRunEvent(live, { type: 'step', n, text: '事件 ' + n }); await a.flushAgentRunEvents('run_a1');
    fs.appendFileSync(a.agentRunEventsFile(s.one, 'run_a1'), '{"seq":5,"ha'); a.appendAgentRunEvent(live, { type: 'after a cut' }); await a.flushAgentRunEvents('run_a1');
    live.status = 'succeeded'; await a.saveAgentRun(live); await a.saveAgentRun(run(s.one, 'run_a2', 'failed', 2)); const second = run(s.one, 'run_a2', 'failed', 2); a.appendAgentRunEvent(second, { type: 'only' }); await a.flushAgentRunEvents('run_a2');
    const packed = await a.EventStreamHooks.archiveAgentRunEvents(s.one, 'run_a1'), read = await a.readAgentRunEvents(s.one, 'run_a1', 0, 50); await a.syncRunEventSeq(live, { unpack: true }); a.appendAgentRunEvent(live, { type: 'tried again' }); await a.flushAgentRunEvents('run_a1');
    return [packed, read, live.eventSeq, (await a.listAgentRuns(s.one)).map(row => [row.id, row.status]), await a.listAgentRunDigests(s.one), (await a.readAgentRunEvents(s.one, 'run_a1', 0, 50))];
  },
  async steward(a, s) {
    await a.stewardLoadState(); await a.stewardAppendInboxRows([inbox(1, s.one), inbox(2, s.one)]); a.stewardRuntime.inboxSeq = 2; await a.stewardSaveCursor([s.one], []);
    fs.appendFileSync(a.stewardInboxPath(), '{"inboxSeq":3,"ha'); await a.stewardAppendInboxRows([inbox(3, s.one)]);
    for (let n = 0; n < 3; n++) a.stewardAppendDecision({ tool: 'steward_x' + n, args: { token: 'secret', n }, targetSessionId: s.one }); await a.stewardDecisionsRead({});
    await a.stewardMutateMemory(store => { store.entries.push({ id: 'mem1', kind: 'preference', text: 'short answers', confidence: 0.9, createdAt: at(1), updatedAt: at(1), state: 'active' }); return { persist: true, result: 1 }; });
    const old = { ...inbox(4, s.one), at: new Date(START - 400 * 86400000).toISOString() }; await a.stewardAppendInboxRows([old, inbox(5, s.one)]); a.stewardRuntime.lastMaintenanceAt = 0; await a.stewardMaintainInbox(START + 86400000);
    const talk = (await a.ensureStewardSession(await a.readConfig())).session; if (talk) await a.mutateSession(talk.id, fresh => { fresh.messages.push(chat(0), chat(1)); }); const kept = await a.stewardArchiveConversation({ stewardConversationRetention: 'visit' }, at(0), {});
    return [(await a.stewardReadInboxRows()).map(row => row.inboxSeq), await a.stewardInboxCounts(), await a.stewardDecisionsRead({}), (await a.stewardReadMemoryStore()).entries.length, !!talk, kept.archived];
  },
  async schedule(a, s) {
    await a.schedulerLoad(); for (let n = 1; n <= 2; n++) { const made = a.normalizeSchedulerTask(task(n), START); if (made.ok) a.schedulerRuntime.tasks.push(made.task); } await a.schedulerSaveTasks();
    for (const phase of ['registered', 'running', 'finished']) await a.schedulerAppendFire({ taskId: 'task_1', runId: 'r1', occurrenceKey: 'o1', phase, sessionId: s.one });
    fs.appendFileSync(a.schedulerFiresPath(), '{"seq":9,"ha'); await a.schedulerFirePreflight(); await a.schedulerAppendFire({ taskId: 'task_1', runId: 'r2', occurrenceKey: 'o2', phase: 'registered' });
    return [(await a.schedulerReadFireRows()).map(row => [row.seq, row.phase]), a.schedulerRuntime.tasks.length];
  },
  async log(a) {
    fs.writeFileSync(path.join(a.paths.logs, 'workbench-2026-01-01.ndjson'), '{"ts":"x","kind":"old"}\n'); for (let n = 0; n < 3; n++) a.logEvent({ kind: 'probe', n }); await a.flushWorkbenchLogs();
    const swept = await a.storageSweep({ logsKeepDays: 7, agentRunEventsCompressDays: 0, engineTranscriptDays: 0, webcacheMaxEntries: 100, logsMaxBytes: 0 }, new Set(['logs'])).catch(error => error.code);
    return [(await a.readWorkbenchAudit(50)).filter(row => row.type === 'probe').length, swept?.actions?.map(row => [row.store, row.action, row.detail]) || swept];
  },
  async small(a, s) {
    await a.recordEngineTranscript('0f0f0f0f-1111-2222-3333-444444444444', s.work); await a.voiceLexiconUpdate(state => ({ ...state, terms: { ...state.terms, ruyi: { term: 'Ruyi', heard: ['ru yi'], n: 1, at: at(1) } } }));
    for (let n = 0; n < 2; n++) await a.persistBackgroundJob({ id: 'job' + n, sessionId: s.one, kind: 'command', shellId: 'sh' + n, name: 'x', status: 'succeeded', exitCode: 0, completedAt: at(n), output: 'ok' });
    await a.writeWebCache({ url: 'https://example.invalid/a', title: 't', text: 'body', ts: at(1) }); const skill = path.join(a.paths.data, 'skills', 'one'); fs.mkdirSync(skill, { recursive: true });
    await a.writeSkillImportRecord(skill, { schema: 1, source: 'codex', plugin: '', sourcePath: 'x', importedAt: at(1), sourceTreeHash: 'a', copyTreeHash: 'b' }, 'one');
    await a.setProxyModelsCache([{ id: 'model-a' }]); await a.setProxyModelsCache([{ id: 'model-a' }, { id: 'model-b', label: 'B' }]); fs.mkdirSync(path.join(a.paths.data, 'migrations'), { recursive: true });
    await a.writeMigrationLog({ schema: 1, id: '2027-03-03T02-00-00-000Z', items: [] }); const board = await a.getPretenderProjectionIndex(); await a.pretenderIndexRuntime.writeChain;
    return [await a.engineTranscriptCwd('0f0f0f0f-1111-2222-3333-444444444444'), await a.voiceLexiconRead(), await a.readBackgroundJobs(s.one), await a.readWebCache('https://example.invalid/a'), await a.readSkillImportRecord(skill), await a.getProxyModelsCache(), (await a.migrationLogs()).length, board.sessions.length];
  },
  // Check that each encrypted file and its neighbours keep their bytes.
  async sealed(a, s) {
    const files = [], seal = (file, make) => { if (!fs.existsSync(file)) return; fs.writeFileSync(file, make(fs.readFileSync(file))); files.push([file, fs.readFileSync(file)]); }, whole = id => body => maker.whole(body, id), pieces = id => body => maker.chunked(body, id);
    const three = await a.createSession({ title: 'sealed words', cwd: s.work }); three.messages.push(chat(0), chat(1)); await a.saveSession(three); const words = a.sessionBodyPaths(three.id).messages, rows = fs.readFileSync(words, 'utf8').split('\n');
    seal(words, () => maker.row(rows[0], maker.session(three.id, 'messages', 0)) + rows[1] + '\n'); seal(a.sessionPath(s.two), whole({ purpose: 'session', scopeId: 'sessions', recordId: s.two, schema: 2 }));
    seal(a.stewardInboxPath(), body => body + maker.row('{"inboxSeq":9,"kind":"done"}', { purpose: 'queue', scopeId: 'steward', recordId: 'steward-inbox:9', seq: 9 })); seal(a.schedulerFiresPath(), body => body + maker.row('{"seq":9}', { purpose: 'task', scopeId: 'scheduler-global', recordId: 'scheduler-fires:9', seq: 9 }).slice(0, -1));
    seal(a.schedulerTasksPath(), pieces({ purpose: 'task', scopeId: 'scheduler', recordId: 'scheduler-tasks' })); seal(path.join(a.journalDir(s.one), 'index.json'), pieces({ purpose: 'session', scopeId: s.one, recordId: 'journal-index' })); seal(path.join(a.journalDir(s.one), '1-1.gz'), body => maker.binary(body, { purpose: 'session', scopeId: s.one, recordId: '1-1.gz' }));
    seal(a.agentRunFile(s.one, 'run_a2'), pieces({ purpose: 'task', scopeId: s.one, recordId: 'agent-run:run_a2' })); seal(a.interventionFilePath(s.one), body => body + maker.row('{"id":"iv9"}', maker.session(s.one, 'interventions', 9)));
    for (const mission of await a.listMissionContainers()) seal(a.missionContainerPath(mission.missionId), pieces({ purpose: 'task', scopeId: mission.missionId, recordId: 'mission-container' }));
    a.sessionBodyState.clear(); a.schedulerRuntime.loaded = false; a.stewardRuntime.loaded = false; await a.flushSessionIndex(); await a.invalidateSessionIndex(); const said = async work => { try { return [await work()].map(value => value === undefined ? null : typeof value === 'object' && value ? 'ok' : value); } catch (error) { return 'refused ' + /^work_data/.test(String(error?.code)); } };
    const answers = [(await a.listSessions()).length]; for (const work of [() => a.loadSession(three.id), () => a.loadSession(s.two), () => a.stewardAppendInboxRows([inbox(20, s.one)]), () => a.stewardReadInboxRows(), () => a.schedulerAppendFire({ taskId: 'task_1', phase: 'registered' }), () => a.schedulerReadFireRows(), () => a.schedulerLoad(),
      () => a.journalReadIndex(s.one), () => a.journalReadBefore(s.one, 1, 1), async () => (await a.journalRecord(s.one, 3, 'file_write', path.join(s.work, 'a.txt'), 'modify', 'x')).ok, () => a.saveAgentRun(run(s.one, 'run_a2', 'stopped', 4)), async () => (await a.listAgentRuns(s.one)).length, async () => (await a.listMissionContainers()).length,
      () => a.appendIntervention(s.one, { id: 'iv10', sessionId: s.one, type: 'question', status: 'pending', requestedAt: at(9), interventionVersion: 1 }), () => a.readInterventions(s.one), () => a.compactInterventionJournal(s.one, { force: true }), () => a.refuseSealedSessionHead(a.sessionPath(s.two))]) answers.push(await said(work));
    return [answers, files.filter(([file, bytes]) => !fs.readFileSync(file).equals(bytes)).map(([file]) => path.relative(a.paths.data, file))];
  },
};
// After a new start: what is there, and does the next write work?
async function lookAgain(a, s) {
  const ids = fs.existsSync(a.paths.sessions) ? fs.readdirSync(a.paths.sessions).filter(name => /^sess_[0-9a-f]{16}\.json$/.test(name)).map(name => name.slice(0, -5)).sort() : [], out = {};
  const ask = async (name, work) => { try { out[name] = await work(); } catch (error) { out[name] = 'error ' + String(error.code || error.message).replace(REFUSED, 'refused'); } }; s.one = ids[0] || 'sess_' + 'b'.repeat(16);
  await ask('list', async () => (await a.listSessions()).map(row => [row.id, row.title]));
  for (const id of ids) await ask('chat ' + id, async () => { const chat_ = await a.loadSession(id); if (!chat_) return null; const had = [chat_.title, chat_.messages.length, chat_.providerHistory.length]; chat_.messages.push(chat(8)); await a.saveSession(chat_); return [...had, (await a.loadSession(id)).messages.length, (await a.journalReadIndex(id)).length, await a.readSessionScratchpad(id), await a.readInterventions(id), (await a.listAgentRuns(id)).map(row => [row.id, row.status]), await a.readBackgroundJobs(id)]; });
  await ask('undo', async () => a.journalRecord(s.one, 5, 'file_write', path.join(s.work, 'z.txt'), 'modify', 'z'));
  for (const id of ids) await ask('events ' + id, async () => { const rows = []; for (const row of await a.listAgentRuns(id)) { const live = { ...row, eventSeq: 0 }; await a.syncRunEventSeq(live, { unpack: true }); a.appendAgentRunEvent(live, { type: 'after the start' }); await a.flushAgentRunEvents(row.id); rows.push([row.id, live.eventSeq, (await a.readAgentRunEvents(id, row.id, 0, 50)).events?.length]); } return rows; });
  await ask('memory', async () => { await a.saveMemory({ id: 'later', scope: 'global', name: 'later', body: 'later' }, s.work); return [(await a.loadMemoryRegistry(s.work)).map(row => row.id).sort(), (await a.readMemoryRelations('global', s.work)).length]; });
  await ask('usage', () => a.touchMemoryUsage([{ id: 'later', scope: 'global' }], s.work)); await ask('plans', async () => { await a.saveUserPlaybook({ id: 'book-one', title: 'later', promptTemplate: 'do', description: 'x' }); return [(await a.loadAllPlaybooks()).filter(row => !row.builtin).map(row => row.title), (await a.getAgentWorkflowLayers(s.work)).saved, (await a.listMissionContainers()).map(row => row.title)]; });
  await ask('steward', async () => { await a.stewardLoadState(); const n = a.stewardRuntime.inboxSeq + 1; await a.stewardAppendInboxRows([inbox(n, s.one)]); a.stewardRuntime.inboxSeq = n; await a.stewardSaveCursor([s.one], []); a.stewardAppendDecision({ tool: 'steward_later' }); return [(await a.stewardReadInboxRows()).map(row => row.inboxSeq), await a.stewardDecisionsRead({}), await a.stewardMutateMemory(store => ({ persist: true, result: store.entries.length }))]; });
  await ask('schedule', async () => { await a.schedulerLoad(); await a.schedulerFirePreflight(); await a.schedulerAppendFire({ taskId: 'task_1', runId: 'r9', occurrenceKey: 'o9', phase: 'registered' }); await a.schedulerSaveTasks(); return [(await a.schedulerReadFireRows()).map(row => [row.seq, row.phase]), a.schedulerRuntime.tasks.length, a.schedulerRuntime.lastError]; });
  await ask('small', async () => { await a.voiceLexiconUpdate(state => ({ ...state, terms: { ...state.terms, later: { term: 'Later', n: 1, at: at(1) } } })); await a.recordEngineTranscript('1f0f0f0f-1111-2222-3333-444444444444', s.work); await a.setProxyModelsCache([{ id: 'model-z' }]); return [Object.keys((await a.voiceLexiconRead()).terms || {}), (await a.migrationLogs()).length, await a.getProxyModelsCache()]; });
  await ask('board', async () => { const board = await a.getPretenderProjectionIndex(); await a.writePretenderIndexFile(a.pretenderIndexRuntime.value); return board.sessions.length; });   // it is written when the computer gets to it: here at once
  await a.flushSessionIndex().catch(() => {});   // the list is written a moment after a chat was saved: not whenever this computer gets to it
  await ask('log', async () => { a.logEvent({ kind: 'after the start' }); await a.flushWorkbenchLogs(); return (await a.readWorkbenchAudit(200)).map(row => row.type).filter(type => !/ms|time/.test(type)); });
  return out;
}

// ----- the layer alone --------------------------------------------------------------------------------------------------------------------
async function storesAlone(a, job, dir, held) {
  const { WorkDataStore: S, WorkDataJournals: J, atomicWriteJson } = a.__eval('({ WorkDataStore, WorkDataJournals, atomicWriteJson })'), die = dice(job.seed), rows = [];

  const result = async work => { try { const value = await work(); return { value: Buffer.isBuffer(value) ? value.toString('hex') : value === undefined ? null : JSON.parse(JSON.stringify(value)) }; } catch (error) { return { code: REFUSED.test(error.code || '') ? 'refused' : error.code || error.message }; } };
  const absent = async () => { throw Object.assign(new Error('work_data_key.absent'), { code: 'work_data_key.absent' }); };
  const one = async (label, before, work) => {
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); before(); const answers = await work(); held.fault = null;
    for (let look = 0; look < 40 && fs.readdirSync(dir).some(name => name.endsWith('.tmp')); look++) await sleep(5);   // a writer that failed takes its temporary file away on its own time
    rows.push([label, answers, Object.fromEntries(fs.readdirSync(dir).sort().map(name => [name.replace(/\.\d+\.[0-9a-f]{8}\.tmp$/, '.TMP'), fs.readFileSync(path.join(dir, name)).toString('hex')]))]);
  };
  const id = { purpose: 'session', scopeId: 's', recordId: 'r' }, two = JSON.stringify({ a: 1 }), piece = maker.chunked(two, id), file = path.join(dir, 'f.json'), rel = path.relative(a.paths.data, file).split(path.sep).join('/');
  const CONTENT = { missing: null, empty: '', space: '  \n', object: '{"schema":1,"items":[1,2]}', bom: '\uFEFF{"schema":1,"items":[3]}', wrongSchema: '{"schema":9}', array: '[1,2]', number: '42', half: '{"schema":1,"items":[1,', words: 'just words', nested: '{"schema":1,"items":[{"workData":2}]}',
    example: '{"schema":1,"note":"write \\"workData\\": 2 here"}', markdown: '---\nname: x\n---\nThe file has "workData": 2 in it', sealed: maker.whole(two, id), sealedLine: JSON.stringify(JSON.parse(maker.whole(two, id))), pieces: piece, cut: maker.whole(two, id).slice(0, 150), cutPieces: piece.slice(0, piece.length >> 1),
    escaped: maker.whole(two, id).replace('"workData"', '"w\\u006frkDat\\u0061"'), late: '{"a":1,"workData":2,"b":3}', arrayKey: '[{"workData":2}]', bomSealed: '\uFEFF' + JSON.stringify(JSON.parse(maker.whole(two, id))) };
  const faults = { '': null, held: { kind: 'held', step: 'stores', path: rel }, full: { kind: 'full', nth: 1, path: rel } };
  for (const [name, text] of Object.entries(CONTENT)) for (const [trouble, fault] of Object.entries(faults)) for (const kind of ['text', 'handsOn', 'markdown', 'create', 'createTrue', 'json', 'jsonFn', 'jsonStrict']) for (const act of ['read', 'write', 'readWriteRead']) {
    if (fault && text === null && trouble === 'held' || trouble === 'full' && act !== 'write') continue;
    await one(['store', kind, act, name, trouble].join(' '), () => { if (text !== null) fs.writeFileSync(file, text); held.fresh(); held.fault = fault; }, async () => {
      const notes = [], host = { ...id, file: () => file, schema: 1, keys: { snapshot: absent }, enabled: () => false, writeJson: atomicWriteJson, onCorrupt: () => notes.push('corrupt'), validateSealedText: () => true }, wide = { ...host, chunked: true, passReadError: true, maxPlaintextBytes: 1 << 20 };
      const items = { defaultValue: () => ({ schema: 1, items: [] }), sanitize: value => ({ ...value, items: Array.isArray(value.items) ? value.items : [] }), validate: value => Array.isArray(value.items), capacity: [{ path: 'items', max: 3 }], schemaVersion: 1 }, copy = async from => { await fsp.copyFile(from, from + '.kept'); };
      const store = kind === 'text' ? S.createText(host) : kind === 'handsOn' ? S.createText(wide) : kind === 'markdown' ? S.createText({ ...wide, legacyText: 'markdown' }) : kind === 'create' ? S.create({ ...host, prepare: value => { if (Array.isArray(value)) throw new Error('shape'); return value; }, defaultValue: () => ({ d: 1 }) })
        : kind === 'createTrue' ? S.create({ ...host, quarantine: true }) : S.createJson({ ...host, ...items, quarantine: kind === 'jsonFn' ? copy : true, strictRead: kind === 'jsonStrict' });
      const value = /^(?:create|json)/.test(kind) ? { items: [1, 2, 3, 4, 5] } : '{"new":true}', answers = [];
      if (act !== 'write') answers.push(await result(() => store.read())); if (act !== 'read') answers.push(await result(() => store.write(value))); if (act === 'readWriteRead') answers.push(await result(() => store.read()));
      return [answers, notes];
    });
  }
  const good = zlib.gzipSync('hello'), packs = { missing: null, good, cut: good.subarray(0, 12), empty: Buffer.alloc(0), words: Buffer.from('no gzip'), sealed: Buffer.from(maker.binary(good, id)), json: Buffer.from('{"a":1}'), stored: zlib.gzipSync('{"workData":3}', { level: 0 }), storedCut: zlib.gzipSync('{"workData":3}', { level: 0 }).subarray(0, 26), prefixed: Buffer.concat([Buffer.from([0x1f, 0x8b, 8]), Buffer.from(maker.binary(good, id))]), big: zlib.gzipSync(crypto.createHash('sha512').update('x').digest('hex').repeat(3)) };
  for (const [name, bytes] of Object.entries(packs)) for (const [trouble, fault] of Object.entries(faults)) for (const limit of [undefined, 30]) for (const act of ['read', 'write', 'writeBad']) {
    if (fault && (!bytes && trouble === 'held' || trouble === 'full' && act !== 'write')) continue;
    await one(['pack', act, name, trouble, limit || ''].join(' '), () => { if (bytes) fs.writeFileSync(file, bytes); held.fresh(); held.fault = fault; }, async () => {
      const store = S.createBinary({ ...id, file: () => file, schema: 1, chunked: true, passReadError: true, maxBinaryBytes: 1 << 20, maxPlaintextBytes: 1 << 20, ...(limit ? { legacyReadLimit: limit } : {}), keys: { snapshot: absent }, enabled: () => false, writeJson: atomicWriteJson, validateLegacyBinary: value => { zlib.gunzipSync(value); return true; } });
      return [await result(() => act === 'read' ? store.read() : store.write(act === 'write' ? zlib.gzipSync('new') : Buffer.from('bad')))];
    });
  }
  const sealedRow = maker.row('{"a":1}', maker.session('steward', 'messages', 0)), ACTS = ['append', 'append', 'append', 'appendFail', 'appendPart', 'half', 'outside', 'replace', 'window', 'tail', 'legacy', 'visit', 'proof', 'preflight', 'complete', 'tip', 'sealed', 'halfSealed', 'sealedOpen', 'inPlace', 'blank', 'forget', 'remove'];
  for (let round = 0; round < job.rounds; round++) {
    const steps = Array.from({ length: 3 + die.upTo(12) }, () => ({ act: die.one(ACTS), n: die.upTo(1000), size: die.one([5, 60, 3000, 9000, 70000]) })); if (die.upTo(3)) for (const step of steps) if (/ealed/.test(step.act)) step.act = 'append';
    const log = path.join(dir, 'j.ndjson');
    await one('log ' + round + ' ' + steps.map(step => step.act).join(' '), () => held.fresh(), async () => {
      const answers = [], row = (step, more = 0) => JSON.stringify({ seq: step.n + more, text: 'é'.repeat(step.size) }), journal = J.create({ file: () => log, context: { kind: 'steward-inbox', sessionId: 'steward' }, enabled: () => false, writeJson: atomicWriteJson, validateSealedLine: () => true }), before = typeof journal.recoveryPending === 'function'; journal.forget();
      const plain = value => { if (!value) return value; const { count, committedBytes, tornBytes, tornReserved, text, droppedHead, stamp } = value; return { count, committedBytes, tornBytes, tornReserved: tornReserved === true, text, droppedHead, missing: stamp === 'missing' }; };
      for (const step of steps) {
        const lines = [row(step), row(step, 1)], text = lines.join('\n') + '\n', S_ = step.act;
        if (S_ === 'half') fs.appendFileSync(log, '{"seq":1,"half'); else if (S_ === 'outside') fs.appendFileSync(log, text); else if (S_ === 'sealed') fs.appendFileSync(log, sealedRow); else if (S_ === 'halfSealed') fs.appendFileSync(log, sealedRow.slice(0, 20)); else if (S_ === 'sealedOpen') fs.appendFileSync(log, sealedRow.trimEnd()); else if (S_ === 'blank') fs.appendFileSync(log, '\n\nnot json\n');
        else if (S_ === 'remove') fs.rmSync(log, { force: true }); else if (S_ === 'forget') journal.forget(); else if (S_ === 'inPlace') { if (fs.existsSync(log) && fs.statSync(log).size > 20) { const fd = fs.openSync(log, 'r+'); fs.writeSync(fd, 'X', 3); fs.closeSync(fd); } }
        else answers.push([S_, await result(async () => {
          const full = Object.assign(new Error('full'), { code: 'ENOSPC' });
          if (S_ === 'append') { await journal.append(lines, () => fsp.appendFile(log, text), ...(before ? [null, step.n] : [step.n])); return null; } if (S_ === 'appendFail') { await journal.append(lines, async () => { throw full; }); return null; }
          if (S_ === 'appendPart') { await journal.append(lines, async () => { await fsp.appendFile(log, text.slice(0, lines[0].length + 3)); throw full; }); return null; } if (S_ === 'replace') { await journal.replace(...(before ? [lines] : []), () => fsp.writeFile(log, text)); return null; }
          if (S_ === 'window') return plain(await journal.readWindow(Infinity, 1)); if (S_ === 'tail') return plain(await journal.readWindow(500, 200 + step.n)); if (S_ === 'legacy') { const own = async () => ({ text: await fsp.readFile(log, 'utf8').catch(() => ''), droppedHead: false }); return plain(await journal.readWindow(1, 1, ...(before ? [null, false, own] : [{ read: own }]))); }
          if (S_ === 'visit') { const got = [], visit = (line, ordinal, committed) => { got.push([line.length, line.slice(0, 30), ordinal, committed]); }, state = await journal.readWindow(0, 0, before ? visit : { visit }); return [got, plain(state)]; }
          if (S_ === 'proof') { const proof = await journal.readProof(1000, 300); await proof.check(); await proof.check({ exact: true }); return plain(proof); }
          if (S_ === 'preflight') return plain(await journal.preflight()); if (S_ === 'complete') return plain(await journal.preflight(...(before ? [null] : []), { complete: true })); return journal.plainTip();
        })]);
      }
      return answers;
    });
  }
  return rows;
}
// One of several programs: rows into the shared logs, a chat of its own, and one file that all of them write.
async function together(a, s, job) {
  const told = { log: [], decision: [], inbox: [], chat: 0 }; await a.stewardLoadState();
  const mine = await a.createSession({ title: 'of ' + job.who, cwd: s.work });
  for (let n = 0; n < job.count; n++) {
    const mark = job.who + '-' + n; a.logEvent({ kind: 'together', mark }); await a.flushWorkbenchLogs().then(() => told.log.push(mark), () => {});
    await a.stewardAppendInboxRows([{ ...inbox(n + 1, mine.id), payload: { summary: mark } }]).then(() => told.inbox.push(mark), () => {});
    const row = a.stewardAppendDecision({ tool: 'steward_together', args: { mark } }); await a.stewardDecisionsRead({ limit: 1 }).catch(() => {}); if (row.seq) told.decision.push(mark);
    mine.messages.push(chat(n % 5, mark)); await a.saveSession(mine); told.chat++; await a.saveMemory({ id: 'shared', scope: 'global', name: 'shared', body: mark }, s.work).catch(() => {});
  }
  return { ...told, id: mine.id };
}

async function main(job) {
  const data = path.join(job.root, 'data'), work = path.join(job.root, 'work'); for (const dir of [data, work]) fs.mkdirSync(dir, { recursive: true });
  for (const key of Object.keys(process.env)) if (/^(?:WCW|RUYI|ANTHROPIC|OPENAI)_/i.test(key)) delete process.env[key];
  Object.assign(process.env, releaseEnvironment(path.join(job.root, 'home'), data), { TZ: 'UTC', LANG: 'en_US.UTF-8', RUYI_DISABLE_SEMANTIC: '1', RUYI_BUNDLED_COMPONENTS: '0' }); fs.mkdirSync(process.env.CODEX_HOME, { recursive: true });
  if (!fs.existsSync(path.join(data, 'config.json'))) fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', autoImportClaudeCodeMcp: false, stewardEnabledV1: true, schedulerEnabledV1: true, providers: [{ id: 'p', name: 'p', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'none', models: ['m'], model: 'm', enabled: true }], stewardProviderId: 'p', stewardModel: 'm' }));
  const reseed = job.part === 'together' ? () => {} : fixTheWorld(job.part === 'after' ? 77 : 7), watch = watchFiles(job, data), a = program(job), s = { work, ...job.s }, answers = {};
  await a.readConfig(); await a.ensureDirs(); let rows;
  if (job.part === 'stores') { watch.step = 'stores'; rows = await storesAlone(a, job, path.join(data, 'layer'), watch); }
  else if (job.part === 'together') answers.told = await together(a, s, job);
  else if (job.part === 'after') { clock.now += 3600000; await a.invalidateSessionIndex(); answers.after = await lookAgain(a, s); }   // as 13 startServerInner does
  else for (const [name, step] of Object.entries(STEPS)) {
    if (job.only && !job.only.includes(name)) continue; watch.step = name; { const n = 1 + Object.keys(STEPS).indexOf(name); clock.now = START + 60000 * n; reseed(1000 * n); }   // a step alone makes the same ids as in the row
    try { answers[name] = await step(a, s); } catch (error) { answers[name] = { code: error.code || error.message, ...(process.env.STORAGE_STACK ? { stack: error.stack } : {}) }; }
    await a.flushSessionIndex().catch(() => {}); await a.flushWorkbenchLogs().catch(() => {}); await sleep(5);
    if (job.keep) { fs.cpSync(job.root, path.join(job.keep, name), { recursive: true, preserveTimestamps: true }); fs.writeFileSync(path.join(job.keep, name + '.json'), JSON.stringify(s)); }
  }
  fs.writeFileSync(job.out, JSON.stringify({ answers, log: watch.log, reads: [...watch.reads].map(row => row.split('\0')), rows, hit: watch.hit })); process.reallyExit(0);
}
if (require.main === module) {
  process.on('unhandledRejection', () => {});
  main(JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))).catch(error => { console.error(error); process.reallyExit(1); });
}
module.exports = { steady };
