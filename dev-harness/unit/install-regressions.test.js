'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const os = require('node:os');
const { killOwnTree } = require('../lib/kill-own-tree');
const { bracedBlock, constBlock, functionBlock, sliceBlock } = require('../lib/source-slice');
const read = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench', name), 'utf8');
const windows = { skip: process.platform === 'win32' ? false : 'the update script needs Windows PowerShell' };
const PS1 = path.resolve(__dirname, '../../ruyi-workbench/tools/Manage-Overlay.ps1');

test('M1 waiting past a minute leaves the finished handshake pending', () => {
  const stop = bracedBlock(read('desktop/DesktopLifetimeHost.cs'), 'public async Task<bool> StopAsync()');
  assert.ok(stop.includes('TryComplete()'));
  const critical = bracedBlock(stop, 'lock (sync)');
  assert.ok(critical.includes('!uncertain') && critical.includes('pending = stopped.Task'), 'pipe loss cannot slip between the check and waiter registration');
  assert.ok(!stop.includes('Failed("stop-timeout")'), 'timeout permanently sets uncertain');
  assert.ok(read('desktop/RuyiDesktop.cs').includes('AskForceClose(stopping)'));
});

test('M2 a late check cannot approve a different selection', async () => {
  const controls = {}, calls = [];
  let selected = 'A.zip', finish;
  const api = (url, options) => {
    if (url.endsWith('pick-file')) return { ok: true, path: selected };
    if (url.endsWith('precheck')) return new Promise(resolve => { finish = resolve; });
    calls.push(JSON.parse(options.body));
    return { idempotent: true };
  };
  const ui = sliceBlock(read('app/public/js/settings-operations.js'), 'let overlayZipPath', 'async function overlayRollback');
  const ops = Function('api', '$', 't', 'toast', 'el', ui + 'return {overlayPickZip,overlayPrecheck,overlayApply}')(
    api, id => controls[id] ||= { style: {}, replaceChildren() {} }, k => k, () => {}, () => ({}));
  await ops.overlayPickZip();
  const pending = ops.overlayPrecheck();
  selected = 'B.zip';
  await ops.overlayPickZip();
  finish({ ok: true, zipSha256: 'a'.repeat(64) });
  await pending;
  assert.equal(controls.ovApplyBtn.disabled, true, 'A enabled B');
  const next = ops.overlayPrecheck();
  finish({ ok: true, zipSha256: 'b'.repeat(64) });
  await next;
  await Promise.all([ops.overlayApply(), ops.overlayApply()]);
  assert.deepEqual(calls, [{ zipPath: selected, zipSha256: 'b'.repeat(64), force: false }]);
});

test('M2 changed or missing digest refuses apply before extraction', async () => {
  const src = read('app/src/13c-overlay-routes.js');
  for (const zipSha256 of [undefined, 'a'.repeat(64)]) {
    const body = { zipPath: path.resolve('test.zip'), zipSha256, force: true };
    const context = {
      path, fs: { existsSync: () => true }, fsp: { mkdir() {}, copyFile() {}, rm: async () => {} },
      crypto: require('node:crypto'), readJsonBody: () => body, send: (_, r) => r, apiFailure: (code, p, m, status) => status,
      overlayToolMissing: () => null, dataRoot: () => '.', overlayZipSha256: () => 'b'.repeat(64),
      extractOverlayZip() { assert.fail('unapproved archive extracted'); },
    };
    const fn = require('node:vm').runInNewContext(src + ';Object.assign(globalThis, mocks);handleOverlayApiRoutes', { mocks: context });
    assert.equal(await fn({ method: 'POST' }, {}, '/api/overlay/apply'), 409);
  }
});

