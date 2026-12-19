'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readServerSource } = require('../src-reader');
const { functionBlock } = require('../lib/source-slice');
const sequence = Function('return ' + functionBlock(readServerSource(), 'createSkillSequence'))();
const entries = ['first', 'second', 'third'].map(id => ({ id, sessionSelected: true }));
function make() {
  const snapshots = [];
  const queue = sequence(entries.map(e => e.id), rows => snapshots.push(rows));
  queue.sync(entries, ['first']);
  const step = (id, status = 'completed') => queue.control('skill_step', { id, status });
  const read = result => queue.observe('skill_read', { id: 'first' }, { ok: true, id: 'first', ...result });
  return { snapshots, queue, step, read };
}

test('multi-select rejects early and duplicate receipts, out-of-order reads and incomplete guides', () => {
  const { snapshots, queue, step, read } = make();
  assert.equal(queue.control('skill_read', { id: 'second' }).ok, false);
  assert.equal(queue.control('skill_read', { id: 'resident' }), null);
  assert.equal(queue.control('file_write', {}, true).ok, false);
  assert.equal(step('second').ok, false);
  read({ offset: 20000, truncated: false });
  read({ file: 'seed.txt', truncated: false });
  assert.equal(step('first').ok, false);
  read({ offset: 0, truncated: true, nextOffset: 20000 });
  assert.equal(step('first').ok, false);
  read({ offset: 20000, truncated: false });
  assert.equal(queue.control('file_write', {}, true), null);
  queue.observe('file_write', {}, { ok: false });
  read({ file: 'other.txt', truncated: false });
  assert.equal(step('first').ok, false);
  queue.observe('file_write', {}, { ok: true });
  assert.equal(step('first').next, 'second');
  assert.equal(step('first').ok, false);
  assert.equal(step('third').ok, false);
  assert.equal(step('second', 'skipped').next, 'third');
  assert.equal(step('third', 'blocked').next, null);
  const done = queue.finish();
  assert.deepEqual(done.map(r => r.state), ['completed', 'skipped', 'blocked']);
  assert.equal(done[0].guide, 'read');
  assert.equal(done[0].resources, 2);
  assert.equal(done[0].actions, 1);
  assert.equal(snapshots[0][0].state, 'pending');
  assert.equal(snapshots[0][0].guide, 'partial');
});

test('removal, incomplete turns and missing instructions cannot become successes on refresh', () => {
  const { queue, step, read } = make();
  read({ offset: 0, truncated: true, nextOffset: 20000 });
  queue.sync(entries.slice(1), ['second']);
  assert.equal(step('first').ok, false);
  queue.observe('skill_read', { id: 'second' }, { ok: true, id: 'second', offset: 20000, truncated: false });
  assert.equal(step('second').ok, false);
  assert.deepEqual(queue.finish().map(r => r.state), ['unavailable', 'unconfirmed', 'unconfirmed']);
});

test('another file cannot clear an unresolved write or a failed resource read', () => {
  const { queue, step, read } = make();
  read({ offset: 0, truncated: false });
  queue.observe('file_write', { path: 'first.txt' }, { ok: false });
  queue.observe('file_write', { path: 'other.txt' }, { ok: true });
  assert.equal(step('first').ok, false);
  queue.observe('file_write', { path: 'first.txt' }, { ok: true });
  queue.observe('skill_read', { id: 'first', file: 'a' }, { ok: false });
  queue.observe('skill_read', { id: 'first', file: 'b' }, { ok: true, file: 'b', id: 'first' });
  assert.equal(step('first').ok, false);
  queue.observe('skill_read', { id: 'first', file: 'a' }, { ok: true, file: 'a', id: 'first' });
  assert.equal(step('first').ok, true);
});

test('a speculative batch cannot complete work before the model receives the final page', () => {
  const { queue, read } = make();
  read({ offset: 0, truncated: true, nextOffset: 20000 });
  const pending = queue.awaitingPage();
  read({ offset: 20000, truncated: false });
  const done = { id: 'first', status: 'completed' };
  assert.equal(queue.control('file_write', {}, true, pending).ok, false);
  assert.equal(queue.control('skill_step', done, false, pending).ok, false);
  assert.equal(queue.awaitingPage(), false);
  assert.equal(queue.control('file_write', {}, true, queue.awaitingPage()), null);
  assert.equal(queue.control('skill_step', done, false, queue.awaitingPage()).ok, true);
});
