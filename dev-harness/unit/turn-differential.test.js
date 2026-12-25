'use strict';
// The program that compares two versions of a turn (../turn-differential.js) is only worth something when it sees what it should and
// nothing else. The whole proof is `--prove` and takes minutes; here are the rules of the comparison and one broken version.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { difference, linesNotRun, record, compare } = require('../turn-differential');
const { THEME_NAMES, drawTurn, themeOf } = require('../lib/turn-scripts');
const { BROKEN, broken } = require('../lib/turn-broken');
const { getFreePort } = require('../free-port');

const ROOT = path.resolve(__dirname, '..', '..'), server = fs.readFileSync(path.join(ROOT, 'ruyi-workbench', 'app', 'server.js'), 'utf8');
const row = (kind, text, lane = 'main') => ({ kind, text, lane }), id = n => 'call_' + String(n).padStart(16, '0'), log = text => row('log', text, 'log');

test('ids may be others, but not swapped, and not one for two', () => {
  const turn = (...ids) => ({ rows: ids.map(n => row('event', `{"id":"${id(n)}"}`)) });
  assert.equal(difference(turn(1, 2, 1), turn(7, 8, 7)), null);
  assert.equal(difference(turn(1, 2, 1), turn(7, 8, 8)).row, 2);
  assert.equal(difference(turn(1, 2), turn(7, 7)).row, 1);
});

test('another hash is a finding, unless one looks loosely', () => {
  const turn = letter => ({ rows: [row('event', `{"route":"${letter.repeat(64)}"}`)] });
  assert.ok(difference(turn('a'), turn('b'))); assert.equal(difference(turn('a'), turn('b'), true), null);
});

test('log rows may change places between two requests, and nowhere else', () => {
  const turn = (...rows) => ({ rows }), sent = row('request', '{}');
  assert.equal(difference(turn(sent, log('a'), log('b')), turn(sent, log('b'), log('a'))), null);
  assert.ok(difference(turn(log('a'), sent), turn(sent, log('a'))));
  assert.ok(difference(turn(row('event', 'a'), row('event', 'b')), turn(row('event', 'b'), row('event', 'a'))));
});

test('a row too few or in another place is a difference, and the report shows the text around it', () => {
  const save = row('save', '{}'), sent = row('request', 'x'.repeat(500) + 'old'), other = row('request', 'x'.repeat(500) + 'new');
  assert.equal(difference({ rows: [sent, save] }, { rows: [sent] }).kind, 'save -> nothing');
  assert.equal(difference({ rows: [save, sent] }, { rows: [sent, save] }).kind, 'save -> request');
  const found = difference({ rows: [sent] }, { rows: [other] });
  assert.equal(found.at, 500); assert.match(found.old, /^…x+old$/); assert.match(found.new, /^…x+new$/);
});

test('a script is the same each time, and cases in a row have every theme', () => {
  assert.deepEqual(drawTurn(5, 'w'), drawTurn(5, 'w'));
  assert.deepEqual(new Set(THEME_NAMES.map((_, i) => themeOf(i + 41))), new Set(THEME_NAMES));
  for (let seed = 1; seed <= 3 * THEME_NAMES.length; seed++) drawTurn(seed, 'w');
  for (const { id, themes } of BROKEN) for (const theme of themes) assert.ok(THEME_NAMES.includes(theme), id);
});

test('lines that no case has run are told', () => {
  const source = 'async function runOpenAiTurn() {\n  first();\n  if (no) {\n    second();\n  }\n}\n', at = source.indexOf('{\n    second'), from = 0, to = source.length - 1;
  assert.deepEqual(linesNotRun(source, [{ ranges: [{ startOffset: from, endOffset: to, count: 1 }, { startOffset: at, endOffset: source.indexOf('  }\n}') + 3, count: 0 }] }]).missed, [{ line: 4, text: 'second();' }]);
});

// The black box sees an await here only by the marks of the recorder, and only in turns that it plays. In the text it is seen always.
test('from the last look at the skills and memories to the finished request there is no await', () => {
  const from = server.indexOf('if (!stewardVolatile && skillSelectionKey(cacheSkillConfig) !== cacheSkillSelection)'), to = server.indexOf('\n    return b;', from);
  assert.ok(from > 0 && to > from, 'the place has moved: follow it');
  const code = server.slice(from, to).split('\n').map(line => line.replace(/^\s*\/\/.*|\s\/\/ .*$/, '')).join('\n');
  assert.doesNotMatch(code, /\bawait\b/);
});

test('on real turns: a version that leaves out one save is found by that save, although all its ids are others', async () => {
  const world = { root: fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-diff-'))), port: await getFreePort(), runs: 0 };
  try {
    const old = await record(world, server, [1]), bad = await record(world, broken(server, BROKEN.find(b => b.id === 'save-left-out')), [1], { salt: 2 });
    const { requests, found, broke } = compare(old, bad, { loosely: true });
    assert.deepEqual(broke, []); assert.ok(requests > 1);
    assert.equal(found.length, 1); assert.match(found[0].first.kind, /^save -> /, JSON.stringify(found[0]));
  } finally { await fs.promises.rm(world.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {}); }
});
