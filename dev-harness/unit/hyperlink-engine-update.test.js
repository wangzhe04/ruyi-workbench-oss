'use strict';
// An update of the Motion Engine must not cost anybody a finished job. The answers are recorded ones of the real engine,
// each with one harmless change that a later engine could make. The files were hashed by the engine and are the same, so
// the job stays done: a part that this build cannot read is left out and said to be missing, and it comes back as soon as
// a build reads it. Only other files, other sources, another job or a failed proof of the files end a job.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const fixtures = path.join(__dirname, '../fixtures/hyperlink-recorded');
const answers = JSON.parse(fs.readFileSync(path.join(fixtures, 'engine-answers.json'), 'utf8'));
const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-update-')));
const [data, components, engine] = ['data', 'components', 'engine'].map(name => path.join(root, name));
for (const dir of [data, components, engine]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const app = loadServerInternals(['RuyiHyperLink', 'RuyiMotionEvidence', 'RuyiMotionLibrary', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const sha = value => crypto.createHash('sha256').update(value).digest('hex'), server = 'toolbox-kimodo';
let answer, count = 0;
const client = { id: server, toolboxKimodo: true, tools: [{ name: 'kimodo_status', inputSchema: { type: 'object', properties: {} } }], callTool: async (name, args) => typeof answer === 'function' ? answer(args) : structuredClone(answer) };
app.mcpClients.set(server, client); app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
// Each place is a project of its own, so the same job can be read there for the first time.
function place() {
  const cwd = path.join(root, 'project-' + ++count); fs.mkdirSync(cwd);
  const ctx = { session: { id: 'update-' + count, cwd }, config, workingDir: cwd, canPoll: () => true }, store = path.join(data, 'hyperlink', sha(cwd));
  const file = run => path.join(store, run + '.json');
  return { ctx, file,
    ask: async value => { answer = { ok: true, ...value }; const reply = await app.RuyiHyperLink.call(client, { serverId: server, toolName: 'kimodo_status' }, { id: value.id }, ctx);
      return { reply, row: JSON.parse(fs.readFileSync(file(reply.rlink.run), 'utf8')) }; } };
}
const copy = value => structuredClone(value), recorded = id => copy(answers.find(a => a.id.startsWith(id) && a.rlink));
const changed = (value, change) => { const next = copy(value); change(next.rlink, next); assert.notDeepEqual(next, value, 'the change changes something: ' + change); return next; };
const without = ({ created, updated, verifiedAt, ...row }) => row, warned = row => (row.warnings || []).some(w => w.kind === 'assessment_differs');

// A generated batch with joint limits is not among the recorded answers.
function batch() {
  const id = sha('batch').slice(0, 32), files = ['jobs/' + id + '/01/motion.npz'];
  const biomechanics = { schema: 'ruyi.motion.biomechanics.v1', activity: 'general', style: 'neutral', status: 'passed', eligible: true, score: 90, hardFailures: 0, unknownCount: 0, softWarnings: 1, sourceStart: 0, sourceEnd: 60,
    highlights: [{ metric: 'leftKneeFlexion', kind: 'soft', status: 'failed', peakFrame: 3, value: 5, limit: 1, action: 'review_angle' }],
    support: { source: 'fk_velocity_height', status: 'estimated', leftFraction: .5, rightFraction: .5, doubleFraction: 0, airFraction: 0, transitions: 5 } };
  return { id, state: 'done', files, rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }, { name: 'biomechanics_limits', status: 'passed' }],
    ranking: [{ candidate: 1, status: 'passed', score: 90, eligible: true, rank: 1 }],
    artifacts: [{ path: files[0], role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, candidate: 1, bytes: 10, sha256: sha('batch take'), biomechanics }] } };
}
const analysis = recorded('610a29f4'), space = recorded('c6b97300'), sceneCut = recorded('284b1ea7'), cut = recorded('2d052ca0'), loop = recorded('8b359e9b'), timed = recorded('e03f366f'),
  audition = recorded('f3fdde3c'), brought = answers.filter(a => a.rlink?.operation === 'motion_editor_import').map(copy), played = recorded('3f62f0f3'), locked = brought.find(a => a.rlink.editor.targetRig?.footLock) || brought[0];
