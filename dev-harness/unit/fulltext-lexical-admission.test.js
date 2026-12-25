'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {fixture}=require('../lib/fulltext-owned-producer-fixture');
test('all query words have to stand in one message, however far apart, never in two messages',async t=>{
 const f=await fixture();t.after(()=>f.close());const filler=' x '.repeat(600);
 await f.put('All',[{role:'user',id:'m',turnSeq:1,content:'amber'+filler+'birch'+filler+'cobalt'+filler+'dahlia'}]);
 await f.put('Split',[{role:'user',id:'m',turnSeq:1,content:'amber birch'},{role:'assistant',id:'n',turnSeq:1,content:'cobalt dahlia'}]);
 const index=vm.runInNewContext('SessionFullTextIndex',f.hookContext).create(f.host);await index.step(16);
 const value=await index.search('amber birch cobalt dahlia',null,20),ids=Array.from(value.results,x=>x.reference.sessionId);assert.deepEqual(ids,['All']);
});

test('rejected weak source does not mask a strong field in the same session',async t=>{
 const f=await fixture();t.after(()=>f.close());await f.put('Mix',[{role:'user',id:'weak',turnSeq:1,content:'cedar cedar cedar'},{role:'assistant',id:'strong',turnSeq:1,content:'cedar '+ 'filler '.repeat(800)+'violet'}]);
 const semantic={score:async(_q,docs)=>({status:'ready',scores:docs.map(()=>.1),minScore:.34,coverage:{cached:docs.length,total:docs.length,complete:true},admission:{policyId:'test',status:'evaluated',purpose:'search-relevance',accepted:docs.map(()=>false)}})};
 const index=vm.runInNewContext('SessionFullTextIndex',f.hookContext).create({...f.host,resultUnit:'sessions',semantic});await index.step(16);const value=await index.search('cedar violet',null,20);assert.equal(value.results.length,1);assert.equal(value.results[0].reference.messageId,'strong');
});

test('verified strong field cannot be displaced by rejected weak fields before user cap',async t=>{
 const f=await fixture();t.after(()=>f.close());for(let n=0;n<5;n++)await f.put('AWeak'+n,[{role:'user',id:'m',content:'cedar unrelated'}]);await f.put('ZStrong',[{role:'user',id:'m',content:'cedar '+ 'filler '.repeat(800)+'violet'}]);
 const semantic={score:async(_q,docs)=>({status:'ready',scores:docs.map(()=>.1),minScore:.34,coverage:{cached:docs.length,total:docs.length,complete:true},admission:{policyId:'test',status:'evaluated',purpose:'search-relevance',accepted:docs.map(()=>false)}})};
 const index=vm.runInNewContext('SessionFullTextIndex',f.hookContext).create({...f.host,resultUnit:'sessions',semantic});await index.step(16);const value=await index.search('cedar violet',null,1);assert.equal(value.results.length,1);assert.equal(value.results[0].reference.sessionId,'ZStrong');
});

