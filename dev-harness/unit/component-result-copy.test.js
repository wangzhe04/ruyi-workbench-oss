'use strict';
// A result that an installed component delivered to this project may be copied out of the component's folder, and nothing
// else may happen there: a searchable PDF is of no use where nobody finds it. The record of the project names the one file.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-result-copy-')));
const [data, components, projects, studio] = ['data', 'components', 'projects', 'studio'].map(name => { const dir = path.join(root, name); fs.mkdirSync(dir); return dir; });
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', permissionMode: 'default', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false,
  providers: [{ id: 'far', baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm' }], activeProvider: 'far' };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['RuyiHyperLink', 'toolCall', 'guardFileToolPath', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'createSession', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex'), pdf = Buffer.from('%PDF-1.7 the searchable copy');
function register(on = true) {
  if (on) fs.writeFileSync(path.join(components, 'scans.json'), JSON.stringify({ schema: 1, id: 'scans', kind: 'mcp', name: 'Scans', version: '1', run: { cwd: root, command: process.execPath, args: ['--version'] },
    hyperlink: { schema: 1, studio, files: { roots: ['jobs'], master: ['document.pdf'] }, tools: { scan_read: { role: 'submit' }, scan_status: { role: 'status' }, scan_cancel: { role: 'cancel' } } } }));
  else fs.rmSync(path.join(components, 'scans.json'));
  app.invalidateToolboxCache();
}
let count = 0;
async function thread() { const cwd = path.join(projects, 'p' + ++count); fs.mkdirSync(cwd); const session = await app.createSession({ title: 't', cwd }); return { session, sessionId: session.id, turnSeq: 1, config, workingDir: cwd, canPoll: () => true }; }
// The component answers; the workbench writes the record of the project, as in every real thread.
const ask = (ctx, toolName, args) => app.RuyiHyperLink.call(app.mcpClients.get('toolbox-scans'), { serverId: 'toolbox-scans', toolName }, args, ctx);
async function deliver(ctx, { state = 'done', change = () => ({}), submit = true } = {}) {
  const id = crypto.randomBytes(16).toString('hex'), folder = path.join(studio, 'jobs', id, 'text'), file = path.join(folder, 'searchable.pdf'); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, pdf); fs.writeFileSync(path.join(folder, 'text.json'), '{"words":"not in the record"}'); fs.writeFileSync(path.join(studio, 'jobs', id, 'job.json'), '{"path":"D:/private.pdf"}');
  const artifact = { role: 'copy', type: 'document.pdf', path: `jobs/${id}/text/searchable.pdf`, bytes: pdf.length, sha256: sha(pdf), ...change(id, file) };
  const answer = { ok: true, id, state, rlink: { schema: 'ruyi.hyperlink.v1', profile: 'scans', artifacts: [artifact], checks: [{ name: 'artifact_integrity', status: 'passed' }] } };
  if (state !== 'done') delete answer.rlink;
  app.mcpClients.set('toolbox-scans', { id: 'toolbox-scans', tools: ['scan_read', 'scan_status', 'scan_cancel'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })), callTool: async name => structuredClone(name === 'scan_read' ? { ok: true, id, state: 'running' } : answer) });
  app.mcpClientFingerprints.set('toolbox-scans', app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === 'toolbox-scans')));
  if (submit) await ask(ctx, 'scan_read', { rlinkWait: 0 });
  await ask(ctx, 'scan_status', { id });
  return { id, folder, file };
}
beforeEach(() => { app.mcpClients.clear(); app.mcpClientFingerprints.clear(); register(); });
const copy = (ctx, from, to = 'contract.pdf', more = {}) => app.toolCall('file_copy', { from, to: path.isAbsolute(to) ? to : path.join(ctx.workingDir, to), ...more }, ctx);
const refused = async (ctx, from, why) => { const r = await copy(ctx, from, 'x' + Math.random()); assert.equal(r.ok, false, why); assert.equal(r.code, 'not-allowed', why + ' ' + JSON.stringify(r)); assert.deepEqual(fs.readdirSync(ctx.workingDir), [], why); };

