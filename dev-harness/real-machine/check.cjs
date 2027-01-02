'use strict';
// The check program of a real computer. It shows one step at a time, times it, takes the keys 1 right, 2 not right, 0 skip,
// looks at the computer and at Ruyi while the step runs, and writes the record through report.cjs, the only writer.
// Built-in modules only and nothing of the Ruyi package: it also has to work when that package is broken.
// Run it again after an interruption (or a restart of the computer) and it goes on where it stopped.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), http = require('node:http'), net = require('node:net'), crypto = require('node:crypto');
const report = require('./report.cjs'), collect = require('./collect.cjs'), zips = require('./zip-read.cjs');
const { startModelThread, CLOUD, cloudText, NOTE, NOTE_TEXT, HEADER, WRITE_FILE, writeText } = require('./practice-model.cjs');

const HERE = __dirname, POLL = Number(process.env.RUYI_CHECK_POLL_MS) || 2000, SAMPLE_EVERY = Number(process.env.RUYI_CHECK_SAMPLE_MS) || 10000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; } };
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const STEPS = json(path.join(HERE, 'steps.json'));
const META = json(path.join(HERE, 'meta.json'), {});   // written by the packing script: version and the list of the published ZIPs
const LISTS = META.packages || [];
const SAMPLES = json(path.join(HERE, 'samples', 'samples.json'), { secrets: {}, files: {} });
const NEVER = [os.hostname(), (() => { try { return os.userInfo().username; } catch { return ''; } })()];
const RECORD_OPTIONS = { never: NEVER };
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
const facts = sample => put(sample ? { sample: true, root: sample.root || '', serverPid: sample.serverPid || 0, known: sample.known || '' } : {});
// Into the clipboard, for the person to paste: only at a real console window (a test does not touch the clipboard).
const clipText = (text, dry = false) => put({ clip: text, dry });
const clip = async text => Boolean(process.stdin.isTTY) && (await clipText(text)).copied === true;
async function offer(ctx, text) {
  if (ctx.clipped) return;
  ctx.clipped = true;
  if (await clip(text)) say(t('  （已经复制好了，直接粘贴：）', '  (copied, just paste:)') + ' ' + text); else ctx.clipped = false;
}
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
// The packing script stored the name, checksum and files (with sizes) of every published ZIP: the folder on this computer is
// compared with that list, wherever the ZIP itself is.
const searchRoots = ctx => [path.dirname(HERE), ownHome() ? ctx.facts.private?.desktop : '', path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Downloads'), path.join(os.homedir(), 'RuyiApp'), ownHome() ? path.join(process.env.SystemDrive || 'C:', '\\Ruyi') : '']
  .filter((dir, i, all) => dir && dir !== 'unknown' && all.indexOf(dir) === i);
const inside = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isPackage = dir => fs.existsSync(path.join(dir, 'app', 'server.js')) && fs.existsSync(path.join(dir, 'Start-Workbench.cmd'));
function findPackages(roots) {
  const found = [];
  const walk = (dir, depth) => { if (isPackage(dir)) found.push(dir); else if (depth) for (const e of inside(dir)) if (e.isDirectory() && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth - 1); };
  for (const root of roots) walk(root, 2);
  const changed = dir => { try { return fs.statSync(path.join(dir, 'app', 'server.js')).ctimeMs; } catch { return 0; } };
  return found.sort((a, b) => changed(b) - changed(a));
}
const withSubfolders = dir => (fs.existsSync(dir) ? [dir, ...inside(dir).filter(e => e.isDirectory()).map(e => path.join(dir, e.name))] : []);
const versionOf = dir => collect.gates.version(String(json(path.join(dir, 'package.json'), {}).version || ''));
// The list and folder that differ least; of two that differ equally the larger list (Slim is a part of Full).
const closest = (lists, folders) => folders.flatMap(folder => lists.map(list => ({ folder, list, ...zips.compare(list.files, folder) })))
  .sort((a, b) => a.missing + a.wrongSize - b.missing - b.wrongSize || b.files - a.files)[0] || null;
const hashFile = file => new Promise(resolve => { const h = crypto.createHash('sha256'); fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', () => resolve('unknown')); });
// A preview comes before the version it is a preview of.
const order = v => (v.includes('-') ? v : v + '-z');
const older = (a, b) => a !== 'unknown' && b !== 'unknown' && order(a).localeCompare(order(b), undefined, { numeric: true }) < 0;
// Compares the folder of Ruyi on this computer. wanted: the lists a step expects (step 2 and C2). target: the long folder the
// person extracted into. Only a folder that is a package is remembered in the record.
async function lookAtPackage(ctx, { wanted = null, target = '', running = true, keep = true } = {}) {
  if (running && !target && runtime()) await sample(ctx);
  const own = running && runtime() && ctx.serverFolder && isPackage(ctx.serverFolder) ? ctx.serverFolder : '';
  const roots = searchRoots(ctx);
  // Explorer names the extracted folder like the ZIP; half extracted it may not look like a package yet.
  // A folder named like the ZIP goes first: a complete Full folder elsewhere holds every file of Slim, too.
  const named = (wanted || []).flatMap(l => roots.flatMap(r => withSubfolders(path.join(r, l.name.replace(/\.zip$/i, '')))));
  const folders = target ? withSubfolders(target) : own && !wanted ? [own] : named.length ? named : findPackages(roots);
  const lists = wanted || LISTS.filter(l => folders[0] && l.version === versionOf(folders[0]));
  const pick = closest(lists, wanted ? folders : folders.slice(0, 1));
  const dir = pick ? pick.folder : folders.find(isPackage) || '';
  if (!keep || !isPackage(dir)) return { pick, own: Boolean(own) && dir === own };
  ctx.packageDir = dir;
  const version = versionOf(dir), kind = older(version, collect.gates.version(META.version)) ? 'previous' : pick?.list.kind || 'unknown';
  const entry = { kind, version, zipSha256: pick ? pick.list.sha256 : 'unknown', serverSha256: await hashFile(path.join(dir, 'app', 'server.js')) };
  const list = ctx.record.packages || (ctx.record.packages = []);
  if (list.length < 8 && !list.some(p => p.serverSha256 === entry.serverSha256 && p.zipSha256 === entry.zipSha256)) list.push(entry);
  return { pick, entry, own: dir === own };
}

// ── the processes of Ruyi ─────────────────────────────────────────────────────────────────────────────────────────────
// Asks Windows for them and remembers each one seen with its start time, for the time when Ruyi has been closed.
async function sample(ctx) {
  const rt = runtime(), own = rt && ctx.serverFolder && isPackage(ctx.serverFolder) ? ctx.serverFolder : '';
  const ask = root => facts({ root, serverPid: rt?.pid, known: [...ctx.known].slice(-200).map(([pid, p]) => `${pid}:${p.start}`).join(',') });
  let root = own || ctx.packageDir || '', list = await ask(root);
  // The folder of the Ruyi that answers now, also when it is the one already looked at (on computer C it changes).
  if (list.serverFolder && isPackage(list.serverFolder)) { ctx.serverFolder = list.serverFolder; if (list.serverFolder !== root) list = await ask(list.serverFolder); }
  const members = String(list.members || '').split(',').filter(Boolean).map(x => x.split(':').map(Number)).map(([pid, start]) => ({ pid, start }));
  for (const p of members) ctx.known.set(p.pid, p);
  if (rt && !ctx.known.has(rt.pid)) ctx.known.set(rt.pid, { pid: rt.pid, start: 0 });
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
async function statusFacts() { const raw = await status(); return raw ? collect.status(raw) : null; }
const workFolder = async () => { const raw = await status(); return String(raw?.config?.defaultWorkspace || ''); };

const desktopOf = ctx => (ownHome() ? ctx.facts.private?.desktop : path.join(os.homedir(), 'Desktop'));
const read = file => { try { return fs.readFileSync(file); } catch { return null; } };

const PROBES = {
  facts: { start(ctx) { showFacts(ctx); } },
  unzip: { async end(ctx, m) {
    const wanted = LISTS.filter(l => l.version === META.version && l.kind === (ctx.record.computer === 'B' ? 'slim' : 'full'));
    const { pick, entry } = await lookAtPackage(ctx, { wanted, target: ctx.longTarget, running: Boolean(ctx.step?.probes.includes('close')) });
    m.packageFound = Boolean(pick);
    if (!pick) return say(t('  没找到解压出来的如意文件夹。', '  The extracted Ruyi folder was not found.'));
    Object.assign(m, { files: pick.files, missing: pick.missing, wrongSize: pick.wrongSize, zipSha256: pick.list.sha256, packageKind: entry?.kind ?? pick.list.kind });
    if (pick.missing) say(t(`  解压出来的文件夹少了 ${pick.missing} 个文件（共 ${pick.files} 个）。还在解压就等它做完，再按 9。`, `  ${pick.missing} of ${pick.files} files are missing in the extracted folder. If it is still extracting, wait, then press 9.`));
  } },
  start: {
    async watch(ctx, m) {
      if (m.answerSeconds === undefined) {
        const got = await startedRuyi(ctx, ctx.began);
        if (got) m.answerSeconds = got.seconds; else await sample(ctx);   // so that a program that ends soon is remembered
      }
      if (m.shell !== 'window' && runtime() && m.answerSeconds !== undefined && (await sample(ctx)).shell === 'window') Object.assign(m, { shell: 'window', windowSeconds: Math.round((Date.now() - (ctx.firstStart || ctx.began)) / 1000) });
    },
    async end(ctx, m) {
      const s = await statusFacts();
      if (!s) { m.shell = 'none'; return; }
      if (m.answerSeconds === undefined) { const got = await startedRuyi(ctx, ctx.began); if (got) m.answerSeconds = got.seconds; }
      const at = await lookAtPackage(ctx);
      if (at.own && at.entry) m.packageKind = at.entry.kind;
      const seen = await sample(ctx);
      m.shell = seen.shell === 'window' || seen.shell === 'browser' ? seen.shell : 'unknown';
    },
  },
  model: { end(ctx, m) { m.modelRequests = ctx.model.seen.requests; } },
  notes: {
    start(ctx) { ctx.model.set({ notes: null, soundFile: path.join(HERE, 'samples', SAMPLES.files.sound || '') }); },
    end: (ctx, m) => { if (ctx.model.seen.notes) m.notesDone = ctx.model.seen.notes; m.asked = Boolean(ctx.model.seen.notes); },
  },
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
    end(ctx, m) { m.asked = Boolean(ctx.model.seen.screen); if (m.asked) m.screenRead = ctx.model.seen.screen; },
  },
  cloudread: heard({ cloudRead: 'cloudRead', cloud2Read: 'cloud2Read' }),
  // Does the Ruyi that runs now run out of the long folder?
  runsthere: { async end(ctx, m) {
    const rt = runtime(), folder = rt ? (await facts({ serverPid: rt.pid })).serverFolder : '';
    m.runsThere = Boolean(folder) && !path.relative(ctx.longTarget, folder).startsWith('..') && !path.isAbsolute(path.relative(ctx.longTarget, folder));
  } },
  semantic: {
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
  // A folder on the desktop with two documents, for dragging into Ruyi and for "free up space" of OneDrive.
  desktopfolder: { start(ctx) {
    const desktop = desktopOf(ctx);
    if (!desktop || desktop === 'unknown') return;
    const dir = path.join(desktop, '验收文件夹'), had = fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true });
    if (!had) ctx.made('dir', dir);
    for (const name of CLOUD) try { fs.writeFileSync(path.join(dir, name), cloudText(SAMPLES.secrets.word), { flag: 'wx' }); ctx.made('file', path.join(dir, name)); } catch { /* there already */ }
    ctx.model.set({ cloudDir: dir });
    say('  ' + dir);
  } },
  deep: {
    async start(ctx, m) {
      const dir = await makeLong(ctx, 300, m);
      try { if (!fs.existsSync(path.join(dir, NOTE))) fs.writeFileSync(path.join(dir, NOTE), NOTE_TEXT); } catch { say(t('  这个深文件夹建不出来。', '  The deep folder could not be made.')); }
      ctx.model.set({ deepRead: null, deepFound: null });
      ctx.deepDir = dir;
    },
    // What a thread of another folder gave says nothing about the long path: the work folder is compared first.
    async end(ctx, m) {
      const threads = (await api('/api/sessions'))?.sessions;
      if (Array.isArray(threads)) m.deepChosen = threads.some(x => x.cwd && path.relative(x.cwd, ctx.deepDir) === '');
      if (m.deepChosen === false) { delete m.deepRead; delete m.deepFound; return; }
      heard({ deepRead: 'deepRead', deepFound: 'deepFound' }).end(ctx, m);
    },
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
  const top = path.join(os.homedir(), 'ruyi-check-long');
  if (first && !under(top, first)) ctx.made('long', top);   // only a folder that was not there is ours to delete
  try { fs.mkdirSync(dir, { recursive: true }); m.pathLength = dir.length; } catch { /* shown below anyway */ }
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
  line(t('中文声音', 'Chinese voices'), r.voicesZh);
  line(t('长路径开关', 'Long path switch'), q.longPaths === true ? t('开', 'on') : q.longPaths === false ? t('关', 'off') : t('不知道', 'unknown'), c === 'C' ? t('关', 'off') : '', q.longPaths === false);
  line(t('装好 Windows 几天', 'Days since Windows was installed'), s.installedDays);
}

// ── one step ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const SILENT = ['wordRead', 'excelRead', 'pdfRead', 'screenRead', 'cloudRead', 'cloud2Read', 'deepRead', 'deepFound'];
// What the check itself saw otherwise than "right": the fields that say so.
function against(m, step = {}) {
  const bad = [];
  if (m.missing > 0) bad.push(t(`少了 ${m.missing} 个文件`, `${m.missing} files are missing`));
  if (m.wrongSize > 0) bad.push(t(`${m.wrongSize} 个文件大小不对`, `${m.wrongSize} files have another size`));
  if (m.packageFound === false) bad.push(t('没找到解压出来的文件夹', 'the extracted folder was not found'));
  if (m.deepChosen === false) bad.push(t('没有线程用下面那个深文件夹做工作文件夹', 'no thread has the deep folder as its work folder'));
  if (m.notesDone === 'told') bad.push(t('录音没有转写成', 'the recording was not transcribed'));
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
// 9 asks the same step again: nothing of it is reset, and what is measured at the key is measured anew.
async function runStep(ctx, step) {
  const record = ctx.record;
  let entry = record.steps.find(s => s.id === step.id);
  if (!entry) record.steps.push(entry = { id: step.id, result: 'open', reason: 'none', seconds: 0, answers: [], measure: {} });
  const own = step[lang], m = entry.measure, before = entry.seconds;
  const text = { do: (own['do' + record.computer] || own.do).replace('{package}', t(' 如意 ', 'Ruyi ') + (record.computer === 'B' ? 'Slim' : 'Full') + t(' ', '')), see: own.see };
  Object.assign(ctx, { began: Date.now(), longTarget: '', step, clipped: false });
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

  // Two numbers for each step: the least free memory and the most memory of Ruyi.
  async function look() {
    const seen = await sample(ctx), free = collect.gates.int(seen.freeMemoryMb, 1e7), used = collect.gates.int(seen.memoryMb, 1e7);
    if (free !== 'unknown') m.leastFreeMemoryMb = Math.min(free, m.leastFreeMemoryMb ?? free);
    if (used !== 'unknown') m.mostMemoryMb = Math.max(used, m.mostMemoryMb ?? 0);
  }
  // Watches while the person acts, until the returned function is called.
  function watch() {
    let running = true, warned = false, looked = 0;
    const done = (async () => {
      while (running) {
        await measuring('watch');
        if (Date.now() - looked >= SAMPLE_EVERY) { looked = Date.now(); await safely(look); }
        if (!warned && Date.now() - ctx.began > step.minutes * 120000) { warned = true; say(step.star ? t('  已经超过两倍时间。还在动就继续等；真的停住了再按 0。', '  More than twice the time. While something still moves, wait; press 0 only when it has stopped.') : t('  已经超过两倍时间。可以按 0 跳过。', '  More than twice the time. You may press 0 to skip.')); }
        for (let waited = 0; running && waited < POLL; waited += 100) await sleep(100);
      }
    })();
    return () => { running = false; return done; };
  }

  for (;;) {
    const stop = watch();
    try {
      entry.answers = [];
      const first = await prompt(t('按键：1 对   2 不对   0 跳过 >', 'Keys: 1 right   2 not right   0 skip >'), ['1', '2', '0']);
      let result = { 1: 'right', 2: 'wrong', 0: 'skip' }[first];
      let reason = 'none';
      if (result === 'wrong') { reason = await askReason(); if (!reason) result = 'skip'; }
      for (const question of step.ask) {
        if (result === 'skip') break;
        const key = await prompt('? ' + question[lang] + '   ' + question.answers.map(a => `${a.key} ${a[lang]}`).join('  ') + t('   0 跳过这一步', '   0 skip the step') + ' >', [...question.answers.map(a => a.key), '0']);
        if (key === '0') result = 'skip'; else entry.answers.push({ q: question.id, a: Number(key) });
      }
      if (result === 'skip') { entry.answers = []; reason = 'none'; }
      entry.result = result; entry.reason = reason;
    } finally {
      say(t('正在核对，请等一下…', 'Checking, please wait...'));
      await stop();
      entry.seconds = before + Math.round((Date.now() - ctx.began) / 1000);
      await safely(save, ctx);
    }
    await measuring('end');
    await safely(look);
    if (ctx.online !== undefined) entry.online = ctx.online;
    const bad = entry.result === 'skip' ? [] : against(m, step);
    // The mark is for "right" that the check saw otherwise: there the two disagree.
    const mark = () => { entry.contradicted = entry.result === 'right' && bad.length > 0; save(ctx); };
    mark();
    const asks = entry.contradicted;
    say((bad.length ? t('  程序核对到：', '  The check saw: ') + bad.join(t('；', '; ')) + '\n' : '') + t('记下了：', 'Recorded: ') + t(...RESULTS[entry.result]));
    const key = await prompt(asks ? t('按回车照记“对”，按 2 改记“不对”，按 9 回到这一步的提问 >', 'Enter to keep "right", 2 for "not right", 9 to be asked again >')
      : t('按回车继续，按 9 回到这一步的提问 >', 'Enter to go on, 9 to be asked again >'), asks ? ['enter', '2', '9'] : ['enter', '9']);
    if (key === '9') continue;
    if (key === '2') {
      const reason = await askReason();
      entry.result = reason ? 'wrong' : 'skip'; entry.reason = reason || 'none';
      if (!reason) entry.answers = [];
      mark();
    }
    return;
  }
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
// Kept beside the record (it holds paths, and stays here): { long: [the long folder, when it is ours], listed: [samples,
// practice file, desktop folder] }. Only the long folder is ever removed; the rest is named at the end.
const madeFile = () => path.join(recordFolder(), 'made.json');
const madeList = () => ({ long: [], listed: [], ...json(madeFile(), {}) });
function noteMade(kind, target) {
  const made = madeList(), list = kind === 'long' ? made.long : made.listed;
  if (!list.includes(target)) list.push(target);
  fs.mkdirSync(recordFolder(), { recursive: true });
  fs.writeFileSync(madeFile(), JSON.stringify(made));
}
const under = (root, file) => { const rel = path.relative(root, file); return rel !== '' && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel) ? rel : ''; };
// Is a program running out of the long folder?
async function runningIn(dir) {
  const rt = runtime(), server = rt ? (await facts({ serverPid: rt.pid })).serverFolder || '' : '';
  return Boolean(server && under(dir, server)) || (await facts({ root: dir })).processes > 0;
}
// Renamed first: while a program holds something in it that fails, and nothing of it is removed.
function removeLong(dir) {
  const away = `${dir}.delete-${process.pid}`;
  try { fs.renameSync(dir, away); fs.rmSync(away, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); return true; } catch { return false; }
}
async function offerCleanUp(ctx) {
  const made = madeList();
  for (const dir of made.long.filter(d => path.basename(d) === 'ruyi-check-long' && fs.existsSync(d))) {
    say('\n  ' + dir);
    let key = await prompt(t('验收建的长文件夹（连同里面的全部内容）：1 删掉  2 留着 >', 'The long folder the check made, with all in it: 1 delete  2 keep >'), ['1', '2']);
    while (key === '1' && await runningIn(dir)) key = await prompt(t('长文件夹里的如意（或别的程序）还开着。先关掉它，再按 1；按 2 留着 >', 'A program still runs out of the long folder. Close it, then press 1; 2 keeps it >'), ['1', '2']);
    if (key === '1' && !removeLong(dir)) say(t('  没能删掉：有程序还在用它。', '  It could not be removed: a program still uses it.'));
  }
  say(t('还留在这台电脑上的：', 'Still on this computer:'));
  for (const item of [...made.long, ...made.listed].filter(p => fs.existsSync(p))) say('  ' + item);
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
      format: 'ruyi-check', formatVersion: 1, computer, startedAt: now(), finished: false,
      check: { version: collect.gates.version(META.version) }, ...gather.facts(raw), packages: [], steps: [],
    } };
  }
  ctx.record.factsAvailable = Boolean(raw.system);
  Object.assign(ctx, { facts: raw, screenWord: '青竹' + String(100 + crypto.randomInt(900)), known: new Map(), workFolder, made: noteMade });
  const portFile = path.join(recordFolder(), 'practice-port.txt');
  const lastPort = Number(resumed ? read(portFile) : 0) || 0;
  ctx.model = await startModelThread({ secrets: SAMPLES.secrets, files: SAMPLES.files, screenWord: ctx.screenWord, port: lastPort });
  fs.mkdirSync(recordFolder(), { recursive: true });
  fs.writeFileSync(portFile, String(ctx.model.port));
  if (lastPort && lastPort !== ctx.model.port) say(t('练习模型换了地址，请在如意的设置里换成：', 'The practice model has a new address. Change it in Ruyi settings to: ') + ctx.model.url);
  const cloud = desktopOf(ctx);
  if (cloud && cloud !== 'unknown') ctx.model.set({ cloudDir: path.join(cloud, '验收文件夹') });
  try {
    await lookAtPackage(ctx);
    save(ctx);
    for (const id of STEPS.order[computer]) {
      const step = STEPS.steps.find(s => s.id === id);
      if (ctx.record.steps.some(s => s.id === id && s.result !== 'open')) continue;
      await runStep(ctx, step);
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
module.exports = { PROBES, STEPS, LISTS, keys, runStep, keyOf, facts, clipText, closest, contradicted, removeLong, runningIn, older };
