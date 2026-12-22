'use strict';
// Answers that the real Motion Engine gave, read by the current host. `expected.json` was written by the last build in
// which HyperLink was one piece (04k before the split into core and modules), so this shows that a recorded answer still
// becomes the same receipt and the same reply, byte for byte. Only what depends on the folder of the test is replaced:
// run, identity and the digest that covers the run. A receipt is history on the disk of a user, so a difference here is
// a reason to stop, not to write the file again. New fields need a decision; then run with RUYI_HYPERLINK_RECORD=1.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const fixtures = path.join(__dirname, '../fixtures/hyperlink-recorded'), golden = path.join(fixtures, 'expected.json');
const answers = JSON.parse(fs.readFileSync(path.join(fixtures, 'engine-answers.json'), 'utf8'));
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-recorded-'));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project, path.join(engine, 'studio')]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const app = loadServerInternals(['RuyiHyperLink', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
after(async () => { await app.flushWorkbenchLogs(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

const sha = text => crypto.createHash('sha256').update(text).digest('hex');
let answer;
const id = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(e => e.id === id);
const client = { id, toolboxKimodo: true, tools: [{ name: 'kimodo_status' }], callTool: async () => JSON.parse(JSON.stringify({ ok: true, ...answer })) };
app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
const ctx = { session: { id: 'recorded', cwd: project, mcpServers: [id] }, config, workingDir: project, canPoll: () => true };
const plain = (value, receipt) => JSON.stringify(value, (key, x) => ['created', 'updated', 'verifiedAt'].includes(key) ? 'TIME' : x)
  .replaceAll(receipt.run, 'RUN').replaceAll(receipt.identity, 'IDENTITY').replaceAll(receipt.digest || '\0', 'DIGEST');

async function read() {
  const out = {};
  for (answer of answers) {
    const reply = await app.RuyiHyperLink.call(client, { serverId: id, toolName: 'kimodo_status' }, { id: answer.id, ...(answer.scope ? { scope: answer.scope } : {}) }, ctx);
    const [folder] = fs.readdirSync(path.join(data, 'hyperlink')), text = fs.readFileSync(path.join(data, 'hyperlink', folder, reply.rlink.run + '.json'), 'utf8'), receipt = JSON.parse(text);
    if (receipt.digest) assert.equal(receipt.digest, sha(JSON.stringify(receipt.artifacts)), answer.id);
    const shown = await app.RuyiHyperLink.inspect({ action: 'inspect', run: receipt.run }, ctx, config);
    // The text on the disk, not the parsed value: the order of the fields is part of it.
    out[(answer.rlink?.operation || answer.state) + ' ' + answer.id] = { receipt: plain(receipt, receipt), reply: plain(reply, receipt), shown: plain(shown, receipt) };
    assert.equal(JSON.stringify(receipt), text);
  }
  return out;
}

test('recorded answers of the engine become the same receipts and replies as before the split', async () => {
  const now = await read();
  if (process.env.RUYI_HYPERLINK_RECORD === '1') { fs.writeFileSync(golden, JSON.stringify(now, null, 1) + '\n'); return; }
  const before = JSON.parse(fs.readFileSync(golden, 'utf8'));
  assert.deepEqual(Object.keys(now), Object.keys(before));
  assert.ok(Object.keys(now).length >= 25);
  for (const [name, parts] of Object.entries(before)) for (const [part, text] of Object.entries(parts)) assert.equal(now[name][part], text, name + ' ' + part);
});