test('M4 drafts, replacements and clears survive 8765 -> 8766 -> 8765', async () => {
  const { createComposerDrafts } = await import('../../ruyi-workbench/app/public/js/composer-drafts.js');
  const a = new Map(), b = new Map();
  let book = {}, root = 'first', offline = false, beforeRead;
  const api = async (_, { body }) => {
    const { changes } = JSON.parse(body);
    if (changes && offline) throw Error('offline');
    Object.assign(book, changes);
    const entries = structuredClone(book);
    if (!changes) beforeRead?.();
    return { ok: true, root, entries };
  };
  async function open(port) {
    const storage = { getItem: k => port.get(k), setItem: (k,v) => port.set(k,v), removeItem: k => port.delete(k) };
    const input = Object.assign(new EventTarget(), { value: '' });
    const documentRef = new EventTarget();
    const drafts = createComposerDrafts({ storage, input, currentId: () => 'T', documentRef, pause: 0 });
    await drafts.restore?.(api);
    input.value = storage.getItem('wcw.draft') || '';
    drafts.show();
    return { input, drafts, documentRef, type(text) { input.value = text; input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('blur')); } };
  }
  const first = await open(a);
  first.type('one');
  first.drafts.write('U', 'other');
  const fallback = await open(b);
  assert.equal(fallback.input.value, 'one');
  assert.equal(fallback.drafts.draftOf('U'), 'other');
  fallback.type('two');
  const again = await open(a);
  assert.equal(again.input.value, 'two');
  assert.equal(a.get('wcw.draft'), 'two');
  again.type('');
  assert.equal((await open(b)).input.value, '');
  again.type('sent');
  again.drafts.fly('T', again.drafts.sending('T', again.drafts.snapshot('T')), 1);
  assert.equal(book['@box'].text, '', 'cleared words survive until the next timer');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal((await open(b)).input.value, '', 'sent words returned');
  again.type('before');
  offline = true;
  again.type('offline edit');
  offline = false;
  assert.equal((await open(a)).input.value, 'offline edit', 'local edit lost');
  a.set('wcw.draft', 'local edit');
  a.set('wcw.drafts', JSON.stringify({ T: 'local edit', U: 'other' }));
  assert.equal((await open(a)).input.value, 'local edit');
  beforeRead = () => again.type('another window');
  const concurrent = await open(a);
  beforeRead = null;
  assert.equal(concurrent.input.value, 'another window', 'a late read replaced newer typing');
  concurrent.documentRef.dispatchEvent(Object.assign(new Event('ruyi:thread-gone'), { detail: { id: 'T' } }));
  assert.equal((await open(b)).input.value, '', 'a deleted thread left its words in the box');
  root = 'second'; book = {};
  assert.equal((await open(a)).drafts.draftOf('U'), '');
  again.type('old window');
  assert.equal((await open(a)).input.value, '', 'a stale window imported words into a different folder');
});

test('M5 verification failure publishes nothing, keeps backups and fails the CLI', () => {
  const apply = sliceBlock(read('tools/Manage-Overlay.ps1'), 'function Do-Apply', 'function Do-Rollback');
  const verified = sliceBlock(apply, 'if ($applyOk) {', '$resultLabel =');
  assert.ok(apply.indexOf('$vr = Get-VerifyResult') < apply.indexOf('appliedAt ='), 'marker published before verification');
  for (const action of ['$script:manifestPath', 'appliedAt =', 'Select-Object -Skip 5']) assert.ok(verified.includes(action), action);
  assert.match(apply, /elseif \(\$applyResult\.verify\) \{ Fail/);
  assert.match(apply, /\$applyResult\.verify -and -not \$applyResult\.ok\)\) \{ exit 1 \}/, 'JSON CLI reports success on verify failure');
});

