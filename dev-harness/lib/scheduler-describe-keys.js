'use strict';
// Every key describeSchedule (06j) can answer with, read from its own text: the page's catalogs must have each of them.
const fs = require('fs');
const path = require('path');
const { functionBlock } = require('./source-slice');
function describeKeys() {
  const server = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/server.js'), 'utf8');
  const keys = [...new Set(functionBlock(server, 'describeSchedule').match(/scheduler\.describe\.[\w.]*\w/g) || [])].sort();
  if (keys.length < 9) throw new Error(`describeSchedule: only ${keys.length} keys found`);
  return keys;
}
module.exports = { describeKeys };