const bio = link => link.artifacts[0].biomechanics, extra = (link, all, name = 'extra.bin', type = 'motion.extra') => {
  const file = 'jobs/' + all.id + '/' + name; all.files.push(file); link.artifacts.push({ path: file, role: 'metadata', type, bytes: 7, sha256: sha(all.id + name) }); };
const measured = row => [row.analysis, row.audition, row.editor, row.settings, row.ranking, row.artifacts?.map(a => [a.biomechanics, a.scene, a.space])];

// What a later engine could write into a new job. `unread`: this build leaves something out and says so. `files`: the
// job has another file, so an answer without it is about a job that lost one.
const changes = [
  ['one more check of the engine that failed', cut, link => { link.checks.push({ name: 'wrist_total', status: 'failed' }); }],
  ['one more file beside an audition', audition, extra, '', 'files'],
  ['one more file beside an import', brought[0], extra, '', 'files'],
  ['one more file beside a played set', played, extra, '', 'files'],
  ['joint report: a new word for what to do', batch(), link => { bio(link).highlights[0].action = 'review_wrist'; }, 'unread'],
  ['joint report: a new angle in a highlight', batch(), link => { bio(link).highlights[0].metric = 'leftWristTotal'; }, 'unread'],
  ['joint report: a new activity', batch(), link => { bio(link).activity = 'climbing'; }, 'unread'],
  ['joint report: a score above 100', batch(), link => { bio(link).score = 104; }, 'unread'],
  ['joint report: a fifth highlight', batch(), link => { bio(link).highlights = Array(5).fill(bio(link).highlights[0]); }, 'unread'],
  ['joint report: version 2', batch(), link => { bio(link).schema = 'ruyi.motion.biomechanics.v2'; }, 'unread'],
  ['analysis: a new limit', analysis, link => { link.analysis.limits.maxFootSlideMetres = .1; }, 'unread'],
  ['analysis: a finding with a new action', analysis, link => { link.analysis.issues = [{ metric: 'wristTotal', value: 1, limit: 0, frames: null, action: 'review_wrist' }]; }, 'unread'],
  ['space: a new reason', space, link => { link.analysis.space.constraints[0].reason = 'soft_contact'; }, 'unread'],
  ['scene: version 2', sceneCut, link => { link.artifacts.find(a => a.scene).scene.schema = 'ruyi.motion.scene.v2'; }, 'unread'],
  ['settings: a known option with a wider range', loop, link => { link.settings.searchFrames = 90; }, 'unread'],
  ['settings: a new word for the root motion', cut, link => { link.settings.rootMotion = 'rootBone'; }, 'unread'],
  ['settings: a new option beside a time map', timed, link => { link.settings.glb = true; }, 'unread'],
  ['an import with 3700 frames', brought[0], link => { link.editor.frames = 3700; }, 'unread'],
  ['an import into Unity', brought[0], link => { link.editor.engine = 'unity'; }, 'unread'],
  ['a foot lock that may move a foot by 4 cm', locked, link => { link.editor.targetRig = { ...link.editor.targetRig, footLock: { ...link.editor.targetRig?.footLock, maxCorrectionMetres: .04 } }; }, 'unread'],
  ['a 25th check', cut, link => { while (link.checks.length < 25) link.checks.push({ name: 'later_check_' + link.checks.length, status: 'passed' }); }, 'unread'],
  ['a 129th file', cut, (link, all) => { while (link.artifacts.length < 129) extra(link, all, 'part_' + link.artifacts.length + '.bin'); }, 'unread', 'files'],
  ['a file one folder deeper', cut, (link, all) => extra(link, all, '01/parts/left/hand.bin'), 'unread', 'files'],
  ['nothing where a check should be', cut, link => { link.checks.push(null); }, 'unread'],
  ['the names of the files in another order', cut, (link, all) => { all.files.reverse(); }],
  ['no plain list of names', cut, (link, all) => { delete all.files; }, 'unread'],
  ['one name more in the plain list', cut, (link, all) => { all.files.push('jobs/' + all.id + '/later.bin'); }, 'unread'],
  ['an empty file', cut, (link, all) => { extra(link, all); link.artifacts.at(-1).bytes = 0; }, '', 'files'],
  ['a file of a review one folder deeper', recorded('32170a47'), (link, all) => { const file = 'motions/' + all.id + '/parts/a/b.bin'; all.files.push(file); link.artifacts.push({ path: file, role: 'metadata', type: 'report', bytes: 7, sha256: sha(file) }); }, 'unread', 'files'],
  ['one source more, and it comes from the inbox', analysis, link => { link.sources.push('inbox/more.npz'); link.sourceHashes['inbox/more.npz'] = sha('inbox'); }, 'unread'],
  ['the numbers of a failed search in a new form', batch(), link => { link.quality = { mode: 'strict', passed: false, attempts: Array(5).fill({}) }; }, 'unread'],
  ['a loop that is measured in a new way', loop, link => { link.artifacts.find(a => a.role === 'master').loop = { schema: 'ruyi.motion.loop.v2' }; }, 'unread'],
  ['cuts without their frames', cut, link => { link.timeline.ranges[0].startFrame = '0'; }, 'unread'],
  ['an import whose root motion has a new word', brought.find(a => a.rlink.editor.targetRig), link => { link.editor.targetRig.rootMotion = 'rootBone'; }, 'unread'],
  ['a known check on another tool', cut, link => { link.checks.push({ name: 'effector_targets', status: 'invalid' }); }, 'unread'],
];
for (const [name, value, change, unread, files] of changes) test('the job stays done: ' + name, async () => {
  const here = place(), later = changed(value, change), { reply, row } = await here.ask(later);
  assert.deepEqual([reply.ok, row.state, row.differs, warned(row)], [true, 'done', unread ? ['report'] : undefined, !!unread], JSON.stringify(reply.error));
  for (const a of value.rlink.artifacts) assert.ok(row.artifacts.some(b => b.path === a.path && b.sha256 === a.sha256 && b.bytes === a.bytes), a.path);
  if (unread) {
    assert.notEqual(row.quality_gate, 'pass');
    assert.deepEqual([app.RuyiMotionEvidence.unprompted(row), app.RuyiMotionLibrary.reuseCandidate(row)], [false, false], 'nobody takes it without a look');
    assert.match(reply.nextActions.at(-1), /could not use a part of the engine report/);
  }
  assert.ok(!/wrist|climbing|soft_contact|rootBone|unity/i.test(JSON.stringify([row.analysis, row.editor, row.settings, row.artifacts.map(a => a.biomechanics)])), 'nothing unknown is kept');
  assert.deepEqual(without((await here.ask(later)).row), without(row), 'asking again changes nothing');
  if (files) return;
  // The same job read by a build that knows everything in it. What was missing is there, the mark is gone, and the
  // files keep their place and their digest, because a choice of the user names both.
  const fresh = (await place().ask(value)).row, now = (await here.ask(value)).row;
  assert.deepEqual([now.state, now.differs, warned(now), now.digest], ['done', undefined, false, row.digest]);
  assert.deepEqual(measured({ ...now, artifacts: now.artifacts.slice(0, value.rlink.artifacts.length) }), measured(fresh));
  assert.deepEqual(now.artifacts.map(a => a.ref), row.artifacts.map(a => a.ref));
  if (unread) assert.equal(now.quality_gate, fresh.quality_gate);
});

