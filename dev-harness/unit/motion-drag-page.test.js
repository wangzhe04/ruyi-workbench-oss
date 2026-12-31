'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, viewFile } = require('../lib/motion-stage-fixture');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function page({ frame = 30, answer, storage = new Map(), ref = 'a', sessionId = 'thread', opening, stageError, modern = false } = {}) {
  const nodes = [], requests = [];
  function el(tag, cls, textContent) {
    const events = {}, classes = new Set();
    const n = { cls, textContent, children: [], style: {}, dataset: {}, isConnected: true,
      classList: { add: k => classes.add(k), remove: k => classes.delete(k), contains: k => classes.has(k), toggle() {} },
      get valueAsNumber() { return Number(n.value); }, reportValidity() { return !!n.value && n.valueAsNumber >= n.min && n.valueAsNumber <= n.max; },
      setAttribute(k, v) { n[k] = v; }, getAttribute(k) { return n[k]; }, after() {}, append(...a) { n.children.push(...a); }, replaceChildren(...a) { n.children = a; },
      prepend(...a) { n.children.unshift(...a); }, contains: () => false, focus() {}, setPointerCapture() {}, releasePointerCapture() {},
      addEventListener(k, fn) { (events[k] ||= []).push(fn); },
      fire(type, props = {}) {
        const e = { type, target: n, pointerId: 2, clientX: 400, clientY: 200, preventDefault() { e.prevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...props };
        for (const f of events[type] || []) f(e);
        return e;
      }, clientWidth: 800, clientHeight: 500, getBoundingClientRect: () => ({ width: 800, left: 0 }) };
    nodes.push(n);
    return n;
  }
  const host = el(), window = el(), document = el(), localStorage = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) };
  window.dispatchEvent = () => {};
  document.createElementNS = el;
  const find = key => nodes.find(n => [n.cls, n.dataset.go, n.dataset.end, n.dataset.part].includes(key)) || nodes.findLast(n => n.dataset.field === key || n.dataset.curve === key || n.dataset.time === key);
  const file = await viewFile(), character = file.characters[0], metrics = { slideMetres: 0, beyondDegrees: 0 };
  const api = async (_, opts) => {
    const body = JSON.parse(opts.body);
    requests.push(body);
    if (body.action === 'open') return opening ? opening() : { character, fps: 30, frames: 60, drag: 'v', mayKeep: true,
      parts: modern ? deps.parts.map(part => ({ part, scopes: deps.scopes, bezier: true })) : undefined };
    return await answer?.(body) || { ...character, first: 0, end: 60, before: metrics, after: metrics, short: [], moved: [] };
  };
  const root = { querySelector: el }, matrix = [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  let person, lanes = 0;
  const deps = { ...await load('motion-drag-model.js'), ...await load('motion-drag-gizmo.js'), ...await load('motion-stage-data.js'), ...await load('motion-stage-body.js'), ...await load('motion-stage-math.js'),
    ...await load('motion-drag-timeline.js'), ...await load('motion-drag-curves.js'), ...await load('page-marks.js'),
    ...await load('motion-drag-brief.js'), getLocale: () => 'zh-CN',
    projectCopyButton(_, output, alive, brief) { return deps.button('', () => { if (alive()) output.textContent = brief(); }); },
    api, apiErrorInfo: e => e, window, document, localStorage, el, t: (k, v) => k + JSON.stringify(v || {}), text: String,
    button(label, click) { const n = el(); n.addEventListener('click', click); return n; }, feedback(node, error) { node.error = error; }, progress() {}, openTake: () => ({ people: [] }),
    cancelAnimationFrame() {}, matchMedia: () => ({ matches: true }),
    mountStage(_, { takes, onDraw }) {
      if (stageError) throw stageError;
      person = takes[0].scene.characters[0];
      return { root, frame, paintLane() { lanes++; }, set() { onDraw(matrix); }, pause() {}, follow() {}, frameAll() {}, seek(at) { this.frame = at; onDraw(matrix); } };
    } };
  const source = readFileSync(resolve(__dirname, '../../ruyi-workbench/app/public/js/motion-drag.js'), 'utf8');
  const mount = Function(...Object.keys(deps), source.replace(/^import .*$/gm, '').replaceAll('export function', 'function') + '\nreturn mountDrag;')(...Object.values(deps));
  const life = new AbortController();
  mount(host, { item: { ref, sha256: 'd'.repeat(64) }, scene: deps.parseView(file), frame, sessionId, signal: life.signal, current: () => true, leave() {} });
  await tick();
  return { lanes: () => lanes, host, window, document, find, mode: key => nodes.find(n => n['data-mode'] === key),
    person, storage, requests, matrix, close: () => life.abort(), checks: () => requests.filter(r => r.action === 'check') };
}
function move(node, dx = 60) {
  node.fire('pointerdown');
  node.fire('pointermove', { clientX: 400 + dx });
}
async function drag(node) { move(node); node.fire('pointerup'); await tick(); }

