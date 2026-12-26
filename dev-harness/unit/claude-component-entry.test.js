'use strict';
// Ruyi writes the entry of the desktop component into Claude Code's settings once, with the tools to leave out if a switch is off at that
// moment. Later nobody changes it, so those tools are missing in Claude Code for good. The settings name them, one click gives them back:
//   - without the click nothing is started and nothing is written;
//   - only what is missing comes back; everything else in the entry, and tools hidden by hand, stay;
//   - if the new entry does not arrive, the old one is there again, and the page says which of the two it was.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-component-entry-')), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'claudeDesktopEntryGap', 'rewriteClaudeDesktopEntry', 'accPolicyHiddenToolNames', 'claudeMcpSyncChains', 'syncMcpServersToClaude', 'syncMcpServersToClaudeNow']);
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a program that is still ending */ } });

// A stand-in for `claude mcp`, as seen with 2.1.202: a name that is there is refused, and the working folder is dropped. `breaks` lists the
// calls (1, 2, ...) at which it does nothing. On Windows it is a .cmd, so the entry travels through the quoting of cmd as well.
const ID = 'ai-computer-control', file = path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), log = path.join(root, 'log'), broken = path.join(root, 'breaks'), aside = path.join(data, 'generated', 'claude-component-entry.json');
const script = path.join(root, 'fake.js'), claude = path.join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude');
fs.writeFileSync(script, `const fs = require('fs'), [file, log, broken] = ${JSON.stringify([file, log, broken])}, args = process.argv.slice(2);
if (args[0] !== 'mcp') process.exit(0);
fs.appendFileSync(log, args[1] + '\\n');
if (JSON.parse(fs.readFileSync(broken, 'utf8')).includes(fs.readFileSync(log, 'utf8').split('\\n').length - 1)) process.exit(1);
const all = JSON.parse(fs.readFileSync(file, 'utf8'));
if (args.at(-2) !== '-s' || args.at(-1) !== 'user') process.exit(1);
if (args[1] === 'remove') delete all.mcpServers[args[2]];
else { if (all.mcpServers[args[2]]) process.exit(1); const { cwd, ...rest } = JSON.parse(args[3]); all.mcpServers[args[2]] = rest; }
fs.writeFileSync(file, JSON.stringify(all));
`);
fs.writeFileSync(claude, process.platform === 'win32' ? `@"${process.execPath}" "${script}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`, { mode: 0o755 });
const read = () => JSON.parse(fs.readFileSync(file, 'utf8')), entry = () => read().mcpServers[ID];
const calls = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
const hidden = config => app.accPolicyHiddenToolNames(config).join(',');
const bothOff = { allowCommandTools: false, allowDesktopTools: false }, commandsOff = { allowCommandTools: false, allowDesktopTools: true };
const written = (off, more = {}) => ({ type: 'stdio', command: 'python', args: ['-m', 'x y "z" 100%'], env: { MINE: '1', ACC_HIDE_TOOLS: hidden(off) }, ...more });
const begin = (have, breaks = []) => { fs.rmSync(log, { force: true }); fs.writeFileSync(broken, JSON.stringify(breaks)); fs.writeFileSync(file, JSON.stringify({ keep: 'this', mcpServers: { other: { command: 'x' }, ...(have ? { [ID]: have } : {}) } })); };
const missing = async () => (await app.claudeDesktopEntryGap(await app.readConfig()))?.missing || [];

test('what is missing is what was switched off then and is on now', async () => {
  await app.applyConfigPatch({ claudePath: claude, desktopMcp: { enabled: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false }, allowCommandTools: true, allowDesktopTools: true });
  while (app.claudeMcpSyncChains.size) await new Promise(resolve => setTimeout(resolve, 10));
  begin(written(commandsOff));
  assert.deepEqual(await missing(), ['batch_actions', 'kill_process', 'launch_application', 'macro_run', 'run_command']);
  for (const [what, have] of [
    ['no entry', null], ['an entry of a time when all was on', written(commandsOff, { env: { MINE: '1' } })], ['a tool hidden by hand', written({}, { env: { ACC_HIDE_TOOLS: 'fetch' } })],
    ['a field that Ruyi never writes', written(commandsOff, { timeout: 5 })], ['an address instead of a program', { type: 'http', url: 'http://127.0.0.1:1', env: { ACC_HIDE_TOOLS: 'run_command' } }],
  ]) { begin(have); assert.deepEqual(await missing(), [], what); }
  // Ruyi always names both tools that can call others. A list without them was written by hand.
  begin(written({}, { env: { ACC_HIDE_TOOLS: 'run_command' } })); assert.deepEqual(await missing(), []);
  begin(written(bothOff));
  await app.applyConfigPatch({ allowDesktopTools: false });
  try {
    const names = await missing();
    assert.ok(names.includes('run_command') && !names.includes('screenshot') && !names.includes('batch_actions'), 'a switch that is still off is no gap: ' + names);
  } finally { await app.applyConfigPatch({ allowDesktopTools: true }); }
  assert.deepEqual(calls(), [], 'to look starts nothing');
});

test('the click brings back exactly these tools', async () => {
  begin(written(commandsOff, { env: { MINE: '1', ACC_HIDE_TOOLS: hidden(commandsOff) + ',fetch' } }));
  assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { written: true });
  assert.deepEqual(entry(), { type: 'stdio', command: 'python', args: ['-m', 'x y "z" 100%'], env: { MINE: '1', ACC_HIDE_TOOLS: 'fetch' } });
  assert.equal(read().keep, 'this'); assert.ok(read().mcpServers.other);
  assert.deepEqual(calls(), ['remove', 'add-json']); assert.deepEqual(await missing(), []);
  assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { written: false }); assert.equal(calls().length, 2, 'a second click has nothing to do, and does not say that it wrote');
  assert.equal(fs.existsSync(aside), false);
});

