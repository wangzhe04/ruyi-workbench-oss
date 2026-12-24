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
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'claudeDesktopEntryGap', 'rewriteClaudeDesktopEntry', 'accPolicyHiddenToolNames', 'claudeMcpSyncChains'], { withEval: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a program that is still ending */ } });

// A stand-in for `claude mcp`, as seen with 2.1.202: a name that is there is refused, and the working folder is dropped.
const ID = 'ai-computer-control', file = path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json');
const read = () => JSON.parse(fs.readFileSync(file, 'utf8')), entry = () => read().mcpServers[ID];
let calls = [], breaks = () => false;
globalThis.__claude = async (command, args) => {
  calls.push(args[1]);
  if (breaks(args, calls.length)) return { ok: false, code: 1 };
  const all = read();
  if (args[1] === 'remove') delete all.mcpServers[args[2]];
  else if (!all.mcpServers[args[2]]) { const { cwd, ...rest } = JSON.parse(args[3]); all.mcpServers[args[2]] = rest; }
  fs.writeFileSync(file, JSON.stringify(all));
  return { ok: true, code: 0 };
};
const hidden = config => app.accPolicyHiddenToolNames(config).join(',');
const bothOff = { allowCommandTools: false, allowDesktopTools: false }, commandsOff = { allowCommandTools: false, allowDesktopTools: true };
const written = (off, more = {}) => ({ type: 'stdio', command: 'python', args: ['-m', 'x'], env: { MINE: '1', ACC_HIDE_TOOLS: hidden(off) }, ...more });
const begin = have => { calls = []; breaks = () => false; fs.writeFileSync(file, JSON.stringify({ keep: 'this', mcpServers: { other: { command: 'x' }, ...(have ? { [ID]: have } : {}) } })); };
const missing = async () => (await app.claudeDesktopEntryGap(await app.readConfig()))?.missing || [];

test('what is missing is what was switched off then and is on now', async () => {
  app.__eval('DesktopShell').runProcess.length;   // it exists: the stand-in replaces a real function
  await app.applyConfigPatch({ claudePath: process.execPath, desktopMcp: { enabled: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false }, allowCommandTools: true, allowDesktopTools: true });
  while (app.claudeMcpSyncChains.size) await new Promise(resolve => setTimeout(resolve, 10));
  begin(written(commandsOff));
  assert.deepEqual(await missing(), ['batch_actions', 'kill_process', 'launch_application', 'macro_run', 'run_command']);
  for (const [what, have] of [
    ['no entry', null], ['an entry of a time when all was on', written(commandsOff, { env: { MINE: '1' } })], ['a tool hidden by hand', written({}, { env: { ACC_HIDE_TOOLS: 'fetch' } })],
    ['a field that Ruyi never writes', written(commandsOff, { timeout: 5 })], ['an address instead of a program', { type: 'http', url: 'http://127.0.0.1:1', env: { ACC_HIDE_TOOLS: 'run_command' } }],
  ]) { begin(have); assert.deepEqual(await missing(), [], what); }
  begin(written(bothOff));
  await app.applyConfigPatch({ allowDesktopTools: false });
  try {
    const names = await missing();
    assert.ok(names.includes('run_command') && !names.includes('screenshot') && !names.includes('batch_actions'), 'a switch that is still off is no gap: ' + names);
  } finally { await app.applyConfigPatch({ allowDesktopTools: true }); }
  assert.deepEqual(calls, [], 'to look starts nothing');
});

test('the click brings back exactly these tools', async () => {
  app.__eval(`{ const real = DesktopShell; globalThis.__shell = { ...real, runProcess: (...args) => globalThis.__claude(...args) }; }`);
  const shell = app.__eval('typeof DesktopShell'); assert.equal(shell, 'object');
  begin(written(commandsOff, { env: { MINE: '1', ACC_HIDE_TOOLS: hidden(commandsOff) + ',fetch' } }));
  assert.equal(await app.rewriteClaudeDesktopEntry(globalThis.__shell), '');
  assert.deepEqual(entry(), { type: 'stdio', command: 'python', args: ['-m', 'x'], env: { MINE: '1', ACC_HIDE_TOOLS: 'fetch' } });
  assert.equal(read().keep, 'this'); assert.ok(read().mcpServers.other);
  assert.deepEqual(calls, ['remove', 'add-json']); assert.deepEqual(await missing(), []);
  assert.equal(await app.rewriteClaudeDesktopEntry(globalThis.__shell), ''); assert.equal(calls.length, 2, 'a second click has nothing to do');
});

test('when it fails, the old entry is there again or the page says that it is not', async () => {
  const old = written(commandsOff);
  begin(old); breaks = () => true;
  assert.equal(await app.rewriteClaudeDesktopEntry(globalThis.__shell), 'component_entry.unchanged', 'the program does nothing at all');
  assert.deepEqual(entry(), old);
  begin(old); breaks = (args, n) => n === 2;
  assert.equal(await app.rewriteClaudeDesktopEntry(globalThis.__shell), 'component_entry.unchanged', 'the new entry is refused');
  assert.deepEqual(entry(), old);
  begin(old); breaks = (args, n) => n > 1;
  assert.equal(await app.rewriteClaudeDesktopEntry(globalThis.__shell), 'component_entry.lost');
  assert.equal(entry(), undefined);
});

// The line in the settings, with a small stand-in for the page.
const element = tag => ({ tag, children: [], listeners: {}, className: '', textContent: '', append(...nodes) { for (const node of nodes) this.appendChild(node); }, appendChild(node) { node.parent = this; this.children.push(node); return node; },
  remove() { this.parent.children = this.parent.children.filter(node => node !== this); }, addEventListener(name, run) { this.listeners[name] = run; } });
test('the settings say it in one sentence with one button, and only while something is missing', async () => {
  const { showComponentEntryGap } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/settings-catalog.js')).href);
  const page = element('section'), all = node => [node, ...node.children.flatMap(all)];
  const doc = { createElement: element, getElementById: id => id === 'setcatToolGates' ? page : all(page).find(node => node.id === id) || null };
  let gap = ['a', 'b', 'c', 'd'], posts = 0, fails = false; const said = [];
  const deps = { doc, t: key => key, tCount: (key, count, more) => `${key} ${count} ${more.names}`, toast: text => said.push(text), errText: error => error.message,
    api: async (url, options) => { assert.equal(url, '/api/mcp/claude-component'); if (options?.method !== 'POST') return { missing: gap }; posts += 1; if (fails) throw Error('unchanged'); gap = []; return { missing: [] }; } };
  const texts = () => all(page).map(node => node.textContent).filter(Boolean), button = () => all(page).find(node => node.tag === 'button');
  await Promise.all([showComponentEntryGap(deps), showComponentEntryGap(deps)]);
  assert.deepEqual(texts(), ['settings.componentEntry.missing 4 a, b, c …', 'settings.componentEntry.write']); assert.equal(posts, 0);
  fails = true; await button().listeners.click();
  assert.deepEqual([said, posts, texts().length], [['unchanged'], 1, 2], 'it stays, and can be pressed again'); assert.ok(!button().disabled);
  fails = false; await button().listeners.click();
  assert.deepEqual([said.at(-1), posts, texts()], ['settings.componentEntry.done', 2, []]);
  await showComponentEntryGap({ ...deps, api: async () => { throw Error('offline'); } });
  assert.deepEqual(texts(), []);
});