test('a delivered file is copied into the project, whole, and stays where it was', async () => {
  const ctx = await thread(), { file } = await deliver(ctx), r = await copy(ctx, file);
  assert.equal(r.ok, true, JSON.stringify(r)); assert.deepEqual(fs.readFileSync(path.join(ctx.workingDir, 'contract.pdf')), pdf); assert.ok(fs.existsSync(file));
  assert.equal((await copy(ctx, file)).ok, false, 'nothing is overwritten unasked'); assert.equal((await copy(ctx, file, 'contract.pdf', { overwrite: true })).ok, true);
});
test('the target is judged as ever', async () => {
  const ctx = await thread(), { file } = await deliver(ctx), outside = path.join(root, 'elsewhere.pdf');
  assert.equal((await copy(ctx, file, outside)).code, 'not-allowed'); assert.equal((await copy(ctx, file, path.join(studio, 'jobs', 'new.pdf'))).code, 'not-allowed'); assert.ok(!fs.existsSync(outside));
});
test('copying is all: reading, listing, searching, moving, deleting and writing stay forbidden', async () => {
  const ctx = await thread(), { file, folder } = await deliver(ctx);
  for (const [tool, args] of [['file_read', { path: file }], ['file_list', { root: folder }], ['file_search', { root: folder, pattern: 'PDF' }], ['glob', { root: folder, pattern: '*' }], ['file_move', { from: file, to: path.join(ctx.workingDir, 'a.pdf') }],
    ['file_delete', { path: file }], ['file_write', { path: file, content: 'x' }], ['archive_zip', { paths: [file], dest: path.join(ctx.workingDir, 'a.zip') }]]) {
    const r = await app.toolCall(tool, args, ctx); assert.equal(r.ok, false, tool); assert.equal(r.code, 'not-allowed', tool + ' ' + JSON.stringify(r).slice(0, 200));
  }
  assert.deepEqual(fs.readFileSync(file), pdf); assert.equal((await copy(ctx, folder, 'all', { recursive: true })).ok, false, 'a folder is not a file of the record');
});
test('other files of the job are not in the record', async () => {
  const ctx = await thread(), { id, folder } = await deliver(ctx);
  fs.writeFileSync(path.join(folder, 'same.pdf'), pdf); await refused(ctx, path.join(folder, 'same.pdf'), 'the same bytes under another name');
  await refused(ctx, path.join(folder, 'text.json'), 'a file beside it'); await refused(ctx, path.join(studio, 'jobs', id, 'job.json'), 'the request');
});
test('a file of another project', async () => {
  const mine = await thread(), other = await thread(), { file } = await deliver(other);
  await refused(mine, file, 'no record here'); assert.equal((await copy(other, file)).ok, true);
  // Whoever knows the id can ask how the job goes, and the answer leaves a record. It opens nothing.
  const { id, file: second } = await deliver(other);
  for (const more of [{}, { restricted: true }]) { const asking = { ...await thread(), ...more }; assert.equal((await ask(asking, 'scan_status', { id })).state, 'done'); await refused(asking, second, 'only asked for ' + JSON.stringify(more)); }
  assert.equal((await copy(other, second, 'second.pdf')).ok, true);
});
test('a file that was changed after the delivery, with the same size or another', async () => {
  for (const [why, bytes] of [['same size', Buffer.from(pdf.toString().replace('copy', 'COPY'))], ['longer', Buffer.concat([pdf, Buffer.from('!')])]]) { const ctx = await thread(), { file } = await deliver(ctx); fs.writeFileSync(file, bytes); await refused(ctx, file, why); }
});
test('a file that is exchanged while it is copied is not put into place', async () => {
  const ctx = await thread(), { file } = await deliver(ctx), real = fs.promises.copyFile;
  fs.promises.copyFile = async (from, to, ...more) => { if (from === file) fs.writeFileSync(file, 'something else'); return real(from, to, ...more); };
  try { assert.equal((await copy(ctx, file)).ok, false); } finally { fs.promises.copyFile = real; }
  assert.deepEqual(fs.readdirSync(ctx.workingDir), []);
});
test('links that lead somewhere else', async () => {
  const secret = path.join(root, 'secret'); fs.mkdirSync(secret, { recursive: true }); fs.writeFileSync(path.join(secret, 'searchable.pdf'), pdf);
  let ctx = await thread(), { folder, file } = await deliver(ctx); fs.renameSync(folder, folder + '-was'); fs.symlinkSync(secret, folder, 'junction');
  await refused(ctx, file, 'the folder of the job is a link, the file behind it has the right bytes');
  ctx = await thread(); ({ file } = await deliver(ctx)); fs.rmSync(file); fs.linkSync(path.join(secret, 'searchable.pdf'), file);
  await refused(ctx, file, 'a second name of a file elsewhere');
});
test('a record without a digest or without a size proves nothing', async () => {
  for (const missing of ['sha256', 'bytes']) { const ctx = await thread(), { file } = await deliver(ctx, { change: () => ({ [missing]: undefined }) }); await refused(ctx, file, missing); }
});
test('a job that was not delivered', async () => {
  for (const state of ['running', 'failed', 'cancelled']) { const ctx = await thread(), { file } = await deliver(ctx, { state }); await refused(ctx, file, state); }
});
test('several files in one call, and a component under privacy protection', async () => {
  const ctx = await thread(), { file } = await deliver(ctx), r = await app.toolCall('file_copy', { items: [{ from: file, to: path.join(ctx.workingDir, 'a.pdf') }] }, ctx);
  assert.equal(r.ok, false); assert.deepEqual(fs.readdirSync(ctx.workingDir), []);
  for (const more of [{ privacyModeV1: 'strict' }, { workDataEncryptionV1: true }]) assert.equal(await app.RuyiHyperLink.deliveredFile(file, ctx, { ...config, ...more }), '', JSON.stringify(more));
  assert.equal(await app.RuyiHyperLink.deliveredFile(file, ctx, config), sha(pdf));
});
test('a component that is switched off or no longer installed', async () => {
  const ctx = await thread(), { file } = await deliver(ctx);
  await refused({ ...ctx, config: { ...config, toolbox: { autoDiscover: true, disabled: ['scans'] } } }, file, 'switched off'); register(false); await refused(ctx, file, 'gone');
});
test('only the copy asks for this: every other caller of the guard is told no', async () => {
  const ctx = await thread(), { file } = await deliver(ctx);
  assert.equal((await app.guardFileToolPath(file, ctx, { tool: 'file_copy', write: false })).ok, false); assert.equal((await app.guardFileToolPath(file, ctx, { tool: 'file_copy', write: true, delivered: true })).ok, false);
  const yes = await app.guardFileToolPath(file, ctx, { tool: 'file_copy', write: false, delivered: true }); assert.deepEqual([yes.ok, yes.sha256], [true, sha(pdf)]);
});
