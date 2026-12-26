'use strict';
// The check program of a real computer. It shows one step at a time, times it, takes the keys 1 right, 2 not right, 3 skip,
// looks at the computer and at Ruyi while the step runs, and writes the record through report.cjs, the only writer.
// Built-in modules only and nothing of the Ruyi package: it also has to work when that package is broken.
// Run it again after an interruption (or a restart of the computer) and it goes on where it stopped.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), http = require('node:http'), crypto = require('node:crypto');
const report = require('./report.cjs'), collect = require('./collect.cjs'), zips = require('./zip-read.cjs');
const { startPracticeModel, WRITE_FILE, WRITE_TEXT } = require('./practice-model.cjs');

const HERE = __dirname, POLL = Number(process.env.RUYI_CHECK_POLL_MS) || 2000, SAMPLE_EVERY = Number(process.env.RUYI_CHECK_SAMPLE_MS) || 10000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; } };
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const STEPS = json(path.join(HERE, 'steps.json'));
const META = json(path.join(HERE, 'meta.json'), {});   // written by the packing script: version and the table of codes
const SAMPLES = json(path.join(HERE, 'samples', 'samples.json'), { secrets: {}, files: {} });
const CODES = new Set(json(path.join(HERE, 'codes.json'), []));
const NEVER = [os.hostname(), (() => { try { return os.userInfo().username; } catch { return ''; } })()];
const RECORD_OPTIONS = { codes: CODES, never: NEVER };
const gather = collect.make(collect.gates, NEVER);

// ── keys ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const keys = (() => {
  const queue = [];
  let waiting = null, ended = false;
  const give = () => { if (waiting && (queue.length || ended)) { const done = waiting; waiting = null; done(queue.length ? queue.shift() : null); } };
  return {
    open() {
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      process.stdin.on('data', part => { for (const c of part.toString('utf8')) { if (c === '\u0003') ended = true; else if (/[1-9]/.test(c)) queue.push(c); } give(); });
      process.stdin.on('end', () => { ended = true; give(); });
    },
    close() { if (process.stdin.isTTY) process.stdin.setRawMode(false); process.stdin.pause(); },
    // One of the wanted keys, or null when the input ends (the run is interrupted).
    async ask(wanted) {
      for (;;) {
        const key = await new Promise(resolve => { waiting = resolve; give(); });
        if (key === null || wanted.includes(key)) return key;
      }
    },
  };
})();
class Interrupted extends Error {}
let lang = 'zh';
const t = (zh, en) => (lang === 'zh' ? zh : en);
const say = text => process.stdout.write(text + '\n');
const need = async wanted => { const key = await keys.ask(wanted); if (key === null) throw new Interrupted(); return key; };

// ── questions to Windows ──────────────────────────────────────────────────────────────────────────────────────────────
function facts(args = []) {
  return new Promise(resolve => {
    const shell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    cp.execFile(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'facts.ps1'), ...args],
      { windowsHide: true, timeout: 90000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
        try { resolve(JSON.parse(Buffer.from(String(stdout).trim(), 'base64').toString('utf8'))); } catch { resolve({}); }
      });
  });
}
const gpuMemory = () => new Promise(resolve => cp.execFile('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 },
  (error, stdout) => resolve(error ? 'unknown' : collect.gates.int(String(stdout).trim().split(/\r?\n/)[0], 1e7))));

// ── Ruyi as it runs ───────────────────────────────────────────────────────────────────────────────────────────────────
// The data folder of Ruyi on this computer. Its token is used to ask and is never recorded.
function dataFolder() {
  if (process.env.RUYI_HOME) return process.env.RUYI_HOME;
  const usual = path.join(os.homedir(), '.ruyi-workbench'), old = path.join(os.homedir(), '.win-claude-workbench');
  return !fs.existsSync(usual) && fs.existsSync(old) ? old : usual;
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const runtime = () => { const rt = json(path.join(dataFolder(), 'runtime.json'), null); return rt && Number.isInteger(rt.pid) && alive(rt.pid) ? rt : null; };
function api(route) {
  const rt = runtime();
  if (!rt) return Promise.resolve(null);
  return new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port: rt.port, path: route, agent: false, headers: { 'x-wcw-token': rt.token || '', connection: 'close' } }, res => {
      const parts = [];
      res.on('data', p => parts.push(p));
      res.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { resolve(null); } });
      res.on('error', () => resolve(null));
    });
    req.setTimeout(8000, () => req.destroy());
    req.on('error', () => resolve(null));
    req.end();
  });
}
const status = () => api('/api/status');
async function counts() {
  const [sessions, state] = [await api('/api/sessions'), await status()];
  if (!sessions || !state) return null;
  return { threads: Array.isArray(sessions.sessions) ? sessions.sessions.length : 'unknown', providers: Array.isArray(state.config?.providers) ? state.config.providers.length : 'unknown', version: collect.gates.version(state.version) };
}