test('the graph, timeline, engine request and restored draft agree after retime and undo', async () => {
  const p = await page({modern:true});
  await drag(p.find('head'));
  const open = p.find('md-curves'); open.open=true; open.fire('toggle');
  const edit = async (key,value) => {
    p.find(key).value = String(value);
    p.find(key).fire('change'); await tick();
  };
  await edit('amount',11);
  await edit('fade',8);
  p.find('destination').value='44'; p.find('key-duplicate').fire('click'); await tick();
  p.find('destination').value='30'; p.find('key-move').fire('click'); await tick();
  assert.match(p.find('md-key-warning').textContent,/occupied/);
  assert.deepEqual(p.checks().at(-1).drags.map(d=>[d.frame,d.angles.yawDegrees,d.reach]),[[30,11,8],[44,11,8]]);
  await edit('amount',-9);
  await edit('frame',30);
  assert.equal(p.find('amount').value,'11');
  assert.equal(p.find('destination').value,'30');
  assert.equal(p.find('yawDegrees').value,'11');
  await edit('frame',44);
  assert.equal(p.find('amount').value,'-9');
  assert.equal(p.find('destination').value,'44');
  p.find('destination').value='51'; p.find('key-move').fire('click'); await tick();
  p.find('key-remove').fire('click'); await tick();
  assert.equal(p.checks().at(-1).drags.length,1);
  p.find('undo').fire('click'); await tick();
  p.find('brief').fire('click');
  const record=JSON.parse(p.find('md-extra-note').textContent.split('\n').at(-1));
  assert.equal(record.currentFrame,51);
  assert.deepEqual(record.edits.map(d=>d.frame),[30,51]);
  p.close();
  const restored=await page({modern:true,storage:p.storage});
  assert.deepEqual(restored.checks().at(-1).drags,p.checks().at(-1).drags);
  restored.close();
});

test('sampling across another key keeps the original curve, edit target and AI selection until explicit navigation', async () => {
  const p = await page({modern:true});
  const edit = async (name,value) => {
    p.find(name).value=String(value);
    p.find(name).fire('change');
    await tick();
  };
  await drag(p.find('head'));
  const graph=p.find('md-curves');
  graph.open=true; graph.fire('toggle');
  await edit('amount',11);
  await edit('mode','free');
  p.find('destination').value='44'; p.find('key-duplicate').fire('click'); await tick();
  await edit('amount',-9);
  await edit('frame',30);
  const anchor=p.find('key-return'), plot=p.find('seek');
  assert.match(anchor['aria-label'],/curve.return.*part.head.*30/);
  assert.equal(p.find('auto').checked,false);
  // The current window is frames 7–53. 644 px on the 800 px fixture reaches the other key.
  plot.fire('pointerdown',{button:0,clientX:644});
  assert.equal(p.find('frame').value,'44');
  assert.equal(p.find('yawDegrees').value,'-9');
  assert.equal(p.find('amount').value,'11');
  assert.equal(anchor.dataset.away,'true');
  assert.equal(anchor.dataset.frame,'30');
  assert.equal(p.find('md-time-extent').textContent,'15–45');
  p.host.fire('keydown',{key:'2',altKey:true});
  await tick();
  assert.equal(p.checks().at(-1).drags[0].scope,'onward');
  assert.equal(p.checks().at(-1).drags[1].scope,undefined);
  assert.equal(p.find('md-time-extent').textContent,'15–59');
  plot.fire('keydown',{key:'ArrowLeft'});
  assert.equal(p.find('frame').value,'43');
  assert.equal(p.find('destination').value,'30');
  assert.equal(p.find('fit').disabled,false);
  await edit('handle','in2');
  await edit('weight',42);
  const rows=p.checks().at(-1).drags;
  assert.equal(rows[0].bezier.in[3],.42);
  assert.equal(rows[1].bezier.in[3],1);
  p.find('brief').fire('click');
  const brief=JSON.parse(p.find('md-extra-note').textContent.split('\n').at(-1));
  assert.equal(brief.currentFrame,43);
  assert.deepEqual(brief.edits.filter(row=>row.selected).map(row=>row.frame),[30]);
  anchor.fire('click');
  assert.equal(p.find('frame').value,'30');
  assert.equal(anchor.dataset.away,'false');
  await edit('frame',44);
  assert.equal(anchor.dataset.frame,'44');
  assert.equal(p.find('amount').value,'-9');
  p.close();
});

