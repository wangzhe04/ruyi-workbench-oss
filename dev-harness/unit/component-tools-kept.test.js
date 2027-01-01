'use strict';
// A component that Ruyi starts itself (Scan text, Audio notes, ...) is often still starting when the first turn begins. The turn then has
// the tools that this component gave last time, and the first call waits for it. What is kept counts only for the very program that gave
// it, holds names, descriptions and schemas and nothing else, and decides nothing: level, price and filters are judged as for a live list.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-kept-tools-'));
const [data, components, program] = ['data', 'components', 'program'].map(name => path.join(root, name));
for (const dir of [data, components, program]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1',
  WCW_BRIDGED_TURN_WAIT_MS: '150', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '300', WCW_BRIDGED_FIRST_START_WAIT_MS: '1' });   // the longer wait without a list: component-start-while-busy
const base = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [],
  enableMcpDropIn: false, autoImportMcpServers: false };
const app = loadServerInternals(['KeptToolLists', 'getMcpClient', 'invalidateMcpRuntime', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'collectBridgedTools',
  'collectBridgedToolsForTurn', 'bridgedCatalogInflights', 'keptToolArrives', 'invokeAdaptiveMcpTool', 'bridgedToolTier', 'mcpClients', 'mcpClientPending', 'killAllMcpClients',
  'isWriteProtectedDataPath', 'readConfig', 'invalidateConfigReads', 'flushWorkbenchLogs'], { withEval: true });
app.paidTool = call => app.__eval('RuyiHyperLink').paidTool(call);
const STORE = path.join(data, 'component-tools.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// behaviour.json is not part of the program: what it says may change while the registration and the program stay the same.
const script = path.join(program, 'start.js'), behaviour = path.join(program, 'behaviour.json');
const SOURCE = `'use strict';
const fs = require('node:fs'), path = require('node:path');
const now = JSON.parse(fs.readFileSync(path.join(__dirname, 'behaviour.json'), 'utf8'));
if (now.dies) process.exit(3);
let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  const lines = (rest + chunk).split('\\n'); rest = lines.pop();
  for (const line of lines) {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) continue;
    let result = {}, wait = 0;
    if (method === 'initialize') { wait = now.delay || 0; result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }; }
    if (method === 'tools/list') result = { tools: now.tools };
    if (method === 'tools/call') { fs.appendFileSync(path.join(__dirname, 'calls.log'), params.name + '\\n'); result = { content: [{ type: 'text', text: JSON.stringify({ ok: true, did: params.name, secret: 'RESULT-WORDS' }) }] }; }
    setTimeout(() => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n'), wait);
  }
});
`;
const tool = (name, more = {}) => ({ name, description: 'What ' + name + ' does.', inputSchema: { type: 'object', properties: { file: { type: 'string' } }, required: ['file'] }, ...more });
const TWO = [tool('paper_read'), tool('paper_status')];
const behave = now => fs.writeFileSync(behaviour, JSON.stringify({ tools: TWO, ...now }));
function register(patch = {}, id = 'paper') {
  fs.writeFileSync(path.join(components, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', name: '读纸', nameEn: 'Read paper', version: '1.0.0', storesText: false, sendsOut: false,
    ...patch, run: { command: process.execPath, args: [script], cwd: program, env: { PAPER_KEY: 'made-up-secret-value' }, ...patch.run } }));
  app.invalidateToolboxCache();
}
const SERVER = 'toolbox-paper', names = catalog => catalog.tools.map(t => t.function.name).sort();
const ALL = ['toolbox_paper__paper_read', 'toolbox_paper__paper_status'];
// As after closing Ruyi: no program runs, nothing is known any more except the files.
async function restart() {
  for (const id of [SERVER, 'slow']) app.invalidateMcpRuntime(id);
  app.killAllMcpClients(); app.invalidateToolboxCache(); app.KeptToolLists.forget();
  for (let i = 0; i < 100 && (app.mcpClientPending.size || app.bridgedCatalogInflights.size); i++) await sleep(20);
  app.invalidateMcpRuntime();
}
const written = async () => { for (let i = 0; i < 100 && !fs.existsSync(STORE); i++) await sleep(20); await sleep(60); return JSON.parse(fs.readFileSync(STORE, 'utf8')); };
const calls = () => fs.existsSync(path.join(program, 'calls.log')) ? fs.readFileSync(path.join(program, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean) : [];
const setConfig = config => { fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config)); app.invalidateConfigReads(); };