for (const [name, value, change, unread] of changes) test('a job recorded before the update keeps everything: ' + name, async () => {
  const here = place(), before = (await here.ask(value)).row, { reply, row } = await here.ask(changed(value, change));
  assert.deepEqual([reply.ok, row.state, row.digest], [true, 'done', before.digest]);
  assert.deepEqual(row.artifacts, before.artifacts);
  if (unread) assert.deepEqual(measured({ ...row, settings: undefined }), measured({ ...before, settings: undefined }), 'what cannot be read takes nothing away');
  // A check that failed counts, also one that is not understood. Then the mark comes with it, and both go together.
  const failed = row.quality_gate === 'fail' && before.quality_gate !== 'fail';
  assert.deepEqual([row.differs, warned(row)], failed && unread ? [['report'], true] : [undefined, false], 'and is no contradiction');
  if (failed && unread) assert.deepEqual(without((await here.ask(value)).row), without(before));
});

test('a report that says more than before is the same report', async () => {
  for (const [value, change] of [
    [cut, link => { link.timeline.requestedRanges = [{ source: link.sources[0], sourceStart: 0, sourceEnd: 60, sourceFps: 30 }]; }],
    [cut, link => { const more = 'jobs/' + sha('second source').slice(0, 32) + '/01/motion.npz'; link.sources.push(more); link.sourceHashes[more] = sha('second'); }]]) {
    const here = place(), before = (await here.ask(value)).row, now = (await here.ask(changed(value, change))).row;
    assert.deepEqual([now.state, now.differs, now.digest, now.sources, now.timeline.ranges], ['done', undefined, before.digest, before.sources, before.timeline.ranges]);
  }
});

