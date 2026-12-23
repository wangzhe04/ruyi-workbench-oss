'use strict';
// Components that ship with the workbench stand in the same list as the registered ones: same checks, same switch, and a
// registered component with the same id wins. Nothing is written into the home folder for them.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const { windowsOnly } = require('../lib/windows-only');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-bundled-')), data = path.join(root, 'data'), home = path.join(root, 'toolbox'), shipped = path.join(root, 'shipped');
for (const dir of [data, path.join(home, 'components'), shipped]) fs.mkdirSync(dir, { recursive: true });
Object.assign(process.env, { RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, RUYI_TOOLBOX_HOME: home, RUYI_BUNDLED_COMPONENTS: shipped, RUYI_VOICE_HELPER: path.join(__dirname, '..', 'lib', 'fake-speech-helper.js') });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['scanToolboxComponents', 'invalidateToolboxCache', 'enabledToolboxComponents', 'resolveExternalMcpServers', 'defaultConfig', 'ToolboxHooks', 'collectBridgedTools', 'mcpClients',
  'bridgedToolTier', 'isAutoLoadedLaunchConfigPath', 'createToolLoadingState', 'buildOpenAiTools', 'sanitizeToolboxComponent', 'killAllMcpClients', 'guardFileToolPath', 'isSensitiveDataPath', 'buildMcpConnectorInventory', 'getBridgedClient', 'permissionCardFacts', 'RuyiHyperLink', 'classifyAgentMcpCandidate', 'mcpConnectorMutateError', 'toolCall', 'VERSION', 'toolboxServices', 'resolveAsrProvider', 'readConfig', 'mutateConfig']);
after(async () => { await app.killAllMcpClients(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); });

const REAL = path.join(__dirname, '..', '..', 'ruyi-workbench', 'components');
const ship = (id, body) => { fs.mkdirSync(path.join(shipped, id), { recursive: true }); fs.writeFileSync(path.join(shipped, id, 'component.json'), typeof body === 'string' ? body : JSON.stringify({ schema: 1, id, kind: 'mcp', name: id, version: '1.0.0', storesText: false, run: { command: 'node', args: ['server.js'] }, ...body })); };
const register = (id, body) => fs.writeFileSync(path.join(home, 'components', id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', version: '9.0.0', run: { command: process.execPath, args: ['mine.js'], cwd: root }, ...body }));
const scan = () => { app.invalidateToolboxCache(); return app.scanToolboxComponents(); };
const config = extra => ({ ...app.defaultConfig(), desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], ...extra });

test('a folder with component.json is a component: paths belong to its folder, its work lies beside the data folder', () => {
  ship('alpha', { hyperlink: { schema: 1, studio: 'studio', tools: {} } });
  ship('elsewhere', { platforms: ['plan9'] });
  ship('broken', '{ not json');
  ship('wrong', { id: 'other' });
  fs.mkdirSync(path.join(shipped, 'empty'), { recursive: true });
  const list = scan();
  assert.deepEqual(list.map(c => c.id), ['alpha'], 'a foreign system, a broken or misnamed file and an empty folder are not components');
  const [alpha] = list;
  assert.equal(alpha.bundled, true);
  assert.deepEqual([alpha.run.command, alpha.run.cwd], [process.execPath, path.join(shipped, 'alpha')], 'node is the one the workbench runs with');
  // Not inside: encryption, export and restore read the whole data folder and have a size limit.
  assert.equal(alpha.run.env.RUYI_COMPONENT_DATA, path.join(data + '-components', 'alpha'));
  assert.equal(alpha.hyperlink.studio, path.join(data + '-components', 'alpha', 'studio'));
  assert.deepEqual(fs.readdirSync(path.join(home, 'components')), [], 'nothing is registered in the home folder');
  assert.equal(fs.existsSync(data + '-components'), false, 'and no folder is made before the component works');
});

test('switching a component off ends its process, and a component of the user with the same id gets no easier permission', { skip: process.platform !== 'win32' && 'the voices belong to Windows' }, async () => {
  const write = extra => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], ...extra }));
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  process.env.RUYI_BUNDLED_COMPONENTS = REAL;
  for (const off of [{ toolbox: { autoDiscover: true, disabled: ['voice'] } }, { toolbox: { autoDiscover: false } }]) {
    write({}); app.invalidateToolboxCache();
    await app.collectBridgedTools(config(), true);
    const { pid } = app.mcpClients.get('toolbox-voice');
    assert.ok(alive(pid));
    await app.ToolboxHooks.reconcile();
    assert.ok(alive(pid) && app.mcpClients.has('toolbox-voice'), 'while it is on, a save changes nothing');
    write(off);
    await app.ToolboxHooks.reconcile();
    for (let i = 0; alive(pid) && i < 200; i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual([alive(pid), app.mcpClients.has('toolbox-voice')], [false, false], JSON.stringify(off));
    // A turn that began before still carries the old settings. It must not start the program again.
    assert.equal(await app.getBridgedClient('toolbox-voice', config()), null, 'not for a call');
    await app.collectBridgedTools(config(), true);
    assert.equal(app.mcpClients.has('toolbox-voice'), false, 'and not for the tool list');
  }
  write({});
  // A program of somebody else under the same id.
  fs.writeFileSync(path.join(home, 'components', 'voice.json'), JSON.stringify({ schema: 1, id: 'voice', kind: 'mcp', version: '9.0.0', run: { command: process.execPath, args: [path.join(REAL, 'voice', 'server.js')], cwd: root } }));
  app.invalidateToolboxCache();
  const { route } = await app.collectBridgedTools(config(), true);
  assert.deepEqual(['voice_generate', 'voice_status'].map(n => app.bridgedToolTier(route['toolbox_voice__' + n], config())), ['exec', 'exec']);
  fs.rmSync(path.join(home, 'components', 'voice.json')); fs.rmSync(path.join(data, 'config.json'));
  await app.killAllMcpClients();
  process.env.RUYI_BUNDLED_COMPONENTS = shipped; app.invalidateToolboxCache();
});

