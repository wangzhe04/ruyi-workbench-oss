'use strict';
// The clock of the 3D player, picture by picture: with "Loop" on a take starts over, whatever the screen's rhythm.
// The real player runs in a small page (lib/page-dom.js); what it draws goes nowhere.
require('../lib/self-isolate-home.js');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const { viewFile } = require('../lib/motion-stage-fixture');

const page = openPage();
page.canvas = new Proxy({}, { get: (made, key) => key in made ? made[key] : () => ({ addColorStop() {}, loseContext() {} }), set: (made, key, value) => { made[key] = value; return true; } });
globalThis.WebGL2RenderingContext = class {};
globalThis.Worker = class { postMessage() {} terminate() {} };
let waiting = [], number = 0, clock = 1000, mountStage, parseView, t;
globalThis.requestAnimationFrame = work => { waiting.push([++number, work]); return number; };
globalThis.cancelAnimationFrame = id => { waiting = waiting.filter(row => row[0] !== id); };
before(async () => {
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  ({ parseView } = await page.load('motion-stage-data.js'));
  ({ mountStage } = await page.load('motion-stage.js'));
});

// Plays a take of 60 frames (2 seconds) for some seconds and tells the frames that were shown and how often it began anew.
async function watch({ hz, speed = 1, seconds = 9, part = null, loop = true }) {
  const life = new AbortController(), heard = [];
  const stage = mountStage(page.add('div'), { takes: [{ scene: parseView(await viewFile({ frames: 60, fps: 30 })), label: 'x' }], signal: life.signal, onClock: at => heard.push(at) });
  const pace = stage.root.querySelector('.ms-speed');
  pace.value = String(speed);
  pace.onchange();
  if (part) { stage.loopOver(...part); stage.play(); }
  if (!loop) page.fire(stage.root.querySelectorAll('button').find(node => node.title.startsWith(t('hl.stage.loop') + ' ')), 'click');
  const frames = [];
  for (let i = 0; i < hz * seconds; i += 1) {
    clock += 1000 / hz;
    const now = waiting;
    waiting = [];
    for (const [, work] of now) work(clock);
    frames.push(stage.frame);
  }
  const result = { starts: frames.filter((frame, i) => frame < frames[i - 1]).length, highest: Math.max(...frames), lowest: Math.min(...frames), playing: stage.playing, late: Math.max(...heard.map(at => at.seconds)) };
  life.abort();
  waiting = [];
  return result;
}

for (const [hz, speed, least] of [[60, 1, 4], [144, 1, 4], [30, 1, 4], [60, .5, 2], [60, 2, 8]]) test(`a whole take starts over at ${hz} pictures a second and ${speed} times the speed`, async () => {
  const seen = await watch({ hz, speed });
  assert.ok(seen.starts >= least, `${seen.starts} new starts in 9 seconds`);
  assert.deepEqual([seen.lowest, seen.highest, seen.playing], [0, 59, true]);
  assert.ok(seen.late < 2, `the clock said ${seen.late} of 2 seconds`);
});
test('pausing projects the hands and feet, and a keyboard edit names the displayed frame', async () => {
  const { poseHandles } = await page.load('look-work-pose.js');
  const life = new AbortController(), drafts = [], pose = poseHandles(text => drafts.push(text),life.signal);
  const stage = mountStage(page.add('div'), { takes:[{ scene:parseView(await viewFile({frames:60})), label:'walk' }],
    signal:life.signal, onPose:pose.draw });
  const draw = () => {
    clock += 20;
    const next = waiting;
    waiting = [];
    for (const [,work] of next) work(clock);
  };
  try {
    stage.seek(21);
    draw();
    const joints = stage.root.querySelectorAll('.look-work-joint');
    assert.equal(joints.length,4);
    const hand = joints[0];
    assert.ok(parseFloat(hand.style.left)>0 && parseFloat(hand.style.top)>0);
    page.fire(hand,'keydown',{ key:'ArrowUp' });
    assert.equal(drafts.length,0);
    page.fire(hand,'keydown',{ key:'Enter' });
    assert.deepEqual(drafts,[t('look.work.raise',{frame:21,part:hand.getAttribute('aria-label'),cm:5})]);
    hand.hasPointerCapture = id => id === 8;
    page.fire(hand,'pointerdown',{ button:0,isPrimary:true,pointerId:8,clientY:50 });
    page.fire(hand,'pointermove',{ pointerId:8,clientY:50+10*Number(hand.dataset.scale) });
    assert.equal(drafts.length,1);
    page.fire(hand,'pointerup',{ pointerId:8 });
    assert.equal(drafts[1],t('look.work.lower',{frame:21,part:hand.getAttribute('aria-label'),cm:10}));
    page.fire(hand,'keydown',{ key:'ArrowDown' });
    stage.play();
    draw();
    assert.equal(stage.root.querySelector('.look-work-joint'),null);
    assert.equal(drafts.length,2);
  } finally { life.abort(); waiting=[]; }
});

