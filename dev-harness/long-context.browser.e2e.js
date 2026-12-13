'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');

const id = 'long-context-fixture';
const route = '/api/sessions/' + id;
const count = 1600;
function seed({home, work}) {
  const sessions = path.join(home, 'sessions');
  fs.mkdirSync(sessions, {recursive:true});
  const at = new Date().toISOString();
  const { contextObservationKey } = require('./lib/server-internals').loadServerInternals(['contextObservationKey']);
  const provider = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).providers[0];
  const routeKey = contextObservationKey(provider, provider.model);
  fs.writeFileSync(path.join(home, 'context-calibration.json'), JSON.stringify({
    schema:1, factors:{}, windowCaps:{[routeKey]:{cap:479000, at}},
  }));
  const messages = [], history = [];
  for (let i=0; i<count; i++) {
    const role = i%2 ? 'assistant' : 'user';
    const content = 'Fixture message '+i+' '+ 'synthetic text '.repeat(14);
    messages.push({role, content, createdAt:at, turnSeq:1+Math.floor(i/2)});
    history.push({role, content:content+' local tool output'.repeat(220)});
  }
  Object.assign(messages.at(-1), {
    usage: { contextEngine:'openai', contextProviderId:'fake', contextModel:'fake-model', contextTokens:32000,
      usage:{input_tokens:80000, output_tokens:500, cached_input_tokens:60000},
      cacheUsage:{calls:3, input:75000, read:60000, writes:2500, writeReports:1} },
    thinking: 'expanded detail\n'.repeat(36),
    content: '[drive](C:/Work/Test.md) [local](file:///C:/Work/Test%20File.md) [relative](docs/missing.md#L12) [web](https://example.invalid/) [same](?example) [domain](www.example.test) [loopback](localhost:8000)',
  });
  fs.writeFileSync(path.join(sessions,id+'.json'), JSON.stringify({id, title:'Long context fixture', cwd:work,
    engineRoute:{engine:'openai', providerId:'fake', model:'fake-model'}, storageVersion:2, createdAt:at, updatedAt:at, turnSeq:count/2, messageCount:count, providerHistoryCount:count, messages:[], providerHistory:[]}));
  for (const [suffix,rows] of [['messages',messages],['provider',history]]) {
    fs.writeFileSync(path.join(sessions,id+'.'+suffix+'.ndjson'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
  }
}
(async()=>{
  const fx = await startBrowserFixture({prefix:'ruyi-long-ctx-', config:{uiMode:'pro'}, beforeServe:seed, workbenchRoot:process.env.RUYI_TEST_WORKBENCH_ROOT});
  const ev = expr=>fx.evaluate(expr);
  const check = async expr=>assert.ok(await fx.waitForEval(expr,180),expr);
  const meter = async()=>{await ev("document.querySelector('#contextMeter').click()");await check("document.querySelector('.ctx-pop-usage')?.textContent");};
  const saved = async value => {
    await check("!document.querySelector('.ctx-pop')");
    const res=await fx.request('GET','/api/status?sessionId='+id);
    assert.equal(res.json.contextWindowResolved.value,value);
  };
  try {
    await fx.setLens('classic');
    await check("document.querySelector('#sessionTitle')?.textContent === 'Long context fixture'");
    await check("performance.getEntriesByType('resource').some(e=>e.name.includes('"+route+"?view=transcript'))");
    const read = async suffix=>{
      const started = performance.now();
      const res=await fx.request('GET',route+suffix);
      assert.equal(res.status,200);
      return {bytes:Buffer.byteLength(res.text), ms:Math.round(performance.now()-started), data:res.json};
    };
    let full, visible;
    const timings={full:[],transcript:[]};
    for (let n=0; n<4; n++) {
      for (const name of n%2 ? ['transcript','full'] : ['full','transcript']) {
        const row=await read(name==='full'?'':'?view=transcript');
        timings[name].push(row.ms);
        if(name==='full') full=row; else visible=row;
      }
    }
    assert.deepEqual(visible.data.session.messages,full.data.session.messages);
    assert.deepEqual(visible.data.resumable,full.data.resumable);
    assert.equal(visible.data.session.providerHistory,undefined);
    assert.equal(full.data.session.providerHistory.length,count);
    assert.ok(visible.bytes < full.bytes/4);
    const delta=await read('?fromIndex='+count+'&prefixStamp='+encodeURIComponent(visible.data.messagesStamp));
    assert.equal(delta.data.messagesFrom,count);
    assert.deepEqual(delta.data.session.messages,[]);
    console.log('transcript '+JSON.stringify({messages:count, fullBytes:full.bytes, transcriptBytes:visible.bytes, timings}));
    const buttons = '#messages .chat-file-link';
    assert.deepEqual(await ev("Array.from(document.querySelectorAll('" + buttons + "'),b=>b.dataset.filePath)"),
      ['C:/Work/Test.md','C:/Work/Test File.md','docs/missing.md']);
    assert.deepEqual(await ev("Array.from(document.querySelectorAll('#messages .md a'),a=>[a.textContent,a.target])"),
      [['web','_blank'],['same','_blank'],['domain','_blank'],['loopback','_blank']]);
    const originalUrl = await ev('location.href');
    await ev("document.querySelector('" + buttons + "[data-file-path^=docs]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:30,clientY:40}))");
    await check("document.querySelector('.conversation-link-menu:popover-open')?.children.length === 2");
    const reveal = "document.querySelector('.conversation-link-menu button:last-child')";
    assert.match(await ev(reveal + '.textContent'), /资源管理器/);
    await ev(reveal + '.click()');
    await check("performance.getEntriesByType('resource').some(e=>e.name.endsWith('/api/file/reveal'))");
    await check("document.body.innerText.includes('文件不存在')");
    assert.equal(await ev('location.href'), originalUrl);
    await ev("document.querySelector('#messages details.thinking').open = true");
    await fx.cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:6,y:12,deltaX:0,deltaY:850});
    const geometry = await ev("({y:scrollY, top:document.querySelector('#appFrame').getBoundingClientRect().top, root:getComputedStyle(document.documentElement).overscrollBehaviorY, feed:getComputedStyle(document.querySelector('#messages')).overscrollBehaviorY})");
    assert.deepEqual(geometry, {y:0,top:0,root:'none',feed:'contain'});
    await meter();
    assert.match(await ev("document.querySelector('.ctx-pop-usage').textContent"),/479k/i);
    assert.match(await ev("document.querySelector('.ctx-pop-cache').textContent"),/60k.*75k.*80%/i);
    assert.match(await ev("document.querySelector('#contextMeter').title"),/60000.*2500/);
    assert.match(await ev("document.querySelector('.ctx-pop-src').textContent"),/按上次超限估算/);
    await ev("[...document.querySelectorAll('.ctx-chip')].find(x=>x.textContent==='1M').click()");
    await saved(1000000);
    await fx.cdp.send('Page.reload');
    await check("document.querySelector('#sessionTitle')?.textContent === 'Long context fixture'");
    await meter();
    assert.match(await ev("document.querySelector('.ctx-pop-src').textContent"),/手动锁定/);
    await ev("document.querySelector('.ctx-custom').value='750k';[...document.querySelectorAll('.ctx-chip')].find(x=>x.textContent==='应用').click()");
    await saved(750000);
    await meter();
    await ev("[...document.querySelectorAll('.ctx-chip')].find(x=>x.textContent==='自动').click()");
    await saved(479000);
    await meter();
    await ev("document.querySelector('.ctx-custom').value='3.5M';[...document.querySelectorAll('.ctx-chip')].find(x=>x.textContent==='应用').click()");
    await saved(3500000);
    await ev("const prompt=document.querySelector('#promptInput'); prompt.value='Continue the synthetic fixture'; prompt.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#sendBtn').click()");
    await check("performance.getEntriesByType('resource').some(e=>e.name.includes('"+route+"?fromIndex='))");
    const afterTurn = (await read('?view=transcript')).data.session;
    assert.equal(afterTurn.messages.at(-1).role,'assistant');
    assert.equal(afterTurn.messages.at(-1).usage.contextWindow,3500000);
    assert.ok(afterTurn.messages.length > count);
    console.log('LONG CONTEXT BROWSER: ALL PASS');
  } finally { await fx.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