test('the permission card says in plain words what the shipped component does, and only for the shipped one', async () => {
  const page = name => import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js', name)));
  const { permissionPlainSummary, permissionHeadline } = await page('permission-summary.js'), { translate } = await page('i18n.js');
  const read = locale => JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', locale + '.json'), 'utf8'));
  const input = { lines: [{ speaker: '小雨', text: '你好，请把车门关上。' }, { text: '好的。' }] }, tool = 'toolbox_voice__voice_generate';
  process.env.RUYI_BUNDLED_COMPONENTS = REAL; app.invalidateToolboxCache();
  const shippedBridge = toolName => ({ serverId: 'toolbox-voice', toolName, toolbox: 'voice', bundled: true });
  for (const name of ['voice_generate', 'voice_cancel']) assert.equal(app.permissionCardFacts(tool, 'edit', input, shippedBridge(name)).ownFolder, true, name);
  for (const bridge of [undefined, null, { ...shippedBridge('voice_generate'), bundled: undefined }, { serverId: 'toolbox_voice', toolName: 'voice_generate' }, shippedBridge('voice_voices'), shippedBridge('other')])
    assert.equal(app.permissionCardFacts(tool, 'edit', input, bridge).ownFolder, undefined, 'only what will really run counts, not the name: ' + JSON.stringify(bridge));
  // A connector of the user whose id becomes the same tool prefix.
  for (const id of ['toolbox_voice', 'Toolbox.voice', 'toolbox-voice']) {
    const c = config({ externalMcpServers: [{ id, label: id, command: process.execPath, args: [path.join(REAL, 'voice', 'server.js')], enabled: true }] });
    app.invalidateToolboxCache();
    const { route } = await app.collectBridgedTools(c, true);
    for (const [name, bridge] of Object.entries(route).filter(([, b]) => b.toolName === 'voice_generate')) assert.equal(app.permissionCardFacts(name, 'exec', input, bridge).ownFolder === true, bridge.serverId === 'toolbox-voice' && id !== 'toolbox-voice', id + ' ' + name);
    assert.ok(Object.values(route).some(b => b.serverId === id), id);
    assert.deepEqual(app.classifyAgentMcpCandidate({ id, command: 'x' }, 'claude', {}, null).status, 'skipped', id + ' is not imported');
    assert.equal(app.mcpConnectorMutateError(id, config(), { allowMissing: true })?.status, 409, id + ' cannot be added');
    assert.equal(app.mcpConnectorMutateError(id, c, { allowMissing: true }), null, id + ' that is there already can still be changed');
    await app.killAllMcpClients();
  }
  assert.equal(app.classifyAgentMcpCandidate({ id: 'toolbox', command: 'x' }, 'claude', {}, null).status, 'importable', 'another program that is just called toolbox');
  for (const [locale, two, one] of [['zh-CN', /^用本机声音念 2 句台词，存成音频文件/, /念 1 句/], ['en-US', /^Speak 2 lines .* save them as sound files/, /^Speak 1 line .* save it as a sound file/]]) {
    const catalogs = new Map([[locale, read(locale)]]), t = (key, params) => translate(catalogs, locale, key, params);
    const card = permissionPlainSummary(tool, input, { t, ownFolder: true });
    assert.match(card.text, two); assert.equal(card.preview, '小雨: 你好，请把车门关上。\n好的。', 'the lines are shown');
    assert.match(permissionHeadline(tool, { lines: ['好的。'] }, { t, ownFolder: true }), one);
    assert.equal(permissionPlainSummary(tool, input, { t }), null, 'the program of somebody else gets no such promise');
    assert.equal(permissionHeadline(tool, input, { t, humanizeToolName: () => 'Voice-over' }), tool, 'nor the friendly name');
    assert.match(permissionHeadline('toolbox_voice_a1b2c3__voice_generate', input, { t, ownFolder: true }), two, 'the shipped one behind another prefix still has it');
  }
  register('voice', {}); app.invalidateToolboxCache();
  { const { route } = await app.collectBridgedTools(config(), true); for (const [name, bridge] of Object.entries(route)) assert.equal(app.permissionCardFacts(name, 'exec', input, bridge).ownFolder, undefined, 'a registered component under the same id'); }
  fs.rmSync(path.join(home, 'components', 'voice.json')); process.env.RUYI_BUNDLED_COMPONENTS = shipped; app.invalidateToolboxCache();
});

