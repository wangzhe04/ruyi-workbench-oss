'use strict';
// A zip made synchronously for tests. The layout is the product's own `zipAssemble` (11), cut out of server.js, so a test
// package is byte for byte what archive_zip writes; only the compression is done here (the product does it in threads).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { functionBlock } = require('./source-slice');
const server = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/server.js'), 'utf8');
const zipAssemble = new Function('ZIP_MAX_ENTRIES', `${functionBlock(server, 'zipAssemble')}\nreturn zipAssemble;`)(65535);
const zipWrite = entries => zipAssemble(entries, entries.map(entry => (entry.data.length
  ? { crc: zlib.crc32(entry.data), method: 8, comp: zlib.deflateRawSync(entry.data) }
  : { crc: 0, method: 0, comp: Buffer.alloc(0) })));
module.exports = { zipWrite };
