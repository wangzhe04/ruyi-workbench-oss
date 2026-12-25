'use strict';
// Before a motion job starts, the person who is asked sees what will really be made, and exactly that is sent, or nothing. Real turns (09), a
// real helper (08), the real decision core (13d) and the real plans. The model and the engine are fakes in this process: the engine writes down
// what it receives, and every fact of the card is compared with that.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), http = require('node:http');
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-step-card-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components');
for (const dir of [data, registry, path.join(root, 'editor-projects')]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK: '1' });
fs.writeFileSync(path.join(root, 'editor-projects', 'project-hero.json'), JSON.stringify({ engine: 'godot' }));
fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '1.2.0', run: { cwd: root, command: process.execPath, args: ['--version'] } }));

const sha = value => crypto.createHash('sha256').update(value).digest('hex'), wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (what, ms = 20000) => { for (const end = realNow() + ms; ; await wait(10)) { const got = await what(); if (got) return got; if (realNow() > end) assert.fail('waited in vain: ' + what); } };
// The fake clock: the real one, moved.
const realNow = Date.now; let shift = 0; Date.now = () => realNow() + shift;
const minutes = { timeout: 300000 }, SERVER = 'toolbox-kimodo', PREFIX = 'toolbox_kimodo__', schema = 'ruyi.hyperlink.v1';

// ---- the engine ----
const sent = [];
const TOOLS = ['kimodo_generate', 'kimodo_score', 'kimodo_convert', 'kimodo_review', 'kimodo_info', 'kimodo_cancel', 'kimodo_status', 'motion_audition', 'motion_compose', 'motion_loop', 'motion_keyframe', 'motion_scene',
  'motion_fit', 'motion_perform', 'motion_follow', 'motion_listen', 'motion_analyze', 'motion_asset_inspect', 'motion_asset_import', 'motion_asset_ue', 'motion_editor_inspect', 'motion_editor_import', 'motion_editor_playback', 'motion_new_thing'];
const steps = { stepsMin: {}, stepsMax: {} };
const properties = name => ({ expectedSources: { type: 'object' }, idempotencyKey: { type: 'string' }, device: { enum: ['cpu', 'auto', 'cuda'] }, ...(name === 'motion_compose' ? { timeMap: {} } : {}),
  ...(name === 'motion_audition' ? { criteria: { properties: steps }, phases: { items: { properties: { startFrame: {}, endFrame: {}, criteria: { properties: steps } } } } } : {}) });
const engine = { id: SERVER, toolboxKimodo: true, tools: TOOLS.map(name => ({ name, description: name, inputSchema: { type: 'object', properties: properties(name) } })),
  async listTools() { return this.tools; }, kill() {},
  // Every job ends at once and without a result, so nothing waits for it and nothing wakes a thread later.
  async callTool(name, args) {
    sent.push({ name, args: JSON.parse(JSON.stringify(args)) });
    const done = finished.get(args.id); if (name === 'kimodo_status' && done) return done;
    return name === 'kimodo_info' || !args.idempotencyKey ? { ok: true } : { ok: true, id: sha(schema + '/motion/' + args.idempotencyKey).slice(0, 32), state: 'failed', error: 'no result here' };
  } };
const finished = new Map();

const app = loadServerInternals(['RuyiHyperLink', 'HyperLinkTickets', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'mutateConfig', 'readConfig', 'openThread', 'loadSession', 'runSessionTurn',
  'stopSession', 'pendingPermissions', 'decideIntervention', 'handleApi', 'RUNTIME', 'StewardHooks', 'turnSettlers', 'turnOutcomePending', 'runSubAgentCore', 'activeOpenAiProvider', 'askAboutCall', 'updateSessionMeta', 'RUYI_EVENTS',
  'killAllMcpClients', 'flushWorkbenchLogs', 'readInterventions', 'stewardPendingShown', 'stewardPendingExecutionSummary']);
const link = app.RuyiHyperLink;
function run(on = true) {   // whether the engine is running
  if (!on) { app.mcpClients.delete(SERVER); return; }
  app.mcpClients.set(SERVER, engine);
  app.mcpClientFingerprints.set(SERVER, app.mcpEntryFingerprint(app.resolveExternalMcpServers(settings).find(e => e.id === SERVER)));
}
// Counts how often the plan of a card is let go.
let released = [];
const describe = link.describe;
const counted = async (...given) => { const row = await describe(...given); if (!row?.release) return row; const i = released.push(0) - 1, let_go = row.release; return { ...row, release: () => { released[i]++; let_go(); } }; };