const vm = require('node:vm');
const factory = (src, names, mocks) => vm.runInNewContext(names.map(name => functionBlock(src, name)).join('\n') + '\n({' + names.join(',') + '})', mocks);
test('S1 component discovery, health and unload bypass a loopback proxy', async () => {
  const calls = [];
  const ops = factory(read('app/src/04f-toolbox-services.js'), ['toolboxAsk', 'toolboxHealthForProvider', 'toolboxUnloadForProvider'], {
    URL, AbortSignal, TOOLBOX_PROBE_TIMEOUT_MS: 1500, safeJsonParse: JSON.parse, logEvent() {},
    toolboxServices: new Map([['demo', { state: 'running', port: 9999, component: { service: { health: '/health', unload: '/bye' } } }]]),
    fetch: async () => ({ ok: false, status: 403, text: () => '{}' }),
    toolboxSend: async (url, opts) => {
      calls.push([url.href, opts.method, !!opts.signal]);
      return { ok: true, text: () => JSON.stringify({ component: 'demo', unloaded: true }) };
    },
  });
  assert.equal(await ops.toolboxAsk(9999, '/health', 'demo'), 'ours');
  assert.equal((await ops.toolboxHealthForProvider('toolbox-demo')).body.component, 'demo');
  assert.equal((await ops.toolboxUnloadForProvider('toolbox-demo')).unloaded, true);
  const health = ['http://127.0.0.1:9999/health', 'GET', true];
  assert.deepEqual(calls, [health, health, ['http://127.0.0.1:9999/bye', 'POST', true]]);
});

const router = read('app/src/13-http-router.js'), config = read('app/src/01-config.js');
test('S4 port zero publishes the OS port', async () => {
  const server = new (require('node:events').EventEmitter)();
  server.listen = () => server.emit('listening');
  server.address = () => ({ port: 51432 });
  const { listenWithFallback } = factory(router, ['listenOnce', 'listenWithFallback'], {});
  assert.equal(await listenWithFallback(server, 0, '127.0.0.1'), 51432);
});
test('S4 the advertised loopback URL parses and passes the host gate', () => {
  const RUNTIME = { port: 8765 };
  const code = sliceBlock(router, 'finishBootCliPathProbes(); // No await', '// Port+token handshake', { inclusive: true });
  const ops = factory(config + router + '\nfunction published(host, port) { ' + sliceBlock(code, 'const url = ', '// Port+token handshake') + ' return url; }',
    ['isLoopbackAddress','isLoopbackBindHost','resolveBindHost','hostAllowed','published', 'listenerUrl'], { RUNTIME, URL });
  for (const host of ['::1', '[::1]', '127.0.0.2']) {
    RUNTIME.host = ops.resolveBindHost({ host });
    const url = new URL(ops.published(RUNTIME.host, RUNTIME.port));
    assert.ok(ops.hostAllowed({ headers: { host: url.host } }), host);
    assert.equal(ops.hostAllowed({ headers: { host: 'unknown.example:8765' } }), false);
  }
});

test('S2 serve --open reopens a verified owner and refuses an unverified one', async () => {
  const opened = [], notices = [];
  const conflict = Object.assign(Error('same folder already in use'), { code: 'DATA_ROOT_IN_USE', held: { root: 'here' } });
  let known = true;
  const { serveFromCommandLine } = factory(read('app/src/14-main.js'), ['serveFromCommandLine'], {
    DesktopLifetimeHooks: { connect() {} }, DataBackupHooks: {}, dataRoot: () => 'here',
    startWorkbenchServe() { throw conflict; },
    ServerOwnership: { currentListener: () => known ? { host: '127.0.0.1', port: 8766 } : null },
    isLoopbackBindHost: h => h === '127.0.0.1', listenerUrl: (h,p) => 'http://' + h + ':' + p + '/',
    spawnDetachedChecked: async (_, args) => { opened.push(args.at(-1)); return { ok: true }; },
    notifyLaunchConflict: () => notices.push(true),
  });
  await serveFromCommandLine({ open: true });
  await assert.rejects(serveFromCommandLine({}), /already in use/);
  known = false;
  await assert.rejects(serveFromCommandLine({ open: true }), /already in use/);
  assert.deepEqual(opened, ['http://127.0.0.1:8766/']);
  assert.equal(notices.length, 1);
});