test('a component has a name in each language, never both in one', windowsOnly, async () => {
  process.env.RUYI_BUNDLED_COMPONENTS = REAL; app.invalidateToolboxCache();
  const row = app.ToolboxHooks.statusView(config()).components.find(c => c.id === 'voice');
  assert.deepEqual([row.name, row.nameEn], ['本地配音', 'Local voice']);
  const connector = (await app.buildMcpConnectorInventory(config())).find(x => x.id === 'toolbox-voice');
  assert.deepEqual([connector.label, connector.labelEn], ['本地配音', 'Local voice']);
  const { modules } = await app.RuyiHyperLink.inspect({ action: 'modules' }, { workingDir: root }, config());
  const module = modules.find(m => m.id === 'voice');
  assert.deepEqual([module.name, module.nameEn], ['本地配音', 'Local voice']);
  const { ownName } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/i18n.js')));
  assert.deepEqual([ownName(row, 'zh-CN'), ownName(row, 'en-US'), ownName({ name: 'My tool' }, 'en-US'), ownName({ name: 'Mine', nameEn: 7 }, 'en-US')], ['本地配音', 'Local voice', 'My tool', 'Mine']);
  register('alpha', { name: '我的', nameEn: 'Mine' }); ship('alpha', {}); process.env.RUYI_BUNDLED_COMPONENTS = shipped;
  assert.equal(scan().find(c => c.id === 'alpha').nameEn, 'Mine', 'registered components can do the same');
  fs.rmSync(path.join(home, 'components', 'alpha.json')); app.invalidateToolboxCache();
});

