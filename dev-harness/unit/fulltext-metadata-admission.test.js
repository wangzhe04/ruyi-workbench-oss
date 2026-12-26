'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {fixture}=require('../lib/fulltext-consumer-fixture');
test('a title rewritten between the authorization and the answer refuses',async t=>{const f=await fixture();t.after(()=>f.close());const put=title=>f.put('Mutable',[{role:'user',id:'m',content:'ordinary material'}],{head:{title}});await put('cedar violet');
 assert.equal((await f.ui('cedar violet')).results.length,1);await assert.rejects(f.ui('cedar violet',null,async()=>{await f.hooks.metadata();await put('cedar revised');return f.hooks.search('cedar violet',20);}),error=>/source_changed/.test(error.code));});