test('S3 restricted PowerShell uses built-in paths and checksums and identifies policy failures', async () => {
  let command;
  const { extractOverlayZip } = factory(read('app/src/13c-overlay-routes.js'), ['extractOverlayZip'], {
    Buffer, fsp: { mkdir() {} }, programToStart: x => x, decodeConsoleText: String,
    cp: { execFile(_, args, opts, done) {
      command = Buffer.from(args.at(-1), 'base64').toString('utf16le');
      done(null, 'ERR:overlay.restricted');
    } },
  });
  const result = await extractOverlayZip('a.zip', 'tmp');
  assert.ok(!command.includes('[IO.Path]::Combine'), 'restricted Path.Combine');
  assert.match(command, /LanguageMode/);
  assert.equal(result.error, 'overlay.restricted');
  const hash = sliceBlock(read('tools/Manage-Overlay.ps1'), 'function Get-Sha256Hex', 'function Get-VerifyResult');
  assert.match(hash, /LanguageMode/);
  assert.match(hash, /Get-FileHash -LiteralPath/);
});

test('M4 durable store merges per thread, rejects another root and ignores a late write', async () => {
  const domain = read('app/src/13d-core-domain-routes.js');
  let disk;
  const restart = () => vm.runInNewContext([
    constBlock(config, 'RESERVED_SESSION_FILE_IDS'), functionBlock(config, 'safeSessionId'),
    constBlock(config, 'DurableJsonStore'), functionBlock(read('app/src/00-boot.js'), 'runKeyedChain'),
    functionBlock(read('app/src/02-session-store.js'), 'threadWork'), constBlock(domain, 'composerDraftChains'), constBlock(domain, 'composerDraftStore'),
    functionBlock(domain, 'composerDrafts'), 'composerDrafts',
  ].join('\n'), {
    path, crypto: require('node:crypto'), dataRoot: () => 'fixture', fs: {},
    fsp: { mkdir() {}, readFile: async () => { if (!disk) throw Object.assign(Error(), { code: 'ENOENT' }); return disk; } },
    atomicWriteJson: async (_, value) => { disk = JSON.stringify(value); },
  });
  const save = restart(), { root } = await save({});
  const change = (id, at, text) => save({ root, changes: { [id]: { at, text } } });
  await Promise.all([change('T', 1, 'old'), change('U', 2, 'keep'), change('T', 4, ''), change('T', 3, 'late')]);
  assert.equal((await save({ root: 'elsewhere', changes: { U: { at: 5, text: 'wrong' } } })).ok, false);
  await change('_invalid', 6, 'wrong');
  const work = { ref:'rlink:'+'f'.repeat(32)+':1', number:3, version:1, name:'Wave' };
  await save({ root, changes: { A:{ at:7, text:'same', work }, B:{ at:7, text:'same', work:null } } });
  const { entries } = await restart()({});
  assert.deepEqual([entries.A.work.ref, entries.B.work],[work.ref,null]);
  assert.equal(entries._invalid, undefined);
  assert.deepEqual([entries.T.text, entries.U.text], ['', 'keep']);
});

test('S2 the live lock and the current runtime record must name the same owner', async () => {
  const source = read('app/src/01g-server-ownership.js');
  let word = 'holds:42:0123456789ab:127.0.0.1:8766';
  const { currentListener } = factory(source, ['currentListener'], {
    pathModule: path, canonicalRoot: async root => root, word: async () => word,
    fsModule: { promises: { readFile: async () => JSON.stringify({ pid: 42, overlayId: '0123456789ab', port: 8766, host: '127.0.0.1' }) } },
  });
  const ask = root => currentListener({ root: 'here', endpoint: 'pipe' }, root);
  assert.equal((await ask('here')).port, 8766);
  assert.equal(await ask('other'), null);
  for (word of ['holds', 'closing', 'holds:42:999999999999:127.0.0.1:8766']) assert.equal(await ask('here'), null);
});

