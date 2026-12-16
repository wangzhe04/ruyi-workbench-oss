'use strict';
require('../lib/self-isolate-home');
// 3.1 release gate: hyperlink / hyperlink_select live in the on-demand `hyperlink` tool pack instead of the file packs.
// Before this a default install without Toolbox carried ~3.5K schema characters of HyperLink on every file turn
// (tool-schema-budget N8-C). They are NOT gated on a Toolbox component: file_read hyperlinkAsset registers asset receipts
// (scope workspace-media-v1) with no component at all, and only these two tools can read or select them. So on every
// install they stay in the catalog and are dispatchable; only their automatic injection waits for HyperLink wording, an
// enabled receipt-producing component (Kimodo MCP, ASR shim, motion-reference worker) on a file turn, or tool_load.
// Real compiled server, isolated home and an isolated Toolbox registry; no process is started, no model is called.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-hyperlink-offer-'));
const registry = path.join(root, 'components');
const project = path.join(root, 'project');
fs.mkdirSync(registry);
fs.mkdirSync(project);
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
process.env.RUYI_TOOLBOX_HOME = root;
delete process.env.RUYI_HYPERLINK;
const run = { command: process.execPath, args: ['--version'], cwd: root };
const register = (id, body) => fs.writeFileSync(path.join(registry, id + '.json'),
  JSON.stringify({ schema: 1, id, version: '1.0.0', run, ...body }));
register('kimodo', { kind: 'mcp' });
register('asr-shim', { kind: 'service', service: { port: 18765, portEnv: 'PORT', health: '/health', component: 'asr' },
  provides: [{ type: 'asr', model: 'fixture' }] });
register('motion-reference', { kind: 'worker', protocol: 'ruyi.motion.v1' });
register('unrelated', { kind: 'mcp' });

const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['buildOpenAiTools', 'defaultConfig', 'nativeToolDisabledByPolicy', 'toolCall',
  'scanToolboxComponents', 'toolPackForName', 'createToolLoadingState', 'classifyToolPacks', 'TOOL_PACK_DESCRIPTIONS']);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const ALL = ['kimodo', 'asr-shim', 'motion-reference', 'unrelated'];
// Default install = every registered component disabled; `only(id)` = that one component enabled.
const only = (...ids) => ({ ...app.defaultConfig(), privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: ALL.filter(id => !ids.includes(id)) } });
// The file_read hyperlinkAsset path reads the persisted config, so the default install is also written to disk.
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: ALL },
  desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false, defaultWorkspace: project }));
const mainOpts = { skillsEnabled: true, scratchpadEnabled: true, sendToAgentEnabled: true };
const catalog = config => app.buildOpenAiTools(config, null, mainOpts);
const names = tools => tools.map(tool => tool.function.name);
const turn = (config, message) => names(app.createToolLoadingState(config, message, null, catalog(config), null, null).current());
const HYPERLINK = ['hyperlink', 'hyperlink_select'];
const has = (list, wanted) => wanted.every(name => list.includes(name));
const none = (list, wanted) => wanted.every(name => !list.includes(name));
const CODE_EDIT = '请修改 src/a.js 修复 bug';

test('fixture registry is recognized (the component cases below cannot pass vacuously)', () => {
  assert.deepEqual(app.scanToolboxComponents().map(c => c.id).sort(), [...ALL].sort());
});

test('both tools sit in their own on-demand pack, not in the file packs', () => {
  for (const name of HYPERLINK) assert.equal(app.toolPackForName(name), 'hyperlink', name);
  assert.ok(Object.prototype.hasOwnProperty.call(app.TOOL_PACK_DESCRIPTIONS, 'hyperlink'), 'tool_load knows the hyperlink pack');
});

test('default install: in the catalog and dispatchable, but not injected into ordinary file or code turns', () => {
  for (const config of [only(), only('unrelated')]) {
    assert.ok(has(names(catalog(config)), HYPERLINK), 'tool_search / tool_load / tool_invoke_* can still reach them');
    for (const name of HYPERLINK) assert.equal(app.nativeToolDisabledByPolicy(name, config), '', name);
    for (const message of [CODE_EDIT, '读取 docs/readme.md 并总结', '你好']) {
      const loaded = turn(config, message);
      assert.ok(none(loaded, HYPERLINK), `${JSON.stringify(message)} carried HyperLink: ${loaded.join(',')}`);
    }
    assert.ok(turn(config, CODE_EDIT).includes('file_read'), 'ordinary file tools stay injected');
  }
});