test('made with an option that is new: the record says so, and forgets it when the option is known', async () => {
  const here = place(), before = (await here.ask(cut)).row, newer = changed(cut, link => { link.settings.glb = true; }), now = (await here.ask(newer)).row;
  assert.deepEqual([now.state, now.differs, now.settings], ['done', undefined, { ...before.settings, incomplete: true }]);
  assert.deepEqual([app.RuyiMotionEvidence.unprompted(now), app.RuyiMotionLibrary.reuseCandidate(now)], [false, false]);
  assert.deepEqual(without((await here.ask(cut)).row), without(before));
});

test('an approval does not outlive a contradiction', async () => {
  const here = place(), sized = n => changed(audition, link => { link.artifacts[0].frames = n; });
  assert.equal((await here.ask(sized(60))).row.quality_gate, 'pass');
  const now = (await here.ask(sized(61))).row;
  assert.deepEqual([now.state, now.quality_gate, now.differs, now.artifacts[0].frames], ['done', 'not_evaluated', ['report'], 60]);
});

test('settings that say more, or no longer what goes without saying, are no contradiction', async () => {
  for (const change of [link => { link.settings.lockFeet = false; link.settings.groundMetres = 0; }, link => { link.settings = { lockFeet: false }; }, link => { delete link.settings; }]) {
    const here = place(), before = (await here.ask(cut)).row, now = (await here.ask(changed(cut, change))).row;
    assert.deepEqual([now.differs, warned(now), now.settings.unreal, app.RuyiMotionLibrary.reuseCandidate(now)], [undefined, false, before.settings.unreal, true], change.toString());
  }
});

test('a source that is left out is none that was swapped, and nothing is lost by it', async () => {
  const two = recorded('1a785dc6'), here = place(), before = (await here.ask(two)).row;
  const fewer = changed(two, link => { const gone = link.sources.pop(); delete link.sourceHashes[gone]; });
  for (const next of [fewer, two]) assert.deepEqual([(await here.ask(next)).row].map(r => [r.state, r.sources, r.differs]), [['done', before.sources, undefined]]);
  // A record of 3.2, an answer that names one more, and the first one again.
  const more = changed(two, link => { const q = 'jobs/' + sha('third').slice(0, 32) + '/01/motion.npz'; link.sources.push(q); link.sourceHashes[q] = sha('third'); });
  for (const next of [more, two]) assert.equal((await here.ask(next)).row.state, 'done');
  const swapped = changed(two, link => { const gone = link.sources.pop(), q = 'jobs/' + sha('third').slice(0, 32) + '/01/motion.npz'; delete link.sourceHashes[gone]; link.sources.push(q); link.sourceHashes[q] = sha('third'); });
  assert.equal((await here.ask(swapped)).row.state, 'invalid');
});

test('a warning stays through a later assessment, and a failure that was understood stays one', async () => {
  const failed = link => { link.checks.push({ name: 'wrist_total', status: 'failed' }); };
  let here = place(); await here.ask(cut); await here.ask(changed(cut, link => { link.settings.unreal = !link.settings.unreal; }));
  for (const next of [changed(cut, failed), cut]) { const now = (await here.ask(next)).row; assert.deepEqual([now.quality_gate, warned(now), now.differs], ['fail', true, ['report']]); }
  here = place(); await here.ask(cut);
  for (const next of [changed(cut, failed), changed(cut, link => { failed(link); link.settings.glb = true; }), cut]) {
    const now = (await here.ask(next)).row; assert.deepEqual([now.quality_gate, now.conflicts.map(c => c.kind), app.RuyiMotionEvidence.unprompted(now)], ['fail', ['wrist_total'], false]);
  }
});

