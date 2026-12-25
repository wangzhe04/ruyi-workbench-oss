'use strict';
// The ten tools that walk a folder start the same way: resolve the root, pass the read gate, check that it is a folder.
// Ten copies of those lines became one (3.5 删4). The answers below were recorded from the copies before the merge.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-root-')));
const home = path.join(root, 'home'), ws = path.join(root, 'ws'), outside = path.join(root, 'outside');
for (const dir of [home, ws, path.join(ws, 'src'), outside]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(ws, 'CLAUDE.md'), '# Notes\nfindme in the notes\n');
fs.writeFileSync(path.join(ws, 'src', 'a.js'), 'function findme() { return 1; }\n');
fs.writeFileSync(path.join(ws, 'package.json'), '{"name":"x","dependencies":{"left-pad":"1.0.0"}}\n');
fs.writeFileSync(path.join(outside, 'secret.js'), 'const findme = 2;\n');
// A document takes its own way through file_search. Without one in the folder that way is not run at all.
fs.writeFileSync(path.join(ws, 'report.docx'), 'not really a Word file\n');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['toolCall', 'flushWorkbenchLogs'], { withEval: true });
app.__eval('_rgProbe = null');   // the scan of the workbench itself, on every computer
after(async () => { await app.flushWorkbenchLogs().catch(() => {});   // no data folder was set up: there is no log to keep
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const TOOLS = { file_list: {}, file_search: { pattern: 'findme' }, glob: { pattern: '**/*.js' }, project_snapshot: {}, dependency_inventory: {}, code_review_scan: {},
  frontend_audit: {}, claude_md_audit: {}, docs_search: { query: 'findme' }, codebase_symbol_search: { symbol: 'findme' } };
const config = { permissionMode: 'default', defaultWorkspace: ws, recentWorkspaces: [], workspaces: [] };
const local = { session: { cwd: ws }, config };
// A model that does not run on this computer may not read outside the working folder.
const remote = { session: { cwd: ws }, config: { ...config, activeProvider: 'far', providers: [{ id: 'far', type: 'openai-compat', baseUrl: 'https://api.example.com/v1' }] } };

test('a root that is missing, a file, or outside the folder is answered as before, by all ten', async () => {
  const gone = path.join(ws, 'nowhere'), file = path.join(ws, 'CLAUDE.md');
  for (const [tool, args] of Object.entries(TOOLS)) {
    assert.deepEqual(await app.toolCall(tool, { ...args, root: gone }, local), { ok: false, code: 'not_found', error: `目录不存在: ${gone}`, hint: '确认 root 拼写(相对路径接在当前工作目录下),或省略 root 使用当前工作目录。', root: gone }, tool);
    assert.deepEqual(await app.toolCall(tool, { ...args, root: file }, local), { ok: false, code: 'not_a_directory', error: `root 是一个文件,不是目录: ${file}`, hint: '读单个文件用 file_read;要在它所在的目录里找,把 root 设成那个目录(可配 glob 只看这个文件)。', root: file }, tool);
    // The gate comes before the look at the disk: outside the folder a missing path and a real one are told apart by nothing.
    for (const target of [outside, path.join(outside, 'nowhere')]) {
      const refused = await app.toolCall(tool, { ...args, root: target }, remote);
      assert.deepEqual(Object.keys(refused), ['ok', 'error', 'code', 'root'], tool);
      assert.deepEqual([refused.ok, refused.code, refused.root], [false, 'not-allowed', target], tool);
    }
  }
});

test('a good root is walked: the answer finds what is in it, with and without a root argument', async () => {
  const FOUND = { file_list: 'a.js', file_search: 'findme', glob: 'a.js', project_snapshot: 'a.js', dependency_inventory: 'left-pad', code_review_scan: '"ok":true',
    frontend_audit: '"ok":true', claude_md_audit: 'CLAUDE.md', docs_search: 'findme', codebase_symbol_search: 'a.js' };
  for (const [tool, args] of Object.entries(TOOLS)) for (const extra of [{ root: ws }, {}]) {
    const answer = await app.toolCall(tool, { ...args, ...extra }, local);
    assert.equal(answer.ok, true, tool);
    assert.ok(JSON.stringify(answer).includes(FOUND[tool]), `${tool}: ${JSON.stringify(answer).slice(0, 300)}`);
  }
});

test('a document in the folder does not cost file_search its hits', async () => {
  for (const ctx of [local, remote]) {
    const answer = await app.toolCall('file_search', { pattern: 'findme' }, ctx);
    assert.equal(answer.ok, true, JSON.stringify(answer).slice(0, 300));
    assert.ok(JSON.stringify(answer.matches).includes('a.js'), 'the hits in plain files are there');
    assert.ok(JSON.stringify(answer).includes('report.docx'), 'and the document is named: ' + JSON.stringify(answer).slice(0, 600));
  }
});