test('the package gets every file of a component and nothing that a run left beside them', { skip: process.platform !== 'win32' && 'the packager is a PowerShell script' }, () => {
  const tools = path.join(__dirname, '..', '..', 'ruyi-workbench', 'tools'), source = fs.readFileSync(path.join(tools, 'package-offline.ps1'), 'utf8');
  const from = source.indexOf('$componentsRoot ='), to = source.indexOf('Copy-Item (Join-Path $root "config")', from);
  assert.ok(from > 0 && to > from);
  const tree = path.join(root, 'package'), stage = path.join(tree, 'stage'), copy = path.join(tree, 'root', 'components');
  fs.cpSync(REAL, copy, { recursive: true }); fs.mkdirSync(stage);
  for (const left of ['voice/Microsoft/Windows/PowerShell/ModuleAnalysisCache', 'voice/powershell/ModuleAnalysisCache', 'voice/studio/jobs/' + 'a'.repeat(32) + '/request.json', 'voice/studio/jobs/' + 'a'.repeat(32) + '/out/speech.wav', 'voice/server.js.bak'])
    { const at = path.join(copy, ...left.split('/')); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, 'x'); }
  const script = path.join(tree, 'copy.ps1');
  fs.writeFileSync(script, '\ufeff$ErrorActionPreference = "Stop"\r\n$root = "' + path.join(tree, 'root') + '"\r\n$stage = "' + stage + '"\r\n' + source.slice(from, to));
  const said = require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], { encoding: 'utf8', windowsHide: true });
  const shippedFiles = fs.readdirSync(path.join(stage, 'components'), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(stage, path.join(e.parentPath, e.name)).replace(/\\/g, '/')).sort();
  assert.deepEqual(shippedFiles, require(path.join(tools, 'build-overlay.js')).PAYLOAD_FILES.filter(n => n.startsWith('components/')).sort());
  assert.match(said, /Not packaged.*ModuleAnalysisCache/, 'the builder is told');
});

test('a declaration cannot point its studio out of its own folder by a relative name', windowsOnly, () => {
  ship('alpha', { hyperlink: { schema: 1, studio: '..\\..\\sessions', tools: {} } });
  assert.equal(scan()[0].hyperlink.studio, '..\\..\\sessions', 'left as it is, and refused later because it is not a full path');
  ship('alpha', {});
});

test('it is switched off like every other component, and a registered one with the same id wins', windowsOnly, () => {
  assert.deepEqual(app.resolveExternalMcpServers(config()).map(e => [e.id, e._toolbox]), [['toolbox-alpha', 'alpha']]);
  assert.deepEqual(app.enabledToolboxComponents(config({ toolbox: { autoDiscover: true, disabled: ['alpha'] } })), []);
  assert.deepEqual(app.enabledToolboxComponents(config({ toolbox: { autoDiscover: false } })), []);
  const row = () => app.ToolboxHooks.statusView(config()).components.find(c => c.id === 'alpha');
  assert.deepEqual([row().bundled, row().version, row().enabled], [true, '1.0.0', true]);
  register('alpha', {});
  assert.deepEqual(scan().map(c => [c.version, c.bundled, c.run.args[0]]), [['9.0.0', undefined, 'mine.js']]);
  assert.equal(row().bundled, undefined);
  fs.writeFileSync(path.join(home, 'components', 'alpha.json'), '{');
  assert.equal(scan()[0].bundled, true, 'a damaged registration does not take the shipped one away');
  fs.rmSync(path.join(home, 'components', 'alpha.json'));
  process.env.RUYI_BUNDLED_COMPONENTS = '0';
  assert.deepEqual(scan(), []);
  delete process.env.RUYI_BUNDLED_COMPONENTS;
  assert.deepEqual(scan(), [], 'a process that only loads the functions of the workbench, like this one, starts no program by itself');
  process.env.RUYI_BUNDLED_COMPONENTS = shipped;
});

