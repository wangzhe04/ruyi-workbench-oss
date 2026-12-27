'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { bracedBlock, constBlock, functionBlock, sliceBlock } = require('../lib/source-slice');
const read = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench', name), 'utf8');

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
  again.input.dispatchEvent(new Event('ruyi:composer-sent'));
  again.input.value = '';
  a.delete('wcw.draft');
  again.drafts.fly('T', 'sent', 1);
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
    constBlock(domain, 'composerDraftChains'), constBlock(domain, 'composerDraftStore'),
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
  const { entries } = await restart()({});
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
