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
  assert.deepEqual([seen.highest, seen.playing], [30, true]);
});
test('without "Loop" it stops on the last frame', async () => {
  const seen = await watch({ hz: 60, loop: false });
  assert.deepEqual([seen.starts, seen.highest, seen.playing], [0, 59, false]);
});