test('a check that failed is never the one that finds no place', async () => {
  const scene = changed(cut, link => { while (link.checks.length < 40) link.checks.push({ name: 'later_check_' + link.checks.length, status: 'passed' }); link.checks.push({ name: 'body_clearance', status: 'failed' }); });
  const { row } = await place().ask(scene);
  assert.deepEqual([row.checks.length, row.quality_gate, row.conflicts.map(c => c.kind), app.RuyiMotionEvidence.missed(row)], [24, 'fail', ['body_clearance'], ['clearance_unmet']]);
  assert.ok(row.checks.some(c => c.name === 'artifact_integrity'));
});

test('a job of the engine that nobody recorded is found in the studio', async () => {
  const dir = path.join(engine, 'studio', 'jobs', cut.id); fs.mkdirSync(dir, { recursive: true });
  const here = place(), found = async value => { fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify(value)); return app.RuyiHyperLink.inspect({ action: 'studio', scan: true }, { ...here.ctx, viewer: true, recheckProject: async () => {} }, config); };
  client.tools.push({ name: 'kimodo_info' });
  try {
    for (const value of [cut, changed(cut, link => { link.checks.push(null, { name: 7 }); })]) {
      const reply = await found(value); assert.equal(reply.ok, true, JSON.stringify(reply));
      assert.deepEqual([reply.ok, reply.jobCount, reply.items.map(i => [i.id, i.path])], [true, 1, [[cut.id, cut.rlink.artifacts.find(a => a.role === 'master').path]]], JSON.stringify(reply));
    }
  } finally { client.tools.pop(); fs.rmSync(path.join(engine, 'studio'), { recursive: true }); }
});

test('the short rows for the model say which take has an unread part', async () => {
  const here = place(); await here.ask(changed(cut, link => { link.settings.rootMotion = 'rootBone'; }));
  const list = await app.RuyiHyperLink.inspect({ action: 'library' }, here.ctx, config);
  assert.deepEqual(app.RuyiMotionLibrary.concise({ action: 'library' }, list).items.map(i => i.differs), [['report']]);
});

test('two clear accounts of the same files: the first stays, with a warning that asking again never removes', async () => {
  for (const change of [link => { link.timeline.ranges[0].sourceStart += 1; }, link => { link.settings.unreal = !link.settings.unreal; },
    link => { link.artifacts.find(a => a.role === 'master').frames += 1; }]) {
    const here = place(), before = (await here.ask(cut)).row, other = changed(cut, change), now = (await here.ask(other)).row;
    assert.deepEqual([now.state, now.differs, warned(now), now.quality_gate, now.digest], ['done', ['report'], true, 'not_evaluated', before.digest], change.toString());
    assert.deepEqual([now.artifacts, now.settings, now.timeline], [before.artifacts, before.settings, before.timeline]);
    for (const next of [other, cut, other]) assert.deepEqual(without((await here.ask(next)).row), without(now));
    assert.equal(app.RuyiMotionEvidence.unprompted(now), false);
  }
});

test('a job that an older build called unusable is usable again when it is asked about', async () => {
  const past = Date.now() - 60000, put = (here, row) => fs.writeFileSync(here.file(row.run), JSON.stringify({ ...row, updated: past }));
  // Read for the first time by a build that did not know a word: 3.2 kept the list and called the job invalid.
  const first = place(), unread = (await first.ask(changed(cut, link => { link.settings.rootMotion = 'rootBone'; }))).row, { differs, warnings, quality_gate, execution_state, conflicts, verifiedAt, ...as32 } = unread;
  put(first, { ...as32, state: 'invalid' });
  const { reply, row } = await first.ask(cut);
  assert.deepEqual([reply.ok, row.state, row.differs, row.settings], [true, 'done', undefined, cut.rlink.settings]);
  // Recorded, then called changed because a later report had one word more.
  for (const contradicted of [undefined, true]) {
    const here = place(), good = (await here.ask(cut)).row;
    put(here, { ...good, state: 'invalid', invalidated: good.artifacts, artifacts: [], checks: [{ name: 'artifact_integrity', status: 'failed' }], ...(contradicted ? { contradicted } : {}) });
    const now = (await here.ask(cut)).row;
    assert.deepEqual([now.state, now.digest, now.artifacts, now.checks], ['done', good.digest, good.artifacts, good.checks]);
    assert.deepEqual([now.differs, warned(now)], contradicted ? [['report'], true] : [undefined, false], 'an account that was contradicted keeps its warning');
  }
});