test('an old version that holds the overlay lock can still go to the recycle bin', async () => {
  const center = read('app/src/13u-migration-center.js'), guard = read('app/src/03-bridge-guard.js');
  const top = ['app', 'tools', 'package.json', 'update-manifest.json', '.overlay-applied.json', '.overlay-audit.jsonl', '.overlay.lock', '.overlay-pending-20261016-123456789'];
  const { migrationForeignInPackage } = factory(center, ['migrationForeignInPackage'], {
    path, fs: { existsSync: () => false }, fsp: { realpath: async at => at, readdir: async () => top },
    samePathKey: value => String(value).toLowerCase(), migrationPathInside: () => false, listSessions: async () => [],
    paths: { data: '/data' }, componentWorkRoot: () => '/components', toolboxComponentsDir: () => '/toolbox/components',
    PROGRAM_FOLDERS: vm.runInNewContext(constBlock(guard, 'PROGRAM_FOLDERS') + ';PROGRAM_FOLDERS'),
    MIGRATION_PACKAGE_FILES: vm.runInNewContext(constBlock(center, 'MIGRATION_PACKAGE_FILES') + ';MIGRATION_PACKAGE_FILES'),
  });
  assert.equal(await migrationForeignInPackage('/Ruyi-3.4.0', {}), null, 'the lock and the half backup of an overlay run are nothing the person put there');
  top.push('notes.txt');
  const refused = await migrationForeignInPackage('/Ruyi-3.4.0', {});
  assert.deepEqual([refused.error, refused.status, refused.params.names], ['unknown-entries', 409, 'notes.txt']);
});

test('an overlay run leaves neither its lock nor a half backup in the program folder', () => {
  const ps1 = read('tools/Manage-Overlay.ps1');
  const locked = sliceBlock(ps1, 'try { $lock = [IO.File]::Open', 'switch ($Action)');
  assert.ok(locked.includes('$lock.Dispose()') && locked.indexOf("Remove-Item -LiteralPath (Join-Path $t '.overlay.lock')") > locked.indexOf('$lock.Dispose()'),
    'the lock file stayed behind at the top of the program folder');
  const apply = sliceBlock(ps1, 'function Do-Apply', 'function Do-Rollback');
  const failed = sliceBlock(apply, '} catch {', "Write-Audit $t @{ action='apply'; version=$m.version; result='failed'");
  assert.ok(failed.includes('Remove-Item -LiteralPath (Join-Path $t ".overlay-pending-$ts")'), 'an interrupted backup stayed at the top of the program folder');
  assert.ok(locked.includes('Remove-StalePending $t') && locked.indexOf('Remove-StalePending $t') < locked.indexOf("if ($Action -eq 'apply')"),
    'a half backup a killed run left behind (timeout, closed window) stays at the top of the program folder');
  assert.ok(functionBlock(ps1, 'Remove-StalePending').includes("'.overlay-pending-*'"), 'the stale half backup is looked for under its own name');
});

test('unsent words in the data folder stay out of the tools of the model', () => {
  const guard = read('app/src/03-bridge-guard.js'), tools = read('app/src/11-native-tools.js');
  const data = path.resolve('ruyi-drafts-fixture', 'data'), alias = data + '-old';
  const context = vm.createContext({ path, dataRoot: () => data, dataRootAliases: () => [alias], _dataRootReal: data });
  vm.runInContext([functionBlock(guard, 'pathWithinRoot'), functionBlock(guard, 'isSensitiveDataPath'), constBlock(guard, 'WRITE_PROTECTED_DATA_DIRS'),
    constBlock(guard, 'WRITE_PROTECTED_DATA_FILES'), functionBlock(guard, 'isWriteProtectedDataPath'), functionBlock(tools, 'sensitiveGlobsForRg')].join('\n'), context);
  for (const base of [data, alias]) for (const name of ['composer-drafts.json', 'composer-drafts.json.corrupt', 'composer-drafts.json.4321.a1b2c3d4.tmp', 'composer-drafts.json::$DATA']) {
    const file = path.join(base, name);
    assert.equal(context.isSensitiveDataPath(file), true, file);
    assert.equal(context.isWriteProtectedDataPath(file), true, file);
  }
  assert.equal(context.isSensitiveDataPath(path.join(data, 'uploads', 'composer-drafts.json')), false, 'uploads stay readable; only the drafts of the folder itself are private');
  const globs = context.sensitiveGlobsForRg(path.dirname(data));
  assert.ok(globs.includes('!/data/composer-drafts.json'), 'rg would search the unsent words');
  assert.ok(globs.includes('!/data/composer-drafts.json*'), 'rg would search the copies a damaged file or a torn write leaves');
});

