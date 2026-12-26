'use strict';
// The two search tools of the models (threads_search, steward_threads_search): literal hits first and complete, guesses in a list of
// their own that says what it is. Replaces the cases of semantic-gemma2-consumers that still mean something; the rest of that file
// was about admitting passages by threshold, which the conversation search no longer does (document 153).
const { test } = require('node:test'), assert = require('node:assert/strict');
const { fixture } = require('../lib/fulltext-consumer-fixture');
const { installModel } = require('../lib/session-search-model');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function setup(t) {
  const f = await fixture(); t.after(() => f.close());
  Object.assign(f.context, { setTimeout: (work, ms) => setTimeout(work, ms > 0 && ms <= 100 ? 1 : ms), clearTimeout, setImmediate, sessionFullTextSourceSerial: () => [...f.storeState.sessionDiskWriteSeq.values()].reduce((sum, n) => sum + n, 0) });
  const model = installModel(f), settler = f.context.turnSettlers.get('Destination'); f.context.turnSettlers.clear();
  const entry = f.installEntrypoints(), day = n => new Date(Date.UTC(2026, 0, n)).toISOString(); let n = 1;
  const say = (id, content, head = {}) => f.put(id, [{ id: 'm', role: 'user', content }], { head: { title: 'title of ' + id, kind: 'mission', cwd: f.directory, updatedAt: day(n++), ...head } });
  const ready = async () => { for (let i = 0; i < 150; i++) { await f.ui('zzzz'); const near = await f.ui('anything else', null, () => f.hooks.related('anything else', 5)); if (near.count?.prepared === near.count?.sessions) break; await sleep(50); } f.context.turnSettlers.set('Destination', settler); };
  const ids = rows => Array.from(rows || [], row => row.sessionId);
  return { f, model, entry, say, ready, ids, search: (q, more = {}) => entry.threadHistorySearch({ q, ...more }, f.ctx) };
}

test('literal rows first; guesses in their own list, short, marked, without a literal hit or the asking conversation', async t => {
  const { f, say, ready, ids, search } = await setup(t);
  await say('Word', 'the copper wire is in the shed'); await say('Near', 'something near this topic', { summary: 'a long summary that is not asked for' }); await say('Destination', 'near and asking'); await say('Far', 'weather');
  await ready();
  const found = await search('copper wire');
  assert.equal(found.ok, true); assert.deepEqual(ids(found.results), ['Word']); assert.match(found.results[0].snippet, /copper wire/); assert.equal(found.results[0].reference.messageId, 'm');
  assert.deepEqual(ids(found.related), ['Near']); const near = found.related[0];
  assert.equal(near.match, 'related'); assert.equal(near.snippet, 'something near this topic'); assert.equal(near.messageId, 'm'); assert.doesNotMatch(JSON.stringify(near), /long summary/);
  assert.match(found.relatedNote, /没人核对过/); assert.ok(f);
});

test('without a literal hit the answer says how far the search by meaning is', async t => {
  const { f, model, say, ready, ids, search } = await setup(t);
  await say('Near', 'something near this topic'); await ready();
  const found = await search('quite another matter'); assert.deepEqual(ids(found.results), []); assert.deepEqual(ids(found.related), ['Near']); assert.equal(found.relatedState, undefined);
  model.set('loading'); const waiting = await search('one more matter'); assert.equal(waiting.related, undefined); assert.match(waiting.relatedState, /还在加载/);
  model.set('ready'); f.changeConfig({ semanticRetrievalV1: false }); assert.match((await search('one more matter')).relatedState, /已在设置里关掉/);
  f.changeConfig({ sessionSearchIndexV1: false }); const heads = await search('title Near'); assert.deepEqual(ids(heads.results), ['Near']); assert.equal(heads.degraded, 'index_disabled');
});

test('the second list can fail without taking the first one away', async t => {
  const { f, say, ready, ids, search } = await setup(t);
  await say('Word', 'the copper wire is in the shed'); await say('Near', 'something near this topic'); await ready();
  const related = f.hooks.related; f.hooks.related = async () => { throw Object.assign(Error('synthetic'), { code: 'EIO' }); };
  const found = await search('copper wire'); assert.deepEqual(ids(found.results), ['Word']); assert.equal(found.related, undefined);
  // The turn has ended meanwhile: then nothing is given at all.
  f.hooks.related = async (...args) => { f.context.turnSettlers.delete('Destination'); return related(...args); };
  await assert.rejects(search('copper wire'), { code: 'session_search.destination_changed' });
});

test('only some of the words: named as such, never among the literal rows', async t => {
  const { say, ready, ids, search } = await setup(t);
  await say('Half', 'red apples in the cellar'); await say('Far', 'weather'); await ready();
  const found = await search('apples bananas cherries dates');
  assert.ok(!ids(found.results).includes('Half') || found.someWordsOnly === true, 'the pass per word says it itself');
  const both = await search('apples bananas'); assert.ok(both.someWordsOnly === true || ids(both.related).includes('Half'));
});

test('a summary goes out with a literal row only when the words stand in it; a rewrite before the last step refuses', async t => {
  const { f, say, search } = await setup(t); f.context.turnSettlers.set('Destination', { kind: 'owner' });
  await say('Name', 'ordinary', { title: 'cedar violet', summary: 'REJECTED CONTEXT', threadBrief: { title: 'label', gist: 'REJECTED GIST' }, recentUserRequest: { text: 'UNREVIEWED REQUEST' } });
  await say('Summary', 'ordinary', { summary: 'the cedar violet report' });
  const found = await search('cedar violet'), text = JSON.stringify(found);
  assert.deepEqual(Array.from(found.results, row => row.sessionId), ['Name', 'Summary']); assert.doesNotMatch(text, /REJECTED|UNREVIEWED/); assert.match(text, /the cedar violet report/);
  f.context.getPretenderProjectionIndex = async () => { await say('Name', 'changed after the search', { title: 'other' }); return null; };
  await assert.rejects(search('cedar violet'), error => /source_changed|disclosure_changed/.test(error.code || error.message));
});

test('a whole question of a tool: a row that shares some words with it and is not near does not stand among the related ones', async t => {
  const { say, ready, ids, search } = await setup(t);
  await say('Words', 'the garden, the fence, and nothing else'); await say('Near', 'something near this topic');
  for (let n = 0; n < 5; n++) await say('All' + n, 'Rosa paints the garden fence, day ' + n); await ready();     // enough of them, so the words are not looked up one by one
  const short = await search('paints garden fence'); assert.equal(short.results.length, 5); assert.deepEqual(ids(short.related).sort(), ['Near', 'Words']);
  const whole = await search('Who paints the garden fence?'); assert.equal(whole.results.length, 5); assert.deepEqual(ids(whole.related), ['Near']);
});