// ---- the model ----
let script = [], settings;
const model = {};
const ready = (async () => {
  model.fake = await startFakeProvider({ handler: request => {
    if (request.messages.at(-1)?.role === 'tool' || !script.length) return textFrames('done');
    return toolCallFrames(script.map(call => ({ ...call, id: 'call_' + crypto.randomBytes(4).toString('hex') })));
  } });
  model.web = http.createServer((req, res) => app.handleApi(req, res, req.url.split('?')[0])); app.RUNTIME.token = 't';
  await new Promise(resolve => model.web.listen(0, '127.0.0.1', resolve));
  await app.mutateConfig(now => Object.assign(now, { activeProvider: 'f', providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: model.fake.url, apiKey: 'sk-fixture-0815-4242', model: 'm', models: [{ id: 'm', label: 'M' }] }],
    permissionMode: 'default', toolLoadingMode: 'full', defaultWorkspace: root, externalMcpServers: [], desktopMcp: { enabled: false }, enableMcpDropIn: false, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false,
    stewardEnabledV1: true, schedulerEnabledV1: false, privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] } }));
  settings = await app.readConfig();
})();
beforeEach(async () => { await ready; run(); sent.length = 0; released = []; shift = 0; script = []; link.describe = counted; });
after(async () => {
  Date.now = realNow; app.mcpClients.delete(SERVER); app.killAllMcpClients(); model.web.closeAllConnections(); model.web.close(); await model.fake.close();
  await app.flushWorkbenchLogs();
  if (path.dirname(root) === temp && path.basename(root).startsWith('ruyi-step-card-')) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

// ---- one thread ----
let threads = 0;
async function thread() {
  const cwd = path.join(root, 'project-' + ++threads); fs.mkdirSync(cwd);
  const { id } = await app.openThread({ by: 'user', title: 'Motion', cwd }), session = { id, cwd };
  return { id, cwd, ctx: { session, config: settings, workingDir: cwd, canPoll: () => true } };
}
const allow = { action: 'allow' };
const decide = (at, card, payload = allow, more = {}) => app.decideIntervention({ missionId: at.id, interventionId: card.requestId, payload, source: 'legacy_permission', contractRequest: false, ...more });
// One turn: the model makes these calls in one message, they run one after the other, and answer(card, i) is what happens to each question.
async function turn(at, calls, answer = card => decide(at, card)) {
  script = [].concat(calls).map(call => ({ name: (call.proxy ? '' : PREFIX) + call.name, args: call.args }));
  const events = [], cards = [], answers = [];
  await app.runSessionTurn({ sessionId: at.id, message: 'Make it.', source: 'http', onEvent: event => {
    events.push(event);
    if (event.type === 'permission_request') { cards.push(event); answers.push(Promise.resolve().then(() => answer(event, cards.length - 1))); }
  } });
  await Promise.all(answers);
  await until(() => !app.turnSettlers.has(at.id) && !app.turnOutcomePending.has(at.id));
  return { events, cards, results: events.filter(event => event.type === 'tool_result').map(event => event.content), sent: sent.filter(row => row.name !== 'kimodo_status') };
}
const brief = async (at, body) => { const plan = await link.inspect({ action: 'brief', brief: body }, at.ctx, settings); assert.ok(plan.next, JSON.stringify(plan).slice(0, 600)); return plan; };
const again = (at, plan) => link.inspect({ action: 'brief', brief: { id: plan.briefId } }, at.ctx, settings);
const stepOf = plan => ({ name: plan.next.tool, args: plan.next.arguments });
// A finished motion with a record in this project.
async function take(at, seed, candidate = 1, frames = 60) {
  const id = sha(seed + at.id).slice(0, 32), files = [1, 2].map(n => ({ path: 'jobs/' + id + '/0' + n + '/motion.npz', role: 'master', type: 'motion.clip', sha256: sha(seed + n), bytes: 1024, frames, joints: 77, fps: 30, skeleton: 'somaskel77', fidelity: 'generated', candidate: n }));
  finished.set(id, { ok: true, id, state: 'done', files: files.map(f => f.path), rlink: { schema, profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts: files } });
  const result = await link.call(engine, { serverId: SERVER, toolName: 'kimodo_status' }, { id }, at.ctx);
  assert.ok(result.ok, JSON.stringify(result));
  sent.length = 0;
  return result.rlink.artifacts[candidate - 1];
}
const bare = ({ idempotencyKey, ...args }) => args;
const facts = (job, wanted) => Object.fromEntries(Object.keys(wanted).map(key => [key, job[key]]));
const tenth = frames => Math.round(frames / 3) / 10;
const journal = (plan, step = 1) => {
  const name = 'brief-' + plan.briefId + '-' + String(step).padStart(2, '0') + '.json';
  for (const dir of fs.readdirSync(path.join(data, 'hyperlink'))) { const file = path.join(data, 'hyperlink', dir, name); if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); }
  return null;
};

// ---- the card is what the engine gets ----
const walk = [{ text: 'A person walks forward.', seconds: 4 }];
// says(args): the facts as the arguments that the engine received give them, read here a second time.
const KINDS = [
  ['kimodo_generate', () => ({ segments: walk, samples: 2, seed: 7, steps: 24, device: 'auto' }), a => ({ kind: 'make', versions: a.samples, seconds: a.segments[0].seconds, text: a.segments.map(s => s.text), steps: a.steps, device: a.device, gpu: 'maybe', adds: true, strange: undefined })],
  ['kimodo_generate', () => ({ segments: [...walk, { text: 'The person stops.', seconds: 2.5 }], samples: 1, device: 'cpu' }), a => ({ kind: 'make', versions: 1, parts: a.segments.length, seconds: a.segments.reduce((n, s) => n + s.seconds, 0), text: a.segments.map(s => s.text), gpu: undefined })],
  ['kimodo_generate', () => ({ segments: [...walk, { text: 'A person sits.', seconds: 3 }], promptBatch: { quality: 'draft' } }), a => ({ kind: 'several', different: a.segments.length, seconds: 7 })],
  ['kimodo_generate', () => ({ segments: walk, samples: 4, quality: { mode: 'per_candidate', attempts: 8 } }), a => ({ kind: 'make', versions: a.samples, passing: 'each', most: a.samples * a.quality.attempts })],
  ['kimodo_generate', m => ({ segments: walk, samples: 2, replaceRange: { source: m.path, startFrame: 15, endFrame: 45, bodyPart: 'right-hand' } }), a => ({ kind: 'redo', versions: a.samples, start: tenth(a.replaceRange.startFrame), end: tenth(a.replaceRange.endFrame), part: a.replaceRange.bodyPart })],
  ['kimodo_score', m => ({ text: 'He waves.', motions: [m.path, m.path] }), a => ({ kind: 'compare', motions: a.motions.length, text: [a.text] })],
  ['kimodo_convert', m => ({ source: m.path, to: 'soma-bvh' }), a => ({ kind: 'convert', to: a.to, adds: true })],
  ['kimodo_review', m => ({ source: m.path, start: .5, seconds: 1 }), a => ({ kind: 'film', start: a.start, end: a.start + a.seconds })],
  ['motion_compose', m => ({ clips: [{ source: m.path, startFrame: 0, endFrame: 30 }], expectedFrames: 30, blender: false, unreal: false }), a => ({ kind: 'edit', seconds: tenth(a.expectedFrames), exports: undefined })],
  ['motion_compose', m => ({ clips: [{ source: m.path }, { source: m.path }] }), a => ({ kind: 'join', motions: a.clips.length, open: true })],
  ['motion_loop', m => ({ source: m.path }), () => ({ kind: 'loop', adds: true })],
  ['motion_keyframe', () => ({ frames: 120, poses: [{}, {}, {}], draft: true }), a => ({ kind: 'poses', poses: a.poses.length, seconds: tenth(a.frames), draft: a.draft })],
  ['motion_scene', () => ({ performers: { a: {}, b: {} }, frames: 180 }), a => ({ kind: 'scene', people: Object.keys(a.performers).length, seconds: tenth(a.frames) })],
  ['motion_fit', m => ({ source: m.path, kits: [{ preset: 'suv' }, { preset: 'house-door' }] }), a => ({ kind: 'fit', things: a.kits.length, which: ['car', 'door'] })],
  ['motion_perform', m => ({ source: m.path, face: { smile: 1 }, tempo: 1.1 }), () => ({ kind: 'perform', changes: ['tempo', 'face'] })],
  ['motion_follow', () => ({ source: 'inbox/walk.npz', effort: 'draft' }), a => ({ kind: 'follow', draft: a.effort === 'draft', from: { file: path.basename(a.source) } })],
  ['motion_listen', () => ({ source: 'inbox/song.wav' }), a => ({ kind: 'listen', from: { file: path.basename(a.source) } })],
  ['motion_analyze', m => ({ source: m.path }), () => ({ kind: 'check', motions: 1 })],
  ['motion_audition', m => ({ motions: [m.path, m.path] }), a => ({ kind: 'check', motions: a.motions.length })],
  ['motion_asset_import', () => ({ source: 'inbox/walk.fbx' }), a => ({ kind: 'import', from: { file: path.basename(a.source) } })],
  ['motion_asset_ue', () => ({ alias: 'hero' }), () => ({ kind: 'unreal', adds: undefined })],
  ['motion_editor_import', m => ({ project: 'hero', source: m.path }), a => ({ kind: 'add', project: a.project, program: 'godot', adds: undefined })],
  ['motion_editor_playback', () => ({ project: 'hero', actions: [{}, {}, {}] }), a => ({ kind: 'set', project: a.project, items: a.actions.length, adds: undefined })],
  ['kimodo_cancel', () => ({ id: 'c'.repeat(32) }), () => ({ kind: 'stop', adds: undefined })],
];
test('every kind of job: the facts of the card are those of the arguments that the engine receives', minutes, async () => {
  const at = await thread(), source = await take(at, 'kinds', 2);
  const calls = KINDS.map(([name, args]) => ({ name, args: args(source) }));
  const { cards, sent: received } = await turn(at, calls);
  assert.equal(cards.length, KINDS.length);
  for (const [i, [name, , says]] of KINDS.entries()) {
    const { job, toolName, input } = cards[i], out = received[i];
    assert.deepEqual([toolName, out?.name], [PREFIX + name, name]);
    assert.ok(job, name + ' has a card');
    assert.deepEqual(bare(out.args), calls[i].args, 'what was shown is what was sent');
    assert.deepEqual(input, calls[i].args);
    assert.deepEqual(facts(job, says(out.args)), says(out.args), name + ' ' + JSON.stringify(job));
    if (JSON.stringify(out.args).includes(source.path) && job.from) assert.deepEqual([job.from.take, job.from.seconds, typeof job.from.at], [2, 2, 'number'], name + ' names its source by the record');
    assert.equal(job.sent, undefined, 'the call itself holds the arguments');
  }
  assert.deepEqual(released, KINDS.map(() => 1));
});

test('an unknown tool and an unknown setting keep the warnings', minutes, async () => {
  const at = await thread(), { cards } = await turn(at, [{ name: 'motion_new_thing', args: { a: 1 } }, { name: 'motion_loop', args: { source: 'x.npz', cloud: true } }, { name: 'kimodo_generate', args: { segments: walk, device: 'far-away' } }]);
  assert.deepEqual(cards[0].job, { kind: 'unknown', tool: 'motion_new_thing' });
  for (const { job } of cards.slice(1)) assert.deepEqual([job.adds, job.strange], [undefined, true]);
});

test('a step of a plan: the card has the whole job, the engine gets exactly that, and the journal says who agreed', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 4 }), step = stepOf(plan);
  const { cards: [card], sent: [out], results } = await turn(at, step);
  assert.equal(card.input.samples, undefined, 'the call itself does not say how many');
  assert.deepEqual(card.job.sent, out.args);
  const { samples, segments, steps: count } = out.args;
  assert.deepEqual(facts(card.job, { kind: 1, planned: 1, about: 1, versions: 1, seconds: 1, text: 1, steps: 1, adds: 1 }),
    { kind: 'make', planned: true, about: 'walk', versions: samples, seconds: segments.reduce((n, s) => n + s.seconds, 0), text: segments.map(s => s.text), steps: count, adds: true });
  assert.equal(journal(plan).agreed, 'card');
  assert.deepEqual([results[0].step, released], [undefined, [1]]);

  // The next kinds of steps start from a motion with a record.
  const from = await take(at, 'step', 2);
  const check = await brief(at, { activity: 'general', seconds: 2, refs: [from.ref], budget: { generations: 0, candidates: 0, reviews: 1 } });
  const checked = await turn(at, stepOf(check));
  assert.deepEqual([checked.sent.at(-1).name, checked.cards[0].job.kind, checked.cards[0].job.motions, checked.cards[0].job.sent], ['motion_audition', 'check', checked.sent.at(-1).args.motions.length, checked.sent.at(-1).args]);
  const speed = await brief(at, { seconds: 2, refs: [from.ref], timeMap: { points: [{ frame: 0, targetFrame: 0 }, { frame: 30, targetFrame: 24 }, { frame: 59, targetFrame: 59 }], startFrame: 0, endFrame: 60 }, budget: { reviews: 0 } }).catch(error => error);
  if (speed.next?.tool === 'motion_compose') {
    const changed = await turn(at, stepOf(speed));
    assert.deepEqual([changed.cards[0].job.kind, changed.cards[0].job.sent], ['speed', changed.sent.at(-1).args]);
  }
});

