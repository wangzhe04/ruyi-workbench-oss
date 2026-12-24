'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {fixture}=require('../lib/fulltext-consumer-fixture');
test('queries with codes require complete structured identifiers in one verified source',async t=>{
 const f=await fixture();t.after(()=>f.close());const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');f.context.SemanticRetrieval=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date});
 const row=(id,content)=>({role:'user',id,turnSeq:1,content});
 await f.put('Exact',[row('m','Work package OP-12 records the exact decision.')],{head:{title:'plain'}});
 await f.put('Prefix',[row('m','Work package OP-123 has a different decision.')],{head:{title:'plain'}});
 await f.put('Both',[row('m','OP-12 '+ 'x '.repeat(3000)+' and ZZ-91 in same source')],{head:{title:'plain'}});
 await f.put('Separate',[row('a','OP-12 one document'),row('b','ZZ-91 another document')],{head:{title:'plain'}});
 await f.put('Metadata',[row('m','unrelated body')],{head:{title:'planning ZZ-912 overview'}});
 await f.put('MetadataSplit',[row('m','unrelated body')],{head:{title:'OP-12 project',summary:'ZZ-91 overview'}});
 await f.put('CutPrefix',[row('m','x'.repeat(4090)+' OP-123 remains a different token')],{head:{title:'plain'}});
 await f.put('CutMixed',[row('m','x'.repeat(4090)+' OP-123 other text '+ 'q '.repeat(2500)+' true OP-12')],{head:{title:'plain'}});
 await f.put('SameChunk',[row('m','OP-123 is wrong; the correct entity is OP-12.')],{head:{title:'plain'}});
 const ids=out=>out.results.map(x=>x.id);
 let out=await f.ui('ＯＰ－１２');assert.ok(ids(out).includes('Exact'));assert.ok(ids(out).includes('Both'));assert.ok(!ids(out).includes('Prefix'));assert.ok(!ids(out).includes('CutPrefix'),'truncated prefix of a longer identifier cannot match');assert.ok(ids(out).includes('CutMixed'),'true later identifier is retained');const mixed=out.results.find(x=>x.id==='CutMixed');const same=out.results.find(x=>x.id==='SameChunk');assert.ok(same,'later complete token in same shard is retained');assert.equal(out.results.find(x=>x.id==='Exact').reference.matchKind,'lexical-entity');
 out=await f.ui('OP-12 ZZ-91');assert.ok(ids(out).includes('Both'));assert.ok(!ids(out).includes('Separate'));assert.ok(!ids(out).includes('Metadata'));assert.ok(ids(out).includes('MetadataSplit'),'name and summary of a conversation count as one message');
 out=await f.ui('ZZ-91');assert.ok(!ids(out).includes('Metadata'),'metadata prefix must not match the shorter identifier');
 out=await f.ui('OP-9999 planning overview');assert.equal(out.results.length,0,'unknown identifier cannot fall back to common words');
});
test('the cited place of a code is the complete code, not the start of a longer one',async t=>{
 const f=await fixture();t.after(()=>f.close());const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');f.context.SemanticRetrieval=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date});
 await f.put('CutMixed',[{role:'user',id:'m',turnSeq:1,content:'x'.repeat(4090)+' OP-123 other text '+'q '.repeat(2500)+' true OP-12'}]);
 await f.put('SameChunk',[{role:'user',id:'m',turnSeq:1,content:'OP-123 is wrong; the correct entity is OP-12.'}]);
 const out=await f.ui('OP-12'),row=id=>out.results.find(x=>x.id===id);
 assert.equal(row('SameChunk').reference.matchStart,'OP-123 is wrong; the correct entity is '.length);assert.match(row('CutMixed').snippet,/true OP-12/);
});
test('different multi-segment identifiers never match through a shared suffix',async t=>{
 const f=await fixture();t.after(()=>f.close());const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');f.context.SemanticRetrieval=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date});await f.put('Correct',[{role:'user',id:'m',turnSeq:1,content:'AB-ZZ-91 approved decision'}]);await f.put('Wrong',[{role:'user',id:'m',turnSeq:1,content:'XY-ZZ-91 different decision'}]);const out=await f.ui('AB-ZZ-91 decision');assert.ok(out.results.some(x=>x.id==='Correct'));assert.ok(!out.results.some(x=>x.id==='Wrong'));
});
test('shared identifier parser validates whole tokens without suffix recovery',()=>{
 const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8'),api=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date}),ids=value=>Array.from(api.structuredIds(value));
 assert.deepEqual(ids('ＡＢ－ＺＺ－９１'),['ab-zz-91']);assert.deepEqual(ids('XY-ZZ-91'),['xy-zz-91']);assert.deepEqual(ids('OP-12'),['op-12']);assert.deepEqual(ids('X'.repeat(20)+'-ZZ-91'),[]);assert.deepEqual(ids('AB-ZZ-91-QW-42'),['ab-zz-91-qw-42']);
});
test('overlong invalid identifier is not substituted with a shared suffix',async t=>{
 const f=await fixture();t.after(()=>f.close());const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');f.context.SemanticRetrieval=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date});await f.put('Wrong',[{role:'user',id:'m',turnSeq:1,content:'XY-ZZ-91 different decision'}]);const out=await f.ui('Explain decision for '+ 'X'.repeat(20)+'-ZZ-91');assert.equal(out.results.length,0);
});
test('punctuation following identifier does not admit a longer identifier',async t=>{
 const f=await fixture();t.after(()=>f.close());const primitive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');f.context.SemanticRetrieval=vm.runInNewContext(primitive+'\nSemanticRetrieval;',{require,Date});await f.put('Wrong',[{role:'user',id:'m',turnSeq:1,content:'OP-123 decision'}]);await f.put('Right',[{role:'user',id:'m',turnSeq:1,content:'OP-12: approved decision'}]);const out=await f.ui('Decision OP-12:');assert.deepEqual(Array.from(out.results,row=>row.id),['Right']);
});

