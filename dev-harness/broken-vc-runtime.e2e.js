'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: a computer without the Microsoft Visual C++ runtime (plans 162 机3 and 163). It cannot be taken away here, but Windows looks beside
// onnxruntime.dll first and takes a file of that name whatever is in it: five broken files there are as good as none.
//   V  The real onnxruntime.dll: it loads; with any one of the five broken it does not, and VcRuntime names exactly that one.
//   S  A real service with the real model: it says that the runtime is missing and which files, and a search for words goes on. The worker
//      refuses the strange files before it loads the library, so its end is the same and its code is not. Without them it is ready.
// Needs the pinned model on this computer: RUYI_TEST_GEMMA2_ROOT = folder of its asset-lock.json. Without it: SKIP. Nothing there is changed.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process'), { createHash } = require('node:crypto');
const { createRunner } = require('./lib/harness'), { openLab } = require('./lib/one-folder-lab');
const t = createRunner('BROKEN VC RUNTIME'), { ok } = t, assets = process.env.RUYI_TEST_GEMMA2_ROOT, short = value => JSON.stringify(value ?? null).slice(0, 300);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  if (process.platform !== 'win32' || !assets) { console.log('SKIP BROKEN VC RUNTIME: Windows and RUYI_TEST_GEMMA2_ROOT'); return; }
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'ruyi-vc-')), runtime = path.join(root, 'runtime'), profile = path.join(root, 'profile'), base = path.join(root, 'base');
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(assets, 'asset-lock.json'), 'utf8')), from = lock.runtimeRoot; await fs.promises.cp(from, runtime, { recursive: true });
    const { VcRuntime } = require('./lib/server-internals').loadServerInternals(['VcRuntime']), beside = path.join(runtime, 'node_modules/onnxruntime-node/bin/napi-v6/win32/x64');
    const load = () => cp.spawnSync(process.execPath, ['-e', "require('onnxruntime-node'); console.log('loaded')"], { cwd: runtime, encoding: 'utf8', windowsHide: true });
    const broken = (names, work) => { for (const name of names) fs.writeFileSync(path.join(beside, name), 'not a library'); try { return work(); } finally { for (const name of names) fs.rmSync(path.join(beside, name)); } };
    const whole = load(); ok(whole.stdout.trim() === 'loaded' && !VcRuntime.missing(beside).length, 'V the library loads here and nothing is missing: ' + short(whole.stderr));
    for (const name of VcRuntime.FILES) broken([name], () => { const got = load(); ok(/ERR_DLOPEN_FAILED/.test(got.stderr) && VcRuntime.missing(beside).join() === name, `V with a broken ${name} it does not, and that one is named: ` + short(got.stderr.split('\n').find(line => /Error/.test(line)))); });

    Object.assign(lock, { runtimeRoot: runtime, licenseBindings: lock.licenseBindings.map(row => ({ ...row, file: row.file.startsWith(from) ? path.join(runtime, path.relative(from, row.file)) : row.file })) });
    fs.mkdirSync(base); fs.writeFileSync(path.join(base, 'asset-lock.json'), JSON.stringify(lock));
    const { lockSha256 } = await require('../ruyi-workbench/tools/refreeze-gemma2-profile.cjs').prepare(base, sha(fs.readFileSync(path.join(base, 'asset-lock.json'))), profile);
    const service = async (settled, look) => {
      const lab = await openLab({ config: { semanticRetrievalV1: true }, env: { RUYI_DISABLE_SEMANTIC: '0', RUYI_SEMANTIC_BACKEND: 'gemma2', RUYI_SEMANTIC_GEMMA2_ROOT: profile, RUYI_SEMANTIC_GEMMA2_LOCK_SHA256: lockSha256 } });
      try { const of = async () => (await lab.api('/api/status')).semanticRuntime; await lab.until('the model has settled', async () => settled.includes((await of())?.state)).catch(() => {}); await look(lab, await of()); } finally { await lab.close(); }
    };
    for (const name of VcRuntime.FILES) fs.writeFileSync(path.join(beside, name), 'not a library');
    await service(['cooldown', 'unavailable'], async (lab, state) => {
      ok(state?.reason === 'runtime_missing' && state.missing?.join() === VcRuntime.FILES.join(), 'S the service says that the runtime is missing, and what of it: ' + short(state));
      await lab.api('/api/sessions', { title: '季度报表 核对', cwd: lab.root }); const found = await lab.api('/api/sessions/search?q=' + encodeURIComponent('季度报表'));
      ok(JSON.stringify(found).includes('季度报表 核对'), 'S a search for words goes on: ' + short(found));
    });
    for (const name of VcRuntime.FILES) fs.rmSync(path.join(beside, name));
    await service(['ready'], async (lab, state) => ok(state?.state === 'ready' && !state.reason, 'S without the broken files it is ready: ' + short(state)));
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
main().then(() => t.done(), error => { t.fail(error.stack || String(error)); t.done(); });