for (const finish of ['move back','release back','Escape','pointercancel','linked hand']) {
  test('a free tangent round trip preserves the draft, typed inputs and redo history: '+finish, async t=>{
    const p=await page({modern:true}), linked=finish==='linked hand';
    t.after(p.close);
    await drag(p.find(linked?'left-elbow':'head'));
    const graph=p.find('md-curves');
    graph.open=true; graph.fire('toggle');
    p.find('md-curve-chart').getBoundingClientRect=()=>({width:800,height:100,left:0});
    const edit=async (key,value)=>{
      p.find(key).value=String(value);
      p.find(key).fire('change'); await tick();
    };
    await edit('mode','free');
    await edit('phase',57.75);
    await edit('weight',42);
    await edit('weight',45);
    p.find('undo').fire('click'); await tick();
    if (linked) await edit('md-pick','left-hand');
    const grip=p.find('in2'), checked=()=>p.checks().at(-1).drags;
    const draft=()=>Object.values(JSON.parse(p.storage.get('ruyi.motionDrags')))[0].drags;
    const before=checked(), saved=draft();
    if (linked) assert.equal(saved[0].followId,saved[1].id);
    assert.equal(p.find('redo').disabled,false);
    grip.fire('pointerdown');
    grip.fire('pointermove',{clientX:360,clientY:215});
    assert.notEqual(p.find('weight').value,'42');
    if (finish==='Escape') p.window.fire('keydown',{key:'Escape'});
    else if (finish==='pointercancel') grip.fire('pointercancel');
    else if (finish!=='release back') grip.fire('pointermove',{clientX:400,clientY:200});
    grip.fire('pointerup',{clientX:400,clientY:200});
    await tick();
    assert.equal(p.find('phase').value,'57.75');
    assert.equal(p.find('weight').value,'42');
    assert.deepEqual(checked(),before);
    assert.deepEqual(draft(),saved);
    assert.equal(p.find('redo').disabled,false);
    p.find('redo').fire('click'); await tick();
    assert.equal(checked()[0].bezier.in[3],.45);
    p.find('undo').fire('click'); await tick();
    assert.deepEqual(checked(),before);
  });
}

test('a tangent commits the final pointer position once and releasing Shift alone preserves the fine adjustment', async t=>{
  const p=await page({modern:true});
  t.after(p.close);
  await drag(p.find('head'));
  const graph=p.find('md-curves');
  graph.open=true; graph.fire('toggle');
  p.find('md-curve-chart').getBoundingClientRect=()=>({width:800,height:100,left:0});
  p.find('mode').value='free';
  p.find('mode').fire('change'); await tick();
  const count=p.checks().length, grip=p.find('in2');
  const incoming=()=>p.checks().at(-1).drags[0].bezier.in;
  grip.fire('pointerdown');
  grip.fire('pointermove',{clientY:218});
  assert.equal(p.find('weight').value,'75');
  grip.fire('pointerup',{clientY:236}); await tick();
  assert.deepEqual(incoming(),[1/3,0,2/3,.5]);
  assert.equal(p.find('weight').value,'50');
  grip.fire('pointerdown');
  grip.fire('pointermove',{clientY:236,shiftKey:true});
  assert.equal(p.find('weight').value,'45');
  grip.fire('pointerup',{clientY:236,shiftKey:false}); await tick();
  assert.deepEqual(incoming(),[1/3,0,2/3,.45]);
  assert.equal(p.checks().length,count+2);
  p.find('undo').fire('click'); await tick();
  assert.deepEqual(incoming(),[1/3,0,2/3,.5]);
});

