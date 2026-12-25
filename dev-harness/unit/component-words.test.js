'use strict';
// 3.4 D1 (docs/components/registration-v2.md): the words that call a component, its short rules and the tools it asks to be
// treated as reading tools come from its registration. Without these fields the motion engine, the bundled voice and the scan
// component keep exactly what they had: the tables below were recorded with the code before the change.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-component-words-')));
const [data, components, engine] = ['data', 'components', 'engine'].map(name => { const dir = path.join(root, name); fs.mkdirSync(dir); return dir; });
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const recording = process.env.RUYI_RECORD_COMPONENT_WORDS === '1';   // with RUYI_TEST_SERVER_JS = the server.js before the change
const app = loadServerInternals(['createToolLoadingState', 'buildOpenAiTools', 'classifyToolPacks', 'invalidateToolboxCache', 'bridgedToolTier', 'buildVolatileParts', 'getPromptPack', 'defaultConfig', 'flushWorkbenchLogs',
  ...(recording ? [] : ['ComponentWords', 'normalizeConfig', 'toolboxStatusView'])]);
after(async () => { await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const config = { ...app.defaultConfig(), privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [], seen: [] } };
const plain = value => JSON.parse(JSON.stringify(value));
function register(id, more = {}) {
  fs.writeFileSync(path.join(components, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', name: id, version: '1.0.0', run: { command: process.execPath, args: ['--version'], cwd: engine }, ...more }));
  app.invalidateToolboxCache();
}
function clear() { for (const name of fs.readdirSync(components)) fs.rmSync(path.join(components, name)); app.invalidateToolboxCache(); }
const fnName = (id, tool) => 'toolbox_' + id.replace(/-/g, '_') + '__' + tool;
function catalog(lists) {
  const tools = [], route = {};
  for (const [id, names] of Object.entries(lists)) for (const tool of names) {
    const name = fnName(id, tool);
    tools.push({ type: 'function', function: { name, description: tool, parameters: { type: 'object', properties: {} } } });
    route[name] = { serverId: 'toolbox-' + id, toolName: tool, toolbox: id };
  }
  return { tools: [...app.buildOpenAiTools(config, null, {}), ...tools], route };
}
const table = (message, lists) => { const { tools, route } = catalog(lists); return app.createToolLoadingState(config, message, null, tools, route, null).current(); };
const names = tools => tools.map(t => t.function.name);
const rules = (tools, extra) => app.buildVolatileParts({ id: 'p' }, tools, null, { ...config, ...extra }, '', [], [], null, [], null, [], null, { cacheLayers: true }).rules.split('\n');

const OLD = ['kimodo_generate', 'kimodo_info', 'kimodo_status', 'motion_compose'];
const NOW = ['kimodo_cancel', ...OLD, 'motion_analyze', 'motion_asset_import', 'motion_asset_inspect', 'motion_audition', 'motion_editor_import', 'motion_follow', 'motion_guide', 'motion_keyframe', 'motion_plan'];
const others = { voice: ['voice_generate', 'voice_status', 'voice_voices'], 'scan-text': ['scan_read', 'scan_status', 'scan_text', 'scan_cancel'] };
const messages = ['你好', '做一个上车坐下的动画', '把这两段走路动作拼接起来', 'use kimodo to join the walk and the stop', 'blend the two summaries into one', '角色搬箱后急停，再转身走开', '人物从门口慢慢走路过来，然后坐下',
  '生成三段待机动作', '做跑步动作', '检查滑脚和穿模', '动作预算还剩多少', 'make a skeletal animation of a wave', 'a character animation for the lobby', 'fix the foot-sliding in take 2', 'motion capture cleanup', 'motion-capture cleanup',
  'ruyi motion engine status', 'ruyi_motion_engine 有哪些版本', 'motion_audition 重新评分', 'ruyi hyperlink 项目时间轴', '把 knight.fbx 里的 Walk 导进来', '检查 inbox 里的 BVH', '这段动捕放慢一半', 'read the UE animation sequence',
  'open rehearsal.blend and list its takes', 'import the mixamo clip and stitch it to the walk', 'retarget the clip', 'Blender 建模参考', 'a keyframed door', '修改 a.js 里的函数', '整理一下这个目录的文件', '给这句台词配音', '把这段念一遍', '说出来', 'a voice over for the intro',
  'tts please', 'patts of the code', 'narrate the story', '识字：这张照片', '把截图里的字抄下来', 'scanned contracts', 'text in this photo', 'ocr', '扫描件整理成表格', '骨骼的姿态不对', '帮我查一下美股行情', '生成一张参考图'];
const recorded = path.join(__dirname, '../fixtures/components/tables-before-words.json');
const states = { 'nothing registered': [null, NOW], 'engine 2.2.0': ['2.2.0', NOW], 'engine 1.4.0': ['1.4.0', OLD] };
function tables() {
  const out = {};
  for (const [state, [version, list]] of Object.entries(states)) {
    clear();
    if (version) register('kimodo', { version });
    out[state] = Object.fromEntries(messages.map(message => [message, names(table(message, { kimodo: list, ...others })).filter(name => /^toolbox_|hyperlink|^motion_|^file_read$/.test(name)).join(' ')]));
  }
  return out;
}

if (recording) test('record', () => fs.writeFileSync(recorded, JSON.stringify(tables(), null, 1) + '\n'));
else {
  test('without the new fields the tool table of the first turn is what it was before', () => {
    assert.deepEqual(tables(), JSON.parse(fs.readFileSync(recorded, 'utf8')));
  });
  test('without the new fields the rules for the motion engine are the built-in ones, in both languages', () => {
    clear(); register('kimodo', { version: '2.2.0' });
    for (const locale of ['zh-CN', 'en-US']) {
      const pack = app.getPromptPack(locale).capability, mine = (list, message = '做一个上车坐下的动画', extra) => rules(table(message, { kimodo: list }), { locale, ...extra }).filter(text => [pack.motionBrief, pack.motionPlan, pack.motionAssets].includes(text));
      assert.deepEqual(mine(NOW), [pack.motionBrief, pack.motionPlan]);
      assert.deepEqual(mine(NOW, '把 knight.fbx 导进来'), [pack.motionBrief, pack.motionAssets]);
      assert.deepEqual(mine(OLD), [pack.motionBrief]);
      assert.deepEqual(mine(NOW, undefined, { privacyModeV1: 'strict' }), []);
      assert.deepEqual(mine(NOW, undefined, { toolbox: { disabled: ['kimodo'] } }), []);
    }
    register('kimodo', { version: '1.4.0' });
    assert.deepEqual(rules(table('做一个上车坐下的动画', { kimodo: OLD })).filter(text => text === app.getPromptPack('zh-CN').capability.motionBrief), []);
  });

  const sample = JSON.parse(fs.readFileSync(path.join(__dirname, '../fixtures/components/registration-v2.json'), 'utf8'));
  const { triggers, readOnly } = sample, VOICE = ['voice_generate', 'voice_status', 'voice_cancel', 'voice_voices', 'voice_import'];
  const studio = path.join(root, 'studio');
  const own = (more = {}) => { fs.mkdirSync(studio, { recursive: true }); clear(); register('my-voice', { version: sample.version, hyperlink: { ...sample.hyperlink, studio }, triggers, rules: sample.rules, readOnly, ...more }); };
  const bridged = (message, lists = { 'my-voice': VOICE }) => names(table(message, lists)).filter(name => name.startsWith('toolbox_')).map(name => name.replace(/^toolbox_\w+?__/, '')).sort();

  test('any component is called by the words of its registration', () => {
    own();
    assert.deepEqual(bridged('给这一段配音'), ['voice_generate', 'voice_voices']);
    assert.deepEqual(bridged('把第二段念给我听一遍'), ['voice_generate', 'voice_voices'], 'a pair');
    assert.deepEqual(bridged('把第二段念给所有在场的客人们听一遍'), [], 'too far apart');
    assert.deepEqual(bridged('A Voice Over from intro.srt'), ['voice_generate', 'voice_import', 'voice_voices'], 'the first case that fits');
    assert.deepEqual(bridged('intro.srt'), [], 'a case alone calls nothing');
    assert.deepEqual([bridged('patts tts2 数据'), bridged('TTS数据').length], [[], 2], 'no other letter or digit may touch the word');
    assert.ok(app.classifyToolPacks('给这一段配音', null, config).includes('hyperlink'), 'and the tool for its records');
    assert.ok(!app.classifyToolPacks('你好', null, config).includes('hyperlink'));
    const off = { ...config, toolbox: { disabled: ['my-voice'] } };
    assert.ok(!app.classifyToolPacks('给这一段配音', null, off).includes('hyperlink'), 'a component that is off is not called');
  });

  test('its words name its own tools only, and replace the built-in ones', () => {
    own({ triggers: { words: ['配音'], first: { tools: ['voice_generate', 'crm_delete', 'kimodo_generate', 'powershell_run'] } } });
    assert.deepEqual(bridged('给这一段配音', { 'my-voice': ['voice_generate'], crm: ['crm_delete'], kimodo: ['kimodo_generate'] }), ['voice_generate']);
    clear(); register('kimodo', { version: '2.3.0', triggers: { words: ['舞步'], first: { tools: ['motion_guide'] } } });
    assert.deepEqual([bridged('一段舞步', { kimodo: NOW }), bridged('把 knight.fbx 导进来', { kimodo: NOW })], [['motion_guide'], []]);
  });

  test('its rules reach the model in its language, only with its tools', () => {
    own();
    const mine = (tools, locale) => rules(tools, { locale }).filter(text => sample.rules.some(rule => rule.zh === text || rule.en === text));
    const all = catalog({ 'my-voice': VOICE }).tools, none = all.filter(t => !/^toolbox_|^hyperlink$/.test(t.function.name));
    assert.deepEqual(mine(all, 'zh-CN'), sample.rules.map(rule => rule.zh));
    assert.deepEqual(mine(all, 'en-US'), sample.rules.map(rule => rule.en));
    assert.deepEqual(mine(all.filter(t => !t.function.name.endsWith('voice_import')), 'zh-CN'), [sample.rules[0].zh]);
    assert.deepEqual(mine([...none, all.find(t => t.function.name === 'hyperlink')], 'zh-CN'), [sample.rules[0].zh], 'the tool for its records is enough');
    assert.deepEqual(mine(none, 'zh-CN'), []);
    own({ rules: [{ zh: '只有中文\n的一条\u202e' }] });
    assert.ok(rules(all, { locale: 'en-US' }).includes('只有中文 的一条'), 'a missing language shows the other, line breaks become spaces');
  });

  test('a field with a fault is not used and named, the others stay', () => {
    const faults = more => app.ComponentWords.read({ triggers, rules: sample.rules, readOnly, ...more });
    for (const [more, at] of [[{ triggers: { words: ['a'] } }, 'triggers.words[0]'], [{ triggers: { words: Array(65).fill('ab') } }, 'triggers.words'], [{ triggers: { first: { tools: ['x'] } } }, 'triggers'],
      [{ triggers: { pairs: [{ first: ['念'], then: ['出来'], within: 41 }] } }, 'triggers.pairs[0].within'], [{ rules: [1, 2, 3, 4].map(() => ({ zh: '一' })) }, 'rules'], [{ rules: [{ zh: '长'.repeat(2001) }] }, 'rules[0].zh'],
      [{ rules: [{ en: 'x'.repeat(2000) }, { en: 'x'.repeat(2000) }, { en: 'x' }] }, 'rules[2].en'], [{ rules: [{ when: 'a b', zh: '一' }] }, 'rules[0].when'], [{ readOnly: [] }, 'readOnly'], [{ readOnly: ['a/b'] }, 'readOnly[0]']]) {
      const read = plain(faults(more)), field = Object.keys(more)[0];
      assert.deepEqual(read.faults, [at]);
      assert.deepEqual(['triggers', 'rules', 'readOnly'].filter(name => !read[name]), [field]);
    }
    assert.deepEqual(plain(app.ComponentWords.read({})), { triggers: null, rules: null, readOnly: null, faults: [] });
    // literal text, whatever it looks like
    const t = app.ComponentWords.read({ triggers: { words: ['.*', 'c++', '(a|b)'] } }).triggers;
    assert.deepEqual(['anything', 'some c++ code', 'x (a|b)', 'ab', 'cc'].map(m => app.ComponentWords.calls(t, m)), [false, true, true, false, false]);
    // A fault in the words leaves the built-in ones of a known component in place.
    clear(); register('kimodo', { version: '2.3.0', triggers: { words: ['x'] } });
    assert.deepEqual(bridged('做一个上车坐下的动画', { kimodo: NOW }), ['kimodo_generate', 'kimodo_info', 'motion_guide', 'motion_plan']);
  });

  test('readOnly is a request: the workbench or the user decides', () => {
    const tier = (id, toolName, extra, bundled) => app.bridgedToolTier({ serverId: 'toolbox-' + id, toolName, toolbox: id, ...(bundled ? { bundled } : {}) }, { ...config, ...extra });
    const agreed = names => ({ toolbox: { readOnly: { 'my-voice': names } } });
    own({ readOnly: ['voice_status', 'voice_voices', 'voice_generate', 'voice_cancel', 'motion_editor_import', 'get_environment_variable'] });
    assert.deepEqual(['voice_status', 'voice_voices'].map(name => tier('my-voice', name)), ['exec', 'exec'], 'asked for, not agreed');
    assert.equal(tier('my-voice', 'voice_status', agreed(['voice_status'])), 'read');
    assert.equal(tier('my-voice', 'voice_import', agreed(['voice_import'])), 'exec', 'agreed once, but the component does not ask for it any more');
    for (const name of ['voice_generate', 'voice_cancel', 'motion_editor_import', 'get_environment_variable']) assert.equal(tier('my-voice', name, agreed([name])), 'exec', name);
    assert.equal(tier('my-voice', 'voice_status', { bridgedToolTiers: { voice_status: 'exec' }, ...agreed(['voice_status']) }), 'exec', 'what the user set for a tool wins');
    assert.deepEqual(plain(app.toolboxStatusView({ ...config, ...agreed(['voice_status']) }).components[0].words.readOnly).map(row => row.state), ['granted', 'asks', 'refused', 'refused', 'refused', 'refused']);
    clear(); register('kimodo', { version: '2.2.0' });
    const levels = () => ['motion_plan', 'motion_guide', 'kimodo_info', 'kimodo_status', 'motion_analyze'].map(name => tier('kimodo', name));
    assert.deepEqual(levels(), ['read', 'read', 'exec', 'exec', 'exec'], 'as before');
    register('kimodo', { version: '2.3.0', readOnly: ['motion_guide', 'kimodo_info', 'motion_analyze'] });
    assert.deepEqual(levels(), ['exec', 'read', 'read', 'exec', 'exec'], 'its own list replaces the built-in one, up to the limit');
  });

  test('the settings page shows the words and rules, and only the user agrees to a tool', async () => {
    const make = tag => ({ tag, className: '', textContent: '', dataset: {}, children: [], append(...more) { this.children.push(...more); }, appendChild(one) { this.children.push(one); return one; } });
    const before = globalThis.document;
    globalThis.document = { createElement: make, createTextNode: text => ({ tag: '#text', textContent: text, children: [] }) };
    try {
      const { componentWordsParts } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/component-words.js')).href);
      const flat = nodes => nodes.flatMap(node => [node, ...flat(node.children)]), t = (key, values) => key + ' ' + JSON.stringify(values || {});
      own({ readOnly: ['voice_status', 'voice_voices', 'voice_generate'] });
      const view = extra => plain(app.toolboxStatusView({ ...config, ...extra }).components[0]), saved = [];
      const draw = (component, agreed, answer = true) => flat(componentWordsParts(component, { t, locale: 'en-US', agreed, save: async (tool, on) => { saved.push([tool, on]); return answer; } }));
      const agreed = ['voice_status'], nodes = draw(view({ toolbox: { readOnly: { 'my-voice': agreed } } }), agreed), text = nodes.map(node => node.textContent).join('\n');
      for (const part of ['narration', '念/读 … 出来/一遍', sample.rules[0].en, 'readRefused {"tools":"voice_generate"}']) assert.ok(text.includes(part), part);
      const boxes = nodes.filter(node => node.type === 'checkbox');
      assert.deepEqual(boxes.map(box => box.checked), [true, false]);
      boxes[1].checked = true; await boxes[1].onchange();
      boxes[0].checked = false; await boxes[0].onchange();
      assert.deepEqual(saved, [['voice_voices', true], ['voice_status', false]]);
      const refused = draw(view(), [], false).filter(node => node.type === 'checkbox')[0];
      refused.checked = true; await refused.onchange(); assert.equal(refused.checked, false, 'a failed save takes the tick back');
      for (const locale of ['zh-CN', 'en-US']) assert.match(JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', locale + '.json'), 'utf8'))['settings.toolbox.words.readAsks'], /更新.*同名|update.*same name/, 'it says how long a tick counts');
      own({ rules: 'x' }); assert.ok(draw(view()).some(node => node.textContent.includes('"fields":"rules"')));
      clear(); register('plain'); assert.deepEqual(componentWordsParts(view(), { t }), []);
    } finally { globalThis.document = before; }
  });

  test('what the user agreed to is kept with the settings', () => {
    const kept = readOnly => plain(app.normalizeConfig({ toolbox: { readOnly } }).config.toolbox);
    assert.deepEqual(kept({ 'my-voice': ['voice_status', 'voice_status', 'a b', 3], 'No Id': ['x'], other: [] }).readOnly, { 'my-voice': ['voice_status'] });
    assert.deepEqual(kept(undefined), { autoDiscover: true, disabled: [], seen: [] });
  });
}