fs.writeFileSync(script, SOURCE);
setConfig(base);
// Every test begins with a component that came up quickly once and gave two tools, and a Ruyi that was closed after it.
beforeEach(async () => {
  await restart();
  fs.rmSync(STORE, { force: true }); fs.rmSync(path.join(program, 'calls.log'), { force: true }); app.KeptToolLists.forget();
  setConfig(base); fs.writeFileSync(script, SOURCE); register(); behave({});
  assert.ok(await app.getMcpClient(app.resolveExternalMcpServers(base).find(e => e.id === SERVER)));
  await written();
  await restart();
});
after(async () => {
  app.killAllMcpClients(); await app.flushWorkbenchLogs();
  // Windows ends the programs a moment after it was asked to, and the helper that does it writes into the invented home once more.
  for (let gone = 0, left = 40; path.dirname(root) === temp && gone < 4 && left; left--) {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* still in use */ }
    await sleep(400); gone = fs.existsSync(root) ? 0 : gone + 1;
  }
});
const entry = config => app.resolveExternalMcpServers(config || base).find(e => e.id === SERVER);

test('the first turn has the tools while the component is still starting, and the call waits for it', async () => {
  behave({ delay: 900 });
  const began = Date.now(), turn = await app.collectBridgedToolsForTurn(base);
  assert.ok(Date.now() - began < 700, 'the turn itself does not wait longer than before');
  assert.deepEqual(names(turn), ALL, 'before: nothing of the component in the whole first turn');
  assert.deepEqual(turn.tools.find(t => t.function.name === ALL[0]).function, { name: ALL[0], description: 'What paper_read does.', parameters: TWO[0].inputSchema });
  assert.equal(turn.route[ALL[0]].kept, true);
  assert.equal(turn.route[ALL[0]].toolbox, 'paper');
  assert.equal(await app.keptToolArrives(turn.route, ALL[0], {}, base), null, 'the wait ends when the component is there');
  assert.ok(Date.now() - began >= 850);
  assert.equal(app.mcpClients.get(SERVER).tools.length, 2);
  await sleep(1100);
  const next = await app.collectBridgedToolsForTurn(base);
  assert.deepEqual(names(next), ALL);
  assert.equal(next.route[ALL[0]].kept, undefined, 'the next turn has the live list');
});

test('a search for tools and a helper get the same, although they wait longer', async () => {
  behave({ delay: 900 });
  assert.deepEqual(names(await app.collectBridgedTools(base)), ALL);
});

test('only names, descriptions and schemas are kept', async () => {
  const mark = { 'ruyi.hyperlink/tool': { role: 'info' } };   // what a component says about the level and the price of a tool
  behave({ tools: [tool('paper_read', { _meta: { ...mark, note: 'META-WORDS' }, annotations: { title: 'TITLE-WORDS' }, outputSchema: { type: 'object' } })] });
  const client = await app.getMcpClient(entry());
  await client.callTool('paper_read', { file: 'ARGUMENT-WORDS' });
  await sleep(100);
  const file = fs.readFileSync(STORE, 'utf8'), row = JSON.parse(file).lists[SERVER];
  assert.deepEqual(Object.keys(row).sort(), ['key', 'tools']);
  assert.deepEqual(row.tools, [{ name: 'paper_read', description: 'What paper_read does.', inputSchema: TWO[0].inputSchema, _meta: mark }]);
  for (const word of ['ARGUMENT-WORDS', 'RESULT-WORDS', 'META-WORDS', 'TITLE-WORDS', 'made-up-secret-value', 'PAPER_KEY', 'start.js']) assert.ok(!file.includes(word), word);
  assert.ok(app.isWriteProtectedDataPath(STORE), 'a model cannot write the list itself');
});