test('the inspector uses centimetres, validates bounds, and copies only applied edits', async () => {
  const p = await page({ modern: true });
  p.find('x').value = '3.25';
  p.find('apply').fire('click');
  p.find('brief').fire('click');
  const brief = () => JSON.parse(p.find('md-extra-note').textContent.split('\n').at(-1));
  assert.deepEqual(brief().edits[0].dragDeltaMetres, [.0325,0,0]);
  const pick = p.find('md-pick');
  pick.value = 'head'; pick.fire('change');
  assert.ok(p.find('g').disabled && !p.find('r').disabled);
  p.find('yawDegrees').value = '81';
  p.find('apply').fire('click');
  p.find('brief').fire('click');
  assert.equal(brief().edits.length, 1);
  p.find('yawDegrees').value = '12';
  p.find('md-precision').fire('keydown', { key: 'Enter', target: p.find('yawDegrees') });
  p.find('brief').fire('click');
  assert.equal(brief().edits[1].addedAngles.yawDegrees, 12);
  p.find('undo').fire('click'); await tick();
  assert.equal(p.checks().at(-1).drags.length, 1);
  p.close();
});

test('a deferred keyboard check is resumed after a stationary press on another handle', async () => {
  const p = await page({ modern: true });
  p.find('left-hand').fire('keydown', { key: 'ArrowUp' });
  p.find('right-hand').fire('pointerdown');
  await new Promise(resolve => setTimeout(resolve, 420));
  assert.equal(p.checks().length, 0);
  p.find('right-hand').fire('pointerup'); await tick();
  assert.equal(p.checks().length, 1);
  assert.equal(p.find('keep').disabled, false);
  assert.equal(p.find('md-list').hidden, false);
});

test('axis and plane moves carry the matching hand or foot along with the joint', async () => {
  for (const [joint, end, mode] of [['left-elbow', 'left-hand', 'x'], ['right-knee', 'right-foot', 'xy']]) {
    const p = await page({ modern: true });
    const pick = p.find('md-pick');
    pick.value = joint;
    pick.fire('change');
    await drag(p.mode(mode));
    assert.deepEqual(p.checks().at(-1).drags.map(d => d.part), [joint, end]);
    p.close();
  }
});

test('elbow and hand are one undo step, but a later independent hand scope survives elbow adjustments', async () => {
  const p = await page({ modern: true });
  await drag(p.find('left-elbow'));
  const first = p.checks().at(-1).drags;
  assert.deepEqual(first.map(d => d.part), ['left-elbow','left-hand']);
  p.find('undo').fire('click'); await tick();
  assert.ok(p.find('keep').disabled);
  p.find('redo').fire('click'); await tick();
  assert.deepEqual(p.checks().at(-1).drags, first);
  const scope = async key => { p.host.fire('keydown', { key, altKey: true }); await tick(); };
  await scope('3');
  assert.deepEqual(p.checks().at(-1).drags.map(d => d.scope), ['whole','whole']);
  await drag(p.find('left-hand'));
  await scope('4');
  p.find('md-list').children[0].children[0].fire('click');
  await scope('2');
  assert.deepEqual(p.checks().at(-1).drags.map(d => d.scope), ['onward','until']);
});

test('pinning a knee holds the foot and cancelling a linked edit restores the stored list', async () => {
  const p = await page({ modern: true });
  p.find('pin').checked = true;
  await drag(p.find('right-knee'));
  assert.deepEqual(p.checks().at(-1).drags.map(d => d.part), ['right-knee']);
  const saved = [...p.storage];
  p.find('pin').checked = false;
  move(p.find('left-elbow'));
  p.window.fire('keydown', { key: 'Escape' }); await tick();
  assert.deepEqual([...p.storage], saved);
  assert.equal(p.checks().length, 1);
});

test('M1 interrupted gestures restore the pose, release capture and ignore late previews', async () => {
  for (const how of ['pointercancel', 'lostpointercapture', 'Escape', 'blur', 'visibilitychange', 'pointerdown']) {
    const wait = Promise.withResolvers();
    const p = await page({ answer: r => r.action === 'move' && wait.promise });
    const hand = p.find('left-hand'), old = p.person.world.slice();
    move(hand);
    if (how === 'Escape') assert.ok(p.window.fire('keydown', { key: how }).prevented);
    else if (how === 'visibilitychange') { p.document.hidden = true; p.document.fire(how); }
    else if (['blur','pointerdown'].includes(how)) p.window.fire(how, { pointerId: 3 });
    else hand.fire(how);
    hand.fire('pointerup');
    const file = await viewFile({ x: 1 });
    wait.resolve({ ...file.characters[0], first: 0, end: 60 });
    await tick();
    assert.equal(p.checks().length, 0, how + ' checked a cancelled drag');
    assert.deepEqual(p.person.world, old);
    assert.equal(p.storage.size, 0);
    await drag(p.find('right-hand'));
    assert.equal(p.checks().at(-1).drags[0].part, 'right-hand');
    const grip = p.find('out'), saved = [...p.storage];
    move(grip); grip.fire('pointercancel');
    await tick();
    assert.deepEqual([...p.storage], saved);
    assert.equal(p.checks().length, 1);
  }
});

