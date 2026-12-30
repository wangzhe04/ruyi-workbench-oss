'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');
const curves = load('motion-drag-curves.js'), model = load('motion-drag-model.js');

test('the requested weight follows the engine smoothstep, including partial ramps near a cut', async () => {
  const { curveWeight } = await curves;
  const samples = scope => [0,3,6,9,12,15,18,21,24,25].map(f => curveWeight({ frame:12, reach:12, scope }, f));
  assert.deepEqual(samples('local'), [0,.15625,.5,.84375,1,.84375,.5,.15625,0,0]);
  assert.deepEqual(samples('onward'), [0,.15625,.5,.84375,1,1,1,1,1,1]);
  assert.deepEqual(samples('until'), [1,1,1,1,1,.84375,.5,.15625,0,0]);
  assert.deepEqual(samples('whole'), Array(10).fill(1));
  assert.equal(curveWeight({ frame:3, reach:12 }, 0), .84375);
  assert.equal(curveWeight({ frame:57, reach:8, scope:'until' }, 59), .84375);
});

test('fields show world-space differences in centimetres, respect the hips floor, and preserve angle limits', async () => {
  const { curveChannels } = await curves;
  const row = { part:'body', from:[1,1,1], position:[.945,1.13,1.32] };
  assert.deepEqual(curveChannels(row).map(c => [c.key,c.value]), [['x',-5.5],['z',32]]);
  assert.equal(curveChannels({ ...row, part:'hips' })[1].min, -85);
  assert.deepEqual(curveChannels({ part:'head', angles:{ pitchDegrees:-5 } }),
    [{ key:'yawDegrees', min:-80, max:80, value:0 }, { key:'pitchDegrees', min:-60, max:60, value:-5 }]);
});

// No browser required. Route edits through the real model and repaint synchronously, just as mountDrag does.
async function fixture({ canBezier=true, pause=()=>{} }={}) {
  const { createDragCurves } = await curves, { createList, setCurveValue } = await model;
  const nodes = [], edits = [], seeks = [], list = createList(60);
  function el(tag, cls, textContent) {
    const events = {};
    const node = { tag, cls, textContent, children:[], dataset:{}, style:{},
      setAttribute(k,v) { this[k] = v; }, append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
      getBoundingClientRect() { return { left:0, width:300, height:80 }; },
      get valueAsNumber() { return Number(this.value); },
      reportValidity() { return this.value && this.valueAsNumber >= this.min && this.valueAsNumber <= this.max; },
      addEventListener(k,fn) { (events[k] ||= []).push(fn); },
      fire(type,opts) { for (const fn of events[type] || []) fn({ target:this, stopPropagation() {}, preventDefault() {}, ...opts }); }
    };
    nodes.push(node);
    return node;
  }
  const gesture = { active:false, bind(node,start,move,done) {
    node.start = () => { gesture.active = start({ clientX:0, clientY:0 }); };
    node.move = move;
    node.done = () => { gesture.active = false; done(); };
  } };
  const actions = el('div','md-key-edit');
  const ui = createDragCurves({ el, words:(k,v) => k+JSON.stringify(v || {}), gesture, doc:{ createElementNS:el }, frames:60,
    canBezier, pause, seek:f => seeks.push(f), actions,
    edit:(d,k,v,done) => {
      edits.push([k,v,done]);
      assert.ok(setCurveValue(list,d,k,v,done));
      ui.paint(list.rows.includes(d) ? d : null, d.frame, false);
    }
  });
  const row = list.add('left-hand',20,[0,1,0],10);
  row.position[1] = 1.04;
  ui.paint(row,20,false);
  ui.root.open = true; ui.root.fire('toggle');
  const find = key => nodes.find(n => n.dataset.curve === key || n.cls === key);
  return { ui,find,edits,seeks,list,row,actions,gesture };
}

