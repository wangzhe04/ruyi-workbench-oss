'use strict';
// The list of conclusions (docs/components/findings-v1): read, kept beside the files, shortened before anything else, added
// to jobs that were recorded without it, and shown by the page with nothing lost that the older boxes call failed.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-findings-')));
const [data, components, engine, project, studio] = ['data', 'components', 'engine', 'project', 'studio'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project, studio]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const run = { cwd: engine, command: process.execPath, args: ['--version'] };
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run }));
fs.writeFileSync(path.join(components, 'my-voice.json'), JSON.stringify({ schema: 1, id: 'my-voice', kind: 'mcp', name: 'Voice', version: '1', run,
  hyperlink: { schema: 1, studio, files: { roots: ['jobs'], master: ['audio.speech'] }, clock: { unit: 'ms' }, tools: { voice_generate: { role: 'submit' }, voice_status: { role: 'status' } } } }));
const app = loadServerInternals(['RuyiHyperLink', 'HyperLinkFindings', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const fixtures = path.join(__dirname, '../fixtures'), json = file => JSON.parse(fs.readFileSync(path.join(fixtures, file), 'utf8'));
const example = json('components/findings-v1.json'), sha = value => crypto.createHash('sha256').update(value).digest('hex'), limit = 131072;
let answer, sent;
const clientOf = (id, tools) => {
  const client = { id, tools: tools.map(name => ({ name, inputSchema: { type: 'object', properties: {} } })), callTool: async (name, args, timeout, options) => { sent = options; return structuredClone(answer); } };
  app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === id)));
  return client;
};
const voice = clientOf('toolbox-my-voice', ['voice_generate', 'voice_status']), motion = clientOf('toolbox-kimodo', ['kimodo_status']);
const ctx = { session: { id: 'findings', cwd: project }, config, workingDir: project, canPoll: () => true }, page = { ...ctx, recheckProject: async () => true };
const status = (client, tool, id) => app.RuyiHyperLink.call(client, { serverId: client.id, toolName: tool }, { id }, ctx);
const said = value => { answer = value; return status(voice, 'voice_status', value.id); };
const stored = id => { const [folder] = fs.readdirSync(path.join(data, 'hyperlink')); return JSON.parse(fs.readFileSync(path.join(data, 'hyperlink', folder, id + '.json'), 'utf8')); };
// The published example under another job number, with other conclusions.
const job = (id, findings, change = {}) => {
  const next = JSON.parse(JSON.stringify(example).replaceAll(example.id, id));
  if (findings === undefined) delete next.rlink.findings; else next.rlink.findings = findings;
  return { ...next, rlink: { ...next.rlink, ...change } };
};
const line = (code, status = 'failed', more = {}) => ({ code, status, text: 'About ' + code + '.', ...more });

test('the published example is kept beside the files, and the digest stays the one without it', async () => {
  const bare = (await said(job('voice-1'))).rlink, reply = await said(job('voice-2', example.rlink.findings)), row = stored(reply.rlink.run);
  assert.deepEqual(row.findings, example.rlink.findings);
  assert.equal(row.digest, sha(JSON.stringify(row.artifacts)));
  assert.deepEqual([row.state, row.quality_gate, 'findings' in stored(bare.run), JSON.stringify(row.artifacts).includes('clipping')], ['done', 'not_evaluated', false, false]);
  // The workbench tells the component that it wants the list.
  assert.deepEqual(sent.meta, { 'ruyi.hyperlink/host': { findings: [1] } });
  // A model gets what did not pass, the page everything.
  assert.deepEqual(reply.rlink.findings.map(f => f.code), ['clipping', 'score']);
  const shown = await app.RuyiHyperLink.inspect({ action: 'inspect', run: row.run }, page, config);
  assert.equal(shown.receipt.findings.length, 3);
});

