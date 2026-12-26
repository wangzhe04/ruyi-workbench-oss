'use strict';
// The check program of a real computer. It shows one step at a time, times it, takes the keys 1 right, 2 not right, 0 skip,
// looks at the computer and at Ruyi while the step runs, and writes the record through report.cjs, the only writer.
// Built-in modules only and nothing of the Ruyi package: it also has to work when that package is broken.
// Run it again after an interruption (or a restart of the computer) and it goes on where it stopped.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), http = require('node:http'), net = require('node:net'), crypto = require('node:crypto');
const report = require('./report.cjs'), collect = require('./collect.cjs'), zips = require('./zip-read.cjs');
const { startModelThread, CLOUD, NOTE, NOTE_TEXT, HEADER, WRITE_FILE, writeText } = require('./practice-model.cjs');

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
// A key counts only when it arrives as one character: Delete, Home or F12 send a sequence that holds digits.
function keyOf(part) {
  const text = part.toString('utf8');
  if (text === '\u0003') return 'end';
  if (text === '\r' || text === '\n' || text === '\r\n') return 'enter';
  return /^[0-9]$/.test(text) ? text : null;
}
const keys = (() => {
  const queue = [];
  let waiting = null, ended = false;
  const give = () => { if (waiting && (queue.length || ended)) { const done = waiting; waiting = null; done(queue.length ? queue.shift() : null); } };
  return {
    open() {
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      process.stdin.on('data', part => { const key = keyOf(part); if (key === 'end') ended = true; else if (key) queue.push(key); give(); });
      process.stdin.on('end', () => { ended = true; give(); });
    },
    close() { if (process.stdin.isTTY) process.stdin.setRawMode(false); process.stdin.pause(); },
    // Whatever was pressed before the question stands on the screen does not answer it.
    clear() { queue.length = 0; },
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
const prompt = async (text, wanted) => {
  await sleep(50);   // keys pressed while the program was busy arrive first
  keys.clear();
  say(text);
  const key = await keys.ask(wanted);
  if (key === null) throw new Interrupted();
  return key;
};
// ── questions to Windows ──────────────────────────────────────────────────────────────────────────────────────────────
// One PowerShell stays open: starting one for every question took seconds at each step. facts.ps1 goes in through its input,
// which a policy that forbids script files does not stop; then one question and one answer per line, one after the other.
const BOOT = '. ([ScriptBlock]::Create([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadLine()))))';
const base64 = text => Buffer.from(text, 'utf8').toString('base64');
let shell = null, queue = Promise.resolve();
function openShell(policy) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = cp.spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', ...(policy ? ['-ExecutionPolicy', policy] : []), '-EncodedCommand', Buffer.from(BOOT, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const own = { child, policy, waiting: null, text: '' };
  const answer = line => { const done = own.waiting; own.waiting = null; done?.(line); };
  const gone = () => { if (shell === own) shell = null; answer(''); };
  child.on('error', gone); child.on('close', gone); child.stdin.on('error', () => {});
  child.stdout.on('data', part => { own.text += part; for (let at; (at = own.text.indexOf('\n')) >= 0; own.text = own.text.slice(at + 1)) answer(own.text.slice(0, at).trim()); });
  for (const handle of [child, child.stdin, child.stdout]) handle.unref?.();   // it does not keep this program running
  child.stdin.write(base64(fs.readFileSync(path.join(HERE, 'facts.ps1'), 'utf8').replace(/^\uFEFF/, '')) + '\n');
  return own;
}
function put(question) {
  const run = queue.then(() => new Promise(resolve => {
    const policy = process.env.RUYI_CHECK_PS_POLICY || '';
    if (shell && shell.policy !== policy) closeShell();
    const own = shell || (shell = openShell(policy));
    // One that does not answer is ended; the next question opens another.
    const late = setTimeout(() => { if (shell === own) shell = null; own.child.kill(); own.waiting = null; resolve({}); }, 90000);
    own.waiting = line => { clearTimeout(late); try { resolve(JSON.parse(Buffer.from(line, 'base64').toString('utf8'))); } catch { resolve({}); } };
    own.child.stdin.write(base64(JSON.stringify(question)) + '\n');
  }));
  queue = run.catch(() => {});
  return run;
}
function closeShell() { shell?.child.stdin.end(); shell = null; }
// With sample given only the processes are asked: { root, serverPid, known: "pid:start,..." }.
const facts = (sample, root = '') => put(sample ? { sample: true, root: sample.root || '', serverPid: sample.serverPid || 0, known: sample.known || '' } : { root });
// Into the clipboard, for the person to paste: only at a real console window (a test does not touch the clipboard).
const clipText = (text, dry = false) => put({ clip: text, dry });
const clip = async text => Boolean(process.stdin.isTTY) && (await clipText(text)).copied === true;
async function offer(ctx, text) {
  if (ctx.clipped) return;
  ctx.clipped = true;
  if (await clip(text)) say(t('  （已经复制好了，直接粘贴：）', '  (copied, just paste:)') + ' ' + text); else ctx.clipped = false;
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
    req.setTimeout(60000, () => req.destroy());   // the first answer after a start may take long on a slow computer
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
  return [path.dirname(HERE), ownHome() ? ctx.facts.private?.desktop : '', path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'RuyiApp'), ownHome() ? path.join(process.env.SystemDrive || 'C:', '\\Ruyi') : '']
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
function findZips(roots) {
  const found = [];
  for (const root of roots) for (const e of inside(root)) {
    if (e.isFile() && /^Ruyi-v.*\.zip$/i.test(e.name)) found.push(path.join(root, e.name));
    else if (e.isDirectory() && !e.name.startsWith('.')) for (const f of inside(path.join(root, e.name))) if (f.isFile() && /^Ruyi-v.*\.zip$/i.test(f.name)) found.push(path.join(root, e.name, f.name));
  }
  return [...new Set(found)];
}
const kindOfName = name => (/full/i.test(path.basename(name)) ? 'full' : /slim/i.test(path.basename(name)) ? 'slim' : 'unknown');
// Of all ZIPs and folders the pair that fits best. null when no ZIP is the ZIP of a folder: more than half of its files are
// missing there, or the folder holds that many others. A long target (loose) is compared all the same, with the expected kind.
function chooseZip(files, folders, { expect = '', loose = false } = {}) {
  const pairs = [];
  for (const zip of files) for (const folder of folders) {
    try { pairs.push({ zip, folder, ...zips.compare(zip, folder) }); } catch { /* a broken ZIP */ }
  }
  const other = p => (expect && kindOfName(p.zip) !== expect ? 1 : 0), off = p => p.missing + p.wrongSize + p.extra;
  return pairs.filter(p => loose || (p.missing + p.extra) * 2 <= p.files)
    .sort((a, b) => (loose ? other(a) - other(b) : 0) || off(a) - off(b) || b.files - a.files || other(a) - other(b))[0] || null;
}
const hashFile = file => new Promise(resolve => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', () => resolve('unknown')); });
async function hashOnce(ctx, file) {
  const stat = fs.statSync(file), key = `${file}|${stat.size}|${stat.mtimeMs}`;
  if (!ctx.hashes.has(key)) ctx.hashes.set(key, await hashFile(file));
  return ctx.hashes.get(key);
}
const older = (a, b) => a !== 'unknown' && b !== 'unknown' && a.localeCompare(b, undefined, { numeric: true }) < 0;
// The ZIPs a new extraction can come from: not those whose name carries an older version than this check.
const currentZips = (files, version) => files.filter(f => !older(collect.gates.version(/\d+\.\d+\.\d+/.exec(path.basename(f))?.[0]), collect.gates.version(version)));
// For a long target that may be empty nothing tells the ZIPs apart: the one step 2 recorded, or else the current ones.
async function targetZips(ctx, files) {
  const had = ctx.record.steps?.find(s => s.id === '2')?.measure.zipSha256;
  if (had && had !== 'unknown') for (const file of files) if (await hashOnce(ctx, file) === had) return [file];
  return currentZips(files, META.version);
}
// Looks at the package on this computer: the folder first, then the ZIP that fits it. The packages seen are kept in the record.
// target: a long folder the person extracted into. running: the folder of the Ruyi that runs now counts. extracted: also a
// folder that no ZIP fits (half extracted) is compared, with the ZIP of the expected kind.
async function lookAtPackage(ctx, { target = '', expect = '', running = true, keep = true, zip = true, extracted = false } = {}) {
  if (running && !target && runtime()) await sample(ctx);
  const own = running && runtime() && ctx.serverFolder && isPackage(ctx.serverFolder) ? ctx.serverFolder : '';
  const folders = target ? [target, ...inside(target).filter(e => e.isDirectory()).map(e => path.join(target, e.name))] : [own || findPackage(searchRoots(ctx))].filter(Boolean);
  const files = zip ? findZips(searchRoots(ctx)) : [];
  // Half extracted, a folder may not look like a package yet: Explorer names it like the ZIP.
  if (extracted && !target && !folders.length) folders.push(...files.map(f => f.slice(0, -4)).filter(f => fs.existsSync(f)));
  const usable = target ? await targetZips(ctx, files) : files;
  let pick = folders.length ? chooseZip(usable, folders, { expect, loose: Boolean(target) }) : null;
  if (!pick && extracted && folders.length) pick = chooseZip(usable, folders, { expect, loose: true });
  const dir = pick ? pick.folder : folders.find(isPackage) || '';
  if (!dir || !keep) return { pick, dir, zips: files.length, own: dir === own };
  ctx.packageDir = dir;
  const version = collect.gates.version(String(json(path.join(dir, 'package.json'), {}).version || ''));
  const named = kindOfName(pick ? pick.zip : dir), kind = older(version, collect.gates.version(META.version)) ? 'previous' : named;
  const entry = { kind, version, zipSha256: pick ? await hashOnce(ctx, pick.zip) : 'unknown', zipBytes: pick ? fs.statSync(pick.zip).size : 'unknown',
    serverSha256: fs.existsSync(path.join(dir, 'app', 'server.js')) ? await hashFile(path.join(dir, 'app', 'server.js')) : 'unknown' };
  const list = ctx.record.packages || (ctx.record.packages = []);
  const at = list.findIndex(p => p.serverSha256 === entry.serverSha256 && (p.zipSha256 === entry.zipSha256 || p.zipSha256 === 'unknown' || entry.zipSha256 === 'unknown'));
  if (at < 0) { if (list.length < 8) list.push(entry); } else if (entry.zipSha256 !== 'unknown') list[at] = entry;
  const now = at >= 0 && entry.zipSha256 === 'unknown' ? list[at] : entry;
  Object.assign(ctx.record.ruyi, { serverSha256: now.serverSha256, zipSha256: now.zipSha256, zipBytes: now.zipBytes });
  return { pick, dir, entry: now, zips: files.length, own: dir === own };
}

// ── the processes of Ruyi ─────────────────────────────────────────────────────────────────────────────────────────────
// Asks Windows for them and remembers each one seen with its start time, for the time when Ruyi has been closed.
async function sample(ctx) {
  const rt = runtime(), own = rt && ctx.serverFolder && isPackage(ctx.serverFolder) ? ctx.serverFolder : '';
  const ask = root => facts({ root, serverPid: rt?.pid, known: [...ctx.known].slice(-200).map(([pid, p]) => `${pid}:${p.start}`).join(',') });
  let root = own || ctx.packageDir || '', list = await ask(root);
  // The folder of the Ruyi that answers now, also when it is the one already looked at (on computer C it changes).
  if (list.serverFolder && isPackage(list.serverFolder)) { ctx.serverFolder = list.serverFolder; if (list.serverFolder !== root) list = await ask(list.serverFolder); }
  const members = String(list.members || '').split(',').filter(Boolean).map(x => x.split(':').map(Number)).map(([pid, start, main]) => ({ pid, start, main: main === 1 }));
  for (const p of members) ctx.known.set(p.pid, p);
  if (rt && !ctx.known.has(rt.pid)) ctx.known.set(rt.pid, { pid: rt.pid, start: 0, main: true });
  if (typeof list.online === 'boolean') ctx.online = list.online;
  return { ...list, list: members };
}
const accepts = port => new Promise(resolve => {
  const socket = net.connect({ host: '127.0.0.1', port }, () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
  socket.setTimeout(3000, () => { socket.destroy(); resolve(false); });
});
// The start of the Ruyi that runs now, when it started after "since": from the first program of the package seen since then
// (also one that has ended: the launcher of the Full package runs an installer first) to the moment the server listened.
async function startedRuyi(ctx, since) {
  const rt = runtime(), listening = Date.parse(rt?.startedAt);
  if (!(listening >= since - 2000) || !await accepts(rt.port)) return null;
  const seen = await sample(ctx);
  ctx.firstStart = Math.min(listening, ...[...ctx.known.values()].map(p => p.start).filter(start => start >= since - 2000));
  return { seconds: Math.max(0, Math.round((listening - ctx.firstStart) / 1000)), seen };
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
const workFolder = async () => { const raw = await status(); return String(raw?.config?.defaultWorkspace || ''); };

const desktopOf = ctx => (ownHome() ? ctx.facts.private?.desktop : path.join(os.homedir(), 'Desktop'));
const read = file => { try { return fs.readFileSync(file); } catch { return null; } };
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const noZip = () => say(t('  没找到如意的 ZIP，请把它复制到验收包旁边。', '  The Ruyi ZIP was not found. Copy it next to this check folder.'));

const PROBES = {
  facts: { start(ctx) { showFacts(ctx); } },
  scale: { async end(ctx, m) { m.scalePercent = collect.gates.int((await facts()).system?.scalePercent, 1000); } },
  unzip: {
    start(ctx) { if (!findZips(searchRoots(ctx)).length) noZip(); },
    async end(ctx, m) {
      const target = ctx.longTarget, expect = ctx.record.computer === 'B' ? 'slim' : 'full';
      const got = await lookAtPackage(ctx, { target, expect, running: Boolean(ctx.step?.probes.includes('close')), keep: !ctx.step?.tooLong, extracted: !target });
      m.zipSeen = got.zips > 0;
      if (got.pick) Object.assign(m, { files: got.pick.files, missing: got.pick.missing, wrongSize: got.pick.wrongSize, zipBytes: fs.statSync(got.pick.zip).size, zipSha256: await hashOnce(ctx, got.pick.zip), packageKind: got.entry?.kind ?? kindOfName(got.pick.zip) });
      m.packageFound = Boolean(got.pick);
      if (got.pick) {
        const { missing, files } = got.pick;
        if (missing && !target) say(t(`  解压出来的文件夹少了 ${missing} 个文件（共 ${files} 个）。还在解压就等它做完，再按 9 重做。`, `  ${missing} of ${files} files are missing in the extracted folder. If it is still extracting, wait, then press 9.`));
        return;
      }
      if (!got.dir && !target) say(t('  没找到解压出来的如意文件夹。', '  The extracted Ruyi folder was not found.'));
      if (!got.zips) noZip();
    },
  },
  start: {
    async watch(ctx, m) {
      if (m.answerSeconds === undefined) {
        const got = await startedRuyi(ctx, ctx.began);
        if (got) m.answerSeconds = got.seconds; else await sample(ctx);   // so that a program that ends soon is remembered
      }
      if (m.shell !== 'window' && runtime() && m.answerSeconds !== undefined && (await sample(ctx)).shell === 'window') Object.assign(m, { shell: 'window', windowSeconds: Math.round((Date.now() - (ctx.firstStart || ctx.began)) / 1000) });
    },
    async end(ctx, m) {
      const s = await statusFacts(), file = path.join(dataFolder(), 'last-start-error.json');
      Object.assign(m, collect.startError(fs.existsSync(file) ? json(file, {}) : null));
      if (!s) { m.shell = 'none'; return; }
      if (m.answerSeconds === undefined) { const got = await startedRuyi(ctx, ctx.began); if (got) m.answerSeconds = got.seconds; }
      const at = await lookAtPackage(ctx);
      if (at.own && at.entry) m.packageKind = at.entry.kind;
      const seen = await sample(ctx);
      m.shell = seen.shell === 'window' || seen.shell === 'browser' ? seen.shell : 'unknown';
      ctx.record.ruyi.version = s.version;
      m.health = s.health; m.desktopControl = s.desktopControl;
    },
  },
  model: { end(ctx, m) { m.modelRequests = ctx.model.seen.requests; } },
  dedicated: { async end(ctx, m) {
    const documents = ownHome() ? ctx.facts.private?.documents : path.join(os.homedir(), 'Documents');
    const work = await ctx.workFolder();
    if (work && documents && documents !== 'unknown') m.dedicatedInDocuments = path.relative(path.join(documents, '如意工作区'), work) === '';
  } },
  // Every write has a code of its own, so a file of an earlier step does not pass. A file of the person is not written over.
  write: {
    async start(ctx) {
      const work = await ctx.workFolder();
      const foreign = name => { const had = work && read(path.join(work, name)); return had && !had.toString('utf8').startsWith(HEADER); };
      let name = WRITE_FILE;
      for (let n = 2; foreign(name) && n < 20; n++) name = WRITE_FILE.replace('.txt', `-${n}.txt`);
      ctx.write = { name, code: 100 + crypto.randomInt(900) };
      ctx.model.set({ write: null, writeName: name, writeCode: ctx.write.code });
    },
    async end(ctx, m) {
      m.toolOk = ctx.model.seen.write === true;
      const work = await ctx.workFolder();
      if (!work || !ctx.write) return;
      const file = path.join(work, ctx.write.name), got = read(file);
      m.fileBytesRight = Boolean(got) && got.equals(Buffer.from(writeText(ctx.write.code)));
      if (m.fileBytesRight) ctx.made('file', file);
    },
  },
  // What Ruyi holds before the upgrade on computer C.
  snapshot: { async end(ctx, m) { if (ctx.record.computer !== 'C') return; const c = await counts(); if (c) Object.assign(m, { threadsBefore: c.threads, providersBefore: c.providers, versionBefore: c.version }); } },
  samples: {
    async start(ctx) {
      ctx.model.set({ samples: null });
      const work = await ctx.workFolder();
      if (work) for (const name of Object.values(SAMPLES.files)) try { fs.copyFileSync(path.join(HERE, 'samples', name), path.join(work, name), fs.constants.COPYFILE_EXCL); ctx.made('file', path.join(work, name)); } catch { /* there already, or none */ }
    },
    end(ctx, m) { const got = ctx.model.seen.samples; m.asked = Boolean(got); if (got) Object.assign(m, { wordRead: got.word, excelRead: got.excel, pdfRead: got.pdf }); },
  },
  samplefolder: { async start(ctx) { const dir = path.join(HERE, 'samples'); say('  ' + dir); await offer(ctx, dir); } },
  screen: {
    start(ctx) { ctx.model.set({ screen: null }); say('\n        ' + t('暗号', 'Secret word') + ':  ' + ctx.screenWord + '\n'); },
    end(ctx, m) { m.asked = Boolean(ctx.model.seen.screen); if (m.asked) { m.screenRead = ctx.model.seen.screen; m.toolCount = ctx.model.seen.tools; } },
  },
  cloudread: heard({ cloudRead: 'cloudRead', cloud2Read: 'cloud2Read' }),
  // Does the Ruyi that runs now run out of the long folder?
  runsthere: { async end(ctx, m) {
    const rt = runtime(), folder = rt ? (await facts({ serverPid: rt.pid })).serverFolder : '';
    m.runsThere = Boolean(folder) && !path.relative(ctx.longTarget, folder).startsWith('..') && !path.isAbsolute(path.relative(ctx.longTarget, folder));
  } },
  semantic: {
    async start(ctx, m) { const s = await statusFacts(); if (s && m.stateBefore === undefined) m.stateBefore = s.semanticState; },
    async watch(ctx, m) { if (m.readySeconds === undefined && (await statusFacts())?.semanticState === 'ready') m.readySeconds = Math.round((Date.now() - ctx.began) / 1000); },
    async end(ctx, m) { const s = await statusFacts(); if (s) Object.assign(m, semantic(s)); },
  },
  components: { async end(ctx, m) { const s = await statusFacts(); if (s) { m.components = s.components; await lookAtPackage(ctx); } } },
  close: {
    async start(ctx, m) {
      const c = await counts();
      if (c) { m.threadsBefore = c.threads; await sample(ctx); }
      else say(t('  如意现在没有开着。先双击 Start-Workbench.cmd 打开它，再点叉关掉。', '  Ruyi is not open. Double-click Start-Workbench.cmd to open it, then close it with the X.'));
      ctx.closed = 0; ctx.left = null;
    },
    async watch(ctx, m) {
      if (!ctx.closed) {
        if (m.threadsBefore === undefined) {
          const c = runtime() && await counts();
          if (c) { m.threadsBefore = c.threads; await sample(ctx); }
          return;
        }
        if (runtime()) return;
        const n = await leftOver(ctx);
        if (n === 0 || (n === 'unknown' && !stillAlive(ctx))) {
          m.processesLeft = n; ctx.closed = Date.now();
          if (n === 'unknown') say(t('  数不出还剩几个如意的程序。', '  The programs of Ruyi could not be counted.'));
          say(t('  可以了。现在再双击 Start-Workbench.cmd。', '  All right. Now double-click Start-Workbench.cmd again.'));
          return;
        }
        const left = n === 'unknown' ? stillAlive(ctx) : n;
        if (left !== ctx.left) { ctx.left = left; say(t(`  还有 ${left} 个如意的程序没退出，等它们退出。`, `  ${left} programs of Ruyi are still running; wait for them.`)); }
        return;
      }
      if (m.secondStartSeconds !== undefined) return;
      const got = await startedRuyi(ctx, ctx.closed), c = got && await counts();
      if (!got) await sample(ctx);
      if (c) Object.assign(m, { secondStartSeconds: got.seconds, threadsAfter: c.threads });
    },
    async end(ctx, m) {
      if (ctx.closed) return this.watch(ctx, m);
      m.processesLeft = await leftOver(ctx);
    },
  },
  backup: {
    async watch(ctx, m) { const answer = await api('/api/data-backup/status'); if (answer?.job) Object.assign(m, collect.job(answer.job)); },
    async end(ctx, m) { await this.watch(ctx, m); m.backupState ??= 'none'; m.restoreState ??= 'none'; },
  },
  compare: {
    // "Before" is the last look at the Ruyi that ran when the step began; it is in the record, so that it survives a restart of
    // the computer, which also ends this program. After the upgrade on computer C it is what step 6 saw. "After" is at the key.
    async start(ctx, m) {
      ctx.beforePid = 0;
      if (ctx.step?.id === 'A7') m.askedAt ??= now();   // stays in the record over the restart
      const had = ctx.step?.id === 'C9' && ctx.record.steps.find(s => s.id === '6')?.measure;
      ctx.fixedBefore = Boolean(had && had.threadsBefore !== undefined);
      if (ctx.fixedBefore) Object.assign(m, { threadsBefore: had.threadsBefore, providersBefore: had.providersBefore, versionBefore: had.versionBefore });
      else if (m.threadsBefore === undefined) await this.watch(ctx, m);
    },
    async watch(ctx, m) {
      if (ctx.fixedBefore) return;
      const pid = runtime()?.pid, c = await counts();
      if (!c || (m.threadsBefore !== undefined && pid !== ctx.beforePid)) return;
      ctx.beforePid = pid;
      Object.assign(m, { threadsBefore: c.threads, providersBefore: c.providers, versionBefore: c.version });
    },
    async end(ctx, m) {
      if (ctx.step?.id === 'A7' && m.askedAt) m.restarted = Date.now() - os.uptime() * 1000 >= Date.parse(m.askedAt) - 2000;
      const c = await counts();
      if (c) { Object.assign(m, { threadsAfter: c.threads, providersAfter: c.providers, versionAfter: c.version }); await lookAtPackage(ctx); }
    },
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
    const desktop = desktopOf(ctx);
    if (!desktop || desktop === 'unknown') return;
    const dir = path.join(desktop, '验收文件夹'), had = fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true });
    if (!had) ctx.made('dir', dir);
    for (const name of CLOUD) try { fs.copyFileSync(path.join(HERE, 'samples', SAMPLES.files.word), path.join(dir, name), fs.constants.COPYFILE_EXCL); ctx.made('file', path.join(dir, name)); } catch { /* there already */ }
    ctx.model.set({ cloudDir: dir });
    say('  ' + dir);
  } },
  deep: {
    async start(ctx, m) {
      const dir = await makeLong(ctx, 300, m);
      try { if (!fs.existsSync(path.join(dir, NOTE))) fs.writeFileSync(path.join(dir, NOTE), NOTE_TEXT); } catch { say(t('  这个深文件夹建不出来。', '  The deep folder could not be made.')); }
      ctx.model.set({ deepRead: null, deepFound: null });
    },
    end: (ctx, m) => heard({ deepRead: 'deepRead', deepFound: 'deepFound' }).end(ctx, m),
  },
  long80: { start: async (ctx, m) => { ctx.longTarget = await makeLong(ctx, 80, m); } },
  long110: { start: async (ctx, m) => { ctx.longTarget = await makeLong(ctx, 110, m); } },
};
// What the practice model got from the tools in this step: { field of the record: field of the model }.
function heard(fields) {
  return {
    start: ctx => ctx.model.set(Object.fromEntries(Object.values(fields).map(k => [k, null]))),
    end(ctx, m) {
      for (const [field, k] of Object.entries(fields)) if (ctx.model.seen[k]) m[field] = ctx.model.seen[k];
      m.asked = Object.values(fields).some(k => ctx.model.seen[k]);
    },
  };
}
async function makeLong(ctx, length, m) {
  const dir = longFolder(length);
  // The first folder of the way that is not there yet is ours, with all below it.
  let first = '';
  for (let at = dir; path.basename(at) && !fs.existsSync(at); at = path.dirname(at)) first = at;
  if (first && first.includes('ruyi-check-long')) ctx.made('whole', first);
  try { fs.mkdirSync(dir, { recursive: true }); m.pathLength = dir.length; ctx.made('long', dir); } catch { /* shown below anyway */ }
  say('  ' + dir);
  await offer(ctx, dir);
  return dir;
}
// Programs seen while Ruyi ran that still run: what is left to go by when Windows does not answer.
const stillAlive = ctx => [...ctx.known.keys()].filter(alive).length;
// The programs of Ruyi that are left. "unknown" when nothing could be counted, never 0 then.
async function leftOver(ctx) {
  const seen = await sample(ctx);
  return collect.gates.int(seen.processes, 1e6);
}

// ── the facts in words ────────────────────────────────────────────────────────────────────────────────────────────────
// Each line with what computer A, B or C should have (plan 163, chapter 1); a line that differs is marked.
function showFacts(ctx) {
  const f = gather.facts(ctx.facts), { system: s, hardware: h, runtime: r, places: p, rights: q, network: n } = f, c = ctx.record.computer;
  const yes = v => (v === true ? t('是', 'yes') : v === false ? t('否', 'no') : t('不知道', 'unknown'));
  const cards = h.gpus.map(g => g.name).join(', ') || t('不知道', 'unknown');
  const line = (label, value, want, good) => say(`  ${label}${t('：', ': ')}${value}` + (want ? t(`（应该是 ${want}）`, ` (should be ${want})`) + (good ? '' : t('  ← 和要求不一样', '  <- not as it should be')) : ''));
  line('Windows', s.major, c === 'A' ? '10' : c === 'B' ? '11' : '', s.major === (c === 'A' ? 10 : 11));
  line(t('内存', 'Memory'), typeof h.memoryMb === 'number' ? Math.round(h.memoryMb / 1024) + ' GB' : h.memoryMb, c === 'A' ? '8 GB' : '', h.memoryMb > 6500 && h.memoryMb < 9000);
  line(t('账户', 'Account'), q.administratorAccount === true ? t('管理员账户', 'administrator') : q.administratorAccount === false ? t('标准账户', 'standard user') : t('不知道', 'unknown'), c === 'A' ? t('标准账户', 'standard user') : '', q.administratorAccount === false);
  line(t('网络', 'Network'), n.online === true ? t('联网', 'online') : n.online === false ? t('断网', 'offline') : t('不知道', 'unknown'), c === 'A' ? t('断网', 'offline') : c === 'B' ? t('联网', 'online') : '', n.online === (c === 'B'));
  line(t('用户名带中文', 'Chinese letters in the user name'), yes(p.userNameHasChinese), c === 'B' ? '' : t('是', 'yes'), p.userNameHasChinese === true);
  line(t('用户名带空格', 'Space in the user name'), yes(p.userNameHasSpace), c === 'A' ? t('是', 'yes') : '', p.userNameHasSpace === true);
  line(t('显卡', 'Graphics card'), cards, c === 'B' ? 'NVIDIA' : c === 'C' ? 'AMD' : '', (c === 'B' ? /nvidia|geforce|quadro/i : /amd|radeon/i).test(cards));
  line(t('桌面在 OneDrive', 'Desktop in OneDrive'), yes(p.desktopInOneDrive), c === 'B' ? t('是', 'yes') : '', p.desktopInOneDrive === true);
  const missing = report.VC.filter(name => r[name] === false);
  line(t('微软运行库', 'Microsoft runtime'), report.VC.some(name => r[name] === 'unknown') ? t('不知道', 'unknown') : missing.length ? t('缺 ', 'missing ') + missing.join(', ') : t('齐全', 'complete'));
  line('WebView2', r.webview2 === 'unknown' ? t('没有查到', 'not found') : r.webview2);
  line('Python', yes(r.python));
  line(t('中文声音 / 英文声音', 'Chinese / English voices'), `${r.voicesZh} / ${r.voicesEn}`);
}

// ── one step ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const SILENT = ['wordRead', 'excelRead', 'pdfRead', 'screenRead', 'cloudRead', 'cloud2Read', 'deepRead', 'deepFound'];
// What the check itself saw otherwise than "right": the fields that say so.
function against(m, step = {}) {
  const bad = [];
  if (m.missing > 0 && !step.tooLong) bad.push(t(`少了 ${m.missing} 个文件`, `${m.missing} files are missing`));
  if (m.wrongSize > 0) bad.push(t(`${m.wrongSize} 个文件大小不对`, `${m.wrongSize} files have another size`));
  if (m.packageFound === false && m.zipSeen && !step.tooLong) bad.push(t('没能把解压出来的文件夹和 ZIP 对上', 'the extracted folder could not be compared with a ZIP'));
  if (step.id === '2' && m.packageKind === 'previous') bad.push(t('解压的是上一版', 'the previous version was extracted'));
  if ((step.id === '3' && m.packageKind === 'previous') || (step.id === 'C9' && m.versionAfter !== undefined && m.versionAfter !== 'unknown' && m.versionAfter === m.versionBefore)) bad.push(t('现在开着的还是上一版', 'the previous version is still the one running'));
  if (m.asked === false) bad.push(t('练习模型没有收到这一步要发的话，或没等到工具的结果', 'the practice model did not get what this step sends, or no tool result'));
  if (m.toolOk === false) bad.push(t('练习模型没有收到写成文件的结果', 'no file was written through Ruyi'));
  if (m.fileBytesRight === false) bad.push(t('这一步的文件没写出来，或内容不对', 'the file of this step is not there or differs'));
  if (SILENT.some(k => m[k] === 'silent') || ['cloudRead', 'deepRead', 'deepFound'].some(k => m[k] === 'told')) bad.push(t('有内容没有读到或搜到', 'something was not read or not found'));
  if (m.shell === 'none') bad.push(t('如意没有在运行', 'Ruyi is not running'));
  if (m.threadsAfter < m.threadsBefore) bad.push(t('线程比原来少了', 'there are fewer threads than before'));
  if (m.providersAfter < m.providersBefore) bad.push(t('服务商比原来少了', 'there are fewer providers than before'));
  if (m.runsThere === false) bad.push(t('长文件夹里的如意没有在运行', 'the Ruyi of the long folder is not running'));
  if (m.restarted === false) bad.push(t('看不出电脑重新启动过', 'the computer does not seem to have been restarted'));
  if (m.processesLeft > 0) bad.push(t(`还有 ${m.processesLeft} 个如意的程序没退出`, `${m.processesLeft} programs of Ruyi are still running`));
  if (m.dedicatedInDocuments === false) bad.push(t('工作文件夹不是“文档”里的如意工作区', 'the work folder is not the one under Documents'));
  if (m.backupGaps > 0) bad.push(t(`备份缺了 ${m.backupGaps} 项`, `the backup misses ${m.backupGaps} items`));
  return bad;
}
const contradicted = (m, step) => against(m, step).length > 0;
const RESULTS = { right: ['对', 'right'], wrong: ['不对', 'not right'], skip: ['跳过', 'skipped'] };

async function askReason() {
  say('');
  const why = await prompt(t('哪里不对？ ', 'What was wrong? ') + STEPS.reasons.map(r => `${r.key} ${r[lang]}`).join('  ') + t('  0 跳过这一步', '  0 skip the step') + ' >', [...STEPS.reasons.map(r => r.key), '0']);
  return STEPS.reasons.find(r => r.key === why)?.value || null;
}
// Returns true when the person wants to do the step again.
async function runStep(ctx, step, redo) {
  const record = ctx.record;
  let entry = record.steps.find(s => s.id === step.id);
  if (!entry) record.steps.push(entry = { id: step.id, result: 'open', reason: 'none', seconds: 0, answers: [], measure: {}, samples: [] });
  // Done again: what was recorded stays in the record until there is a new result.
  const kept = redo ? entry : null;
  if (kept) {
    const had = kept.measure;
    entry = { ...kept, result: 'open', reason: 'none', answers: [], samples: [...kept.samples], measure: Object.fromEntries(['threadsBefore', 'providersBefore', 'versionBefore', 'stateBefore', 'askedAt'].filter(k => had[k] !== undefined).map(k => [k, had[k]])) };
    delete entry.contradicted;
  }
  const own = step[lang], m = entry.measure, before = entry.seconds;
  const text = { do: (own['do' + record.computer] || own.do).replace('{package}', t(' 如意 ', 'Ruyi ') + (record.computer === 'B' ? 'Slim' : 'Full') + t(' ', '')), see: own.see };
  Object.assign(ctx, { began: Date.now(), longTarget: '', woke: 0, seenAt: 0, step, clipped: false });
  say(`\n──────── [${step.id}] ${step.star ? '★ ' : ''}${t('约', 'about')} ${step.minutes} ${t('分钟', 'min')} ────────`);
  say(t('做什么：', 'Do: ') + text.do);
  say(t('该看到：', 'Expect: ') + text.see);
  if (step.probes.includes('model')) { say(t('  练习模型的地址：', '  Address of the practice model: ') + ctx.model.url); await offer(ctx, ctx.model.url); }
  const probes = step.probes.map(n => PROBES[n]);
  const safely = async (fn, ...args) => { try { await fn?.(...args); } catch (error) { if (process.env.RUYI_CHECK_DEBUG) say(String(error?.stack)); /* a question that fails leaves its field away */ } };
  // A value that the record does not take is dropped with all the measures of this look, never written.
  const measuring = async stage => {
    for (const probe of probes) { const copy = structuredClone(m); await safely(probe[stage]?.bind(probe), ctx, copy); try { report.validate(copy, report.MEASURE, RECORD_OPTIONS); Object.assign(m, copy); } catch { m.refused = true; } }
    await safely(save, ctx);
  };
  await measuring('start');
  if (step.send) { say(t('  要发送的话：', '  To send: ') + step.send.map(x => x[lang]).join('  /  ')); await offer(ctx, step.send[0][lang]); }
  if (step.paste) await offer(ctx, step.paste[lang]);

  let running = true, warned = false, gone = new Set();
  const watching = (async () => {
    while (running) {
      await measuring('watch');
      if (!warned && Date.now() - ctx.began > step.minutes * 120000) { warned = true; say(t('  已经超过两倍时间。可以按 0 跳过。', '  More than twice the time. You may press 0 to skip.')); }
      for (let waited = 0; running && waited < POLL; waited += 100) await sleep(100);
    }
  })();
  const sampling = (async () => {
    while (running) {
      await safely(async () => {
        const seen = await sample(ctx);
        // gone: the server, the window program and components that ran at the look before and do not now.
        const pids = new Set(seen.list.filter(p => p.main).map(p => p.pid));
        const one = { freeMemoryMb: collect.gates.int(seen.freeMemoryMb, 1e7), processes: collect.gates.int(seen.processes, 1e7), memoryMb: collect.gates.int(seen.memoryMb, 1e7), gpuMemoryMb: await gpuMemory(), gone: [...gone].filter(p => !pids.has(p)).length };
        gone = pids;
        if (entry.samples.length < 400) entry.samples.push(one);
      });
      for (let waited = 0; running && waited < SAMPLE_EVERY; waited += 100) await sleep(100);
    }
  })();

  let keep = false;
  try {
    entry.answers = [];
    const first = await prompt(kept ? t('按键：1 对   2 不对   0 不重做，保留刚才的 >', 'Keys: 1 right   2 not right   0 keep what was recorded >') : t('按键：1 对   2 不对   0 跳过 >', 'Keys: 1 right   2 not right   0 skip >'), ['1', '2', '0']);
    keep = Boolean(kept) && first === '0';
    let result = { 1: 'right', 2: 'wrong', 0: 'skip' }[first];
    let reason = 'none';
    if (result === 'wrong') { reason = await askReason(); if (!reason) result = 'skip'; }
    for (const question of step.ask) {
      if (result === 'skip' || keep) break;
      const key = await prompt('? ' + question[lang] + '   ' + question.answers.map(a => `${a.key} ${a[lang]}`).join('  ') + t('   0 跳过这一步', '   0 skip the step') + ' >', [...question.answers.map(a => a.key), '0']);
      if (key === '0') result = 'skip'; else entry.answers.push({ q: question.id, a: Number(key) });
    }
    if (result === 'skip') { entry.answers = []; reason = 'none'; }
    entry.result = result; entry.reason = reason;
  } finally {
    running = false;
    say(t('正在核对，请等一下…', 'Checking, please wait...'));
    await Promise.all([watching, sampling]);
    entry.seconds = before + Math.round((Date.now() - ctx.began) / 1000);
    await safely(save, ctx);
  }
  if (keep) return false;
  await measuring('end');
  await safely(sample, ctx);
  if (kept) takeOver(ctx, step, kept.measure, m);
  const server = runtime();
  ctx.servers = { ...ctx.servers, [step.id]: server ? `${server.pid}|${server.startedAt}` : '' };
  if (ctx.online !== undefined) entry.online = ctx.online;
  record.steps[record.steps.findIndex(s => s.id === step.id)] = entry;
  const bad = entry.result === 'skip' ? [] : against(m, step);
  // The mark is for "right" that the check saw otherwise: there the two disagree.
  const mark = () => { entry.contradicted = entry.result === 'right' && bad.length > 0; save(ctx); };
  mark();
  const asked = entry.contradicted;
  say((bad.length ? t('  程序核对到：', '  The check saw: ') + bad.join(t('；', '; ')) + '\n' : '') + t('记下了：', 'Recorded: ') + t(...RESULTS[entry.result]));
  const key = await prompt(asked ? t('按回车照记“对”，按 2 改记“不对”，按 9 重做这一步 >', 'Enter to keep "right", 2 for "not right", 9 to do the step again >')
    : t('按回车继续，按 9 重做这一步 >', 'Enter to go on, 9 to do the step again >'), asked ? ['enter', '2', '9'] : ['enter', '9']);
  if (key === '9') return true;
  if (key === '2') {
    const reason = await askReason();
    entry.result = reason ? 'wrong' : 'skip'; entry.reason = reason || 'none';
    if (!reason) entry.answers = [];
    mark();
  }
  return false;
}
// Done again while the same Ruyi keeps running, the times of its start cannot be measured again: the earlier ones stay.
function takeOver(ctx, step, had, m) {
  const rt = runtime();
  if (!rt || (ctx.servers?.[step.id] ?? `${rt.pid}|${rt.startedAt}`) !== `${rt.pid}|${rt.startedAt}`) return;
  for (const k of ['answerSeconds', 'windowSeconds', 'readySeconds']) if (m[k] === undefined && had[k] !== undefined) m[k] = had[k];
  if (m.secondStartSeconds === undefined && had.secondStartSeconds !== undefined) for (const k of ['processesLeft', 'secondStartSeconds', 'threadsAfter']) if (had[k] !== undefined) m[k] = had[k];
}

// ── the run ───────────────────────────────────────────────────────────────────────────────────────────────────────────
function save(ctx) {
  const done = ctx.record.steps.filter(s => s.result !== 'open'), many = what => done.filter(what).length;
  ctx.record.totals = { right: many(s => s.result === 'right'), wrong: many(s => s.result === 'wrong'), skip: many(s => s.result === 'skip'),
    contradicted: many(s => s.contradicted), silent: many(s => SILENT.some(k => s.measure[k] === 'silent')) };
  ctx.text = report.textOfRecord(ctx.record, RECORD_OPTIONS);
  // Held by another program for longer than the tries: the next look writes it.
  try { report.writeRecord(ctx.file, ctx.record, RECORD_OPTIONS); ctx.unsaved = false; } catch (error) { if (!report.HELD.includes(error.code)) throw error; ctx.unsaved = true; }
}
const recordFolder = () => path.join(HERE, 'record');
function unfinished(computer) {
  const names = inside(recordFolder()).map(e => e.name).filter(n => n.startsWith(`ruyi-check-${computer}-`) && n.endsWith('.json')).sort().reverse();
  for (const name of names) {
    const record = report.readRecord(path.join(recordFolder(), name), RECORD_OPTIONS);
    if (record && !record.finished && !record.abandoned) return { file: path.join(recordFolder(), name), record };
  }
  return null;
}

// ── what the check made on this computer ──────────────────────────────────────────────────────────────────────────────
// Kept beside the record (it holds paths, and stays here): { files: [{ path, sha }], dirs: [{ path, whole }] }.
const madeFile = () => path.join(recordFolder(), 'made.json');
const madeList = () => ({ files: [], dirs: [], long: [], ...json(madeFile(), {}) });
function noteMade(kind, target) {
  const made = madeList();
  if (kind === 'long') { if (!made.long.includes(target)) made.long.push(target); }
  else {
    const list = kind === 'file' ? made.files : made.dirs;
    const entry = kind === 'file' ? { path: target, sha: sha(target) } : { path: target, whole: kind === 'whole' };
    const at = list.findIndex(x => x.path === target);
    if (at < 0) list.push(entry); else list[at] = entry;
  }
  saveMade(made);
}
function saveMade(made) { fs.mkdirSync(recordFolder(), { recursive: true }); fs.writeFileSync(madeFile(), JSON.stringify(made)); }
// Our own long folder, or one inside it, that the check made.
const wholeOf = made => made.dirs.filter(d => d.whole && d.path.split(path.sep).includes('ruyi-check-long') && fs.existsSync(d.path));
const under = (root, file) => { const rel = path.relative(root, file); return rel !== '' && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel) ? rel : ''; };
function filesUnder(dir, out = []) {
  for (const e of inside(dir)) { if (e.isDirectory()) filesUnder(path.join(dir, e.name), out); else if (out.length < 100000) out.push(path.join(dir, e.name)); }
  return out;
}
// Files in the long folders that neither a Ruyi ZIP nor the check put there.
function othersIn(made, zipFiles) {
  const names = new Map();
  for (const zip of zipFiles) try {
    for (const e of zips.entries(zip)) if (!e.directory) for (const n of [e.name, e.name.slice(e.name.indexOf('/') + 1)]) names.set(n.toLowerCase().replaceAll('/', path.sep), e.size);
  } catch { /* a broken ZIP names nothing */ }
  const ours = file => /[\\/]__pycache__[\\/].*\.pyc$/i.test(file) || (made.long || []).some(root => {
    const rel = under(root, file).toLowerCase();
    return rel === NOTE || (rel && names.get(rel) === fs.statSync(file).size);
  });
  return wholeOf(made).flatMap(d => filesUnder(d.path)).filter(file => !ours(file));
}
// Is a program running out of one of the long folders?
async function runningIn(made) {
  const rt = runtime(), server = rt ? (await facts({ serverPid: rt.pid })).serverFolder || '' : '';
  for (const d of wholeOf(made)) if ((server && (server === d.path || under(d.path, server))) || (await facts({ root: d.path })).processes > 0) return true;
  return false;
}
// Removes exactly what is listed: a file only while its bytes are ours, a folder only when empty, and whole only our own long
// folder, which is renamed first: while a program uses it that fails, and nothing of it is removed. Returns what is left;
// why gets the reason of each.
function cleanUp(made, { keepWhole = false, why = new Map() } = {}) {
  const left = [], stays = (item, reason) => { left.push(item); why.set(item, reason); };
  for (const d of wholeOf(made)) {
    if (keepWhole) { stays(d.path, t('里面有别的文件，按你选的留着', 'it holds other files and was kept as you chose')); continue; }
    const away = `${d.path}.delete-${process.pid}`;
    try { fs.renameSync(d.path, away); } catch { stays(d.path, t('有程序还在用它，关掉以后再删', 'a program still uses it')); continue; }
    try { fs.rmSync(away, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { stays(away, t('有一部分删不掉', 'a part could not be removed')); }
  }
  for (const f of made.files) {
    if (!fs.existsSync(f.path)) continue;
    try { if (sha(f.path) !== f.sha) { stays(f.path, t('内容改过了', 'its content was changed')); continue; } fs.unlinkSync(f.path); } catch { stays(f.path, t('删不掉', 'it could not be removed')); }
  }
  for (const d of made.dirs.filter(d => !d.whole)) if (fs.existsSync(d.path)) try { fs.rmdirSync(d.path); } catch { stays(d.path, t('里面还有别的东西', 'it is not empty')); }
  return left;
}
// 1: remove; asks again while a program runs out of a long folder, and once more when other files stand in it.
async function removeMade(ctx, made) {
  while (await runningIn(made)) {
    if (await prompt(t('长文件夹里的如意（或别的程序）还开着。先关掉它，再按 1；按 2 全部留着 >', 'A program still runs out of the long folder. Close it, then press 1; 2 keeps everything >'), ['1', '2']) === '2') return null;
  }
  const others = othersIn(made, findZips(searchRoots(ctx)));
  let keepWhole = false;
  if (others.length) {
    say(t(`长文件夹里有 ${others.length} 个不是验收包建的、也不是如意 ZIP 里的文件：`, `${others.length} files in the long folder were not made by the check and are in no Ruyi ZIP:`));
    for (const file of others.slice(0, 10)) say('  ' + file);
    keepWhole = await prompt(t('1 连它们一起删掉  2 整个长文件夹留着 >', '1 delete them too  2 keep the whole long folder >'), ['1', '2']) === '2';
  }
  const why = new Map();
  return { left: cleanUp(made, { keepWhole, why }), why };
}
async function offerCleanUp(ctx) {
  const made = madeList();
  const key = await prompt(t('\n验收建的文件（样例、练习文件、长文件夹）：1 删掉  2 留着 >', '\nThe files the check made (samples, practice file, long folders): 1 delete  2 keep >'), ['1', '2']);
  const done = key === '1' ? await removeMade(ctx, made) : null;
  const left = done ? done.left : [...made.dirs, ...made.files].map(x => x.path).filter(p => fs.existsSync(p));
  // What is still there stays listed: the next run can finish.
  if (done) {
    const still = x => fs.existsSync(x.path);
    const rest = { files: made.files.filter(still), dirs: made.dirs.filter(still), long: made.long.filter(p => fs.existsSync(p)) };
    if (rest.files.length || rest.dirs.length) saveMade(rest); else try { fs.unlinkSync(madeFile()); } catch { /* none */ }
  }
  say(t('还留在这台电脑上的：', 'Still on this computer:'));
  for (const item of left) say('  ' + item + (done?.why.get(item) ? t(`（${done.why.get(item)}）`, ` (${done.why.get(item)})`) : ''));
  say('  ' + HERE + t('（发走记录以后整个删掉）', ' (delete the folder after sending the record)'));
  say(t('  如意设置里练习模型的服务商（地址 ', '  The practice model among the providers in Ruyi settings (address ') + ctx.model.url + t('）：请在“设置 → 模型与服务 → 服务商”里删掉，并选回你自己的模型。', '): remove it there and choose your own model again.'));
}

async function main() {
  keys.open();
  lang = (await prompt('1 中文   2 English >', ['1', '2'])) === '1' ? 'zh' : 'en';
  const computer = 'ABC'[Number(await prompt(t('这是哪台电脑？ 1 A（全新 Windows 10）  2 B（英伟达）  3 C（AMD） >', 'Which computer is this? 1 A (fresh Windows 10)  2 B (NVIDIA)  3 C (AMD) >'), ['1', '2', '3'])) - 1];
  let ctx = null;
  const open = unfinished(computer);
  if (open) {
    if ((await prompt(t('上次没有做完。 1 接着做  2 从头来 >', 'The last run was not finished. 1 go on  2 start again >'), ['1', '2'])) === '1') ctx = open;
    else report.writeRecord(open.file, { ...open.record, abandoned: true }, RECORD_OPTIONS);
  }
  say(t('正在问 Windows 这台电脑的情况…', 'Asking Windows about this computer...'));
  const raw = await facts();
  if (!raw.system) say(t('Windows 没有回答这些问题；记录里写“不知道”，验收照常做。', 'Windows did not answer; the record says unknown and the check goes on.'));
  const resumed = Boolean(ctx);
  if (!ctx) {
    const stamp = now().replace(/[-:]/g, '').replace('Z', '');
    ctx = { file: path.join(recordFolder(), `ruyi-check-${computer}-${stamp}.json`), record: {
      format: 'ruyi-check', formatVersion: 1, computer, language: lang, startedAt: now(), finished: false,
      check: { version: collect.gates.version(META.version) }, ruyi: { version: 'unknown', serverSha256: 'unknown', zipSha256: 'unknown', zipBytes: 'unknown' }, ...gather.facts(raw), packages: [], steps: [],
    } };
  }
  ctx.record.factsAvailable = Boolean(raw.system);
  Object.assign(ctx, { facts: raw, screenWord: '青竹' + String(100 + crypto.randomInt(900)), hashes: new Map(), known: new Map(), workFolder, made: noteMade });
  const portFile = path.join(recordFolder(), 'practice-port.txt');
  const lastPort = Number(resumed ? read(portFile) : 0) || 0;
  ctx.model = await startModelThread({ secrets: SAMPLES.secrets, files: SAMPLES.files, screenWord: ctx.screenWord, port: lastPort });
  fs.mkdirSync(recordFolder(), { recursive: true });
  fs.writeFileSync(portFile, String(ctx.model.port));
  if (lastPort && lastPort !== ctx.model.port) say(t('练习模型换了地址，请在如意的设置里换成：', 'The practice model has a new address. Change it in Ruyi settings to: ') + ctx.model.url);
  const cloud = desktopOf(ctx);
  if (cloud && cloud !== 'unknown') ctx.model.set({ cloudDir: path.join(cloud, '验收文件夹') });
  try {
    await lookAtPackage(ctx, { zip: false });
    ctx.record.language = lang;
    save(ctx);
    for (const id of STEPS.order[computer]) {
      const step = STEPS.steps.find(s => s.id === id);
      if (ctx.record.steps.some(s => s.id === id && s.result !== 'open')) continue;
      for (let redo = false; await runStep(ctx, step, redo); redo = true);
    }
    ctx.record.finished = true; ctx.record.finishedAt = now();
    save(ctx);
    while (ctx.unsaved) { await prompt(t('记录文件正被别的程序占着。关掉那个程序后按回车 >', 'Another program holds the record file. Close it and press Enter >'), ['enter']); save(ctx); }
    const { right, wrong, skip, contradicted: otherwise } = ctx.record.totals;
    say('\n════════');
    // The short summary first, then the whole record to read through.
    for (const s of ctx.record.steps) say(`  [${s.id}] ${t(...RESULTS[s.result])}${s.contradicted ? t('（程序核对到不一样）', ' (the check saw otherwise)') : ''}`);
    say(t(`对 ${right} 步，不对 ${wrong} 步，跳过 ${skip} 步；程序核对到不一样的 ${otherwise} 步。`, `${right} right, ${wrong} not right, ${skip} skipped; ${otherwise} where the check saw otherwise.`));
    say('');
    say(ctx.text);
    say(t('记录文件在这里，看一遍，把这一个文件发出来：', 'The record is here. Read it and send this one file:'));
    say(ctx.file);
    await offerCleanUp(ctx);
  } finally { await ctx.model.close(); }
}

// Only the short sentence with a code: an error text could show paths.
function failedRun(error) {
  say(t('\n验收程序出错了。再打开一次可以接着做。', '\nThe check program failed. Run it again to go on.') + ' (' + (error?.code || error?.name || 'error') + ')');
  if (process.env.RUYI_CHECK_DEBUG) say(String(error?.stack));
  process.exitCode = 1;
}
function run() {
  for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, error => { failedRun(error); process.exit(1); });
  return main().catch(error => {
    if (error instanceof Interrupted) say(t('\n停在这里了。下次打开“开始验收.cmd”，从这一步接着做。', '\nStopped here. Run 开始验收.cmd again to go on from this step.'));
    else failedRun(error);
  }).finally(() => { keys.close(); closeShell(); });
}
if (require.main === module) run();
module.exports = { PROBES, STEPS, keys, runStep, keyOf, facts, clipText, chooseZip, currentZips, contradicted, cleanUp, othersIn, runningIn, sha };