test('enlarging a graph keeps the selection and playback position, and yields to typing, IME and gestures', async () => {
  const { ui, find, edits, seeks, gesture, row } = await fixture();
  const toggle = find('expand'), root = ui.root;
  const key = extra => root.fire('keydown', { key:' ', code:'Space', ctrlKey:true, ...extra });
  assert.equal(toggle['aria-pressed'], 'false');
  toggle.fire('click');
  assert.equal(toggle['aria-pressed'], 'true');
  assert.equal(root.dataset.expanded, 'true');
  for (const extra of [{ repeat:true }, { isComposing:true }, { keyCode:229 }, { target:{ matches:()=>true } }, { altKey:true }]) key(extra);
  gesture.active=true;
  key(); toggle.fire('click');
  gesture.active=false;
  assert.equal(root.dataset.expanded, 'true');
  key();
  assert.equal(toggle['aria-pressed'], 'false');
  key(); ui.paint(row,17,false);
  assert.equal(root.dataset.expanded, 'true');
  root.open=false; root.fire('toggle');
  assert.equal(root.dataset.expanded, 'false');
  root.open=true; root.fire('toggle');
  key(); ui.paint(null,18,false);
  assert.equal(root.dataset.expanded, 'false');
  assert.deepEqual([edits,seeks],[[],[]]);
});

test('the graph is editable through zero, commits once and keeps the selected channel', async () => {
  const { ui,find,edits,list,row,actions } = await fixture();
  assert.equal(find('md-curve-tools').children[0], actions);
  assert.equal(find('channel').value, 'y');
  const value = find('value');
  value.start();
  value.move({ clientY:25.6 });
  assert.equal(row.position[1], 1);
  assert.equal(list.rows[0], row);
  value.move({ clientY:32 });
  value.done();
  assert.deepEqual(edits, [['y',0,false],['y',-1,false],['y',-1,true]]);
  assert.equal(find('amount').value, '-1');
  find('channel').value = 'z';
  find('channel').fire('change');
  find('amount').value = '3.5';
  ui.paint(row,20,false);
  find('amount').fire('keydown', { key:'Enter' });
  find('amount').fire('change');
  assert.deepEqual(edits.slice(3), [['z',3.5,true]]);
  assert.equal(row.position[2], .035);
});

test('a pointer scrubbing the plot keeps its coordinate system until capture ends', async () => {
  const { ui,find,seeks } = await fixture(), plot=find('seek'), expand=find('expand');
  plot.setPointerCapture = id => { plot.held=id; };
  plot.hasPointerCapture = id => plot.held===id;
  plot.fire('pointerdown',{ pointerId:3, clientX:150, button:0 });
  plot.fire('pointerdown',{ pointerId:5, clientX:180, button:0 });
  plot.fire('pointerup',{ pointerId:5 });
  expand.fire('click');
  assert.equal(ui.root.dataset.expanded,'false');
  assert.deepEqual(seeks,[20]);
  plot.fire('lostpointercapture',{pointerId:3});
  expand.fire('click');
  assert.equal(ui.root.dataset.expanded,'true');
});

test('fade grips retain their initial scale throughout a gesture and respect one-sided and full scopes', async () => {
  const { ui,find,edits,row } = await fixture();
  const incoming = find('in'), outgoing = find('out');
  incoming.start();
  incoming.move({ clientX:-40 });
  incoming.move({ clientX:-80 });
  incoming.done();
  assert.deepEqual(edits, [['reach',14,false],['reach',18,false],['reach',18,true]]);
  outgoing.fire('keydown',{ key:'ArrowLeft' });
  assert.deepEqual(edits.at(-1), ['reach',17,'soon']);
  row.scope = 'onward'; ui.paint(row,20,false);
  assert.ok(!incoming.hidden && outgoing.hidden);
  row.scope = 'until'; ui.paint(row,20,false);
  assert.ok(incoming.hidden && !outgoing.hidden);
  row.scope = 'whole'; ui.paint(row,20,false);
  assert.ok(incoming.hidden && outgoing.hidden && find('zoom').hidden);
  ui.paint(row,20,true);
  find('value').fire('keydown',{ key:'ArrowUp' });
  assert.equal(edits.length,4);
  ui.paint(null,20,false);
  assert.ok(!find('md-curve-empty').hidden && find('md-curve-body').hidden);
});