test('the list of open decisions carries the card, and so does what the steward gets to see', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'run', seconds: 3 });
  const direct = { segments: walk, samples: 2, cfgOfTheEngine: 3 };
  let row, shown, summary, own;
  const { cards: [card], sent: [out] } = await turn(at, [stepOf(plan), { name: 'kimodo_generate', args: direct }], async (card, i) => {
    if (i) { await until(async () => (own = app.stewardPendingExecutionSummary((await app.readInterventions(at.id)).find(one => one.id === card.requestId)))); return decide(at, card); }
    row = await until(async () => (await (await fetch(`http://127.0.0.1:${model.web.address().port}/api/interventions?view=steward`, { headers: { 'x-wcw-token': 't' } })).json()).pending?.find(iv => iv.id === card.requestId));
    const iv = (await app.readInterventions(at.id)).find(one => one.id === card.requestId);
    assert.equal(iv.job, undefined, 'only in memory');
    [shown, summary] = [app.stewardPendingShown(iv), app.stewardPendingExecutionSummary(iv)];
    assert.equal(app.stewardPendingExecutionSummary({ ...iv, tier: 'edit' }), null, 'what the steward does not get to read of an edit does not come in through the card');
    await decide(at, card);
  });
  assert.ok(row.job && card.job);
  assert.deepEqual(row.job, card.job);
  assert.ok(shown === null || shown.some(one => one.label === 'samples' && one.value === String(out.args.samples)), JSON.stringify(shown));
  assert.ok(summary.commandExcerpt.includes('"versions":' + out.args.samples), summary.commandExcerpt.slice(0, 300));
  assert.ok(own.commandExcerpt.includes('"cfgOfTheEngine":3') && !own.commandExcerpt.includes('"kind"'), 'a direct call shows its own arguments: ' + own.commandExcerpt.slice(0, 300));
});

