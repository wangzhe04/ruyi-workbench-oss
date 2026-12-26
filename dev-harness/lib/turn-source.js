'use strict';
// The text of a provider turn, for the tests that have to read source (see docs/architecture/source-text-locks.md; a value at run time is better).
// It is one function, runOpenAiTurn in 09, and its parts (plan 3.5), which stand in 12c, 12d and 12e.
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
  const text = fs.readFileSync(path.join(SRC, '09-workflow.js'), 'utf8'), turn = functionBlock(text, 'runOpenAiTurn');
  if (turn.length < 10000) throw new Error('runOpenAiTurn is not where it was');
  // A part that is bound to TurnParts and has not left 09 yet belongs to the turn as well.
  const here = [...text.matchAll(/^Object\.assign\(TurnParts, \{ ([^}]*) \}\);/gm)].flatMap(row => row[1].split(', ')).map(name => '\n' + functionBlock(text, name));
  return turn + here.join('') + parts();
}
module.exports = { turnSource, turnFiles, turnFileList };