test('sampling moves neither the model nor the playhead until clicked, and the plot can seek by keyboard', async () => {
  const { ui,find,edits,seeks } = await fixture();
  const plot = find('seek'), readout = find('md-curve-sample');
  plot.fire('pointermove',{ clientX:100 });
  assert.match(readout.textContent, /"frame":15.*"n":50/);
  assert.deepEqual(seeks,[]);
  plot.fire('pointerdown',{ clientX:100 });
  ui.at(15);
  plot.fire('keydown',{ key:'ArrowRight' });
  plot.fire('keydown',{ key:'Home' });
  plot.fire('keydown',{ key:'End' });
  find('zoom').fire('click');
  plot.fire('pointerdown',{ clientX:300 });
  assert.deepEqual(seeks,[15,16,0,59,59]);
  assert.deepEqual(edits,[]);
});

function choose(find,key,value) {
  const node = find(key);
  node.value = value;
  node.fire('change');
}

test('the expanded scale shares source frames with the ruler and tracks the ordinate actually edited', async () => {
  const { ui, find, row } = await fixture(), scale=find('md-curve-scale');
  const levels=()=>scale.children.filter(n=>n.cls==='md-curve-level').map(n=>[n.dataset.value,n.style.top]);
  const frames=()=>scale.children.filter(n=>n.cls==='md-curve-frame').map(n=>Number(n.dataset.frame));
  find('expand').fire('click');
  assert.deepEqual(levels(),[['5','10%'],['2.5','30%'],['0','50%'],['-2.5','70%'],['-5','90%']]);
  assert.deepEqual([frames().at(0),frames().at(-1)],[5,35]);
  choose(find,'mode','free');
  assert.deepEqual(levels(),[['100%','14%'],['75%','32%'],['50%','50%'],['25%','68%'],['0%','86%']]);
  for (const f of [2,58]) {
    row.frame=f; ui.paint(row,f,false);
    assert.ok(frames().length>1 && frames().every(n=>Number.isInteger(n) && n>=0 && n<60));
  }
  row.frame=20; ui.paint(row,20,false);
  find('zoom').fire('click');
  assert.deepEqual([frames().at(0),frames().at(-1)],[0,59]);
});

test('each handle has independent time and weight, commits once, and can reset or return to smooth', async () => {
  const { defaultBezier } = await model, { curveWeight } = await curves;
  const { find,row,edits } = await fixture();
  choose(find,'mode','free');
  assert.deepEqual(row.bezier,defaultBezier());
  assert.ok(find('value').hidden);
  const grip = find('in2');
  assert.equal(find('md-curve-anchor').style.left,'50%');
  assert.equal(find('md-curve-anchor').hidden,false);
  assert.equal(grip.style.top,'14%');
  grip.start();
  grip.move({ clientX:-10, clientY:28.8 });
  assert.match(grip.dataset.caption,/56\.667%\n.*50%/);
  assert.match(grip['aria-valuetext'],/56\.667%.*50%/);
  assert.match(grip['aria-description'],/curve.tangent/);
  assert.equal(grip.dataset.left,'false');
  assert.equal(find('out2').dataset.left,'true');
  assert.equal(find('out2').dataset.above,'true');
  assert.deepEqual(row.bezier.in,[1/3,0,.56667,.5]);
  assert.deepEqual(row.bezier.out,defaultBezier().out);
  assert.ok(curveWeight(row,15)<.5);
  assert.ok(Math.abs(curveWeight(row,25)-.5)<1e-8);
  grip.move({ clientX:-500, clientY:300 });
  grip.done();
  assert.equal(row.bezier.in[2],row.bezier.in[0]);
  assert.equal(row.bezier.in[3],0);
  assert.deepEqual(edits.map(e => e[2]),[true,false,false,true]);
  find('out1').fire('keydown',{ key:'ArrowDown', shiftKey:true });
  assert.equal(row.bezier.out[1],.999);
  find('out2').fire('keydown',{ key:'ArrowRight' });
  assert.equal(row.bezier.out[2],.67667);
  choose(find,'handle','in1');
  choose(find,'weight','40');
  choose(find,'phase','25');
  assert.deepEqual(row.bezier.in,[.25,.4,1/3,0]);
  assert.equal(find('in1').dataset.selected,'true');
  find('reset').fire('click');
  assert.deepEqual(row.bezier,defaultBezier());
  choose(find,'mode','auto');
  assert.equal(row.bezier,undefined);
  assert.equal(find('md-curve-anchor').hidden,true);
  assert.ok(find('in1').hidden && !find('value').hidden);
});