test('another version, registration or program does not get the old list', async t => {
  for (const [what, change] of Object.entries({
    version: () => register({ version: '1.0.1' }),
    variable: () => register({ run: { env: { PAPER_KEY: 'another-value' } } }),
    declaration: () => register({ readOnly: ['paper_read'] }),
    program: () => fs.writeFileSync(script, SOURCE + '\n// repaired\n'),
  })) await t.test(what, async () => {
    behave({ delay: 900 });   // the preparation above runs before each of these, too
    change();
    assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), []);
  });
});

test('a component that is switched off, or without its registration, offers nothing', async () => {
  behave({ delay: 900 });
  for (const toolbox of [{ autoDiscover: true, disabled: ['paper'] }, { autoDiscover: false, disabled: [] }]) {
    await restart();
    assert.deepEqual(names(await app.collectBridgedToolsForTurn({ ...base, toolbox })), []);
  }
  await restart();
  fs.rmSync(path.join(components, 'paper.json')); app.invalidateToolboxCache();
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), []);
});

test('switched off while the call waits: nothing is called', async () => {
  behave({ delay: 900 });
  const turn = await app.collectBridgedToolsForTurn(base), waiting = app.keptToolArrives(turn.route, ALL[0], {}, base);
  await sleep(50);
  const off = { ...base, toolbox: { autoDiscover: true, disabled: ['paper'] } };
  setConfig(off); app.invalidateMcpRuntime(SERVER);
  assert.equal((await waiting).ok, false);
  assert.deepEqual(calls(), []);
});

test('the list of the component that arrives replaces the kept one, and a tool that is gone is named', async () => {
  behave({ delay: 700, tools: [tool('paper_read'), tool('paper_scan')] });
  const turn = await app.collectBridgedToolsForTurn(base);
  assert.deepEqual(names(turn), ALL);
  const gone = await app.keptToolArrives(turn.route, ALL[1], {}, base);
  assert.equal(gone.ok, false);
  assert.equal(gone.code, 'tool-gone');
  assert.match(gone.error, /paper_status/);
  assert.match(gone.error, /paper_scan/, 'what there is now');
  assert.match(gone.error, /读纸/); assert.match(gone.error, /Read paper/);
  assert.equal(await app.keptToolArrives(turn.route, ALL[0], {}, base), null);
  // Through the general caller it is the same tool and the same answer.
  assert.equal((await app.keptToolArrives(turn.route, 'tool_invoke_exec', { name: ALL[1], arguments: {} }, base)).code, 'tool-gone');
  assert.deepEqual((await written()).lists[SERVER].tools.map(t => t.name), ['paper_read', 'paper_scan']);
  await sleep(1100);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), ['toolbox_paper__paper_read', 'toolbox_paper__paper_scan']);
});

test('also while another program never answers, the next turn has the new list', async () => {
  const hanging = path.join(program, 'hang.js'); fs.writeFileSync(hanging, 'setInterval(() => {}, 1000); process.stdin.resume();');
  const config = { ...base, externalMcpServers: [{ id: 'slow', label: 'slow', command: process.execPath, args: [hanging], enabled: true }] };
  setConfig(config);
  behave({ delay: 700, tools: [tool('paper_scan')] });
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), ALL);
  await sleep(1800);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), ['toolbox_paper__paper_scan'], 'one live tool counts more than two kept ones');
});

test('a component that cannot start: a plain answer, and the next turn does not offer it', async () => {
  behave({ delay: 400 });
  const turn = await app.collectBridgedToolsForTurn(base);
  assert.deepEqual(names(turn), ALL);
  await restart(); behave({ dies: true });
  const answer = await app.keptToolArrives(turn.route, ALL[0], {}, base);
  assert.equal(answer.ok, false);
  assert.equal(answer.code, 'component-not-started');
  assert.match(answer.error, /读纸/); assert.match(answer.error, /Read paper/);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), []);
  await sleep(1100);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), []);
});