// ── the package of Ruyi on this computer ──────────────────────────────────────────────────────────────────────────────
function searchRoots(ctx) {
  return [path.dirname(HERE), ctx.facts.private?.desktop, path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'RuyiApp'), path.join(process.env.SystemDrive || 'C:', '\\Ruyi')]
    .filter((dir, i, all) => dir && dir !== 'unknown' && all.indexOf(dir) === i);
}
const inside = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isPackage = dir => fs.existsSync(path.join(dir, 'app', 'server.js')) && fs.existsSync(path.join(dir, 'Start-Workbench.cmd'));
function findPackage(roots) {
  const found = [];
  const walk = (dir, depth) => { if (isPackage(dir)) found.push(dir); else if (depth) for (const e of inside(dir)) if (e.isDirectory() && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth - 1); };
  for (const root of roots) walk(root, 2);
  const changed = dir => { try { return fs.statSync(path.join(dir, 'app', 'server.js')).ctimeMs; } catch { return 0; } };
  return found.sort((a, b) => changed(b) - changed(a))[0] || '';
}
function findZip(roots) {
  const found = [];
  for (const root of roots) for (const e of inside(root)) {
    if (e.isFile() && /^Ruyi-v.*\.zip$/i.test(e.name)) found.push(path.join(root, e.name));
    else if (e.isDirectory() && !e.name.startsWith('.')) for (const f of inside(path.join(root, e.name))) if (f.isFile() && /^Ruyi-v.*\.zip$/i.test(f.name)) found.push(path.join(root, e.name, f.name));
  }
  // Full before Slim, the newest version first.
  return found.sort((a, b) => path.basename(b).localeCompare(path.basename(a), undefined, { numeric: true }))[0] || '';
}
const hashFile = file => new Promise(resolve => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', () => resolve('unknown')); });
async function packageFacts(ctx) {
  const dir = ctx.packageDir || findPackage(searchRoots(ctx));
  if (!dir) return;
  ctx.packageDir = dir;
  if (ctx.record.ruyi.serverSha256 === 'unknown') ctx.record.ruyi.serverSha256 = await hashFile(path.join(dir, 'app', 'server.js'));
}

// ── what a step measures ──────────────────────────────────────────────────────────────────────────────────────────────
// start: before the person acts. watch: again and again while the step runs. end: after the key. All three fill step.measure.
// As Ruyi itself does: with a home folder that is not the one of the signed-in user (a test) the folders of Windows are not used.
const ownHome = () => { try { return path.relative(os.userInfo().homedir, os.homedir()) === ''; } catch { return true; } };
const longFolder = length => {
  let dir = path.join(os.homedir(), 'ruyi-check-long');
  while (dir.length < length - 1) dir = path.join(dir, 'x'.repeat(Math.max(1, Math.min(40, length - dir.length - 1))));
  return dir;
};
const semantic = s => ({ semanticState: s.semanticState, semanticReason: s.semanticReason, semanticMissing: s.semanticMissing });
async function statusFacts() { const raw = await status(); return raw ? collect.status(raw, CODES) : null; }
async function showAnswerSeconds(ctx, m) { if (m.answerSeconds === undefined && await status()) m.answerSeconds = Math.round((Date.now() - ctx.began) / 1000); }
const workFolder = async () => { const raw = await status(); return String(raw?.config?.defaultWorkspace || ''); };

const PROBES = {
  facts: { start(ctx) {
    const f = gather.facts(ctx.facts);
    for (const [group, values] of Object.entries(f)) say('  ' + group + ': ' + Object.entries(values).map(([k, v]) => `${k}=${v}`).join('  '));
  } },
  unzip: { async end(ctx, m) {
    const roots = searchRoots(ctx), zip = findZip(roots), folder = ctx.longTarget ? findPackage([ctx.longTarget]) : findPackage(roots);
    if (!zip) return;
    m.zipBytes = fs.statSync(zip).size;
    m.zipSha256 = await hashFile(zip);
    ctx.record.ruyi.zipSha256 = m.zipSha256; ctx.record.ruyi.zipBytes = m.zipBytes;
    try { if (folder) Object.assign(m, zips.compare(zip, folder)); } catch { /* a broken ZIP: the counts stay away */ }
    if (folder) ctx.packageDir = folder;
    await packageFacts(ctx);
  } },
  start: {
    async start(ctx) { ctx.wasRunning = Boolean(await status()); },
    async watch(ctx, m) {
      if (ctx.wasRunning || m.answerSeconds !== undefined) return;
      await showAnswerSeconds(ctx, m);
      if (m.answerSeconds === undefined) return;
      const list = await facts(['-Sample', '-Root', ctx.packageDir || '', '-ServerPid', String(runtime()?.pid || 0)]);
      m.shell = list.pids === undefined ? 'unknown' : ctx.packageDir && windowRuns(ctx.packageDir) ? 'window' : 'browser';
    },
    async end(ctx, m) {
      const s = await statusFacts(), file = path.join(dataFolder(), 'last-start-error.json');
      Object.assign(m, collect.startError(fs.existsSync(file) ? json(file, {}) : null));
      if (!s) { m.shell = 'none'; return; }
      ctx.record.ruyi.version = s.version;
      m.health = s.health; m.desktopControl = s.desktopControl;
    },
  },
  model: { end(ctx, m) { m.modelRequests = ctx.model.seen.requests; } },
  dedicated: { async end(ctx, m) {
    const documents = ownHome() ? ctx.facts.private?.documents : path.join(os.homedir(), 'Documents');
    const work = await workFolder();
    if (work && documents && documents !== 'unknown') m.dedicatedInDocuments = path.relative(path.join(documents, '如意工作区'), work) === '';
  } },
  write: {
    start(ctx) { ctx.model.seen.write = null; },
    async end(ctx, m) {
      if (ctx.model.seen.write !== null) m.toolOk = ctx.model.seen.write;
      const work = await workFolder();
      try { m.fileBytesRight = fs.readFileSync(path.join(work, WRITE_FILE)).equals(Buffer.from(WRITE_TEXT)); } catch { if (work) m.fileBytesRight = false; }
    },
  },
  samples: {
    async start(ctx) {
      ctx.model.seen.samples = null;
      const work = await workFolder();
      if (work) for (const name of Object.values(SAMPLES.files)) try { fs.copyFileSync(path.join(HERE, 'samples', name), path.join(work, name), fs.constants.COPYFILE_EXCL); } catch { /* there already, or none */ }
    },
    end(ctx, m) { const got = ctx.model.seen.samples; if (got) Object.assign(m, { wordRead: got.word, excelRead: got.excel, pdfRead: got.pdf }); },
  },
  samplefolder: { start() { say('  ' + path.join(HERE, 'samples')); } },
  screen: {
    start(ctx) { ctx.model.seen.screen = null; say('\n        ' + t('暗号', 'Secret word') + ':  ' + ctx.screenWord + '\n'); },
    end(ctx, m) { if (ctx.model.seen.screen) { m.screenRead = ctx.model.seen.screen; m.toolCount = ctx.model.seen.tools; } },
  },
  semantic: {
    async start(ctx, m) { const s = await statusFacts(); if (s && m.stateBefore === undefined) m.stateBefore = s.semanticState; },
    async watch(ctx, m) { if (m.readySeconds === undefined && (await statusFacts())?.semanticState === 'ready') m.readySeconds = Math.round((Date.now() - ctx.began) / 1000); },
    async end(ctx, m) { const s = await statusFacts(); if (s) Object.assign(m, semantic(s)); },
  },
  components: { async end(ctx, m) { const s = await statusFacts(); if (s) m.components = s.components; } },
  close: {
    async start(ctx, m) { const c = await counts(); if (c) m.threadsBefore = c.threads; ctx.closed = 0; },
    async watch(ctx, m) {
      if (!ctx.closed) {
        if (m.threadsBefore === undefined || runtime()) return;
        const list = await facts(['-Sample', '-Root', ctx.packageDir || '']);
        if (list.processes === 0) { m.processesLeft = 0; ctx.closed = Date.now(); say(t('  可以了。现在再双击 Start-Workbench.cmd。', '  All right. Now double-click Start-Workbench.cmd again.')); }
        return;
      }
      if (m.secondStartSeconds !== undefined) return;
      const c = await counts();
      if (c) { m.secondStartSeconds = Math.round((Date.now() - ctx.closed) / 1000); m.threadsAfter = c.threads; }
    },
    async end(ctx, m) {
      if (ctx.closed) return;
      const list = await facts(['-Sample', '-Root', ctx.packageDir || '', '-ServerPid', String(runtime()?.pid || 0)]);
      m.processesLeft = collect.gates.int(list.processes, 1e6);
    },
  },
  backup: {
    async watch(ctx, m) { const answer = await api('/api/data-backup/status'); if (answer?.job) Object.assign(m, collect.job(answer.job)); },
    async end(ctx, m) { await this.watch(ctx, m); m.backupState ??= 'none'; m.restoreState ??= 'none'; },
  },
  compare: {
    // "Before" is the last look at the Ruyi that ran when the step began; it is in the record, so that it survives a restart of
    // the computer, which also ends this program. "After" is what is there at the key.
    async start(ctx, m) { ctx.beforePid = 0; if (m.threadsBefore === undefined) await this.watch(ctx, m); },
    async watch(ctx, m) {
      const pid = runtime()?.pid, c = await counts();
      if (!c || (m.threadsBefore !== undefined && pid !== ctx.beforePid)) return;
      ctx.beforePid = pid;
      Object.assign(m, { threadsBefore: c.threads, providersBefore: c.providers, versionBefore: c.version });
    },
    async end(ctx, m) { const c = await counts(); if (c) Object.assign(m, { threadsAfter: c.threads, providersAfter: c.providers, versionAfter: c.version }); },
  },
  wake: {
    async watch(ctx, m) {
      const gap = Date.now() - (ctx.seenAt || Date.now());
      ctx.seenAt = Date.now();
      if (gap > 20000 + POLL) ctx.woke = Date.now();
      if (ctx.woke && m.answerSeconds === undefined && await status()) m.answerSeconds = Math.round((Date.now() - ctx.woke) / 1000);
    },
  },
  // A folder on the desktop with two documents, for dragging into Ruyi and for "free up space" of OneDrive.
  desktopfolder: { start(ctx) {
    const desktop = ownHome() ? ctx.facts.private?.desktop : path.join(os.homedir(), 'Desktop');
    if (!desktop || desktop === 'unknown') return;
    const dir = path.join(desktop, '验收文件夹');
    fs.mkdirSync(dir, { recursive: true });
    for (const name of ['云上.docx', '云上-2.docx']) try { fs.copyFileSync(path.join(HERE, 'samples', SAMPLES.files.word), path.join(dir, name), fs.constants.COPYFILE_EXCL); } catch { /* there already */ }
    say('  ' + dir);
  } },
  deep: { start(ctx, m) {
    const dir = longFolder(300);
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'note.txt'), '这是很深的文件夹里的一个文件。\n'); m.pathLength = dir.length; say('  ' + dir); } catch { say(t('  这个深文件夹建不出来。', '  The deep folder could not be made.')); }
  } },
  long80: { start: (ctx, m) => longInstall(ctx, m, 80) },
  long110: { start: (ctx, m) => longInstall(ctx, m, 110) },
};
function longInstall(ctx, m, length) {
  ctx.longTarget = longFolder(length);
  try { fs.mkdirSync(ctx.longTarget, { recursive: true }); } catch { /* shown below anyway */ }
  m.pathLength = ctx.longTarget.length;
  say('  ' + ctx.longTarget);
}
// The window program of the package is running: Windows refuses to open its file for writing.
function windowRuns(folder) {
  try { fs.closeSync(fs.openSync(path.join(folder, 'RuyiDesktop.exe'), 'r+')); return false; } catch (e) { return e.code === 'EBUSY' || e.code === 'ETXTBSY' || e.code === 'EPERM'; }
}

