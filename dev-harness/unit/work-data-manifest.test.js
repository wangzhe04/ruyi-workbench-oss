'use strict';
// The list .work-data/active-v1.json says which generation of the data folder is in use. 3.1 wrote it, for plain data as well; the program only reads
// it. Whatever is wrong with it, the answer is an error and never "there is none": that would open the old folder.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), vm = require('node:vm');
const source = require('node:fs').readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/01v-work-data-manifest.js'), 'utf8');
const load = (io = fs) => vm.runInNewContext(source + '\nWorkDataManifest;', { Buffer, process, require: name => name === 'node:fs/promises' ? io : require(name) });
const manifests = load(), code = suffix => error => error.code === 'work_data_manifest.' + suffix, directories = [];
test.after(async () => { for (const dir of directories) { assert.ok(path.basename(dir).startsWith('ruyi-manifest-unit-')); await fs.rm(dir, { recursive: true, force: true }); } });
const ID = 'a'.repeat(48), listed = more => ({ schema: 1, generation: 3, id: ID, mode: 'plain', activeRoot: 'generations/' + ID, ...more });
async function fixture({ list } = {}) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'ruyi-manifest-unit-')); directories.push(base);
  const f = { base, control: path.join(base, '.work-data'), root: path.join(base, '.work-data', 'generations', ID), active: path.join(base, '.work-data', 'active-v1.json'), read: (io = fs) => (io === fs ? manifests : load(io)).create({ base }).readActive() };
  if (list) { await fs.mkdir(f.root, { recursive: true }); f.raw = JSON.stringify(list) + '\n'; await fs.writeFile(f.active, f.raw); } return f;
}
const instead = changed => new Proxy(fs, { get: (target, key) => changed[key] || target[key] });

test('no list: the folder itself, plain, and nothing is made', async () => {
  const f = await fixture(), found = await f.read(); assert.equal(found.root, f.base); assert.equal(found.generation, 0); assert.equal(found.mode, 'plain'); assert.equal(found.id, null); assert.equal(found.proof.raw, null);
  assert.ok(Object.isFrozen(found) && Object.isFrozen(found.proof)); assert.deepEqual(await fs.readdir(f.base), []);
});
test('a list: its generation, with the exact bytes as proof; an encrypted one is told as such', async () => {
  for (const mode of ['plain', 'encrypted']) { const f = await fixture({ list: listed({ mode }) }), found = await f.read(); assert.equal(found.root, f.root); assert.equal(found.generation, 3); assert.equal(found.id, ID); assert.equal(found.mode, mode); assert.equal(found.proof.raw, f.raw); assert.match(found.proof.sha256, /^[a-f0-9]{64}$/); }
});
test('a damaged, unknown, oversized or escaping list is an error and keeps its bytes', async () => {
  const f = await fixture({ list: listed() }), say = more => JSON.stringify(listed(more));
  for (const value of ['', 'null', '[]', '{', say({ schema: 2 }), say({ generation: 0 }), say({ generation: 1.5 }), say({ mode: 'off' }), say({ activeRoot: '../escape' }), say({ id: '../escape' }), say({ id: [ID] }), say({ extra: true }), 'x'.repeat(4097), Buffer.from([255, 123])]) {
    await fs.writeFile(f.active, value); await assert.rejects(f.read(), code('invalid')); assert.deepEqual(await fs.readFile(f.active), Buffer.from(value));
  }
  await fs.rm(f.active); await fs.mkdir(f.active); await assert.rejects(f.read(), code('invalid'), 'a folder of this name');
});
test('a generation that is gone or is no folder is an error', async () => {
  const f = await fixture({ list: listed() }); await fs.rmdir(f.root); await assert.rejects(f.read(), code('directory_unavailable')); await fs.writeFile(f.root, 'not a directory'); await assert.rejects(f.read(), code('directory_invalid'));
  const g = await fixture(); await fs.writeFile(g.control, 'not a directory'); await assert.rejects(g.read(), code('directory_invalid'));
});
test('a list that cannot be read now is an error, also when it disappears between the look and the opening', async () => {
  const f = await fixture({ list: listed() }), refuse = (name, reason) => async (value, ...rest) => { if (value === f.active) throw Object.assign(Error(reason), { code: reason }); return fs[name](value, ...rest); };
  await assert.rejects(f.read(instead({ lstat: refuse('lstat', 'EACCES') })), code('read_unavailable')); await assert.rejects(f.read(instead({ open: refuse('open', 'ENOENT') })), code('read_unavailable'));
});
test('links and junctions anywhere on the way are an error, and a linked list is not opened', async () => {
  const f = await fixture({ list: listed() }), outside = await fixture(); let opened = 0;
  const linked = async value => { const stat = await fs.lstat(value); return value === f.active ? { ...stat, isFile: () => true, isSymbolicLink: () => true } : stat; };
  await assert.rejects(f.read(instead({ lstat: linked, open: async (...args) => { opened++; return fs.open(...args); } })), code('invalid')); assert.equal(opened, 0);
  await fs.rmdir(f.root); await fs.symlink(outside.base, f.root, 'junction'); await assert.rejects(f.read(), code('directory_invalid')); await fs.unlink(f.root);
  const alias = path.join(outside.base, 'alias'); await fs.symlink(f.base, alias, 'junction'); await assert.rejects(manifests.create({ base: alias }).readActive(), code('directory_invalid'));
  const g = await fixture(); await fs.symlink(outside.base, g.control, 'junction'); await assert.rejects(g.read(), code('directory_invalid'));
});