test('HyperLink wording or tool_load brings both tools in on a default install', () => {
  const config = only();
  for (const message of ['把 shot.vtt 登记为 HyperLink 素材，排一条字幕时间轴', 'inspect rlink:0123:0', '帮我选择候选里的第二个',
    '查找本项目最近的 HyperLink 任务', 'Ruyi HyperLink timeline for shot 3', 'hyperlink records for this project',
    'HyperLink 作业', 'hyperlink {action:"capabilities"}', 'hyperlink {"action":"timeline","track":"shot"}', 'select candidate 2']) {
    assert.ok(has(turn(config, message), HYPERLINK), JSON.stringify(message));
  }
  // Ordinary web/Office wording must not pay the pack's schema cost: bare "hyperlink", routerLink, a UI 时间轴 component.
  for (const message of ['给页面加一个 hyperlink 到首页', 'fix the routerLink in app.component.html', '做一个时间轴组件',
    'insert a hyperlink in the Word doc', 'userLink is broken', 'hyperlinks in markdown',
    'SELECT candidates FROM applications', 'select candidate_id from table', 'SELECT candidate FROM applications']) {
    assert.ok(none(turn(config, message), HYPERLINK), JSON.stringify(message));
    assert.ok(!app.classifyToolPacks(message, null).includes('hyperlink'), 'not HyperLink: ' + JSON.stringify(message));
  }
  const state = app.createToolLoadingState(config, CODE_EDIT, null, catalog(config), null, null);
  const loaded = state.load({ packs: ['hyperlink'] });
  assert.ok(loaded.ok && has(loaded.loaded, HYPERLINK), JSON.stringify(loaded));
});

test('an enabled receipt-producing component brings the pack along with file work (provider and CLI routing)', () => {
  for (const id of ['kimodo', 'asr-shim', 'motion-reference']) {
    assert.ok(has(turn(only(id), CODE_EDIT), HYPERLINK), `file turn with ${id}`);
    // Claude Code / Kimi Code: 05 routes the internal MCP grant with the same classifier and config.
    assert.ok(app.classifyToolPacks(CODE_EDIT, null, only(id)).includes('hyperlink'), `CLI packs with ${id}`);
    assert.ok(none(turn(only(id), '你好'), HYPERLINK), `idle turn with ${id} stays small`);
  }
  assert.ok(none(turn(only('unrelated'), CODE_EDIT), HYPERLINK), 'an unrelated component does not count');
  assert.ok(!app.classifyToolPacks(CODE_EDIT, null, only('unrelated')).includes('hyperlink'));
  assert.ok(!app.classifyToolPacks(CODE_EDIT, null).includes('hyperlink'), 'no config: wording only');
});

test('asset-only HyperLink timeline works without any Toolbox component', async () => {
  const config = only();
  const ctx = { config, workingDir: project, session: { id: 'hyperlink-offer', cwd: project } };
  fs.writeFileSync(path.join(project, 'shot.vtt'), 'WEBVTT\n\n00:01.100 --> 00:01.400\nline\n\n00:02.000 --> 00:02.500\nline2\n');
  const registered = await app.toolCall('file_read', { path: 'shot.vtt', hyperlinkAsset: true }, ctx);
  assert.equal(registered.ok, true, JSON.stringify(registered).slice(0, 300));
  const capabilities = await app.toolCall('hyperlink', { action: 'capabilities' }, ctx);
  assert.equal(capabilities.ok, true, JSON.stringify(capabilities).slice(0, 300));
  assert.deepEqual(capabilities.profiles, ['asset']);
  const artifact = registered.rlink.artifacts[0];
  const selected = await app.toolCall('hyperlink_select', { track: 'captions', expectedRevision: 0, run: registered.rlink.run,
    digest: registered.rlink.digest, layers: [{ lane: 'cc', ref: artifact.ref, atMs: 0 }] }, ctx);
  assert.equal(selected.ok, true, JSON.stringify(selected).slice(0, 300));
  const timeline = await app.toolCall('hyperlink', { action: 'timeline', track: 'captions' }, ctx);
  assert.equal(timeline.ok, true, JSON.stringify(timeline).slice(0, 300));
  assert.ok(timeline.tracks.some(row => row.ref === artifact.ref && row.type === 'subtitle'), JSON.stringify(timeline.tracks).slice(0, 300));
});

test('schema size ratchet for the pack (only decreases)', () => {
  const tools = catalog(only());
  const size = name => JSON.stringify(tools.find(tool => tool.function.name === name)).length;
  // Measured 2281 / 1225 after compressing the descriptions (first release candidate: 2663 / 1301).
  assert.ok(size('hyperlink') <= 2300, `hyperlink schema ${size('hyperlink')} > 2300`);
  assert.ok(size('hyperlink_select') <= 1250, `hyperlink_select schema ${size('hyperlink_select')} > 1250`);
});

test('the off switches still hide and refuse both tools', async () => {
  const kimodo = only('kimodo');
  assert.equal(app.nativeToolDisabledByPolicy('hyperlink', { ...kimodo, toolbox: { autoDiscover: false } }), 'hyperlink=off');
  assert.equal(app.nativeToolDisabledByPolicy('hyperlink_select', { ...kimodo, privacyModeV1: 'strict' }), 'privacyModeV1');
  process.env.RUYI_HYPERLINK = '0';
  try {
    assert.equal(app.nativeToolDisabledByPolicy('hyperlink', kimodo), 'hyperlink=off');
    assert.ok(none(names(catalog(kimodo)), HYPERLINK), 'not in the catalog either');
    const ctx = { config: kimodo, workingDir: project, session: { id: 'hyperlink-offer', cwd: project } };
    const refused = await app.toolCall('hyperlink', { action: 'capabilities' }, ctx);
    assert.equal(refused.code, 'tool-disabled');
    assert.match(refused.error, /hyperlink=off/);
  } finally { delete process.env.RUYI_HYPERLINK; }
});
