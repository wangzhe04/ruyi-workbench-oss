'use strict';
// The program that compares two versions of a turn (../turn-differential.js) is only worth something when it sees what it should and
// nothing else. The whole proof is `--prove` and takes minutes; here are the rules of the comparison and one broken version.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { rulesNotPlayed, difference, linesNotRun, record, compare } = require('../turn-differential');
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
  const wires = {}; for (let seed = 1; seed <= 3 * THEME_NAMES.length; seed++) (wires[themeOf(seed)] ||= new Set()).add(drawTurn(seed, 'w').wire);
  for (const [theme, used] of Object.entries(wires)) assert.equal(used.size, 3, `"${theme}" meets every protocol in three rounds`);
  for (const { id, themes } of BROKEN) for (const theme of themes) assert.ok(THEME_NAMES.includes(theme), id);
});

test('a version with other rules of compaction is not called equal: both ran with the rules of this checkout', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-rules-')), app = path.join(ROOT, 'ruyi-workbench', 'app'), now = path.join(app, 'server.js'), rules = fs.readFileSync(path.join(app, 'src', 'context-governance-rules.json'), 'utf8');
  const version = (name, text) => { fs.mkdirSync(path.join(root, name, 'src'), { recursive: true }); fs.writeFileSync(path.join(root, name, 'server.js'), ''); if (text) fs.writeFileSync(path.join(root, name, 'src', 'context-governance-rules.json'), text); return path.join(root, name, 'server.js'); };
  try {
    assert.equal(rulesNotPlayed(version('same', rules.replace(/\r?\n/g, '\r\n')), now), '');
    assert.equal(rulesNotPlayed(version('alone'), now), '');
    assert.equal(rulesNotPlayed('HEAD', now), '');
    assert.match(rulesNotPlayed(version('other', JSON.stringify({ ...JSON.parse(rules), one: 'more' })), now), /^NOT PLAYED: .*other/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('lines that no case has run are told', () => {
  const source = 'async function runOpenAiTurn() {\n  first();\n  if (no) {\n    second();\n  }\n}\n', at = source.indexOf('{\n    second'), from = 0, to = source.length - 1;
  assert.deepEqual(linesNotRun(source, [{ ranges: [{ startOffset: from, endOffset: to, count: 1 }, { startOffset: at, endOffset: source.indexOf('  }\n}') + 3, count: 0 }] }]).missed, [{ line: 4, text: 'second();' }]);
});

// The black box sees an await here only by the marks of the recorder, and only in turns that it plays. In the text it is seen always.
test('from the last look at the skills and memories to the finished request there is no await', () => {
  const bare = text => text.split('\n').map(line => line.replace(/^\s*\/\/.*|\s\/\/ .*$/, '')).join('\n');
  const look = server.indexOf('  const lastCheck = () => {'), looked = server.indexOf('\n  };', look), from = server.indexOf('= prompt.lastCheck();'), to = server.indexOf('\n    return b;', from);
  assert.ok(look > 0 && looked > look && from > 0 && to > from, 'the place has moved: follow it');
  assert.match(server.slice(look, looked), /skillSelectionKey\(cacheSkillConfig\) !== cacheSkillSelection/); assert.match(server.slice(look, looked), /invalidateMemoryPromptScope\(\)/);
  for (const code of [server.slice(look, looked), server.slice(from, to)]) assert.doesNotMatch(bare(code), /\bawait\b/);
  assert.equal(server.split('.lastCheck()').length, 2, 'nobody else takes the layers');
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

// A helper goes on after the case that called it: it asks the model, waits and writes log rows. That belongs to no other case, or a case would be another one after others.
test('on real turns: what an earlier case left behind changes nothing in the record of a later one', async () => {
  const world = { root: fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-diff-'))), port: await getFreePort(), runs: 0 }, head = /async function runOpenAiTurn\([^\n]*\n/;
  const goesOn = `  if (!globalThis.__left) { globalThis.__left = { asked: 0 }; (async function on() {
    if (require('fs').existsSync(${JSON.stringify(path.join(world.root, 'run', 'work', 's00002'))})) { __left.asked++; logEvent({ kind: 'left_behind' }); await fetch('http://127.0.0.1:${world.port}/s1/a/v1/chat/completions', { method: 'POST', body: '{}' }).then(r => r.text()).catch(() => {}); abortableDelay(1); }
    setTimeout(on, 5);
  })(); }\n`;
  try {
    assert.match(server, head);
    const alone = await record(world, server, [1, 2]), after = await record(world, server.replace(head, line => line + goesOn) + '\nprocess.on("exit", () => { if (!(globalThis.__left?.asked > 3)) process.exitCode = 9; });', [1, 2]);
    const { found, broke } = compare(alone, after);
    assert.deepEqual(broke, []); assert.deepEqual(found, []);
  } finally { await fs.promises.rm(world.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {}); }
});

// A refused save is handled in four ways: it ends the turn, ends it before the user is asked, is ignored, or is not even waited for.
test('on real turns: a refused save that is handled in another way is found after a compaction, around a plan and in a pause', async () => {
  const world = { root: fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-diff-'))), port: await getFreePort(), runs: 0 };
  const wrong = BROKEN.filter(b => b.id.startsWith('refusal-')), seeds = wrong.flatMap(b => b.themes).map(theme => THEME_NAMES.indexOf(theme) + 1).sort((a, b) => a - b);
  try {
    assert.equal(seeds.length, 4);
    const old = await record(world, server, seeds), bad = await record(world, wrong.reduce(broken, server), seeds);
    const { found, broke } = compare(old, bad);
    assert.deepEqual(broke, []); assert.deepEqual(found.map(row => row.seed), seeds);
    const alone = compare(old, await record(world, server, [seeds[1]]), { only: new Set([seeds[1]]) });
    assert.deepEqual(alone.found, [], 'a case alone is the same as after others: --seed and the broken versions of --prove rest on that');
    for (const line of fs.readFileSync(old, 'utf8').trim().split('\n')) {
      const { seed, rows } = JSON.parse(line), refused = rows.filter(r => r.kind === 'save' && JSON.parse(r.text).refused).length;
      assert.equal(refused, themeOf(seed) === 'refused around a plan' ? 3 : 1, themeOf(seed)); assert.ok(!rows.some(r => r.kind === 'nobody caught'), themeOf(seed));
    }
  } finally { await fs.promises.rm(world.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {}); }
});