test('a picked part still loops inside its ends', async () => {
  const seen = await watch({ hz: 60, part: [10, 30] });
  assert.ok(seen.starts >= 11, String(seen.starts));
  assert.deepEqual([seen.lowest, seen.highest, seen.playing], [10, 29, true], 'the out point is exclusive');
});
test('without "Loop" it stops on the last frame', async () => {
  const seen = await watch({ hz: 60, loop: false });
  assert.deepEqual([seen.starts, seen.highest, seen.playing], [0, 59, false]);
});

test('hiding the page stops the sound clock even with a frame already scheduled', async () => {
  const life = new AbortController(), heard = [];
  const stage = mountStage(page.add('div'), { takes: [{ scene: parseView(await viewFile()) }],
    signal: life.signal, onClock: value => heard.push(value) });
  const advance = () => {
    clock += 80;
    const next = waiting;
    waiting = [];
    for (const [, work] of next) work(clock);
  };
  try {
    stage.play();
    advance();
    advance();
    const frame = stage.frame;
    assert.equal(heard.at(-1).playing, true);
    document.hidden = true;
    page.fire(document, 'visibilitychange');
    advance();
    advance();
    assert.equal(heard.at(-1).playing, false);
    assert.equal(stage.frame, frame);
    document.hidden = false;
    page.fire(document, 'visibilitychange');
    advance();
    assert.equal(stage.frame, frame);
    assert.equal(heard.at(-1).playing, true);
  } finally { document.hidden = false; life.abort(); waiting = []; }
});

// Test camera gestures through the mounted player. The projection sent to the handles is the observable camera state.
async function editable(run) {
  const { project } = await page.load('motion-stage-math.js');
  page.canvas.isContextLost = () => false;
  const life = new AbortController(), root = page.add('div'), host = document.createElement('div');
  const inspector = document.createElement('button'), field = document.createElement('input');
  root.append(host, inspector, field);
  const point = [.38, 1.27, .1], editor = { root, focus: () => point, busy: () => false };
  let pictures, pane;
  const takes = [{ scene: parseView(await viewFile({ frames: 60 })), label: 'walk' }];
  const stage = mountStage(host, { takes, signal: life.signal, editor, autoplay: false,
    onPose: value => { pane = value; },
    onDraw: (a, b) => { pictures = b ? [a,b] : [a]; } });
  const draw = () => { stage.draw(); return pictures.map(matrix => project(matrix, point)); };
  const key = (code, value, target = stage.canvas, modifiers = {}) => page.fire(target, 'keydown', { code, key: value, ...modifiers });
  try { await run({ stage, inspector, field, editor, draw, key, pose: () => { stage.draw(); return pane; } }); }
  finally { life.abort(); root.remove(); waiting = []; delete page.canvas.isContextLost; }
}

test('free camera stops at the horizon and cannot pan, zoom or focus through the ground', () =>
  editable(({stage, key, pose, editor}) => {
    const drag = (button, dy) => {
      page.fire(stage.canvas, 'pointerdown', {button, pointerId:9, clientX:180, clientY:140});
      page.fire(stage.canvas, 'pointermove', {pointerId:9, clientX:180, clientY:140+dy});
      page.fire(stage.canvas, 'pointerup', {pointerId:9});
      return pose();
    };
    const height = p => p.camera.eye[1] - p.ground.y;
    const level = height(drag(0,-600));
    assert.ok(level>0);
    key('KeyS','s');
    key('Minus','-');
    assert.ok(Math.abs(height(pose())-level)<1e-6, 'zoom at the horizon does not sink the eye');
    const bottom = height(drag(2,-3000));
    assert.ok(bottom>0 && bottom<level);
    assert.equal(height(drag(2,-3000)),bottom);
    assert.ok(height(drag(2,10))>bottom, 'reversing immediately lifts the camera');
    editor.focus=()=>[0,-.1,0];
    key('NumpadDecimal','.');
    assert.ok(height(pose())>0);
    stage.dualView(true);
    assert.ok(height(drag(2,-3000))>0);
    assert.equal(stage.playing,false);
  }));

