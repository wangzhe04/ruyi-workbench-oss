#!/usr/bin/env node
'use strict';
// Two versions of server.js, the same Claude Code thread: what the program is started with (arguments, environment of the
// endpoint, the MCP file) and what is written to its input have to be the same bytes, and so do the events of the page that
// carry words. Made for the removal of Kimi Code (plan 167); the API threads are compared by turn-differential.js.
//
//   node dev-harness/claude-wire-differential.js --old <commit>      (--new is server.js of this folder)
//
// Exit 0: equal. 1: a difference, with the first row that differs. 2: it could not run.
// The claude program is a stand-in (WCW_FAKE_CLAUDE). Both versions run one after the other in the same folders, so that paths
// are equal; ids, times, ports and tokens get a number in the order in which they appear.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');

const ROOT = path.resolve(__dirname, '..'), SERVER = 'ruyi-workbench/app/server.js';
const value = (name, otherwise) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : otherwise; };

const CLAUDE = `'use strict';
const fs = require('node:fs'), args = process.argv.slice(2);
if (args.includes('--version')) { console.log('9.9.9 (Claude Code)'); process.exit(0); }
let input = ''; process.stdin.on('data', chunk => { input += chunk; });
process.stdin.on('end', () => {
  const at = args.indexOf('--mcp-config'), mcp = at >= 0 ? fs.readFileSync(args[at + 1], 'utf8') : '';
  const env = Object.fromEntries(Object.keys(process.env).filter(k => /^(ANTHROPIC|CLAUDE|MAX_THINKING|WCW_PERMISSION|WCW_SESSION|WCW_TOKEN|RUYI_HOME)/.test(k)).sort().map(k => [k, process.env[k]]));
  fs.appendFileSync(process.env.WIRE_LOG, JSON.stringify({ kind: 'start', args, env, mcp, input }) + '\\n');
  const emit = row => process.stdout.write(JSON.stringify(row) + '\\n');
  emit({ type: 'system', subtype: 'init', session_id: 'native-1', model: 'fake' });
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 5, num_turns: 1, total_cost_usd: 0.01, usage: { input_tokens: 100, output_tokens: 7 } });
});
`;

// One version: three messages of one thread (a first one, a second that resumes, a command of the program).
async function play(root, out) {
  const [data, work, home] = ['data', 'work', 'home'].map(name => path.join(root, name));
  for (const dir of [data, work, home]) fs.mkdirSync(dir, { recursive: true });
  const claude = path.join(root, 'claude.cjs'), log = path.join(root, 'wire.jsonl');
  fs.writeFileSync(claude, CLAUDE); fs.writeFileSync(log, ''); fs.writeFileSync(path.join(work, 'a.txt'), 'a');
  const { releaseEnvironment } = require('./lib/release-checks');
  Object.assign(process.env, releaseEnvironment(home, data), { WCW_FAKE_CLAUDE: claude, WIRE_LOG: log });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ activeProvider: 'claude-cli', agentCliType: 'claude', claudePath: claude, privacyModeV1: 'off', defaultWorkspace: work,
    includeWorkbenchMcp: true, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], killPortOnStart: false,
    permissionMode: 'bypass', engineMode: 'legacy', stewardEnabledV1: false, agentAutoWake: false }));
  const app = require('./lib/server-internals').loadServerInternals(['createSession', 'runSessionTurn', 'flushWorkbenchLogs', 'turnOutcomePending']);
  const session = await app.createSession({ cwd: work });
  for (const message of ['Read a.txt.', 'And once more.', '/compact']) {
    const events = [];
    await app.runSessionTurn({ sessionId: session.id, message, cwd: work, onEvent: e => events.push(e) });
    for (let i = 0; app.turnOutcomePending.has(session.id) && i < 400; i++) await new Promise(r => setTimeout(r, 10));
    for (const e of events) if (['assistant_delta', 'error', 'compact', 'resume_recovery', 'stderr'].includes(e.type)) fs.appendFileSync(log, JSON.stringify({ kind: 'event', e: { ...e, traceId: undefined } }) + '\n');
  }
  await app.flushWorkbenchLogs();
  fs.copyFileSync(log, out);
  process.exit(0);
}

function rows(file) {
  const names = new Map();
  const RANDOM = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\b(?:sess|msg|turn|trace|run)[_-][A-Za-z0-9_-]{8,}|\b[0-9a-f]{16,}\b|\d{4}-\d\d-\d\dT[\d:.]+Z|(?<="(?:WCW_PORT|WCW_TOKEN|RUYI_INTERNAL_MCP_PORT|RUYI_INTERNAL_MCP_CAP)\\?":\\?")[^"\\]+/g;
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => line.replace(/server\.differential-old\.js/g, 'server.js').replace(RANDOM,id => { if (!names.has(id)) names.set(id, `#${names.size + 1}`); return names.get(id); }));
}

function main() {
  const old = value('old');
  if (!old) { console.error('usage: node dev-harness/claude-wire-differential.js --old <commit>'); return 2; }
  const root = path.join(os.tmpdir(), 'ruyi-claude-wire');
  // The old program runs beside the new one, so that both find the same files of this checkout.
  const beside = path.join(ROOT, path.dirname(SERVER), 'server.differential-old.js');
  const results = [];
  try {
    fs.writeFileSync(beside, cp.execFileSync('git', ['show', `${old}:${SERVER}`], { cwd: ROOT, maxBuffer: 2 ** 27, windowsHide: true }));
    for (const [name, server] of [['old', beside], ['new', path.join(ROOT, SERVER)]]) {
      fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root);
      const out = path.join(os.tmpdir(), `ruyi-claude-wire-${name}.jsonl`);
      const child = cp.spawnSync(process.execPath, [__filename, '--play', root, '--out', out], { env: { ...process.env, RUYI_TEST_SERVER_JS: server }, stdio: 'inherit', timeout: 120000, windowsHide: true });
      if (child.status !== 0) { console.error(`the ${name} version could not run (${child.status})`); return 2; }
      results.push(rows(out));
    }
  } finally { fs.rmSync(beside, { force: true }); fs.rmSync(root, { recursive: true, force: true }); }
  const [a, b] = results, started = a.filter(line => line.startsWith('{"kind":"start"')).length;
  if (started < 3) { console.error(`only ${started} starts of the program were seen: nothing is proved`); return 2; }
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) continue;
    let at = 0; while (a[i]?.[at] === b[i]?.[at]) at++;
    console.log(`DIFFERENT in row ${i + 1}\n  old: ${a[i]?.slice(Math.max(0, at - 120), at + 160)}\n  new: ${b[i]?.slice(Math.max(0, at - 120), at + 160)}`);
    return 1;
  }
  console.log(`CLAUDE WIRE: equal (${started} starts, ${a.length} rows)`);
  return 0;
}

if (process.argv.includes('--play')) play(value('play'), value('out')).catch(error => { console.error(error); process.exit(2); });
else process.exitCode = main();
