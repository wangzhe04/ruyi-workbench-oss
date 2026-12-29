#!/usr/bin/env node
'use strict';
// The page folds a running turn with the function of the server. The page is not built, so public/js/turn-segments.js is a copy of
// createTurnSegmentBuilder (app/src/02c-turn-segments.js) and of what that needs from its file, word for word. Its cards say what is
// stored of a helper, a team and a failure, so the functions that decide on that are offered as well.
//   node dev-harness/turn-segments-copy.js           says whether the copy is up to date (turn-segments-copy.static.e2e.js asks)
//   node dev-harness/turn-segments-copy.js --write   writes it
const fs = require('node:fs'), path = require('node:path');
const { functionBlock } = require('./lib/source-slice');

const APP = path.resolve(__dirname, '../ruyi-workbench/app'), COPY = path.join(APP, 'public/js/turn-segments.js');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const HEAD = `// Written by dev-harness/turn-segments-copy.js from app/src/02c-turn-segments.js: how the events of a turn become the segments of its
// answer. What the server stores and what the page has while the turn runs are the same because this is the same function. Do not
// change it here: change it there and run  node dev-harness/turn-segments-copy.js --write
`;
// What the page asks for by name. The others only stand behind these.
const OFFERED = ['createTurnSegmentBuilder', 'errorSegmentFacts', 'helperSegmentFacts', 'settleHelperSegment', 'judgeHelperSegment', 'isAgentReceipt', 'crewCounts', 'noteCrewEvent'];
function copyText(source = read(path.join(APP, 'src/02c-turn-segments.js'))) {
  // What stands in the file, piece by piece, and which names each piece declares (one line can declare several constants).
  const parts = [...source.matchAll(/^(?:function (\w+)|const .*?;$)/gms)].map(([line, name]) => ({ text: name ? functionBlock(source, name) : line, names: name ? [name] : line.match(/\b\w+(?= = )/g) }));
  const wanted = new Set(parts.filter(part => OFFERED.includes(part.names[0])));
  for (const user of wanted) for (const part of parts) if (part.names.some(name => new RegExp(`\\b${name}\\b`).test(user.text))) wanted.add(part);   // a set that grows is walked to its end
  return HEAD + parts.filter(part => wanted.has(part)).map(({ text, names }) => (OFFERED.includes(names[0]) ? 'export ' : '') + text).join('\n') + '\n';
}
const upToDate = () => fs.existsSync(COPY) && read(COPY) === copyText();
module.exports = { copyText, upToDate, COPY, OFFERED };

if (require.main === module) {
  if (process.argv.includes('--write')) fs.writeFileSync(COPY, copyText());
  console.log(upToDate() ? 'turn-segments: the copy is up to date' : 'turn-segments: the copy is old, run  node dev-harness/turn-segments-copy.js --write');
  process.exitCode = upToDate() ? 0 : 1;
}