// Kimi Code and Claude Code can ask the engine themselves. Then the workbench only overhears the answer, and when it was given is unknown.
test('it comes back through an overheard answer too, as long as its files lie there', async () => {
  const take = batch(), jobs = path.join(engine, 'studio', 'jobs', take.id), clip = path.join(jobs, '01', 'motion.npz'), note = path.join(jobs, 'note.bin'), past = Date.now() - 60000;
  extra(take.rlink, take, 'note.bin'); Object.assign(take.rlink.artifacts[1], { bytes: 4, sha256: sha('note') });
  const status = value => fs.writeFileSync(path.join(jobs, 'status.json'), JSON.stringify({ ok: true, ...value }));
  fs.mkdirSync(path.dirname(clip), { recursive: true }); fs.writeFileSync(clip, 'batch take'); fs.writeFileSync(note, 'note'); status(take);
  const ended = async (extra = {}) => {
    const here = place(), good = (await here.ask(take)).row, bad = { ...good, state: 'invalid', invalidated: good.artifacts, artifacts: [], checks: [{ name: 'artifact_integrity', status: 'failed' }], updated: past, ...extra };
    fs.writeFileSync(here.file(good.run), JSON.stringify(bad));
    return { good, bad, hear: async (value = take) => { await app.RuyiHyperLink.overheard(['mcp__' + server + '__kimodo_status'], { id: take.id }, [{ type: 'text', text: JSON.stringify({ ok: true, ...value }) }], { session: here.ctx.session, workingDir: here.ctx.workingDir, config });
      return JSON.parse(fs.readFileSync(here.file(good.run), 'utf8')); } };
  };
  const one = await ended(), now = await one.hear();
  assert.deepEqual([now.state, now.digest, now.artifacts, now.checks, now.differs], ['done', one.good.digest, one.good.artifacts, one.good.checks, undefined]);
  assert.equal(now.verifiedAt, undefined, 'the engine did not check it for a plan');
  // The list of the job still names a file that was changed or is gone, and the answer may be older than that.
  for (const spoil of [() => fs.writeFileSync(clip, 'batch fake'), () => fs.rmSync(clip), () => fs.writeFileSync(note, 'nope')]) {
    const lost = await ended(); spoil(); assert.deepEqual(await lost.hear(), lost.bad, spoil.toString()); fs.writeFileSync(clip, 'batch take'); fs.writeFileSync(note, 'note');
  }
  // Made from other files than was asked for: that is no matter of the files.
  for (const contradicted of ['sources', 'request']) { const wrong = await ended({ contradicted }); assert.deepEqual(await wrong.hear(), wrong.bad); }
  // Ended while the files were being looked at: the later word counts.
  const later = await ended({ updated: Date.now() + 60000 }); assert.deepEqual(await later.hear(), later.bad);
  // Another file under the same number is another job, also when it lies there.
  const other = await ended(), swapped = changed(take, link => { link.artifacts[0].sha256 = sha('batch fake'); }); fs.writeFileSync(clip, 'batch fake'); status(swapped);
  assert.deepEqual(await other.hear(swapped), other.bad);
  fs.rmSync(jobs, { recursive: true, force: true });
});

test('a record of the first engine, which sent no digests, takes over the full report', async () => {
  const here = place(), old = (await here.ask({ id: cut.id, state: 'done', files: cut.files })).row;
  assert.deepEqual([old.legacy, old.state, old.artifacts.some(a => a.sha256)], [true, 'done', false]);
  const { row } = await here.ask(cut), fresh = (await place().ask(cut)).row;
  assert.deepEqual(without({ ...row, run: 0, identity: 0 }), without({ ...fresh, run: 0, identity: 0 }));
  assert.deepEqual(without((await here.ask({ id: cut.id, state: 'done', files: cut.files })).row), without(row), 'an answer without digests takes nothing away');
  const other = place(); await other.ask({ id: cut.id, state: 'done', files: [...cut.files, 'jobs/' + cut.id + '/gone.bin'] });
  assert.equal((await other.ask(cut)).row.state, 'invalid', 'a file is missing');
});

