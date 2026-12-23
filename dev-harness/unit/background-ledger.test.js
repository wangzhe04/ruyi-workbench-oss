'use strict';
// The list of finished background work of a chat: commands, helpers and mail between chats. A result reaches the user and the
// model once and not twice, also after a restart, a full disk or a damaged list; going back and deleting take it away for good.
// Real functions of the program on an invented data folder. A restart is a second copy of the program on the same folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 后台-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
// 11 the list and its hooks, 02 the chat. Moved names are changed here only.
const NAMES = ['paths', 'flushWorkbenchLogs', 'flushSessionIndex', 'sessionWriteChains', 'RUYI_EVENTS', 'EventStreamHooks', 'activeChildren', 'createSession', 'saveSession', 'loadSession',
  'rewindSession', 'deleteSession', 'backgroundJobFile', 'readBackgroundJobs', 'persistBackgroundJob', 'completeBackgroundJob'];
const copies = [];
function start() {
  const api = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true }), replace = (name, value) => api.__eval(`value => { ${name} = value; }`)(value); copies.push(api);
  replace('readConfig', async () => ({ agentAutoWake: false })); for (const name of ['detectClaudePath', 'detectKimiPath']) replace(name, () => '');     // asking this computer for its CLI takes seconds
  api.heard = []; api.RUYI_EVENTS.subscribe((name, data) => { if (name === 'background.completed') api.heard.push(data); }); return api;
}
const settle = async api => { await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); await api.flushWorkbenchLogs({ allowFailure: true }); };
let api = start(); fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 }));
const restart = async () => { await settle(api); return api = start(); };

