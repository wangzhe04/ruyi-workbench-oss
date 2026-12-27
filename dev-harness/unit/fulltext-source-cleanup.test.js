'use strict';
// The reader of a chat for the search closes the file once, whatever happens, and reports the first error with everything that went wrong beside it.
const{test}=require('node:test'),a=require('node:assert/strict'),io=require('node:fs/promises'),p=require('node:path'),{fixture}=require('../lib/work-data-session-fulltext-fixture.js');
const absent=Symbol('no failure'),values=[()=>Object.assign(Error('work failure'),{code:'fixture.work_failed',apiCode:'fixture.work_failed',statusCode:409,helperMayStillRun:true}),()=>null,()=>undefined,()=>false,()=>0,()=>'' ];
async function check(t,work=absent,close=absent){
 const f=await fixture(),open=io.open;let bodyClose=0,visited=0;
 try{await f.put('Cleanup',[{id:'original_cleanup_message',role:'user',turnSeq:1,content:'actual source cleanup proof'}]);
  const body=p.join(f.sessions,'Cleanup.messages.ndjson');io.open=async function(file,...args){const handle=await open.call(this,file,...args);if(p.resolve(String(file))!==p.resolve(body))return handle;return new Proxy(handle,{get(target,name){if(name==='close')return async()=>{bodyClose++;await target.close();if(close!==absent)throw close;};const value=Reflect.get(target,name,target);return typeof value==='function'?value.bind(target):value;}});};
  let failed=false,error,result;try{result=await f.api.source.scan('Cleanup',async(row,ordinal)=>{visited++;a.equal(row.id,'original_cleanup_message');a.equal(ordinal,0);if(work!==absent)throw work;});}catch(value){failed=true;error=value;}
  const expected=[work,close].filter(value=>value!==absent);a.equal(visited,1);a.equal(bodyClose,1,'close attempted exactly once');
  a.equal(failed,expected.length>0);if(!expected.length){a.equal(result.count,1);a.match(result.revision,/^[a-f0-9]{64}$/);a.equal(Object.isFrozen(result),true);}
  else if(expected.length===1)a.strictEqual(error,expected[0],'single rejection preserves original identity including falsy');
  else{a.deepEqual(Array.from(error.errors),expected);a.strictEqual(error.cause,expected[0]);a.equal(error.code,expected[0]?.code??'session_fulltext_source.cleanup_failed');if(expected[0]?.apiCode!==undefined)a.equal(error.apiCode,expected[0].apiCode);if(expected[0]?.statusCode!==undefined)a.equal(error.statusCode,expected[0].statusCode);a.equal(error.workFailed,true);a.equal(error.closeFailed,true);a.equal(error.cleanupFailed,true);for(const flag of ['helperMayStillRun','ownershipRetained','targetRetained'])if(expected.some(value=>value?.[flag]===true))a.equal(error[flag],true);}
 }finally{io.open=open;await f.close();}
}
test('a chat that was read: exact proof, and the file is closed once',t=>check(t));
for(const stage of ['work','close'])for(let n=0;n<values.length;n++)test('only the '+stage+' fails: its rejection is passed on as it is, value '+n,t=>{const failure=values[n]();return check(t,...['work','close'].map(name=>name===stage?failure:absent));});
test('both fail: ordered causes, the first code, every flag of uncertainty',t=>check(t,...['work','close'].map(stage=>Object.assign(Error(stage),{code:'fixture.'+stage,apiCode:'fixture.'+stage,statusCode:409,helperMayStillRun:stage==='work',ownershipRetained:stage==='close'}))));
test('both fail with nothing in the rejection',t=>check(t,null,undefined));
test('falsy work plus typed close preserves work as primary cause',t=>check(t,0,Object.assign(Error('close'),{code:'fixture.close',ownershipRetained:true})));