test('behind tool_invoke_exec it is the same card for the same job', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 2 }), step = stepOf(plan);
  const direct = { segments: walk, samples: 3 };
  const { cards, sent: got } = await turn(at, [{ proxy: true, name: 'tool_invoke_exec', args: { name: PREFIX + step.name, arguments: step.args } }, { proxy: true, name: 'tool_invoke_exec', args: { name: PREFIX + 'kimodo_generate', arguments: direct } }]);
  assert.equal(cards[0].toolName, 'tool_invoke_exec');
  assert.deepEqual(cards[0].job.sent, got[0].args);
  assert.equal(journal(plan).agreed, 'card');
  assert.deepEqual([cards[1].job.versions, bare(got[1].args)], [3, direct]);
});

// ---- nothing else is sent ----
test('a source that changed while the card was open: nothing is sent', minutes, async () => {
  const at = await thread(), from = await take(at, 'changes'), plan = await brief(at, { activity: 'general', seconds: 2, refs: [from.ref], budget: { generations: 0, candidates: 0, reviews: 1 } });
  const { cards, sent: got, results } = await turn(at, stepOf(plan), async card => {
    const id = from.path.split('/')[1], record = finished.get(id);   // the engine reports other bytes for the same file
    record.rlink.artifacts[0].sha256 = sha('other bytes');
    await link.call(engine, { serverId: SERVER, toolName: 'kimodo_status' }, { id }, at.ctx);
    await decide(at, card);
  });
  assert.equal(cards.length, 1);
  assert.deepEqual([got.length, results[0].ok], [0, false], JSON.stringify(results[0]));
  assert.equal(results[0].step, 'changed');
  assert.equal(journal(plan), null, 'the step is not used up');
  assert.deepEqual(released, [1]);
  const later = await turn(at, stepOf(plan));   // and from now on nobody is asked about it
  assert.deepEqual([later.cards.length, later.sent.length, later.results[0].step], [0, 0, 'expired']);
});