test('a busy program folder keeps the checked archive ready to press again', async () => {
  const net = await import('data:text/javascript;base64,' + fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/net.js')).toString('base64'));
  const refusal = code => Object.assign(new Error(JSON.stringify({ ok: false, error: { code, params: {}, message: 'from the server' } })), { status: 409 });
  const controls = {}, sent = [];
  let refuse = 'overlay.locked';
  const api = (url, options) => {
    if (url.endsWith('pick-file')) return { ok: true, path: 'C:/updates/overlay.zip' };
    if (url.endsWith('precheck')) return { ok: true, zipSha256: 'c'.repeat(64) };
    sent.push(JSON.parse(options.body));
    if (refuse) throw refusal(refuse);
    return { idempotent: true };
  };
  const ui = sliceBlock(read('app/public/js/settings-operations.js'), 'let overlayZipPath', 'async function overlayRollback');
  const ops = Function('api', '$', 't', 'toast', 'el', 'apiErrorInfo', 'apiErrText', ui + 'return {overlayPickZip,overlayPrecheck,overlayApply}')(
    api, id => controls[id] ||= { style: {}, replaceChildren() {} }, k => k, () => {}, () => ({}), net.apiErrorInfo, net.apiErrText);
  await ops.overlayPickZip();
  await ops.overlayPrecheck();
  assert.equal(controls.ovApplyBtn.disabled, false);
  await ops.overlayApply();
  assert.equal(controls.ovApplyBtn.disabled, false, 'a busy folder left the Apply button dead');
  refuse = '';
  await ops.overlayApply();
  assert.deepEqual(sent[1], sent[0], 'the second press asks again with the archive that was checked');
  refuse = 'overlay.zip_changed';
  await ops.overlayApply();
  assert.equal(sent.length, 3);
  assert.equal(controls.ovApplyBtn.disabled, true, 'another archive needs another check');
});

test('a busy composer-draft store is not written over with one batch', async () => {
  const domain = read('app/src/13d-core-domain-routes.js');
  const root = crypto.createHash('sha256').update('fixture').digest('hex');
  const damaged = [];
  let disk = JSON.stringify({ schema: 1, entries: { U: { at: 2, text: 'other thread' } } }), busy = false;
  const restart = () => vm.runInNewContext([
    constBlock(config, 'RESERVED_SESSION_FILE_IDS'), functionBlock(config, 'safeSessionId'),
    constBlock(config, 'DurableJsonStore'), functionBlock(read('app/src/00-boot.js'), 'runKeyedChain'),
    functionBlock(read('app/src/02-session-store.js'), 'threadWork'), constBlock(domain, 'composerDraftChains'), constBlock(domain, 'composerDraftStore'),
    functionBlock(domain, 'composerDrafts'), 'composerDrafts',
  ].join('\n'), {
    path, crypto: require('node:crypto'), dataRoot: () => 'fixture', fs: {},
    fsp: { mkdir() {}, readFile: async () => { if (busy) throw Object.assign(Error('resource busy'), { code: 'EBUSY' }); return disk; } },
    atomicWriteJson: async (_, value) => { disk = JSON.stringify(value); },
    keepDamagedCopy: async file => { damaged.push(file); return file + '.corrupt'; },
  });
  const save = restart();
  busy = true;
  await assert.rejects(() => save({ root, changes: { T: { at: 5, text: 'new' } } }), /resource busy/);
  assert.deepEqual(JSON.parse(disk).entries, { U: { at: 2, text: 'other thread' } }, 'the other thread kept its words');
  busy = false;
  await save({ root, changes: { T: { at: 5, text: 'new' } } });
  assert.deepEqual(Object.keys(JSON.parse(disk).entries).sort(), ['T', 'U'], 'the next save carries both threads');
  disk = '{';
  await restart()({ root, changes: { T: { at: 7, text: 'newer' } } });
  assert.deepEqual(damaged, [path.join('fixture', 'composer-drafts.json')], 'a damaged file is copied aside before it is written again');
  assert.deepEqual(JSON.parse(disk).entries, { T: { at: 7, text: 'newer' } });
});

test('rollback opens the backup before deleting or unmarking anything, and names what fails', () => {
  const rollback = sliceBlock(read('tools/Manage-Overlay.ps1'), 'function Do-Rollback', 'function Do-List');
  const open = rollback.indexOf('[IO.File]::OpenRead($file.FullName)');
  const restore = rollback.indexOf('Copy-OverlayFile $_.FullName $dst');
  const unmark = rollback.indexOf('Remove-Item -LiteralPath $marker');
  const remove = rollback.indexOf('Remove-Item -LiteralPath $apDst -Force -ErrorAction Stop');
  assert.ok(open > 0 && restore > 0 && unmark > 0 && remove > 0, JSON.stringify({ open, restore, unmark, remove }));
  assert.ok(open < restore && restore < remove && restore < unmark, 'the marker is not removed and no added file is deleted before the backup was opened and restored');
  for (const named of ['[cannot be opened]', '[cannot be restored]', '[cannot be deleted]', "result='failed'"]) assert.ok(rollback.includes(named), named);
});

function overlayRun(action, overlayRoot, target, extra = []) {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Action', action, '-Json'];
  if (overlayRoot) args.push('-OverlayRoot', overlayRoot);
  if (target) args.push('-Target', target);
  args.push(...extra);
  const r = cp.spawnSync('powershell', args, { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  const out = String(r.stdout || '').trim(), start = out.indexOf('{'), end = out.lastIndexOf('}');
  let json = null;
  if (start >= 0 && end > start) { try { json = JSON.parse(out.slice(start, end + 1)); } catch { /* not one object */ } }
  return { json, code: r.status, out, err: String(r.stderr || '') };
}
function overlayPackage(dir, version, files) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'payload'), { recursive: true });
  const rows = Object.entries(files).map(([rel, text]) => {
    const at = path.join(dir, 'payload', rel);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
    return { path: rel, sha256: crypto.createHash('sha256').update(text).digest('hex'), bytes: Buffer.byteLength(text) };
  });
  fs.writeFileSync(path.join(dir, 'payload', 'update-manifest.json'), JSON.stringify({ version, overlay: 'rollback-order', minHostVersion: '1.0.0', fileCount: rows.length, files: rows }));
  return dir;
}
// Another program keeps the file open: 'Read' still allows us to open it again, 'None' does not.
function holdOpen(file, share) {
  const script = "$f = [IO.File]::Open('" + file.replaceAll("'", "''") + "', 'Open', 'Read', '" + share + "'); [Console]::Out.WriteLine('held'); [Console]::Out.Flush(); Start-Sleep -Seconds 120";
  const child = cp.spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const release = () => new Promise(done => { child.once('exit', done); killOwnTree(child); setTimeout(done, 5000); });
    child.stdout.on('data', part => { out += part; if (out.includes('held')) resolve({ release }); });
    child.once('error', reject);
    child.once('exit', code => { if (!out.includes('held')) reject(Error('the file holder ended early (' + code + ')')); });
  });
}
function rollbackFixture(scratch, name, version) {
  const target = path.join(scratch, 'Ruyi ' + name), pkg = overlayPackage(path.join(scratch, 'pkg-' + name), version, { 'app/public/hello.txt': 'after', 'app/public/helper.txt': 'helper' });
  fs.mkdirSync(path.join(target, 'app', 'public'), { recursive: true });
  fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ version: '1.0.0' }));
  const hello = path.join(target, 'app', 'public', 'hello.txt'), added = path.join(target, 'app', 'public', 'helper.txt'), marker = path.join(target, '.overlay-applied.json');
  fs.writeFileSync(hello, 'before');
  const applied = overlayRun('apply', pkg, target);
  assert.equal(applied.json?.ok, true, 'the test overlay applied: ' + JSON.stringify(applied));
  return { target, pkg, hello, added, marker, version };
}
const markerVersion = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).version;