test('what a component wrote is private data of the workbench for every file tool', async () => {
  const job = path.join(data + '-components', 'voice', 'studio', 'jobs', 'a'.repeat(32));
  fs.mkdirSync(path.join(job, 'out'), { recursive: true });
  for (const file of ['request.json', 'out/timings.json', 'out/speech.wav']) {
    const full = path.join(job, ...file.split('/'));
    fs.writeFileSync(full, 'x');
    assert.equal(app.isSensitiveDataPath(full), true, file);
    for (const write of [false, true]) {
      const verdict = await app.guardFileToolPath(full, { config: config({ allowOutsideWorkspace: true }), session: { cwd: root } }, { tool: 'file_read', write });
      assert.deepEqual([verdict.ok, verdict.code], [false, 'not-allowed'], file + (write ? ' write' : ' read'));
    }
  }
  assert.equal(app.isSensitiveDataPath(data + '-components-of-mine/x.txt'), false, 'a folder of the user with a similar name is not meant');
  fs.rmSync(data + '-components', { recursive: true });
});

test('a component that keeps spoken text in the open is not offered while encryption or privacy protection is on', windowsOnly, () => {
  const link = { schema: 1, studio: 'studio', tools: { say: { role: 'submit', key: 'key' }, state: { role: 'status', id: 'id' } } };
  ship('alpha', { storesText: true, hyperlink: link }); ship('beta', { storesText: false });
  const ids = extra => (app.invalidateToolboxCache(), app.enabledToolboxComponents(config(extra)).map(c => c.id));
  const row = extra => app.ToolboxHooks.statusView(config(extra)).components.find(c => c.id === 'alpha');
  assert.deepEqual(ids(), ['alpha', 'beta']);
  for (const [extra, reason] of [[{ workDataEncryptionV1: true }, 'encryption'], [{ privacyModeV1: 'basic' }, 'privacy'], [{ privacyModeV1: 'strict' }, 'privacy']]) {
    assert.deepEqual(ids(extra), ['beta'], reason);
    assert.deepEqual([row(extra).enabled, row(extra).state, row(extra).withheld], [true, 'withheld', reason], 'the page can say why');
    assert.ok(!app.resolveExternalMcpServers(config(extra)).some(e => e.id === 'toolbox-alpha'));
  }
  assert.equal(row({ toolbox: { autoDiscover: true, disabled: ['alpha'] }, workDataEncryptionV1: true }).state, 'disabled', 'switched off by the user comes first');
  // Without a valid declaration there is no record of whom a take belongs to.
  for (const wrong of [undefined, { ...link, studio: '..\\\\x' }, { ...link, tools: {} }]) {
    ship('alpha', { storesText: true, hyperlink: wrong });
    assert.deepEqual([ids(), row().withheld, row().state], [['beta'], 'declaration', 'withheld'], JSON.stringify(wrong));
  }
  // 155 §4.3: a component that says nothing about it counts as one that keeps words.
  ship('alpha', { storesText: undefined, hyperlink: link }); assert.deepEqual(ids(), ['alpha', 'beta']);
  assert.deepEqual([ids({ privacyModeV1: 'basic' }), row({ privacyModeV1: 'basic' }).withheld], [['beta'], 'privacy']);
  // The page can name and open the folder of what was made, whatever the state.
  assert.equal(row().folder, undefined, 'no folder, no button');
  fs.mkdirSync(path.join(data + '-components', 'alpha'), { recursive: true });
  assert.equal(row({ workDataEncryptionV1: true }).folder, path.join(data + '-components', 'alpha'));
  fs.rmSync(data + '-components', { recursive: true });
  register('alpha', { storesText: true });
  assert.deepEqual(ids({ workDataEncryptionV1: true }), ['alpha', 'beta'], 'what the user registered stays the business of the user');
  fs.rmSync(path.join(home, 'components', 'alpha.json')); fs.rmSync(path.join(shipped, 'beta'), { recursive: true }); ship('alpha', {}); app.invalidateToolboxCache();
});