test('the yes holds for the tool and the arguments of the card alone', async () => {
  const at = await thread(), bridge = { serverId: SERVER, toolName: 'motion_loop' }, input = { source: 'a.npz' };
  const { digest, release } = await link.describe(bridge, input, at.ctx); release();
  const with_ = (toolName, args) => link.call(engine, { serverId: SERVER, toolName }, args, { ...at.ctx, agreed: { how: 'card', digest } });
  for (const [toolName, args] of [['motion_loop', { source: 'b.npz' }], ['motion_loop', { source: 'a.npz', blender: true }], ['motion_analyze', input]]) {
    const { ok, code, step } = await with_(toolName, args);
    assert.deepEqual([ok, code, step], [false, 'rlink.changed', 'changed']);
  }
  assert.equal(sent.length, 0);
  await with_('motion_loop', { ...input, rlinkWait: 0 });
  assert.equal(sent.length, 1, 'how long somebody waits is not part of the job');
});

test('arguments that were edited with the yes are worked out and asked about again; only the last card is sent', minutes, async () => {
  const at = await thread(), first = { segments: walk, samples: 1 }, edited = { segments: walk, samples: 5 };
  const { cards, sent: got } = await turn(at, { name: 'kimodo_generate', args: first }, card => decide(at, card, cards_seen(card) === 1 ? { ...allow, updatedInput: edited } : allow));
  function cards_seen(card) { return card.job.versions === 1 ? 1 : 2; }
  assert.deepEqual(cards.map(card => card.job.versions), [1, 5]);
  assert.deepEqual(got.map(row => bare(row.args)), [edited]);
  assert.deepEqual(released, [1, 1]);

  // The same arguments sent back with the yes, as a client may do: one question.
  sent.length = 0;
  const same = await turn(at, { name: 'kimodo_generate', args: first }, card => decide(at, card, { ...allow, updatedInput: { samples: 1, segments: walk } }));
  assert.deepEqual([same.cards.length, same.sent.map(row => bare(row.args))], [1, [first]]);

  // A no to the second card sends neither.
  sent.length = 0;
  const no = await turn(at, { name: 'kimodo_generate', args: first }, (card, i) => decide(at, card, i ? { action: 'deny' } : { ...allow, updatedInput: edited }));
  assert.deepEqual([no.cards.length, no.sent.length, no.results[0].ok], [2, 0, false]);

  // A step of a plan takes no other arguments, and says so instead of asking.
  sent.length = 0;
  const plan = await brief(at, { activity: 'walk', seconds: 3 }), step = stepOf(plan);
  const step_ = await turn(at, step, card => decide(at, card, { ...allow, updatedInput: { ...step.args, samples: 8 } }));
  assert.deepEqual([step_.cards.length, step_.sent.length, step_.results[0].step], [1, 0, 'expired']);
});

