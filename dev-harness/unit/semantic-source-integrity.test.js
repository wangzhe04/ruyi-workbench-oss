'use strict';
// The numbers of a passage belong to its text: withdrawn rights stop the encoder, and coordinates that somebody moved in the stored
// rows show nothing, neither before nor after the repair.
const { test } = require('node:test'), a = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const { fixture } = require('../lib/fulltext-owned-producer-fixture');
const row = text => ({ role: 'user', id: 'm', turnSeq: 1, content: text });
function setup(f, onEncode = () => {}) {
  const policy = { index: true, semantic: true }, texts = [], descriptor = { available: true, modelFingerprint: 'fake' };
  const encoder = { descriptor: () => descriptor, prepare: async () => descriptor, estimateEncodingBudget: () => 1, encode: async (batch, options) => { await onEncode(options, 'before'); await options.beforeEncode?.(); if (options.role === 'document') texts.push(...batch); await onEncode(options, 'after'); return { ok: true, modelFingerprint: 'fake', vectors: batch.map(() => [1, 0]) }; } };
  const index = vm.runInNewContext('SessionFullTextIndex', f.hookContext).create({ ...f.host, vectors: true, encoder, backgroundPolicy: async () => ({ ...policy }) });
  const settle = async () => { index.backgroundKick(); for (let n = 0; n < 60; n++) { const step = await index.backgroundTick(); if (!step.again && !step.idleWait) break; } };
  return { index, policy, texts, settle };
}
test('switching the search by meaning off between two batches stops the encoder, and nothing of it is kept', async t => {
  const f = await fixture(); t.after(() => f.close()); await f.put('A', [row(Array.from({ length: 200 }, (_, n) => 'word' + n).join(' '))]);
  let batches = 0; const one = setup(f, (options, when) => { if (options.role === 'document' && when === 'after' && ++batches === 1) one.policy.semantic = false; });
  await one.settle(); a.equal(batches, 1); a.equal((await one.index.related('separate question', null)).state, 'off');
  await a.rejects(fs.access(path.join(f.sessions, '_fulltext-index-v1', 'A', 'vectors.json')), { code: 'ENOENT' });
});
test('rights that end while the question is encoded stop the answer', async t => {
  const f = await fixture(); t.after(() => f.close()); await f.put('A', [row('some text')]);
  const one = setup(f, (options, when) => { if (options.role === 'query' && when === 'before') f.changeScope(); }); await one.settle();
  await a.rejects(one.index.related('separate question', null), { code: 'session_fulltext.disclosure_changed' });
  f.allowed.set('A', false); a.deepEqual(Array.from((await setup(f).index.related('separate question', null)).results), [], 'a conversation without rights is passed over');
});
test('moved coordinates show nothing, and after the repair the right text is encoded anew', async t => {
  const f = await fixture(); t.after(() => f.close()); await f.put('A', [row('alpha beta gamma delta '.repeat(30))]); const one = setup(f); await one.index.step();
  const directory = path.join(f.sessions, '_fulltext-index-v1', 'A'), manifestFile = path.join(directory, 'manifest.json'), manifest = JSON.parse(await fs.readFile(manifestFile, 'utf8')), shardFile = path.join(directory, manifest.generation + '.0.json'), shard = JSON.parse(await fs.readFile(shardFile, 'utf8')), good = [JSON.stringify(shard), JSON.stringify(manifest)];
  const first = shard.rows[0]; first.start++; first.end++; first.ranges.forEach(run => { run[2]++; if (run.length === 4) run[3]++; }); manifest.shards[0].sha256 = crypto.createHash('sha256').update(JSON.stringify(shard)).digest('hex');
  await fs.writeFile(shardFile, JSON.stringify(shard)); await fs.writeFile(manifestFile, JSON.stringify(manifest));
  const forged = setup(f); await forged.settle(); a.deepEqual(Array.from((await forged.index.related('separate question', null)).results), []);
  await a.rejects(forged.index.search('alpha beta', null, 10), { code: 'session_fulltext.shard_source_mismatch' });
  await fs.writeFile(shardFile, good[0]); await fs.writeFile(manifestFile, good[1]);
  const repaired = setup(f); await repaired.settle(); a.ok(repaired.texts.length > 0, 'the numbers of the moved places are not used'); const found = await repaired.index.related('separate question', null); a.equal(found.results.length, 1); a.ok('alpha beta gamma delta '.repeat(30).includes(found.results[0].snippet));
});