test('M2 undo restores an earlier reach in one step and never pops an inherited row', async () => {
  const p = await page();
  await drag(p.find('left-hand')); await drag(p.find('right-hand'));
  p.find('md-list').children[0].children[0].fire('click');
  const grip = p.find('out');
  move(grip); grip.fire('pointermove', { clientX: 690 }); grip.fire('pointerup');
  await tick();
  assert.notEqual(p.checks().at(-1).drags[0].reach, 15);
  p.host.fire('keydown', { key: 'z', ctrlKey: true }); await tick();
  assert.deepEqual(p.checks().at(-1).drags.map(d => d.reach), [15, 15]);
  const other = await page({ storage: p.storage });
  other.find('undo').fire('click'); await tick();
  assert.equal(other.checks().at(-1).drags.length, 2);
  assert.ok(other.find('undo').disabled);
});

test('M3 identical bytes in another thread or reference start with no edits', async () => {
  const a = await page();
  await drag(a.find('left-hand'));
  for (const scope of [{ ref: 'b' }, { sessionId: 'two' }])
    assert.equal((await page({ storage: a.storage, ...scope })).checks().length, 0);
});

test('a pending wrist edit follows its source when the library reopens on another take with identical bytes', async () => {
  const work = Promise.withResolvers();
  const answer = r => ['keep', 'kept'].includes(r.action) ? work.promise : null;
  const first = await page({ answer });
  await drag(first.find('left-hand'));
  first.find('keep').fire('click');
  await tick();
  const { key, drags } = first.requests.find(r => r.action === 'keep');
  first.close();
  const newest = await page({ answer, storage: first.storage, ref: 'newest' });
  assert.equal(newest.requests.some(r => r.action === 'kept'), false);
  newest.close();
  const back = await page({ answer, storage: first.storage });
  assert.deepEqual(back.checks().at(-1).drags, drags);
  assert.equal(back.requests.find(r => r.action === 'kept').key, key);
  work.resolve({ ref: 'result' });
  await tick();
  assert.match(back.find('md-status').children[0], /\.kept/);
  assert.equal(back.requests.some(r => r.action === 'keep'), false);
  assert.equal((await page({ storage: first.storage })).checks().length, 0);
});

test('an unsent Keep unlocks the draft and retries the same list and key', async () => {
  const first = await page({ answer: r => { if (r.action === 'keep') throw Error('offline'); } });
  await drag(first.find('hips')); first.find('keep').fire('click'); await tick();
  const sent = first.requests.find(r => r.action === 'keep');
  first.close();
  const back = await page({ storage: first.storage, answer: r => r.action === 'kept' && { ok: true, none: true } });
  assert.equal(back.find('keep').disabled, false);
  assert.equal(back.find('hips').disabled, false);
  assert.match(back.find('md-status').children[0], /\.unsent/);
  back.find('keep').fire('click'); await tick();
  assert.deepEqual(back.requests.find(r => r.action === 'keep'), sent);
});

test('a draft can find its result even when the source no longer opens', async () => {
  const first = await page({ answer: r => { if (r.action === 'keep') throw Error('lost'); } });
  await drag(first.find('hips')); first.find('keep').fire('click'); await tick();
  const sent = first.requests.find(r => r.action === 'keep');
  first.close();
  const back = await page({ storage: first.storage, opening() { throw { code: 'rlink.stale' }; },
    answer: r => r.action === 'kept' && { ref: 'result' } });
  assert.equal(back.requests.find(r => r.action === 'kept')?.key, sent.key);
  assert.match(back.host.children[0].children[0].children[0], /\.kept/);
  assert.equal((await page({ storage: first.storage })).checks().length, 0);
});

