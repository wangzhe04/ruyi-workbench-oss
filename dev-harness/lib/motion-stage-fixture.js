'use strict';
// A walking figure made of formulas: no engine, no real take. It feeds the tests of the 3D player.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = file => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js', file)).href);
const b64 = typed => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');

// Joint offsets from the parent in a neutral pose, metres, for the 22-joint body skeleton (names as in the player's table).
const rest22 = [[0,.93,0],[.1,-.08,0],[-.1,-.08,0],[0,.11,0],[0,-.42,0],[0,-.42,0],[0,.13,0],[0,-.41,-.02],[0,-.41,-.02],[0,.12,0],
  [0,-.05,.13],[0,-.05,.13],[0,.2,0],[.07,.12,0],[-.07,.12,0],[0,.09,.03],[.11,.0,0],[-.11,.0,0],[.07,-.27,0],[-.07,-.27,0],[.02,-.25,.04],[-.02,-.25,.04]];

async function walkingScene({ frames = 60, fps = 30, joints = 22, speed = 1.2, x = 0 } = {}) {
  const { skeletons } = await load('motion-stage-data.js');
  const { parents, joints: names } = skeletons[joints];
  const offsets = joints === 22 ? rest22 : names.map((_, i) => i ? [0, .03, 0] : [0, .93, 0]);
  const world = new Float32Array(frames * joints * 3), contacts = new Uint8Array(frames);
  for (let f = 0; f < frames; f++) {
    const phase = f / fps * Math.PI * 2 * .9;
    for (let j = 0; j < joints; j++) {
      const o = offsets[j], n = (f * joints + j) * 3, p = parents[j] < 0 ? null : (f * joints + parents[j]) * 3;
      const name = names[j].toLowerCase(), side = /left/.test(name) ? 1 : -1;
      let swing = 0;
      if (/knee|ankle|foot/.test(name)) swing = Math.sin(phase + (side > 0 ? 0 : Math.PI)) * .45;
      if (/elbow|wrist/.test(name)) swing = -Math.sin(phase + (side > 0 ? 0 : Math.PI)) * .4;
      const c = Math.cos(swing), s = Math.sin(swing), y = o[1] * c - o[2] * s, z = o[1] * s + o[2] * c;
      world[n] = (p === null ? x : world[p]) + o[0];
      world[n + 1] = (p === null ? 0 : world[p + 1]) + y;
      world[n + 2] = (p === null ? f / fps * speed : world[p + 2]) + z;
    }
    contacts[f] = Math.sin(phase) > 0 ? 3 : 12;
  }
  return { frames, fps, joints, names, parents, world, contacts };
}

// The same figure as the viewer file of the engine.
async function viewFile(options = {}) {
  const w = await walkingScene(options), { frames, fps, joints } = w;
  const origins = new Float32Array(frames * 3), positions = new Int16Array(frames * joints * 3);
  for (let f = 0; f < frames; f++) for (let k = 0; k < 3; k++) {
    origins[f * 3 + k] = w.world[f * joints * 3 + k];
    for (let j = 0; j < joints; j++) positions[(f * joints + j) * 3 + k] = Math.round((w.world[(f * joints + j) * 3 + k] - origins[f * 3 + k]) * 1000);
  }
  const still = new Float32Array(frames * 3), turns = new Float32Array(frames * 4);
  for (let f = 0; f < frames; f++) { still.set([1, .25, .5], f * 3); turns.set([0, 0, 0, 1], f * 4); }
  return { schema: 'ruyi.motion.view.v1', fps, frames,
    characters: [{ name: 'Walker', joints: [...w.names], parents: [...w.parents], positions: b64(positions), origins: b64(origins), contacts: b64(w.contacts), sourceSha256: options.sha256 }],
    objects: [{ name: 'crate', shape: { type: 'box', size: [.5, .5, .5] }, positions: b64(still), rotations: b64(turns), static: true }],
    cameras: [{ name: 'film', keys: [{ frame: 0, position: [0, 1, 4], lookAt: [0, 1, 0], fov: 30 }, { frame: 10, position: [1, 1, 4], lookAt: [0, 1, 0], fov: 40 }] }],
    marks: [{ frame: 5, kind: 'key', label: '左脚踩实' }, { frame: 20, endFrame: 26, kind: 'warning', label: 'foot slides' }] };
}

function npy(typed, shape, descr) {
  let head = `{'descr': '${descr}', 'fortran_order': False, 'shape': (${shape.join(', ')}${shape.length === 1 ? ',' : ''}), }`;
  head = head.padEnd(Math.ceil((head.length + 11) / 64) * 64 - 11) + '\n';
  const start = Buffer.concat([Buffer.from([0x93]), Buffer.from('NUMPY'), Buffer.from([1, 0]), Buffer.alloc(2)]);
  start.writeUInt16LE(head.length, 8);
  return Buffer.concat([start, Buffer.from(head, 'latin1'), Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength)]);
}
function zip(entries, { deflate = false } = {}) {
  const zlib = require('node:zlib'), local = [], central = [];
  let at = 0;
  for (const [name, data] of entries) {
    const packed = deflate ? zlib.deflateRawSync(data) : data, id = Buffer.from(name), head = Buffer.alloc(30), row = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(deflate ? 8 : 0, 8); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(id.length, 26);
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(deflate ? 8 : 0, 10); row.writeUInt32LE(packed.length, 20); row.writeUInt32LE(data.length, 24); row.writeUInt16LE(id.length, 28); row.writeUInt32LE(at, 42);
    local.push(head, id, packed);
    central.push(row, id);
    at += 30 + id.length + packed.length;
  }
  const list = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, list, end]);
}
// The same figure as a motion file.
async function motionFile(options = {}) {
  const w = await walkingScene(options), marks = new Float32Array(w.frames * 4);
  for (let f = 0; f < w.frames; f++) for (let c = 0; c < 4; c++) marks[f * 4 + c] = w.contacts[f] >> c & 1;
  return zip([['posed_joints.npy', npy(w.world, [w.frames, w.joints, 3], '<f4')], ['foot_contacts.npy', npy(marks, [w.frames, 4], '<f4')],
    ['local_rot_mats.npy', npy(new Float32Array(9), [1, 1, 3, 3], '<f4')]], options);
}
const arrayBuffer = buffer => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length);

module.exports = { load, walkingScene, viewFile, motionFile, npy, zip, arrayBuffer, b64 };
