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
  const other={...a,path:'second',ref:a.ref.slice(0,-1)+'1'};
  const row={run:a.ref.slice(6,38),identity:'local',digest:'b'.repeat(64),thread:'one',profile:'motion',artifacts:[a,other],updated:1};
  const records=new Map(),ctx={series:true,session:{id:'one'},recheckProject:async()=>true};
  const {create,books}=vm.runInNewContext(['04jbf-hyperlink-findings','04jbm-page-sentences','04jbn-hyperlink-names','04ju-hyperlink-catalog','04jub-hyperlink-shelf'].map(source).join('\n')+
    '\n;({create:createHyperLinkCatalog,books:HyperLinkShelf})',{
      path,RuyiHyperLinkModules:{ids:()=>[]},HyperLinkThreads:{pending:[]},HyperLinkTimeline:{resolveRef:async(_,id)=>({row,a:row.artifacts.find(x=>x.ref===id)})},
      HyperLinkReceipts:{delivered:()=>true,problem:code=>({code}),bounded:Number.isSafeInteger,sha:value=>require('node:crypto').createHash('sha256').update(value).digest('hex')},
      runKeyedChain:(_,key,work)=>work(),fsp:{open:async()=>({close() {}}),readdir:async()=>[...records.keys()]},
      atomicWriteJson:async(file,entry)=>records.set(path.basename(file),entry)
    });
  const config={ctx,dir:'example',of:()=>({isMain:()=>true,onShelf:()=>true,makes:()=>true}),visible:()=>true,read:async(_,name)=>records.get(name)};
  const catalog=create(config),asTool=create({...config,ctx:{}});
  const readBook=()=>books.names({...config,catalog,rows:new Map([[row.run,row]]),files:[...records.keys()]});
  const expectedFiling=(await readBook()).series()[0].filing;
  const request={track:'library',run:row.run,digest:row.digest,ref:a.ref,expectedRevision:0,expectedFiling,work:{edition:{action:'use'}}};
  assert.equal((await asTool.save(request)).code,'range');
  assert.equal((await catalog.save(request,readBook)).ok,true);
  assert.equal((await catalog.save({...request,ref:other.ref},readBook)).code,'conflict');
  const filed=(await readBook()).series()[0].filing;
  assert.equal((await catalog.save({...request,expectedFiling:filed},readBook)).code,'conflict');
  assert.equal((await catalog.save({...request,expectedRevision:1,work:{name:'Wave'}})).ok,true);
  assert.equal((await catalog.save({...request,expectedRevision:2,work:{edition:{action:'take',file:'../file'}}})).code,'range');
  const book=await readBook();
  const [v]=book.series();
  assert.equal(v.work.name,'Wave');
  assert.equal(v.here,true);
  assert.equal(v.edits.length,1);
  assert.equal(v.edits[0].action,'use');
  assert.equal(book.labels(row,a).revision,2);
  assert.ok(!('edits' in book.work(row,a)));
  const rename=(expectedRevision,name)=>catalog.save({...request,expectedRevision,work:{name}});
  const firstName=[...records.values()].at(-1);
  firstName.updated=20;
  await rename(2,'Bow');
  await rename(3,'Wave');
  const again=[...records.values()].at(-1);
  again.updated=40;
  assert.ok((await catalog.save({...request,expectedRevision:4,expectedFiling:filed},readBook)).ok);
  const last=[...records.keys()].at(-1);
  records.set(last.replace('-5.json','-6.json'),null);
  const reopened=await readBook();
  assert.equal(reopened.series()[0].namedAt,40);
  assert.equal(reopened.labels(row,a).revision,6);
  assert.equal(reopened.series()[0].edits.length,2);
  const {identity,profile,run}=row;
  const catalogOnly={identity,profile,run,path:a.path,sha256:a.sha256,revision:7,updated:60,catalog:{category:'',tags:['Dance'],favorite:true}};
  records.set(last.replace('-5.json','-7.json'),catalogOnly);
  const relabelled=await readBook();
  assert.equal(relabelled.work(row,a).name,'Wave');
  assert.equal(relabelled.labels(row,a).favorite,true);
  assert.equal(relabelled.series()[0].filing,reopened.series()[0].filing);
  const duplicate={...row,run:ref(5).slice(6,38),thread:'other',updated:5,artifacts:[{...a,ref:ref(5)}]};
  const same=await books.names({...config,catalog,rows:new Map([[duplicate.run,duplicate],[row.run,row]]),files:[...records.keys()]});
  assert.equal(same.series().find(v=>v.ref===ref(5)).filing,same.series().find(v=>v.ref===a.ref).filing);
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

test('another receipt cannot move the original work to a different thread or erase its source',async()=>{
  const {collectSeries}=await load('hyperlink-versions.js');
  const index=[made(1),made(2,1,{file:'same',scope:'masters',here:true}),made(3,2),
    made(4,null,{file:'same',thread:'b',here:false})];
  const {works,byRef}=collectSeries(index);
  assert.equal(works.length,1);
  assert.equal(byRef.get(ref(2)).ref,ref(4));
  assert.equal(byRef.get(ref(2)).source.ref,ref(1));
  assert.equal(byRef.get(ref(3)).version,3);
});

