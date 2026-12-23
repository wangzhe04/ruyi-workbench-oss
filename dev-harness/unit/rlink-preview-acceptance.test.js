'use strict';
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

// Exercise the compiled host with an inert client and isolated project stores.
// No external process, account or model is required.
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-preview-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components'), project = path.join(root, 'project');
for (const dir of [data, registry, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK:'1'
});
const serverId = 'toolbox-kimodo';
const config = { privacyModeV1:'off', toolbox:{ autoDiscover:true, disabled:[] },
  desktopMcp:{ enabled:false, autodetect:false }, externalMcpServers:[], autoImportMcpServers:false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({
  schema:1, id:'kimodo', kind:'mcp', version:'1.2.0',
  run:{ cwd:root, command:process.execPath, args:['--version'] }
}));
const app = loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpEntryFingerprint',
  'mcpClientFingerprints','flushWorkbenchLogs']);
const link = app.RuyiHyperLink;
const entry = app.resolveExternalMcpServers(config).find(r=>r.id===serverId);
assert.equal(entry?._toolbox, 'kimodo');
const calls = [];
let response;
const client = { id:serverId, toolboxKimodo:true, tools:[{ name:'kimodo_status' },{ name:'kimodo_generate' }],
  async callTool(name,args){ calls.push({name,args}); return response; } };
app.mcpClients.set(serverId,client);
app.mcpClientFingerprints.set(serverId, app.mcpEntryFingerprint(entry));
const ctx = { session:{id:'test', cwd:project, mcpServers:[serverId]}, config, workingDir:project, canPoll:()=>true };
const schema = 'ruyi.hyperlink.v1';
function complete(id, sha='c'.repeat(64)) {
  const file = 'jobs/' + id + '/01/motion.npz';
  return { ok:true, id, state:'done', files:[file], rlink:{schema,profile:'motion',operation:'kimodo_generate',
    checks:[{name:'artifact_integrity',status:'passed'}],
    artifacts:[{ path:file,role:'master', type:'motion.clip',sha256:sha,bytes:1024,frames:60,joints:77,fps:30 }] } };
}
async function status(value, context=ctx) {
  response = value;
  return link.call(client,{serverId,toolName:'kimodo_status'},{id:value.id},context);
}
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const contextFor = workspace => ({ ...ctx, workingDir: workspace, session: { ...ctx.session, cwd: workspace } });
const projectFor = name => contextFor(fs.mkdtempSync(path.join(root, name)));
const model = import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/hyperlink-model.js')).href);

// One generation batch with four master candidates.
function fourMasters(id) {
  const value = complete(id);
  value.files.length = 0;
  value.rlink.artifacts.length = 0;
  for (let candidate = 1; candidate <= 4; candidate++) {
    const file = 'jobs/' + id + '/0' + candidate + '/motion.npz';
    value.files.push(file);
    value.rlink.artifacts.push({ path:file, role:'master', type:'motion.clip', candidate,
      sha256:sha('master-' + id + '-' + candidate), bytes:1024, frames:60, joints:77, fps:30, fidelity:'generated' });
  }
  return value;
}
function previewArtifact(jobId, master, overrides={}) {
  return { path:'motions/' + jobId + '/review.mp4', type:'video', role:'preview', candidate:master.candidate,
    sha256:sha('preview-' + jobId + '-' + master.candidate), bytes:256, frames:60, fps:30, joints:15,
    sourceSha256:master.sha256, sourceStart:0, sourceEnd:60, sourceFps:30, frameAligned:true, ...overrides };
}
function attachPreview(value, master, overrides={}) {
  const preview = previewArtifact(value.id, master, overrides);
  value.files.push(preview.path);
  value.rlink.artifacts.push(preview);
  return preview;
}
function reviewJob(id, master, overrides={}) {
  const preview = previewArtifact(id, master, overrides);
  return { ok:true, id, state:'done', files:[preview.path], rlink:{ schema, profile:'motion', operation:'kimodo_review',
    sources:[master.path], sourceHashes:{[master.path]:master.sha256},
    checks:[{name:'artifact_integrity',status:'passed'}], artifacts:[preview] } };
}
const byCandidate = (items, candidate) => items.find(item => item.candidate === candidate);
const previewsOf = item => (item?.previews || []).map(p => p.ref);

after(async()=>{
  app.mcpClients.delete(serverId);
  app.mcpClientFingerprints.delete(serverId);
  await app.flushWorkbenchLogs();
  if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-preview-')) {
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
});

