'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage();

const key = (id,frame,part='head') => ({ id, frame, part, reach:10 });
async function timeline(t,{ last=120, frame=30, rows=[key('a',30),key('b',65),key('c',65,'chest'),key('d',112)], chosen=rows[0] }={}) {
  const { createTimeline } = await page.load('motion-drag-timeline.js'), { el } = await page.load('util.js');
  const life = new AbortController(), calls = [], state = { frame, rows, chosen };
  const paint = () => api.paint(state);
  const api = createTimeline({
    last, el, signal:life.signal, doc:document, win:window, busy:()=>state.busy, canRetime:()=>!state.locked,
    words:(name,v)=>name+' '+(v?.frame ?? v?.n ?? ''), span:d=>[Math.max(0,d.frame-d.reach),Math.min(last,d.frame+d.reach)],
    seek(f) { state.frame=f; state.chosen=null; calls.push(['seek',f]); paint(); },
    choose(row) { state.chosen=row; state.frame=row.frame; calls.push(['choose',row.id]); paint(); },
    retime(row,f) {
      assert.equal(api.dragging,false,'the editor can own the gesture again');
      calls.push(['move',row.id,f]);
      if (rows.some(d=>d.part===row.part && d.frame===f)) return false;
      state.frame=row.frame=f; state.chosen=row; paint();
      return true;
    }
  });
  const { root } = api;
  document.body.append(root);
  t.after(()=>{ life.abort(); root.remove(); });
  paint();
  const get = sel=>root.querySelector(sel), button = name=>get('[data-time="'+name+'"]');
  const point = f=>get('[data-time-frame="'+f+'"]'), plot=get('.md-time-plot'), ruler=get('.md-time-ruler');
  const press = (key,shiftKey=false)=>page.fire(ruler,'keydown',{key,shiftKey});
  const pointer = (type,x,target=plot,id=4)=>page.fire(target,type,{button:0,pointerId:id,clientX:x});
  return {api,root,get,button,point,ruler,press,pointer,calls,state,paint,life};
}

test('edits sharing a frame remain selectable in chronological order, even without a mouse', async t => {
  const {point,button,press,calls,state,root,api}=await timeline(t);
  assert.equal(root.querySelectorAll('.md-time-key').length,3);
  assert.equal(point(65).dataset.count,'2');
  assert.equal(point(65).dataset.timeParts,'head chest');
  assert.equal(point(30).getAttribute('aria-pressed'),'true');
  assert.ok(button('previous').disabled);
  button('next').click();
  press('ArrowRight',true); press('ArrowLeft',true);
  point(65).click();
  assert.equal(point(65).dataset.timePart,'chest');
  assert.match(point(65).getAttribute('aria-label'),/chest\s+2\/2/);
  assert.match(root.querySelector('.md-time-ruler').getAttribute('aria-valuetext'),/part.chest/);
  assert.deepEqual(calls,[['choose','b'],['choose','c'],['choose','b'],['choose','c']]);
  api.jump(1);
  assert.equal(state.chosen.id,'d');
  assert.ok(button('next').disabled);
  state.busy=true; press('ArrowLeft',true);
  assert.equal(api.jump(-1),false);
  assert.equal(state.chosen.id,'d');
});

test('wheel zoom keeps the pointer frame fixed without seeking or losing the selected span', async t => {
  const {root,ruler,button,point,calls,get,state,paint}=await timeline(t);
  const bounds=()=>[+root.dataset.first,+root.dataset.last];
  const wheel=deltaY=>page.fire(ruler,'wheel',{deltaY,ctrlKey:true,clientX:480});
  assert.equal(get('.md-time-extent').textContent,'20–40');
  assert.match(button('fit').getAttribute('aria-description'),/part.head/);
  wheel(-1);
  assert.deepEqual(bounds(),[48,108]);
  assert.ok(get('.md-time-head').hidden && !point(30) && point(65));
  wheel(-1);
  assert.deepEqual(bounds(),[72,102]);
  wheel(1);
  assert.deepEqual(bounds(),[48,108]);
  button('fit').click();
  assert.deepEqual(bounds(),[20,40]);
  assert.equal(state.frame,30);
  assert.deepEqual(calls,[]);
  state.chosen=null;
  paint();
  assert.equal(button('fit').getAttribute('aria-description'),'');
  assert.ok(get('.md-time-extent').hidden && button('fit').disabled);
});