test('losing capture or focus ends a scrub and another pointer cannot steal it', () =>
  editable(({stage})=>{
    const track=stage.root.querySelector('.ms-track');
    track.getBoundingClientRect=()=>({left:0,top:0,width:590});
    const pointer=(event,x,id=1)=>page.fire(track,event,{button:0,buttons:1,clientX:x,clientY:20,pointerId:id,pointerType:'mouse'});
    pointer('pointerdown',100);
    pointer('pointermove',150,2); pointer('pointerup',150,2);
    assert.equal(stage.frame,10);
    pointer('pointermove',200); assert.equal(stage.frame,20);
    pointer('lostpointercapture',200);
    pointer('pointermove',300); assert.equal(stage.frame,20);
    pointer('pointerdown',400);
    window.dispatchEvent(new Event('blur'));
    pointer('pointermove',500); assert.equal(stage.frame,40);
  }));

test('scrubbing owns the playback clock, including the loop handles and a pending preview', () =>
  editable(({stage, key}) => {
    const track = stage.root.querySelector('.ms-track'), slider = stage.root.querySelector('.ms-slider');
    track.getBoundingClientRect = () => ({left:0,top:0,width:590});
    const press = (node,x) => page.fire(node,'pointerdown',{button:0,buttons:1,clientX:x,clientY:20,pointerId:4});
    const lift = () => page.fire(track,'pointerup',{pointerId:4});
    stage.loopOver(10,30);
    stage.previewOnce(0,50,20);
    press(track.querySelector('.ms-handle'),100);
    assert.equal(stage.playing,false);
    lift();
    press(track,150);
    key('Space',' ',slider);
    assert.equal(stage.playing,false);
    assert.equal(stage.frame,15);
    lift();
    key('Space',' ',slider);
    assert.equal(stage.playing,true);
  }));

test('minimizing cancels a preview, keeps its playhead and drops an unfinished scrub', () =>
  editable(({stage, editor}) => {
    editor.root.className = 'hl-backdrop';
    const track = stage.root.querySelector('.ms-track');
    track.getBoundingClientRect = () => ({left:0,top:0,width:590});
    stage.previewOnce(12,35,25);
    page.fire(stage.root,'hl:pause');
    assert.equal(stage.frame,12);
    assert.equal(stage.playing,false);
    page.fire(track,'pointerdown',{button:0,clientX:200,clientY:20,pointerId:4});
    page.fire(stage.root,'hl:pause');
    editor.root.dataset.window = 'min';
    stage.play();
    stage.previewOnce(0,30,21);
    assert.equal(stage.playing,false);
    editor.root.dataset.window = 'max';
    page.fire(track,'pointermove',{buttons:1,clientX:400,clientY:20,pointerId:4});
    assert.equal(stage.frame,20);
    stage.play();
    assert.equal(stage.playing,true);
  }));

test('one preview can cross a loop boundary, return to the edit frame and leave the loop intact', () =>
  editable(({stage}) => {
    stage.loopOver(10,30);
    stage.previewOnce(25,32,17);
    const frames = [];
    for (let i=0; i<50 && stage.playing; i++) {
      clock += 1000/60;
      const next = waiting;
      waiting = [];
      for (const [, work] of next) work(clock);
      frames.push(stage.frame);
    }
    assert.equal(stage.playing,false);
    assert.equal(Math.max(...frames),32);
    assert.equal(stage.frame,17);
    assert.equal(stage.root.querySelector('.ms-slider').value,'17');
    stage.seek(45);
    stage.play();
    assert.equal(stage.frame,10);
  }));

test('previewing a sampled take uses source frames for the start, inclusive end and return', async () => {
  const life = new AbortController(), heard = [];
  const scene = parseView({ ...await viewFile({ frames: 60, fps: 10 }), step: 3 });
  const stage = mountStage(page.add('div'), { takes: [{ scene, label: 'sampled' }], autoplay: false,
    signal: life.signal, onFrame: frame => heard.push(frame) });
  try {
    stage.loopOver(3, 30);
    stage.previewOnce(61, 80, 68);
    assert.equal(stage.frame, 60);
    const frames = [];
    for (let i = 0; i < 60 && stage.playing; i++) {
      clock += 1000/60;
      const batch = waiting;
      waiting = [];
      for (const [, work] of batch) work(clock);
      frames.push(stage.frame);
    }
    assert.deepEqual([Math.max(...frames), stage.frame, heard.at(-1), stage.playing], [78, 66, 66, false]);
    assert.equal(stage.root.querySelector('.ms-slider').value, '22');
    stage.previewOnce(72, 74, 72);
    assert.deepEqual([stage.frame, stage.playing], [66, false]);
    stage.previewOnce(60, 78, 66);
    stage.seek(99);
    assert.deepEqual([stage.frame, stage.playing], [99, false]);
    stage.play();
    assert.equal(stage.frame, 3);
  } finally { life.abort(); waiting = []; }
});

