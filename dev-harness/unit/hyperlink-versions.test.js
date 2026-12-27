'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, viewFile } = require('../lib/motion-stage-fixture');

const ref=n=>'rlink:'+String(n).padStart(32,'0')+':0';
const made=(n,from,extra={})=>({ref:ref(n),type:'motion.clip',profile:'motion',thread:'a',at:n,work:{name:'Wave',from:from && {ref:ref(from)}},...extra});

test('only the page files a version and tag revisions preserve the decisions',async()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const source=name=>fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/src',name+'.js'),'utf8');
  const a={ref:ref(1),path:'clip',type:'motion.clip',sha256:'a'.repeat(64)};
  const row={run:a.ref.slice(6,38),identity:'local',digest:'b'.repeat(64),thread:'one',profile:'motion',artifacts:[a],updated:1};
  const records=new Map(),ctx={series:true,session:{id:'one'},recheckProject:async()=>true};
  const {create,books}=vm.runInNewContext(['04jbf-hyperlink-findings','04jbm-page-sentences','04jbn-hyperlink-names','04ju-hyperlink-catalog','04jub-hyperlink-shelf'].map(source).join('\n')+
    '\n;({create:createHyperLinkCatalog,books:HyperLinkShelf})',{
      path,RuyiHyperLinkModules:{ids:()=>[]},HyperLinkThreads:{pending:[]},HyperLinkTimeline:{resolveRef:async(_,id)=>id===a.ref?{row,a}:null},
      HyperLinkReceipts:{delivered:()=>true,problem:code=>({code}),bounded:Number.isSafeInteger,sha:value=>require('node:crypto').createHash('sha256').update(value).digest('hex')},
      runKeyedChain:(_,key,work)=>work(),fsp:{open:async()=>({close() {}}),readdir:async()=>[...records.keys()]},
      atomicWriteJson:async(file,entry)=>records.set(path.basename(file),entry)
    });
  const config={ctx,dir:'example',of:()=>({isMain:()=>true,onShelf:()=>true,makes:()=>true}),visible:()=>true,read:async(_,name)=>records.get(name)};
  const catalog=create(config),asTool=create({...config,ctx:{}});
  const request={track:'library',run:row.run,digest:row.digest,ref:a.ref,expectedRevision:0,work:{edition:{action:'use'}}};
  assert.equal((await asTool.save(request)).code,'range');
  assert.equal((await catalog.save(request)).ok,true);
  assert.equal((await catalog.save(request)).code,'conflict');
  assert.equal((await catalog.save({...request,expectedRevision:1,work:{name:'Wave'}})).ok,true);
  assert.equal((await catalog.save({...request,expectedRevision:2,work:{edition:{action:'take',file:'../file'}}})).code,'range');
  const book=await books.names({...config,catalog,rows:new Map([[row.run,row]]),files:[...records.keys()]});
  const [v]=book.series();
  assert.equal(v.work.name,'Wave');
  assert.equal(v.here,true);
  assert.equal(v.edits.length,1);
  assert.equal(v.edits[0].action,'use');
  assert.equal(book.labels(row,a).revision,2);
  assert.ok(!('edits' in book.work(row,a)));
});

test('completion order, same-name works, duplicate receipts, branches and separate thread numbers', async()=>{
  const {collectSeries,canJoin}=await load('hyperlink-versions.js');
  const index=[made(5,1),made(2),made(3,1),made(1,null,{file:'same'}),made(4,1,{thread:'b'}),made(6,1,{profile:'image'}),made(7,null,{file:'same'})];
  const {works,byRef}=collectSeries(index);
  assert.deepEqual(works.map(g=>[g.number,g.versions.length]),[[1,3],[2,1],[1,1],[3,1]]);
  assert.equal(byRef.get(ref(1)),byRef.get(ref(7)));
  assert.equal(byRef.get(ref(5)).source.version,1);
  assert.equal(works[0].cover.ref,ref(5));
  assert.equal(canJoin(works[0],works[1]),true);
  assert.equal(canJoin(works[0],works[2]),false);
  assert.equal(canJoin(works[0],works[3]),false);
});

test('filing revisions replay across pages without reusing a work or version number', async()=>{
  const {collectSeries,compareSet}=await load('hyperlink-versions.js');
  const index=[made(1,null,{edits:[{action:'use',at:3}]}),made(2,1,{edits:[{action:'split',at:7},{action:'join',ref:ref(1),at:11}]}),
    made(4),made(5,2),made(8,1),made(9),made(12,1)];
  const {works,byRef}=collectSeries(index.reverse()), [wave]=works;
  assert.deepEqual(works.map(g=>g.number),[1,2,4]);
  assert.deepEqual(wave.versions.map(v=>v.version),[1,3,4,5,6]);
  assert.equal(wave.cover.ref,ref(1));
  assert.deepEqual(compareSet(wave,byRef.get(ref(5))).map(v=>v.version),[1,3,6]);
  assert.equal(byRef.get(ref(5)).source.version,5);
});

