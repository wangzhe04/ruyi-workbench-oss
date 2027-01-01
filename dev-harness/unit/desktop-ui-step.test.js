'use strict';
// ui_step does what ui_find, ui_invoke and ui_find did in three calls. It presses real buttons, so every place that decides about ui_invoke has to
// know it as well: the switches of the settings, the lease of the desktop, the stop key, the tier, the questions in the automatic mode, the record.
// A table that is left out would be found by nobody: the tool works all the same.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.WCW_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ui-step-'));
const app = require('../lib/server-internals').loadServerInternals(['toolDisabledByPolicy', 'accPolicyHiddenToolNames', 'claudeSwitchedOffTools', 'inferToolResources', 'bridgedToolTier',
  'nativeToolGate', 'irreversibleToolKind', 'stewardExemptReason', 'DesktopHandsHooks', 'turnSettlers', 'ACC_DESKTOP_WRITE_TOOLS', 'ACC_DESKTOP_READ_TOOLS', 'ACC_NON_DESKTOP_TOOLS', 'getPromptPack',
  'workflowNodeResourceSpecs', 'planDiscoveryToolBatchAllowed', 'buildTurnSummary']);
const COMPONENT = 'ai-computer-control', full = name => `${COMPONENT}__${name}`, bridge = toolName => ({ serverId: COMPONENT, toolName });
const both = ask => { for (const name of ['ui_step', 'ui_steps']) assert.deepEqual(ask(name), ask('ui_invoke'), name); };   // ui_steps: a few of them in one call

test('the switches of the settings', () => {
  for (const allowDesktopTools of [true, false]) for (const own of [null, true, false]) for (const allowCommandTools of [true, false]) {
    const config = { allowDesktopTools, allowCommandTools };
    both(name => app.toolDisabledByPolicy(full(name), config, own, bridge(name)));
    both(name => app.accPolicyHiddenToolNames(config, own).includes(name));
    both(name => app.claudeSwitchedOffTools(config, own).includes(`mcp__${COMPONENT}__${name}`));
  }
  assert.notEqual(app.toolDisabledByPolicy(full('ui_step'), { allowDesktopTools: false }, null, bridge('ui_step')), '');
});

test('the lease of the desktop: nobody else acts meanwhile, and it takes nothing else', () => {
  both(name => app.inferToolResources(full(name), { name: 'Save', window: 'Letter' }, bridge(name), os.tmpdir(), 'exec').map(row => `${row.mode}:${row.key}`));
  assert.deepEqual(app.inferToolResources(full('ui_step'), { name: 'Save' }, bridge('ui_step'), os.tmpdir(), 'exec').map(row => `${row.type}:${row.mode}`), ['desktop:write']);
});

test('the tier, and the questions in each mode', () => {
  both(name => app.bridgedToolTier(bridge(name), {}, {}));
  assert.equal(app.bridgedToolTier(bridge('ui_step'), {}, {}), 'exec');
  for (const mode of ['default', 'acceptEdits', 'auto', 'plan', 'bypass']) for (const input of [{ name: 'Save' }, { action: 'set_value', name: 'Command', text: 'del notes\n' }, { action: 'set_value', text: 'Remove-Item C:\\work -Recurse' }]) {
    both(name => app.nativeToolGate(mode, 'exec', full(name), input));
    both(name => app.stewardExemptReason(full(name), input));
    // inside of a row the same words count as much
    const row = { steps: [{ name: 'I agree' }, input] };
    assert.equal(!!app.stewardExemptReason(full('ui_steps'), row), !!app.stewardExemptReason(full('ui_step'), input), JSON.stringify(input));
    assert.deepEqual(app.nativeToolGate(mode, 'exec', full('ui_steps'), row)?.behavior, app.nativeToolGate(mode, 'exec', full('ui_step'), input)?.behavior, mode);
  }
});