test('a step that was used elsewhere while its card was open: nothing is sent a second time', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 5 }), step = stepOf(plan);
  const { sent: got, results } = await turn(at, step, async card => {
    await link.call(engine, { serverId: SERVER, toolName: step.name }, step.args, { ...at.ctx, agreed: { how: 'mode' } });
    await decide(at, card);
  });
  assert.equal(got.length, 1, 'only the other one');
  assert.deepEqual([results[0].ok, results[0].step, journal(plan).agreed], [false, 'expired', 'mode']);

  // Asked for once more, it asks nobody.
  sent.length = 0;
  const more = await turn(at, step);
  assert.deepEqual([more.cards.length, more.sent.length, more.results[0].ok, more.results[0].step], [0, 0, false, 'expired']);
  assert.match(more.results[0].error, /expired or has already been reserved/);
});

test('an engine that is not running: the card is worked out without starting it, and it gets what stood there', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 6 }), step = stepOf(plan);
  await turn(at, { name: 'motion_loop', args: { source: 'x.npz' } });   // the list of tools is known
  sent.length = 0; run(false);
  let startedForCard;
  const { cards: [card], sent: [out] } = await turn(at, step, async card => { startedForCard = app.mcpClients.has(SERVER); run(); await decide(at, card); });
  assert.equal(startedForCard, false);
  assert.deepEqual(card.job.sent, out.args);
  // It cannot be started either: nothing is sent and the step is still there.
  const other = await brief(at, { activity: 'walk', seconds: 7 });
  sent.length = 0; run(false);
  const { cards, results } = await turn(at, stepOf(other), card => decide(at, card));
  assert.deepEqual([cards.length, sent.length, results[0].ok, journal(other)], [1, 0, false, null]);
});