test('very many files: every one counts, main files keep their path, and the rest can never be opened', async () => {
  const many = changed(cut, (link, all) => { const main = link.artifacts.findIndex(a => a.role === 'master'), [a] = link.artifacts.splice(main, 1); all.files.splice(main, 1);
    while (link.artifacts.length < 511) extra(link, all, 'part_' + link.artifacts.length + '.bin'); link.artifacts.push(a); all.files.push(a.path); });
  const here = place(), { reply, row } = await here.ask(many);
  assert.deepEqual([reply.ok, row.state, row.artifacts.length, row.differs], [true, 'done', 512, ['report']]);
  assert.deepEqual([row.artifacts[511].path, row.artifacts[511].cut, row.artifacts[400].path, row.artifacts[400].cut], [many.files[511], undefined, undefined, true]);
  assert.ok(fs.statSync(here.file(row.run)).size <= 131072);
  assert.equal(row.artifacts.filter(a => a.sha256 && a.bytes).length, 512);
  const swapped = changed(many, link => { link.artifacts[400].sha256 = sha('edited'); });
  assert.equal((await here.ask(swapped)).row.state, 'invalid', 'also a file without a place in the record');
  const more = changed(many, (link, all) => extra(link, all));
  assert.equal((await place().ask(more)).row.state, 'invalid');
  // Damaged, and back in another order: every row still names one file, or none.
  const some = changed(cut, (link, all) => { while (link.artifacts.length < 300) extra(link, all, 'part_' + link.artifacts.length + '.bin'); }), turned = changed(some, (link, all) => { link.artifacts.reverse(); all.files.reverse(); });
  const there = place(), kept = (await there.ask(some)).row; await there.ask(changed(some, link => { link.artifacts[299].sha256 = sha('damaged'); }));
  for (const next of [turned, some, turned]) for (const [i, a] of (await there.ask(next)).row.artifacts.entries()) {
    assert.ok(!(a.path && a.cut)); assert.deepEqual([a.ref, a.sha256], [kept.artifacts[i].ref, kept.artifacts[i].sha256]); if (a.path) assert.equal(a.path, some.files[i]);
  }
});

const useless = [
  ['a changed main file', link => { link.artifacts.find(a => a.role === 'master').sha256 = sha('edited'); }],
  ['a file of another size', link => { link.artifacts[0].bytes += 1; }],
  ['a missing file', (link, all) => { link.artifacts.pop(); all.files.pop(); }],
  ['a file under another name', (link, all) => { const i = link.artifacts.findIndex(a => a.role === 'master'); all.files[i] = link.artifacts[i].path = link.artifacts[i].path.replace('motion.npz', 'other.npz'); }],
  ['another source', link => { for (const p of Object.keys(link.sourceHashes)) link.sourceHashes[p] = sha('swapped ' + p); }],
  ['a source under another name with other bytes', link => { const [p] = link.sources, q = 'jobs/' + sha('elsewhere').slice(0, 32) + '/01/motion.npz'; link.sources[0] = q; link.sourceHashes = { [q]: sha('swapped') }; }],
  ['a failed proof of the files', link => { link.checks.push({ name: 'outside_unchanged', status: 'failed' }); }],
  ['a failed proof of the files behind 30 other checks', link => { for (let i = 0; i < 30; i++) link.checks.push({ name: 'later_check_' + i, status: 'passed' }); link.checks.push({ name: 'master_integrity', status: 'failed' }); }],
  ['a proof of the files that cannot be read', link => { link.checks.push({ name: 'master_integrity', status: 'not good' }); }],
];
for (const [name, change] of useless) test('still useless: ' + name, async () => {
  const here = place(), good = (await here.ask(cut)).row, bad = changed(cut, change), { reply, row } = await here.ask(bad);
  assert.deepEqual([reply.ok, reply.code, row.state, row.artifacts], [false, 'rlink.invalid', 'invalid', []]);
  assert.deepEqual((await here.ask(bad)).row.state, 'invalid');
  const back = (await here.ask(cut)).row, source = name.includes('source');
  assert.deepEqual([back.state, back.digest], [source ? 'invalid' : 'done', good.digest], source ? 'two accounts of where it comes from are never settled' : 'the files are back');
});