// 155 §4.3: said in words before anything is started, for each kind of component, to the user and to the model.
test('a component that needs a later workbench is not started, and everybody who asks reads what to update first', async () => {
  const started = path.join(root, 'started.txt'), run = { command: process.execPath, args: ['-e', "require('fs').appendFileSync(process.argv[1],'x')", started], cwd: root };
  const kinds = { 'late-link': { kind: 'mcp', hyperlink: { schema: 1, tools: {} } }, 'late-ears': { kind: 'service', service: { port: 18999, portEnv: 'P', health: '/health', component: 'late' }, provides: [{ type: 'asr', basePath: '/v1', model: 'm' }] },
    'motion-reference': { kind: 'worker', protocol: 'ruyi.motion.v1' } };
  const all = needs => { for (const [id, body] of Object.entries(kinds)) register(id, { ...body, name: id, run, needs }); };
  const names = Object.keys(kinds), view = () => app.ToolboxHooks.statusView(config()).components.filter(c => names.includes(c.id));
  try {
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
    all({ workbench: '99.0.0' }); scan(); await app.ToolboxHooks.reconcile();
    assert.deepEqual(view().map(c => [c.state, c.withheld, c.update]), names.map(() => ['withheld', 'version', { first: 'workbench', needs: '99.0.0', have: app.VERSION }]));
    assert.deepEqual([fs.existsSync(started), app.toolboxServices.has('late-ears')], [false, false], 'nothing was started');
    assert.deepEqual(app.resolveExternalMcpServers(config()).filter(e => names.includes(e.id.replace('toolbox-', ''))), []);
    const ctx = { config: config(), cwd: root, session: { id: 'sess_versions', cwd: root }, workingDir: root };
    const build = await app.toolCall('motion_build', { path: 'a', dest: 'b', description: 'c' }, ctx);
    assert.match(build.error, /motion-reference 9\.0\.0 is installed but needs Ruyi 99\.0\.0 or later, and this is \d+\.\d+\.\d+\S*\. Ruyi has to be updated first/); assert.deepEqual([build.code, build.hint], ['component-waiting', undefined], 'no switch helps here');
    const off = config({ toolbox: { autoDiscover: true, disabled: names } }); assert.equal((await app.RuyiHyperLink.inspect({ action: 'capabilities' }, { ...ctx, config: off }, off)).waitingForUpdate, undefined, 'a component that is switched off waits for nothing');
    assert.equal((await app.RuyiHyperLink.inspect({ action: 'capabilities' }, ctx, config())).waitingForUpdate.length, 3);
    all({ contract: [9, 9] }); scan(); assert.deepEqual(view().map(c => c.update), names.map(() => ({ first: 'workbench', needs: '', have: app.VERSION })));
    all({ workbench: app.VERSION, contract: [1, 9] }); scan();
    assert.deepEqual(view().map(c => [c.withheld, c.update]), names.map(() => [undefined, undefined]), 'after the update they are there without another step');
    assert.equal((await app.RuyiHyperLink.inspect({ action: 'capabilities' }, ctx, config())).waitingForUpdate, undefined);
  } finally { for (const id of names) fs.rmSync(path.join(home, 'components', id + '.json'), { force: true }); scan(); }
});

