'use strict';
// The API and the exact script embedded in WebView2 both run against in-memory tRPC fixtures.
// No account, native executable or network is used.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { video } = require('./lib/reference-media-fixtures');
const root = path.resolve(__dirname, '../ruyi-workbench');
const code = fs.readFileSync(path.join(root, 'app/src/11e-media-generation.js'), 'utf8');
const { providerConnectionTestHooks: { ProviderConnection } } = require(path.join(root, 'app/server.js'));   // the module asks it for headers and addresses
const transport = fs.readFileSync(path.join(root, 'desktop/tower-transport.js'), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
async function fixture(protocol, kind, site) {
  const intranet = !!site;
  const base = site === '--private' ? 'http://tower-ai-private.yottastudios.com' : intranet ? 'https://tower-ai-private.yottastudios.com' : 'https://tower-ai.yottastudios.com';
  const isVideo = kind === 'video';
  const model = isVideo ? 'veo-3.1-fast-generate' : 'gemini-nano-banana-2.1';
  const calls = [], url = intranet ? '/media?signature=redacted' : 'https://assets.invalid/media?signature=redacted';
  const done = {id:'item', asyncTaskId:'job', task:{status:'success'}, asset:{url,type:kind}};
  let denied = false, duplicate = false, saved;
  const fetch = async (endpoint, options) => {
    const u = new URL(endpoint, base);
    assert.equal(u.origin, base);
    assert.equal(options.redirect,'error');
    if (u.pathname === '/media') {
      assert(intranet);
      assert(!options.headers);
      assert.equal(options.credentials,protocol==='tower-web'?'same-origin':'omit');
      return new Response(Buffer.concat([isVideo?video:png,Buffer.alloc(230000)]));
    }
    assert.equal(u.searchParams.get('batch'),'1');
    if (protocol === 'tower') assert.equal(options.headers.get('authorization'), 'Bearer mock-key');
    else {
      assert.equal(options.credentials, 'same-origin');
      assert(!JSON.stringify(options).includes('mock-key'));
    }
    const op = u.pathname.split('/').at(-1);
    const input = JSON.parse(options.body || u.searchParams.get('input'))[0].json;
    calls.push(op);
    if (denied) return new Response('sensitive response', {status:401});
    let data;
    if (op === 'generationTopic.createTopic') {
      assert.equal(options.method,'POST');
      assert.deepEqual(input,{type:'image'});
      data = 'gt_test';
    } else if (op === 'image.createImage') {
      assert.equal(options.method,'POST');
      assert.equal(input.generationTopicId,'gt_test');
      assert.equal(input.provider,'zetta_ai');
      assert.equal(input.model,model+':'+kind);
      assert.equal(input.imageNum,1);
      assert.equal(input.params.prompt,'test');
      if (isVideo) {
        assert.equal(input.params.durationSeconds,'4');
        assert.equal(input.params.generateAudio,false);
      } else assert.equal(input.params.resolution,'1K');
      data = {success:true,data:{generations:[{id:'item',asyncTaskId:null,asset:null}]}};
    } else if (op === 'generationBatch.getGenerationBatches') {
      assert.equal(options.method,'GET');
      assert.deepEqual(input,{topicId:'gt_test'});
      const generations = calls.length === (protocol==='tower-web'?2:3) ? [{id:'item',asyncTaskId:'job',task:{status:'processing'}}] : [done];
      if (duplicate) generations.push({...done,id:'item2'});
      data = [{model:model+':'+kind,generations}];
    } else {
      assert.equal(op,'generation.getGenerationStatus');
      assert.deepEqual(input,{asyncTaskId:'job',generationId:'item'});
      data = {status:'success',generation:done};
    }
    return Response.json([{result:{data:{json:data}}}]);
  };
  const page = {};
  const browser = (readOnly,signal,privateSite,automatic) => ({
    close(){}, exited:Promise.resolve(),
    async send(packet) {
      assert.equal(privateSite,site);
      assert(!JSON.stringify(packet).includes('mock-key'));
      if (readOnly) assert(!packet.op.includes('create'));
      let reply;
      page.chrome = {webview:{postMessage:value=>{reply=JSON.parse(value.slice(2));}}};
      page.top = page;
      const location = new URL(base+'/image');
      const node = (label,tagName='BUTTON')=>({innerText:label,tagName,children:[],getClientRects:()=>[1],click(){},getAttribute:()=>null});
      const panel = {querySelector:()=>null,querySelectorAll:s=>s==='label'?[]:['4','720p','16:9','1K','1'].map(v=>node(v))};
      const select = {...node(isVideo?'Veo 3.1 Fast':'Nano Banana 2.1'),closest:()=>panel};
      class Textarea {
        constructor(){ Object.assign(this,node('','TEXTAREA')); this.placeholder='描述你想要生成的内容'; }
        set value(value){this.text=value;} get value(){return this.text || '';}
        dispatchEvent(){}
      }
      const field = new Textarea();
      const submit = {...node('生成'),click(){
        assert(!readOnly && automatic && field.value === 'test');
        location.search='?topic=gt_test';
        calls.push('web.submit');
      }};
      const document = {querySelector:()=>({closest:()=>select}),querySelectorAll:q=>q==='textarea'?[field]:[submit]};
      const run = new Function('window','location','fetch','document','getComputedStyle','HTMLTextAreaElement','setTimeout','return ('+transport+')')
        (page,location,fetch,document,()=>({visibility:'visible'}),Textarea,fn=>fn());
      await run(Buffer.from(JSON.stringify(packet)).toString('base64'),'n',base);
      return reply;
    },
  });
  const mockRequire = id => {
    if(id==='node:crypto')return require(id);
    assert.equal(id,'node:timers/promises');
    return {setTimeout:async()=>{}};
  };
  const media = new Function('require','fetch','testBrowser','ProviderConnection',code.replace('web ||= towerBrowser(', 'web ||= testBrowser(')+';return MediaGeneration;')(mockRequire,fetch,browser,ProviderConnection);
  const deps = { base, provider:{baseUrl:base+(site==='--private' && kind==='video' ? ':80':'')+'/zi/proxy/v1',apiKey:'mock-key'}, model, protocol,
    assertAllowed(){}, async save(bytes){ saved=bytes;return {ok:true,output_path:'local'}; },
    async getAsset(link,opts){assert.equal(link,url);assert(!opts.headers);return {ok:true,body:isVideo?video:png};} };
  if(protocol==='tower-web') Object.assign(deps,{turn:{id:'test',turnSeq:1},autoLimit:1,initialRoute:{providerId:'studio',model,protocol,autoLimit:1}});
  deps.provider.id='studio';
  const make = args => media.generate({kind,dest:isVideo?'demo.mp4':'demo.png',...args},deps);
  const job = await make({prompt:'test'});
  assert.equal(job.ok,true,JSON.stringify(job));
  assert(saved.equals(intranet ? Buffer.concat([isVideo?video:png,Buffer.alloc(230000)]) : isVideo?video:png));
  assert.equal(job.taskId,'gt_test~item');
  assert(!JSON.stringify(job).includes('signature'));
  if(protocol==='tower-web'){
    assert.equal((await make({prompt:'test'})).code,'media.auto_duplicate');
    assert.equal((await make({prompt:'other'})).code,'media.auto_limit');
    assert.equal((await media.generate({kind,prompt:'test'},{...deps,turn:null})).code,'media.auto_unavailable');
    assert.equal((await media.generate({kind,prompt:'test'},{...deps,initialRoute:{...deps.initialRoute,autoLimit:2}})).code,'media.auto_unavailable');
  }
  duplicate=true;
  assert.equal((await make({taskId:'gt_test'})).code,'media.tower_not_unique');
  assert.equal((await make({taskId:job.taskId})).ok,true);
  assert.equal((await make({taskId:'gt_test',prompt:'no'})).code,'media.invalid_task');
  assert.equal((await make({taskId:'gt_test/..'})).code,'media.invalid_task');
  if (intranet) {
    for (const bad of [base.replace(/^https?:/,site==='--private'?'https:':'http:')+'/file',base+':8080/file','https://tower-ai.yottastudios.com/x','//storage.googleapis.com/x','https://tower-ai-private.yottastudios.com.evil.invalid/file','https://user@tower-ai-private.yottastudios.com/path']) {
      done.asset.url=bad;
      const blocked=await make({taskId:job.taskId});
      assert.equal(blocked.code,'media.tower_asset_origin');
      assert.equal(blocked.taskId,job.taskId);
    }
    done.asset.url=url;
  }
  denied=true;
  const fail = await make({taskId:job.taskId});
  assert.equal(fail.code,'media.auth_failed');
  assert.equal(fail.taskId,job.taskId);
  assert(!JSON.stringify(fail).includes('sensitive'));
  for (const bad of [base+'.invalid','http://tower-ai.yottastudios.com','http://tower-ai-private.yottastudios.com:8080','http://tower-ai-private.yottastudios.com@invalid.example/']) {
    deps.provider.baseUrl = bad;
    assert.equal((await make({prompt:'no'})).code,'media.tower_provider');
  }
  assert.equal(calls.filter(x=>x.includes('create')).length,protocol==='tower-web'?0:2);
  assert.equal(calls.filter(x=>x==='web.submit').length,protocol==='tower-web'?1:0);
  console.log('PASS',site||'public',protocol,kind,'create, poll, resume, no automatic resubmit, auth, origin');
}
(async()=>{
  for(const mode of ['tower','tower-web']) for (const kind of ['image','video']) for (const site of ['','--private','--private-https']) await fixture(mode,kind,site);
})().catch(error=>{console.error(error);process.exitCode=1;});
