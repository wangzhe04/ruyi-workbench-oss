'use strict';
// 内容保护开着时，工作台只启动摘要对得上的读取程序(13be localHelperHashes)。改了那两个 .py 而没有改摘要，
// Word、Excel、PowerPoint 和 PDF 就一份也读不了，而别的测试照样是绿的:3.2.0 就这样发出去过。
// 改摘要之前先看一遍改动:保护开着时它交出什么(--protected 那条路)。
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const app = path.resolve(__dirname, '../../ruyi-workbench');
const host = fs.readFileSync(path.join(app, 'app/src/13be-media-image-host.js'), 'utf8');

test('the pinned digests are those of the programs that are shipped', () => {
  const block = host.slice(host.indexOf('const localHelperHashes'), host.indexOf('const localPythonStartupHashes'));
  const pins = [...block.matchAll(/'([\w-]+\.py)': '([0-9a-f]{64})'/g)];
  assert.deepEqual(pins.map(pin => pin[1]).sort(), ['native-file-read.py', 'native-video-read.py']);
  for (const [, name, digest] of pins) assert.equal(digest, crypto.createHash('sha256').update(fs.readFileSync(path.join(app, 'resources', name))).digest('hex'), name + ' was changed: read what it hands out under protection, then put its digest into 13be-media-image-host.js');
});
