#!/usr/bin/env node
'use strict';
// The function with which the page folds a turn is the one of the server, word for word (turn-segments-copy.js). That both make the
// same segments of the same events: unit/turn-parity.test.js.
const { copyText, upToDate, OFFERED } = require('./turn-segments-copy');
const { PAYLOAD_FILES } = require('../ruyi-workbench/tools/build-overlay.js');
let failed = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { failed += 1; console.log('FAIL ' + label); } };
ok(upToDate(), 'js/turn-segments.js is up to date (otherwise: node dev-harness/turn-segments-copy.js --write)');
const text = copyText();
ok(JSON.stringify([...text.matchAll(/^export function (\w+)\(/gm)].map(row => row[1])) === JSON.stringify(OFFERED), 'the copy offers what the page asks for, and nothing else');
const builder = require('node:vm').runInNewContext(text.replace(/^export /gm, '') + 'createTurnSegmentBuilder()');   // a world with nothing in it
builder.consume({ type: 'subagent', id: 's', state: 'start', task: 't' }); builder.consume({ type: 'subagent', id: 's', state: 'end', result: 'r' }); builder.consume({ type: 'turn_failed', error: 'e' });
ok(builder.snapshot().map(row => row.type + ' ' + (row.result || row.text)).join() === 'subagent r,error e', 'and works without anything of the server');
ok(PAYLOAD_FILES.includes('app/public/js/turn-segments.js'), 'it is in the package');
console.log(`\nTURN SEGMENTS COPY STATIC E2E: ${failed ? `FAIL (${failed})` : 'ALL PASS'}`);
process.exitCode = failed ? 1 : 0;