test('a card that is open longer than a quarter of an hour, and longer than 64 newer plans, still holds; a forgotten step asks nobody', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 8 });
  const { cards: [card], sent: [out] } = await turn(at, stepOf(plan), async card => {
    shift += 40 * 60000;
    for (let i = 0; i < 66; i++) app.HyperLinkTickets.remember(sha('newer' + i), {});
    await decide(at, card);
  });
  assert.deepEqual(card.job.sent, out.args);
  assert.equal(journal(plan).agreed, 'card');

  sent.length = 0; released = [];
  const late = await brief(at, { activity: 'walk', seconds: 9 });
  await turn(at, stepOf(late), card => decide(at, card, { action: 'deny' }));
  assert.deepEqual(released, [1]);
  shift += 16 * 60000;   // after the no nobody holds it any more
  const { cards, results } = await turn(at, stepOf(late));
  assert.deepEqual([cards.length, sent.length, results[0].step], [0, 0, 'expired']);
});

// ---- who agreed ----
test('the steward, an earlier yes for the thread and the mode are written down as such', minutes, async () => {
  const at = await thread(), planned = async seconds => { const plan = await brief(at, { activity: 'walk', seconds }); return plan; };
  const post = body => fetch(`http://127.0.0.1:${model.web.address().port}/api/permission/decision`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify(body) });
  let plan = await planned(1.5), said;
  await turn(at, stepOf(plan), async card => {
    await until(async () => (await app.readInterventions(at.id)).some(iv => iv.id === card.requestId));
    said = await app.StewardHooks.decide({ missionId: at.id, interventionId: card.requestId, action: 'allow' }, { session: { id: 'steward', kind: 'steward' }, sessionId: 'steward', config: settings, trigger: 'user', userPressed: true });
    if (said.ok !== true) await decide(at, card, { action: 'deny' });
  });
  assert.equal(said.ok, true, JSON.stringify(said).slice(0, 400));
  assert.equal(journal(plan).agreed, 'steward');

  plan = await planned(2.5);
  await turn(at, stepOf(plan), card => post({ requestId: card.requestId, behavior: 'allow', consent: 'thread' }));
  assert.equal(journal(plan).agreed, 'thread');

  plan = await planned(3.5);
  await turn(at, stepOf(plan), card => post({ requestId: card.requestId, behavior: 'allow' }));
  assert.equal(journal(plan).agreed, 'card');

  // The mode became wider while the card was open: it is let through, and still only what stood there.
  plan = await planned(4.5);
  const { cards: [card], sent: got } = await turn(at, stepOf(plan), async () => { await app.updateSessionMeta(at.id, { permissionMode: 'bypass' }); app.RUYI_EVENTS.emit('session.permission_mode', { sessionId: at.id }); });
  assert.equal(journal(plan).agreed, 'mode');
  assert.deepEqual(card.job.sent, got.at(-1).args);

  plan = await planned(5.5);   // and from now on the mode does not ask
  const quiet = await turn(at, stepOf(plan));
  assert.deepEqual([quiet.cards.length, journal(plan).agreed], [0, 'mode']);
});