test('moving away and back publishes the exact original coordinates, including non-rounded thirds', async () => {
  const { find,row,edits }=await fixture();
  choose(find,'mode','free');
  for (const id of ['in1','in2','out1','out2']) {
    const grip=find(id), before=structuredClone(row.bezier);
    grip.start();
    const inputs=()=>[find('phase').value,find('weight').value], initial=inputs();
    const delta=id==='in1'||id==='out2'?-18:18;
    grip.move({clientX:8,clientY:delta});
    assert.notDeepEqual(row.bezier,before);
    assert.notDeepEqual(inputs(),initial);
    grip.move({clientX:0,clientY:0});
    grip.move({clientX:0,clientY:0});
    assert.deepEqual(row.bezier,before);
    grip.done();
    assert.deepEqual(edits.slice(-2),[['bezier',before,false],['bezier',before,true]]);
    assert.deepEqual(row.bezier,before);
    assert.deepEqual(inputs(),initial);
  }
});

test('free handles stay visible at clipped ends, weight stays editable at zero or negative amplitude', async () => {
  const { ui,find,row,seeks } = await fixture();
  row.frame=1;
  ui.paint(row,1,false);
  choose(find,'mode','free');
  const grip=find('in1');
  assert.ok(parseFloat(grip.style.left)>0);
  choose(find,'channel','z');
  assert.equal(find('amount').value,'0');
  grip.start();
  grip.move({ clientX:0, clientY:-28.8, shiftKey:true });
  grip.done();
  assert.equal(row.bezier.in[1],.05);
  choose(find,'amount','-7');
  assert.equal(find('amount').value,'-7');
  assert.equal(grip.style.top,'82.4%');
  find('seek').fire('pointerdown',{ clientX:0 });
  row.frame=58;
  ui.paint(row,58,false);
  assert.ok(parseFloat(find('out2').style.left)<100);
  find('seek').fire('pointerdown',{ clientX:300 });
  assert.deepEqual(seeks,[0,59]);
  row.scope='onward'; ui.paint(row,58,false);
  assert.ok(!grip.hidden && find('out1').hidden);
  row.scope='until'; ui.paint(row,58,false);
  assert.ok(grip.hidden && !find('out1').hidden);
  row.scope='whole'; ui.paint(row,58,false);
  assert.ok(grip.hidden && find('out1').hidden);
});

test('an older engine hides new handles but can clear the shape of a recovered edit', async () => {
  const { ui,find,row,edits } = await fixture({ canBezier:false });
  assert.ok(find('mode').hidden);
  choose(find,'mode','free');
  assert.deepEqual(edits,[]);
  row.bezier=(await model).defaultBezier();
  ui.paint(row,20,false);
  assert.ok(find('out1').hidden && !find('mode').hidden);
  choose(find,'mode','auto');
  assert.deepEqual(edits,[['bezier',null,true]]);
});

test('pausing on another key or on an empty frame cannot apply a previous handle movement', async () => {
  let stop;
  const { ui,row,find,gesture,edits } = await fixture({ pause:()=>stop?.() });
  choose(find,'mode','free');
  const other={...row,id:'other',frame:25};
  stop=()=>ui.paint(other,25,false);
  find('in2').start();
  assert.ok(!gesture.active);
  stop=()=>ui.paint(null,26,false);
  find('out1').fire('keydown',{ key:'ArrowRight' });
  ui.paint(row,20,false);
  find('in2').start();
  assert.ok(!gesture.active);
  assert.equal(edits.length,1);
});