test('candidate 3 never borrows candidate 1 preview in a four-master generation batch', async()=>{
  const context = projectFor('candidate-3-');
  const value = fourMasters('11'.repeat(16));
  const master1 = value.rlink.artifacts[0];
  const preview = attachPreview(value, master1);
  const result = await status(value, context);
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 400));
  const artifacts = result.rlink.artifacts;
  assert.deepEqual(artifacts.filter(a=>a.role==='master').map(a=>a.candidate), [1,2,3,4]);
  const storedPreview = artifacts.find(a=>a.role==='preview');
  assert.deepEqual([storedPreview.candidate, storedPreview.sourceSha256], [1, master1.sha256]);

  const library = await link.inspect({action:'library', run:result.rlink.run}, context, config);
  assert.equal(library.ok, true, JSON.stringify(library));
  assert.equal(library.items.length, 4);
  const one = byCandidate(library.items, 1), three = byCandidate(library.items, 3);
  assert.deepEqual(previewsOf(one), [storedPreview.ref]);
  assert.deepEqual(previewsOf(three), [], 'candidate 3 must not list candidate 1 preview');

  const compared = await link.inspect({action:'compare', ref:three.ref, otherRef:one.ref}, context, config);
  assert.equal(compared.ok, true, JSON.stringify(compared));
  assert.equal(compared.candidates[0].ref, three.ref);
  assert.deepEqual(previewsOf(compared.candidates[0]), []);
  assert.deepEqual(previewsOf(compared.candidates[1]), [storedPreview.ref]);

  const inspected = await link.inspect({action:'inspect', run:result.rlink.run}, context, config);
  assert.equal(inspected.ok, true, JSON.stringify(inspected));
  const rawPreview = inspected.receipt.artifacts.find(a=>a.role==='preview');
  assert.equal(rawPreview.candidate, 1);

  const { matchingPreviews } = await model;
  assert.deepEqual(matchingPreviews(three), [], 'model shows candidate 3 as unreviewed');
  assert.deepEqual(matchingPreviews({...three, previews:[rawPreview]}), [],
    'even when candidate 1 preview is supplied, candidate 3 must not match it');
  assert.deepEqual(matchingPreviews(one).map(p=>p.ref), [storedPreview.ref]);
});

test('a later review supplies a preview only to the exact source hash and candidate', async()=>{
  const context = projectFor('review-bind-');
  const generated = await status(fourMasters('22'.repeat(16)), context);
  assert.equal(generated.ok, true, JSON.stringify(generated).slice(0, 400));
  const masters = generated.rlink.artifacts.filter(a=>a.role==='master');
  const [master1, master2, master3, master4] = masters;

  const initial = await link.inspect({action:'library', run:generated.rlink.run}, context, config);
  assert.equal(initial.ok, true);
  for (const candidate of [1,2,3,4]) assert.deepEqual(previewsOf(byCandidate(initial.items, candidate)), []);

  const good = await status(reviewJob('33'.repeat(16), master3), context);
  assert.equal(good.ok, true, JSON.stringify(good).slice(0, 400));
  const goodPreview = good.rlink.artifacts[0];
  assert.deepEqual([goodPreview.candidate, goodPreview.sourceSha256], [3, master3.sha256]);

  const library = await link.inspect({action:'library', run:generated.rlink.run}, context, config);
  assert.equal(library.ok, true, JSON.stringify(library));
  const [one, two, three, four] = [1,2,3,4].map(c=>byCandidate(library.items, c));
  assert.deepEqual(previewsOf(three), [goodPreview.ref], 'candidate 3 matches the bound review preview');
  assert.deepEqual(previewsOf(one), []);
  assert.deepEqual(previewsOf(two), [], 'candidate 2 remains unreviewed');
  assert.deepEqual(previewsOf(four), [], 'candidate 4 remains unreviewed');

  const compared = await link.inspect({action:'compare', ref:three.ref, otherRef:two.ref}, context, config);
  assert.equal(compared.ok, true, JSON.stringify(compared));
  assert.deepEqual(previewsOf(compared.candidates[0]), [goodPreview.ref]);
  assert.deepEqual(previewsOf(compared.candidates[1]), []);

  const badReview = await status(reviewJob('44'.repeat(16), master3, {candidate:3, sourceSha256:master1.sha256}), context);
  assert.equal(badReview.ok, true, JSON.stringify(badReview).slice(0, 400));
  const badPreview = badReview.rlink.artifacts[0];
  assert.deepEqual([badPreview.candidate, badPreview.sourceSha256], [3, master1.sha256]);
  const afterBad = await link.inspect({action:'library', run:generated.rlink.run}, context, config);
  assert.equal(afterBad.ok, true, JSON.stringify(afterBad));
  const threeAfter = byCandidate(afterBad.items, 3), oneAfter = byCandidate(afterBad.items, 1);
  assert.deepEqual(previewsOf(threeAfter), [goodPreview.ref],
    'candidate 3 preview with another master SHA-256 is rejected');
  assert.deepEqual(previewsOf(oneAfter), [],
    'the mismatched preview must not attach to the master whose SHA-256 it names');
  assert(!previewsOf(threeAfter).includes(badPreview.ref));
  assert(!previewsOf(oneAfter).includes(badPreview.ref));

  const { matchingPreviews } = await model;
  assert.deepEqual(matchingPreviews(threeAfter).map(p=>p.ref), [goodPreview.ref]);
  assert.deepEqual(matchingPreviews(two), [], 'candidate 2 remains unreviewed in the model');
  assert.deepEqual(matchingPreviews(four), [], 'candidate 4 remains unreviewed in the model');
  assert.deepEqual(matchingPreviews({...threeAfter, previews:[goodPreview, badPreview]}).map(p=>p.ref), [goodPreview.ref]);
});