test('an engine timeout can be retried in place, once per press, only while open', async () => {
  let attempts = 0;
  const p = await page({ opening() { attempts++; throw { code: 'rlink.drag_failed' }; } });
  const retry = p.find('retry-open');
  retry.fire('click');
  retry.fire('click');
  await tick();
  assert.equal(attempts, 2);
  const again = p.host.children[0].children[1];
  p.close();
  again.fire('click');
  await tick();
  assert.equal(attempts, 2);
});

test('an error during begin reaches feedback even after the stage replaced the opening line', async () => {
  const stageError = Error('stage failed'), p = await page({ stageError });
  assert.equal(p.host.children[0].children[0].error, stageError);
});

test('M5 a half-finished save reopens with its original key', async () => {
  const answer = async r => { if (['keep','kept'].includes(r.action)) throw { code: 'rlink.drag_half' }; };
  const p = await page({ answer });
  await drag(p.find('hips')); p.find('keep').fire('click'); await tick();
  const key = p.requests.find(r => r.action === 'keep').key;
  const b = await page({ answer, storage: p.storage });
  assert.equal(b.requests.find(r => r.action === 'kept')?.key, key);
  b.find('keep').fire('click'); await tick();
  assert.equal(b.requests.find(r => r.action === 'keep').key, key);
});

test('M5 a lost response offers status only', async () => {
  const p = await page({ answer: async r => { if (r.action === 'keep') throw Error('lost'); } });
  await drag(p.find('hips')); p.find('keep').fire('click'); await tick();
  assert.ok(p.find('keep').disabled, 'a lost response enabled another submission');
  p.find('md-status').children.at(-1).fire('click'); await tick();
  assert.equal(p.requests.at(-1).action, 'kept');
  assert.equal(p.requests.filter(r => r.action === 'keep').length, 1);
});

test('M6 arrows cannot replace a held pointer and Undo cancels it first', async () => {
  const p = await page(), hand = p.find('left-hand');
  await drag(p.find('right-hand'));
  move(hand);
  hand.fire('keydown', { key: 'ArrowUp' });
  hand.fire('pointerup');
  await tick();
  assert.equal(p.checks().at(-1).drags.length, 2);
  const grip = p.find('out');
  move(grip);
  grip.fire('pointermove', { pointerId: 19, clientX: 780 });
  grip.fire('pointerup', { pointerId: 19 });
  grip.fire('keydown', { key: 'ArrowDown' });
  p.host.fire('keydown', { key: 'z', ctrlKey: true });
  grip.fire('pointerup');
  await tick();
  assert.equal(p.checks().length, 2);
  assert.equal(p.checks().at(-1).drags[1].reach, 15);
});

test('S1 one target per part and frame, with the previous target in Undo', async () => {
  const p = await page(), hand = p.find('left-hand');
  await drag(hand);
  const first = p.checks()[0].drags;
  move(hand, 90); hand.fire('pointerup'); await tick();
  assert.equal(p.checks().at(-1).drags.length, 1);
  assert.notDeepEqual(p.checks().at(-1).drags, first);
  p.find('undo').fire('click'); await tick();
  assert.deepEqual(p.checks().at(-1).drags, first);
});

test('S2 one pixel on a clipped grip preserves the original reach', async () => {
  const p = await page({ frame: 5 });
  await drag(p.find('hips'));
  const grip = p.find('in');
  grip.fire('pointerdown', { clientX: 0 }); grip.fire('pointermove', { clientX: 1 }); grip.fire('pointerup');
  await tick();
  assert.equal(p.checks().at(-1).drags[0].reach, 15);
});

test('S3 close zoom keeps an arrow step and names sub-centimetre moves', async () => {
  const p = await page();
  p.matrix[0] = 10;
  p.find('left-hand').fire('keydown', { key: 'ArrowRight' });
  await tick();
  assert.ok(p.requests.find(r => r.action === 'move'), 'arrow step disappeared');
  const { told } = await load('motion-drag-model.js');
  assert.deepEqual(told([0,.0035,0], 0), [{ way: 'up', cm: .4 }]);
});

test('undo restores the source synchronously while a stale check and another cancellation overlap', async () => {
  const {characters:[character]}=await viewFile(), wait=Promise.withResolvers();
  const moved={...character,first:0,end:60,positions:Buffer.alloc(60*22*3*2).toString('base64')};
  const p=await page({answer:r=>r.action==='check'?wait.promise:moved});
  const original=p.person.world.slice();
  await drag(p.find('right-hand'));
  assert.notDeepEqual(p.person.world,original);
  p.find('undo').fire('click');
  assert.deepEqual(p.person.world,original);
  move(p.find('hips'));
  p.window.fire('keydown',{key:'Escape'});
  wait.resolve(moved); await tick();
  assert.deepEqual(p.person.world,original);
  assert.ok(p.find('keep').disabled);
  p.close();
});

