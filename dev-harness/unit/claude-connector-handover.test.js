'use strict';
// Saving a connector hands it over to Claude Code (`claude mcp add-json`). One start of that program takes about 1.5 s, and it
// refuses a name that it has. Saving used to wait for one start for every connector, 11 s with seven of them, nearly all refused.
//   - a save answers without waiting for the program;
//   - a connector that Claude Code has in the same form starts nothing;
//   - one hand-over at a time, with the settings of the moment it begins, and whoever asks later takes over the rest.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-handover-')), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'syncMcpServersToClaude', 'claudeMcpSyncChains', 'DesktopLifetimeHooks']);

// The stand-in writes "+name" when it starts and "-name" when it ends. A hand-over does not end while the file `hold` is there.
// "?" is the question for the version, which comes before a hand-over.
const log = path.join(root, 'log'), hold = path.join(root, 'hold'), script = path.join(root, 'fake.js'), claude = path.join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude');
fs.writeFileSync(script, `const fs = require('fs'), log = ${JSON.stringify(log)}, name = process.argv[2];
if (!name) { fs.appendFileSync(log, '?\\n'); process.exit(0); }
fs.appendFileSync(log, '+' + name + '\\n');
setInterval(() => { if (fs.existsSync(${JSON.stringify(hold)})) return; fs.appendFileSync(log, '-' + name + '\\n'); process.exit(0); }, 20);
`);
fs.writeFileSync(claude, process.platform === 'win32' ? `@"${process.execPath}" "${script}" %3\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$3"\n`, { mode: 0o755 });
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a program that is still ending */ } });

const all = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [], lines = () => all().filter(line => line !== '?');
const begin = (entries = {}) => { fs.rmSync(log, { force: true }); fs.rmSync(hold, { force: true }); fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ mcpServers: entries })); };
const wait = async what => { while (!what()) await new Promise(resolve => setTimeout(resolve, 10)); }, quiet = () => wait(() => !app.claudeMcpSyncChains.size);
const server = (id, more) => ({ id, label: id, enabled: true, command: process.execPath, args: ['-e', '0', id], cwd: root, ...more });
const stored = ({ command, args, env }) => ({ type: 'stdio', command, args, env: env || {} });   // as the real program stores it: without the folder
const save = externalMcpServers => app.applyConfigPatch({ externalMcpServers });
const minutes = { timeout: 120000 };   // a busy computer needs seconds for every start

test('a save does not wait for Claude Code, and the connectors arrive there one after the other', minutes, async () => {
  await app.applyConfigPatch({ claudePath: claude, desktopMcp: { enabled: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false } });
  begin(); fs.writeFileSync(hold, '');
  const saved = await Promise.race([save([server('one'), server('two')]).then(() => true), new Promise(resolve => { setTimeout(resolve, 10000, false).unref(); })]);
  assert.equal(saved, true, 'answered although the program is held');
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+one', '-one', '+two', '-two']);
});

test('what Claude Code has already starts nothing; what is new or different does', minutes, async () => {
  begin({ one: stored(server('one')), two: stored(server('two', { args: ['other'] })), three: { type: 'http', url: 'http://127.0.0.1:1' } });
  await save([server('one'), server('two'), server('three')]);
  await quiet();
  assert.deepEqual(lines(), ['+two', '-two', '+three', '-three']);

  const mine = server('one', { env: { B: '2', A: '1' } }), same = stored(server('one', { env: { A: '1', B: '2' } }));
  begin({ one: same });
  await save([mine]);
  await quiet();
  assert.deepEqual(all(), [], 'nothing at all is started, not even for the version; the order of the variables does not matter');

  begin({ one: { ...same, cwd: path.join(root, 'elsewhere') } });
  await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(lines(), ['+one', '-one'], 'another folder is a difference');

  begin(); fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), '{ broken');
  await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(lines(), ['+one', '-one'], 'not readable: the program is asked, as before');
});

test('the usual place in the home folder counts, unless the program prefers an older one', minutes, async () => {
  const dir = process.env.CLAUDE_CONFIG_DIR, older = path.join(home, '.claude', '.config.json');
  await save([server('one')]); await quiet();
  begin();
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { one: stored(server('one')) } }));
    await app.syncMcpServersToClaude(await app.readConfig());
    assert.deepEqual(all(), []);
    fs.mkdirSync(path.dirname(older), { recursive: true }); fs.writeFileSync(older, '{}');
    await app.syncMcpServersToClaude(await app.readConfig());
    assert.deepEqual(lines(), ['+one', '-one']);
  } finally { process.env.CLAUDE_CONFIG_DIR = dir; fs.rmSync(older, { force: true }); }
});

test('the start of Ruyi asks with settings that are seconds old: the ones of now are handed over', minutes, async () => {
  await save([server('old')]); await quiet();
  const atTheStart = await app.readConfig();
  begin(); fs.writeFileSync(hold, '');
  await save([server('new')]);
  void app.syncMcpServersToClaude(atTheStart);
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+new', '-new']);
});

test('one at a time: who asks later takes over the rest, and a closing Ruyi leaves it to the next start', minutes, async () => {
  begin(); fs.writeFileSync(hold, '');
  await save([server('a'), server('wrong')]);
  await wait(() => lines().includes('+a'));
  await save([server('a'), server('passed-over')]);
  await save([server('right')]);
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+a', '-a', '+right', '-right']);

  begin(); fs.writeFileSync(hold, '');
  await save([server('b'), server('c')]);
  await wait(() => lines().includes('+b'));
  const closing = app.DesktopLifetimeHooks.closing;
  app.DesktopLifetimeHooks.closing = () => true;
  try { fs.rmSync(hold); await quiet(); assert.deepEqual(lines(), ['+b', '-b']); } finally { app.DesktopLifetimeHooks.closing = closing; }
});