test('when it fails, the old entry is there again or the page says that it is not', async () => {
  const old = written(commandsOff);
  begin(old, [1, 2, 3]);
  assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { failed: 'component_entry.unchanged' }, 'the program does nothing at all');
  assert.deepEqual(entry(), old);
  begin(old, [2]);
  assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { failed: 'component_entry.unchanged' }, 'the new entry is refused');
  assert.deepEqual(entry(), old);
  begin(old, [2, 3]);
  assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { failed: 'component_entry.lost' });
  assert.equal(entry(), undefined);
  // The next start of Ruyi writes it, also when the component is off in Ruyi (as it is here), with everything the user had in it.
  fs.writeFileSync(broken, '[]'); await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(entry(), { ...old, env: { MINE: '1' } }); assert.equal(fs.existsSync(aside), false);
  // The next start may fail as well. Then Ruyi's own version must not take the place, also when the component is on: the kept entry waits.
  begin(old, [2, 3, 4]); await app.rewriteClaudeDesktopEntry();
  const withComponent = { ...await app.readConfig(), externalMcpServers: [{ id: ID, label: 'x', enabled: true, command: 'ruyi', args: [] }] };
  await app.syncMcpServersToClaudeNow(withComponent, () => false); assert.equal(entry(), undefined); assert.equal(fs.existsSync(aside), true);
  await app.syncMcpServersToClaudeNow(withComponent, () => false); assert.deepEqual(entry(), { ...old, env: { MINE: '1' } }); assert.equal(fs.existsSync(aside), false);
  // An entry that somebody made in the meantime is not touched.
  begin(old, [2, 3]); await app.rewriteClaudeDesktopEntry(); begin({ command: 'mine' }); await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual([entry(), calls(), fs.existsSync(aside)], [{ command: 'mine' }, [], false]);
});

test('a value with the name of a variable in it is not sent through a .cmd: Windows would replace it', { skip: process.platform !== 'win32' }, async () => {
  const old = written(commandsOff, { env: { LOGS: '%ProgramData%\\acc', ACC_HIDE_TOOLS: hidden(commandsOff) } });
  begin(old); assert.deepEqual(await app.rewriteClaudeDesktopEntry(), { failed: 'component_entry.unchanged' });
  assert.deepEqual([entry(), calls()], [old, []]);
});

// The line in the settings, with a small stand-in for the page.
const element = tag => ({ tag, children: [], listeners: {}, className: '', textContent: '', append(...nodes) { for (const node of nodes) this.appendChild(node); }, appendChild(node) { node.parent = this; this.children.push(node); return node; },
  remove() { this.parent.children = this.parent.children.filter(node => node !== this); }, addEventListener(name, run) { this.listeners[name] = run; } });
test('the settings say it in one sentence with one button, and only while something is missing', async () => {
  const { showComponentEntryGap } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/settings-catalog.js')).href);
  const page = element('section'), all = node => [node, ...node.children.flatMap(all)];
  const doc = { createElement: element, getElementById: id => id === 'setcatToolGates' ? page : all(page).find(node => node.id === id) || null };
  let gap = ['a', 'b', 'c', 'd'], posts = 0, fails = false, written = true; const said = [];
  const deps = { doc, t: key => key, tCount: (key, count, more) => `${key} ${count} ${more.names}`, toast: text => said.push(text), errText: error => error.message,
    api: async (url, options) => { assert.equal(url, '/api/mcp/claude-component'); if (options?.method !== 'POST') return { missing: gap }; posts += 1; if (fails) throw Error('unchanged'); gap = []; return { written }; } };
  const texts = () => all(page).map(node => node.textContent).filter(Boolean), button = () => all(page).find(node => node.tag === 'button');
  await Promise.all([showComponentEntryGap(deps), showComponentEntryGap(deps)]);
  assert.deepEqual(texts(), ['settings.componentEntry.missing 4 a, b, c …', 'settings.componentEntry.write']); assert.equal(posts, 0);
  fails = true; await button().listeners.click();
  assert.deepEqual([said, posts, texts().length], [['unchanged'], 1, 2], 'it stays, and can be pressed again'); assert.ok(!button().disabled);
  fails = false; await button().listeners.click();
  assert.deepEqual([said.at(-1), posts, texts()], ['settings.componentEntry.done', 2, []]);
  gap = ['a']; written = false; await showComponentEntryGap(deps); await button().listeners.click();
  assert.deepEqual([said.length, texts()], [2, []], 'nothing was left to write: the line goes, and nothing is claimed');
  gap = ['a']; await showComponentEntryGap({ ...deps, api: async () => { throw Error('offline'); } });
  assert.deepEqual(texts(), []);
});

test('both languages have every text of it', () => {
  for (const language of ['zh-CN', 'en-US']) {
    const texts = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/locales', language + '.json'), 'utf8'));
    for (const key of ['missing.one', 'missing.other', 'write', 'done']) assert.ok(texts['settings.componentEntry.' + key], language + ' ' + key);
    for (const key of ['missing.one', 'missing.other']) assert.ok(['{{count}}', '{{names}}'].every(part => texts['settings.componentEntry.' + key].includes(part)));
    assert.ok(texts['turnActivity.notice.commandsOff'], language);
  }
});