// ---- a helper that may ask ----
test('a helper asks with the same card; a step that is over ends nothing', minutes, async () => {
  const at = await thread(), plan = await brief(at, { activity: 'walk', seconds: 4 }), step = stepOf(plan), session = await app.loadSession(at.id), cards = [], events = [];
  const help = calls => {
    script = calls.map(call => ({ name: PREFIX + call.name, args: call.args }));
    return app.runSubAgentCore({ parentSession: session, provider: app.activeOpenAiProvider(settings), config: settings, task: 'Make it.', displayTask: 'Make it.', agentKey: 'k', dependsOn: [], toolTier: 'exec', maxIters: 6, model: 'm', subagentId: 'sub_card', depth: 1, ctrl: new AbortController(), interactivePermissions: true,
      onEvent: event => { events.push(event); if (event.type === 'permission_request') { cards.push(event); void decide(at, event); } } });
  };
  const done = await help([step, step, { name: 'motion_loop', args: { source: 'x.npz' } }]);
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 400));
  const got = sent.filter(row => row.name !== 'kimodo_status'), results = events.filter(event => event.type === 'tool_result').map(event => event.content);
  assert.deepEqual(got.map(row => row.name), ['kimodo_generate', 'motion_loop']);
  assert.deepEqual([cards.length, cards[0].subagentId, cards[0].job.sent, cards[1].job.kind], [2, 'sub_card', got[0].args, 'loop']);
  assert.deepEqual([journal(plan).agreed, results[1].ok, results[1].step], ['card', false, 'expired']);
  assert.deepEqual(released, [1, 1]);
});

// ---- the plan is let go in every ending ----
test('a no, a time-out and a stop let the plan go once and send nothing', minutes, async () => {
  const at = await thread(), endings = [
    card => decide(at, card, { action: 'deny', message: 'no' }),
    card => decide(at, card, { action: 'deny', message: 'permission prompt timed out' }, { source: 'timeout_permission', decidedBy: 'timeout', audit: false }),
    () => app.stopSession(at.id, 'stopped by user'),
  ];
  for (const [i, ending] of endings.entries()) {
    released = [];
    const plan = await brief(at, { activity: 'walk', seconds: 2 + i }), { cards } = await turn(at, stepOf(plan), ending);
    assert.deepEqual([cards.length, sent.length, released, journal(plan)], [1, 0, [1], null], 'ending ' + i);
  }
});

test('an error in between, a stop before the question and facts that come too late', minutes, async () => {
  const at = await thread(), step = stepOf(await brief(at, { activity: 'walk', seconds: 4 })), bridge = { serverId: SERVER, toolName: step.name };
  const asking = (ask, more = {}) => app.askAboutCall(step.args, { target: input => ({ bridge, input }), ctx: at.ctx, change: (_, edited) => edited, ask, ...more });
  await assert.rejects(asking(async () => { throw Error('in between'); }), /in between/);
  assert.deepEqual(released, [1]);
  const ended = await asking(() => assert.fail('nobody is there'), { stopped: () => true });
  assert.deepEqual([ended.decision.behavior, released], ['deny', [1, 1]]);
  // The mode became wider while the facts were worked out: nobody is asked any more, and what goes out is still what was worked out.
  const wider = await asking(() => assert.fail('nobody has to be asked'), { allowed: () => true });
  assert.deepEqual([wider.agreed.how, typeof wider.agreed.digest, released], ['mode', 'string', [1, 1, 1]]);

  // Slow or broken facts: asked as before, without a card.
  let come; released = [];
  link.describe = async (...given) => { await new Promise(resolve => { come = resolve; }); return counted(...given); };
  const from = realNow(), late = await asking(async (_, { job }) => ({ behavior: 'allow', job }));
  assert.ok(realNow() - from < 6000, 'a few seconds at most');
  assert.deepEqual(late, { args: step.args, agreed: {} }, 'the journal does not say that there was a card');
  come(); await until(() => released.length && released[0] === 1);
  link.describe = async () => { throw Error('broken'); };
  assert.deepEqual((await asking(async (_, { job }) => { assert.equal(job, undefined); return { behavior: 'allow' }; })).agreed, {});
  // What is not a component of the workbench is asked about as before, and edited arguments go through as before.
  link.describe = counted;
  const other = await app.askAboutCall({ a: 1 }, { target: input => ({ bridge: { serverId: 'svc', toolName: 'x' }, input }), ctx: at.ctx, change: (_, edited) => edited, ask: async () => ({ behavior: 'allow', updatedInput: { a: 2 } }) });
  assert.deepEqual(other, { args: { a: 2 }, agreed: {} });
});