test('S5 final contact masks update the figure and lane and Undo restores both', async () => {
  const { characters: [character] } = await viewFile(), metrics = { slideMetres: 0, beyondDegrees: 0 };
  const p = await page({ answer: r => r.action === 'check' && { ...character, first: 0, end: 60, contacts: Buffer.alloc(60).toString('base64'),
    before: metrics, after: metrics, short: [], moved: [] } });
  const old = p.person.contacts.slice();
  await drag(p.find('right-foot'));
  assert.equal(p.person.contacts[30], 0);
  assert.ok(p.lanes());
  const lanes = p.lanes();
  p.find('undo').fire('click'); await tick();
  assert.deepEqual(p.person.contacts, old);
  assert.ok(p.lanes() > lanes);
});

test('S7 repeated grip arrows coalesce full checks', async () => {
  const p = await page();
  await drag(p.find('left-hand'));
  for (let i = 0; i < 8; i++) { p.find('out').fire('keydown', { key: 'ArrowRight' }); await tick(); }
  await new Promise(resolve => setTimeout(resolve, 420));
  assert.equal(p.checks().length, 2);
  assert.equal(p.checks()[1].drags[0].reach, 23);
});

test('S8 sliders announce the endpoints, span and reach, and keyboard edits are live', async () => {
  const p = await page();
  await drag(p.find('left-hand'));
  const grips = [p.find('in'), p.find('out')];
  assert.deepEqual(grips.map(g => g['aria-valuenow']), ['15','45']);
  assert.deepEqual(grips.map(g => [g['aria-valuemin'], g['aria-valuemax']]), [['0','29'],['31','59']]);
  grips[1].fire('keydown', { key: 'ArrowRight' });
  for (const grip of grips) assert.match(grip['aria-valuetext'], /14.*46.*16/);
  assert.equal(p.find('md-now')['aria-live'], 'polite');
});

test('M5 touching an unchanged grip after a partial result keeps the attempt', async () => {
  const p = await page({ answer: async r => { if (r.action === 'keep') throw { code: 'rlink.drag_half' }; } });
  await drag(p.find('left-hand'));
  p.find('keep').fire('click'); await tick();
  const g = p.find('out');
  g.fire('pointerdown'); g.fire('pointerup'); await tick();
  p.find('keep').fire('click'); await tick();
  const keys = p.requests.filter(r => r.action === 'keep').map(r => r.key);
  assert.equal(keys.length, 2);
  assert.equal(keys[1], keys[0]);
});

test('M5 an unwritable draft cannot start a save without its recovery key', async () => {
  const storage = new Map(), p = await page({ storage });
  await drag(p.find('hips'));
  storage.set = () => { throw Error('quota'); };
  p.find('keep').fire('click'); await tick();
  assert.equal(p.requests.filter(r => r.action === 'keep').length, 0);
});

test('scope keys move focus without changing the edit and each time grip can reach both ends by keyboard', async () => {
  const p = await page({ modern: true });
  const group = p.find('md-scopes'), [local, onward, whole, until] = group.children;
  assert.equal(group.role, 'group');
  assert.match(group['aria-label'], /scopeLabel/);
  assert.equal(until['aria-keyshortcuts'], 'Alt+4');
  assert.equal(p.find('undo')['aria-keyshortcuts'], 'Control+Z');
  let focused;
  for (const b of group.children) b.focus = () => { focused = b; };
  for (const [target, key, expected] of [[local,'ArrowDown',whole], [whole,'End',until], [until,'ArrowUp',onward], [onward,'Home',local]]) {
    assert.ok(group.fire('keydown', { target, key }).prevented);
    assert.equal(focused, expected);
    assert.equal(local['aria-pressed'], 'true');
  }
  await drag(p.find('right-hand'));
  const first = p.find('in'), last = p.find('out');
  for (const [grip, key, expected] of [[first,'Home',0], [first,'End',29], [last,'PageUp',41], [last,'PageDown',31], [last,'End',59], [last,'Home',31]]) {
    assert.ok(grip.fire('keydown', { key }).prevented);
    assert.equal(grip['aria-valuenow'], String(expected));
  }
  p.close();
});
