'use strict';
const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');

let resolveWork, workFor, works;
before(async () => {
  ({ resolveWork, workFor } = await load('work-reference.js'));
  const { collectSeries } = await load('hyperlink-versions.js');
  const ref = n => 'rlink:' + String(n).padStart(32,'0') + ':0';
  const row = (n,name,change,from) => ({ ref: ref(n), thread: 'a', profile: 'motion', type: 'motion.clip', at: n,
    work: { name, change, from: from && { ref: ref(from) } } });
  ({ works } = collectSeries([
    row(1,'挥手','慢一点'),row(2,'挥手','开心一点 happy',1),row(3,'挥手','手再举高一点',2),
    row(4,'跑步','慢一点'),row(5,'Bowing','慢一点'),row(6,'走路','慢一点'),
  ]));
});

async function composer(page,input,id,options = {}) {
  const { createComposerDrafts } = await page.load('composer-drafts.js');
  const drafts = createComposerDrafts({ input, currentId:() => id, storage:null, tabStorage:null, pause:0, ...options });
  drafts.show();
  return drafts;
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const rejected = () => Object.assign(Error('refused'),{ status:409 });
const queued = steerId => ({ channel:'steer', queued:1, steerId, queueId:'queue-'+steerId });
const text = 'Make this one slower', file = { id:'clip', name:'clip.txt' };

async function writing(test) {
  const storage = require('../lib/page-dom').storage();
  let tray, id = 'test';
  const options = { currentId:() => id, storage, tabStorage:storage,
    filesOf:id => tray?.filesOf(id) || [], filesBack:(...args) => tray.filesBack(...args), filesGone:(...args) => tray.filesGone(...args) };
  const shelf = await openShelf(test,options), { page,drafts,series,input,t } = shelf;
  const { state } = await page.load('state.js'), { el } = await page.load('util.js');
  const fx = require('../lib/composer-race-fixture').fixture({ words:drafts, state, t, el, api:async () => ({ ok:true, session:state.currentSession }) });
  Object.assign(state,{ config:{}, attachments:[], sessionRelay:null, streaming:false });
  fx.nodes.promptInput = input;
  tray = (await page.load('attachment-tray.js')).createAttachmentTray();
  const go = next => { state.currentSession = { id:id=next, messages:[] }; document.dispatchEvent(new Event('ruyi:thread-shown')); };
  go(id);
  const work = version => ({ ref:series[version-1].ref, number:1, version, name:'挥手' });
  const put = (version = 1) => drafts.handBack(id,{ text, attachments:[file], work:version && work(version) });
  const steer = () => { state.streaming = true; state.sessionRelay = { sessionId:id, channel:'steer' }; };
  const send = () => fx.runtime.sendPrompt();
  const reload = () => composer(page,page.add('textarea'),id,options);
  return { ...shelf, fx,state,work,put,go,steer,send,reload,tray };
}

// way | attachments in the resulting draft | work (version, explicit removal or ask)
for (const [way,files,version] of [
  ['edit',1,1], ['imported',1,undefined], ['retry refused',1,1], ['retry imported refused',1,undefined], ['retry old refused',1,undefined], ['refused',1,1], ['removed then refused',1,null],
  ['withdraw',1,1], ['follow and withdraw',0,1], ['withdraw removed',1,null], ['accepted',0,undefined],
  ['clear',1,undefined], ['clear queue',0,undefined], ['copy',1,1], ['column',0,undefined], ['switch',1,1], ['reload',0,1], ['reload removed',0,null], ['flight reload',1,1], ['flight removed',1,null], ['failed file',1,1],
  ['rewind',1,1], ['joined same',1,1], ['joined different',1,undefined], ['old message',1,undefined],
]) test('draft / '+way, async test => {
  const { page,input,find,read,t,fx,state,drafts,work,tray,go,steer,send,reload } = await writing(test);
  find('[data-number="2"]').click();
  const { createChatRenderPrimitives,rewoundDraft } = await page.load('chat-render-primitives.js');
  const msg = { role:'user', turnSeq:1, content:text, attachments:[file], meta:way.includes('old') ? {} : { workRef:work(1), imported:way.includes('imported') } };
  const { el } = await page.load('util.js');
  let sending, source = drafts;
  const actions = createChatRenderPrimitives({ state,el,t,$:() => input,handBack:drafts.handBack,
    sendPrompt:(...args) => sending = fx.runtime.sendPrompt(...args) }).msgActions(msg);
  if (way.startsWith('joined') || way==='rewind') {
    const rows = way==='rewind' ? [msg] : [{ ...msg,overtaken:true },{ ...msg,attachments:[],meta:{ workRef:work(way==='joined same'?1:2) } }];
    drafts.handBack('test',{ text, ...rewoundDraft(rows,msg,1) });
  } else if (way.startsWith('retry')) actions.querySelector('[data-act="retry"]').click();
  else page.button(t('chat.editResend'),actions).click();
  if (way.includes('removed')) document.querySelector('.look-work-line button').click();
  if (way==='clear') page.type(input,'');
  else if (way==='copy') {
    const host = page.add('div','ownCopyLine');
    page.add('div','toastTray');
    page.api = (_, {body}) => body.look ? { offer:{ holder:{ title:'other' } } } : { moved:true,sessionId:'copy' };
    const copy = (await page.load('own-copy.js')).createOwnCopy({ drafts,filesBack:tray.filesBack,busy:()=>false,moved:r=>go(r.sessionId) });
    await copy.refresh(); await host.querySelector('button').onclick();
    assert.equal(drafts.draftOf('test'),'');
  } else if (way==='column') {
    const box = page.add('textarea');
    const column = (await page.load('steward-thread-composer.js')).createThreadComposer({ byId:()=>box,id:()=>'test',note(){},fail:assert.fail,after(){} });
    column.connect({ drafts, trayAt:tray.trayAt, filesGone:tray.filesGone });
    page.api = () => queued('column');
    await column.submit();
    assert.deepEqual(page.calls.at(-1).body.workRef,work(1));
  } else if (way.includes('refused') || way.startsWith('flight')) {
    sending ||= send();
    await tick();
    assert.deepEqual(fx.streams[0].body.workRef,version && work(version));
    assert.equal(input.value,'');
    if (way.startsWith('flight')) {
      source = await reload();
      source.seen('test',{ session:{ messages:[] } });
    }
    fx.streams[0].reject(rejected());
    await sending;
  } else if (way==='switch') { go('other'); assert.equal(input.value,''); go('test'); }
  else if (way.startsWith('reload')) { state.attachments = []; source = await reload(); }
  else if (way.includes('withdraw') || ['accepted','failed file','clear queue'].includes(way)) {
    steer();
    if (way.startsWith('follow')) {
      page.type(input,''); state.attachments = [];
      fx.runtime.followed.showWaiting([{ text,steerId:'one',files:[file],work:work(1) }]);
    } else { fx.response.resolve(queued('one')); await send(); }
    if (way.includes('withdraw') || way==='clear queue') await fx.win.cancelSteer(text,way==='clear queue',undefined,'one');
    else if (way==='failed file') drafts.seen('test',{ type:'steered',queueId:'queue-one',failedAttachmentIds:[file.id] });
  }
  const words = ['accepted','failed file','clear','clear queue','column'].includes(way) ? '' : way.startsWith('joined') ? text+'\n\n'+text : text;
  const row = source.snapshot(state.currentSession.id);
  assert.deepEqual({ ...row,attachments:row.attachments.map(({id,name}) => ({id,name})) },{ text:words, attachments:files ? [file] : [], work:version && work(version) });
  if (words && source===drafts && way!=='copy') {
    const open = version === undefined && !way.startsWith('joined') ? { ref:works[1].cover.ref, number:2, name:'跑步', version:1 } : undefined;
    assert.deepEqual(read(),version ? work(version) : open);
    if (version===undefined && !open) assert.ok(document.querySelector('.look-work-line .hl-thumb'));
    if (['edit','old message','imported'].includes(way)) {
      page.type(input,input.value+' please');
      assert.deepEqual(read(),version ? work(version) : open);
    }
    steer(); fx.response = { promise:Promise.resolve({ channel:'answer',said:'' }) };
    const again = send(); await tick();
    assert.deepEqual(fx.calls.at(-1).body.workRef,open ?? (version && work(version)));
    await again;
    assert.equal(read()?.number,2);
  }
});

test('numbers come from the shelf, and a number with two meanings requires a choice', () => {
  const [wave,,bow] = works;
  assert.deepEqual(resolveWork('第三个',works),[bow.cover]);
  assert.deepEqual(resolveWork('第三个',works,wave.cover),[bow.cover,wave.cover]);
  assert.deepEqual(resolveWork('第三版',works,wave.cover),[wave.cover]);
  assert.deepEqual(resolveWork('第 3 版',works),[]);
  assert.deepEqual(resolveWork('第一个',works,wave.versions[0]),[wave.cover,wave.versions[0]]);
  assert.deepEqual(resolveWork('第二个',works,works[1].cover),[works[1].cover]);
  assert.deepEqual(resolveWork('Version 2',works,wave.cover),[wave.versions[1]]);
  assert.deepEqual(resolveWork('the third one',works,wave.cover),[bow.cover,wave.cover]);
  assert.deepEqual(resolveWork('the third work',works,wave.cover),[bow.cover]);
  assert.deepEqual(resolveWork('第十二件',[{ ...bow, number: 12 }]),[bow.cover]);
  assert.deepEqual(resolveWork('第三版和第一个',works,wave.cover),[]);
  assert.deepEqual(resolveWork('第九版',works,wave.cover),[]);
});

test('quoted descriptors use actual words, with no action inferred', () => {
  const [wave,,bow] = works;
  assert.deepEqual(resolveWork('开心的那个',works),[wave.versions[1]]);
  assert.deepEqual(resolveWork('the happy one',works),[wave.versions[1]]);
  assert.deepEqual(resolveWork('The bowing one',works),[bow.cover]);
  assert.deepEqual(resolveWork('the bow one',works),[]);
  assert.equal(resolveWork('慢一点的那个再慢一点',works).length,4);
  assert.deepEqual(resolveWork('拿枪的那个',works),[]);
  for (const text of ['手再举高一点','Raise the hand','']) assert.equal(resolveWork(text,works),null);
  for (const text of ['再来一个跑步','/compact','Make a new one']) assert.deepEqual(resolveWork(text,works,wave.cover),[]);
});

test('polite requests for new work do not refer to the open version', () => {
  const open = works[0].cover;
  for (const text of ['Please create a new animation.', 'Could you please make a new clip?', 'Can you create a new work?',
    "I'd like you to create a new animation.", '请新建动画', '麻烦再来一个', '帮我做一个新的', '请你新建', '能不能帮我新建动画'])
    assert.equal(workFor(text,{ groups:works, open }).work?.ref,undefined,text);
  for (const text of ['Please make this one slower', '请你把这个改慢一点'])
    assert.equal(workFor(text,{ groups:works, open }).work.ref,open.ref,text);
});

test('this one means the open version, even if a different work happens to be called This', () => {
  const open = works[0].versions[0], groups = [...works,{ ...works[1], name:'This' }];
  for (const text of ['This one','Make this one slower','Please change this one','把这个改慢一点'])
    assert.equal(resolveWork(text,groups,open),null,text);
  for (const text of ['the happy one and the third one','the third one and the happy one','this one and work 2','第一个和这个'])
    assert.deepEqual(resolveWork(text,works,open),[],text);
});

test('the message only takes a visible unambiguous choice from its own shelf', async test => {
  const series = shelfRows(), foreign = { ...series[0], here:false, ref:'rlink:' + 'b'.repeat(32) + ':0' };
  let progress = [], count;
  const { page,t,input,host,shelf,read,life,box,workReference } = await setupShelf(test,() => ({ series:[foreign,...series],making:progress }),{},[],n => count=n,'zh-CN');
  const find = selector => document.querySelector(selector);
  shelf.files(2);
  await shelf.refresh();
  assert.equal(count,4);
  assert.equal(host.querySelectorAll('.look-work-card').length,4);
  page.type(input,'第三个');
  assert.equal(read().number,3);
  page.type(input,'慢一点的那个再慢一点');
  assert.equal(read(),undefined);
  assert.equal(box.querySelectorAll('.hl-thumb').length,3);
  find('.look-work-line button').click();
  assert.equal(read().number,1);
  assert.equal(read().version,1);
  page.type(input,'');
  find('.look-work-card').click();
  assert.equal(read().version,3);
  page.type(input,'第三个');
  assert.equal(read(),undefined);
  assert.equal(box.querySelectorAll('.hl-thumb').length,2);
  page.type(input,'第三版');
  assert.equal(read().ref,series[2].ref);
  assert.equal(workReference.read('other',input.value),undefined);
  page.type(input,'拿枪的那个');
  assert.equal(read(),undefined);
  page.type(input,'开心的那个');
  assert.deepEqual(read(),{ number:1, version:2, name:'挥手', ref:series[1].ref });
  find('.look-work-line button').click();
  assert.equal(read(),undefined);
  page.type(input,'');
  page.type(input,'第 2 版');
  assert.equal(read().ref,series[1].ref);
  find('.look-work-line button').click();
  progress = [{ run:'d'.repeat(32), work:{ name:'握手' }, progress:.46, state:'running', kind:'running' }];
  await shelf.refresh();
  assert.equal(read(),undefined);
  const same = find('.look-work-player');
  progress[0].progress = .58;
  await shelf.refresh();
  assert.equal(find('.look-work-player'),same);
  page.type(input,'');
  find('.look-work-back').click();
  assert.equal(document.activeElement.dataset.number,'1');
  assert.ok(find('.look-work-job').textContent.includes('58%'));
  page.type(input,'第三个');
  assert.equal(read().number,3);
  page.button(t('tool.files'),host).click();
  assert.equal(read(),undefined);
  page.button(t('works.title'),host).click();
  assert.equal(read().number,3);
  life.abort();
  assert.equal(find('.look-work-line'),null);
  assert.equal(read(),undefined);
});

async function setupShelf(test,query,options,items=[],report=()=>{},locale='en-US') {
  const page = require('../lib/page-dom').openPage(), { mountWorks } = await page.load('look-works.js');
  const { make } = (await page.load('look-moves.js')).createMoves();
  const { t, setLocale } = await page.load('i18n.js');
  await setLocale(locale);
  const box = page.add('div','','composer');
  page.add('div','','look-above',box);
  const input = page.add('textarea','promptInput','',box), host = page.add('div');
  const button = (key,onclick) => Object.assign(make('button','look-word',{},t(key)),{ onclick });
  const drafts = await composer(page,input,'test',options);
  const life = new AbortController();
  test.after(() => life.abort());
  const shelf = mountWorks({ host,make,button,sessionId:'test',current: () => true,signal:life.signal,running: () => false,
    query: (_,params,signal) => params.threadOnly ? query(signal) : { items }, report });
  return { page,shelf,host,input,drafts,box,life,workReference:drafts.line,read:() => drafts.line.read('test',input.value),find: selector => host.querySelector(selector),t };
}

const shelfRows = () => works.flatMap(g => g.versions.map(({ ref,work,at,profile,type }) => ({ ref,work,at,profile,type,here:true })));
async function openShelf(test,options) {
  const series = shelfRows(), fx = await setupShelf(test,() => ({series}),options);
  fx.shelf.files(1);
  await fx.shelf.refresh();
  return { ...fx, series };
}

test('a frame edit stays with its version through version changes, Back and Files', async test => {
  const { page,input,find,host,t,read,series } = await openShelf(test);
  const { state } = await page.load('state.js'), { workbenchThread } = await page.load('hyperlink-open.js');
  state.currentSession = { id:'test' };
  test.after(() => { state.currentSession = null; });
  find('.look-work-card').click();
  find('.look-work-card').click();
  const edit = t('look.work.raise',{ frame:21,part:'left hand',cm:5 });
  workbenchThread().draft(edit,{ workRef:read() });
  assert.equal(read().ref,series[0].ref);
  page.type(input,edit + ' Match the speed of work 2.');
  assert.equal(read()?.ref,series[0].ref);
  host.querySelectorAll('.look-work-card')[1].click();
  assert.equal(read()?.ref,series[0].ref);
  find('.look-work-back').click();
  page.button(t('tool.files'),host).click();
  assert.equal(read()?.ref,series[0].ref);
  page.button(t('works.title'),host).click();
  find('[data-number="2"]').click();
  page.type(input,edit + ' Match the speed of work 2.');
  assert.equal(read()?.ref,series[0].ref);
  page.type(input,'');
  assert.equal(read().number,2);
});

test('opening a version asks again if a number now has two meanings', async test => {
  const { page,input,find,read } = await openShelf(test);
  page.type(input,'第二个');
  assert.equal(read().number,2);
  find('.look-work-card').click();
  assert.equal(read(),undefined);
  assert.equal(document.querySelectorAll('.look-work-line .hl-thumb').length,2);
  document.querySelector('.look-work-line button').click();
  page.type(input,'第二个再慢一点');
  assert.equal(read()?.number,2);
  page.type(input,'');
  assert.equal(read().number,1);
});

for (const words of ['', 'This one']) test('removal through refresh and navigation / '+words, async test => {
  const { page,input,find,read,series,shelf } = await openShelf(test);
  find('[data-number="1"]').click();
  page.type(input,words);
  document.querySelector('.look-work-line button').click();
  series.at(-1).at++;
  await shelf.refresh();
  assert.equal(read(),undefined);
  find('.look-work-back').click();
  find('[data-number="2"]').click();
  assert.equal(read()?.number,words ? undefined : 2);
  page.type(input,'');
  page.type(input,'This one');
  assert.equal(read()?.number,2);
});

test('ordinals describing parts of the third work keep its reference', async test => {
  const { page,input,find,read } = await openShelf(test);
  find('[data-number="3"]').click();
  for (const words of ['让第二个角色跳起来','把第 2 个 人物移到左边','第二个镜头拉近','放慢第二个动作']) {
    page.type(input,words);
    assert.equal(read()?.number,3,words);
  }
  for (const words of ['第二个','第二个作品','让第二个慢一点','第二件作品']) {
    page.type(input,words);
    assert.equal(read()?.number,2,words);
  }
});

test('each prefix and a paste give the same line and outgoing work', async test => {
  const series = shelfRows().filter((_,i) => i !== 1 && i !== 2);
  for (let n=5;n<=12;n++) series.push({ ...series[0], work:{ name:'Move '+n }, at:n+10, ref:'rlink:'+String(20+n).padStart(32,'0')+':0' });
  const { shelf,find,page,input,box,drafts,read } = await setupShelf(test,() => ({series}));
  await shelf.refresh();
  find('[data-number="3"]').click();
  const { works:groups } = (await page.load('hyperlink-versions.js')).collectSeries(series), open = groups[2].cover;
  function check(words) {
    page.type(input,words);
    const work = read();
    assert.equal(drafts.snapshot('test').work,undefined);
    assert.deepEqual(work,workFor(words,{ groups,open }).work,words);
    assert.deepEqual(drafts.capture('test',words,[]).work,work,words);
    return [work,box.querySelector('.look-work-line').textContent];
  }
  for (const words of ['', '第三个','第三版','第 3 版','第一个','第二个','Version 2','the third one','the third work','第十二件',
    '第三版和第一个','第九版','开心的那个','the happy one','The bowing one','the bow one','慢一点的那个再慢一点','拿枪的那个',
    '手再举高一点','Raise the hand','再来一个跑步','/compact','Make a new one','This one',text,'Please change this one','把这个改慢一点',
    'the happy one and the third one','the third one and the happy one','this one and work 2','第一个和这个',
    '第 2 版','第二个再慢一点','让第二个角色跳起来','把第 2 个 人物移到左边','第二个镜头拉近',
    '放慢第二个动作','第二个作品','让第二个慢一点','第二件作品','Work 12, slower','第三个和第一个','Work 1, slower',
    'Work 3, slower','Change work 2','Match the speed of work 2.','Make that one slower']) {
    const pasted = check(words);
    let typed;
    for (let i=0;i<=words.length;i++) typed = check(words.slice(0,i));
    assert.deepEqual(typed,pasted,words);
  }
  assert.equal(check('让第二个角色跳起来')[0].number,3);
  assert.equal(check('Work 12, slower')[0].number,12);
  assert.equal(check('第三个和第一个')[0],undefined);
});

function replace(page,box,words) {
  box.setSelectionRange(0,box.value.length);
  page.fire(box,'beforeinput');
  page.type(box,words);
}

test('removal survives replacement until a version is selected', async test => {
  const { input,page,find,read,drafts } = await openShelf(test);
  find('.look-work-card').click();
  page.type(input,'This one');
  document.querySelector('.look-work-line button').click();
  replace(page,input,'Work 2');
  assert.equal(drafts.capture('test',input.value,[]).work,null);
  find('.look-work-card[aria-current]').click();
  assert.equal(read().number,1);
  assert.deepEqual(drafts.capture('test',input.value,[]).work,read());
});

test('a joined file uses the current label, including after restoration', async test => {
  const series = [shelfRows()[0],shelfRows()[3]];
  const { input,shelf,drafts,read,t,box } = await setupShelf(test,() => ({series}));
  await shelf.refresh();
  const old = { ref:series[1].ref, number:2, version:1, name:'跑步' };
  const restore = () => drafts.handBack('test',{ text, work:old, attachments:[] });
  restore();
  assert.deepEqual(read(),old);
  series[1].edits = [{ action:'join',ref:series[0].ref,at:200 }];
  await shelf.refresh();
  const joined = { ...old, number:1, version:2, name:'挥手' };
  for (const again of [false,true]) {
    if (again) restore();
    assert.deepEqual(read(),joined);
    assert.deepEqual(drafts.capture('test',input.value,[]).work,joined);
    assert.equal(box.querySelector('.look-work-line span').title,t('look.work.reference',{ n:1,name:'挥手',version:2 }));
  }
});

test('the closed shelf never sends a guess and still shows a removable pin', async test => {
  const { life,box,page,input,read,drafts,put,work } = await writing(test);
  page.type(input,'Work 1');
  assert.equal(read().number,1);
  life.abort();
  replace(page,input,'Work 2');
  assert.equal(drafts.capture('test',input.value,[]).work,undefined);
  page.type(input,'');
  put();
  assert.deepEqual(read(),work(1));
  box.querySelector('.look-work-line button').click();
  assert.equal(drafts.capture('test',input.value,[]).work,null);
});

test('an invisible line or a stale label never supplies a guess', async test => {
  const { page,input,box,drafts } = await openShelf(test);
  page.type(input,'Work 1');
  box.classList.add('hidden');
  assert.equal(drafts.capture('test',input.value,[]).work,undefined);
  box.classList.remove('hidden');
  input.value = 'Work 2';
  assert.equal(drafts.capture('test',input.value,[]).work,undefined);
});

test('removing a reference in an empty box keeps all 40 written drafts and their copies', async test => {
  const storage = require('../lib/page-dom').storage();
  const saved = Object.fromEntries(Array.from({ length:40 },(_,i) => ['thread-'+i,'draft '+i]));
  storage.setItem('wcw.drafts',JSON.stringify(saved));
  const { find,box,drafts,page,input } = await openShelf(test,{ storage });
  const updates = [];
  await drafts.restore(async (_,options) => {
    const { changes } = JSON.parse(options.body);
    if (changes) updates.push(changes);
    return { root:'here', entries:{} };
  });
  updates.length = 0;
  find('[data-number="1"]').click();
  box.querySelector('.look-work-line button').click();
  assert.equal(drafts.snapshot('test').work,null);
  assert.deepEqual(JSON.parse(storage.getItem('wcw.drafts')),saved);
  assert.equal(drafts.draftOf('thread-0'),saved['thread-0']);
  assert.ok(updates.every(change => !Object.keys(saved).some(id => id in change)));
  page.type(input,'another draft');
  assert.equal(drafts.snapshot('test').work,null);
  assert.equal(Object.keys(JSON.parse(storage.getItem('wcw.drafts'))).length,40);
  assert.equal(updates.at(-1)['thread-0'].text,'');
});

test('a rejected steer cannot pin work 1 over a number edited to work 2', async test => {
  const { page,input,read,steer,send,fx } = await writing(test);
  page.type(input,'Work 1, slower');
  steer();
  const first = send(); await tick();
  input.setSelectionRange(5,6); page.fire(input,'beforeinput');
  page.type(input,'Work 2, slower');
  assert.equal(read().number,2);
  fx.response.reject(rejected()); await first;
  fx.response = { promise:Promise.resolve(queued('two')) };
  await send();
  assert.deepEqual(fx.calls.map(c => [c.body.message,c.body.workRef.number]),[['Work 1, slower',1],['Work 2, slower',2]]);
});

test('a file removed from the tray during a refused steer stays out of the retry', async test => {
  const { page,put,steer,send,fx,state } = await writing(test);
  const tray = page.add('div','attachmentTray');
  put(); steer();
  const first = send(); await tick();
  tray.querySelector('.attach-x').click();
  assert.equal(state.attachments.length,0);
  fx.response.reject(rejected()); await first;
  const after = state.attachments.length;
  fx.response = { promise:Promise.resolve(queued('two')) };
  await send();
  assert.deepEqual([after,...fx.calls.map(c => c.body.attachments.map(f => f.id))],[0,['clip'],[]]);
});

test('removing a returned file also excludes it from an older refusal', async test => {
  const { page,put,steer,send,drafts,work,fx,state } = await writing(test);
  const tray = page.add('div','attachmentTray');
  put(); steer();
  const first = send(), earlier = fx.response; await tick();
  drafts.choose('test',work(2));
  fx.response = Promise.withResolvers();
  const second = send(); await tick();
  fx.response.reject(rejected()); await second;
  tray.querySelector('.attach-x').click();
  earlier.reject(rejected()); await first;
  fx.response = { promise:Promise.resolve(queued('two')) };
  await send();
  assert.deepEqual(drafts.snapshot('test').work,work(1));
  assert.equal(state.attachments.length,0);
});

test('a failed queued file leaves the next send and its explicit removal intact', async test => {
  const { page,input,box,find,put,steer,send,fx,state,drafts } = await writing(test);
  put(); steer();
  fx.response.resolve(queued('one')); await send();
  find('[data-number="2"]').click();
  page.type(input,'Explain this');
  box.querySelector('.look-work-line button').click();
  fx.response = Promise.withResolvers();
  const second = send(); await tick();
  assert.equal(fx.calls[1].body.workRef,null);
  const turn = { eventLines:[],eventChars:0,queued:[...fx.runtime.steerPendingList] };
  fx.runtime.followed.rememberTurnLine(turn,JSON.stringify({ type:'steered',queueId:'queue-one',steerId:'one',failedAttachmentIds:[file.id] }),'test');
  const waiting = [drafts.pending('test'),drafts.snapshot('test').work,input.value];
  fx.response.resolve(queued('two')); await second;
  assert.deepEqual(waiting,[true,null,'Explain this']);
  assert.equal(input.value,'');
  assert.deepEqual(state.attachments.map(f => f.id),['clip']);
});

test('a rejected steer restores the displayed version after the shelf closes', async test => {
  const { page,input,life,read,steer,send,fx,drafts } = await writing(test);
  page.type(input,'Work 1');
  const pinned = read();
  steer();
  const first = send(); await tick();
  life.abort();
  fx.response.reject(rejected()); await first;
  page.type(input,input.value+' Match work 2.');
  assert.deepEqual(read(),pinned);
  assert.deepEqual(drafts.capture('test',input.value,[]).work,pinned);
});

for (const change of ['partial','replace','remove']) test('column only sends the pin it displays / '+change, async test => {
  const { page,drafts,put,work } = await writing(test);
  const host = page.add('div'), row = page.add('div','','',host), input = page.add('textarea','stewardDrawerInput','',row);
  const column = (await page.load('steward-thread-composer.js')).createThreadComposer({
    byId:id => document.getElementById(id),id:()=>'test',note(){},fail:assert.fail,after(){} });
  column.bind(row);
  column.connect({ drafts });
  put();
  assert.ok(host.querySelector('.look-work-line span').title.includes('挥手'));
  if (change==='partial') page.type(input,input.value+' Match the speed of work 2.');
  else if (change==='replace') replace(page,input,'Change work 2');
  else host.querySelector('.look-work-line button').click();
  assert.equal(!!host.querySelector('.look-work-line'),change==='partial');
  page.api = () => queued('column');
  await column.submit();
  assert.deepEqual(page.calls.at(-1).body.workRef,change==='partial' ? work(1) : change==='remove' ? null : undefined);
});

for (const change of ['replacement','same prefix','partial','rewrite','choice']) test('receipt consumes just its own objects / '+change, async test => {
  const { page,input,fx,put,steer,send,state,drafts,work } = await writing(test);
  put(); steer();
  const first = send(); await tick();
  const words = change==='replacement' ? 'Change work 2' : change==='rewrite' ? 'Please '+text : text+' again';
  if (change==='partial' || change==='rewrite') page.type(input,words);
  else if (change==='choice') drafts.choose('test',work(2));
  else replace(page,input,words);
  const late = { id:'b', name:'b.txt' };
  state.attachments.push(late);
  fx.response.resolve(queued('one')); await first;
  assert.equal(input.value,change==='partial' ? 'again' : change==='choice' ? text : words);
  assert.deepEqual(state.attachments,[late]);
  assert.equal(state.attachments[0],late);
  assert.deepEqual(drafts.snapshot('test').work,change==='choice' ? work(2) : undefined);
  fx.response = { promise:Promise.resolve(queued('two')) };
  await send();
  assert.deepEqual(fx.calls.map(c => c.body.attachments.map(f => f.id)),[['clip'],['b']]);
});

test('a text-only answer hides the work line until the composer returns to messages', async test => {
  const { page,input,find,read } = await openShelf(test);
  const { questions,sayToThread } = await page.load('thread-say.js'), saved = { ...questions };
  const { createAskSeats } = await page.load('ask-seats.js'), calls = [];
  page.add('div','messages');
  document.documentElement.setAttribute('data-look','next');
  const seats = createAskSeats({ state:{currentSession:{id:'test'}}, title:item => item.sessionId,
    api:async (url,options) => { calls.push([url,JSON.parse(options.body)]); return { ok:true,delivered:true }; },
    queue:() => ({ redraw() {} }), drafts:new Map(), settle:item => { seats.forget(item.id); seats.paint([]); } });
  test.after(() => { document.documentElement.removeAttribute('data-look'); Object.assign(questions,saved); });
  find('.look-work-card').click();
  const line = () => document.querySelector('.look-work-line');
  assert.equal(line().hidden,false);
  seats.paint([{ type:'question',id:'one',sessionId:'test',payload:{ questions:[{ question:'Which version?' }] } }]);
  assert.equal(line().hidden,true);
  page.type(input,'This one');
  assert.equal(read(),undefined);
  find('.look-work-card').click();
  assert.equal(line().hidden,true);
  const sent = await sayToThread({ sessionId:'test',message:input.value,workRef:read(),begun:Date.now()+1000 });
  assert.equal(sent.channel,'answer');
  assert.equal(calls[0][0],'/api/chat/answer');
  assert.equal(calls[0][1].answers[0].otherText,'This one');
  assert.equal(calls[0][1].workRef,undefined);
  page.type(input,'');
  assert.equal(read().version,1);
});

test('partial edits keep the sent work and replacing the whole sentence asks the shelf', async test => {
  const { page,input,find,read,put,work } = await writing(test);
  find('[data-number="2"]').click();
  const workRef = work(1);
  const targets = [];
  for (const words of ['Work 3, slower','Make a new one']) {
    put();
    input.setSelectionRange(5,9);
    page.fire(input,'beforeinput');
    page.type(input,'Make that one slower');
    assert.deepEqual(read(),workRef);
    input.setSelectionRange(input.value.length);
    page.fire(input,'beforeinput');
    page.type(input,input.value + '. Match work 3.');
    assert.deepEqual(read(),workRef);
    input.setSelectionRange(0,input.value.length);
    page.fire(input,'beforeinput');
    page.type(input,words);
    targets.push(read()?.number);
    page.type(input,'');
  }
  assert.deepEqual(targets,[3,undefined]);
});

for (const [from,to] of [[1,2],[2,1]]) test('an automatic cover change cannot redirect or repeat a send from '+from, async test => {
  const { page,input,find,series,shelf,read,send,steer,fx } = await writing(test);
  find('[data-number="'+from+'"]').click();
  page.type(input,text);
  find('.look-work-back').click(); find('[data-number="'+to+'"]').click();
  assert.equal(read().number,to);
  page.type(input,''); find('.look-work-back').click(); page.type(input,'Work 1, slower');
  steer();
  const first = send();
  series[0].edits = [{ action:'use',at:100 }];
  await shelf.refresh();
  assert.equal(read().ref,series[0].ref);
  await send();
  series.splice(2,1);
  await shelf.refresh();
  assert.equal(read().ref,series[0].ref);
  await send();
  fx.response.resolve(queued('first')); await first;
  assert.deepEqual(fx.calls.map(c => c.body.workRef.ref),[works[0].cover.ref]);
});

for (const [order,kept] of [['accept',1],['refuse',1],['accept',2],['refuse',2],['reverse',2]]) test('two versions with equal words and files / '+order+' / keep '+kept, async test => {
  const { fx,find,host,send,put,steer,drafts,work,state,t } = await writing(test);
  find('[data-number="1"]').click();
  put(); steer();
  const replies = [1,2].map(() => Promise.withResolvers());
  fx.response = replies[0];
  const one = send(); await tick();
  host.querySelectorAll('.look-work-card')[1].click();
  fx.response = replies[1];
  const two = send(); await tick();
  assert.deepEqual(fx.calls.map(c => c.body.workRef),[work(1),work(2)]);
  if (order==='reverse') {
    replies[1].resolve(queued('two')); await two;
    replies[0].resolve(queued('one')); await one;
    const labels = fx.nodes.composerHint.children[0].querySelectorAll('.steer-queue-text');
    assert.deepEqual(Array.from(labels,l => l.textContent),[2,1].map(version => t('look.work.reference',{ n:1,name:'挥手',version })+' · '+text));
    await fx.win.cancelSteer(text,false,undefined,'two');
  } else {
    const sent = [one,two], accept = async () => { replies[2-kept].resolve(queued('ok')); await sent[2-kept]; };
    if (order==='accept') await accept();
    replies[kept-1].reject(rejected()); await sent[kept-1];
    if (order==='refuse') await accept();
  }
  assert.deepEqual(drafts.snapshot('test').work,work(kept));
  assert.equal(drafts.draftOf('test'),text);
  assert.equal(state.attachments[0].id,'clip');
});

test('a new choice made during a single refusal does not queue an old retry', async test => {
  const { fx,put,steer,send,drafts,work,input } = await writing(test);
  put(); steer();
  const first = send(); await tick();
  drafts.choose('test',work(2));
  fx.response.reject(rejected()); await first;
  assert.deepEqual(drafts.snapshot('test').work,work(2));
  fx.response = { promise:Promise.resolve(queued('two')) };
  await send();
  assert.equal(input.value,'');
});

for (const order of [[1,2,3],[3,1,2],[2,3,1]]) test('two refused versions remain separately available / '+order, async test => {
  const { fx,put,steer,send,drafts,work,state,input,t } = await writing(test);
  put(); steer();
  const replies = [], requests = [];
  for (const version of [1,2,3]) {
    drafts.choose('test',work(version));
    fx.response = Promise.withResolvers();
    replies.push(fx.response);
    requests.push(send()); await tick();
  }
  assert.deepEqual(fx.calls.map(c => c.body.workRef.version),[1,2,3]);
  for (const version of order) {
    if (version === 3) replies[2].resolve(queued('three'));
    else replies[version-1].reject(rejected());
    await requests[version-1];
  }
  for (const version of [1,2]) assert.ok(fx.toasts.some(([message]) => message.includes(t('look.work.reference',{ n:1,name:'挥手',version }))));
  assert.deepEqual(Array.from(fx.runtime.steerPendingList,row => row.draft.work.version),[3]);
  const retries = order[0] === 3 ? [1,2] : [2,1];
  for (const version of retries) {
    assert.deepEqual(drafts.snapshot('test').work,work(version));
    assert.equal(input.value,text);
    assert.deepEqual(state.attachments.map(f => f.id),['clip']);
    fx.response = { promise:Promise.resolve(queued('retry-'+version)) };
    await send();
  }
  assert.deepEqual(fx.calls.map(c => c.body.workRef.version),[1,2,3,...retries]);
  assert.equal(input.value,'');
});

async function overlap(test) {
  const scene = await writing(test), { fx,page,input,steer,send } = scene;
  steer();
  async function press(n) {
    replace(page,input,'Work '+n+', slower');
    const reply = fx.response = Promise.withResolvers();
    const sent = send(); await tick();
    return async ok => { if (ok) reply.resolve(queued(String(n))); else reply.reject(rejected()); await sent; };
  }
  const first = await press(1), second = await press(2);
  await first(false);
  assert.equal(input.value,'Work 2, slower');
  return { ...scene,press,second };
}

test('an accepted manual retry retires the earlier refusal', async test => {
  const { fx,press,second,input,drafts } = await overlap(test);
  const retry = await press(1);
  await second(true);
  await retry(true);
  assert.deepEqual(fx.calls.map(c => c.body.workRef.number),[1,2,1]);
  assert.equal(input.value,'');
  assert.equal(drafts.snapshot('test').work,undefined);
});

test('a manual retry refused again leaves just one copy to send', async test => {
  const { press,second,input } = await overlap(test);
  const retry = await press(1);
  await retry(false);
  await second(true);
  assert.equal(input.value,'Work 1, slower');
  const again = await press(1);
  await again(true);
  assert.equal(input.value,'');
});

test('a superseded retry consumes one refusal with matching words, version and upload', async test => {
  const { drafts,work,input,state } = await writing(test);
  const row = (version,id,words=text) => ({ text:words, work:work(version), attachments:[{ ...file,id }] });
  const copies = [row(1,'a'),row(1,'a'),row(1,'a')];
  const others = [row(2,'a'),row(1,'b'),row(1,'a','Other words')];
  const refused = [...copies,...others];
  const start = draft => { drafts.write('test',draft); return drafts.sending('test',draft); };
  refused.forEach(start);
  const next = start(row(3,'c'));
  for (const draft of refused) drafts.release('test',draft,true,true);
  const retry = start(row(1,'a')), last = start(row(3,'d'));
  for (const draft of [next,retry,last]) drafts.gone('test',draft);
  const resend = () => drafts.sending('test',drafts.capture('test',input.value,state.attachments.slice()));
  for (const draft of [...others.reverse(),copies[1],copies[0]]) {
    assert.deepEqual(drafts.snapshot('test'),draft);
    if (draft === copies[1]) drafts.release('test',resend(),true);
    drafts.gone('test',resend());
  }
  assert.equal(input.value,'');
  assert.deepEqual(state.attachments,[]);
});

for (const composing of [false,true]) test('clearing a refusal reveals the next one in its thread / IME '+composing, async test => {
  const { page,input,second,go,read } = await overlap(test);
  await second(false);
  go('other');
  assert.equal(input.value,'');
  go('test');
  assert.equal(input.value,'Work 2, slower');
  input.focus();
  if (composing) page.fire(input,'compositionstart');
  replace(page,input,'');
  if (composing) {
    assert.equal(input.value,'');
    page.fire(input,'compositionend');
    await page.wait();
  }
  assert.equal(input.value,'Work 1, slower');
  assert.equal(read().number,1);
  replace(page,input,'');
  assert.equal(input.value,'');
});

test('a shelf refresh keeps the player, Details and focus while updating names and versions', async test => {
  const series = shelfRows().slice(0,3).map(row => ({ ...row, profile:'files',type:'data',sha256:'a'.repeat(64) }));
  const file = { ...series[2],state:'done',run:series[2].ref.split(':')[1] };
  const { shelf,host,page,t,find,read } = await setupShelf(test,() => ({series}),{},[file]);
  await shelf.refresh();
  find('.look-work-card').click();
  await tick();
  const player = find('.look-work-player'), preview = find('.hl-file'), details = page.button(t('chat.details'),host);
  assert.ok(preview);
  details.click();
  const record = find('.look-work-facts button');
  record.focus();
  series.push(shelfRows()[3]);
  await shelf.refresh();
  assert.ok(find('.look-work-player') === player);
  assert.equal(find('.look-work-facts').hidden,false);
  assert.ok(document.activeElement === record);
  series[0].work = { ...series[0].work,name:'Wave' };
  await shelf.refresh();
  assert.equal(find('h3 strong').textContent,'Wave');
  assert.equal(read().name,'Wave');
  assert.ok(find('.look-work-player') === player && document.activeElement === record);
  assert.ok(find('.hl-file') === preview);
  page.button(t('hl.versions.story'),host).click();
  const card = find('.look-work-card[aria-current]');
  card.focus();
  series.splice(0,1);
  await shelf.refresh();
  assert.equal(host.querySelectorAll('.look-work-card').length,2);
  assert.ok(document.activeElement === card && card === find('.look-work-card[aria-current]'));
  series[1].sha256 = 'b'.repeat(64);
  await shelf.refresh();
  assert.ok(find('.look-work-player') !== player);
  const changed = find('.look-work-player');
  series[1].limited = true;
  await shelf.refresh();
  assert.ok(find('.look-work-player') !== changed);
  assert.equal(read(),undefined);
  const limited = find('.look-work-player');
  series[2].at++;
  await shelf.refresh();
  assert.ok(find('.look-work-player') === limited);
});

for (const remaining of ['files','examples','input']) test('last work removed restores focus to '+remaining, async test => {
  const series = shelfRows().slice(0,1);
  const { shelf,host,page,input,find } = await setupShelf(test,() => ({ series,canStartMotion:remaining === 'examples' }));
  shelf.files(remaining === 'files' ? 1 : 0);
  await shelf.refresh();
  find('.look-work-card').click();
  if (remaining === 'files') {
    page.add('button','','',host).disabled = true;
    page.add('button','','look-side-more',host);
  }
  find('.look-work-back').focus();
  series.pop();
  await shelf.refresh();
  const target = remaining === 'files' ? find('.look-side-more') : remaining === 'examples' ? find('.look-work-hand') : input;
  assert.ok(target && document.activeElement === target);
});

for (const move of [false,true]) test('preview retry retains focus unless the user moves it / '+move, async test => {
  const series = [{ ...shelfRows()[0],profile:'files',type:'data',sha256:'b'.repeat(64) }], items = [];
  const { shelf,find,input } = await setupShelf(test,() => ({series}),{},items);
  await shelf.refresh();
  find('.look-work-card').click();
  await tick();
  const player = find('.look-work-player'), retry = player.querySelector('button');
  retry.focus();
  retry.click();
  assert.ok(retry.isConnected && document.activeElement === retry);
  assert.equal(retry.getAttribute('aria-disabled'),'true');
  retry.click();
  await tick();
  assert.ok(document.activeElement === retry);
  assert.notEqual(retry.getAttribute('aria-disabled'),'true');
  items.push({ ...series[0],state:'done',run:series[0].ref.split(':')[1] });
  retry.click();
  if (move) input.focus();
  await tick();
  assert.ok(player.querySelector('.hl-file'));
  assert.ok(!retry.isConnected);
  assert.ok(document.activeElement === (move ? input : player));
});

test('Take survives unrelated refresh and stops on lost access', async test => {
  const sha256 = require('node:crypto').createHash('sha256').update('file').digest('hex');
  const series = works.slice(0,2).map(({ cover }) => ({ ref:cover.ref, sha256, profile:'motion', here:true, at:cover.at }));
  const row = { ...series[0], run:series[0].ref.split(':')[1], type:'motion.clip', role:'master', state:'done', frames:3, fps:30, joints:22 };
  const { page,shelf,find } = await setupShelf(test,() => ({ series }),{},[row]);
  await page.load('hyperlink-motion.js');
  await shelf.refresh(); find('.look-work-card').click();
  const clicks = [], create = document.createElement.bind(document);
  document.createElement = tag => tag==='a' ? Object.assign(create(tag),{ click() { clicks.push(this.download); } }) : create(tag);
  for (const lose of [false,true]) {
    const reply = Promise.withResolvers();
    page.api = url => url.endsWith('/master') ? reply.promise.then(() => new Response('file',{ headers:{ 'content-type':'application/octet-stream' } })) : {};
    for (let i=0;i<30 && !find('[data-download]');i++) await page.wait();
    const saving = find('[data-download]').onclick();
    if (lose) series.shift(); else series[1].at++;
    await shelf.refresh();
    reply.resolve();
    await saving;
    assert.equal(clicks.length,1);
  }
});

test('a choice changed in another window cannot silently retarget a draft', async test => {
  const series = works[0].versions.map(({ ref,work,at,profile }) => ({ ref,work,at,profile,here:true }));
  const { page,shelf,input,find,read } = await setupShelf(test,() => ({series}));
  await shelf.refresh();
  page.type(input,'Work 1, slower');
  assert.equal(read().ref,series[2].ref);
  find('.look-work-card').click();
  find('.look-work-card[aria-current]').click();
  find('.look-work-back').click();
  series[0].edits = [{ action:'use',at:100 }];
  await shelf.refresh();
  assert.equal(read().ref,series[2].ref);
  series.pop();
  await shelf.refresh();
  assert.equal(read(),undefined);
  document.querySelector('.look-work-line button').click();
  assert.equal(read().ref,series[0].ref);
  find('.look-work-card').click();
  page.type(input,'Make this one slower');
  assert.equal(read().ref,series[0].ref);
  for (const item of series) item.limited = true;
  await shelf.refresh();
  assert.ok(find('.look-work-player'));
  assert.equal(read(),undefined);
});

for (const filesOnly of [false,true]) test('a job stop preserves a resolved unpinned reference / files only '+filesOnly, async test => {
  const { page,input,find,read,drafts,state,t } = await writing(test);
  const { workbenchThread } = await page.load('hyperlink-open.js');
  const notices = page.add('div','toastTray');
  if (filesOnly) { find('[data-number="2"]').click(); state.attachments.push(file); }
  else page.type(input,'Work 2, slower');
  const before = drafts.snapshot('test'), visible = read();
  assert.equal(visible.number,2);
  assert.equal(before.work,undefined);
  workbenchThread().draft('Stop job-7',{ job:true });
  assert.deepEqual(drafts.snapshot('test'),before);
  assert.deepEqual(read(),visible);
  assert.equal(notices.textContent,t('look.work.finishEdit'));
});

test('a job stop leaves a frame edit and its original version in the composer', async test => {
  const job = { run:'7'.repeat(32),profile:'motion',kind:'running',state:'running',jobId:'job-7',canStop:true };
  const { page,shelf,input,find,t,read } = await setupShelf(test,() => ({ series:shelfRows(),making:[job] }));
  const { state } = await page.load('state.js'), { workbenchThread } = await page.load('hyperlink-open.js');
  state.currentSession = { id:'test' };
  test.after(() => { state.currentSession = null; });
  const notices = page.add('div','toastTray');
  await shelf.refresh();
  find('[data-number="1"]').click();
  find('.look-work-card').click();
  const edit = t('look.work.raise',{ frame:21,part:'left hand',cm:5 }), workRef = read();
  assert.equal(workRef.version,1);
  workbenchThread().draft(edit,{ workRef });
  find('.look-work-back').click();
  find('.look-work-job').querySelectorAll('button')[1].click();
  assert.deepEqual([input.value,read()],[edit,workRef]);
  assert.equal(notices.textContent,t('look.work.finishEdit'));
  page.type(input,'');
  find('[data-number="1"]').click();
  document.querySelector('.look-work-line button').click();
  find('.look-work-card').click();
  find('.look-work-back').click();
  find('.look-work-job').querySelectorAll('button')[1].click();
  assert.match(input.value,/job-7/);
});

test('a stop request from the conversation does not refer to the unrelated open work', async test => {
  const series = [{ ref:works[0].cover.ref, here:true, profile:'motion' }];
  const { page,shelf,input,find,workReference } = await setupShelf(test,() => ({series}));
  const { state } = await page.load('state.js'), { workbenchThread } = await page.load('hyperlink-open.js');
  const { worksList } = await page.load('turn-works.js');
  const run = '7'.repeat(32), job = { run,component:'motion',state:'running',jobId:'job-7',canStop:true };
  document.documentElement.dataset.look = 'next';
  state.currentSession = { id:'test' };
  test.after(() => { state.currentSession = null; delete document.documentElement.dataset.look; });
  page.api = () => ({ ok:true,works:[job] });
  await shelf.refresh();
  find('.look-work-card').click();
  assert.equal(workReference.read('test','').ref,series[0].ref);
  const observer = globalThis.IntersectionObserver;
  let list;
  try {
    globalThis.IntersectionObserver = undefined;
    list = worksList([job],{ thread:workbenchThread });
  } finally { globalThis.IntersectionObserver = observer; }
  document.body.append(list);
  for (let i=0;i<40 && list.querySelectorAll('button').length < 2;i++) await page.wait();
  list.querySelector('button').click();
  assert.match(input.value,/job-7/);
  assert.equal(workReference.read('test',input.value),undefined);
  find('.look-work-back').click();
  find('.look-work-card').click();
  assert.equal(workReference.read('test',input.value),undefined);
});

test('only an empty thread with motion available offers sample moves and a keyboard-adjustable hand', async test => {
  let data = { series:[] };
  const { shelf,host,find,t } = await setupShelf(test,() => data);
  shelf.files(0);
  await shelf.refresh();
  assert.equal(find('.look-works').hidden,true);
  data = { series:[], canStartMotion:true, looking:true };
  await shelf.refresh();
  assert.equal(find('.look-work-start'),null);
  data.looking = false;
  await shelf.refresh();
  assert.equal(host.querySelectorAll('.look-work-examples button').length,4);
  const hand = find('.look-work-hand');
  for (const [value,key] of [[78,'high'],[63,'wave'],[20,'low']]) {
    hand.value = value;
    hand.dispatchEvent(new Event('input'));
    assert.equal(find('.look-work-start > button').textContent,t('look.work.' + key));
  }
  shelf.files(1);
  assert.equal(find('.look-work-start'),null);
  assert.equal(host.classList.contains('has-works'),false);
  shelf.files(0);
  assert.ok(find('.look-work-start'));
});

test('a newer answer wins, a timeout keeps the shelf, and loss of access clears it', async test => {
  let answer, release, previous;
  const { shelf,find,host,page } = await setupShelf(test,signal => answer(signal));
  shelf.files(1);
  answer = signal => new Promise(done => { release = done; previous = signal; });
  const waiting = shelf.refresh();
  const row = { ref:works[0].cover.ref, here:true, profile:'motion', work:{ name:'A'.repeat(200) } };
  answer = () => ({series:[row]});
  await shelf.refresh();
  assert.ok(previous.aborted);
  release({series:[]});
  await waiting;
  assert.equal(find('.look-work-title').textContent,'A'.repeat(48));
  answer = () => { throw new DOMException('','TimeoutError'); };
  await shelf.refresh();
  assert.equal(find('.look-work-error').hidden,false);
  assert.equal(find('.look-work-error button').disabled,false);
  assert.ok(find('.look-work-card'));
  answer = () => ({series:[{ ...row,work:{name:'Renamed'} }]});
  find('.look-work-error button').click();
  await page.wait();
  assert.equal(find('.look-work-title').textContent,'Renamed');
  assert.equal(find('.look-work-error').hidden,true);
  answer = () => { throw Object.assign(Error(),{ status:404 }); };
  await shelf.refresh();
  assert.equal(find('.look-work-card'),null);
  answer = () => ({series:[row]});
  await shelf.refresh();
  assert.ok(find('.look-work-card'));
  answer = () => { throw Object.assign(Error(),{ detail:{code:'rlink.disabled'} }); };
  await shelf.refresh();
  assert.equal(find('.look-work-error').hidden,true);
  assert.equal(find('.look-work-card'),null);
  assert.equal(host.classList.contains('has-works'),false);
});

test('filter keeps numbering and responds to a choice changed in another window', async test => {
  const series = works.slice(0,2).map(({cover}) => ({ ref:cover.ref,at:cover.at,work:cover.work,profile:'motion',here:true }));
  const { shelf,find,host,t } = await setupShelf(test,() => ({series}));
  shelf.files(0);
  await shelf.refresh();
  const filter = find('.look-work-filter');
  filter.value = 'chosen';
  filter.dispatchEvent(new Event('change'));
  assert.equal(find('.look-works p').textContent,t('hl.versions.none'));
  series[1].edits = [{ action:'use',at:100 }];
  await shelf.refresh();
  assert.equal(host.querySelectorAll('.look-work-card').length,1);
  assert.equal(find('.look-work-card').dataset.number,'2');
  find('.look-work-card').click();
  find('.look-work-sections button:last-child').click();
  assert.ok(find('.look-work-story').hidden);
  assert.ok(!find('.look-work-facts').hidden);
  find('.look-work-back').click();
  assert.equal(filter.value,'chosen');
  series[1].edits.push({action:'clear',at:101});
  await shelf.refresh();
  assert.equal(find('.look-work-card'),null);
  filter.value = 'all';
  filter.dispatchEvent(new Event('change'));
  assert.equal(host.querySelectorAll('.look-work-card').length,2);
});

test('the gallery finds earlier edits, keeps conversation numbers and restores filters after opening a cover', async test => {
  const { page,host,find,read } = await openShelf(test);
  const numbers = () => host.querySelectorAll('.look-work-card').map(node => node.dataset.number);
  const field = find('.look-shelf-query'), order = find('.look-shelf-order');
  order.value = 'recent'; page.fire(order,'change');
  assert.deepEqual(numbers(),['4','3','2','1']);
  page.type(field,'HAPPY');
  assert.deepEqual(numbers(),['1']);
  assert.equal(find('.look-work-card').dataset.version,'3');
  page.fire(field,'keydown',{key:'Enter'});
  assert.equal(read().ref,works[0].cover.ref);
  find('.look-work-back').click();
  assert.equal(find('.look-shelf-query').value,'HAPPY');
  assert.equal(document.activeElement.dataset.number,'1');
  page.type(field,'＃２');
  assert.deepEqual(numbers(),['2']);
  page.type(field,'#222');
  assert.deepEqual(numbers(),[]);
  assert.ok(find('.look-shelf-empty'));
  find('.look-shelf-reset').click();
  assert.deepEqual(numbers(),['1','2','3','4']);
  assert.equal(document.activeElement,field);
});

test('matching works keep an exact number and one clear action for all active filters', async test => {
  const { page,host,find,shelf,series,t } = await openShelf(test);
  series[0].edits = [{ action:'use',at:10 }];
  await shelf.refresh();
  const field = find('.look-shelf-query'), kind = find('.look-shelf-kind'), order = find('.look-shelf-order');
  const chosen = find('.look-work-filter');
  assert.equal(find('.look-shelf-reset'),null);
  page.choose(chosen,'chosen');
  assert.ok(find('.look-shelf-reset'));
  page.choose(kind,'motion');
  page.choose(order,'recent');
  page.type(field,'happy');
  assert.equal(host.querySelectorAll('.look-shelf-reset').length,1);
  assert.equal(find('.look-shelf-count').textContent,t('look.shelf.count',{ shown:1,total:4 }));
  assert.equal(find('.look-work-number').textContent,'#1');
  assert.equal(find('.look-work-card').dataset.ref,series[0].ref);
  assert.equal(find('.look-work-card').getAttribute('aria-description'),t('hl.versions.one',{ n:1 }));
  find('.look-shelf-reset').click();
  assert.equal(document.activeElement,field);
  assert.deepEqual([field.value,kind.value,chosen.value,order.value],['','all','all','number']);
  assert.equal(find('.look-shelf-reset'),null);
  assert.deepEqual(host.querySelectorAll('.look-work-number').map(node => node.textContent),['#1','#2','#3','#4']);
});

test('vertical arrows follow the current grid and stay put on its last row', async test => {
  const { page,find } = await openShelf(test);
  const style = page.style, grid = find('.look-work-grid'), field = find('.look-shelf-query');
  let columns = 5;
  page.style = node => node === grid ? { gridTemplateColumns:Array(columns).fill('100px').join(' ') } : style(node);
  const key = key => page.fire(document.activeElement,'keydown',{ key });
  field.focus();
  key('ArrowDown');
  key('ArrowRight');
  key('ArrowDown');
  assert.equal(document.activeElement.dataset.number,'2');
  columns = 3;
  key('ArrowDown');
  assert.equal(document.activeElement.dataset.number,'4');
  columns = 2;
  key('ArrowUp');
  assert.equal(document.activeElement.dataset.number,'2');
  key('ArrowUp');
  assert.equal(document.activeElement,field);
});

test('date and media filters use the whole history even when an older version was chosen', async test => {
  const now = new Date(), series = shelfRows();
  series[0].edits = [{ action:'use', at:10 }];
  series[2].at = now.getTime();
  series.push({ ...series[3], ref:'rlink:'+'f'.repeat(32)+':1',profile:'audio', type:'audio.speech',
    at:new Date(now.getFullYear(),now.getMonth(),now.getDate()-1,12).getTime(),work:{name:'Voice'} });
  const { page,shelf,host,find } = await setupShelf(test,() => ({series}));
  shelf.files(0);
  await shelf.refresh();
  const change = (cls,value) => { const node = find('.look-shelf-'+cls); node.value = value; page.fire(node,'change'); };
  change('period','today');
  assert.equal(host.querySelectorAll('.look-work-card').length,1);
  assert.equal(find('.look-work-card').dataset.ref,series[0].ref);
  change('period','week');
  assert.equal(host.querySelectorAll('.look-work-card').length,2);
  change('kind','audio');
  assert.equal(find('.look-work-card').dataset.ref,series.at(-1).ref);
  change('period','yesterday');
  assert.equal(host.querySelectorAll('.look-work-card').length,1);
  change('kind','motion');
  assert.equal(find('.look-work-card'),null);
  find('.look-shelf-reset').click();
  assert.equal(find('.look-shelf-period').value,'anyDate');
  assert.equal(host.querySelectorAll('.look-work-card').length,5);
});

test('live progress stays with the matching job while the search omits its neighbour', async test => {
  const data = { series:shelfRows(), making:['Walk','Skip'].map((name,i) => ({ run:String(i+1).repeat(32),
    profile:'motion', kind:'running', state:'running', work:{ name }, progress:.1 })) };
  const { page,shelf,find,host } = await setupShelf(test,() => data);
  shelf.files(0);
  await shelf.refresh();
  const field = find('.look-shelf-query');
  field.focus();
  page.type(field,'Skip');
  assert.equal(host.querySelectorAll('.look-work-job').length,1);
  data.making = data.making.map((row,i) => ({ ...row, progress:i ? .68 : .23 }));
  await shelf.refresh();
  assert.equal(document.activeElement,field);
  assert.match(find('.look-work-job').textContent,/68%/);
  assert.equal(find('.look-work-error').hidden,true);
  page.fire(field,'keydown',{key:'Escape'});
  assert.equal(host.querySelectorAll('.look-work-job').length,2);
  assert.match(find('.look-work-job').textContent,/23%/);
});

test('Drag from the works panel opens the selected frame and leaves the ordinary player usable', async test => {
  const { viewFile } = require('../lib/motion-stage-fixture');
  const file = await viewFile({ frames:60, fps:30 }), run = 'b'.repeat(32), sha256 = 'e'.repeat(64);
  const piece = { ref:'rlink:'+run+':1', sha256, profile:'motion', type:'motion.clip', here:true, thread:'test', at:1 };
  const row = { ...piece, run, state:'done', role:'master', digest:sha256, frames:60, joints:22, fps:30,
    catalog:{ revision:0, tags:[], category:'', favorite:false } };
  const { page,shelf,host,find,t } = await setupShelf(test,()=>({series:[piece]}),{},[row]);
  const { state } = await page.load('state.js'), { remember } = await page.load('hyperlink-look.js');
  const { parseView } = await page.load('motion-stage-data.js');
  await remember(sha256+'/30',async()=>parseView(file));
  await page.load('hyperlink-motion.js');
  state.currentSession = {id:'test'};
  document.documentElement.dataset.look = 'next';
  globalThis.WebGL2RenderingContext = class {};
  page.canvas = new Proxy({ isContextLost:()=>false }, { get: (made,key) => key in made ? made[key] : ()=>({ addColorStop() {}, loseContext() {} }) });
  test.after(()=>{
    document.querySelector('.hl-backdrop')?.__cancel?.();
    delete globalThis.WebGL2RenderingContext;
    delete document.documentElement.dataset.look;
    state.currentSession = null;
  });
  page.api = (url,{body}) => body?.action==='library' ? { ok:true, series:[piece], items:[row], total:1 }
    : body?.action==='open' ? { ok:true, drag:run, frames:60, fps:30, character:file.characters[0], mayKeep:true } : { ok:true };
  const until = async fn => {
    for (let i=0;i<60 && !fn();i++) await page.wait();
    assert.ok(fn(),document.body.textContent);
    return fn();
  };
  await shelf.refresh();
  find('.look-work-card').click();
  const drag = await until(()=>page.button(t('hl.drag.start'),host)), slider = find('.ms-slider');
  slider.value='21';
  slider.oninput();
  drag.click();
  const player = await until(()=>document.querySelector('.md-stage .ms-slider'));
  assert.equal(player.value,'21');
  assert.equal(document.querySelectorAll('.md-handles:not([hidden]) .md-handle').length,5);
  assert.equal(document.querySelectorAll('.md-handles[hidden][data-pane="side"] .md-handle').length,5);
  await until(()=>document.querySelector('.md-handle[data-part="hips"]')?.style.transform);
  window.dispatchEvent(new CustomEvent('motion:kept',{detail:{sessionId:'test',ref:piece.ref,away:true}}));
  await page.wait();
  assert.ok(player.isConnected);
  assert.equal(page.calls.find(r=>r.body?.action==='open').body.ref,piece.ref);
  document.querySelector('[data-go="leave"]').click();
  const restored = await until(()=>document.querySelector('.hl-take .ms-slider'));
  assert.equal(restored.value,'21');
  assert.equal(document.querySelector('.hl-pickbar').hidden,false);
  document.querySelector('.hl-take [data-go="drag"]').click();
  await until(()=>document.querySelector('.md-stage .ms-slider'));
});

test('Enlarge selects the requested version even when the same record has several results', async t => {
  const run = 'c'.repeat(32), ref = n => 'rlink:' + run + ':' + n;
  const series = [1,2,3].map(n => ({ ref:ref(n), sha256:String(n).repeat(64), profile:'motion', type:'motion.clip',
    thread:'here', here:true, at:n, work:{ name:'Wave', from:n > 1 ? { ref:ref(1) } : undefined } }));
  const items = series.map(v => ({ ...v, run, state:'done', role:'master', digest:v.sha256,
    frames:60, joints:22, fps:30, catalog:{ revision:0,tags:[],category:'',favorite:false } }));
  const page = require('../lib/page-dom').openPage({ api: (_, { body }) => body.action === 'library'
    ? { ok:true, series, items, total:3, away:true } : { ok:true } });
  const { mountProject } = await page.load('hyperlink-project.js');
  await page.load('hyperlink-motion.js');
  const body = page.add('div');
  mountProject({ sessionId:'here', thread:{}, body, backdrop:body, foot:page.add('div'), onClose:close => t.after(close) },
    { run, piece:series[1] });
  const selected = () => body.querySelector('.hl-version[aria-current]');
  for (let i=0; i<40 && !selected(); i++) await page.wait();
  assert.equal(selected()?.dataset.version,'2',body.textContent);
  const compare = page.add('div');
  mountProject({ sessionId:'here', thread:{}, body:compare, backdrop:compare, foot:page.add('div'), onClose:close => t.after(close) },
    { run, piece:{ ...series[1],compare:true } });
  const columns = () => compare.querySelectorAll('.hl-compare-facts .hl-column');
  for (let i=0;i<40 && !columns().length;i++) await page.wait();
  assert.equal(columns().length,3,compare.textContent);
  compare.querySelector('.hl-work-top button').click();
  for (let i=0;i<40 && !compare.querySelector('.hl-version[aria-current]');i++) await page.wait();
  assert.equal(compare.querySelector('.hl-version[aria-current]')?.dataset.version,'2',compare.textContent);
});
