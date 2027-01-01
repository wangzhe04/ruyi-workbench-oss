'use strict';
// 155 号文 §4.3:每个组件要说清的几条规矩,只在 03c ComponentRules 一处读。没说、说得不像话,都按谨慎的那边算。
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { constBlock } = require('../lib/source-slice');
const src = path.join(__dirname, '../../ruyi-workbench/app/src'), read = name => fs.readFileSync(path.join(src, name), 'utf8');
const Rules = vm.runInNewContext(constBlock(read('03c-component-rules.js'), 'ComponentRules') + '\nComponentRules');
const plain = value => JSON.parse(JSON.stringify(value));

test('what is not stated counts as: keeps the words, may send them', () => {
  for (const raw of [undefined, null, 'x', [], {}, { storesText: null, sendsOut: 0 }, { storesText: 'false', sendsOut: 'no' }]) {
    const rules = Rules.read(raw); assert.deepEqual([rules.storesText, rules.sendsOut, rules.stated.storesText, rules.stated.sendsOut], [true, true, false, false], JSON.stringify(raw));
  }
  const rules = Rules.read({ storesText: false, sendsOut: false }); assert.deepEqual([rules.storesText, rules.sendsOut], [false, false]);
  assert.deepEqual(plain(Rules.read({ storesText: 'false', sendsOut: 1 }).faults), ['storesText', 'sendsOut'], 'an answer that is none is named');
  assert.deepEqual(plain(Rules.read({}).faults), [], 'an old registration is not faulty, it only says nothing');
});
test('a tool that goes online contradicts "nothing leaves"', () => {
  const rules = Rules.read({ storesText: false, sendsOut: false, hyperlink: { tools: { a: { role: 'submit' }, b: { role: 'submit', network: true } } } });
  assert.equal(rules.sendsOut, true); assert.deepEqual(plain(rules.faults), ['sendsOut']);
  assert.equal(Rules.read({ sendsOut: false, hyperlink: { tools: { a: { role: 'submit' } } } }).sendsOut, false);
});
test('licences of the program and of the model weights are kept apart', () => {
  const rules = Rules.read({ licences: [{ part: 'code', name: 'app', licence: 'Apache-2.0' }, { part: 'embedded', name: 'lib\u0000 x', licence: 'MIT' }, { part: 'weights', name: 'model', licence: 'CC-BY-NC-4.0' }, { part: 'other', name: 'x', licence: 'y' }, { part: 'code', name: 'no licence' }, null] });
  assert.deepEqual(plain(rules.licences), { code: [{ name: 'app', licence: 'Apache-2.0' }], libraries: [{ name: 'lib x', licence: 'MIT' }], weights: [{ name: 'model', licence: 'CC-BY-NC-4.0' }] });
  assert.equal(rules.stated.licences, true); assert.deepEqual(plain(rules.faults), ['licences']);
  assert.equal(Rules.read({ licences: [{ part: 'weights', name: 'm', licence: 'MIT' }] }).stated.licences, false, 'weights alone say nothing about the program');
});
test('many libraries do not push the licence of the model out', () => {
  const rules = Rules.read({ licences: [{ part: 'code', name: 'app', licence: 'MIT' }, ...Array.from({ length: 70 }, (_, i) => ({ part: 'library', name: 'lib' + i, licence: 'MIT' })), { part: 'weights', name: 'model', licence: 'CC-BY-NC-4.0' }] });
  assert.deepEqual([rules.licences.libraries.length, plain(rules.licences.weights)], [70, [{ name: 'model', licence: 'CC-BY-NC-4.0' }]]);
});
test('which of the two has to be updated first', () => {
  const host = { version: '3.2.0', contract: [2, 3] }, ask = needs => plain(Rules.update(Rules.read({ needs }), host));
  for (const needs of [undefined, {}, { workbench: '3.2.0' }, { workbench: '3.1.9', contract: [1, 2] }, { contract: [3, 9] }, { workbench: 'soon', contract: [4, 1] }]) assert.equal(ask(needs), null, JSON.stringify(needs));
  assert.deepEqual(ask({ workbench: '3.10.0' }), { first: 'workbench', needs: '3.10.0', have: '3.2.0' }, 'numbers, not letters');
  assert.deepEqual(ask({ contract: [4, 5] }), { first: 'workbench', needs: '', have: '3.2.0' });
  assert.deepEqual(ask({ contract: [1, 1] }), { first: 'component', needs: '', have: '' });
  assert.equal(Rules.update(Rules.read({ needs: { workbench: '3.2.0' } }), { version: '3.2.0-preview.1', contract: [1, 1] }), null, 'a preview of 3.2.0 already has it');
  assert.deepEqual(plain(Rules.read({ needs: { workbench: 'soon', contract: [4, 1] } }).faults), ['needs.workbench', 'needs.contract']);
});
test('the settings page says all of it in both languages, and the wait for an update comes first', async () => {
  const { componentLines, componentNews, componentNewsMark } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/component-rules.js')).href);
  // It worked before the update, so its name was said long ago. The wait is news, and so is the end of it.
  const marks = [{ id: 'a' }, { id: 'a', withheld: 'version', update: { first: 'workbench', needs: '3.3.0' } }, { id: 'a', withheld: 'version', update: { first: 'workbench', needs: '3.4.0' } }, { id: 'a', withheld: 'privacy' }].map(componentNewsMark);
  assert.deepEqual([new Set(marks).size, marks[0], marks[3]], [3, 'a', 'a']);
  for (const [locale, order, unknown, none] of [['zh-CN', /请先更新如意/, /按「可能会」对待/, /没有写明许可/], ['en-US', /Update Ruyi first/, /assumes that it may/, /does not state a licence/]]) {
    const table = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', locale + '.json'), 'utf8'));
    const t = (key, params = {}) => { assert.equal(typeof table[key], 'string', key); return table[key].replace(/\{\{(\w+)\}\}/g, (_, name) => { assert.ok(name in params, key + ' ' + name); return params[name]; }); };
    const waiting = { withheld: 'version', update: { first: 'workbench', needs: '3.3.0', have: '3.2.0' }, rules: Rules.read({}) }, lines = componentLines(waiting, t);
    assert.match(lines[0], order); assert.match(lines[0], /3\.3\.0.*3\.2\.0/); assert.match(lines[1], unknown); assert.match(lines[2], none); assert.equal(componentNews(waiting, 'X', t).kind, 'warn');
    assert.equal(componentNews({ rules: Rules.read({}) }, 'X', t).kind, 'ok'); assert.ok(componentLines({ withheld: 'version', update: { first: 'component', needs: '', have: '' } }, t)[0]); assert.ok(componentLines({ withheld: 'version', update: { first: 'workbench', needs: '', have: '3.2.0' } }, t)[0]);
    const full = componentLines({ rules: Rules.read({ storesText: true, sendsOut: true, licences: [{ part: 'code', name: 'a', licence: 'MIT' }, { part: 'library', name: 'b', licence: 'BSD' }, { part: 'weights', name: 'c', licence: 'FunASR' }], needs: { workbench: 'x' } }) }, t);
    assert.equal(full.length, 3); assert.match(full[1], /a \(MIT\).*c \(FunASR\)/); assert.match(full[2], /needs\.workbench/);
    assert.ok(componentLines({ provides: ['asr'], rules: { ...Rules.read({}), sendsOut: false, known: true } }, t).some(line => line.includes(table['settings.toolbox.rules.sendsKnown'])), 'Ruyi says how it knows');
    // That it gets no recordings matters for a recognizer only.
    for (const [provides, sendsOut, count] of [[['asr'], undefined, 1], [['asr-stream'], true, 1], [['asr'], false, 0], [['mcp'], undefined, 0]]) assert.equal(componentLines({ provides, rules: Rules.read({ sendsOut }) }, t).filter(line => line === table['settings.toolbox.rules.noRecordings']).length, count, JSON.stringify(provides));
    for (const reason of ['privacy', 'place', 'declaration']) assert.ok(componentLines({ withheld: reason }, t)[0]);
    if (locale === 'zh-CN') assert.doesNotMatch(lines[1], /。 /);
  }
});
test('a component that does not run says why in words, and keeps the words of the machine apart', async () => {
  const { componentFailure } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/component-rules.js')).href);
  // Every reason the server can write (04f) has a sentence of its own.
  const written = [...read('04f-toolbox-services.js').matchAll(/'(no-free-port|port-taken|health-timeout|exit |spawn: )'/g)].map(m => m[1]);
  assert.equal(new Set(written).size, 5);
  for (const locale of ['zh-CN', 'en-US']) {
    const table = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', locale + '.json'), 'utf8')), t = key => { assert.equal(typeof table[key], 'string', key); return table[key]; };
    const said = ['no-free-port', 'port-taken', 'health-timeout', 'exit 1', 'spawn: python ENOENT'].map(error => componentFailure({ error, stderrTail: 'Traceback' }, t));
    assert.equal(new Set(said.map(one => one.text)).size, 5);
    for (const one of said) { assert.doesNotMatch(one.text, /-port|timeout|exit \d|spawn|Traceback/); assert.match(one.detail, /\nTraceback$/); }
    assert.equal(componentFailure({ error: 'exit SIGKILL' }, t).text, said[3].text);
  }
  assert.equal(componentFailure({ state: 'running' }, () => ''), null);
});
test('a recognizer that was published before the statement existed is known by its files, and by nothing less', () => {
  let read0 = 0; const os = require('node:os'), crypto = require('node:crypto'), sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const Published = vm.runInNewContext(constBlock(read('03c-component-rules.js'), 'ComponentRules') + '\n' + constBlock(read('03c-component-rules.js'), 'PublishedComponents') + '\nPublishedComponents', { require: name => name === 'fs' ? { ...fs, readFileSync: (...args) => { read0++; return fs.readFileSync(...args); } } : require(name), process, Buffer });
  assert.deepEqual(plain(Published.STAY), { 'asr-shim': { '0.2.1': '4e81b4b787a54d46ee5cd2eb9d73d0249e196d51fac827359dfae6355c448cd4' }, 'asr-stream': { '0.2.0': 'e4f9bc85b9d7f42e6496c8bf58c4006052aa6a7295aa5f7d91113ad84c01d3a2' } }, 'component-manager-v0.1.0');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-published-')), files = { 'start.py': 'start', 'app/tool/server.py': 'serve', 'lib/x.dll': 'a library' };
  const put = (name, text) => { const file = path.join(cwd, ...name.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const list = (more = {}) => put('files.json', JSON.stringify(Object.fromEntries(Object.entries({ ...files, ...more }).map(([name, text]) => [name, [Buffer.byteLength(text), sha(text)]])), null, 2) + '\n');
  const digest = sha(Object.keys(files).sort().map(name => name + ' ' + Buffer.byteLength(files[name]) + ' ' + sha(files[name]) + '\n').join('')), table = { ears: { '1.0.0': digest } };
  const component = change => ({ id: 'ears', version: '1.0.0', run: { command: path.join(cwd, 'python', 'python.exe'), args: [path.join(cwd, 'start.py')], cwd, env: { RUYI_ASR_MODEL: 'auto' }, ...change } });
  const vouched = (raw = {}, c = component()) => { const rules = Published.vouched(Rules.read(raw), c, table); return [rules.sendsOut, rules.known === true, rules.stated.sendsOut]; };
  try {
    for (const [name, text] of Object.entries(files)) put(name, text); list(); put('app/tool/__pycache__/server.pyc', 'made by python');
    assert.deepEqual(vouched(), [false, true, false]);
    // Everybody who has them asks every two seconds: the files are read again only if one of them has changed.
    const once = read0; assert.ok(once > 0); for (let i = 0; i < 5; i++) assert.deepEqual(vouched(), [false, true, false]); assert.equal(read0, once);
    assert.deepEqual(vouched({ hyperlink: { tools: { x: { role: 'submit', network: true } } } }), [true, false, true], 'a tool that goes online says it too');
    // Python prefers its compiled copy of a file, and nobody can compare that one. So it goes before a start; libraries keep theirs.
    put('lib/__pycache__/x.pyc', 'of a library'); assert.equal(Published.clearCache(component()), true); assert.equal(fs.existsSync(path.join(cwd, 'app', 'tool', '__pycache__')), false); assert.equal(fs.existsSync(path.join(cwd, 'lib', '__pycache__', 'x.pyc')), true); assert.deepEqual(vouched(), [false, true, false]);
    assert.equal(Published.clearCache(component({ cwd: path.join(cwd, 'nowhere') })), true);
    assert.deepEqual(vouched({ sendsOut: true }), [true, false, true], 'what it says itself counts more'); assert.deepEqual(vouched({ sendsOut: 'no' }), [true, false, false]);
    for (const [label, c] of [['another name', { ...component(), id: 'nose' }], ['another version', { ...component(), version: '1.0.1' }], ['a name from the language', { ...component(), id: 'constructor' }], ['another python', component({ command: process.execPath })], ['another start', component({ args: [path.join(cwd, 'app', 'tool', 'server.py')] })],
      ['one argument more', component({ args: [path.join(cwd, 'start.py'), '--send'] })], ['a way to load other code', component({ env: { PYTHONPATH: 'x' } })], ['another folder', component({ cwd: os.tmpdir() })]]) assert.deepEqual(vouched({}, c), [true, false, false], label);
    put('app/tool/server.py', 'changed'); assert.deepEqual(vouched(), [true, false, false], 'a changed program'); put('app/tool/server.py', files['app/tool/server.py']);
    put('app/json.py', 'in front of the real one'); assert.deepEqual(vouched(), [true, false, false], 'a foreign file beside the program'); fs.rmSync(path.join(cwd, 'app', 'json.py'));
    list({ 'app/more.py': 'x' }); assert.deepEqual(vouched(), [true, false, false], 'another list'); fs.rmSync(path.join(cwd, 'files.json')); assert.deepEqual(vouched(), [true, false, false], 'no list'); list(); assert.deepEqual(vouched(), [false, true, false]);
  } finally { fs.rmSync(cwd, { recursive: true, force: true }); }
});
test('nobody else reads these fields, and every component that ships states all of them', () => {
  for (const name of fs.readdirSync(src).filter(n => n.endsWith('.js') && n !== '03c-component-rules.js')) {
    const code = read(name).split('\n').filter(line => !/^\s*(?:\/\/|\*)/.test(line)).join('\n');
    assert.doesNotMatch(code, /\braw\??\.(?:storesText|sendsOut|licences|needs)\b|['"](?:storesText|sendsOut)['"]/, name);
  }
  const dir = path.join(__dirname, '../../ruyi-workbench/components');
  for (const id of fs.readdirSync(dir)) {
    const rules = Rules.read(JSON.parse(fs.readFileSync(path.join(dir, id, 'component.json'), 'utf8')));
    assert.deepEqual(plain([rules.stated, rules.faults]), [{ storesText: true, sendsOut: true, licences: true }, []], id);
  }
});
test('a recognizer whose registration does not say whether sound leaves is there all the same: live talk names it, and the settings page says what to do', async () => {
  const { componentLines, oldRecognizer } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/component-rules.js')).href);
  const one = (said, more = {}) => ({ id: 'asr-stream', kind: 'service', enabled: true, provides: ['asr-stream', 'asr'], rules: plain(Rules.read(said)), ...more }), old = one({});
  assert.equal(old.rules.sendsOut, true, 'the rule itself: what is not said counts as sending'); assert.equal(oldRecognizer([one({ sendsOut: false }), old]), old);
  for (const none of [one({ sendsOut: false }), one({ sendsOut: true }), one({}, { enabled: false }), one({}, { withheld: 'version' }), one({}, { provides: ['mcp'], kind: 'mcp' }), one({}, { rules: { ...old.rules, sendsOut: false, known: true } })]) assert.equal(oldRecognizer([none]), null, JSON.stringify(none));
  assert.equal(oldRecognizer(undefined), null);
  assert.ok(componentLines(old, key => key).includes('settings.toolbox.rules.updateToListen')); assert.ok(!componentLines(one({ sendsOut: true }), key => key).includes('settings.toolbox.rules.updateToListen'));
});