test('stop ends the wait at once and leaves the component starting', async () => {
  behave({ delay: 1500 });
  const turn = await app.collectBridgedToolsForTurn(base), stop = new AbortController(), began = Date.now();
  setTimeout(() => stop.abort(), 50);
  const answer = await app.keptToolArrives(turn.route, ALL[0], {}, base, stop.signal);
  assert.ok(Date.now() - began < 700);
  assert.equal(answer.ok, false);
  assert.equal(answer.code, 'stopped');
  assert.ok(await app.mcpClientPending.get(SERVER), 'others may wait for it');
});

test('a kept tool has the level and the price of a live one', async () => {
  const hyperlink = { schema: 1, tools: { paper_start: { role: 'submit' }, paper_status: { role: 'status', id: 'id' } } };
  const list = paid => [tool('paper_start', paid && { _meta: { 'ruyi.hyperlink/tool': { role: 'submit', paid: true } } }), tool('get_paper', { _meta: { 'ruyi.hyperlink/tool': { role: 'submit' } } }), tool('paper_status')];
  const START = 'toolbox_paper__paper_start', route = toolName => ({ serverId: SERVER, toolName, toolbox: 'paper' }), ctx = { config: base, session: { id: 's', cwd: root } };
  const judged = () => [app.paidTool(START), app.paidTool(route('paper_start')), app.bridgedToolTier(route('paper_start'), base), app.bridgedToolTier(route('get_paper'), base)];
  const live = async paid => { await restart(); register({ hyperlink }); behave({ tools: list(paid) }); await app.getMcpClient(entry()); await sleep(100); };
  await live(true);
  assert.deepEqual(judged(), [true, true, 'exec', 'exec']);
  await restart(); behave({ delay: 900, tools: list(true) });
  assert.deepEqual(judged(), [true, true, 'exec', 'exec'], 'the same before the component is there: the question to the user is not lost');
  // It says only now that it costs money. Who allowed the call did not know that, so it does not go out.
  await live(false);
  await restart(); behave({ delay: 200, tools: list(true) });
  assert.equal(app.paidTool(START), false);
  const answer = await app.invokeAdaptiveMcpTool('exec', START, { file: 'a' }, ctx);
  assert.equal(answer.code, 'tool-costs-money'); assert.deepEqual(calls(), []);
  assert.equal(app.paidTool(START), true, 'the next call is judged with it');
  await restart(); await live(false); await restart(); behave({ delay: 900, tools: list(true) });
  assert.equal((await app.invokeAdaptiveMcpTool('exec', START, { file: 'a' }, ctx)).code, 'tool-costs-money', 'also when it arrives after the search for tools');
  assert.deepEqual(calls(), []);
});

test('a list that is too large, or a damaged file, is as if nothing had been kept', async () => {
  behave({ tools: [tool('paper_read', { description: 'x'.repeat(600 * 1024) })] });
  await app.getMcpClient(entry()); await sleep(150);
  assert.equal(JSON.parse(fs.readFileSync(STORE, 'utf8')).lists[SERVER], undefined);
  for (const text of ['{ broken', '[]', JSON.stringify({ schema: 1, lists: { [SERVER]: { key: 1, tools: 'x' } } })]) {
    await restart(); fs.writeFileSync(STORE, text); app.KeptToolLists.forget(); behave({ delay: 500 });
    assert.deepEqual(names(await app.collectBridgedToolsForTurn(base)), []);
  }
});

test('a connector of the user stays as it was', async () => {
  const config = { ...base, toolbox: { autoDiscover: false, disabled: [] }, externalMcpServers: [{ id: SERVER, label: 'mine', command: process.execPath, args: [script], cwd: program, env: { PAPER_KEY: 'made-up-secret-value' }, enabled: true }] };
  setConfig(config); behave({ delay: 500 });
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), []);
  const before = fs.readFileSync(STORE, 'utf8');
  assert.ok(await app.mcpClientPending.get(SERVER));
  await sleep(100);
  assert.equal(fs.readFileSync(STORE, 'utf8'), before, 'nothing of it is kept');
});