test('only the faulty entry is lost, and nothing in the list ends a receipt', async () => {
  const good = line('kept', 'failed', { of: 0, frames: [1, 5], at: 3, value: 2, limit: 1, unit: 'ms', args: { a: 'x', n: 1 }, fix: 'Do it again.' });
  const faulty = [null, 'text', {}, line('Upper'), line('x', 'broken'), { code: 'x', status: 'failed' }, line('x', 'failed', { text: ' \n' }), line('x', 'failed', { value: '7' }),
    line('x', 'failed', { of: -1 }), line('x', 'failed', { frames: [5, 1], of: 0 }), line('x', 'failed', { args: { a: {} } }), line('x', 'failed', { group: 7 })];
  const reply = await said(job('voice-3', [...faulty, { ...good, secret: 'C:/x' }, line('no_file', 'failed', { of: 9, frames: [1, 2] }), line('no_clock', 'failed', { frames: [1, 2], at: 1 }), line('words', 'failed', { text: 'a\u202e\n b' })]));
  const row = stored(reply.rlink.run);
  assert.deepEqual([row.state, row.checks.length], ['done', 1]);
  assert.deepEqual(row.findings, [good, line('no_file'), line('no_clock'), { code: 'words', status: 'failed', text: 'a b' }]);
  assert.equal('findings' in stored((await said(job('voice-4', { rows: [] }))).rlink.run), false);
});

test('a level and a file that was handed in are kept, by the number that this file has in the record', async () => {
  const more = { args: { a: 1 } }, sources = ['inbox/none.wav', 'inbox/in.wav', 'jobs/0/audio.wav'], place = { frames: [20, 21], at: 20 };
  const list = [line('slides', 'measured', { level: 'warning', ...more }), line('aside', 'measured', { level: 'note' }), line('odd', 'measured', { level: 'loud' }), line('no_level', 'failed', { level: 'warning' }),
    line('hashed', 'failed', { source: 1, ...place }), line('named', 'failed', { source: 2, ...place }), line('unknown', 'failed', { source: 0, ...place }), line('nowhere', 'failed', { source: 7, ...place }),
    line('both', 'failed', { source: 2, of: 0, ...place }), line('faulty', 'failed', { source: '1' })];
  const row = stored((await said(job('voice-20', list, { sources, sourceHashes: { 'inbox/in.wav': sha('in'), 'jobs/0/audio.wav': sha('old') } }))).rlink.run), at = name => row.sources.indexOf(name);
  assert.ok(at(sha('in')) >= 0 && at('jobs/0/audio.wav') >= 0 && !JSON.stringify(row).includes('inbox/'));
  assert.deepEqual(row.findings, [list[0], list[1], line('odd', 'measured'), line('no_level'), line('hashed', 'failed', { source: at(sha('in')), ...place }), line('named', 'failed', { source: at('jobs/0/audio.wav'), ...place }),
    line('unknown'), line('nowhere'), line('both')]);
});

test('the remark that something is missing stays whenever a list is shortened', async () => {
  const rest = line('not_everything', 'inconclusive'), many = [...Array.from({ length: 70 }, (_, i) => line('bad_' + i)), rest];
  const reply = await said(job('voice-21', many)), row = stored(reply.rlink.run);
  assert.deepEqual([row.findings.length, row.findingsLeft, row.findings.at(-1)], [64, 7, rest]);
  assert.deepEqual([reply.rlink.findings.length, reply.rlink.findingsLeft, reply.rlink.findings.at(-1)], [8, 63, rest]);
  // Also of a list that nobody reads to its end.
  assert.deepEqual(stored((await said(job('voice-22', [...Array.from({ length: 1100 }, (_, i) => line('l_' + i)), rest]))).rlink.run).findings.at(-1), rest);
});

test('no answer to a model carries the whole list', async () => {
  const { run } = (await said(job('voice-23', [...Array.from({ length: 20 }, (_, i) => line('bad_' + i)), line('fine', 'passed')]))).rlink;
  const late = await said({ ok: true, id: 'voice-23', state: 'running' });
  assert.deepEqual([late.code, late.rlink.run, late.rlink.findings.length, late.rlink.findingsLeft], ['rlink.stale_response', run, 8, 12]);
});

