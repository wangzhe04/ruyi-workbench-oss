#!/usr/bin/env node
'use strict';

// Real 3.4.0 -> 3.5 upgrade verification harness.
// Starts an unpacked OLD package, creates rich user data solely through its HTTP
// interfaces, snapshots it (Picture A), stops cleanly, copies the data folder,
// starts the NEW server on the copy, compares Picture B against A, continues work
// and restarts for Picture C, and verifies on-disk file preservation.
//
// Usage:
//   node dev-harness/bench/real-upgrade.cjs --old <3.4.0 dir> --work <empty dir> [--new <dir>] [--keep] [--lose <words>]
// --lose removes the first file of the copy whose path holds these words, before the new version starts: the check has to
// find it. With it the exit code is 0 only when the loss was found.
// Exit codes: 0 = all pass, 1 = findings or error, 2 = bad arguments.

const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { getFreePort } = require('../free-port.js');
const { fixtureChildEnv } = require('../lib/fixture-home.js');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('../lib/fake-openai-provider.js');
const { killOwnTree } = require('../lib/kill-own-tree.js');
const { CTRL_C } = require('../lib/ordinary-end.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const STEWARD_RULE_TEXT = 'Please remember this standing rule: never send emails to clients without asking me first.';
const STEWARD_COMMISSION_TEXT = 'Start a new thread in Alpha to write a short release checklist.';
const STEWARD_NEW_TURN_TEXT = 'Please confirm you are online after the upgrade.';

// Fields that MUST change between Picture A (OLD server on data-old) and
// Picture B (NEW server on copied data-new). Every entry states its reason.
const ALLOWED_CHANGES = Object.freeze([
  // Product version changes from 3.4.0 to the upgraded build.
  { match: /^settings\.status\.version$/, reason: 'application version changes on upgrade' },
  { match: /^settings\.status\.config\.version$/, reason: 'config records the version that loaded it' },
  // Schema version bumps when a config migration runs (e.g. 14 -> 15 in 01-config.js).
  { match: /^settings\.status\.configSchema$/, reason: 'config schema version bumps on migration' },
  { match: /^settings\.status\.config\.configSchema$/, reason: 'config schema version bumps on migration' },
  // Schema migration (e.g. to:15 vision default) may append migrated keys to configExplicitKeysV1.
  { match: /^settings\.status\.config\.configExplicitKeysV1(?:\[\d+\])?$/, reason: 'schema migration records newly migrated explicit keys' },
  // Random instance id generated fresh on every server start (13-http-router.js).
  { match: /^settings\.status\.overlayId$/, reason: 'fresh random overlayId per server boot' },
  // NEW runs on the copied data directory (--work/data-new) and its own isolated home.
  { match: /^settings\.status\.dataRoot$/, reason: 'NEW serves the copied data directory' },
  { match: /^settings\.status\.config\.stewardWorkspaceRoot$/, reason: 'default steward root tracks the isolated home directory' },
  // Drafts root is sha256(dataRoot()) in 13d-core-domain-routes.js, so copying dataRoot changes it.
  { match: /^threads\.drafts\.root$/, reason: 'composer drafts root hashes the active data directory path' },
  // Scheduler returns current server wall-clock ms alongside task definitions (13s-scheduler.js).
  { match: /^playbooks_and_scheduler\.scheduler\.nowMs$/, reason: 'current server wall-clock timestamp' },
  // Live steward runtime counters and poll timestamps reset or advance on every server start.
  { match: /^steward\.state\.(?:lastTickAt|lastInboxAt|inboxSeq|visit|turns|lastReply|arbiter|retention|sourcesSeen|counts)$/, reason: 'live steward runtime state resets or advances on boot' },
  { match: /^steward\.state\.(?:visit|turns|lastReply|arbiter|retention|sourcesSeen|counts)\./, reason: 'live steward runtime state resets or advances on boot' },
  // Live session execution metadata carries per-boot instance identifiers or observation stamps.
  { match: /^threads\.details\.[^.]+\.(?:execution|executionObservation|sendId)(?:\.|$)/, reason: 'ephemeral execution identity per process' },
  { match: /^steward\.commissioned\.(?:execution|executionObservation|sendId)(?:\.|$)/, reason: 'ephemeral execution identity per process' },
  { match: /^steward\.conversation\.(?:execution|executionObservation|sendId)(?:\.|$)/, reason: 'ephemeral execution identity per process' },
  // Memory item absolute file paths live inside <dataRoot>/memory/...; relative suffixes are checked separately.
  { match: /^memories\.(?:globalItem|projPrimaryItem|projLinkedItem)\.file$/, reason: 'absolute path prefix moves from data-old to data-new' },
  { match: /^memories\.(?:alphaList|betaList)\[\d+\]\.file$/, reason: 'absolute path prefix moves from data-old to data-new' },
  // 3.5 deliberately removed GET /api/memory/relations (13-http-router.js:972) while keeping _relations.json and tool reads.
  { match: /^memories\.relationsEndpoint(?:\.|$)/, reason: 'GET /api/memory/relations was removed in 3.5; verified via disk and tool read' },
  // The first look into the inbox after a start books what ended after the last look of the version before.
  { match: /^steward\.state\.queued$/, reason: 'work that ended just before the stop is booked at the next start' },
  // 4.0 knows no money: prices, budgets, limits and amounts are gone from the settings, the summaries and the threads.
  { match: /(?:^|\.)(?:stewardMaxCostPerDay|stewardGlobalMaxCostPerDay|usageBudget|claudePricing|pricing|cost|costUsd|currency|costTrusted|costsByCurrency|planBased|planBasedTurns)(?:\.|\[|$)/, reason: 'amounts of money are gone in 4.0' },
  { match: /^steward\.state\.spent(?:\.|$)/, reason: 'a number of tokens in 4.0; it grows when the thread goes on' },
  // Looked for in the background after every start; empty until then. It is not saved while nobody chose it.
  { match: /^settings\.status\.config\.claudePath$/, reason: 'found by a search in the background after each start' },
]);

// Ephemeral or regenerable files named in docs/architecture/durable-state-inventory.md
// that the server legitimately replaces, renames, or regenerates across restarts.
const EPHEMERAL_FILE_PATTERNS = [
  /^runtime\.json$/,
  /^last-start-error\.json$/,
  /^sessions\/index\.json$/,
  /^sessions\/_index-last-start-v1\.json$/,
  /^sessions\/_fulltext-index-v1\//,
  /^sessions\/\.pretender\/projection-index\.json$/,
  /^generated\//,
  /\.tmp$/,
];

function usageText() {
  return 'Usage: node dev-harness/bench/real-upgrade.cjs --old <3.4.0 package dir> --work <empty dir> [--new <repo or package dir>] [--keep] [--lose <words>]';
}

function parseArgs(argv) {
  const out = { old: '', work: '', new: REPO_ROOT, keep: false, lose: '' };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--keep') {
      if (seen.has('keep')) throw new Error('Option --keep given more than once');
      seen.add('keep');
      out.keep = true;
      continue;
    }
    if (['--old', '--work', '--new', '--lose'].includes(arg)) {
      const key = arg.slice(2);
      if (seen.has(key)) throw new Error(`Option ${arg} given more than once`);
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${arg}`);
      seen.add(key);
      out[key] = key === 'lose' ? value : path.resolve(value);
      continue;
    }
    throw new Error(`Unknown or unexpected argument: ${arg}`);
  }
  if (!out.old) throw new Error('Missing required option --old');
  if (!out.work) throw new Error('Missing required option --work');
  return out;
}

function resolveBundle(dir, allowRepoSubdir, label) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`${label} folder does not exist or is not a directory: ${dir}`);
  }
  const directServer = path.join(dir, 'app', 'server.js');
  if (fs.existsSync(directServer)) {
    return { root: dir, serverJs: directServer };
  }
  if (allowRepoSubdir) {
    const repoRoot = path.join(dir, 'ruyi-workbench');
    const repoServer = path.join(repoRoot, 'app', 'server.js');
    if (fs.existsSync(repoServer)) {
      return { root: repoRoot, serverJs: repoServer };
    }
  }
  throw new Error(`${label} does not contain app/server.js: ${dir}`);
}

function prepareWorkDir(workDir) {
  if (fs.existsSync(workDir)) {
    if (!fs.statSync(workDir).isDirectory()) {
      throw new Error(`--work is not a directory: ${workDir}`);
    }
    if (fs.readdirSync(workDir).length > 0) {
      throw new Error(`--work must be an empty directory: ${workDir}`);
    }
    return false;
  }
  fs.mkdirSync(workDir, { recursive: true });
  return true;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) {
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function snapshotFileTree(rootDir) {
  const rows = [];
  function walk(current) {
    const entries = fs.readdirSync(current, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const st = fs.statSync(full);
        rows.push({
          path: path.relative(rootDir, full).replace(/\\/g, '/'),
          size: st.size,
          sha256: sha256File(full),
        });
      }
    }
  }
  if (fs.existsSync(rootDir)) walk(rootDir);
  return rows;
}

// Recursive copy without fs.cpSync (Node 24 fs.cpSync can silently abort on non-ASCII Windows paths).
function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSync(from, to);
    else if (entry.isFile()) fs.copyFileSync(from, to);
  }
}

function buildServerEnv(dataDir, isolated) {
  const home = isolated.home;
  const local = path.join(home, 'AppData', 'Local');
  const roaming = path.join(home, 'AppData', 'Roaming');
  const temp = path.join(home, 'Temp');
  for (const dir of [home, local, roaming, temp, dataDir]) fs.mkdirSync(dir, { recursive: true });
  const env = { ...isolated.env };
  const drop = new Set(['WCW_PORT', 'WCW_TOKEN', 'RUYI_TEST_SERVER_JS', 'NODE_OPTIONS']);
  for (const key of Object.keys(env)) {
    if (drop.has(key.toUpperCase())) delete env[key];
  }
  return {
    ...env,
    USERPROFILE: home,
    HOME: home,
    LOCALAPPDATA: local,
    APPDATA: roaming,
    TEMP: temp,
    TMP: temp,
    RUYI_HOME: dataDir,
    WIN_CLAUDE_WORKBENCH_HOME: dataDir,
    WCW_NO_BROWSER: '1',
    WCW_TEST_NO_NET_ANCHORS: '1',
    WCW_TEST_LOCAL_PROVIDER_ANCHOR: '1',
    RUYI_DISABLE_SEMANTIC: '1',
    RUYI_BUNDLED_COMPONENTS: '0',
    RUYI_HYPERLINK: '1',
    RUYI_HYPERLINK_JOB_CHECK_MS: '3600000',
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    KIMI_CODE_HOME: path.join(home, '.kimi-code'),
    CODEX_HOME: path.join(home, '.codex'),
    RUYI_TOOLBOX_HOME: path.join(home, '.ruyi-toolbox'),
  };
}

function chooseNodeBinary(bundleRoot) {
  if (process.platform === 'win32') {
    const bundled = path.join(bundleRoot, 'runtime', 'node', 'node.exe');
    if (fs.existsSync(bundled)) return bundled;
  }
  return process.execPath;
}

async function startServer(bundle, dataDir, ownedChildren, isolatedHomes) {
  const port = await getFreePort();
  const isolated = fixtureChildEnv({ perTest: true });
  isolatedHomes.push(isolated.home);
  const env = buildServerEnv(dataDir, isolated);
  const nodeBin = chooseNodeBinary(bundle.root);
  const child = cp.spawn(nodeBin, ['--require', CTRL_C, bundle.serverJs, 'serve', '--port', String(port)], {
    cwd: bundle.root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  child.stdout.resume();
  child.on('error', err => { child.startError = err; });
  ownedChildren.add(child);
  child.once('close', () => ownedChildren.delete(child));

  const runtimeFile = path.join(dataDir, 'runtime.json');
  let ready = false;
  let runtime = null;
  for (let i = 0; i < 300 && child.exitCode === null && !child.startError; i++) {
    try {
      const parsed = JSON.parse(fs.readFileSync(runtimeFile, 'utf8'));
      if (parsed.pid === child.pid && parsed.port === port && parsed.overlayId) {
        const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) });
        const health = await res.json();
        if (res.status === 200 && health.overlayId === parsed.overlayId) {
          runtime = parsed;
          ready = true;
          break;
        }
      }
    } catch { /* retry until server finishes booting */ }
    await sleep(100);
  }
  if (!ready) {
    killOwnTree(child);
    throw new Error(`Server failed to start (${bundle.serverJs}): ${stderr || 'timed out'}`);
  }

  let token = '';
  const origin = `http://127.0.0.1:${port}`;
  const rawRequest = async (method, route, body, opts = {}) => {
    const res = await fetch(origin + route, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(token ? { 'x-wcw-token': token } : {}),
        ...(opts.headers || {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(opts.timeoutMs || 60000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* stream or plain text */ }
    return { status: res.status, ok: res.ok, text, json };
  };

  const boot = await rawRequest('POST', '/api/bootstrap', {});
  token = (boot.json && boot.json.token) || (runtime && runtime.token) || '';
  if (!token) throw new Error('Could not obtain workbench token from /api/bootstrap');

  const request = async (method, route, body, opts = {}) => {
    const reply = await rawRequest(method, route, body, opts);
    if (!reply.ok && !opts.allowError) {
      throw new Error(`${method} ${route} -> HTTP ${reply.status}: ${reply.text.slice(0, 240)}`);
    }
    return reply;
  };

  const status = (await request('GET', '/api/status')).json;
  if (path.resolve(status.dataRoot) !== path.resolve(dataDir)) {
    throw new Error(`Server dataRoot mismatch: expected ${dataDir}, got ${status.dataRoot}`);
  }
  return { child, port, origin, token, dataDir, bundle, request, rawRequest };
}

async function stopServerGracefully(server) {
  if (!server || !server.child) return;
  const child = server.child;
  if (child.exitCode !== null || child.signalCode !== null || child.startError) return;
  const closed = new Promise(resolve => child.once('close', resolve));
  try {
    if (child.connected) child.send('ctrl-c');
    else child.kill('SIGINT');
  } catch { /* fall through to killOwnTree if needed */ }
  await Promise.race([closed, sleep(12000)]);
  if (child.exitCode === null && child.signalCode === null) {
    killOwnTree(child);
    await Promise.race([closed, sleep(5000)]);
  }
}

async function waitUntil(fn, label, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(60);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function waitSessionIdle(server, sessionId) {
  return waitUntil(async () => {
    const res = await server.request('GET', '/api/sessions/' + encodeURIComponent(sessionId));
    const body = res.json;
    return body && body.execution === null && body.resumable?.live !== true ? body : false;
  }, `session ${sessionId} to settle`, 25000);
}

function extractMessageText(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map(part => (typeof part === 'string' ? part : part?.text || '')).join('');
  }
  return '';
}

function createFakeHandler(ctx) {
  const finish = (text, p = 24, c = 12) => [...textFrames(text), usageFrame(p, c)];
  const stewardReply = (say, why) => finish(JSON.stringify({ say, why, acts: [], actions: [] }), 30, 14);

  return function handleProviderRequest(req) {
    const messages = Array.isArray(req.messages) ? req.messages : [];
    const tools = Array.isArray(req.tools) ? req.tools : [];
    const isSteward = tools.some(t => t?.function?.name === 'steward_agreement' || t?.function?.name === 'steward_thread_new');
    if (!req.stream && !isSteward) return finish('Auxiliary summary ok.', 10, 6);

    const lastUserIdx = messages.findLastIndex(m => m && m.role === 'user');
    const lastUser = lastUserIdx >= 0 ? extractMessageText(messages[lastUserIdx]) : '';
    const afterUser = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : [];
    const toolReplies = afterUser.filter(m => m && m.role === 'tool');
    const step = toolReplies.length;

    if (isSteward) return handleStewardModel(lastUser, step, ctx, stewardReply);
    if (!tools.length) return finish('Thread title', 10, 4);
    return handleThreadModel(req, messages, lastUser, toolReplies, step, ctx, finish);
  };
}

function handleStewardModel(lastUser, step, ctx, stewardReply) {
  if (lastUser.includes(STEWARD_RULE_TEXT)) {
    if (step === 0) {
      return toolCallFrames('steward_agreement', { action: 'add', kind: 'wish', quote: STEWARD_RULE_TEXT }, 'call_steward_agr');
    }
    return stewardReply('Standing rule recorded.', 'Recorded wish');
  }
  if (lastUser.includes(STEWARD_COMMISSION_TEXT)) {
    if (step === 0) {
      return toolCallFrames('steward_thread_new', {
        title: 'Steward Commission',
        cwd: ctx.dirs.alpha,
        brief: { userText: STEWARD_COMMISSION_TEXT, goal: 'Write a short release checklist in Alpha' },
      }, 'call_steward_comm');
    }
    return stewardReply('Commission started in Alpha.', 'Delegated to thread');
  }
  if (lastUser.includes(STEWARD_NEW_TURN_TEXT)) {
    return stewardReply('Steward answered after upgrade.', 'Post-upgrade check');
  }
  return stewardReply('Reviewed.', 'Inbox wake');
}

function handleThreadModel(req, messages, lastUser, toolReplies, step, ctx, finish) {
  if (lastUser.includes('[MAKE_FILE_TOOL]')) {
    if (step === 0) {
      return toolCallFrames('file_write', {
        path: 'upgrade-artifact.txt',
        content: 'Created via file_write tool on OLD 3.4.0 server.\n',
      }, 'call_write_artifact');
    }
    return finish('Wrote upgrade-artifact.txt via tool.', 40, 18);
  }
  if (lastUser.includes('[MAKE_NOTES_TOOL]')) {
    if (step === 0) {
      return toolCallFrames('scratchpad_write', {
        op: 'write',
        key: 'upgrade-note',
        text: 'Keep thread scratchpad notes intact across 3.4 to 3.5',
      }, 'call_scratchpad_1');
    }
    if (step === 1) {
      return toolCallFrames('todo_write', {
        items: [
          { id: 'u1', text: 'Seed state on 3.4.0', status: 'done' },
          { id: 'u2', text: 'Continue in 3.5', status: 'pending' },
        ],
      }, 'call_todo_1');
    }
    return finish('Recorded thread scratchpad note and todo list.', 38, 16);
  }
  if (lastUser.includes('[MAKE_HYPERLINK_ASSET]')) {
    if (step === 0) {
      return toolCallFrames('file_write', {
        path: 'upgrade-clip.vtt',
        content: 'WEBVTT\n\n00:01.000 --> 00:02.000\nUpgrade line one\n\n00:02.500 --> 00:04.000\nUpgrade line two\n',
      }, 'call_vtt_write');
    }
    if (step === 1) {
      return toolCallFrames('file_read', { path: 'upgrade-clip.vtt', hyperlinkAsset: true }, 'call_vtt_rlink');
    }
    return finish('Registered upgrade-clip.vtt in HyperLink.', 42, 20);
  }
  if (lastUser.includes('[MAKE_MEMORY_RELATION]')) {
    if (step === 0) {
      return toolCallFrames('workbench_memory_relation_propose', {
        type: 'supports',
        from: 'upgrade-proj-primary',
        to: 'upgrade-proj-linked',
        scope: 'project',
        note: 'Linked build rule builds on primary architecture',
        reason: 'Verify confirmed memory relation across upgrade',
      }, 'call_rel_propose');
    }
    return finish('Proposed project memory relation.', 32, 14);
  }
  if (lastUser.includes('[STOP_MID_TURN]')) {
    req.open();
    req.sse(textFrames('Starting response to be stopped...', { finish: null })[0]);
    if (ctx.stopStreamReady) ctx.stopStreamReady();
    return undefined;
  }
  if (lastUser.includes('[CONTINUE_NEW_CHECK]')) {
    const allPrompt = messages.map(extractMessageText).join('\n');
    if (allPrompt.includes('Keep thread scratchpad notes intact across 3.4 to 3.5')) {
      ctx.newSawScratchpad = true;
    }
    if (step === 0) {
      return toolCallFrames('workbench_memory_read', { id: 'upgrade-proj-linked', scope: 'project' }, 'call_mem_read');
    }
    try { ctx.newMemoryReadTool = JSON.parse(extractMessageText(toolReplies[0])); } catch { ctx.newMemoryReadTool = null; }
    return finish('Continued thread on new server and verified memory relation.', 44, 22);
  }
  return finish('Reply: ' + lastUser.slice(0, 60), 24, 12);
}

async function runChatTurn(server, sessionId, message, cwd) {
  const res = await server.request('POST', '/api/chat/stream', { sessionId, message, cwd }, { timeoutMs: 60000 });
  const events = res.text.split('\n').filter(l => l.trim()).map(line => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
  await waitSessionIdle(server, sessionId);
  return events;
}

function buildSurfaces(ctx) {
  return [
    makeSettingsSurface(ctx),
    makeThreadsSurface(ctx),
    makeMemoriesSurface(ctx),
    makePlaybooksAndSchedulerSurface(ctx),
    makeStewardSurface(ctx),
    makeHyperLinkSurface(ctx),
  ];
}

function makeSettingsSurface(ctx) {
  return {
    name: 'settings',
    async make(server) {
      await server.request('POST', '/api/config', {
        confirm: true,
        locale: 'en-US',
        theme: 'light',
        permissionMode: 'auto',
        toolLoadingMode: 'full',
        includeWorkbenchMcp: false,
        autoImportClaudeCodeMcp: false,
        desktopMcp: { enabled: false, autodetect: false },
        semanticRetrievalV1: false,
        schedulerEnabledV1: true,
        stewardEnabledV1: true,
        stewardThreadBriefV1: false,
        stewardPollMs: 60000,
        openaiMaxToolIterations: 42,
        subagentMaxConcurrent: 3,
        subagentMaxPerTurn: 12,
        stewardGlobalMaxTurnsPerHour: 60,
        stewardGlobalMaxCostPerDay: 25,
        usageBudget: { monthly: 120, currency: 'USD' },
        defaultWorkspace: ctx.dirs.alpha,
        workspaces: [
          { path: ctx.dirs.alpha, read: true, write: true, execute: true, note: 'Primary Alpha workspace' },
          { path: ctx.dirs.beta, read: true, write: true, execute: true, note: 'Secondary Beta workspace' },
          { path: ctx.dirs.restricted, read: true, write: false, execute: false, note: 'Read-only restricted folder' },
        ],
        activeProvider: 'fake-main',
        providers: [
          {
            id: 'fake-main',
            label: 'Primary Fake Service',
            type: 'openai-compat',
            baseUrl: ctx.fake.url,
            apiKey: 'sk-upgrade-primary-1234',
            model: 'fake-model',
            models: [{ id: 'fake-model', label: 'Fake Main' }],
            pricing: { inputPerM: 1.5, outputPerM: 6, currency: 'USD' },
          },
          {
            id: 'fake-priced',
            label: 'Second Priced Service',
            type: 'openai-compat',
            baseUrl: ctx.fake.url,
            apiKey: 'sk-upgrade-second-5678',
            model: 'fake-priced-model',
            models: [{ id: 'fake-priced-model', label: 'Fake Priced' }],
            pricing: {
              inputPerM: 2.5,
              outputPerM: 10,
              cachedInputPerM: 0.5,
              currency: 'USD',
              models: [{ model: 'fake-priced-model', inputPerM: 3, outputPerM: 12 }],
            },
          },
        ],
      });
      await server.request('POST', '/api/agent-roles', {
        scope: 'global',
        roles: [{
          id: 'upgrade-helper',
          label: 'Upgrade Helper',
          prompt: 'Verify files carefully during upgrade checks.',
          toolTier: 'read',
          color: 'teal',
          models: { openai: 'fake-priced-model' },
        }],
      });
    },
    async read(server) {
      const st = (await server.request('GET', '/api/status')).json;
      const roles = (await server.request('GET', '/api/agent-roles?cwd=' + encodeURIComponent(ctx.dirs.alpha))).json;
      const usage = (await server.request('GET', '/api/usage/summary?range=all')).json;
      return {
        status: {
          version: st.version,
          configSchema: st.configSchema,
          overlayId: st.overlayId,
          dataRoot: st.dataRoot,
          config: st.config,
        },
        globalRoles: roles.globalRoles || [],
        projectRoles: roles.projectRoles || [],
        usageTotals: usage.totals || null,
      };
    },
  };
}

function makeThreadsSurface(ctx) {
  return {
    name: 'threads',
    async make(server) {
      const s1 = (await server.request('POST', '/api/sessions', { title: 'Alpha Initial', cwd: ctx.dirs.alpha })).json.session;
      const s2 = (await server.request('POST', '/api/sessions', { title: 'Beta Stop Thread', cwd: ctx.dirs.beta })).json.session;
      const s3 = (await server.request('POST', '/api/sessions', { title: 'Beta Notes Thread', cwd: ctx.dirs.beta })).json.session;
      ctx.ids.t1 = s1.id;
      ctx.ids.t2 = s2.id;
      ctx.ids.t3 = s3.id;

      await runChatTurn(server, s1.id, '[MAKE_FILE_TOOL] Please create upgrade-artifact.txt.', ctx.dirs.alpha);
      await runChatTurn(server, s1.id, '[MAKE_NOTES_TOOL] Record scratchpad notes and todo items.', ctx.dirs.alpha);
      await server.request('PATCH', '/api/sessions/' + encodeURIComponent(s1.id), {
        title: 'Alpha Renamed Thread',
        pinned: true,
        stewardWatch: true,
        stewardWatchNote: 'Watch Alpha thread after upgrade',
      });

      await runChatTurn(server, s2.id, 'First completed turn in Beta.', ctx.dirs.beta);
      await runStoppedTurn(server, s2.id, ctx.dirs.beta, ctx);
      await server.request('PATCH', '/api/sessions/' + encodeURIComponent(s2.id), { permissionMode: 'plan' });

      await runChatTurn(server, s3.id, 'First turn in third thread.', ctx.dirs.beta);
      await runChatTurn(server, s3.id, 'Second turn in third thread.', ctx.dirs.beta);

      const draftRead = await server.rawRequest('POST', '/api/composer-drafts', {});
      if (draftRead.status === 404) {
        ctx.notCovered.push('composer drafts: POST /api/composer-drafts is not available on the OLD server');
      } else if (draftRead.ok && draftRead.json?.root) {
        await server.request('POST', '/api/composer-drafts', {
          root: draftRead.json.root,
          changes: { [s2.id]: { at: 1735000000000, text: 'Unsent draft saved on 3.4.0 for Beta thread' } },
        });
        ctx.hasComposerDraft = true;
      }
      ctx.notCovered.push('queued steer message (/api/steer): in-memory only while a turn is active, not persisted across server restarts');
      ctx.notCovered.push('archived thread flag: sessions support pinned (covered); only mission containers carry archivedAt');
    },
    async read(server) {
      const list = (await server.request('GET', '/api/sessions')).json.sessions || [];
      const details = {};
      for (const key of ['t1', 't2', 't3']) {
        const sid = ctx.ids[key];
        if (!sid) continue;
        details[key] = (await server.request('GET', '/api/sessions/' + encodeURIComponent(sid))).json;
      }
      const checkpoints = ctx.ids.t1
        ? (await server.request('GET', '/api/checkpoints?sessionId=' + encodeURIComponent(ctx.ids.t1))).json
        : null;
      let drafts = null;
      if (ctx.hasComposerDraft) {
        const res = await server.rawRequest('POST', '/api/composer-drafts', {});
        drafts = res.ok ? res.json : { status: res.status };
      }
      return {
        ownIds: [ctx.ids.t1, ctx.ids.t2, ctx.ids.t3].filter(Boolean),
        listedCount: list.filter(row => [ctx.ids.t1, ctx.ids.t2, ctx.ids.t3].includes(row.id)).length,
        details,
        checkpoints: checkpoints ? { entries: checkpoints.entries, totalBytes: checkpoints.totalBytes } : null,
        drafts,
      };
    },
  };
}

async function runStoppedTurn(server, sessionId, cwd, ctx) {
  let resolveReady;
  const readyPromise = new Promise(resolve => { resolveReady = resolve; });
  ctx.stopStreamReady = resolveReady;
  const streamPromise = server.rawRequest('POST', '/api/chat/stream', {
    sessionId,
    message: '[STOP_MID_TURN] Start a long draft and pause.',
    cwd,
  }, { timeoutMs: 30000 }).catch(() => null);

  await Promise.race([readyPromise, sleep(10000)]);
  const liveView = await waitUntil(async () => {
    const view = (await server.request('GET', '/api/sessions/' + encodeURIComponent(sessionId))).json;
    return view && view.execution ? view : false;
  }, 'stopped turn execution identity', 10000);
  await server.request('POST', '/api/stop', { sessionId, expectedExecution: liveView.execution });
  await streamPromise;
  await waitSessionIdle(server, sessionId);
  ctx.stopStreamReady = null;
}

function makeMemoriesSurface(ctx) {
  return {
    name: 'memories',
    async make(server) {
      await server.request('POST', '/api/memory', {
        cwd: ctx.dirs.alpha,
        memory: {
          id: 'upgrade-global-pref',
          scope: 'global',
          name: 'Global Upgrade Preference',
          description: 'Concise reporting rule',
          type: 'preference',
          body: 'Keep upgrade verification reports concise and factual.',
        },
      });
      await server.request('POST', '/api/memory', {
        cwd: ctx.dirs.alpha,
        memory: {
          id: 'upgrade-proj-primary',
          scope: 'project',
          name: 'Alpha Primary Convention',
          description: 'Primary architecture note for the two-folder project',
          type: 'convention',
          body: 'Alpha and Beta belong to one shared memory project.',
        },
      });
      await server.request('POST', '/api/memory', {
        cwd: ctx.dirs.alpha,
        memory: {
          id: 'upgrade-proj-linked',
          scope: 'project',
          name: 'Beta Linked Reference',
          description: 'Build check rules referencing primary convention',
          type: 'reference',
          body: 'Build checks rely on the Alpha Primary Convention.',
        },
      });
      await server.request('POST', '/api/memory/metadata', {
        id: 'upgrade-proj-primary',
        scope: 'project',
        cwd: ctx.dirs.alpha,
        patch: { core: true, importance: 'important' },
      });

      const alphaFolder = (await server.request('GET', '/api/memory/folder?cwd=' + encodeURIComponent(ctx.dirs.alpha))).json;
      await server.request('POST', '/api/memory/folder', {
        action: 'join',
        cwd: ctx.dirs.beta,
        project: alphaFolder.project.key,
      });
      await server.request('POST', '/api/memory/folder', {
        action: 'rename',
        cwd: ctx.dirs.alpha,
        name: 'Shared Upgrade Project',
      });

      if (ctx.ids.t3) {
        await server.request('POST', '/api/session/memories', {
          sessionId: ctx.ids.t3,
          memories: [
            { scope: 'global', id: 'upgrade-global-pref' },
            { scope: 'project', id: 'upgrade-proj-primary' },
          ],
        });
      }

      if (ctx.ids.t1) {
        await runChatTurn(server, ctx.ids.t1, '[MAKE_MEMORY_RELATION] Propose relation between project memories.', ctx.dirs.alpha);
        const pending = (await server.request('POST', '/api/memory/proposal', { sessionId: ctx.ids.t1 })).json;
        const proposalId = pending?.proposal?.id || pending?.current?.id || pending?.proposalId || '';
        if (proposalId) {
          await server.request('POST', '/api/memory/proposal/apply', {
            sessionId: ctx.ids.t1,
            proposalId,
            cwd: ctx.dirs.alpha,
          });
          ctx.hasMemoryRelation = true;
        } else {
          ctx.notCovered.push('memory relation: workbench_memory_relation_propose did not yield a pending proposal on OLD');
        }
      }
    },
    async read(server) {
      const alphaMem = (await server.request('GET', '/api/memory?cwd=' + encodeURIComponent(ctx.dirs.alpha))).json;
      const betaMem = (await server.request('GET', '/api/memory?cwd=' + encodeURIComponent(ctx.dirs.beta))).json;
      const globalItem = (await server.request('GET', '/api/memory/item?scope=global&id=upgrade-global-pref&cwd=' + encodeURIComponent(ctx.dirs.alpha))).json.memory;
      const projPrimaryItem = (await server.request('GET', '/api/memory/item?scope=project&id=upgrade-proj-primary&cwd=' + encodeURIComponent(ctx.dirs.alpha))).json.memory;
      const projLinkedItem = (await server.request('GET', '/api/memory/item?scope=project&id=upgrade-proj-linked&cwd=' + encodeURIComponent(ctx.dirs.beta))).json.memory;
      const alphaFolder = (await server.request('GET', '/api/memory/folder?cwd=' + encodeURIComponent(ctx.dirs.alpha))).json;
      const betaFolder = (await server.request('GET', '/api/memory/folder?cwd=' + encodeURIComponent(ctx.dirs.beta))).json;
      const relRes = await server.rawRequest('GET', '/api/memory/relations?cwd=' + encodeURIComponent(ctx.dirs.alpha));
      const t3Session = ctx.ids.t3 ? (await server.request('GET', '/api/sessions/' + encodeURIComponent(ctx.ids.t3))).json.session : null;
      return {
        alphaList: alphaMem.memories || [],
        betaList: betaMem.memories || [],
        alphaProjectKey: alphaMem.projectKey,
        betaProjectKey: betaMem.projectKey,
        globalItem,
        projPrimaryItem,
        projLinkedItem,
        alphaProject: alphaFolder.project,
        betaProject: betaFolder.project,
        threadSelection: t3Session ? { memories: t3Session.memories || [], memoriesExplicit: Boolean(t3Session.memoriesExplicit) } : null,
        relationsEndpoint: relRes.ok ? { status: relRes.status, relations: relRes.json?.relations || [] } : { status: relRes.status },
      };
    },
  };
}

function makePlaybooksAndSchedulerSurface(ctx) {
  return {
    name: 'playbooks_and_scheduler',
    async make(server) {
      await server.request('POST', '/api/playbooks', {
        id: 'upgrade-check-pb',
        title: 'Upgrade Verification Playbook',
        icon: 'U',
        desc: 'Check files after upgrading Ruyi',
        inputs: [{ key: 'target', label: 'Target Folder', type: 'text', required: true }],
        promptTemplate: 'Verify files inside {target}.',
        requires: [],
        uiMode: 'both',
      });
      const taskRes = await server.request('POST', '/api/scheduler/tasks', {
        title: 'Future Upgrade Reminder',
        schedule: { kind: 'once', date: '2035-06-15', at: '09:30' },
        payload: { kind: 'reminder', text: 'Future check not due during test' },
      });
      ctx.ids.task = taskRes.json?.task?.id || '';
      ctx.notCovered.push('standalone user skill creation: no HTTP POST /api/skills endpoint exists (covered user playbook instead; appears in /api/playbooks and /api/skills)');
    },
    async read(server) {
      const pbs = (await server.request('GET', '/api/playbooks')).json.playbooks || [];
      const skills = (await server.request('GET', '/api/skills?cwd=' + encodeURIComponent(ctx.dirs.alpha))).json.skills || [];
      const sched = (await server.request('GET', '/api/scheduler/tasks')).json;
      return {
        userPlaybook: pbs.find(p => p && p.id === 'upgrade-check-pb') || null,
        skillEntryPresent: skills.some(s => s && s.id === 'upgrade-check-pb'),
        scheduler: { nowMs: sched.nowMs, tasks: sched.tasks || [] },
      };
    },
  };
}

function makeStewardSurface(ctx) {
  return {
    name: 'steward',
    async make(server) {
      await server.request('POST', '/api/steward/start', {});
      const beforeIds = new Set(((await server.request('GET', '/api/sessions')).json.sessions || []).map(s => s.id));
      await server.request('POST', '/api/steward/message', { message: STEWARD_RULE_TEXT }, { timeoutMs: 60000 });
      await server.request('POST', '/api/steward/message', { message: STEWARD_COMMISSION_TEXT }, { timeoutMs: 60000 });

      const commissioned = await waitUntil(async () => {
        const list = (await server.request('GET', '/api/sessions')).json.sessions || [];
        return list.find(s => s && s.id !== 'steward' && !beforeIds.has(s.id)) || null;
      }, 'steward commissioned thread creation', 15000);
      ctx.ids.commissioned = commissioned.id;
      await waitSessionIdle(server, commissioned.id);
      await waitSessionIdle(server, 'steward');
    },
    async read(server) {
      const state = (await server.request('GET', '/api/steward/state')).json;
      const agreements = (await server.request('GET', '/api/steward/agreements')).json.entries || [];
      const decisions = (await server.request('GET', '/api/steward/decisions?limit=50')).json.rows || [];
      const memory = (await server.request('GET', '/api/steward/memory')).json;
      const conversation = (await server.request('GET', '/api/sessions/steward')).json;
      const commissioned = ctx.ids.commissioned
        ? (await server.request('GET', '/api/sessions/' + encodeURIComponent(ctx.ids.commissioned))).json
        : null;
      const missions = (await server.request('GET', '/api/missions')).json.missions || [];
      return {
        state,
        agreements,
        decisions,
        memory: { counts: memory.counts, groups: memory.groups },
        conversation,
        commissioned,
        missionIds: missions.map(m => m.sessionId),
      };
    },
  };
}

function makeHyperLinkSurface(ctx) {
  return {
    name: 'hyperlink',
    async make(server) {
      if (!ctx.ids.t1) {
        ctx.notCovered.push('HyperLink work: skipped because primary thread was not created');
        return;
      }
      await runChatTurn(server, ctx.ids.t1, '[MAKE_HYPERLINK_ASSET] Register upgrade-clip.vtt in HyperLink.', ctx.dirs.alpha);
      const list = await server.rawRequest('POST', '/api/hyperlink/project', { sessionId: ctx.ids.t1, action: 'list' });
      const items = (list.ok && Array.isArray(list.json?.items)) ? list.json.items : [];
      if (!items.length) {
        ctx.notCovered.push('HyperLink work: no asset receipt was recorded without a motion engine on the OLD server');
        return;
      }
      ctx.hasHyperLink = true;
      const item = items[0];
      const artifact = Array.isArray(item.artifacts) ? item.artifacts[0] : null;
      if (artifact && artifact.ref) {
        const sel = await server.rawRequest('POST', '/api/hyperlink/project', {
          sessionId: ctx.ids.t1,
          action: 'select',
          track: 'captions',
          expectedRevision: 0,
          run: item.run,
          digest: item.digest,
          layers: [{ lane: 'cc', ref: artifact.ref, atMs: 0 }],
        });
        ctx.hasHyperLinkTrack = sel.ok;
      }
      ctx.notCovered.push('HyperLink motion-engine works: covered local asset/subtitle receipt and timeline without a motion engine; live motion-engine jobs require a motion engine');
    },
    async read(server) {
      if (!ctx.ids.t1 || !ctx.hasHyperLink) return { covered: false, items: [], tracks: [] };
      const list = (await server.request('POST', '/api/hyperlink/project', { sessionId: ctx.ids.t1, action: 'list' })).json;
      const tracks = (await server.request('POST', '/api/hyperlink/project', { sessionId: ctx.ids.t1, action: 'tracks' })).json;
      const timeline = ctx.hasHyperLinkTrack
        ? (await server.request('POST', '/api/hyperlink/project', { sessionId: ctx.ids.t1, action: 'timeline', track: 'captions' })).json
        : null;
      return {
        covered: true,
        items: list.items || [],
        tracks: tracks.tracks || [],
        timeline: timeline ? timeline.tracks || [] : null,
      };
    },
  };
}

function isAllowedChange(keyPath) {
  return ALLOWED_CHANGES.some(rule => rule.match.test(keyPath) || rule.match.test(keyPath.replace(/^C\./, '')));
}

function compareValues(a, b, keyPath, findings) {
  if (isAllowedChange(keyPath)) return;
  if (Object.is(a, b)) return;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    findings.push(`${keyPath}: changed from ${JSON.stringify(a)} to ${JSON.stringify(b)}`);
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    findings.push(`${keyPath}: type changed (${Array.isArray(a) ? 'array' : 'object'} -> ${Array.isArray(b) ? 'array' : 'object'})`);
    return;
  }
  if (Array.isArray(a)) {
    // The folders of one project have no order of their own.
    if (/^(?:C\.)?memories\.\w+Project\.folders$/.test(keyPath)) [a, b] = [a, b].map(list => [...list].sort((x, y) => (x.key < y.key ? -1 : 1)));
    if (a.length !== b.length) {
      findings.push(`${keyPath}: array length changed (${a.length} -> ${b.length})`);
    }
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
      compareValues(a[i], b[i], `${keyPath}[${i}]`, findings);
    }
    return;
  }
  // Objects: new keys in B are allowed; missing or changed keys from A are findings.
  for (const key of Object.keys(a)) {
    const nextPath = keyPath ? `${keyPath}.${key}` : key;
    if (isAllowedChange(nextPath)) continue;
    if (!Object.hasOwn(b, key)) {
      findings.push(`${nextPath}: missing in NEW (was ${JSON.stringify(a[key])})`);
      continue;
    }
    compareValues(a[key], b[key], nextPath, findings);
  }
}

function checkExtraInvariantsAB(picA, picB, oldDataDir, newDataDir, findings) {
  const relUnder = (root, filePath) => {
    if (typeof filePath !== 'string' || !filePath) return '';
    return path.relative(root, filePath).replace(/\\/g, '/').toLowerCase();
  };
  for (const key of ['globalItem', 'projPrimaryItem', 'projLinkedItem']) {
    const aFile = picA.memories?.[key]?.file;
    const bFile = picB.memories?.[key]?.file;
    if (aFile && bFile && relUnder(oldDataDir, aFile) !== relUnder(newDataDir, bFile)) {
      findings.push(`memories.${key}.file: relative path moved (${relUnder(oldDataDir, aFile)} -> ${relUnder(newDataDir, bFile)})`);
    }
  }
  const oldKeys = picA.settings?.status?.config?.configExplicitKeysV1;
  const newKeys = picB.settings?.status?.config?.configExplicitKeysV1;
  if (Array.isArray(oldKeys) && Array.isArray(newKeys)) {
    for (const k of oldKeys) {
      if (!newKeys.includes(k) && !isAllowedChange('settings.status.config.' + k)) findings.push(`settings.status.config.configExplicitKeysV1: lost explicit key "${k}"`);
    }
  }
  if (picA.steward?.state?.enabled === true && picB.steward?.state?.enabled !== true) {
    findings.push('steward.state.enabled: steward was turned off after upgrade');
  }
  if (picA.steward?.state?.running === true && picB.steward?.state?.running !== true) {
    findings.push('steward.state.running: steward stopped running after upgrade');
  }
}

async function runStep5Continue(server, ctx, findings) {
  if (ctx.ids.t1) {
    await runChatTurn(server, ctx.ids.t1, '[CONTINUE_NEW_CHECK] Continue after upgrade and inspect memories.', ctx.dirs.alpha);
    if (!ctx.newSawScratchpad) {
      findings.push('step5: OLD thread scratchpad note was not injected into the continued turn on NEW');
    }
    if (ctx.hasMemoryRelation) {
      const rels = ctx.newMemoryReadTool?.memory?.relations;
      const found = Array.isArray(rels) && rels.some(r => r.from === 'upgrade-proj-primary' && r.to === 'upgrade-proj-linked' && r.type === 'supports');
      if (!found) {
        findings.push('step5: confirmed memory relation was not returned by workbench_memory_read on NEW');
      }
    }
  }
  await server.request('POST', '/api/steward/message', { message: STEWARD_NEW_TURN_TEXT }, { timeoutMs: 60000 });
  await waitSessionIdle(server, 'steward');
}

function checkPictureCAgainstB(picB, picC, ctx, findings) {
  // Non-modified surfaces must remain identical between B and C.
  for (const name of ['settings', 'memories', 'playbooks_and_scheduler', 'hyperlink']) {
    if (!picB[name] || !picC[name]) continue;
    const sub = [];
    compareValues(picB[name], picC[name], `C.${name}`, sub);
    for (const f of sub) {
      if (!/^C\.settings\.usageTotals\./.test(f)) findings.push(f);
    }
  }
  // Unchanged threads (t2, t3) and drafts must match B.
  for (const key of ['t2', 't3']) {
    if (picB.threads?.details?.[key] && picC.threads?.details?.[key]) {
      compareValues(picB.threads.details[key], picC.threads.details[key], `C.threads.details.${key}`, findings);
    }
  }
  if (picB.threads?.drafts && picC.threads?.drafts) {
    compareValues(picB.threads.drafts, picC.threads.drafts, 'C.threads.drafts', findings);
  }
  // Continued thread t1: must keep all B messages as prefix plus the new turn.
  const bT1 = picB.threads?.details?.t1?.session;
  const cT1 = picC.threads?.details?.t1?.session;
  if (bT1 && cT1) {
    if ((cT1.turnSeq || 0) <= (bT1.turnSeq || 0)) {
      findings.push(`C.threads.t1: turnSeq did not advance (${bT1.turnSeq} -> ${cT1.turnSeq})`);
    }
    const bMsgs = bT1.messages || [];
    const cMsgs = cT1.messages || [];
    if (cMsgs.length < bMsgs.length + 2) {
      findings.push(`C.threads.t1: expected new user+assistant messages (${bMsgs.length} -> ${cMsgs.length})`);
    } else {
      compareValues(bMsgs, cMsgs.slice(0, bMsgs.length), 'C.threads.t1.prefixMessages', findings);
    }
  }
  // Steward conversation: must keep all B messages as prefix plus the new turn, and retain agreements.
  const bStew = picB.steward?.conversation?.session?.messages || [];
  const cStew = picC.steward?.conversation?.session?.messages || [];
  if (cStew.length < bStew.length + 2) {
    findings.push(`C.steward.conversation: expected new turn messages (${bStew.length} -> ${cStew.length})`);
  } else {
    compareValues(bStew, cStew.slice(0, bStew.length), 'C.steward.conversation.prefixMessages', findings);
  }
  if (picB.steward?.agreements && picC.steward?.agreements) {
    compareValues(picB.steward.agreements, picC.steward.agreements, 'C.steward.agreements', findings);
  }
}

function checkFileLists(oldFiles, newFiles, oldFilesAfter, findings) {
  const toMap = list => new Map(list.map(row => [row.path, row]));
  const oldMap = toMap(oldFiles);
  const newMap = toMap(newFiles);
  const afterMap = toMap(oldFilesAfter);

  for (const [rel, before] of oldMap) {
    const after = afterMap.get(rel);
    if (!after || after.size !== before.size || after.sha256 !== before.sha256) {
      findings.push(`old data folder changed: ${rel}`);
    }
  }
  for (const rel of afterMap.keys()) {
    if (!oldMap.has(rel)) findings.push(`old data folder gained file: ${rel}`);
  }

  for (const row of newFiles) {
    if (!oldMap.has(row.path) && (/\.corrupt$/i.test(row.path) || /(?:^|\/)quarantine/i.test(row.path))) {
      findings.push(`corrupt or quarantine file appeared in NEW data: ${row.path}`);
    }
  }

  for (const [rel, before] of oldMap) {
    if (EPHEMERAL_FILE_PATTERNS.some(re => re.test(rel))) continue;
    const present = newMap.get(rel);
    if (!present) {
      findings.push(`file missing in NEW data (no known migration): ${rel}`);
    } else if (before.size > 0 && present.size === 0) {
      findings.push(`file became empty in NEW data: ${rel}`);
    }
  }
}

function countSurfaceItems(name, pic) {
  if (!pic) return 0;
  if (name === 'settings') return (pic.status?.config?.providers?.length || 0) + (pic.globalRoles?.length || 0);
  if (name === 'threads') return pic.listedCount || 0;
  if (name === 'memories') return pic.alphaList?.length || 0;
  if (name === 'playbooks_and_scheduler') return (pic.userPlaybook ? 1 : 0) + (pic.scheduler?.tasks?.length || 0);
  if (name === 'steward') return (pic.agreements?.length || 0) + (pic.commissioned ? 1 : 0) + (pic.conversation?.session?.messages?.length || 0);
  if (name === 'hyperlink') return pic.items?.length || 0;
  return 0;
}

function printSummaryTable(rows, findings, notCovered) {
  const pad = (s, n) => String(s).padEnd(n);
  console.log('');
  console.log(`${pad('Kind', 26)} ${pad('Before', 8)} ${pad('After', 8)} Status`);
  console.log('-'.repeat(72));
  for (const row of rows) {
    console.log(`${pad(row.kind, 26)} ${pad(row.before, 8)} ${pad(row.after, 8)} ${row.status}`);
  }
  console.log('');
  console.log('Findings:');
  if (!findings.length) console.log('  (none)');
  else findings.forEach((f, i) => console.log(`  ${i + 1}. ${f}`));
  console.log('');
  console.log('Not covered:');
  if (!notCovered.length) console.log('  (none)');
  else notCovered.forEach((item, i) => console.log(`  ${i + 1}. ${item}`));
  console.log('');
  console.log(findings.length === 0 ? 'REAL UPGRADE: ALL PASS' : `REAL UPGRADE: ${findings.length} FINDINGS`);
}

function cleanWorkDir(workDir, createdWorkDir) {
  if (createdWorkDir) {
    fs.rmSync(workDir, { recursive: true, force: true });
    return;
  }
  if (!fs.existsSync(workDir)) return;
  for (const entry of fs.readdirSync(workDir)) {
    fs.rmSync(path.join(workDir, entry), { recursive: true, force: true });
  }
}

function loseOne(root, files, words) {
  const row = files.find(file => file.path.includes(words));
  if (!row) throw new Error(`--lose: no file of the old data holds "${words}" in its path`);
  fs.rmSync(path.join(root, row.path));
  console.log(`(removed from the copy on purpose: ${row.path})`);
}

async function readAllSurfaces(surfaces, server, findings, stageLabel) {
  const picture = {};
  for (const surface of surfaces) {
    try {
      picture[surface.name] = await surface.read(server);
    } catch (err) {
      findings.push(`${stageLabel} read failed for ${surface.name}: ${err.message}`);
      picture[surface.name] = null;
    }
  }
  return picture;
}

async function main() {
  let args, oldBundle, newBundle, createdWorkDir;
  try {
    args = parseArgs(process.argv.slice(2));
    oldBundle = resolveBundle(args.old, false, '--old');
    newBundle = resolveBundle(args.new, true, '--new');
    createdWorkDir = prepareWorkDir(args.work);
  } catch (err) {
    console.error(err.message);
    console.error(usageText());
    process.exit(2);
  }

  const dirs = {
    alpha: path.join(args.work, 'ws-alpha'),
    beta: path.join(args.work, 'ws-beta'),
    restricted: path.join(args.work, 'ws-restricted'),
    dataOld: path.join(args.work, 'data-old'),
    dataNew: path.join(args.work, 'data-new'),
  };
  for (const dir of [dirs.alpha, dirs.beta, dirs.restricted, dirs.dataOld]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const ownedChildren = new Set();
  const isolatedHomes = [];
  const findings = [];
  const ctx = { dirs, ids: {}, notCovered: [], fake: null, stopStreamReady: null };
  let fake = null;
  let oldServer = null;
  let newServer = null;

  try {
    fake = await startFakeProvider({ handler: createFakeHandler(ctx) });
    ctx.fake = fake;
    const surfaces = buildSurfaces(ctx);

    // Step 2 & 3: Start OLD server, seed every surface via HTTP, read Picture A, stop cleanly.
    oldServer = await startServer(oldBundle, dirs.dataOld, ownedChildren, isolatedHomes);
    for (const surface of surfaces) {
      try {
        await surface.make(oldServer);
      } catch (err) {
        findings.push(`OLD make failed for ${surface.name}: ${err.message}`);
      }
    }
    const pictureA = await readAllSurfaces(surfaces, oldServer, findings, 'Picture A');
    await stopServerGracefully(oldServer);
    oldServer = null;
    const oldFiles = snapshotFileTree(dirs.dataOld);

    // Step 4: Copy data folder, start NEW server on the copy, read Picture B, compare A vs B.
    copyDirSync(dirs.dataOld, dirs.dataNew);
    if (args.lose) loseOne(dirs.dataNew, oldFiles, args.lose);
    newServer = await startServer(newBundle, dirs.dataNew, ownedChildren, isolatedHomes);
    const pictureB = await readAllSurfaces(surfaces, newServer, findings, 'Picture B');

    const tableRows = [];
    for (const surface of surfaces) {
      const subFindings = [];
      if (pictureA[surface.name] && pictureB[surface.name]) {
        compareValues(pictureA[surface.name], pictureB[surface.name], surface.name, subFindings);
      } else {
        subFindings.push(`${surface.name}: missing snapshot in A or B`);
      }
      findings.push(...subFindings);
      tableRows.push({
        kind: surface.name,
        before: countSurfaceItems(surface.name, pictureA[surface.name]),
        after: countSurfaceItems(surface.name, pictureB[surface.name]),
        status: subFindings.length === 0 ? 'ok' : `${subFindings.length} diff(s): ${subFindings[0].slice(0, 60)}`,
      });
    }
    checkExtraInvariantsAB(pictureA, pictureB, dirs.dataOld, dirs.dataNew, findings);

    // Step 5: Continue in NEW version, restart NEW server, read Picture C.
    const step5Before = findings.length;
    await runStep5Continue(newServer, ctx, findings).catch(err => findings.push(`step5: going on with the old thread failed: ${err.message}`));
    await stopServerGracefully(newServer);
    newServer = null;
    newServer = await startServer(newBundle, dirs.dataNew, ownedChildren, isolatedHomes);
    const pictureC = await readAllSurfaces(surfaces, newServer, findings, 'Picture C');
    checkPictureCAgainstB(pictureB, pictureC, ctx, findings);
    await stopServerGracefully(newServer);
    newServer = null;
    const step5Diffs = findings.length - step5Before;
    tableRows.push({
      kind: 'continue-and-restart',
      before: countSurfaceItems('threads', pictureB.threads),
      after: countSurfaceItems('threads', pictureC.threads),
      status: step5Diffs === 0 ? 'ok' : `${step5Diffs} finding(s)`,
    });

    // Step 6: Verify files on disk and immutability of data-old.
    const newFiles = snapshotFileTree(dirs.dataNew);
    const oldFilesAfter = snapshotFileTree(dirs.dataOld);
    const fileBefore = findings.length;
    checkFileLists(oldFiles, newFiles, oldFilesAfter, findings);
    const fileDiffs = findings.length - fileBefore;
    tableRows.push({
      kind: 'files',
      before: oldFiles.length,
      after: newFiles.length,
      status: fileDiffs === 0 ? 'ok' : `${fileDiffs} finding(s)`,
    });

    // Step 7: Write artifacts into --work and print report.
    fs.writeFileSync(path.join(args.work, 'picture-a.json'), JSON.stringify(pictureA, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'picture-b.json'), JSON.stringify(pictureB, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'picture-c.json'), JSON.stringify(pictureC, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'files-old.json'), JSON.stringify(oldFiles, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'files-new.json'), JSON.stringify(newFiles, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'files-old-after.json'), JSON.stringify(oldFilesAfter, null, 2) + '\n');
    fs.writeFileSync(path.join(args.work, 'report.json'), JSON.stringify({ tableRows, findings, notCovered: ctx.notCovered }, null, 2) + '\n');

    printSummaryTable(tableRows, findings, ctx.notCovered);
    process.exitCode = (findings.length === 0) === !args.lose ? 0 : 1;
  } catch (err) {
    console.error('REAL UPGRADE ERROR:', err && err.stack ? err.stack : String(err));
    console.log('REAL UPGRADE: 1 FINDINGS');
    process.exitCode = 1;
  } finally {
    for (const child of [...ownedChildren]) {
      killOwnTree(child);
    }
    if (fake) {
      await fake.close().catch(() => {});
    }
    await sleep(250);
    for (const homeDir of isolatedHomes) {
      try { fs.rmSync(homeDir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
    if (!args.keep) {
      try { cleanWorkDir(args.work, createdWorkDir); } catch { /* best effort */ }
    }
  }
}

main();
