'use strict';
// The real storage module and the real atomic writer from the source files, without the built server.js. The name of the file and of the function is old
// (the encrypted pieces of 3.1); many tests load it, it is renamed later.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { constBlock, functionBlock } = require('./source-slice');
function loadWorkDataChunks(overrides = {}) {
  const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
  const code = [constBlock(source('01p-work-data-store.js'), 'WorkDataStore'), functionBlock(source('01-config.js'), 'atomicWriteJson')].join('\n');
  const context = { require, Buffer, console, process, setTimeout, clearTimeout, crypto, fsp: overrides.fsp || fsp, ...overrides };
  return vm.runInNewContext(code + '\n({ store: WorkDataStore, atomicWriteJson })', context);
}
module.exports = { loadWorkDataChunks };
