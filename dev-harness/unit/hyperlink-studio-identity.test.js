'use strict';
// The receipts of a project belong to its studio. Builds up to 3.1.0-rc.13 put every launch detail of the engine into
// their identity, so an added variable hid the whole history. An older host is played by this server with its identity
// function put back. It writes a real store, which the current host then has to read and continue.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-studio-identity-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components');
for (const dir of [data, registry]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK: '1'
});
const serverId = 'toolbox-kimodo', schema = 'ruyi.hyperlink.v1';
const config = { privacyModeV1:'off', toolbox:{ autoDiscover:true, disabled:[] },
  desktopMcp:{ enabled:false, autodetect:false }, externalMcpServers:[], autoImportMcpServers:false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const names = ['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpClientFingerprints','mcpEntryFingerprint',
  'invalidateToolboxCache','flushWorkbenchLogs'];
const current = loadServerInternals(names);
const older = loadServerInternals(names, { transform: source => {
  // A baseline from before the change needs no patch.
  if (process.env.RUYI_TEST_SERVER_JS && !source.includes('function motionStudio(') && !source.includes('function studioOf(module, entry) {')) return source;
  for (const [head, body] of [['function moduleIdentity(module, entry) {','return launchIdentity(entry);'],
    ['async function identityOf(dir, id) {','return identity;'], ['async function recognise(dir, row) {','return;']]) {
    assert.equal(source.split(head).length, 2, head);
    source = source.replace(head, head + ' ' + body);
  }
  return source;
} });
after(async () => {
  for (const app of [current, older]) await app.flushWorkbenchLogs();
  if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

const tools = ['kimodo_generate','motion_audition','motion_compose','kimodo_review','kimodo_status'].map(name => ({
  name, inputSchema:{ type:'object', properties:{ expectedSources:{type:'object'}, idempotencyKey:{type:'string'} } } }));
let step = 0;
// One engine installation. It keeps its jobs on disk, as the real one does, and no two studios make the same bytes.
function installation(name) {
  const cwd = path.join(root, name), studio = path.join(cwd, 'studio');
  fs.mkdirSync(studio, { recursive: true });
  const write = (file, bytes) => {
    fs.mkdirSync(path.dirname(path.join(studio, file)), { recursive: true });
    fs.writeFileSync(path.join(studio, file), bytes);
    return { path:file, sha256:sha(bytes), bytes:bytes.length };
  };
  const finish = (id, operation, artifacts, extra = {}) => {
    const status = { ok:true, id, state:'done', files:artifacts.map(a => a.path), rlink:{ schema, profile:'motion', operation, artifacts,
      checks:[{ name:'artifact_integrity', status:'passed' }, ...(extra.checks || [])], ...extra.link } };
    write('jobs/' + id + '/status.json', Buffer.from(JSON.stringify(status)));
    return status;
  };
  const clip = (id, frames = 60) => ({ ...write('jobs/' + id + '/01/motion.npz', Buffer.from([name, id, 'clip'].join('/'))),
    role:'master', type:'motion.clip', frames, joints:77, fps:30, skeleton:'somaskel77', fidelity:'generated', candidate:1 });
  const stored = id => { try { return JSON.parse(fs.readFileSync(path.join(studio, 'jobs', id, 'status.json'), 'utf8')); } catch { return null; } };
  const client = { id:serverId, toolboxKimodo:true, tools, async callTool(tool, args) {
    const id = tool === 'kimodo_status' ? args.id : sha(schema + '/motion/' + args.idempotencyKey).slice(0, 32);
    const known = stored(id);
    if (tool === 'kimodo_status') return known || { ok:false, error:'unknown job' };
    if (known) return known;
    const link = { sources:Object.keys(args.expectedSources || {}), sourceHashes:args.expectedSources };
    if (tool === 'kimodo_review') {
      const film = write('motions/' + id + '/review.mp4', Buffer.from([name, id, 'film'].join('/')));
      return finish(id, tool, [{ ...film, role:'preview', type:'video', frames:60, fps:30, sourceStart:0, sourceEnd:60, sourceFps:30,
        frameAligned:true, sourceSha256:args.expectedSources[args.source] }], { link });
    }
    if (tool === 'motion_audition') {
      const candidates = args.motions.map((p, i) => ({ index:i+1, sha256:args.expectedSources[p], frames:60, fps:30, joints:77, status:'passed',
        eligible:true, score:90-i, checks:{ criteria:'passed', biomechanics:'measured' }, issueCount:0, issues:[], metrics:{ maxRootAcceleration:5 } }));
      return finish(id, tool, [{ ...write('jobs/' + id + '/audition.json', Buffer.from(id)), role:'metadata', type:'motion.audition' }], {
        checks:[{ name:'audition_constraints', status:'passed' }], link:{ ...link, audition:{ schema:'ruyi.motion.audition.v1', reviewRequired:true,
          status:'passed', briefId:args.briefId, count:candidates.length, eligibleCount:candidates.length, recommendedIndex:1, candidates } } });
    }
    if (tool === 'motion_compose') {
      const { clips, expectedSources, idempotencyKey, ...settings } = args;
      let end = 0;
      const ranges = clips.map(c => { const startFrame = end - (c.blendFrames || 0); end = startFrame + c.endFrame - c.startFrame;
        return { source:c.source, sourceStart:c.startFrame, sourceEnd:c.endFrame, sourceFps:30, startFrame, endExclusive:end }; });
      return finish(id, tool, [clip(id, end)], { link:{ ...link, settings, timeline:{ ranges } } });
    }
    if (args.replaceRange) return finish(id, tool, [clip(id)], { checks:[{ name:'outside_unchanged', status:'passed' }], link:{ ...link, replaceRange:args.replaceRange } });
    return finish(id, tool, [clip(id)], { link });
  } };
  return { cwd, studio, client, stored };
}
// Register an engine and connect one host to it.
function connect(app, engine, run = {}) {
  fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({ schema:1, id:'kimodo', kind:'mcp', version:'2.1.0',
    run:{ cwd:engine.cwd, command:process.execPath, args:['--version'], env:{}, ...run } }));
  app.invalidateToolboxCache();
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === serverId);
  app.mcpClients.set(serverId, engine.client);
  app.mcpClientFingerprints.set(serverId, app.mcpEntryFingerprint(entry));
}
function workspace() {
  const cwd = path.join(root, 'project-' + ++step);
  fs.mkdirSync(cwd);
  const ctx = { session:{ id:'session', cwd, mcpServers:[serverId] }, config, workingDir:cwd, canPoll:()=>true };
  const dir = path.join(data, 'hyperlink', sha(fs.realpathSync.native(cwd)));
  return { ctx, dir, files:() => Object.fromEntries(fs.readdirSync(dir).sort().map(f => [f, fs.readFileSync(path.join(dir, f), 'utf8')])) };
}
const host = (app, engine, place) => ({
  run:async (tool, args) => app.RuyiHyperLink.call(engine.client, { serverId, toolName:tool }, args, place.ctx),
  read:args => app.RuyiHyperLink.inspect(args, place.ctx, config),
  save:args => app.RuyiHyperLink.inspect(args, place.ctx, config, true),
  preview:args => app.RuyiHyperLink.preview(args, place.ctx, config),
  master:args => app.RuyiHyperLink.master(args, place.ctx, config)
});
const key = label => sha('key/' + label).slice(0, 32);
const good = result => { assert.equal(result?.ok, true, JSON.stringify(result)); return result; };
const label = { category:'walk', tags:['slow'], favorite:true };
const bind = m => ({ [m.path]:m.sha256 });

// A project with everything that names a receipt.
async function history(h, tag) {
  const walk = good(await h.run('kimodo_generate', { idempotencyKey:key(tag + 'walk') })).rlink, a = walk.artifacts[0];
  const film = good(await h.run('kimodo_review', { source:a.path, expectedSources:bind(a), idempotencyKey:key(tag + 'film') })).rlink;
  good(await h.run('motion_compose', { idempotencyKey:key(tag + 'cut'), expectedSources:bind(a), unreal:false,
    clips:[{ source:a.path, startFrame:0, endFrame:20 }] }));
  const patch = good(await h.run('kimodo_generate', { idempotencyKey:key(tag + 'patch'), expectedSources:bind(a),
    replaceRange:{ source:a.path, startFrame:10, endFrame:20, generatedFrames:10, preservedFrames:50 } })).rlink;
  const pick = { run:walk.run, digest:walk.digest, ref:a.ref };
  good(await h.save({ track:'hero', expectedRevision:0, ...pick, layers:[{ ref:a.ref, atMs:0 }] }));
  good(await h.save({ track:'library', expectedRevision:0, ...pick, catalog:label }));
  const plan = good(await h.save({ track:'hero', expectedRevision:1, planFrom:a.ref, run:patch.run, digest:patch.digest, ref:patch.artifacts[0].ref })).plan;
  const request = { refs:[patch.artifacts[0].ref], seconds:2, budget:{ generations:0, candidates:0, reviews:1 } };
  const brief = good(await h.read({ action:'brief', brief:request }));
  assert.equal(brief.stage, 'audition', JSON.stringify(brief));
  good(await h.run(brief.next.tool, brief.next.arguments));
  return { walk, a, film, patch, pick, plan, request, brief };
}
// Everything stays readable and can be continued, and reading changes no stored file.
async function continues(h, place, past) {
  const { walk, a, film, plan, request, brief } = past, before = place.files();
  const library = good(await h.read({ action:'library' }));
  assert.equal(library.total, 3);
  const card = library.items.find(m => m.ref === a.ref);
  assert.equal(card.catalog.revision, 1);
  assert.deepEqual(card.previews.map(p => p.ref), [film.artifacts[0].ref]);
  assert.equal((await h.read({ action:'library', favorite:true })).total, 1);
  assert.equal((await h.read({ action:'list' })).total, 5);
  assert.deepEqual((await h.read({ action:'tracks' })).tracks.map(t => [t.track, t.revision, t.ref]), [['hero', 1, a.ref]]);
  assert.equal(good(await h.read({ action:'selected', track:'hero' })).ref, a.ref);
  assert.equal(good(await h.read({ action:'timeline', track:'hero' })).tracks.length, 1);
  good(await h.read({ action:'export', track:'hero' }));
  assert.equal(good(await h.read({ action:'plan', planId:plan.id })).plan.state, plan.state);
  assert.equal((await h.read({ action:'plans' })).total, 1);
  assert.ok(good(await h.read({ action:'graph', ref:a.ref })).edgeCount >= 3);
  assert.ok(Buffer.isBuffer(await h.preview({ ref:film.artifacts[0].ref, sha256:film.artifacts[0].sha256 })));
  assert.ok((await h.master({ ref:a.ref, sha256:a.sha256 }))?.bytes.length);
  const resumed = good(await h.read({ action:'brief', brief:{ id:brief.briefId } }));
  assert.equal(resumed.budget.used.auditions, 1);
  // The same request is the same job of work. It must not get a second budget.
  assert.equal((await h.read({ action:'brief', brief:request })).budget.used.auditions, 1);
  assert.deepEqual(place.files(), before);
  // The next step of the brief joins the journal that is already there.
  assert.equal(resumed.next?.tool, 'kimodo_review', JSON.stringify(resumed));
  good(await h.run(resumed.next.tool, resumed.next.arguments));
  const ready = good(await h.read({ action:'brief', brief:{ id:brief.briefId } }));
  assert.equal(ready.stage, 'ready', JSON.stringify(ready));
  assert.deepEqual([ready.budget.used.auditions, ready.budget.used.reviews], [1, 1]);
  // A recheck keeps the run, so every reference stays valid. It adds no second receipt.
  assert.equal(good(await h.run('kimodo_status', { id:walk.jobId, rlinkWait:0 })).rlink.run, walk.run);
  assert.equal((await h.read({ action:'list' })).total, 6);
  const cut = await h.read({ action:'plan', planId:plan.id });
  const node = cut.plan.nodes.find(n => n.operation === 'motion_compose');
  assert.equal(node.state, 'ready', JSON.stringify(node));
  const redone = good(await h.run(node.tool, node.arguments)).rlink;
  good(await h.run('kimodo_status', { id:redone.jobId, rlinkWait:0 }));
  assert.equal((await h.read({ action:'plan', planId:plan.id })).plan.nodes.find(n => n.run === node.run).state, 'done');
  const next = redone.artifacts[0];
  assert.equal(good(await h.save({ track:'hero', expectedRevision:1, run:redone.run, digest:redone.digest, ref:next.ref })).revision, 2);
  assert.equal(good(await h.save({ track:'library', expectedRevision:1, ...past.pick, catalog:{ ...label, tags:['fast'] } })).catalog.revision, 2);
  assert.equal((await h.read({ action:'library' })).total, 4);
}

for (const [title, change] of [
  ['the registration is untouched', engine => ({ engine })],
  ['a variable was added', engine => ({ engine, run:{ env:{ OMP_NUM_THREADS:'4' } } })],
  ['the launch command moved', engine => {
    const node = path.join(root, 'moved-' + step + path.extname(process.execPath));
    fs.writeFileSync(node, '');
    return { engine, run:{ command:node, args:['-B'] } };
  }],
  ['the studio folder moved', engine => {
    const cwd = engine.cwd + '-moved';
    fs.renameSync(engine.cwd, cwd);
    return { engine:{ ...installation(path.basename(cwd)), cwd } };
  }],
]) test('a store of an older host stays readable and savable when ' + title, async () => {
  const engine = installation('old-' + ++step), place = workspace();
  connect(older, engine);
  const past = await history(host(older, engine, place), step);
  const now = change(engine);
  connect(current, now.engine, now.run);
  await continues(host(current, now.engine, place), place, past);
});

test('a store of this host outlives a new variable and a moved command', async () => {
  const engine = installation('new-' + ++step), place = workspace();
  connect(current, engine);
  const past = await history(host(current, engine, place), step);
  connect(current, engine, { env:{ RUYI_KIMODO_ENCODER:'cpu' }, args:['-B', '--version'] });
  await continues(host(current, engine, place), place, past);
});

test('an upgrade that links its studio to the old folder keeps the identity', { skip:process.platform !== 'win32' && 'junctions' }, async () => {
  const engine = installation('linked-' + ++step), place = workspace();
  connect(current, engine);
  const past = await history(host(current, engine, place), step);
  const cwd = path.join(root, 'upgrade-' + step);
  fs.mkdirSync(cwd);
  fs.symlinkSync(engine.studio, path.join(cwd, 'studio'), 'junction');
  connect(current, { ...engine, cwd });
  const h = host(current, engine, place);
  assert.equal((await h.read({ action:'library' })).total, 3);
  assert.equal(good(await h.run('kimodo_status', { id:past.walk.jobId, rlinkWait:0 })).rlink.run, past.walk.run);
  fs.unlinkSync(path.join(cwd, 'studio'));
});

test('receipts of both formats work together, and one file recorded twice is one clip', async () => {
  const engine = installation('mixed-' + ++step), place = workspace();
  connect(older, engine);
  const old = host(older, engine, place), past = await history(old, step);
  // The same job again after a change of the launch command: older hosts made a second receipt.
  connect(older, engine, { env:{ A:'1' } });
  const twin = good(await old.run('kimodo_status', { id:past.walk.jobId, rlinkWait:0 })).rlink;
  assert.notEqual(twin.run, past.walk.run);
  connect(current, engine, { env:{ B:'1' } });
  const h = host(current, engine, place);
  const fresh = good(await h.run('kimodo_generate', { idempotencyKey:key(step + 'fresh') })).rlink;
  const library = await h.read({ action:'library' });
  assert.equal(library.total, 4);
  assert.equal(library.items.find(m => m.sha256 === past.a.sha256).ref, past.a.ref, 'the labelled record');
  // Old and new clips in one selection, with the review of an old master.
  const layers = [{ ref:past.a.ref, atMs:0 }, { ref:past.film.artifacts[0].ref, atMs:0 }, { ref:fresh.artifacts[0].ref, atMs:2000 }];
  good(await h.save({ track:'both', expectedRevision:0, run:fresh.run, digest:fresh.digest, ref:fresh.artifacts[0].ref, layers }));
  assert.equal(good(await h.read({ action:'export', track:'both' })).manifest.assets.length, 3);
  // A file that changed takes every record of the job out of use.
  const file = path.join(engine.studio, 'jobs', past.walk.jobId, 'status.json');
  fs.writeFileSync(file, JSON.stringify({ ok:true, id:past.walk.jobId, state:'failed', code:'motion.artifact_changed' }));
  assert.equal((await h.run('kimodo_status', { id:past.walk.jobId, rlinkWait:0 })).code, 'rlink.invalid');
  assert.ok(!(await h.read({ action:'library' })).items.some(m => m.sha256 === past.a.sha256));
});

test('another studio in the same project stays out, also when it has a job of the same ID', async () => {
  const mine = installation('mine-' + ++step), theirs = installation('theirs-' + step), place = workspace();
  for (const [app, tag] of [[older, 'older'], [current, 'current']]) {
    connect(app, theirs);
    const h = host(app, theirs, place);
    const row = good(await h.run('kimodo_generate', { idempotencyKey:key(step + 'shared') })).rlink;
    good(await h.save({ track:'theirs_' + tag, expectedRevision:0, run:row.run, digest:row.digest, ref:row.artifacts[0].ref }));
  }
  connect(current, mine);
  const h = host(current, mine, place);
  const visible = async () => [(await h.read({ action:'list' })).total, (await h.read({ action:'library' })).total, (await h.read({ action:'tracks' })).total];
  assert.deepEqual(await visible(), [0, 0, 0]);
  const own = good(await h.run('kimodo_generate', { idempotencyKey:key(step + 'shared') })).rlink;
  assert.deepEqual(await visible(), [1, 1, 0]);
  assert.equal((await h.read({ action:'library' })).items[0].sha256, own.artifacts[0].sha256);
  assert.equal((await h.read({ action:'selected', track:'theirs_older' })).code, 'rlink.not_found');
  // The name is taken in this project. Say so, or the save fails for ever without a reason.
  const taken = await h.save({ track:'theirs_older', expectedRevision:1, run:own.run, digest:own.digest, ref:own.artifacts[0].ref });
  assert.equal(taken.code, 'rlink.track');
  assert.match(taken.error, /another studio/);
  connect(current, theirs);
  assert.equal((await host(current, theirs, place).read({ action:'library' })).items.length, 1);
  assert.notEqual((await host(current, theirs, place).read({ action:'library' })).items[0].sha256, own.artifacts[0].sha256);
});
