'use strict';
// The clock of the 3D player, picture by picture: with "Loop" on a take starts over, whatever the screen's rhythm.
// The real player runs in a small page (lib/page-dom-modules.js); what it draws goes nowhere.
require('../lib/self-isolate-home.js');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom-modules');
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
test('a picked part still loops inside its ends', async () => {
  const seen = await watch({ hz: 60, part: [10, 30] });
  assert.ok(seen.starts >= 11, String(seen.starts));
  assert.deepEqual([seen.highest, seen.playing], [30, true]);
});
test('without "Loop" it stops on the last frame', async () => {
  const seen = await watch({ hz: 60, loop: false });
  assert.deepEqual([seen.starts, seen.highest, seen.playing], [0, 59, false]);
});
