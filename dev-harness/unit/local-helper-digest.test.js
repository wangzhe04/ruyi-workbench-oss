'use strict';
// The program starts its own document and video readers only if they are byte for byte the ones it knows
// (localHelperHashes in 13be). A reader that changed without its digest reads nothing at all, and the only message
// is "use the Full offline package". This was so from 3.1.0 to 3.2.0.
//
// Red here? Somebody changed a reader. First read every changed line for what the reader hands out with --protected
// (that is what a model sees while protection is on), then put in the new digest. Each branch needs its own.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { createHash } = require('node:crypto');
const { constBlock } = require('../lib/source-slice');
const APP = path.join(__dirname, '..', '..', 'ruyi-workbench'), RESOURCES = path.join(APP, 'resources');

for (const file of ['app/src/13be-media-image-host.js', 'app/server.js']) test('the readers in resources are the ones that ' + file + ' knows', () => {
  const block = constBlock(fs.readFileSync(path.join(APP, file), 'utf8'), 'localHelperHashes');
  assert.ok(block, 'localHelperHashes not found');
  const known = new Function(block + '\nreturn localHelperHashes;')();
  const shipped = Object.fromEntries(fs.readdirSync(RESOURCES).filter(name => name.endsWith('.py'))
    .map(name => [name, createHash('sha256').update(fs.readFileSync(path.join(RESOURCES, name))).digest('hex')]));
  assert.deepEqual(Object.keys(shipped).sort(), ['native-file-read.py', 'native-video-read.py']);
  assert.deepEqual(shipped, { ...known });
});
