'use strict';
// The text of a provider turn, for the tests that have to read source (see docs/architecture/source-text-locks.md; a value at run time is better).
// Today it is one function, runOpenAiTurn in 09. When a part of it moves to a file of its own (plan 3.5: 12c, 12d, 12e), the name of that file is
// already here, and the tests that ask for the turn go on reading all of it.
//   turnSource()   the function and its parts
//   turnFiles()    the whole of 09 and the parts, for what may stand beside the function
//   turnFileList() their paths
const fs = require('node:fs'), path = require('node:path');
const { functionBlock } = require('./source-slice');

const SRC = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src');
const PARTS = ['12c-turn-prompt.js', '12d-turn-send.js', '12e-turn-tools.js'];
const partFiles = () => PARTS.map(file => path.join(SRC, file)).filter(file => fs.existsSync(file)), turnFileList = () => [path.join(SRC, '09-workflow.js'), ...partFiles()];
const parts = () => partFiles().map(file => '\n' + fs.readFileSync(file, 'utf8')).join('');
const turnFiles = () => fs.readFileSync(path.join(SRC, '09-workflow.js'), 'utf8') + parts();
function turnSource() {
  const turn = functionBlock(fs.readFileSync(path.join(SRC, '09-workflow.js'), 'utf8'), 'runOpenAiTurn');
  if (turn.length < 10000) throw new Error('runOpenAiTurn is not where it was');
  return turn + parts();
}
module.exports = { turnSource, turnFiles, turnFileList };