test('the keypad changes view and frames a selected joint in both panes, without stepping the timeline', () =>
  editable(({ stage, inspector, field, editor, draw, key }) => {
    stage.seek(19);
    const view = () => stage.root.querySelector('[data-view][aria-pressed="true"]')?.dataset.view;
    key('Digit1', '1'); assert.equal(view(), 'corner');
    key('Numpad1', '1'); assert.equal(view(), 'front');
    key('Numpad3', 'PageDown', inspector); assert.equal(view(), 'side');
    key('Numpad7', 'Home'); assert.equal(view(), 'top');
    key('Numpad1', '1', field);
    key('Numpad1', '1', stage.root.querySelector('.ms-speed'));
    key('Numpad1', '1', inspector, { altKey: true });
    key('Numpad1', '1', stage.canvas, { ctrlKey: true });
    assert.equal(view(), 'top');
    key('Period', '.'); assert.equal(stage.frame, 20);
    stage.dualView(true);
    editor.busy = () => true;
    key('Numpad1', '1'); key('NumpadDecimal', '.');
    assert.ok(stage.dual);
    assert.equal(stage.frame, 20);
    const before = draw();
    editor.busy = () => false;
    stage.play();
    key('NumpadDecimal', 'Delete', inspector);
    assert.equal(stage.playing, false);
    assert.equal(stage.frame, 20);
    const after = draw();
    assert.equal(after.length, 2);
    after.forEach(({ x, y, w }, i) => {
      assert.ok(Math.abs(x-.5)<1e-5 && Math.abs(y-.5)<1e-5);
      assert.ok(w < before[i].w);
    });
    key('Numpad1', '1');
    assert.equal(stage.dual, false);
    assert.equal(view(), 'front');
  }));

test('Alt drags over the handles belong to the camera, including the right-hand view of a split', () =>
  editable(({ stage, editor, draw, key }) => {
    const layer = document.createElement('div'), dot = document.createElement('button');
    layer.className = 'md-handles';
    layer.append(dot); stage.root.querySelector('.ms-view').append(layer);
    let edits = 0;
    dot.addEventListener('pointerdown', () => edits++);
    const drag = (button, dx, dy, start = 490) => {
      page.fire(dot, 'pointerdown', { altKey: true, button, pointerId: 7, clientX: start, clientY: 130 });
      page.fire(stage.canvas, 'pointermove', { pointerId: 7, clientX: start + dx, clientY: 130 + dy });
      page.fire(stage.canvas, 'pointerup', { pointerId: 7 });
      return draw();
    };
    stage.dualView(true);
    key('NumpadDecimal', '.');
    const [front, side] = drag(1, 30, 0);
    assert.ok(Math.abs(front.x - .5)<1e-5 && Math.abs(side.x - .6)<1e-5, '30 pixels in a pane 300 pixels wide');
    const zoomed = drag(2, 0, -24);
    assert.ok(zoomed[0].w < front.w && zoomed[1].w < side.w);
    assert.equal(document.activeElement, stage.canvas);
    page.fire(dot, 'wheel', { deltaY: 90 });
    const out = draw();
    assert.ok(out[1].w > zoomed[1].w);
    editor.busy = () => true;
    page.fire(dot, 'wheel', { deltaY: 90 });
    assert.deepEqual(draw(), out, 'a depth wheel gesture leaves the camera alone');
    editor.busy = () => false;
    const orbit = drag(0, 30, -12);
    assert.equal(orbit.length, 1);
    assert.ok(Math.abs(orbit[0].x - .5) > .01, 'orbit starts from the right pane');
    assert.equal(edits, 0);
    page.fire(dot, 'pointerdown', { button: 0, pointerId: 8 });
    assert.equal(edits, 1, 'without Alt a handle edits the pose');
  }));