test('rollback restores first, names a locked added file and leaves the marker for another try', windows, async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rollback-order-'));
  try {
    const { target, hello, added, marker, version } = rollbackFixture(scratch, 'one', '1.0.0-patch.1');
    assert.deepEqual([fs.readFileSync(hello, 'utf8'), fs.readFileSync(added, 'utf8')], ['after', 'helper']);
    // A half backup of a killed run is tidied up while the rollback holds the lock.
    const stale = path.join(target, '.overlay-pending-20200101-000000000');
    fs.mkdirSync(stale); fs.writeFileSync(path.join(stale, 'half.txt'), 'half');
    const held = await holdOpen(added, 'Read');
    try {
      const stopped = overlayRun('rollback', null, target, ['-Force']);
      assert.equal(stopped.code, 1, JSON.stringify(stopped));
      assert.equal(stopped.json?.ok, false, 'the rollback says it could not finish');
      assert.match(String(stopped.json?.error || ''), /app[\\/]public[\\/]helper\.txt \[cannot be deleted\]/);
      assert.equal(fs.readFileSync(hello, 'utf8'), 'before', 'the saved files were restored first');
      assert.equal(fs.existsSync(added), true);
      assert.equal(markerVersion(marker), version, 'the marker still says what is installed');
      assert.equal(fs.existsSync(stale), false, 'the stale half backup is gone');
      const audit = overlayRun('audit', null, target);
      assert.ok(audit.json?.entries?.some(row => row.action === 'rollback' && row.result === 'failed' && /helper\.txt/.test(row.error)), JSON.stringify(audit.json));
    } finally { await held.release(); }
    const again = overlayRun('rollback', null, target, ['-Force']);
    assert.equal(again.json?.ok, true, JSON.stringify(again));
    assert.deepEqual([fs.readFileSync(hello, 'utf8'), fs.existsSync(added), fs.existsSync(marker)], ['before', false, false], 'a second rollback goes on from there');
  } finally { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
});