// ── one step ──────────────────────────────────────────────────────────────────────────────────────────────────────────
async function runStep(ctx, step) {
  const record = ctx.record;
  let entry = record.steps.find(s => s.id === step.id);
  if (!entry) record.steps.push(entry = { id: step.id, result: 'open', reason: 'none', seconds: 0, answers: [], measure: {}, samples: [] });
  const text = step[lang], m = entry.measure, before = entry.seconds;
  ctx.began = Date.now(); ctx.longTarget = ''; ctx.woke = 0; ctx.seenAt = 0;
  say(`\n──────── [${step.id}] ${step.star ? '★ ' : ''}${t('约', 'about')} ${step.minutes} ${t('分钟', 'min')} ────────`);
  say(t('做什么：', 'Do: ') + text.do);
  say(t('该看到：', 'Expect: ') + text.see);
  if (step.probes.includes('model')) say(t('  练习模型的地址（复制它）：', '  Address of the practice model (copy it): ') + ctx.model.url);
  const probes = step.probes.map(n => PROBES[n]);
  const safely = async (fn, ...args) => { try { await fn?.(...args); } catch { /* a question that fails leaves its field away */ } };
  // A value that the record does not take is dropped with all the measures of this look, never written.
  const measuring = async stage => { for (const probe of probes) { const copy = structuredClone(m); await safely(probe[stage]?.bind(probe), ctx, copy); try { report.validate(copy, report.MEASURE, RECORD_OPTIONS); Object.assign(m, copy); } catch { m.refused = true; } } save(ctx); };
  await measuring('start');

  let running = true, warned = false, gone = new Set();
  const watching = (async () => {
    while (running) {
      await measuring('watch');
      if (!warned && Date.now() - ctx.began > step.minutes * 120000) { warned = true; say(t('  已经超过两倍时间。可以按 3 跳过。', '  More than twice the time. You may press 3 to skip.')); }
      for (let waited = 0; running && waited < POLL; waited += 100) await sleep(100);
    }
  })();
  const sampling = (async () => {
    while (running) {
      const list = await facts(['-Sample', '-Root', ctx.packageDir || '', '-ServerPid', String(runtime()?.pid || 0)]);
      const pids = new Set(Array.isArray(list.pids) ? list.pids : []);
      const sample = { freeMemoryMb: collect.gates.int(list.freeMemoryMb, 1e7), processes: collect.gates.int(list.processes, 1e7), memoryMb: collect.gates.int(list.memoryMb, 1e7), gpuMemoryMb: await gpuMemory(), gone: [...gone].filter(p => !pids.has(p)).length };
      gone = pids;
      if (entry.samples.length < 400) entry.samples.push(sample);
      for (let waited = 0; running && waited < SAMPLE_EVERY; waited += 100) await sleep(100);
    }
  })();

  try {
    entry.answers = [];
    for (const question of step.ask) {
      say('? ' + question[lang] + '   ' + question.answers.map(a => `${a.key} ${a[lang]}`).join('  ') + ' >');
      entry.answers.push({ q: question.id, a: Number(await need(question.answers.map(a => a.key))) });
    }
    say(t('按键：1 对   2 不对   3 跳过 >', 'Keys: 1 right   2 not right   3 skip >'));
    const key = await need(['1', '2', '3']);
    entry.result = { 1: 'right', 2: 'wrong', 3: 'skip' }[key];
    entry.reason = 'none';
    if (key === '2') {
      say(t('哪里不对？ ', 'What was wrong? ') + STEPS.reasons.map(r => `${r.key} ${r[lang]}`).join('  ') + ' >');
      const why = await need(STEPS.reasons.map(r => r.key));
      entry.reason = STEPS.reasons.find(r => r.key === why).value;
    }
  } finally {
    running = false;
    await Promise.all([watching, sampling]);
    entry.seconds = before + Math.round((Date.now() - ctx.began) / 1000);
    save(ctx);
  }
  await measuring('end');
}

