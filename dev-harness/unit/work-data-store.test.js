'use strict';
// The module that reads and writes whole files of the user (01p), with the real atomic writer: exact bytes, what counts as damaged, and that the old
// switch cannot be set over the settings.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-wdstore-home-')); process.env.RUYI_HOME = HOME_DIR; process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME_DIR; process.on('exit', () => fs.rmSync(HOME_DIR, { recursive: true, force: true }));
const { store, atomicWriteJson } = require('../lib/work-data-chunks-fixture').loadWorkDataChunks(), { functionBlock } = require('../lib/source-slice');
const same = (actual, expected, message) => assert.equal(JSON.stringify(actual), JSON.stringify(expected), message);   // objects of a vm have other prototypes
const prepare = value => { if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('shape'), { code: 'session_scratchpad.shape' }); return { schema: 1, updatedAt: String(value.updatedAt || ''), entries: Array.isArray(value.entries) ? value.entries : [] }; };
const fallback = () => ({ schema: 1, updatedAt: '', entries: [] }), SAMPLE = { schema: 1, updatedAt: '2026-10-22T00:00:00.000Z', entries: [{ key: 'a', text: '中文草稿 🙂', at: '2026-10-22T00:00:00.000Z' }] };
let made = 0;
function record() { const file = path.join(HOME_DIR, 'folder ' + ++made, 'record.json'), damaged = []; return { file, damaged, store: store.create({ file: () => file, writeJson: atomicWriteJson, prepare, defaultValue: fallback, onCorrupt: error => damaged.push(String(error && error.code || error)) }) }; }

test('a new file makes its folder, has exactly the pretty JSON of the ordinary writer, and is read as it was written', async () => {
  const f = record(); same(await f.store.read(), fallback(), 'no file: the default'); assert.equal(fs.existsSync(path.dirname(f.file)), false, 'and looking makes none');
  await f.store.write(SAMPLE); const reference = path.join(path.dirname(f.file), 'reference.json'); await atomicWriteJson(reference, prepare(SAMPLE));
  assert.equal(await fsp.readFile(f.file, 'utf8'), await fsp.readFile(reference, 'utf8')); same(await f.store.read(), prepare(SAMPLE));
});
test('a damaged file is the default and told once; one from Notepad is not damaged', async () => {
  const f = record(); await f.store.write(SAMPLE); await fsp.writeFile(f.file, '{ not json'); same(await f.store.read(), fallback()); assert.equal(f.damaged.length, 1); assert.match(f.damaged[0], /^SyntaxError/);
  await fsp.writeFile(f.file, '[1,2,3]'); same(await f.store.read(), fallback()); assert.equal(f.damaged.length, 1, 'once for each store');
  await fsp.writeFile(f.file, '\uFEFF' + JSON.stringify(SAMPLE)); same(await f.store.read(), prepare(SAMPLE));
});
test('the old switch cannot be set over the settings: every value is refused before anything is looked at', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/06k-config-patch.js'), 'utf8'); let mutations = 0;
  const patch = vm.runInNewContext(functionBlock(source, 'applyConfigPatch') + '\napplyConfigPatch', { mutateConfig: () => { mutations++; throw Error('must not mutate'); } }), real = require('../lib/server-internals').loadServerInternals(['applyConfigPatch']).applyConfigPatch;
  for (const value of [true, false, null, 0, 1, 'false', {}, [], undefined]) for (const set of [patch, real]) await assert.rejects(() => set({ workDataEncryptionV1: value, theme: 'light' }), error => error.code === 'work_data.encryption_requires_setup' && error.apiCode === error.code && error.statusCode === 409);
  assert.equal(mutations, 0); await real({ theme: 'dark' }); assert.equal(fs.existsSync(path.join(HOME_DIR, 'work-data-key-v1.json')), false);
});