test('conclusions of an analysis join those of its take with a place in the take, and what failed is never cut', () => {
  const take = { path: 'jobs/a/motion.npz' }, row = { artifacts: [{}, take], findings: Array.from({ length: 64 }, (_, i) => line('open_' + i, 'inconclusive', { of: 1 })) };
  const later = { sources: [take.path], findings: [line('far', 'failed', { source: 0, frames: [5, 9], at: 6 }), line('beyond', 'failed', { source: 0, frames: [5, 60] }), line('report', 'failed', { of: 0, frames: [1, 2] })], findingsLeft: 2 };
  const { findings, findingsLeft } = app.HyperLinkFindings.joined(row, take, later, 60);
  assert.deepEqual([findings.length, findingsLeft, findings.slice(-3)], [64, 5, [line('far', 'failed', { of: 1, frames: [5, 9], at: 6 }), line('beyond'), line('report')]]);
  assert.deepEqual(app.HyperLinkFindings.joined(row, take, null, 60).findings, row.findings);
  // Frames of a file that was handed in are no place in a take.
  assert.deepEqual(app.HyperLinkFindings.about({ artifacts: [take], findings: [line('x', 'failed', { source: 0, frames: [1, 2], at: 1 })] }, take).findings, [line('x')]);
});

test('the page: warnings are named, a cut list is not called fine, nothing is said twice, and a line names its take', async () => {
  const { conclusions, summary, flagged, whose } = await import(pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/hyperlink-findings.js')).href);
  const { t, setLocale } = await import(pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/i18n.js')).href), { fetch } = globalThis;
  Object.assign(globalThis, { document: { documentElement: {}, querySelectorAll: () => [] }, window: { dispatchEvent() {} }, fetch: async url => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(url, 'utf8')) }) });
  try { await setLocale('en-US'); } finally { globalThis.fetch = fetch; delete globalThis.document; delete globalThis.window; }
  assert.equal(t('hl.candidate', { n: 2 }), 'Take 2');
  const of = (findings, older, row = {}) => conclusions({ findings, ...row }, older), slide = line('seam_sliding', 'measured', { level: 'warning' }), rest = line('not_everything', 'inconclusive');
  const warned = of([slide]);
  assert.deepEqual([warned.warned, warned.open, flagged(warned)], [1, 0, true]);
  assert.equal(summary(warned), t('hl.findings.warned', { n: 1 }));
  assert.equal(summary(of([slide, line('score', 'measured', { value: 82 })])), [t('hl.findings.warned', { n: 1 }), t('hl.findings.score', { n: 82 })].join(' · '));
  const cut = of([line('fine', 'passed'), rest, rest]);
  assert.deepEqual([cut.open, cut.remarks, cut.lines.length, flagged(cut), summary(cut)], [0, [rest.text], 1, false, t('hl.findings.cut')]);
  assert.equal(summary(of([line('fine', 'passed')])), t('hl.findings.fine'));
  // An undecided check that the component has explained is not undecided once more. A failed one has to be open there, too.
  assert.equal(of([slide], [line('seam_sliding', 'inconclusive')]).lines.length, 1);
  assert.equal(of([slide], [line('seam_sliding')]).failed, 1);
  // Which take or file a line is about, only where there is a choice.
  const clip = n => ({ role: 'master', candidate: n, path: 'jobs/a/0' + n + '/motion.npz' }), two = whose({ artifacts: [clip(1), clip(2)] }), take = n => t('hl.candidate', { n });
  assert.deepEqual([two({ of: 1 }), two({}), whose({ artifacts: [clip(1)] })({ of: 0 }), whose({})({ args: { take: 3 } }), whose({})({ source: 0 })], [take(2), '', '', take(3), '']);
  assert.equal(whose({ artifacts: [{ role: 'master', name: 'Hall' }, { role: 'master', path: 'jobs/a/b.wav' }] })({ of: 1 }), 'b.wav');
  assert.equal(whose({ sources: ['jobs/a/b.wav', sha('x')] })({ source: 1 }), '');
});

