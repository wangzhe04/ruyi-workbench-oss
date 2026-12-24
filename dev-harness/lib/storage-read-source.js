'use strict';
// The shared rule for "read, change, write back" (app/src/01-config.js) as source text, for fixtures that run single
// functions of the product in a vm. The context must supply fs/promises as `fsp`, path, safeJsonParse, nowIso and setTimeout.
const assert = require('node:assert/strict');
const { constBlock, functionBlock } = require('./source-slice');

const CONSTS = ['STORAGE_READ_TRANSIENT', 'STORAGE_FAILURES', 'isStorageFailure'];
const FUNCTIONS = ['storageFailure', 'readForUpdate', 'keepDamagedCopy', 'dropDamagedCopies', 'readJsonForUpdate'];

// config: the text of 01-config.js.
function storageReadSource(config) {
  return [...CONSTS.map(name => constBlock(config, name)), ...FUNCTIONS.map(name => functionBlock(config, name))].map((block, index) => {
    assert.ok(block.length > 20, '01-config.js holds ' + [...CONSTS, ...FUNCTIONS][index]);
    return block;
  }).join('\n');
}
module.exports = { storageReadSource };