// ── the run ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function save(ctx) {
  const done = ctx.record.steps.filter(s => s.result !== 'open');
  ctx.record.totals = { right: done.filter(s => s.result === 'right').length, wrong: done.filter(s => s.result === 'wrong').length, skip: done.filter(s => s.result === 'skip').length };
  ctx.text = report.writeRecord(ctx.file, ctx.record, RECORD_OPTIONS);
}
const recordFolder = () => path.join(HERE, 'record');
function unfinished(computer) {
  const names = inside(recordFolder()).map(e => e.name).filter(n => n.startsWith(`ruyi-check-${computer}-`) && n.endsWith('.json')).sort().reverse();
  for (const name of names) {
    const record = report.readRecord(path.join(recordFolder(), name), RECORD_OPTIONS);
    if (record && !record.finished) return { file: path.join(recordFolder(), name), record };
  }
  return null;
}

async function main() {
  keys.open();
  say('1 中文   2 English >');
  lang = (await need(['1', '2'])) === '1' ? 'zh' : 'en';
  say(t('这是哪台电脑？ 1 A（全新 Windows 10）  2 B（英伟达）  3 C（AMD） >', 'Which computer is this? 1 A (fresh Windows 10)  2 B (NVIDIA)  3 C (AMD) >'));
  const computer = 'ABC'[Number(await need(['1', '2', '3'])) - 1];
  let ctx = null;
  const open = unfinished(computer);
  if (open) {
    say(t('上次没有做完。 1 接着做  2 从头来 >', 'The last run was not finished. 1 go on  2 start again >'));
    if ((await need(['1', '2'])) === '1') ctx = open;
  }
  say(t('正在问 Windows 这台电脑的情况…', 'Asking Windows about this computer...'));
  const raw = await facts();
  if (!ctx) {
    const stamp = now().replace(/[-:]/g, '').replace('Z', '');
    ctx = { file: path.join(recordFolder(), `ruyi-check-${computer}-${stamp}.json`), record: {
      format: 'ruyi-check', formatVersion: 1, computer, language: lang, startedAt: now(), finished: false,
      check: { version: collect.gates.version(META.version) }, ruyi: { version: 'unknown', serverSha256: 'unknown', zipSha256: 'unknown', zipBytes: 'unknown' }, ...gather.facts(raw), steps: [],
    } };
  }
  Object.assign(ctx, { facts: raw, screenWord: '青竹' + String(100 + crypto.randomInt(900)) });
  const portFile = path.join(recordFolder(), 'practice-port.txt');
  const lastPort = Number(open && ctx === open ? (() => { try { return fs.readFileSync(portFile, 'utf8'); } catch { return 0; } })() : 0) || 0;
  ctx.model = await startPracticeModel({ secrets: SAMPLES.secrets, files: SAMPLES.files, screenWord: ctx.screenWord, port: lastPort });
  fs.mkdirSync(recordFolder(), { recursive: true });
  fs.writeFileSync(portFile, String(ctx.model.port));
  if (lastPort && lastPort !== ctx.model.port) say(t('练习模型换了地址，请在如意的设置里换成：', 'The practice model has a new address. Change it in Ruyi settings to: ') + ctx.model.url);
  await packageFacts(ctx);
  ctx.record.language = lang;
  save(ctx);
  try {
    for (const id of STEPS.order[computer]) {
      const step = STEPS.steps.find(s => s.id === id);
      if (ctx.record.steps.some(s => s.id === id && s.result !== 'open')) continue;
      await runStep(ctx, step);
    }
    ctx.record.finished = true; ctx.record.finishedAt = now();
    save(ctx);
    const { right, wrong, skip } = ctx.record.totals;
    say('\n════════');
    say(ctx.text);
    say(t(`对 ${right} 步，不对 ${wrong} 步，跳过 ${skip} 步。`, `${right} right, ${wrong} not right, ${skip} skipped.`));
    say(t('记录文件在这里，看一遍，把这一个文件发出来：', 'The record is here. Read it and send this one file:'));
    say(ctx.file);
  } finally { await ctx.model.close(); }
}

function run() { return main().catch(error => {
  if (error instanceof Interrupted) say(t('\n停在这里了。下次打开“开始验收.cmd”，从这一步接着做。', '\nStopped here. Run 开始验收.cmd again to go on from this step.'));
  else { say(t('\n验收程序出错了。再打开一次可以接着做。', '\nThe check program failed. Run it again to go on.') + ' (' + (error?.code || error?.name || 'error') + ')'); if (process.env.RUYI_CHECK_DEBUG) say(String(error?.stack)); process.exitCode = 1; }
}).finally(() => { keys.close(); }); }
if (require.main === module) run();
module.exports = { PROBES, STEPS };