test('too many: what failed stays, in the order of the component, and the rest is counted', async () => {
  const many = [...Array.from({ length: 70 }, (_, i) => line('fine_' + i, 'passed')), line('seen', 'measured'), line('open', 'inconclusive'), line('bad')];
  const row = stored((await said(job('voice-5', many))).rlink.run);
  assert.deepEqual([row.findings.length, row.findingsLeft, row.findings.slice(-3).map(f => f.code)], [64, 9, ['seen', 'open', 'bad']]);
  const long = stored((await said(job('voice-6', Array.from({ length: 64 }, (_, i) => line('l_' + i, i > 60 ? 'failed' : 'passed', { text: '长'.repeat(300) }))))).rlink.run);
  assert.ok(Buffer.byteLength(JSON.stringify(long.findings)) <= 24 * 1024 && long.findings.length < 64 && long.findings.at(-1).code === 'l_63');
  assert.equal(long.findings.length + long.findingsLeft, 64);
});

test('a record that is too long loses conclusions and nothing else', async () => {
  const wide = 'w'.repeat(75), files = n => Array.from({ length: n }, (_, i) => ({ path: 'jobs/ID/' + wide + '/' + wide + '/' + String(i).padStart(66, 'f') + '.wav', role: 'master', type: 'audio.speech', name: '名'.repeat(80), bytes: 1000 + i, sha256: sha('f' + i) }));
  const times = n => ({ durationMs: 80000000, precision: 'word', segments: Array.from({ length: n }, (_, i) => ({ startMs: 70000000 + i * 10, endMs: 70000005 + i * 10 })) });
  const heavy = (id, findings, segments) => job(id, findings, { artifacts: files(128).map(a => ({ ...a, path: a.path.replace('ID', id) })), timeline: times(segments) });
  const list = Array.from({ length: 60 }, (_, i) => line('c_' + i, i === 59 ? 'failed' : 'passed', { text: 't'.repeat(280) }));
  // As many times as fit just so without conclusions.
  let segments = 1024, plain;
  for (let i = 0; ; i++, segments -= 100) { plain = stored((await said(heavy('voice-7' + i, undefined, segments))).rlink.run); if (!plain.reduced) break; }
  const size = Buffer.byteLength(JSON.stringify(plain)); assert.ok(size > limit - 12000, 'close to the limit: ' + size);
  const reply = await said(heavy('voice-8', list, segments)), row = stored(reply.rlink.run);
  assert.ok(Buffer.byteLength(JSON.stringify(row)) < limit);
  assert.deepEqual([row.reduced, row.artifacts.length, row.artifacts.every(a => a.path && a.name), row.timeline.segments.length], [undefined, 128, true, segments]);
  assert.ok(row.findings.length < 60 && row.findings.at(-1).code === 'c_59' && row.findings.length + row.findingsLeft === 60, String(row.findings.length));
  // Shortened for its files: the same step as without conclusions, and then there is room for them.
  const over = heavy('voice-9', list, 1024); over.rlink.sourceHashes = Object.fromEntries(over.rlink.artifacts.map((a, i) => [a.path.replace('voice-9', 'voice-0'), sha('source' + i)]));
  const cut = stored((await said(over)).rlink.run);
  assert.ok(cut.reduced && cut.findings.length > row.findings.length && cut.artifacts.length === 128);
  assert.equal((await said(over)).rlink.state, 'done');
});

