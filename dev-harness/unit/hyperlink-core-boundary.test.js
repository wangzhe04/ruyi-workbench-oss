'use strict';
// The core of HyperLink knows no module. Its files are the ones called *-hyperlink-*. They may not use a word that only
// makes sense for one kind of work, and no dependency may lead from them into a module file (*-motion-*, *-media-*).
// The test to apply when a line is in doubt: would a component that makes voices still need it?
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { buildGraph } = require('../module-dependency-graph');

const src = path.join(__dirname, '../../ruyi-workbench/app/src');
const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8')).modules.map(m => m.file);
const isCore = file => /^\d+[a-z]*-hyperlink(?:-[a-z]+)?\.js$/.test(file), isModule = file => /^\d+[a-z]*-(?:motion|media)-[a-z]+\.js$/.test(file) && /^04/.test(file);
const core = manifest.filter(isCore), modules = manifest.filter(isModule);

test('the groups are what the design says', () => {
  assert.ok(core.includes('04k-hyperlink.js') && core.length >= 11, core.join());
  assert.ok(modules.includes('04kb-motion-module.js') && modules.includes('04kc-media-modules.js') && modules.length >= 14, modules.join());
  assert.deepEqual(manifest.filter(file => /hyperlink/.test(file) && !isCore(file)), []);
});

// Saved timelines carry these names. They stay as they are: `motionIndex` is the layer that is moved, and a sync point
// says whether the framed layer ('motion') or the sound ('cue') gives way.
const wire = { '04jw-hyperlink-transfer.js': ['motionIndex'], '04jx-hyperlink-sync.js': ['motionIndex', 'motionRef', 'motionSha256', "'motion'"], '04k-hyperlink.js': ['motionIndex', 'motionRef', 'move:motion|cue'] };
const words = [/kimodo/i, /motion/i, /skelet/i, /\bseams?\b/i, /\bjoints?\b/i, /biomech/i, /\bfoot|\bfeet\b/i, /retarget/i, /\.npz\b/i, /somaskel|smplx/i, /unreal|blender|godot/i,
  /\b30\s*fps\b|\bfps\s*(?:[:=!]=*)\s*30\b|[*/]\s*30\b/i, /['"`](?:asr|asset|reference|generated)['"`]/, /subtitle['"] *\)/];

test('no core file names one kind of work', () => {
  for (const file of core) {
    let text = fs.readFileSync(path.join(src, file), 'utf8').replaceAll('(*-motion-*, *-media-*)', '');
    for (const name of wire[file] || []) text = text.replaceAll(name, '');
    for (const [index, line] of text.split('\n').entries()) for (const word of words) assert.ok(!word.test(line), file + ':' + (index + 1) + ' ' + word + ' ' + line.trim().slice(0, 160));
  }
});

test('no dependency leads from the core into a module', () => {
  const graph = buildGraph();
  const wrong = graph.edges.filter(e => isCore(e.from) && isModule(e.to)).map(e => e.from + ' -> ' + e.to + ' ' + (e.symbols || []).map(s => s.name || s).join());
  assert.deepEqual(wrong, []);
  assert.ok(graph.edges.some(e => isModule(e.from) && isCore(e.to)), 'the graph sees the edges in the allowed direction');
});

test('no other part of the workbench asks for one component by its server id where the module table has the answer', () => {
  for (const file of manifest.filter(f => !isModule(f))) {
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    assert.ok(!/toolbox-kimodo|toolboxKimodo/.test(text), file);
  }
});