test('old previews without sourceSha256 stay unknown and never match a master', async()=>{
  const context = projectFor('legacy-preview-');
  const value = fourMasters('55'.repeat(16));
  const preview = attachPreview(value, value.rlink.artifacts[0]);
  delete preview.sourceSha256;
  const result = await status(value, context);
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 400));
  const storedPreview = result.rlink.artifacts.find(a=>a.role==='preview');
  assert.equal(Object.hasOwn(storedPreview, 'sourceSha256'), false);

  const library = await link.inspect({action:'library', run:result.rlink.run}, context, config);
  assert.equal(library.ok, true, JSON.stringify(library));
  for (const candidate of [1,2,3,4]) {
    assert.deepEqual(previewsOf(byCandidate(library.items, candidate)), [],
      'legacy preview must not be matched to candidate ' + candidate);
  }
  const compared = await link.inspect({action:'compare', ref:byCandidate(library.items,1).ref,
    otherRef:byCandidate(library.items,2).ref}, context, config);
  assert.equal(compared.ok, true, JSON.stringify(compared));
  assert.deepEqual(previewsOf(compared.candidates[0]), []);
  assert.deepEqual(previewsOf(compared.candidates[1]), []);

  const inspected = await link.inspect({action:'inspect', run:result.rlink.run}, context, config);
  assert.equal(inspected.ok, true, JSON.stringify(inspected));
  const rawPreview = inspected.receipt.artifacts.find(a=>a.role==='preview');
  assert.equal(Object.hasOwn(rawPreview, 'sourceSha256'), false);

  const { matchingPreviews } = await model;
  assert.deepEqual(matchingPreviews(byCandidate(library.items,1)), []);
  assert.deepEqual(matchingPreviews({...byCandidate(library.items,1), previews:[rawPreview]}), [],
    'an unbound old preview is never guessed onto a master');
});

test('a 15-joint proxy preview never counts as target rig, full-hand or finger verification', async()=>{
  const context = projectFor('proxy-preview-');
  const value = fourMasters('66'.repeat(16));
  const preview = attachPreview(value, value.rlink.artifacts[0], {joints:15});
  const result = await status(value, context);
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 400));
  const library = await link.inspect({action:'library', run:result.rlink.run}, context, config);
  assert.equal(library.ok, true, JSON.stringify(library));
  const item = byCandidate(library.items, 1);
  const inspected = await link.inspect({action:'inspect', run:result.rlink.run}, context, config);
  assert.equal(inspected.ok, true, JSON.stringify(inspected));
  const receipt = inspected.receipt;
  assert.equal(item.previews.length, 1);
  assert.equal(item.previews[0].joints, 15);
  assert.equal(receipt.artifacts.find(a=>a.role==='preview').joints, 15);

  // Nothing in the backend or frontend model may present the proxy preview as
  // target rig reload, editor verification or finger coverage evidence.
  assert.equal(item.editor, undefined);
  assert.equal(item.targetRig, undefined);
  assert.equal(receipt.editor, undefined);
  assert.equal(receipt.targetRig, undefined);
  assert.deepEqual(item.checks, [{name:'artifact_integrity',status:'passed'}]);
  assert.deepEqual(receipt.checks, [{name:'artifact_integrity',status:'passed'}]);
  assert.doesNotMatch(JSON.stringify({result:result.rlink,item,receipt}),
    /targetRig|finger|full[-_ ]?hand|editor_asset_reload|editorVerified/i);
  const { matchingPreviews, editorVerified, playbackVerified, rigEvidence } = await model;
  assert.equal(editorVerified(item), false);
  assert.equal(playbackVerified(item), false);
  assert.equal(rigEvidence(item.editor), null);
  assert.equal(matchingPreviews(item).length, 1, 'the proxy preview is still shown as a preview');
});