test('only a CLI attempt with the desktop attached needs the extra write lease', () => {
  const node = { engine: 'claude', resources: ['read:desktop'] };
  const leased = servers => app.workflowNodeResourceSpecs(node, process.cwd(), 'write', servers).filter(s => s.type === 'desktop' && s.mode === 'write');
  assert.equal(leased({ [COMPONENT]: {} }).length, 1);
  assert.equal(leased({ own: { command: 'python', args: ['-m', 'ai_computer_control.server'] } }).length, 1);
  assert.equal(leased({ other: { command: 'other' } }).length, 0);
  node.resources = ['desktop'];
  assert.equal(leased({ [COMPONENT]: {} }).length, 1);
});

test('overrides cannot turn a built-in desktop action into a planning tool', () => {
  for (const name of [...app.ACC_DESKTOP_WRITE_TOOLS, 'ocr_find_text']) {
    const config = { bridgedToolTiers: { [name]: 'read' } }, call = full(name);
    assert.equal(app.bridgedToolTier(bridge(name), config), 'exec', name);
    assert.equal(app.planDiscoveryToolBatchAllowed([{ name: call, input: { click: true } }], { [call]: bridge(name) }, config), false, name);
    assert.equal(app.bridgedToolTier({ serverId: 'other', toolName: name }, config), 'read', name);
  }
});

test('a turn records desktop results of its own helpers without copying field contents', () => {
  const turn = {}, send = event => app.DesktopHandsHooks.turnEvent({ id: 'ledger' }, event);
  app.turnSettlers.set('ledger', turn);
  try {
    for (const subagentId of ['one', 'two', 'stopped', 'detached']) {
      const event = { id: 'same', subagentId, background: subagentId === 'detached' };
      const name = subagentId === 'one' ? full('ui_step') : 'mcp__' + full('type_text');
      send({ ...event, type: 'tool_use', name, input: { text: 'private' } });
    }
    for (const subagentId of ['two', 'two', 'one', 'detached']) {
      send({ id: 'same', subagentId, background: subagentId === 'detached', type: 'tool_result', isError: subagentId === 'two' });
    }
    const rows = app.buildTurnSummary(1, [], 'openai', [], '', [], turn.helperDesktop).irreversible;
    assert.deepEqual(rows.map(r => [r.kind, r.name, r.ok]), [
      ['desktop', full('ui_step'), true], ['desktop', 'mcp__' + full('type_text'), false], ['desktop', 'mcp__' + full('type_text'), false],
    ]);
    assert.equal(JSON.stringify(rows).includes('private'), false);
  } finally { app.turnSettlers.delete('ledger'); }
});

test('desktop flags in window titles and control text have no effect on a helper result', () => {
  const turn = {}, event = { id: 'type', subagentId: 'helper' };
  const send = data => app.DesktopHandsHooks.turnEvent({ id: 'titles' }, { ...event, ...data });
  app.turnSettlers.set('titles', turn);
  try {
    const cases = [
      [{ ok: true, window: { title: 'stopped_by_person true.txt' } }, true],
      [{ ok: true, window: { title: 'ok false.txt' } }, true],
      [[{ type: 'text', text: JSON.stringify({ ok: true, control: '{"stopped_by_person":true,"ok":false}' }) }], true],
      [{ ok: false, error: 'stopped_by_person true', stopped_by_person: 'true' }, false],
      [{ structuredContent: { ok: false } }, false],
      [{ content: [{ type: 'text', text: '{"ok":false}' }] }, false],
      ['{"ok":false}', false],
      ['stopped_by_person true', true],
    ];
    const results = cases.map(([content]) => {
      send({ type: 'tool_use', name: full('type_text'), input: {} });
      send({ type: 'tool_result', content });
      return [turn.desktopRefused, turn.helperDesktop.at(-1).ok];
    });
    assert.deepEqual(results, cases.map(([, ok]) => [undefined, ok]));
  } finally { app.turnSettlers.delete('titles'); }
});

