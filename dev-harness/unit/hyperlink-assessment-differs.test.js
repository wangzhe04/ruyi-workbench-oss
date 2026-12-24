'use strict';
// The engine may change how it scores takes in any release. An older workbench then comes to another order than the
// report. That is worth a warning and no reason to throw the finished job away. Only other files, other sources or
// another job make a report useless.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-differs-')));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const app = loadServerInternals(['RuyiHyperLink', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), schema = 'ruyi.hyperlink.v1', server = 'toolbox-kimodo';
let answer, count = 0;
const client = { id: server, tools: [{ name: 'kimodo_status', inputSchema: { type: 'object', properties: {} } }], callTool: async () => structuredClone(answer) };
app.mcpClients.set(server, client); app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === server)));
const ctx = { session: { id: 'differs', cwd: project }, config, workingDir: project, canPoll: () => true };
const status = value => { answer = value; return app.RuyiHyperLink.call(client, { serverId: server, toolName: 'kimodo_status' }, { id: value.id }, ctx); };
const stored = run => { const [folder] = fs.readdirSync(path.join(data, 'hyperlink')); return JSON.parse(fs.readFileSync(path.join(data, 'hyperlink', folder, run + '.json'), 'utf8')); };

const clips = ['a', 'b'].map(name => 'jobs/' + sha(name).slice(0, 32) + '/motion.npz');
const take = (index, score, more = {}) => ({ index, sha256: sha(clips[index - 1]), frames: 60, fps: 30, joints: 77, status: 'passed', eligible: true, checks: { criteria: 'passed' }, score, issueCount: 0, issues: [], metrics: { maxRootAcceleration: 5 }, ...more });
const failed = (index, score) => take(index, score, { status: 'failed', eligible: false, checks: { criteria: 'failed' }, issueCount: 1, issues: [{ metric: 'maxRootAcceleration', action: 'review_acceleration', value: 5, limit: 1, frames: [3, 5] }] });
function report(change = () => {}, first = take(2, 95), second = take(1, 90)) {
  const id = sha('audition' + ++count).slice(0, 32), file = 'jobs/' + id + '/audition.json';
  const body = { ok: true, id, state: 'done', files: [file], rlink: { schema, profile: 'motion', operation: 'motion_audition', checks: [{ name: 'artifact_integrity', status: 'passed' }, { name: 'audition_constraints', status: 'passed' }],
    sources: [...clips], sourceHashes: Object.fromEntries(clips.map(c => [c, sha(c)])), artifacts: [{ type: 'motion.audition', role: 'metadata', bytes: 100, path: file, sha256: sha(id) }],
    audition: { schema: 'ruyi.motion.audition.v1', status: 'passed', count: 2, eligibleCount: 2, recommendedIndex: 2, reviewRequired: true, candidates: [first, second] } } };
  change(body.rlink.audition, body.rlink, body);
  return body;
}
const differs = async (change, first, second) => {
  const reply = await status(report(change, first, second)), row = stored(reply.rlink.run);
  return { reply, row, warned: reply.warnings.some(w => w.kind === 'assessment_differs') };
};

test('a report that agrees is stored without a word about it', async () => {
  const { reply, row, warned } = await differs();
  assert.deepEqual([reply.ok, row.state, warned, 'differs' in row, row.quality_gate, row.audition.recommendedIndex], [true, 'done', false, false, 'pass', 2]);
});

for (const [name, change, first, second, parts] of [
  ['another order, as after a change of the scoring', a => { a.candidates.reverse(); }, undefined, undefined, ['order']],
  ['another recommendation', a => { a.recommendedIndex = 1; }, undefined, undefined, ['recommendation']],
  ['another count', a => { a.eligibleCount = 1; }, undefined, undefined, ['count']],
]) test('the job stays done with a warning: ' + name, async () => {
  const { reply, row, warned } = await differs(change, first, second);
  assert.deepEqual([reply.ok, reply.rlink.state, row.state, warned, row.differs], [true, 'done', 'done', true, parts]);
  assert.equal(row.audition.candidates.length, 2);
  assert.notEqual(row.quality_gate, 'pass', 'nothing is approved on numbers that do not agree');
  assert.equal((await status(answer)).rlink.state, 'done', 'and asking again changes nothing');
});

test('the order of the engine is kept, and a take that failed is never the recommended one', async () => {
  const other = await differs(a => { a.candidates.reverse(); });
  assert.deepEqual(other.row.audition.candidates.map(c => c.index), [1, 2]);
  assert.equal(other.row.audition.recommendedIndex, 2, 'its own pick, among the takes that passed');
  const wrong = await differs(a => { a.eligibleCount = 1; a.recommendedIndex = 1; }, take(2, 95), failed(1, 99));
  assert.deepEqual([wrong.row.state, wrong.row.audition.recommendedIndex, wrong.row.differs], ['done', null, ['recommendation']]);
});

