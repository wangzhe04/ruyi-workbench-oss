'use strict';
// file_search asks once per folder whether files are private to Ruyi (03 withoutSensitivePaths), and not at all where nothing of Ruyi can lie
// (mayHoldSensitiveData). The answer must be the one of isSensitiveDataPath for every single file: it is compared here on many paths.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sensitive-'))), home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true });
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const app = require('../lib/server-internals').loadServerInternals(['isSensitiveDataPath', 'mayHoldSensitiveData', 'withoutSensitivePaths', 'DataBackupHooks']);

const former = path.join(root, 'old data'), kept = path.join(root, 'elsewhere', 'old data-components-old-2026-10-01');
const folders = [home, root, data, data + '-components', path.join(data + '-components', 'voice', 'p1'), former, former + '-components', kept, path.join(kept, 'x'), path.dirname(kept), path.join(home, 'project'), path.join(home, 'project', 'src'),
  path.join(home, '.ruyi-work-data-rehearsal-1'), path.join(home, '.ruyi-work-data-rehearsal-1', 'sessions'), path.join(home, '.ruyi-workbench-2'), path.join(home, 'x.ruyi-workbench'), path.parse(root).root,
  ...['sessions', 'sessions/s1', 'uploads', 'uploads/a', 'checkpoints/s1', 'logs', 'memory/x', '.work-data', '.work-data/generations', '.work-data/generations/g1', '.work-data/generations/g1/uploads', 'generated', 'privacy-scopes', 'mcp'].flatMap(dir => [path.join(data, dir), path.join(former, dir)])];
const names = ['a.docx', 'b.md', 'config.json', 'config.json.prev', 'config.json.bak-providers-1', 'CONFIG.JSON', 'runtime.json', 'engine-transcripts.json', 'credential-vault-v1.json', 'external-bot-credentials.json', 'work-data-key-v1.json', '.work-data-key-rewrap-0123456789abcdef01234567.tmp',
  '.ruyi-work-data-rehearsal-1', '.ruyi-work-data-rehearsal-notes.txt', 'active-v1.json', 'state-v1.json', 'sessions'];

test('file by file and folder by folder give the same answer, for every root', async () => {
  Object.assign(app.DataBackupHooks, { guardRoots: () => [former], guardFolders: () => [kept] });
  const rows = folders.flatMap(dir => names.map(name => ({ path: path.join(dir, name) }))), open = rows.filter(row => !app.isSensitiveDataPath(row.path));
  assert.ok(open.length > 200 && rows.length - open.length > 200, `${open.length} of ${rows.length}`);
  for (const start of folders) {
    const below = list => list.filter(row => !path.relative(start, row.path).startsWith('..') && !path.isAbsolute(path.relative(start, row.path))).map(row => row.path);
    assert.deepEqual((await app.withoutSensitivePaths(below(rows).map(file => ({ path: file })), start)).map(row => row.path), below(open), start);
  }
});

test('an ordinary folder is not asked file by file', () => {
  for (const [dir, may] of [[path.join(home, 'project'), false], [path.join(root, 'elsewhere2'), false], [home, true], [root, true], [path.join(data, 'uploads'), true], [data + '-components', true], [kept, true], [path.join(home, '.ruyi-work-data-rehearsal-1'), true]]) assert.equal(app.mayHoldSensitiveData(dir), may, dir);
});
