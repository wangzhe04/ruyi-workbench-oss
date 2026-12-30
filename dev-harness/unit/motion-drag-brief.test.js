'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');
const brief = load('motion-drag-brief.js'), model = load('motion-drag-model.js'), refs = load('work-reference.js');
const input = { frame: 0, frames: 60, fps: 30, active: 'right-hand', scope: 'onward' };
const read = text => JSON.parse(text.split('\n').at(-1));
const hand = { part: 'right-hand', frame: 20, reach: 8, scope: 'onward', from: [.1, .5, 0], position: [.1234567, .6, -.05] };

test('the agent receives only validated timing and weight coordinates for a custom fade', async () => {
  const { motionDragBrief }=await brief;
  const bezier={in:[.1,0,.4,.6],out:[.2,1,.7,0]};
  const render=()=>motionDragBrief({...input,rows:[{...hand,bezier}]});
  const data=read(render());
  assert.deepEqual(data.edits[0].bezier,bezier);
  assert.equal(data.bezierAxes[0],'timeFraction1');
  bezier.in[0]=.9;
  assert.equal(render(),'');
});

test('copying the original describes the playhead in either language without implicitly changing the work selection', async () => {
  const { motionDragBrief } = await brief, { resolveWork, workFor } = await refs;
  const open = { version: 3, ref: 'original-id', group: { name: 'chosen', number: 1, versions: [] } };
  open.group.versions.push(open);
  for (const locale of ['zh-CN','en-US']) {
    const catalog = require('../../ruyi-workbench/app/public/locales/' + locale + '.json');
    const text = motionDragBrief({ ...input, locale, words: k => catalog['hl.drag.' + k] });
    assert.match(text, locale === 'zh-CN' ? /第 0 帧 · 右手 · 从这里往后/ : /Frame 0 · right hand · From here/);
    assert.match(text, locale === 'zh-CN' ? /原版动作，尚无修改/ : /Original motion. No edits/);
    assert.match(text, locale === 'zh-CN' ? /勿覆盖原件/ : /Never overwrite the original/);
    assert.deepEqual(read(text), { source: 'selected-original', state: 'original', frames: 60, fps: 30, frameBase: 0,
      currentFrame: 0, selectedPart: 'right-hand', scope: 'onward', edits: [] });
    for (const rows of [[], [hand]]) {
      const prose = motionDragBrief({ ...input, locale, rows });
      assert.equal(resolveWork(prose, [open.group], open), null);
      assert.equal(workFor(prose, { open }).work.ref, open.ref);
    }
  }
});

test('the unsaved selection and the current frame can differ, and local drags keep both fade edges', async () => {
  const { motionDragBrief } = await brief;
  const rows = [hand, { ...hand, frame: 1, scope: 'local' }, { ...hand, part: 'body', frame: 40, scope: 'whole' },
    { ...hand, part: 'left-foot', frame: 50, scope: 'until' }];
  const args = { ...input, chosen: hand, rows };
  const text = motionDragBrief(args), en = motionDragBrief({ ...args, locale: 'en-US' });
  assert.match(text, /尚未另存/);
  assert.match(en, /Unsaved preview targets/);
  const record = read(text);
  assert.deepEqual(record, read(en));
  assert.equal(record.currentFrame, 0);
  assert.equal(record.state, 'unsaved-preview');
  assert.deepEqual(record.edits[0], { selected: true, part: 'right-hand', frame: 20, scope: 'onward', spanInclusive: [12,59],
    fadeFrames: 8, point: 'wrist', axes: 'XYZ', worldTargetMetres: [.12346,.6,-.05], dragDeltaMetres: [.02346,.1,-.05] });
  assert.deepEqual(record.edits.map(e => e.spanInclusive), [[12,59],[0,9],[0,59],[0,58]]);
  assert.equal(record.edits[1].selected, undefined);
  assert.equal(record.edits[2].fadeFrames, undefined);
  assert.deepEqual(record.edits[2].worldTargetMetres, [.12346,-.05]);
  assert.equal(record.edits[2].axes, 'XZ');
  assert.equal(record.edits[3].point, 'ankle');
});

test('the record distinguishes added angles, absolute swivel, and bend guides and contains only editor targets', async () => {
  const { motionDragBrief } = await brief, { createList } = await model;
  const list = createList(60);
  const head = list.add('head', 20, [.1,1,.2], 6);
  head.angles.yawDegrees = -7;
  const knee = list.add('left-knee', 0, [0,.5,0], 9);
  knee.swivelSet = true;
  const elbow = list.add('right-elbow', 20, [.1,.8,0], 8, 'onward');
  delete elbow.angles;
  elbow.position[0] += .15;
  elbow.followId = 'private-link';
  const sensitive = { sessionId: 'private-session', ref: 'rlink:private-work', label: 'C:/private-path', token: 'private-token',
    key: 'private-temporary-key', source: '/home/private-location' };
  const rows = list.rows.map(d => ({ ...d, ...sensitive }));
  const original = structuredClone(rows);
  const text = motionDragBrief({ ...input, ...sensitive, rows, active: 'head', chosen: head });
  assert.doesNotMatch(text, /private|rlink:|followId|sessionId/);
  for (const row of rows) assert.ok(!text.includes(row.id));
  assert.deepEqual(rows, original);
  const [look, bend, guide] = read(text).edits;
  assert.deepEqual(look.addedAngles, { yawDegrees: -7, pitchDegrees: 0 });
  assert.equal(look.worldTargetMetres, undefined);
  assert.equal(bend.swivelTargetDegrees, 0);
  assert.equal(guide.point, 'bendGuide');
  assert.deepEqual(guide.worldTargetMetres, [.25,.8,0]);
});

test('invalid or untrusted fields cannot turn into a partial brief', async () => {
  const { motionDragBrief } = await brief;
  for (const override of [{ frame: 60 }, { fps: Infinity }, { active: 'private-path' }, { scope: 'invalid' }, { rows: Array(25).fill(hand) }])
    assert.equal(motionDragBrief({ ...input, ...override }), '');
  for (const bad of [null, { ...hand, part: 'private-label' }, { ...hand, frame: -1 }, { ...hand, scope: 'private-scope' },
    { ...hand, position: [0,'private-id',0] }, { ...hand, from: Array(3) }, { ...hand, part: 'chest' },
    { ...hand, part: 'chest', angles: { private: 0 } }, { ...hand, part: 'head', angles: { yawDegrees: 81 } }])
    assert.equal(motionDragBrief({ ...input, rows: [hand, bad] }), '');
});