test('nearby keys prefer the nearest centre even if the selected key covers its neighbour', async t => {
  const {point,pointer,calls}=await timeline(t,{rows:[key('a',30),key('b',31)]});
  pointer('pointerdown',155,point(30));
  pointer('pointerup',155);
  assert.deepEqual(calls,[['choose','b']]);
  assert.equal(point(31).getAttribute('aria-pressed'),'true');
});

test('scrubbing over the ruler changes only the playhead, and Escape undoes a seek', async t => {
  const {api,point,ruler,press,pointer,calls,state}=await timeline(t);
  pointer('pointerdown',150,ruler); pointer('pointermove',430); pointer('pointerup',430);
  assert.equal(state.frame,86);
  assert.equal(ruler.getAttribute('aria-valuenow'),'86');
  assert.equal(api.dragging,false);
  pointer('pointerdown',350,ruler); press('Escape');
  assert.equal(state.frame,86);
  press('ArrowLeft'); assert.equal(state.frame,85);
  press('Home'); assert.equal(state.frame,0);
  press('End'); assert.equal(state.frame,120);
  assert.ok(point(30) && calls.every(([action])=>action==='seek'));
});

test('dragging a diamond previews the target, commits once and lets the editor refuse conflicts', async t => {
  const {api,get,point,pointer,calls}=await timeline(t);
  pointer('pointerdown',149,point(30));
  assert.equal(api.dragging,true);
  pointer('pointermove',177); pointer('pointermove',202,undefined,9); pointer('pointermove',249);
  assert.equal(get('.md-time-now').textContent,'timeline.target 50');
  assert.ok(point(30) && !point(50));
  assert.deepEqual(calls,[]);
  pointer('pointerup',249); pointer('lostpointercapture',249);
  assert.deepEqual(calls,[['move','a',50]]);
  assert.ok(point(50) && !point(30));
  pointer('pointerdown',250,point(50)); pointer('pointermove',325); pointer('pointerup',325);
  assert.deepEqual(calls.at(-1),['move','a',65]);
  assert.ok(point(50) && point(65));
  assert.ok(get('.md-time-ghost').hidden);
  assert.equal(get('.md-time-now').textContent,'at 50');
});

test('losing focus, capture, or the page can never commit a pending edit', async t => {
  const {api,point,press,pointer,calls,life}=await timeline(t);
  const stop = [()=>press('Escape'),()=>window.dispatchEvent(new Event('blur')),()=>pointer('lostpointercapture',250),
    ()=>pointer('pointercancel',250),()=>pointer('pointerdown',260,point(65),7),()=>life.abort()];
  for (const cancel of stop) {
    pointer('pointerdown',150,point(30)); pointer('pointermove',250); cancel(); pointer('pointerup',250);
    assert.equal(api.dragging,false);
    assert.ok(point(30));
  }
  assert.deepEqual(calls,[]);
});

test('zoom changes only the frame window and follows playback outside it', async t => {
  const {api,root,ruler,button,point,calls,press}=await timeline(t);
  const bounds=()=>[+root.dataset.first,+root.dataset.last];
  button('fit').click();
  assert.deepEqual(bounds(),[20,40]);
  assert.ok(point(30) && !point(65));
  press('+'); assert.deepEqual(bounds(),[25,35]);
  page.fire(ruler,'wheel',{deltaY:100,ctrlKey:true}); assert.deepEqual(bounds(),[20,40]);
  api.at(119); assert.deepEqual(bounds(),[100,120]);
  assert.equal(ruler.getAttribute('aria-valuenow'),'119');
  button('all').click(); assert.deepEqual(bounds(),[0,120]);
  assert.deepEqual(calls,[]);
});

test('the endpoints remain visible on a single frame and a long clip', async t => {
  for (const last of [0,9599]) {
    const {root,button,ruler,press}=await timeline(t,{last,frame:0,rows:[]});
    assert.ok(button('previous').disabled && button('next').disabled && button('fit').disabled);
    const labels=root.querySelectorAll('.md-time-tick');
    assert.equal(+labels[0].textContent,0);
    assert.equal(+labels.at(-1).textContent,last);
    assert.ok(labels.length<=14);
    press('End'); press('+');
    assert.equal(+ruler.getAttribute('aria-valuenow'),last);
    assert.ok(Number.isFinite(parseFloat(root.querySelector('.md-time-head').style.left)));
  }
});
