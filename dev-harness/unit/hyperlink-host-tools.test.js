'use strict';
// How the workbench and an engine recognise each other: the workbench says in tools/list that it is a host, tools that are only
// for the host stay apart from the tools of everybody, and _meta travels with a call. The lists of the engines 2.1 and 2.2 are
// fixtures (names, _meta and arguments only): with them nothing that a model sees may change by one byte.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-host-'));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
delete process.env.RUYI_MOTION_PREFLIGHT;
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'getMcpClient', 'invalidateMcpRuntime', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'buildBridgedCatalog', 'cachedMcpTools', 'flushWorkbenchLogs']);

// An engine on stdio. As the released engines do, it answers tools/list without looking at the request. With `next` it also lists
// motion_brief, but only to a caller that says it is a host. With `always` it does not keep to that and lists it to everybody.
const script = path.join(root, 'engine.js');
fs.writeFileSync(script, `'use strict';
const fs = require('node:fs');
const [log, listFile, next] = process.argv.slice(2);
const brief = { name: 'motion_brief', inputSchema: { type: 'object', properties: {} },
  _meta: { 'ruyi.hyperlink/tool': { role: 'query' }, 'ruyi.hyperlink/preflight': { protocols: [1], kinds: ['single'] } } };
let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  const lines = (rest + chunk).split('\\n'); rest = lines.pop();
  for (const line of lines) {
    const request = JSON.parse(line);
    if (request.id === undefined) continue;
    fs.appendFileSync(log, line + '\\n');
    const { method, params } = request;
    let result = { ok: true };
    if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } };
    if (method === 'tools/list') {
      const tools = JSON.parse(fs.readFileSync(listFile, 'utf8')).tools;
      result = { tools: next === 'always' || (next && params._meta?.['ruyi.hyperlink/host']) ? [...tools, brief] : tools };
    }
    if (method === 'tools/call') result = { content: [{ type: 'text', text: '{"ok":true}' }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\\n');
  }
});
`);
const fixture = version => path.join(__dirname, '..', 'fixtures', 'hyperlink-tool-lists', 'engine-' + version + '.json');
let runs = 0;
function component(version, next) {
  const log = path.join(root, 'requests-' + ++runs + '.jsonl');
  app.invalidateMcpRuntime('toolbox-kimodo');
  fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.2.0',
    run: { cwd: engine, command: process.execPath, args: [script, log, fixture(version), ...(next ? [String(next)] : [])] } }));
  app.invalidateToolboxCache();
  const entry = app.resolveExternalMcpServers(config).find(e => e.id === 'toolbox-kimodo');
  return { entry, sent: method => fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.method === method) };
}
const catalog = (entry, list) => JSON.stringify(app.buildBridgedCatalog([entry], [{ entry, list }]));
const names = list => list.map(t => t.name);
// The engines run with their folder inside the temporary one: it can only be removed once they have ended.
const ended = [];
async function connect(entry) {
  const client = await app.getMcpClient(entry), child = client.child;
  ended.push(new Promise(done => child.once('exit', done)));
  return client;
}
after(async () => {
  app.invalidateMcpRuntime('toolbox-kimodo'); app.invalidateMcpRuntime('mine');
  await Promise.all(ended);
  await app.flushWorkbenchLogs();
  if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const HOST = { 'ruyi.hyperlink/host': { preflight: [1] } };

for (const version of ['2.1', '2.2']) test('engine ' + version + ': the model gets the same tool list as before, byte for byte', async () => {
  const { entry, sent } = component(version);
  const client = await connect(entry), raw = JSON.parse(fs.readFileSync(fixture(version), 'utf8')).tools;
  assert.equal(JSON.stringify(client.listTools()), JSON.stringify(raw));
  assert.equal(catalog(entry, client.listTools()), catalog(entry, raw));
  assert.deepEqual(client.hostTools, []);
  assert.deepEqual(sent('tools/list').map(r => r.params), [{ _meta: HOST }]);
});

test('a tool that is only for the host is kept apart while the list is read', async () => {
  const { entry, sent } = component('2.2', true);
  const client = await connect(entry), raw = JSON.parse(fs.readFileSync(fixture('2.2'), 'utf8')).tools;
  assert.deepEqual(names(client.hostTools), ['motion_brief']);
  assert.equal(JSON.stringify(client.listTools()), JSON.stringify(raw));
  // Reading again says it again.
  await client.refreshTools(8000);
  assert.deepEqual(sent('tools/list').map(r => r.params), [{ _meta: HOST }, { _meta: HOST }]);
  assert.deepEqual([names(client.tools).includes('motion_brief'), names(client.hostTools)], [false, ['motion_brief']]);
  // Nobody who reads the tools of the connection sees it: the model's list, the steward's inventory, the schema lookup.
  assert.equal(catalog(entry, client.listTools()), catalog(entry, raw));
  assert.equal(names(app.cachedMcpTools(entry)).includes('motion_brief'), false);
  const ctx = { session: { id: 's', cwd: project }, config, workingDir: project, canPoll: () => true };
  const asked = await app.RuyiHyperLink.call(client, { serverId: client.id, toolName: 'kimodo_info' }, { schemaTool: 'motion_brief' }, ctx);
  assert.deepEqual([asked.ok, asked.inputSchema], [false, undefined]);
});

test('_meta goes along with a call, and a call without it is sent as before', async () => {
  const { entry, sent } = component('2.2', true);
  const client = await connect(entry), meta = { 'ruyi.hyperlink/job': { request: 'ab'.repeat(32) } };
  assert.equal((await client.callTool('kimodo_status', { id: 'x' })).ok, true);
  assert.equal((await client.callTool('motion_brief', { protocol: 1 }, undefined, { meta })).ok, true);
  assert.deepEqual(sent('tools/call').map(r => r.params), [{ name: 'kimodo_status', arguments: { id: 'x' } },
    { name: 'motion_brief', arguments: { protocol: 1 }, _meta: meta }]);
});

test('RUYI_MOTION_PREFLIGHT=workbench: the workbench says nothing and the engine shows nothing', async () => {
  process.env.RUYI_MOTION_PREFLIGHT = 'workbench';
  try {
    const { entry, sent } = component('2.2', true);
    const client = await connect(entry);
    assert.deepEqual([client.hostTools, names(client.tools).includes('motion_brief')], [[], false]);
    assert.deepEqual(sent('tools/list').map(r => r.params), [{}]);
  } finally { delete process.env.RUYI_MOTION_PREFLIGHT; }
});

test('a marked tool stays out of the model\'s list also when the workbench has said nothing', async () => {
  const raw = JSON.parse(fs.readFileSync(fixture('2.2'), 'utf8')).tools;
  for (const [name, value] of [['RUYI_MOTION_PREFLIGHT', 'workbench'], ['RUYI_HYPERLINK', '0']]) {
    const before = process.env[name];
    process.env[name] = value;
    try {
      const { entry, sent } = component('2.2', 'always');
      const client = await connect(entry);
      assert.deepEqual(sent('tools/list').map(r => r.params), [{}], name);
      // Nobody has been asked for it, so the workbench does not take it up either: M4 keeps to the old preflight.
      assert.deepEqual([names(client.tools).includes('motion_brief'), client.hostTools], [false, []], name);
      assert.equal(catalog(entry, client.listTools()), catalog(entry, raw), name);
    } finally { if (before === undefined) delete process.env[name]; else process.env[name] = before; }
  }
});

test('a connector that is not a component of the toolbox is asked exactly as before', async () => {
  const log = path.join(root, 'mine.jsonl'), list = path.join(root, 'mine.json');
  // It may mark a tool however it likes: the workbench did not declare itself to it, so nothing is set apart.
  fs.writeFileSync(list, JSON.stringify({ tools: [{ name: 'odd', inputSchema: { type: 'object' }, _meta: { 'ruyi.hyperlink/preflight': {} } }] }));
  const client = await connect({ id: 'mine', command: process.execPath, args: [script, log, list, 'next'] });
  assert.deepEqual([names(client.tools), client.hostTools], [['odd'], []]);
  const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse).filter(r => r.method === 'tools/list');
  assert.deepEqual(rows.map(r => r.params), [{}]);
});
