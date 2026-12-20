'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {prepare, sessions, resolveHit} = require('./sr2-full-corpus.cjs');

function synthetic() {
  const documents = Array.from({length:1000}, (_,i) => ({id:'doc-'+i,text:'Note '+i}));
  const groups = ['zh-zh','en-en','zh-en','en-zh','negative-ood'];
  const queries = Array.from({length:224}, (_,i) => ({
    text:'Question '+i, group:groups[Math.min(4,Math.floor(i/32))],
    kind:i<128?'positive':'ood', relevant:i<128?[documents[i].id]:[]
  }));
  const queryAudit = queries.map(q => ({
    querySha256:crypto.createHash('sha256').update(q.text).digest('hex'),
    category:q.kind === 'ood'?'chitchat':'reading-note'
  }));
  return {corpus:{documents,queries},audit:{queryAudit}};
}
test('full SR2 preserves labels outside indexed messages and binds exact sources', () => {
  const {corpus,audit} = synthetic();
  const data = prepare(corpus,audit);
  const batches = sessions(data.documents);
  assert.equal(batches.length,25);
  const map = new Map(batches.map(batch => [batch.sid,batch.ids]));
  const indexed = batches.flatMap(batch => batch.messages);
  assert.deepEqual(indexed.map(m=>m.content),corpus.documents.map(doc=>doc.text));
  assert.equal(resolveHit(map,{reference:{sessionId:'S001',messageId:'m0'}}),'doc-40');
  assert.equal(resolveHit(map,{reference:{sessionId:'S000',messageId:'m1'}}),'doc-1');
  assert.throws(()=>resolveHit(map,{id:'S000',reference:{sessionId:'S000'}}));
  assert.throws(()=>resolveHit(map,{reference:{sessionId:'S001',messageId:'m40'}}));
});
test('full SR2 rejects swapped audit rows, truncated inputs and wrong denominators', () => {
  for (const mutate of [
    (c,a)=>a.queryAudit.reverse(), c=>c.documents.pop(), c=>c.queries.pop(),
    c=>{c.queries[0].relevant=['missing'];}, c=>{c.queries[0].group='en-en';},
    c=>{c.queries.at(-1).relevant=['doc-1'];}
  ]) {
    const {corpus,audit}=synthetic();
    mutate(corpus,audit);
    assert.throws(()=>prepare(corpus,audit));
  }
});

test('full summary counts every null and rejects a timing run from another freeze', t => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const {spawnSync} = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'sr2-summary-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const write = (name,value) => fs.writeFileSync(path.join(dir,name),JSON.stringify(value));
  const digest = text => crypto.createHash('sha256').update(text).digest('hex');
  const {corpusHash} = require('./sr2-full-corpus.cjs');
  const freeze = {serverSha256:digest('synthetic server'), model:'synthetic model', fixtureSha256:corpusHash};
  write('freeze.json',freeze);
  const binding = {model:freeze.model, serverSha256:freeze.serverSha256, encryptedSource:true, privacy:'enhanced',
    freezeSha256:digest(JSON.stringify(freeze)), completed:true};
  const {corpus,audit} = synthetic();
  const quality = prepare(corpus,audit).queries.map((q,i)=>({
    group:q.group, kind:q.kind, category:q.category, querySha256:q.querySha256,
    coverage:'complete', rank:q.kind==='positive'?1:0, hits:i<128||i>=214?1:0
  }));
  write('quality-once.json',{...binding,mode:'quality-full',fixtureSha256:corpusHash,samples:quality});
  const performance = {...binding,mode:'hot',availableCpus:2,coldReadyMs:50,indexBuildMs:100,prewarmMs:100,
    samples:Array.from({length:20},()=>({ms:1000,encodeMs:[100],fragments:1000,coverage:'complete'}))};
  const run = () => spawnSync(process.execPath,[require.resolve('./sr2-product-summary.cjs'),dir],{encoding:'utf8'});
  write('hot.json',{...performance,freezeSha256:digest('other')});
  assert.notEqual(run().status,0);
  write('hot.json',performance);
  const result = run();
  assert.equal(result.status,0,result.stderr);
  const summary = JSON.parse(result.stdout);
  assert.equal(summary.byCategory.chitchat.anyResult,10);
  assert.equal(summary.passed,false);
  const receipt = JSON.parse(fs.readFileSync(path.join(dir,'acceptance.json')));
  assert.equal(receipt.quality.noAnswerCount,96);
  assert.equal(receipt.quality.noAnswerFalsePositiveRate,10/96);
});

test('encrypted search resolves the last synthetic message after packing 1,000 messages',async t=>{
  const {fixture} = require('../lib/fulltext-consumer-fixture');
  const f = await fixture({enabled:true,privacy:'enhanced'});
  t.after(()=>f.close());
  const {corpus} = synthetic();
  for (const [i,doc] of corpus.documents.entries()) doc.text = 'Storage record WREN-' + (10000+i);
  const map = new Map();
  for (const {sid,messages,ids} of sessions(corpus.documents)) {
    map.set(sid,ids);
    await f.put(sid,messages,{head:{title:'',summary:'',cwd:''}});
  }
  await f.index.prepare(null);
  const result = await f.ui('WREN-10999');
  assert.equal(resolveHit(map,result.results[0]),'doc-999');
});
