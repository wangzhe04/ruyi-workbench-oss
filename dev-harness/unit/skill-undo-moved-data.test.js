'use strict';
// Undoing the update of a copied skill after the data was converted, restored or moved: the log names the folder where the
// data was then. Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 撤销-')); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'migrationUndoSkillCopy', 'migrationSkillTree', 'migrationTreeHash', 'writeSkillImportRecord']); after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, STAMP = '2026-12-01T10-00-00-000Z', former = path.join(root, 'früher', 'Ruyi'), generation = path.join(former, '.work-data', 'generations', 'b'.repeat(48));

async function log(id, { action = 'updated', from = generation, kept = true, backup = path.join(former, '.work-data', 'skill-backups', 'objects-v1', STAMP, id) } = {}) {
  const dir = path.join(api.paths.skills, id); put(path.join(dir, 'SKILL.md'), 'new'); const copyTreeHash = await api.migrationTreeHash(await api.migrationSkillTree(dir)); await api.writeSkillImportRecord(dir, { schema: 1, source: 'claude-code', sourcePath: 'x', plugin: '', importedAt: '2026-12-01T10:00:00.000Z', sourceTreeHash: copyTreeHash, copyTreeHash }, id);
  if (kept) put(path.join(api.paths.data, 'migrations', 'skill-backups', STAMP, id, 'SKILL.md'), 'old'); return { file: path.join(from, 'skills', id), kind: 'skill-copy', backup: action === 'updated' ? backup : '', items: [{ id, source: 'claude-code', plugin: '', action, copyTreeHash }] };
}
const undo = row => api.migrationUndoSkillCopy(row, STAMP), now = id => { try { return fs.readFileSync(path.join(api.paths.skills, id, 'SKILL.md'), 'utf8'); } catch { return null; } };

test('the undo finds skill and earlier version in the present folder', async () => {
  put(path.join(api.paths.data, 'data-origin-v1.json'), JSON.stringify({ schema: 1, roots: [former, generation] }));
  assert.equal((await undo(await log('eins'))).outcome, 'restored-previous'); assert.equal(now('eins'), 'old');       // sealed store before, plain folder now
  assert.equal((await undo(await log('zwei', { from: former, backup: path.join(former, 'migrations', 'skill-backups', STAMP, 'zwei') }))).outcome, 'restored-previous'); assert.equal(now('zwei'), 'old');
  assert.equal((await undo(await log('drei', { action: 'created', kept: false }))).outcome, 'removed'); assert.equal(now('drei'), null);
});

test('everything else is still looked at: an edited copy stays, a place that never was ours is refused', async () => {
  const edited = await log('vier'); put(path.join(api.paths.skills, 'vier', 'SKILL.md'), 'mine'); assert.deepEqual(await undo(edited), { id: 'vier', outcome: 'kept', reason: 'edited' }); assert.equal(now('vier'), 'mine');
  for (const from of [path.join(root, 'fremd'), path.join(root, 'früher', 'Ruyi2')]) assert.equal((await undo(await log('fünf'.replace('ü', 'u'), { from }))).reason, 'invalid-log', from);
  // A copy that an earlier generation of this very folder holds: without the store of 3.1 nobody can say more, so the entry stays open.
  await assert.rejects(undo(await log('elf', { from: path.join(api.paths.data, '.work-data', 'generations', 'c'.repeat(48)) })), /backup is unavailable/); assert.equal(now('elf'), 'new');
  assert.equal((await undo({ ...await log('sechs'), file: path.join(former, 'skills', 'sieben') })).reason, 'invalid-log', 'another skill');
  await assert.rejects(undo(await log('acht', { kept: false })), /backup is unavailable/); assert.equal(now('acht'), 'new', 'nothing is removed when the earlier version is missing');
  // Two different versions of the same time: nobody knows which one it was.
  put(path.join(api.paths.data, 'migrations', 'skill-backups', STAMP + '~2', 'zehn', 'SKILL.md'), 'another'); await assert.rejects(undo(await log('zehn')), /backup is unavailable/); assert.equal(now('zehn'), 'new');
  fs.rmSync(path.join(api.paths.data, 'data-origin-v1.json')); assert.equal((await undo(await log('neun'))).reason, 'invalid-log'); assert.equal(now('neun'), 'new');
});
