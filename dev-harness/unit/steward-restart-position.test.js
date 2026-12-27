'use strict';
// Plan 170, item 3, the other half: where the steward begins when its record says nothing - the first start with this version, a visit to an
// older one, a damaged file - and what is given up on purpose. The old code has no record at all: every line about handled-v1.json is red
// there, and [3] too, because it brings nothing back.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { file, json, inbox, queued, look, thread } = world;
before(() => world.open());
after(() => world.close());
const last = () => inbox().at(-1).inboxSeq;
const rows = app => queued(app).filter(row => row.seq);

test('[1] first start with this version, a visit to an older one, a damaged record: all begin at the present position', async () => {
  let app = await world.start();
  await thread(app, '第一件', { handOver: '一' }); await look(app); assert.equal(rows(app).length, 1); world.crash();
  fs.rmSync(file('handled-v1.json'));                                           // as an older version leaves the folder: there is no such file
  app = await world.start();
  assert.deepEqual(rows(app), []); assert.equal(json('handled-v1.json').upTo, last());

  await thread(app, '第二件', { handOver: '二' }); await look(app); assert.equal(rows(app).length, 1);
  const { start, ...asOldVersionsWriteIt } = json('cursor-v1.json');
  assert.ok(start); assert.equal(start, json('handled-v1.json').start, 'record and cursor name the program start that wrote them'); world.crash();
  fs.writeFileSync(file('cursor-v1.json'), JSON.stringify(asOldVersionsWriteIt)); // 3.3 was here: it writes the cursor anew and does not know the field
  app = await world.start();
  assert.deepEqual(rows(app), [], 'what it left is its own business'); assert.equal(json('handled-v1.json').upTo, last());

  await thread(app, '第三件', { handOver: '三' }); await look(app); assert.equal(rows(app).length, 1); world.crash();
  fs.writeFileSync(file('handled-v1.json'), '{"schema":1,"start":"x","upTo":');
  app = await world.start();
  assert.deepEqual(rows(app), []); assert.equal(json('handled-v1.json').upTo, last(), 'and the next record is whole again');
});

test('[2] a person who presses stop gives up what was waiting: the next start does not bring it back', async () => {
  let app = world.running;
  await thread(app, '停之前', { handOver: '四' }); await look(app); assert.equal(rows(app).length, 1);
  app.StewardHooks.stopRunner();
  for (let i = 0; i < 200 && json('handled-v1.json').upTo < last(); i++) await new Promise(resolve => setTimeout(resolve, 10));
  app = await world.start();
  assert.deepEqual(rows(app), []);
});

test('[3] nothing older than a day and not more than two hundred come back', async () => {
  let app = world.running;
  const id = await thread(app, '很多'); await look(app); world.crash();
  const from = last(), row = (at, n) => JSON.stringify({ inboxSeq: from + n, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 's' + n, at: new Date(at).toISOString(), payload: { summary: 'x' }, count: 1 });
  fs.appendFileSync(file('inbox-v1.ndjson'), [row(Date.now() - 25 * 3600000, 1), ...Array.from({ length: 230 }, (_, i) => row(Date.now(), i + 2))].join('\n') + '\n');
  app = await world.start();
  const seqs = rows(app).map(one => one.seq);
  assert.deepEqual([seqs.length, seqs[0], seqs.at(-1)], [200, from + 32, from + 231]);
});