test('a job recorded without the list gets it at the next status, and one conclusion more is no other delivery', async () => {
  const before = (await said(job('voice-10'))).rlink, first = stored(before.run);
  const next = await said(job('voice-10', [line('clipping', 'failed', { of: 0, frames: [1, 2] })])), row = stored(before.run);
  assert.deepEqual([next.rlink.state, row.state, row.digest, row.findings.length], ['done', 'done', first.digest, 1]);
  await said(job('voice-10', [line('clipping'), line('pause')])); assert.equal(stored(before.run).findings.length, 2);
  // An answer without the list takes nothing away. Neither does a file that is gone and comes back.
  await said(job('voice-10')); assert.equal(stored(before.run).findings.length, 2);
  const changed = job('voice-10'); changed.rlink.artifacts[0].sha256 = sha('other');
  assert.equal((await said(changed)).rlink.state, 'invalid');
  assert.equal((await said(job('voice-10'))).rlink.state, 'done');
  assert.deepEqual([stored(before.run).state, stored(before.run).findings.length], ['done', 2]);
  await said(job('voice-10', [])); assert.deepEqual(stored(before.run).findings, []);
});

test('a conclusion stays with its file when a later answer names the files in another order', async () => {
  const id = sha('order').slice(0, 32), clip = n => ({ path: 'jobs/' + id + '/0' + n + '/motion.npz', role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, skeleton: 'somaskel77', candidate: n, bytes: 100 + n, sha256: sha('clip' + n) });
  const report = (files, findings) => ({ ok: true, id, state: 'done', files: files.map(a => a.path), result: {}, rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts: files, ...(findings ? { findings } : {}) } });
  answer = report([clip(1), clip(2)]);
  const { run, digest } = (await status(motion, 'kimodo_status', id)).rlink;
  answer = report([clip(2), clip(1)], [line('second', 'failed', { of: 0, frames: [3, 4] }), line('job')]);
  const reply = await status(motion, 'kimodo_status', id), row = stored(run);
  assert.deepEqual([row.state, row.digest, row.findings.map(f => f.of), reply.rlink.findings.map(f => f.of)], ['done', digest, [1, undefined], [1, undefined]]);
  // In the library each take has its own conclusions and those about the whole job. A model reads them in the record.
  const library = await app.RuyiHyperLink.inspect({ action: 'library', run }, page, config), of = n => library.items.find(a => a.candidate === n).findings.map(f => f.code);
  assert.deepEqual([of(1), of(2)], [['job'], ['second', 'job']]);
  assert.ok((await app.RuyiHyperLink.inspect({ action: 'library', run }, ctx, config)).items.every(a => a.findings === undefined));
});

test('recorded answers with the list of the real engine: same receipts, and nothing the older boxes call failed is missing', async () => {
  const lists = json('hyperlink-recorded/findings.json'), { conclusions } = await import(pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/hyperlink-findings.js')).href);
  const { olderFindings } = await import(pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/hyperlink-body.js')).href);
  let looked = 0;
  for (const recorded of json('hyperlink-recorded/engine-answers.json').filter(a => lists[a.id])) {
    answer = { ok: true, ...recorded };
    const { run } = (await status(motion, 'kimodo_status', recorded.id)).rlink, plain = stored(run);
    answer = { ok: true, ...recorded, rlink: { ...recorded.rlink, findings: lists[recorded.id] } };
    await status(motion, 'kimodo_status', recorded.id);
    const { findings, verifiedAt, ...row } = stored(run), { verifiedAt: _, ...first } = plain;
    assert.deepEqual(row, first, recorded.id);
    // The record knows a file from the inbox by its digest only, so its number can be another one.
    const { sources = [], sourceHashes = {} } = recorded.rlink, here = name => [name, sourceHashes[name]].map(s => (row.sources || []).indexOf(s)).find(i => i >= 0);
    assert.deepEqual(findings, lists[recorded.id].map(f => f.source === undefined ? f : { ...f, source: here(sources[f.source]) }), recorded.id);
    for (const c of row.checks.filter(c => ['failed', 'invalid', 'inconclusive'].includes(c.status))) {
      looked++;
      // Both with the list of the engine and with one that forgot everything.
      for (const list of [findings, [line('score', 'measured')]])
        assert.ok(conclusions({ ...row, findings: list }, olderFindings({ ...row, findings: list })).lines.some(f => f.code === c.name && f.status !== 'passed' && f.status !== 'measured'), recorded.id + ' ' + c.name);
    }
  }
  assert.ok(looked >= 7, String(looked));
});
