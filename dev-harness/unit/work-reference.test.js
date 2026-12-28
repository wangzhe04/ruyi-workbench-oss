'use strict';
const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');

let resolveWork, resolveWorkLine, works, byRef;
before(async () => {
  ({ resolveWork, resolveWorkLine } = await load('work-reference.js'));
  const { collectSeries } = await load('hyperlink-versions.js');
  const ref = n => 'rlink:' + String(n).padStart(32,'0') + ':0';
  const row = (n,name,change,from) => ({ ref: ref(n), thread: 'a', profile: 'motion', type: 'motion.clip', at: n,
    work: { name, change, from: from && { ref: ref(from) } } });
  ({ works, byRef } = collectSeries([
    row(1,'挥手','慢一点'),row(2,'挥手','开心一点 happy',1),row(3,'挥手','手再举高一点',2),
    row(4,'跑步','慢一点'),row(5,'Bowing','慢一点'),row(6,'走路','慢一点'),
  ]));
});

test('reference line rules through navigation, Send and refresh', () => {
  const [a,b,c] = works.map(g => g.cover), [v1,v2] = works[0].versions;
  const here = 'Make this one slower', named = 'Work 3, slower', fresh = 'Make a new one';
  // Send is relative to navigation. Edit restores v1. A null destination means refresh only.
  const rules = [
    // open  words                     removed  send      edit       destination  target
    [null,   here,                     false,   null,     null,      null,        null],
    [null,   'second one',             false,   null,     null,      a,           b],
    [a,      'second one',             false,   null,     null,      null,        null],
    [a,      'Version 2',              false,   null,     null,      b,           v2],
    [a,      named,                    false,   null,     null,      b,           c],
    [b,      fresh,                    false,   null,     null,      null,        null],
    [a,      '',                       false,   null,     null,      null,        a],
    [a,      '',                       true,    null,     null,      null,        null],
    [a,      '',                       true,    null,     null,      b,           b],
    [a,      here,                     true,    null,     null,      b,           null],
    [a,      here,                     false,   null,     null,      b,           a],
    [a,      here,                     false,   'after',  null,      b,           a],
    [a,      here,                     false,   'before', null,      v1,          v1],
    [a,      here,                     true,    'after',  null,      b,           null],
    [b,      here,                     false,   null,     'keep',    null,        v1],
    [b,      here + '. Match work 3.', false,   'after',  'keep',    c,           v1],
    [v1,     here,                     false,   'before', 'keep',    b,           v1],
    [b,      here,                     true,    null,     'keep',    c,           null],
    [b,      named,                    false,   null,     'replace', null,        c],
    [b,      fresh,                    false,   null,     'replace', null,        null],
    [b,      here,                     false,   'after',  'replace', a,           b],
  ];
  for (const [start,words,dismissed,send,edit,destination,target] of rules) {
    let open = start, state = { pinned:edit && v1.ref, replaced:edit === 'replace', dismissed };
    function step(action) {
      const result = resolveWorkLine(Object.freeze(state),{ words,open,groups:works,byRef,limited:() => false,action });
      state = result.state;
      return result.selected?.ref;
    }
    step();
    if (send === 'before') step('taken');
    if (destination) { open = destination; step('navigate'); }
    if (send === 'after') step('taken');
    assert.equal(step(),target?.ref,[start?.ref,words,dismissed,send,edit,destination?.ref].join(' / '));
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

test('this one means the open version, even if a different work happens to be called This', () => {
  const open = works[0].versions[0], groups = [...works,{ ...works[1], name:'This' }];
  for (const text of ['This one','Make this one slower','Please change this one','把这个改慢一点'])
    assert.equal(resolveWork(text,groups,open),null,text);
  for (const text of ['the happy one and the third one','the third one and the happy one','this one and work 2','第一个和这个'])
    assert.deepEqual(resolveWork(text,works,open),[],text);
});

test('the message only takes a visible unambiguous choice from its own shelf', async () => {
  const { openPage } = require('../lib/page-dom');
  const page = openPage(), { mountWorks } = await page.load('look-works.js');
  const { workReference } = await page.load('work-reference.js');
  const { make } = (await page.load('look-moves.js')).createMoves();
  const { t, setLocale } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const box = page.add('div','','composer');
  page.add('div','','look-above',box);
  const input = page.add('textarea','promptInput','',box), host = page.add('div');
  const button = (key,onclick) => Object.assign(make('button','look-word',{},t(key)),{ onclick });
  const find = selector => document.querySelector(selector);
  const life = new AbortController(), read = () => workReference.read('here',input.value);
  const series = works.flatMap(g => g.versions.map(({ ref,work,at,profile,type }) => ({ ref,work,at,profile,type,here:true })));
  const foreign = { ...series[0], here:false, ref: 'rlink:' + 'b'.repeat(32) + ':0' };
  let count, progress = [];
  const shelf = mountWorks({ host, make, button, sessionId:'here', current: () => true, signal:life.signal, running: () => false,
    query: async (_,params) => params.threadOnly ? { series:[foreign,...series], making:progress } : { items:[] }, report: n => { count = n; } });
  try {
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
  } finally { life.abort(); }
  assert.equal(find('.look-work-line'),null);
  assert.equal(read(),undefined);
});

async function setupShelf(test,query) {
  const page = require('../lib/page-dom').openPage(), { mountWorks } = await page.load('look-works.js');
  const { make } = (await page.load('look-moves.js')).createMoves();
  const { t, setLocale } = await page.load('i18n.js');
  await setLocale('en-US');
  const box = page.add('div','','composer');
  page.add('div','','look-above',box);
  const input = page.add('textarea','promptInput','',box), host = page.add('div');
  const button = (key,onclick) => Object.assign(make('button','look-word',{},t(key)),{ onclick });
  const life = new AbortController();
  test.after(() => life.abort());
  const shelf = mountWorks({ host,make,button,sessionId:'test',current: () => true,signal:life.signal,running: () => false,
    query: (_,params,signal) => params.threadOnly ? query(signal) : { items:[] }, report() {} });
  return { page,shelf,host,input,find: selector => host.querySelector(selector),t };
}

async function openShelf(test) {
  const series = works.flatMap(g => g.versions.map(({ ref,work,at,profile,type }) => ({ ref,work,at,profile,type,here:true })));
  const fx = await setupShelf(test,() => ({series}));
  const { workReference } = await fx.page.load('work-reference.js');
  fx.shelf.files(1);
  await fx.shelf.refresh();
  return { ...fx, series, read: () => workReference.read('test',fx.input.value) };
}

test('a frame edit stays with its version through version changes, Back and Files', async test => {
  const { page,input,find,host,t,read,series } = await openShelf(test);
  const { state } = await page.load('state.js'), { workbenchThread } = await page.load('hyperlink-open.js');
  state.currentSession = { id:'test' };
  test.after(() => { state.currentSession = null; });
  find('.look-work-card').click();
  find('.look-work-card').click();
  const edit = t('look.work.raise',{ frame:21,part:'left hand',cm:5 });
  workbenchThread().draft(edit,{ workRef:series[0].ref });
  assert.equal(read().ref,series[0].ref);
  host.querySelectorAll('.look-work-card')[1].click();
  assert.equal(read()?.ref,series[0].ref);
  find('.look-work-back').click();
  page.button(t('tool.files'),host).click();
  assert.equal(read(),undefined);
  page.button(t('works.title'),host).click();
  find('[data-number="2"]').click();
  page.type(input,edit + ' Match the speed of work 2.');
  assert.equal(read()?.ref,series[0].ref);
  page.type(input,'');
  assert.equal(read().number,2);
});

test('opening a version does not add another meaning to a number already picked on the shelf', async test => {
  const { page,input,find,read } = await openShelf(test);
  page.type(input,'第二个');
  assert.equal(read().number,2);
  find('.look-work-card').click();
  assert.equal(read()?.number,2);
  page.type(input,'第二个再慢一点');
  assert.equal(read()?.number,2);
  page.type(input,'');
  assert.equal(read().number,1);
});

test('removing a reference lasts through Back and opening another work', async test => {
  const { page,input,find,read } = await openShelf(test);
  find('.look-work-card').click();
  page.type(input,'This one');
  document.querySelector('.look-work-line button').click();
  find('.look-work-back').click();
  find('[data-number="2"]').click();
  assert.equal(read(),undefined);
  page.type(input,'');
  assert.equal(read().number,2);
});

test('an empty dismissal survives refresh but ends on explicit navigation', async test => {
  const { page,input,find,read,series,shelf } = await openShelf(test);
  find('[data-number="1"]').click();
  document.querySelector('.look-work-line button').click();
  series.at(-1).at++;
  await shelf.refresh();
  assert.equal(read(),undefined);
  find('.look-work-back').click();
  find('[data-number="2"]').click();
  assert.equal(read()?.number,2);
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

test('Edit and resend keeps the original version while another work is open', async test => {
  const { page,input,find,read,series,t } = await openShelf(test);
  const { createChatRenderPrimitives } = await page.load('chat-render-primitives.js');
  const { el } = await page.load('util.js');
  const { msgActions } = createChatRenderPrimitives({ state:{currentSession:{id:'test'}}, el,t, $:id => document.getElementById(id),
    handBack: (id,text) => page.type(input,text) });
  find('[data-number="2"]').click();
  const workRef = { ref:series[0].ref,number:1,version:1,name:'挥手' };
  for (const meta of [{workRef},{workRef,imported:true},undefined]) {
    const bar = msgActions({ role:'user',content:'Make this one slower',meta });
    page.button(t('chat.editResend'),bar).click();
    page.type(input,input.value + ' please');
    assert.deepEqual(read(),meta?.imported ? undefined : meta?.workRef);
    page.type(input,'');
    assert.equal(read().number,2);
  }
  const bar = msgActions({ role:'user',content:'Make this one slower',meta:{ workRef } });
  const targets = [];
  for (const words of ['Work 3, slower','Make a new one']) {
    page.button(t('chat.editResend'),bar).click();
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

async function steering(page,sent,waiting) {
  const { createChatStreamRuntime } = await page.load('chat-stream-runtime.js');
  const sessionId = 'test';
  return createChatStreamRuntime({
    state:{ currentSession:{ id:sessionId }, sessionRelay:{ sessionId, channel:'steer' }, attachments:[] },
    $:id => document.getElementById(id), words:{ begun:() => 1, sending() {}, gone() {} },
    sayToThread:async body => { sent.push(body); await waiting; return { channel:'answer', said:'' }; },
    autoGrow() {}, apiErrText: String, t:(_,args) => args.p1, toast:assert.fail,
  });
}

for (const [from,to] of [[1,2],[2,1]]) test('opening work ' + to + ' before Send cannot redirect a repeat on refresh', async test => {
  const { page,shelf,find,input,series,read } = await openShelf(test);
  const sent = [], waiting = Promise.withResolvers(), runtime = await steering(page,sent,waiting.promise);
  find('[data-number="' + from + '"]').click();
  page.type(input,'Make this one slower');
  find('.look-work-back').click();
  find('[data-number="' + to + '"]').click();
  assert.equal(read()?.number,from);
  const first = runtime.sendPrompt();
  series.at(-1).at++;
  await shelf.refresh();
  const second = runtime.sendPrompt();
  waiting.resolve();
  await Promise.all([first,second]);
  assert.deepEqual(sent.map(row => row.workRef?.number),[from]);
});

test('a steer takes the version visible at Send, even while another version opens', async test => {
  const series = works[0].versions.map(({ ref,work,at,profile }) => ({ ref,work,at,profile,here:true }));
  const { page,shelf,find,input,host } = await setupShelf(test,() => ({series}));
  await shelf.refresh();
  find('.look-work-card').click();
  page.type(input,'Raise the hand');
  const sent = [], runtime = await steering(page,sent);
  const first = runtime.sendPrompt();
  host.querySelectorAll('.look-work-card')[0].click();
  const second = runtime.sendPrompt();
  await Promise.all([first,second]);
  assert.deepEqual(sent.map(row => row.workRef?.ref),[series[2].ref,series[0].ref]);
});

test('a choice changed in another window cannot silently retarget a draft', async test => {
  const series = works[0].versions.map(({ ref,work,at,profile }) => ({ ref,work,at,profile,here:true }));
  const { page,shelf,input,find } = await setupShelf(test,() => ({series}));
  const { workReference } = await page.load('work-reference.js');
  const read = () => workReference.read('test',input.value);
  await shelf.refresh();
  page.type(input,'Work 1, slower');
  assert.equal(read().ref,series[2].ref);
  series[0].edits = [{ action:'use',at:100 }];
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

test('Retry uses the original reference only inside the original thread', async () => {
  const page = require('../lib/page-dom').openPage(), calls = [];
  const { createChatRenderPrimitives } = await page.load('chat-render-primitives.js');
  const { el } = await page.load('util.js');
  const { msgActions } = createChatRenderPrimitives({ state:{}, el, t:key => key, sendPrompt:(text,options) => calls.push(options.workRef) });
  const workRef = { ref:works[0].cover.ref, name:'Wave', number:1, version:3 };
  for (const meta of [{workRef},{workRef,imported:true},undefined])
    msgActions({ role:'user', content:'this one', meta }).querySelector('[data-act="retry"]').click();
  assert.deepEqual(calls,[workRef,undefined,undefined]);
});

test('a stop request from the conversation does not refer to the unrelated open work', async test => {
  const series = [{ ref:works[0].cover.ref, here:true, profile:'motion' }];
  const { page,shelf,input,find } = await setupShelf(test,() => ({series}));
  const { state } = await page.load('state.js'), { workbenchThread } = await page.load('hyperlink-open.js');
  const { workReference } = await page.load('work-reference.js');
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