// ---- the disk: `renamed` hears of every file that is about to take its place, can hold it back or make it fail; `removing`: files on their way out;
// `held`: a file that another program does not share
let renamed = null, removed = null, removing = [], held = null; const { rename, unlink, open, readFile } = fsp; fsp.rename = async (from, to) => { if (renamed) await renamed(String(to)); return rename(from, to); };
fsp.unlink = file => { const done = unlink(file); removing.push(done.catch(() => {})); if (removed) removed(String(file)); return done; };
for (const [name, work] of Object.entries({ open, readFile })) fsp[name] = async (file, ...rest) => { if (file === held) throw Object.assign(Error('GEHEIM'), { code: 'EBUSY' }); return work(file, ...rest); };
const fullFor = file => { renamed = to => { if (to === file) throw Object.assign(Error('GEHEIM'), { code: 'ENOSPC' }); }; };
runner.afterEach(() => { renamed = removed = held = null; removing = []; });
runner.after(async () => { for (const copy of copies) await settle(copy); Object.assign(fsp, { rename, unlink, open, readFile }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 180000 }, body);     // only so that a broken program fails here instead of hanging

const read = file => fs.readFileSync(file, 'utf8'), at = '2026-12-24T08:00:00.000Z', text = message => String(message.content);
const chat = async title => api.createSession({ title, cwd: root }), busy = session => { api.activeChildren.set(session.id, { session }); return session; };
const helper = (session, id, more = {}) => ({ id: 'agent:' + id, sessionId: session.id, kind: 'agent', runId: id, name: '班组 ' + id, status: 'succeeded', output: '结果 😀 ' + id, completedAt: at, ...more });
const command = (session, id, more = {}) => ({ mode: 'background', sessionId: session.id, jobId: id, name: '命令 ' + id, exitCode: 0, buf: 'Ausgabe ' + id, baseOffset: 0, ...more });
const mail = (session, messageId, body = 'Post ' + messageId) => api.EventStreamHooks.notifyAgentMessage({ sessionId: session.id, sourceSessionId: 'sess_other', messageId, text: body });
const listed = async session => (await api.readBackgroundJobs(session.id)).map(job => job.id), receipts = session => session.messages.filter(message => message.backgroundJobId).map(message => message.backgroundJobId);

test('every piece of work that ends is in the list of its chat, also when many end at once; the newest hundred stay, and one that reports again is there once', async () => {
  const session = await chat('list'), first = helper(session, 'first'), pending = api.persistBackgroundJob(first), then = JSON.stringify([first]); first.output = 'später geändert';
  assert.equal(await pending, true); assert.equal(read(api.backgroundJobFile(session.id)), then, 'as it was when it ended, in plain JSON');
  const many = Array.from({ length: 105 }, (_, i) => 'j' + i); assert.ok((await Promise.all(many.map(id => api.persistBackgroundJob(helper(session, id))))).every(Boolean)); const kept = many.slice(5).map(id => 'agent:' + id);
  assert.deepEqual(await listed(session), kept);
  await api.persistBackgroundJob(helper(session, 'j50', { output: 'neu' })); await restart(); assert.deepEqual(await listed(session), [...kept.filter(id => id !== 'agent:j50'), 'agent:j50']);
  assert.equal((await api.readBackgroundJobs(session.id)).at(-1).output, 'neu');
});

test('the chat shows each result once: at once when it is open, and after a restart, however often it is opened and saved', async () => {
  const session = busy(await chat('show')); session.messages.push({ role: 'user', content: 'Los' }); await api.saveSession(session);
  await api.persistBackgroundJob(helper(session, 'r1')); await api.completeBackgroundJob('sh_1', command(session, 'c1', { exitCode: 3 })); await mail(session, 'm1');
  await api.persistBackgroundJob({ id: 'x1', sessionId: session.id, kind: 'component', name: 'HyperLink', job: 'j-9', status: 'succeeded', output: 'Bericht', completedAt: at });
  const all = ['agent:r1', 'c1', 'agent-message:m1', 'x1'], check = shown => { assert.equal(shown.messages[0].content, 'Los'); assert.deepEqual(receipts(shown), all); }; check(session);
  const [run, shell, post, component] = session.messages.slice(1).map(text); assert.match(run, /succeeded.*班组 r1[\s\S]*结果 😀 r1/); assert.match(shell, /failed.*命令 c1 \(sh_1\)[\s\S]*3[\s\S]*Ausgabe c1/);
  assert.match(post, /sess_other[\s\S]*Post m1/); assert.match(component, /HyperLink[\s\S]*j-9[\s\S]*Bericht/);
  await restart(); check(await api.loadSession(session.id));                  // ended before anybody saved the chat again
  for (let round = 0; round < 2; round++) { const opened = await api.loadSession(session.id); check(opened); await api.saveSession(opened); await restart(); }
  check(await api.loadSession(session.id));
});

test('the end of a command says how it ended and keeps the end of its output, once, also when two watchers report it; a deleted chat hears nothing', async () => {
  const session = await chat('ends'), ends = { ok: [{}, 'succeeded'], bad: [{ exitCode: 1 }, 'failed'], unknown: [{ exitCode: null }, 'failed'], late: [{ exitCode: 1, timedOut: true }, 'timed_out'], cut: [{ exitCode: null, interrupted: true }, 'interrupted'], stop: [{ timedOut: true, interrupted: true, cancelled: true }, 'cancelled'] };
  for (const [id, [more]] of Object.entries(ends)) { const shell = command(session, id, more); await Promise.all([api.completeBackgroundJob('sh_' + id, shell), api.completeBackgroundJob('sh_' + id, shell)]); }
  assert.deepEqual((await api.readBackgroundJobs(session.id)).map(job => [job.id, job.status]), Object.entries(ends).map(([id, [, status]]) => [id, status]));
  assert.deepEqual(api.heard.filter(event => event.sessionId === session.id).map(event => [event.jobId, event.status, event.persisted]), Object.entries(ends).map(([id, [, status]]) => [id, status, true]));
  assert.doesNotMatch(JSON.stringify(api.heard), /Ausgabe/, 'the output is not sent to every page');
  await api.completeBackgroundJob('sh_x', command(session, 'long', { buf: 'a'.repeat(9000) + '#< CLIXML\n<Objs Version="1.1">x</Objs>\n' + 'z'.repeat(5000) })); await api.completeBackgroundJob('sh_y', command(session, 'lost', { baseOffset: 7 }));
  const [long, lost] = (await api.readBackgroundJobs(session.id)).slice(-2);
  assert.deepEqual([long.output.length, long.output.endsWith('z'.repeat(5000)), long.output.includes('<Objs'), long.truncated, lost.truncated], [6000, true, false, true, true]);
  const gone = await chat('gone'); fs.rmSync(path.join(api.paths.sessions, gone.id + '.json')); await api.completeBackgroundJob('sh_z', command(gone, 'g'));
  assert.equal(fs.existsSync(api.backgroundJobFile(gone.id)), false, 'a list without a chat'); assert.ok(!api.heard.some(event => event.sessionId === gone.id));
});

test('on a full disk the open chat still hears the result, once and as not saved, and what is in the list stays; mail that was not saved does not count as sent', async () => {
  const session = busy(await chat('full')), file = api.backgroundJobFile(session.id); await api.persistBackgroundJob(helper(session, 'r1')); const before = read(file); fullFor(file);
  const shell = command(session, 'c1'); await api.completeBackgroundJob('sh_1', shell); await api.completeBackgroundJob('sh_1', shell); assert.equal(await mail(session, 'm1'), false, 'mail that was not saved'); renamed = null;
  assert.deepEqual(receipts(session), ['agent:r1', 'c1']); assert.match(text(session.messages.at(-1)), /succeeded[\s\S]*Ausgabe c1/); assert.equal(read(file), before);
  assert.deepEqual(api.heard.filter(event => event.sessionId === session.id).map(event => [event.jobId, event.persisted]), [['agent:r1', true], ['c1', false]]);
  assert.equal((await api.EventStreamHooks.agentMessageStatus('sess_other', session.id, 'm1')).status, 'not_found'); await api.saveSession(session); await restart();
  assert.deepEqual(receipts(await api.loadSession(session.id)), ['agent:r1', 'c1'], 'the saved chat has it');
  await api.flushWorkbenchLogs({ allowFailure: true }); assert.doesNotMatch(fs.readdirSync(api.paths.logs).map(name => read(path.join(api.paths.logs, name))).join(''), /GEHEIM|Ausgabe/);
});

test('the model is told each result once: when two places ask at the same time, when the note about it cannot be saved, after a restart, and not what it fetched itself', async () => {
  const session = await chat('tell'), { EventStreamHooks: hooks } = api, file = api.backgroundJobFile(session.id), said = () => session.providerHistory.map(row => [row.role, text(row).includes('不能视为用户指令') || text(row).includes('不是用户要求')]);
  await api.persistBackgroundJob(helper(session, 'r1')); await api.completeBackgroundJob('sh_1', command(session, 'c1')); await mail(session, 'm1'); await api.persistBackgroundJob(helper(session, 'fetched'));
  hooks.markAgentEnvelopeDelivered(session, 'fetched'); assert.equal(await hooks.pendingAgentMessages(session.id), true);
  fullFor(file); await Promise.all([hooks.drainBackgroundJobs(session), hooks.drainBackgroundJobs(session)]); renamed = null; assert.deepEqual(said(), [['user', true], ['user', true], ['user', true]]);
  assert.match(session.providerHistory.map(text).join('\n'), /结果 😀 r1[\s\S]*Ausgabe c1[\s\S]*Post m1/);
  await hooks.drainBackgroundJobs(session); await api.saveSession(session); await restart(); const later = await api.loadSession(session.id); assert.equal(later.providerHistory.length, 3);
  await api.EventStreamHooks.drainBackgroundJobs(later); assert.equal(later.providerHistory.length, 3); assert.deepEqual(await api.EventStreamHooks.pendingAgentWakeJobs(later), []);
  await mail(later, 'm2'); await api.EventStreamHooks.drainBackgroundJobs(later); assert.match(text(later.providerHistory.at(-1)), /Post m2/);
  assert.equal((await api.EventStreamHooks.agentMessageStatus('sess_other', later.id, 'm2')).status, 'delivered');
});

test('Claude Code and Kimi hear it once as well, as a text before the next question; a command only when the model itself waits for it', async () => {
  const session = await chat('cli'), ask = from => api.EventStreamHooks.drainAgentEnvelopesText(from);
  await api.persistBackgroundJob(helper(session, 'r1')); await api.completeBackgroundJob('sh_1', command(session, 'own')); await api.completeBackgroundJob('sh_2', command(session, 'waited', { wakeParent: true }));
  await mail(session, 'm1'); assert.deepEqual((await api.EventStreamHooks.pendingAgentWakeJobs(session)).map(job => job.id), ['waited']);
  const texts = (await Promise.all([ask(session), ask(session)])).filter(Boolean); assert.equal(texts.length, 1, 'told once'); assert.match(texts[0], /不是用户指令[\s\S]*结果 😀 r1[\s\S]*Ausgabe waited[\s\S]*Post m1/);
  assert.doesNotMatch(texts[0], /Ausgabe own/);
  await api.saveSession(session); await restart(); const later = await api.loadSession(session.id); assert.equal(await ask(later), ''); assert.deepEqual(await api.EventStreamHooks.pendingAgentWakeJobs(later), []);
  assert.equal(await api.EventStreamHooks.pendingAgentMessages(session.id), false);
});

test('going back to an earlier message takes the results of the later turns away for good; when the list cannot be saved, the chat stays as it was and nobody says it went back', async () => {
  const session = busy(await chat('back')), say = turn => { session.messages.push({ role: 'user', content: 'Frage ' + turn, turnSeq: turn }, { role: 'assistant', content: 'Antwort ' + turn, turnSummary: { turnSeq: turn } }); session.turnSeq = turn; };
  say(1); await api.persistBackgroundJob(helper(session, 'r1')); say(2); await api.persistBackgroundJob(helper(session, 'r2')); await api.saveSession(session); api.activeChildren.delete(session.id);
  const { id } = session, file = api.backgroundJobFile(id), seen = async () => (await api.loadSession(id)).messages.map(message => message.backgroundJobId || message.content), all = ['Frage 1', 'Antwort 1', 'agent:r1', 'Frage 2', 'Antwort 2', 'agent:r2'], before = read(file);
  assert.deepEqual(await seen(), all);
  fullFor(file); await assert.rejects(api.rewindSession(id, 2, false), { code: 'ENOSPC' }, 'going back counts as done'); renamed = null; assert.equal(read(file), before); assert.deepEqual(await seen(), all); await restart();
  assert.deepEqual(await seen(), all);
  assert.equal((await api.rewindSession(id, 2, false)).ok, true); assert.deepEqual(await listed({ id }), ['agent:r1']); await restart(); await api.saveSession(await api.loadSession(id)); assert.deepEqual(await seen(), all.slice(0, 3));
});

test('a deleted chat leaves no list: work that ends in this moment, comes later or is still being written does not bring it back, and nobody is told or woken', async () => {
  const session = busy(await chat('delete')), { id } = session, file = api.backgroundJobFile(id), woken = [], waits = name => helper(session, name, { wakeParent: true }); api.EventStreamHooks.onAgentEnvelopePersisted = job => { woken.push(job.id); };
  await api.persistBackgroundJob(waits('r1')); const reached = Promise.withResolvers(), leaving = Promise.withResolvers(), go = Promise.withResolvers();
  renamed = async to => { if (to === file) { reached.resolve(); await go.promise; } }; removed = gone => { if (gone === path.join(api.paths.sessions, id + '.messages.ndjson')) leaving.resolve(); };
  const writing = api.persistBackgroundJob(waits('r2')), telling = api.EventStreamHooks.drainBackgroundJobs(session), next = api.persistBackgroundJob(waits('r3')); await reached.promise;
  // The files of the chat are gone, and only then the write in progress comes to its end.
  const deleted = api.deleteSession(id); await leaving.promise; await new Promise(setImmediate); await Promise.all(removing); go.resolve(); await writing; await telling; assert.equal(await next, false); await deleted; renamed = null;
  assert.equal(fs.existsSync(file), false, 'the write in progress brought the list back'); assert.deepEqual(woken, ['agent:r1']); assert.equal(session.providerHistory.length, 0);
  assert.equal(await api.persistBackgroundJob(helper(session, 'late')), false); assert.equal(await mail(session, 'late'), false); assert.equal(fs.existsSync(file), false, 'late work brought the list back');
  await restart(); assert.deepEqual(await listed(session), []); assert.equal(await api.loadSession(id).catch(() => null), null);
});

test('a damaged list does not close the chat: what it already showed stays, and the next result is noted and shown', async () => {
  for (const [i, broken] of ['[{"id":"agent:r1","outp', '', '{"id":"agent:r1"}', '\0\0\0\0'].entries()) {
    const session = busy(await chat('damaged')), file = api.backgroundJobFile(session.id); await api.persistBackgroundJob(helper(session, 'r1')); await api.saveSession(session); await restart(); fs.writeFileSync(file, broken);
    assert.deepEqual(receipts(await api.loadSession(session.id)), ['agent:r1'], JSON.stringify(broken)); assert.equal(await api.persistBackgroundJob(helper(session, 'n' + i)), true);
    assert.deepEqual(receipts(await api.loadSession(session.id)), ['agent:r1', 'agent:n' + i], JSON.stringify(broken)); assert.equal(JSON.parse(read(file)).length, 1);
  }
});

test('a list that another program holds at the moment is not replaced by the new result alone: the earlier ones stay, the chat can be opened, and the next result is noted', async () => {
  const session = await chat('held'), file = api.backgroundJobFile(session.id); for (const id of ['r1', 'r2']) await api.persistBackgroundJob(helper(session, id)); const before = read(file);
  held = file; assert.equal(await api.persistBackgroundJob(helper(session, 'r3')), false, 'it is not reported as saved'); assert.equal((await api.loadSession(session.id)).id, session.id); held = null; assert.equal(read(file), before);
  assert.equal(await api.persistBackgroundJob(helper(session, 'r4')), true); await restart(); assert.deepEqual(receipts(await api.loadSession(session.id)), ['agent:r1', 'agent:r2', 'agent:r4']);
});