test('taking one version keeps its file and holds the cover until released',async()=>{
  const {collectSeries}=await load('hyperlink-versions.js'), {workFile}=await load('work-names.js');
  const file=workFile({name:'Wave?',edition:'v1'},'glb','clip');
  assert.equal(file,'Wave-v1.glb');
  assert.equal(workFile({name:'挥手',edition:'第2版'},'npz','clip'),'挥手-第2版.npz');
  assert.equal(workFile({edition:'v1'},'npz','Ruyi-12345678-2'),'Ruyi-12345678-2-v1.npz');
  const edits=[{action:'take',file,at:2}], index=[made(1,null,{edits}),made(3,1)];
  const read=()=>collectSeries(index).works[0];
  assert.equal(read().cover.ref,ref(1));
  edits.push({action:'clear',at:4});
  assert.equal(read().cover.ref,ref(3));
  assert.equal(read().versions[0].fileName,file);
});

test('what was decided about a version stays when its file was gone and is checked again later',async()=>{
  const {collectSeries}=await load('hyperlink-versions.js');
  const taken=made(3,1,{edits:[{action:'take',file:'Wave-v2.glb',at:5}]}), index=[made(1),taken,made(4,1)];
  const seen=()=>{ const [work]=collectSeries(index).works; return [work.cover.ref,work.versions.find(v=>v.ref===ref(3)).fileName]; };
  assert.deepEqual(seen(),[ref(3),'Wave-v2.glb']);
  taken.at=50;   // the receipt was written again
  assert.deepEqual(seen(),[ref(3),'Wave-v2.glb']);
});

test('three views stop on the raised hand, with no change for a horizontal offset alone',async()=>{
  const {parseView}=await load('motion-stage-data.js'), {differences}=await load('motion-stage-difference.js');
  const scenes=await Promise.all([0,2,-3].map(async x=>parseView(await viewFile({x}))));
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
  const {lookAt,multiply,perspective,project}=await load('motion-stage-math.js'), {jointAt}=await load('motion-stage-data.js');
  const {eye,target}=views[0].view, matrix=multiply(perspective(32,4/3,.05,100),lookAt(eye,target));
  for (const scene of scenes) for (let i=0;i<person.count;i++) {
    const point=project(matrix,jointAt(scene.characters[0],scene.frames,21,i));
    assert.ok(point && point.x>0 && point.x<1 && point.y>0 && point.y<1,JSON.stringify(point));
  }
});

test('the grouped page loads an older version by ref, keeps it and reopens on that version',async t=>{
  const series=[made(1),made(2,1),made(3,1),made(4)].map(one=>({...one,here:true,edits:[],filing:'snapshot',sha256:one.ref.slice(6,38).repeat(2)}));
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
  assert.equal(calls.find(a=>a.action==='select').expectedFiling,'snapshot');
  assert.match(find('.hl-work-top').textContent,/Chosen/);
  find('[data-edition=back]').click();
  await settle();
  assert.match(find('.hl-card').textContent,/Chosen/);
});

test('picking a frame reaches the timeline and choosing A still works after switching players',async t=>{
  const page=require('../lib/page-dom').openPage(), {mountCollection}=await page.load('hyperlink-collection.js');
  const series=[made(1),made(2)], list=series.map(({ref})=>({ref,catalog:{revision:0}}));
  const life=new AbortController(), section=page.add('section');
  let detail, player, choose;
  const shell={memory:{},current:()=>true,renaming:()=>({renames:false}),away:()=>true,
    newDetail(){ detail?.abort(); detail=new AbortController(); return detail.signal; }};
  t.after(()=>{ detail?.abort(); life.abort(); section.remove(); });
  const panel={valid:()=>true,show(pane,row,local,ctx){ player=local; choose=ctx.choose; }};
  await mountCollection(section,{series,list,panel,shell,data:{},id:'motion',signal:life.signal,above:section,active:ref(2),activate(){}});
  player.pickedFrame={ref:ref(2),frame:14};
  assert.equal(shell.pickedFrame?.frame,14);
  player.newDetail();
  choose(ref(1));
  await Promise.resolve();
  assert.equal(shell.take.ref,ref(1));
});

test('word searches dim the other works while favorites exclude them',async t=>{
  const page=require('../lib/page-dom').openPage(), {mountCollection}=await page.load('hyperlink-collection.js');
  const series=[made(1),made(2),made(3,1)], panel={valid:()=>true,entry:()=>[],labels(){}};
  for (const filter of [{query:'wave'},{favorite:true}]) {
    const life=new AbortController(), section=page.add('section');
    t.after(()=>{ life.abort(); section.remove(); });
    const shell={memory:{},away:()=>false,current:()=>true,newDetail:()=>life.signal,query:async(_,args)=>({items:series.filter(x=>args.pieces.includes(x.ref))})};
    await mountCollection(section,{series,list:[series[0]],panel,shell,data:{total:1},id:'motion',signal:life.signal,above:section,
      wish:{...filter,offset:0,limit:20},filtered:true,activate(){}});
    assert.equal(section.querySelectorAll('.hl-card').length,filter.favorite?1:2);
    assert.equal(section.querySelectorAll('.hl-unmatched').length,filter.favorite?0:1);
  }
});