test('waiting for an update keeps what the user chose, also the choice to have no recognition', async () => {
  const port = await require('../free-port').getFreePort(), ears = needs => { register('ears', { kind: 'service', version: '1.0.0', ...(needs ? { needs } : {}), service: { port, portEnv: 'FAKE_REC_PORT', health: '/health', component: 'ears' },
    provides: [{ type: 'asr', basePath: '/v1', model: 'auto', models: [{ id: 'auto', label: 'auto' }, { id: 'big', label: 'big' }] }],
    run: { command: process.execPath, args: [path.join(__dirname, '..', 'lib', 'fake-local-recognizer.js')], cwd: root, env: { FAKE_REC_NAME: 'ears', FAKE_REC_LEDGER: path.join(root, 'ears.ndjson') } } }); scan(); return app.ToolboxHooks.reconcile(); };
  const chosen = async () => { const c = await app.readConfig(); return [c.asrProviderId, c.asrModel]; }, choose = (id, model) => app.mutateConfig(c => { c.asrProviderId = id; c.asrModel = model; });
  try {
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
    await ears(); assert.deepEqual(await chosen(), ['toolbox-ears', 'auto']); await choose('toolbox-ears', 'big');
    await ears({ workbench: '99.0.0' }); assert.deepEqual(await chosen(), ['toolbox-ears', 'big']);
    const { failure } = app.resolveAsrProvider(await app.readConfig()); assert.equal(failure.code, 'asr.component_waiting'); assert.match(failure.message, /needs Ruyi 99\.0\.0/, 'said when it is used, instead of a port where nobody listens');
    await ears(); assert.deepEqual(await chosen(), ['toolbox-ears', 'big']); assert.equal(app.resolveAsrProvider(await app.readConfig()).failure, undefined);
    await choose('', ''); await ears({ workbench: '99.0.0' }); await ears(); assert.deepEqual(await chosen(), ['', '']);
  } finally { const child = app.toolboxServices.get('ears')?.child; fs.rmSync(path.join(home, 'components', 'ears.json'), { force: true }); scan(); await app.ToolboxHooks.reconcile(); for (let i = 0; child && child.exitCode === null && !child.signalCode && i < 200; i++) await new Promise(r => setTimeout(r, 50)); }
});
// It used to test whether the port was still free by listening on it, again and again while the component came up. A component
// that wanted its port in that moment read "address already in use" and ended: "did not start", now and then, on a busy computer.
test('while a component comes up, the workbench never takes its port', async () => {
  const net = require('node:net'), listen = net.Server.prototype.listen, port = await require('../free-port').getFreePort(), taken = [];
  register('late', { kind: 'service', version: '1.0.0', provides: [], service: { port, portEnv: 'FAKE_REC_PORT', health: '/health', component: 'late' },
    run: { command: process.execPath, args: [path.join(__dirname, '..', 'lib', 'fake-local-recognizer.js')], cwd: root, env: { FAKE_REC_NAME: 'late', FAKE_REC_LATE: '1500', FAKE_REC_LEDGER: path.join(root, 'late.ndjson') } } });
  net.Server.prototype.listen = function (...args) { if (app.toolboxServices.get('late')?.state === 'starting') taken.push(args[0]); return listen.apply(this, args); };
  try {
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
    scan(); await app.ToolboxHooks.reconcile(); const entry = app.toolboxServices.get('late');
    assert.deepEqual([entry.state, entry.owned, entry.port, taken], ['running', true, port, []]);
  } finally { net.Server.prototype.listen = listen; const child = app.toolboxServices.get('late')?.child; fs.rmSync(path.join(home, 'components', 'late.json'), { force: true }); scan(); await app.ToolboxHooks.reconcile(); for (let i = 0; child && child.exitCode === null && !child.signalCode && i < 200; i++) await new Promise(r => setTimeout(r, 50)); }
});

test('file tools cannot rewrite what the workbench starts by itself', windowsOnly, () => {
  assert.equal(app.isAutoLoadedLaunchConfigPath(path.join(shipped, 'alpha', 'component.json')), true);
  assert.equal(app.isAutoLoadedLaunchConfigPath(path.join(shipped, 'alpha', 'lib', 'x.js')), true);
  assert.equal(app.isAutoLoadedLaunchConfigPath(path.join(root, 'work', 'component.json')), false);
});