test('a 60-frame seam whose worst error is at frame 50 is proposed for observation', async()=>{
  const context = projectFor('seam-50-');
  const value = complete('77'.repeat(16));
  value.rlink.seams = [{startFrame:0, endExclusive:60, peakPair:[50,51], rotationPeakPair:[50,51],
    contactPeakPair:[50,51]}];
  const result = await status(value, context);
  assert.equal(result.ok, true, JSON.stringify(result).slice(0, 400));
  const plan = await link.inspect({action:'observe', run:result.rlink.run}, context, config);
  assert.equal(plan.ok, true, JSON.stringify(plan));
  assert.equal(plan.seam.startFrame, 0);
  assert.equal(plan.seam.endExclusive, 60);
  assert.deepEqual(plan.seam.peakPair, [50,51]);
  assert.deepEqual(plan.seam.rotationPeakPair, [50,51]);
  assert.deepEqual(plan.seam.contactPeakPair, [50,51]);
  assert.equal(plan.partial, true);
  assert(plan.windows.every(w=>w.firstFrame>=0 && w.endFrame<=60 && w.endFrame-w.firstFrame<=20 &&
    w.endFrame>w.firstFrame), JSON.stringify(plan.windows));
  const covered = plan.windows.some(w=>w.firstFrame<=50 && 50<w.endFrame);
  const uncoveredReported = [plan.uncovered, plan.uncoveredFrames, plan.missingFrames]
    .some(list=>Array.isArray(list) && list.includes(50));
  assert.equal(covered || uncoveredReported, true,
    'frame 50 must be in an observation window or explicitly reported uncovered: ' + JSON.stringify(plan));
});

test('the file preview may read pictures and films of the enabled motion engine, and nothing else there', async () => {
  const studio = path.join(root, 'studio'), id = 'a'.repeat(32), put = (...parts) => {
    const file = path.join(studio, ...parts); fs.mkdirSync(path.dirname(file), { recursive:true }); fs.writeFileSync(file, 'x'); return fs.realpathSync(file); };
  const may = (file, cfg = config) => link.studioMedia(file, cfg);
  const sheet = put('motions', id, 'sheet.png'), film = put('motions', id, 'review.mp4'), take = put('jobs', id, '01', 'sheet.png');
  for (const file of [sheet, film, take]) assert.equal(await may(file), true, file);
  for (const file of [put('motions', id, 'motion.json'), put('jobs', id, 'request.json'), put('inbox', id, 'photo.png'), put('motions', 'notes', 'sheet.png'), put('sheet.png'),
    put('motions', id, 'a', 'b', 'deep.png'), path.join(root, 'photo.png'), path.join(studio, 'motions', id, '..', '..', '..', 'photo.png')]) assert.equal(await may(file), false, file);
  assert.equal(await may(sheet, { ...config, toolbox:{ autoDiscover:true, disabled:['kimodo'] } }), false, 'engine switched off');
  assert.equal(await may(sheet, { ...config, workDataEncryptionV1:true }), false, 'encrypted work data');
  // Until 3.1 a chat that may not call the engine did not show its pictures either. Since 3.2 (155) that only limits calls: the page
  // asks for files that are there (GET /api/file/preview, its only caller), whatever this thread may do.
  assert.equal(link.studioMedia.length, 2, 'no thread decides about a file that exists');
  fs.linkSync(sheet, path.join(studio, 'motions', id, 'linked.png'));
  assert.equal(await may(sheet), false, 'a hard link may be any file');
});
