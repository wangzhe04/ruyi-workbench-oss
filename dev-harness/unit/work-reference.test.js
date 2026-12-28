'use strict';
const { before, test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');

let resolveWork, works;
before(async () => {
  ({ resolveWork } = await load('work-reference.js'));
  const { collectSeries } = await load('hyperlink-versions.js');
  const ref = n => 'rlink:' + String(n).padStart(32,'0') + ':0';
  const row = (n,name,change,from) => ({ ref: ref(n), thread: 'a', profile: 'motion', type: 'motion.clip', at: n,
    work: { name, change, from: from && { ref: ref(from) } } });
  ({ works } = collectSeries([
    row(1,'挥手','慢一点'),row(2,'挥手','开心一点 happy',1),row(3,'挥手','手再举高一点',2),
    row(4,'跑步','慢一点'),row(5,'Bowing','慢一点'),row(6,'走路','慢一点'),
  ]));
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
});