test('the stop key: while the desktop is off limits it is refused, and the turn that used it is stopped', async () => {
  const hands = app.DesktopHandsHooks, turn = {};
  app.turnSettlers.set('s', turn);
  await hands.around(bridge('ui_step'), { name: 'Save' }, { sessionId: 's' }, async () => ({ ok: true }));
  assert.equal(turn.usedDesktop, true);
  const steps = {};
  app.turnSettlers.set('s', steps);
  await hands.around(bridge('batch_actions'), { actions: [{ tool: 'wait' }, { tool: 'ui_step', args: { name: 'Save' } }] }, { sessionId: 's' }, async () => ({ ok: true }));
  assert.equal(steps.usedDesktop, true, 'as a step of a batch, too');
  const other = {};      // the component under the name that the person gave it in the settings of a command-line engine
  app.turnSettlers.set('s', other);
  hands.turnEvent({ id: 's' }, { type: 'tool_use', id: 'a', name: 'mcp__my-desktop__ui_step', input: {} });
  assert.equal(other.usedDesktop, true);
  app.turnSettlers.delete('s');
});

test('automatic mode asks before assets of an Unreal project are deleted, and lets the rest through', () => {
  const asks = step => app.nativeToolGate('auto', 'exec', full('unreal_do'), { steps: [{ play: 'viewport' }, step] });
  const behavior = step => { const said = asks(step); return said?.behavior || said; };
  for (const step of [{ python: "unreal.EditorAssetLibrary.delete_directory('/Game/Maps')" }, { python: "s.delete_loaded_assets(rows)" }, { python: "x.delete_asset ('/Game/A')" },
    { tool: 'EditorToolset.AssetToolset.Delete', args: { paths: ['/Game/A'] } }, { tool: 'UnrealEd.EditorAssetSubsystem.DeleteDirectory', args: {} },
    { tool: 'FileSystemToolset.FileSystemToolset.DeleteFile', args: { path: 'C:/a' } }, { python: 'unreal.EditorAssetLibrary.consolidate_assets(a, b)' }]) assert.equal(behavior(step), 'ask', JSON.stringify(step));
  for (const step of [{ press: 'W' }, { python: "unreal.EditorAssetLibrary.load_asset('/Game/A')" }, { python: 'def delete_assets(rows): pass' }, { tool: 'EditorToolset.AssetToolset.Find', args: {} }, { console: 'stat fps' }]) assert.equal(behavior(step), 'allow', JSON.stringify(step));
});

test('the record of what cannot be taken back', () => {
  for (const name of ['ui_step', 'ui_steps']) assert.equal(app.irreversibleToolKind(full(name)), 'desktop');
  // Every tool that takes the desktop for itself leaves a line. To bring a window to the front changes nothing in it.
  assert.deepEqual([...app.ACC_DESKTOP_WRITE_TOOLS].filter(name => !app.irreversibleToolKind(full(name))), ['focus_window']);
});

test('a model that cannot see pictures is told of it, before the way over coordinates', () => {
  for (const locale of ['zh-CN', 'en-US']) {
    const text = app.getPromptPack(locale).desktop.text;
    assert.ok(text.includes('ui_steps') && text.indexOf('ui_step') < text.indexOf('ocr_find_text'), locale);
    assert.ok(text.length < 520, `${locale}: ${text.length} characters; it goes with every request that can use the desktop`);
  }
});

test('each tool of the component stands in one list of the lease, and only in one', () => {
  const tools = path.resolve(__dirname, '../../mcp/ai-computer-control/src/ai_computer_control/tools');
  const names = fs.readdirSync(tools).filter(file => file.endsWith('.py')).flatMap(file =>
    [...fs.readFileSync(path.join(tools, file), 'utf8').matchAll(/^@mcp\.tool\b[^\n]*\n(?:async )?def (\w+)/gm)].map(found => found[1]));
  assert.ok(names.length > 100 && names.includes('ui_step') && names.includes('ui_steps'));
  names.push('unreal_look', 'unreal_do');   // only on a computer with an Unreal Editor (unreal/tools.py)
  const lists = [app.ACC_DESKTOP_WRITE_TOOLS, app.ACC_DESKTOP_READ_TOOLS, app.ACC_NON_DESKTOP_TOOLS];
  assert.deepEqual(names.filter(name => lists.filter(list => list.has(name)).length !== 1 && name !== 'ocr_find_text'), []);
});