test('rollback deletes and unmarks nothing while a saved file cannot be opened', windows, async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rollback-open-'));
  try {
    const { target, hello, added, marker, version } = rollbackFixture(scratch, 'two', '1.0.0-patch.2');
    const backup = path.join(target, '.overlay-backups', fs.readdirSync(path.join(target, '.overlay-backups'))[0]);
    const held = await holdOpen(path.join(backup, 'app', 'public', 'hello.txt'), 'None');
    try {
      const stopped = overlayRun('rollback', null, target, ['-Force']);
      assert.equal(stopped.code, 1, JSON.stringify(stopped));
      assert.equal(stopped.json?.ok, false, JSON.stringify(stopped));
      assert.match(String(stopped.json?.error || ''), /app[\\/]public[\\/]hello\.txt \[cannot be opened\]/, 'the file that could not be opened is named');
      assert.equal(fs.readFileSync(hello, 'utf8'), 'after', 'nothing was restored before the backup could be opened');
      assert.equal(fs.existsSync(added), true, 'nothing was deleted before the backup could be opened');
      assert.equal(markerVersion(marker), version, 'the marker was not removed');
    } finally { await held.release(); }
    const again = overlayRun('rollback', null, target, ['-Force']);
    assert.equal(again.json?.ok, true, JSON.stringify(again));
    assert.deepEqual([fs.readFileSync(hello, 'utf8'), fs.existsSync(added), fs.existsSync(marker)], ['before', false, false]);
  } finally { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
});