test('an import or a played set in another project, or from another file, than was asked for is useless', async () => {
  const properties = { idempotencyKey: { type: 'string' }, expectedSources: { type: 'object' } }, before = [...client.tools];
  client.tools.push(...['motion_editor_import', 'motion_editor_playback'].map(name => ({ name, inputSchema: { type: 'object', properties } })));
  const send = async (toolName, value, change, here = place()) => {
    const link = value.rlink, [source] = link.sources, editor = link.editor;
    const args = { project: editor.project, expectedSources: copy(link.sourceHashes), ...(toolName === 'motion_editor_import' ? { source } :
      { blendFrames: editor.blendFrames, actions: editor.names.map((name, i) => ({ name, asset: editor.sourceAssets[i].asset, source: link.sources.find(s => s.includes(editor.sourceAssets[i].asset.slice(5))) || link.sources[i] })) }) };
    change(args);
    // The id of a job comes from the key of the request.
    answer = sent => JSON.parse(JSON.stringify({ ok: true, ...value }).replaceAll(value.id, sha('ruyi.hyperlink.v1/motion/' + sent.idempotencyKey).slice(0, 32)));
    let key; const real = answer; answer = sent => { key = sent.idempotencyKey; return real(sent); };
    const reply = await app.RuyiHyperLink.call(client, { serverId: server, toolName }, args, here.ctx); answer = real;
    return { ...reply, key };
  };
  try {
    for (const [tool, value] of [['motion_editor_import', brought[0]], ['motion_editor_playback', played]]) {
      const same = await send(tool, value, () => {});
      assert.deepEqual([same.ok, same.rlink?.state, !!same.rlink?.editor, same.rlink?.differs], [true, 'done', true, undefined], JSON.stringify(same).slice(0, 600));
      const other = value.rlink.sources[0], elsewhere = 'jobs/' + sha('elsewhere').slice(0, 32) + other.slice(37);
      for (const change of [args => { args.project = 'other'; }, args => { args.expectedSources[other] = sha('other bytes'); },
        args => { args.expectedSources[elsewhere] = sha('elsewhere'); if (args.actions) args.actions[0].source = elsewhere; else args.source = elsewhere; }])
        assert.equal((await send(tool, value, change)).rlink?.state, 'invalid', tool + ' ' + change);
      const later = changed(value, link => { link.editor.engine = 'unity'; }), kept = await send(tool, later, () => {});
      assert.deepEqual([kept.ok, kept.rlink.state, kept.rlink.editor, kept.rlink.differs], [true, 'done', undefined, ['report']]);
    }
    assert.equal((await send('motion_editor_import', brought[0], args => { args.verifyOnlyId = 'a'.repeat(32); })).rlink.state, 'invalid', 'not the asset that was to be checked');
    // Asking again does not say what was asked for, so it cannot make it right.
    const here = place(), wrong = await send('motion_editor_import', brought[0], args => { args.project = 'other'; }, here);
    assert.equal(wrong.rlink.state, 'invalid');
    assert.equal((await here.ask({ ...answer({ idempotencyKey: wrong.key }), id: wrong.id })).row.state, 'invalid');
  } finally { client.tools.splice(0, client.tools.length, ...before); }
});

test('a take made from another file than the report says is useless at once', async () => {
  const other = changed(timed, link => { link.artifacts.find(a => a.timeMap).sourceSha256 = sha('swapped'); });
  assert.equal((await place().ask(other)).row.state, 'invalid');
  const wrong = changed(analysis, link => { link.artifacts[0].sourceSha256 = sha('swapped'); });
  assert.equal((await place().ask(wrong)).row.state, 'invalid');
  const foreign = changed(cut, (link, all) => { const id = 'f'.repeat(32); all.files = all.files.map(p => p.replace(all.id, id)); for (const a of link.artifacts) a.path = a.path.replace(all.id, id); });
  assert.equal((await place().ask(foreign)).row.state, 'invalid');
});
