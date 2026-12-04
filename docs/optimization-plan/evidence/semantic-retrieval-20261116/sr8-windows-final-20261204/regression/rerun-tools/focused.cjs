'use strict';
// Direct local P0 and diagnostic sessions. The full qualification uses the committed run-all unchanged.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const root = process.cwd(), h = path.join(root, 'dev-harness');
const load = name => require(path.join(h, 'lib', name));
const {fixtureChildEnv,GUARD_FILE} = load('fixture-home');
const {SCOPE_ENV,SCOPE_FILE,createScope,reapScope} = load('browser-profile-scope');
const {stopRuyiTestBrowsers} = load('browser-cleanup');
const {killOwnTree} = load('kill-own-tree');
const out = process.env.SR8_FOCUS_OUTPUT;
delete process.env.SR8_FOCUS_OUTPUT;
const plan = JSON.parse(fs.readFileSync(path.join(out, 'cases','plan.json'),'utf8'));
const refs = fs.readFileSync(path.join(h,'run-all.js'),'utf8');
const baseTimeout = Number(refs.match(/^const TIMEOUT_MS = (\d+);/m)?.[1]);
const block = refs.match(/^const TIMEOUT_OVERRIDES = \{([\s\S]*?)^\};/m);
if (!baseTimeout || !block) throw Error('Cannot read the committed per-case timeout contract');
const limits = new Map([...block[1].matchAll(/^\s*'([^']+\.e2e\.js)':\s*(\d+),/gm)].map(m=>[m[1],Number(m[2])]));

async function run(name) {
  const script=path.join(h,name), start=Date.now(), {env,home}=fixtureChildEnv({perTest:true});
  const code=fs.readFileSync(script,'utf8'), browser=code.includes('--user-data-dir=') || /require\(['"]\.\/lib\/browser-fixture['"]\)/.test(code);
  const scope=browser ? createScope() : '';
  if (scope) env[SCOPE_ENV]=scope;
  const args=['--require',GUARD_FILE,...(browser?['--require',SCOPE_FILE]:[]),script];
  let timedOut=false;
  try {
    const child=cp.spawn(process.execPath,args,{cwd:h,windowsHide:true,env,stdio:['ignore','pipe','pipe']});
    // The observer records both original byte streams and their EOF. Drain both even without an observer.
    child.stdout.resume();child.stderr.resume();
    const limit=limits.get(name)||baseTimeout;
    const timer=setTimeout(()=>{ timedOut=true; try {killOwnTree(child);} catch {} },limit);
    let status;
    try {status=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(exit,signal)=>resolve({exit,signal}));});}
    finally {clearTimeout(timer);}
    const ok=!timedOut && status.exit===0 && status.signal===null;
    if(ok){
      const actual=fs.realpathSync(home), temporary=fs.realpathSync(require('node:os').tmpdir());
      if(path.dirname(actual)!==temporary || !/^ruyi-e2e-home-[A-Za-z0-9]+$/.test(path.basename(actual))) throw Error('Unexpected fixture home identity');
      fs.rmSync(actual,{recursive:true,force:true,maxRetries:3});
    }
    return {name,ok,timedOut,ms:Date.now()-start};
  } finally {if(scope)reapScope(scope,stopRuyiTestBrowsers);}
}
async function main(){
  const results=[];
  for(const name of plan.selected) {
    const row=await run(name);results.push(row);
    console.log((row.ok?'PASS ':'FAIL ')+name+' ('+row.ms+'ms)');
    if(row.timedOut)console.log('=== '+name+' (TIMEOUT) ===');
  }
  const pass=results.filter(r=>r.ok).length, fail=results.length-pass;
  const summary='# '+pass+' pass / '+fail+' fail / 0 known-fail / 0 unexpected-pass / 0 flaky / '+results.length+' ran / 0 skipped';
  const compact=['# SR8 explicit sequential case runner; unit stage not run',summary,
    ...results.map(r=>(r.ok?'PASS':'FAIL')+'\t'+r.ms+'ms\t'+r.name)].join('\n')+'\n';
  fs.writeFileSync(path.join(out,'last-run.log'),compact,{flag:'wx'});
  console.log(summary);
  process.exitCode=fail?1:0;
}
main().catch(e=>{console.error(e.name);process.exitCode=2;});