test('a report with words this workbench does not know is no evidence and no reason to drop the job', async () => {
  for (const change of [a => { a.candidates[0].issues = [{ metric: 'wristOverbend', action: 'review_wrist', value: 3 }]; a.candidates[0].issueCount = 1; },
    a => { a.schema = 'ruyi.motion.audition.v2'; }, a => { a.candidates[1].eligible = false; }, (a, link) => { delete link.audition; },
    a => { a.reference = null; }, a => { a.pinTargets = null; }, a => { a.candidates[1].index = 2; }, a => { for (const c of a.candidates) c.index--; }, a => { delete a.candidates[0].sha256; }, (a, link) => { delete link.sourceHashes[clips[1]]; },
    (a, link) => { delete link.sources; }, (a, link) => { link.artifacts[0].type = 'motion.audition.v2'; },
    (a, link, body) => { const file = 'jobs/' + body.id + '/other.json'; link.artifacts[0].path = file; body.files = [file]; }]) {
    const { reply, row, warned } = await differs(change);
    assert.deepEqual([reply.ok, row.state, warned, row.audition, row.differs, row.quality_gate], [true, 'done', true, undefined, ['report'], 'not_evaluated']);
    assert.ok(!JSON.stringify(row).includes('wrist'));
  }
});

test('other files, other sources and another job are still useless', async () => {
  for (const change of [a => { a.candidates[0].sha256 = sha('swapped'); }, a => { a.reference = { sourceSha256: sha('swapped') }; }, (a, link) => { link.sourceHashes[clips[0]] = sha('other'); },
    (a, link, body) => { const file = 'jobs/' + sha('elsewhere').slice(0, 32) + '/audition.json'; link.artifacts[0].path = file; body.files = [file]; }]) {
    const reply = await status(report(change));
    assert.deepEqual([reply.ok, reply.rlink?.state], [false, 'invalid'], change.toString());
  }
  // The recorded report was changed afterwards.
  const good = report(), first = await status(good);
  assert.equal(first.rlink.state, 'done');
  const changed = structuredClone(good); changed.rlink.artifacts[0].sha256 = sha('edited');
  assert.equal((await status(changed)).rlink.state, 'invalid');
});

test('the ranking of a batch follows the same rule', async () => {
  const id = sha('batch').slice(0, 32), scores = [80, 90];
  const bio = score => ({ schema: 'ruyi.motion.biomechanics.v1', activity: 'general', style: 'neutral', status: 'passed', eligible: true, score, hardFailures: 0, unknownCount: 0, softWarnings: 0, highlights: [], sourceStart: 0, sourceEnd: 60,
    support: { source: 'fk_velocity_height', status: 'estimated', leftFraction: .5, rightFraction: .5, doubleFraction: 0, airFraction: 0, transitions: 5 } });
  const body = order => ({ ok: true, id: sha('batch' + order).slice(0, 32), state: 'done' });
  for (const [order, expected] of [[[2, 1], undefined], [[1, 2], ['order']]]) {
    const value = body(order), files = [1, 2].map(n => 'jobs/' + value.id + '/0' + n + '/motion.npz');
    Object.assign(value, { files, rlink: { schema, profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }, { name: 'biomechanics_limits', status: 'passed' }],
      ranking: order.map((candidate, i) => ({ candidate, status: 'passed', score: scores[candidate - 1], eligible: true, rank: i + 1 })),
      artifacts: files.map((file, i) => ({ path: file, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, candidate: i + 1, bytes: 10, sha256: sha(file), biomechanics: bio(scores[i]) })) } });
    const reply = await status(value), row = stored(reply.rlink.run);
    assert.deepEqual([row.state, row.differs, row.ranking.map(r => r.candidate)], ['done', expected, order]);
  }
});

test('the page shows the evidence of the engine and says that the numbers differ', async () => {
  const js = path.join(__dirname, '../../ruyi-workbench/app/public/js');
  const { auditionEvidence } = await import(pathToFileURL(path.join(js, 'hyperlink-body-model.js')).href);
  const { row } = await differs(a => { a.candidates.reverse(); a.recommendedIndex = 1; });
  assert.deepEqual(row.differs, ['order', 'recommendation']);
  assert.ok(auditionEvidence(row.audition, row.differs));
  const agreed = (await differs()).row;
  assert.ok(auditionEvidence(agreed.audition));
  assert.equal(auditionEvidence({ ...agreed.audition, eligibleCount: 1 }), null, 'without the mark the page stays strict');
});