test('taking one version keeps its file and holds the cover until released',async()=>{
  const {collectSeries}=await load('hyperlink-versions.js'), {workFile}=await load('work-names.js');
  const file=workFile({name:'Wave?',edition:'v1'},'glb','clip');
  assert.equal(file,'Wave-v1.glb');
  assert.equal(workFile({name:'挥手',edition:'第2版'},'npz','clip'),'挥手-第2版.npz');
  const edits=[{action:'take',file,at:2}], index=[made(1,null,{edits}),made(3,1)];
  const read=()=>collectSeries(index).works[0];
  assert.equal(read().cover.ref,ref(1));
  edits.push({action:'clear',at:4});
  assert.equal(read().cover.ref,ref(3));
  assert.equal(read().versions[0].fileName,file);
});

test('three views stop on the raised hand, with no change for a horizontal offset alone',async()=>{
  const {parseView}=await load('motion-stage-data.js'), {differences}=await load('motion-stage-difference.js');
  const scenes=await Promise.all([0,2,3].map(async x=>parseView(await viewFile({x}))));
  const person=scenes[2].characters[0], joint=person.joints.indexOf('right_wrist');
  assert.ok(joint>=0);
  person.offsets[(21*person.count+joint)*3+1]+=380;
  const diff=differences(scenes), weights=diff.weights(diff.at);
  assert.equal(diff.at,21/30);
  assert.ok(diff.readings[2].hand>diff.readings[1].hand);
  assert.equal(weights[1][0].some(Boolean),false);
  assert.equal(weights[2][0][8],0);
  assert.equal(weights[2][0][19],1);
  assert.equal(diff.weights(0)[2][0].some(Boolean),false);
  const {versionViews}=await load('motion-stage-poster.js');
  const views=versionViews(scenes,diff);
  assert.ok(views.every(v=>v.plan.frame===21 && v.view.eye===views[0].view.eye && v.view.target===views[0].view.target));
});

test('the grouped page loads an older version by ref, keeps it and reopens on that version',async t=>{
  const series=[made(1),made(2,1),made(3,1),made(4)].map(one=>({...one,here:true,edits:[],sha256:one.ref.slice(6,38).repeat(2)}));
  const items=series.map(({ref,sha256,work,type})=>({ref,work,type,sha256,run:ref.slice(6,38),digest:sha256,state:'done',role:'master',frames:60,joints:22,fps:30,
    catalog:{revision:0,tags:[],category:'',favorite:false}}));
  const calls=[];
  const page=require('../lib/page-dom').openPage({api:(url,{body:a})=>{
    calls.push(a);
    if (a.action==='library') return {ok:true,away:true,series:a.series?series:undefined,total:4,items:a.pieces?items.filter(v=>a.pieces.includes(v.ref)):items.slice(2)};
    if (a.action==='select') {
      series.find(v=>v.ref===a.ref).edits.push({...a.work.edition,at:10});
      return {ok:true};
    }
    return {ok:true};
  }});
  const {mountProject}=await page.load('hyperlink-project.js'), {setLocale}=await page.load('i18n.js');
  await Promise.all([setLocale('en-US'),page.load('hyperlink-motion.js'),page.load('hyperlink-collection.js')]);
  const body=page.add('div'), find=selector=>body.querySelector(selector);
  const settle=async()=>{ for (let i=0;i<12;i++) await page.wait(); };
  mountProject({sessionId:'test',thread:{},body,backdrop:body,foot:page.add('div'),onClose:close=>t.after(close)});
  await settle();
  assert.equal(body.querySelectorAll('.hl-card').length,2,body.textContent);
  find('[data-edition=unfold]').click();
  await settle();
  assert.deepEqual(calls.find(a=>a.pieces).pieces,[ref(1),ref(2)]);
  find('.hl-unfold [data-version="1"]').click();
  await settle();
  assert.equal(find('.hl-story [aria-current=true]').dataset.version,'1');
  await page.load('hyperlink-compare.js');
  find('[data-edition=compare]').click();
  await settle();
  assert.equal(body.querySelectorAll('.hl-column').length,3,body.textContent);
  find('[data-edition=back]').click();
  await settle();
  find('[data-edition=use]').click();
  await settle();
  assert.equal(calls.find(a=>a.action==='select').ref,ref(1));
  assert.deepEqual(calls.find(a=>a.action==='select').work.edition,{action:'use',number:1,version:1});
  assert.match(find('.hl-work-top').textContent,/Chosen/);
  find('[data-edition=back]').click();
  await settle();
  assert.match(find('.hl-card').textContent,/Chosen/);
});
