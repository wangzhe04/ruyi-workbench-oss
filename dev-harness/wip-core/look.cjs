'use strict';
// A look at the real dialog, the small window and the thread with the facts of a motion job. The question is an ordinary one of the
// program (writing a file); only the facts are put in on the way to the page.
const root=process.argv[2],out=process.argv[3],path=require('path'),fs=require('fs');
require(path.join(root,'dev-harness/lib/self-isolate-home.js'));
const {startBrowserFixture,sleep}=require(path.join(root,'dev-harness/lib/browser-fixture'));
const make={kind:'make',versions:2,seconds:4,about:'walk',gpu:'maybe',adds:true,text:['A person walks forward and stops.'],sent:{text:'A person walks forward and stops.',seconds:4,samples:2,steps:24,seed:7,device:'auto'},planned:true};
const write={kind:'add',program:'godot',project:'hero',from:{at:new Date().toISOString(),take:2},strange:true,sent:{project:'hero',source:'jobs/…/motion.npz',extra:1}};
(async()=>{
 const lang=process.argv[4]||'zh-CN';
 const fx=await startBrowserFixture({prefix:'ruyi-card-look',width:1180,height:820,config:{permissionMode:'default'},provider:async c=>{if(!c.answered){c.toolCall('file_write',{path:'notiz.txt',content:'x'},'call_look');return;}c.text('好。');c.stop();}});
 try{
  await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{window.__JOB=${JSON.stringify(process.argv[5]==='write'?write:make)};const put=v=>{if(!v||typeof v!=='object')return v;if(v.type==='permission_request'||v.type==='permission'&&v.toolName){v.job=window.__JOB;}for(const k of ['items','interventions','rows','events','messages','segments','turnSegments'])if(Array.isArray(v[k]))v[k].forEach(put);if(v.event)put(v.event);if(v.message)put(v.message);return v;};const P=JSON.parse;JSON.parse=(...a)=>put(P(...a));const J=Response.prototype.json;Response.prototype.json=async function(){return put(await J.call(this));};try{localStorage.setItem('ruyi.locale','${lang}');localStorage.setItem('locale','${lang}');}catch{}})()`});
  await fx.reload(); await fx.setLens('classic');
  await fx.evaluate(`(()=>{const i=document.getElementById('promptInput');i.value='go';i.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('sendBtn').click();return true})()`);
  await fx.waitForEval(`document.body.innerText.includes('${lang==='zh-CN'?'新动作':'new'}')?1:null`,300); await sleep(1200);
  const shot=async name=>fs.writeFileSync(path.join(out,name+'.png'),await fx.screenshot());
  await shot('1-first'); console.log('modal',await fx.evaluate(`!!document.querySelector('.modal,[role=dialog]')`));
  console.log(await fx.evaluate(`[...document.querySelectorAll('.prompt-dock,.pd-item,.modal,[role=dialog]')].map(e=>e.className+' :: '+e.innerText.replace(/\\n+/g,' | ').slice(0,500)).join('\\n')`));
  await fx.evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>/看详情|Details/.test(b.textContent)&&b.offsetParent);b?.click();return !!b})()`); await sleep(900); await shot('2-details');
  await fx.evaluate(`(()=>{const d=document.querySelector('.modal details,[role=dialog] details');if(d)d.open=true;return true})()`); await sleep(300); await shot('3-open');
  console.log(await fx.evaluate(`[...document.querySelectorAll('.modal,[role=dialog]')].map(e=>e.innerText.replace(/\\n+/g,' | ').slice(0,900)).join('\\n')`));
 }finally{await fx.close();}
})().then(()=>process.exit(0),e=>{console.error(e);process.exit(1)});