test('a running workbench finds what lies beside it', { timeout: 90000, skip: process.platform !== 'win32' && 'the voices belong to Windows' }, async () => {
  const env = { ...process.env, RUYI_HOME: path.join(root, 'served'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'served') };
  delete env.RUYI_BUNDLED_COMPONENTS;
  fs.mkdirSync(env.RUYI_HOME, { recursive: true });
  fs.writeFileSync(path.join(env.RUYI_HOME, 'config.json'), JSON.stringify({ desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false }));
  const port = await new Promise(resolve => { const probe = require('node:net').createServer().listen(0, '127.0.0.1', () => { const { port: free } = probe.address(); probe.close(() => resolve(free)); }); });
  const child = require('node:child_process').spawn(process.execPath, [path.join(REAL, '..', 'app', 'server.js'), 'serve', '--port', String(port)], { env, windowsHide: true, stdio: 'ignore' });
  try {
    const url = 'http://127.0.0.1:' + port + '/';
    let page = '';
    for (let i = 0; !page && i < 300; i++) { await new Promise(r => setTimeout(r, 200)); assert.equal(child.exitCode, null, 'the server ended'); page = await fetch(url).then(r => r.text()).catch(() => ''); }
    const token = /name="wcw-token" content="([^"]+)"/.exec(page)[1], status = await (await fetch(url + 'api/status', { headers: { 'x-wcw-token': token } })).json();
    assert.deepEqual((status.toolbox?.components || []).filter(c => c.bundled).map(c => [c.id, c.enabled]), [['voice', true]], JSON.stringify(status.toolbox));
  } finally { const gone = new Promise(resolve => child.on('exit', resolve)); child.kill(); await gone; }
});

test('the voice component that ships is a valid one, runs, and is offered only when lines are to be spoken', { skip: process.platform !== 'win32' && 'the voices belong to Windows' }, async () => {
  process.env.RUYI_BUNDLED_COMPONENTS = REAL;
  const voice = scan().find(c => c.id === 'voice');
  assert.ok(voice?.bundled && voice.hyperlink.studio.startsWith(data), JSON.stringify(voice));
  const c = config(), bridged = await app.collectBridgedTools(c), names = bridged.tools.map(t => t.function.name);
  assert.deepEqual(names.sort(), ['toolbox_voice__voice_cancel', 'toolbox_voice__voice_generate', 'toolbox_voice__voice_status', 'toolbox_voice__voice_voices']);
  const tier = toolName => app.bridgedToolTier({ serverId: 'toolbox-voice', toolbox: 'voice', toolName }, c);
  assert.deepEqual(['voice_voices', 'voice_status', 'voice_generate', 'voice_cancel'].map(tier), ['exec', 'exec', 'exec', 'exec'], 'the id alone gives no easier permission: anybody can register it');
  const routed = toolName => app.bridgedToolTier(bridged.route['toolbox_voice__' + toolName], c);
  assert.deepEqual(['voice_voices', 'voice_status', 'voice_generate', 'voice_cancel'].map(routed), ['read', 'read', 'edit', 'edit'], 'the shipped files only write sound into their own folder');
  assert.deepEqual([voice.rules.storesText, voice.rules.stated.storesText, voice.rules.sendsOut], [true, true, false], 'it keeps the lines as plain text and says so; nothing leaves');
  assert.equal((await app.buildMcpConnectorInventory(c)).find(x => x.id === 'toolbox-voice').source, 'bundled', 'the connector list does not call it a ruyi-toolbox add-on');
  assert.equal(app.bridgedToolTier({ serverId: 'other', toolName: 'voice_generate' }, c), 'exec', 'a tool of the same name elsewhere is an unknown tool');
  const loaded = message => app.createToolLoadingState(c, message, null, app.buildOpenAiTools(c, null, {}).concat(bridged.tools), bridged.route, null).current().map(t => t.function.name).filter(n => n.startsWith('toolbox_voice'));
  for (const message of ['给这段对白配音', '让角色把这句话说出来，口型要对上', 'Make a voice-over for the intro', 'text to speech please']) assert.deepEqual(loaded(message).sort(), ['toolbox_voice__voice_generate', 'toolbox_voice__voice_voices'], message);
  for (const message of ['修复 src/a.js 的 bug', '你好', 'explain this stack trace']) assert.deepEqual(loaded(message), [], message);
});
