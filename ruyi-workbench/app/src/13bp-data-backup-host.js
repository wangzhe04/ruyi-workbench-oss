// Connects backup, restore and moving (13bk–13bo) with the running program: one job at a time, the routes
// /api/data-backup/*, the converter as a child process, and what 13ax and 14 need for closing and starting.
const DataBackupHost = (() => {
  const fail = DataBackupFormat.fail, KINDS = Object.freeze(['backup', 'restore', 'switch', 'home', 'convert', 'remove']);
  const explicitName = () => ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME'].find(name => process.env[name]) || '';
  const usualRoot = () => dataRootSource() === 'legacy' ? dataRoot() : explicitName() ? path.resolve(process.env[explicitName()]) : defaultDataRoots().next;
  const converterFile = () => path.join(externalRoot(), 'converter', 'convert.cjs');
  const processAlive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; } };

  // ── secrets that are locked to the Windows account ──────────────────────────────────────────────────────────────
  async function secrets() {
    const out = { vault: null, problems: [] };
    try { const snap = await PrivacyCore.configHooks.snapshotForWorkDataRecovery(); if (snap) try { out.vault = snap.lease.key.toString('base64'); } finally { snap.lease.release(); } } catch (error) { if (await DataFolders.exists(path.join(paths.data, 'credential-vault-v1.json'))) out.problems.push('vault'); }
    return out;
  }
  // Only a definite "this account cannot open it" counts as locked. A slow or blocked helper says nothing.
  const refused = error => error?.code === 'credential_vault.unlock_failed';
  const vaultAt = file => CredentialVault.create({ core: PrivacyCore, protector: LocalSecretCrypto, size: async () => 0, store: { read: async () => JSON.parse(await fsp.readFile(file, 'utf8')), write: async () => { throw Error('read only'); }, invalidate() {} } });
  const locks = {
    async vaultOpens(file) { try { const snap = await vaultAt(file).snapshotForWorkDataRecovery(); snap?.lease.release(); return true; } catch (error) { return !refused(error); } },
    async relockVault(state, key) { try { const staged = await PrivacyCore.configHooks.stageRecoveredForWorkData({ state, key }); staged.lease.release(); return staged.state; } catch { return null; } finally { key.fill(0); } },
  };

  // ── the converter program ───────────────────────────────────────────────────────────────────────────────────────
  // It only reads the data and writes new folders. Closing its input ends it; what it had begun it removes itself.
  function converter(request, ctx) {
    const node = bundledNodeExe(), file = converterFile(); if (!node || !fs.existsSync(file)) fail('converter_missing');
    return new Promise((resolve, reject) => {
      const env = { ...process.env }; for (const name of Object.keys(env)) if (/^(?:NODE_OPTIONS|NODE_PATH|RUYI_DESKTOP_CONTROL_V1)$/i.test(name)) delete env[name];
      const child = cp.spawn(node, [file, '--job'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env }); let buffer = '', errors = '', last = null, killer = null;
      const stop = () => { child.stdin.end(); killer = setTimeout(() => child.kill(), 15000); }; ctx.signal.addEventListener('abort', stop, { once: true });
      child.stdin.on('error', () => {}); child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8'); child.stderr.on('data', part => { errors = (errors + part).slice(-2000); });
      child.stdout.on('data', part => { buffer += part; for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) { let row = null; try { row = JSON.parse(buffer.slice(0, end)); } catch { /* not ours */ } buffer = buffer.slice(end + 1);
        if (row?.type === 'progress') { ctx.phase(row.phase === 'checking' ? 'checking' : 'copying'); ctx.set({ files: row.files || 0, bytes: row.bytes || 0, totalFiles: row.totalFiles || 0, totalBytes: row.totalBytes || 0 }); } else if (row) last = row; } });
      child.on('error', error => { last ||= { type: 'error', code: 'converter.not_started', message: String(error.message) }; });
      child.on('close', code => { clearTimeout(killer); ctx.signal.removeEventListener('abort', stop); if (last?.type === 'done') { resolve(last.report); return; } if (ctx.signal.aborted) { reject(ctx.signal.reason); return; }
        const reason = String(last?.code || 'converter.failed'); logEvent({ kind: 'data_converter_failed', code: reason, exit: code, message: String(last?.message || errors).slice(0, 500) }); reject(Object.assign(new Error(reason), { code: reason, apiCode: reason, statusCode: 409, params: last?.params || {} })); });
      child.stdin.write(JSON.stringify(request) + '\n');
    });
  }

  // ── composition ─────────────────────────────────────────────────────────────────────────────────────────────────
  const maintenance = { status: () => WorkDataMaintenanceHooks.status(), accepting: () => WorkDataMaintenanceHooks.accepting(), begin: options => WorkDataMaintenanceHooks.begin(options) };
  // The home folder can be given in any spelling (C:/x, a trailing slash). Nothing here may stop the server from loading.
  const userHome = path.resolve(os.homedir());
  let owner = null;
  const startRecord = () => owner ||= WorkDataRootPreference.create({ home: userHome, flush: DataFolders.flush });
  const preference = { inspect: () => startRecord().inspect(), write: (value, previous, options) => startRecord().write(value, previous, options), remove: receipt => startRecord().remove(receipt) };
  const home = DataHome.create({ home: userHome, now: Date.now, dataRoot, usual: usualRoot, next: () => defaultDataRoots().next, legacy: () => dataRootSource() === 'legacy', explicit: explicitName, works: componentWorkRoot, names: () => [path.resolve(dataRoot()), ...dataRootAliases()], preference, adopt: adoptDataRoot, confirm: confirmDataRoot, flushLogs: () => flushWorkbenchLogs({ allowFailure: true }), desktop: () => desktopLifetimeBootstrap !== null,
    settle: (ctx, work, options) => backup.settle(ctx, work, options), converter, place: (target, place) => restore.place(target, place),
    async own(dirs) { try { const lease = await ServerOwnership.acquire(dirs); return () => lease.release(); } catch { return null; } } });
  const backup = DataBackup.create({ where: home.where, maintenance, version: VERSION, now: Date.now, alive: processAlive, secrets,
    questions: () => pendingQuestions.size + pendingPermissions.size + pendingPlans.size });
  const restore = DataRestore.create({ where: home.where, alive: processAlive, locks });

  // What the page needs of a converter report. Everything that could not be taken along whole is in one list.
  const brief = made => { if (!made?.report) return made; const { files = 0, bytes = 0, complete, locked = [], lockedIn, unreadable = [], gaps = [], purpose } = made.report, missing = [...unreadable, ...gaps].map(row => ({ path: row.path, reason: row.reason || row.kind }));
    return { ...made, report: { files, bytes, complete: complete !== false, locked, lockedIn, purpose, missingCount: missing.length, missing: missing.slice(0, 50) } }; };

  // ── jobs ────────────────────────────────────────────────────────────────────────────────────────────────────────
  let job = null;
  const view = row => row && { id: row.id, kind: row.kind, state: row.state, phase: row.phase, blockers: row.blockers, progress: row.progress, startedAt: row.startedAt, seconds: Math.round(((row.endedAt || Date.now()) - Date.parse(row.startedAt)) / 1000), cancellable: row.state === 'running' && row.phase !== 'exchanging', error: row.error, result: row.result };
  const failure = error => {
    if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR' || error?.code === 'work_data.maintenance_cancelled') return { code: 'data_backup.cancelled', params: {} };
    const code = String(error?.code || ''); if (/^(?:data_backup|converter|work_data_boot_root)\.[a-z_]+$/.test(code)) return { code, params: error.params || {} };
    logEvent({ kind: 'data_backup_failed', code, message: String(error?.message || error).slice(0, 500) }); return { code: 'data_backup.failed', params: { reason: /^[A-Z][A-Z0-9_]{1,40}$/.test(code) ? code : '' } };
  };
  function start(kind, args) {
    if (!KINDS.includes(kind)) fail('request_invalid'); if (job?.state === 'running') fail('job_running'); if (home.restart()) fail('restart_first'); if (!WorkDataMaintenanceHooks.accepting()) fail('busy');
    const row = { id: crypto.randomBytes(12).toString('hex'), kind, state: 'running', phase: 'starting', blockers: [], progress: { files: 0, bytes: 0, totalFiles: 0, totalBytes: 0 }, startedAt: nowIso(), error: null, result: null, abort: new AbortController() };
    const ctx = { signal: row.abort.signal, phase(name, detail = {}) { row.phase = name; row.blockers = detail.blockers || []; }, total(totalFiles, totalBytes) { row.progress = { files: 0, bytes: 0, totalFiles, totalBytes }; }, progress(files, bytes) { row.progress.files += files; row.progress.bytes += bytes; }, set(progress) { row.progress = progress; } };
    const work = { backup: () => backup.run(args, ctx), restore: async () => { const made = await restore.run(args, ctx); await home.noteRestored([made.target, made.works]).catch(() => {}); return made; }, switch: () => home.switchTo(args, ctx), home: async () => brief(await home.bringHome(args, ctx)), convert: async () => brief(await home.convertTo(args, ctx)), remove: () => home.removeOld(args, ctx) }[kind];
    job = row; placeSeen = null;
    row.done = (async () => { try { row.result = await work(); row.state = 'done'; } catch (error) { row.error = failure(error); row.state = row.error.code === 'data_backup.cancelled' ? 'cancelled' : 'failed'; } finally { row.endedAt = Date.now(); delete args.password; placeSeen = null; } ActivityHooks.record('you', 'data', { did: kind, how: row.state }); logEvent({ kind: 'data_backup_job', job: kind, state: row.state, code: row.error?.code || '', seconds: Math.round((row.endedAt - Date.parse(row.startedAt)) / 1000) }); })();
    return view(row);
  }
  // In its last step (13bo pointOfNoReturn) a job is not cancelled: that would open the program in the middle of the exchange.
  function cancel(id) { if (!job || job.id !== id) fail('job_unknown'); if (job.state === 'running' && job.phase === 'exchanging') fail('too_late'); if (job.state === 'running') job.abort.abort(new DOMException('cancelled', 'AbortError')); return view(job); }

  // ── what the page shows ─────────────────────────────────────────────────────────────────────────────────────────
  let placeSeen = null;
  // After a switch or a move nothing is taken in until the program is opened again: the message box says so.
  const restart = () => { const row = home.restart(); return row && { ...row, variable: explicitName(), desktop: desktopLifetimeBootstrap !== null }; };
  // Whether new work is taken in, what is going on, and whether the program has to be opened again. Nothing is read from the
  // disk for it: while the message box is locked it asks every few seconds, also when the data folder is just being moved.
  const intake = () => ({ ok: true, maintenance: { phase: WorkDataMaintenanceHooks.status().phase, accepting: WorkDataMaintenanceHooks.accepting() }, job: view(job), restart: restart() });
  async function status({ measure = false } = {}) {
    if (!placeSeen || Date.now() - placeSeen.at > 15000) placeSeen = { at: Date.now(), value: await home.where() };
    const place = placeSeen.value, day = new Date().toISOString().slice(0, 10).replace(/-/g, ''), documents = path.join(userHome, 'Documents');
    // A name that is taken, by an earlier try of the same day for example, would only be refused.
    const free = base => { for (let n = 1; ; n++) { const dir = n > 1 ? base + '-' + n : base; if (n > 99 || ![dir, dir + '-components'].some(name => fs.existsSync(name))) return dir; } };
    return { ...intake(), place: { start: place.start, active: place.active, usual: place.usual, atHome: place.atHome, variable: place.explicit, mode: place.mode, leftovers: place.leftovers, unfinished: place.unfinished, obstacle: place.obstacle, desktop: desktopLifetimeBootstrap !== null },
      suggested: { directory: path.join(fs.existsSync(documents) ? documents : userHome, '如意备份'), target: free(place.usual + '-restored-' + day), plain: free(place.usual + '-plain-' + day) }, notice: home.notice(), converter: fs.existsSync(converterFile()), oldCopies: await home.oldCopies({ measure }) };
  }
  const text = (value, limit = 1024) => { if (value === undefined || value === null || value === '') return undefined; if (typeof value !== 'string' || value.length > limit) fail('request_invalid'); return value; };
  const argsFor = body => ({ backup: { directory: text(body.directory), password: text(body.password), include: Array.isArray(body.include) ? body.include.filter(name => Object.hasOwn(DataFolders.OPTIONAL, name)) : [], skipUnreadable: body.skipUnreadable === true },
    restore: { file: text(body.file), password: text(body.password), target: text(body.target), pauseAutomation: body.pauseAutomation !== false }, switch: { target: text(body.target) }, remove: { paths: Array.isArray(body.paths) ? body.paths.slice(0, 50) : [] },
    home: { keyPackage: text(body.keyPackage), password: text(body.password), acceptUnreadable: body.acceptUnreadable === true }, convert: { target: text(body.target), keyPackage: text(body.keyPackage), password: text(body.password), acceptUnreadable: body.acceptUnreadable === true } })[body.kind];
  async function handle(req, res, pathname) {
    try {
      if (req.method === 'GET' && pathname === '/api/data-backup/status') { send(res, json(/[?&]brief=1\b/.test(req.url) ? intake() : await status({ measure: /[?&]measure=1\b/.test(req.url) }))); return true; }
      if (req.method === 'POST' && pathname === '/api/data-backup/scan') { const body = await readJsonBody(req) || {}; send(res, json({ ok: true, ...await backup.scan({ include: argsFor({ kind: 'backup', include: body.include }).include }) })); return true; }
      if (req.method === 'POST' && pathname === '/api/data-backup/inspect') { const body = await readJsonBody(req) || {}; send(res, json({ ok: true, ...await restore.inspect({ file: text(body.file), password: text(body.password) }) })); return true; }
      if (req.method === 'POST' && pathname === '/api/data-backup/jobs') { const body = await readJsonBody(req) || {}, args = argsFor(body); if (!args) fail('request_invalid'); send(res, json({ ok: true, job: start(body.kind, args) }, 202)); return true; }
      if (req.method === 'POST' && pathname === '/api/data-backup/cancel') { const body = await readJsonBody(req) || {}; send(res, json({ ok: true, job: cancel(body.id) })); return true; }
      if (req.method === 'POST' && pathname === '/api/data-backup/undo-switch') { const result = await home.undoSwitch(); placeSeen = null; send(res, json({ ok: true, ...result })); return true; }
      // Without the desktop window nobody else can end the server; the page asks for it after a switch or move.
      if (req.method === 'POST' && pathname === '/api/data-backup/exit') { if (!home.restart() || desktopLifetimeBootstrap !== null) fail('request_invalid'); send(res, json({ ok: true })); setTimeout(() => process.emit('SIGTERM'), 400); return true; }
    } catch (error) { const known = failure(error); send(res, json({ ok: false, error: { code: known.code, params: known.params, message: known.code } }, error?.statusCode || 409)); return true; }
    return false;
  }

  // A start that stops because of a move that is not finished. The page cannot open then, so the reason and the way out are
  // in the message; the console and the window of the desktop program show it.
  function stopped(error) {
    const { path: at = '', usual = '', names = [] } = error?.params || {}, drive = path.parse(at).root, words = {
      'data_backup.move_unfinished': drive && !fs.existsSync(drive) ? [`上次把数据搬回普通位置没有做完，而数据文件夹所在的磁盘现在没有接上：${at}。没有改动任何数据，也没有新建任何文件夹。请接好那个磁盘（移动硬盘、网络位置），再打开如意。`, `The last move of your data is not finished, and the drive with the data folder is not connected now: ${at}. Nothing was changed and no folder was made. Connect that drive (an external disk, a network place), then open Ruyi again.`] : [`上次把数据搬回普通位置没有做完，现在收不了尾：有程序正开着这里的文件：${at}。你的数据没有丢，也没有新建任何文件夹。请关掉那个程序（例如资源管理器窗口、正在使用如意工具的 Claude Code），或者重新启动电脑，再打开如意。`, `The last move of your data could not be finished: a program has files open here: ${at}. No data is lost and no folder was made. Close that program or restart the computer, then open Ruyi again.`],
      'data_backup.drive_away': [`数据文件夹所在的磁盘现在没有接上：${at}（这个位置写在环境变量 ${explicitName()} 里）。没有新建任何文件夹。请接好那个磁盘（移动硬盘、网络位置），再打开如意。`, `The drive with the data folder is not connected now: ${at} (this place is set in the environment variable ${explicitName()}). No folder was made. Connect that drive (an external disk, a network place), then open Ruyi again.`],
      'data_backup.move_journal_busy': [`上次搬动数据的记录现在打不开：${at}。你的数据没有改动，也没有新建任何文件夹。请关掉正开着它的程序，或者重新启动电脑，再打开如意。`, `The record of the last move of your data cannot be opened now: ${at}. Your data was not changed and no folder was made. Close the program that has it open or restart the computer, then open Ruyi again.`],
      'data_backup.move_journal_damaged': [`上次搬动数据的记录损坏了：${at}，数据文件夹也不在原处：${usual}。没有改动任何数据。你的数据在旁边的文件夹里：${names.join('、')}。请把不带 components 的那个名字最新的 old 文件夹改名为 ${path.basename(usual)}，再打开如意。`, `The record of the last move of your data is damaged: ${at}, and the data folder is not in its place: ${usual}. Nothing was changed. Your data is in the folders next to it: ${names.join(', ')}. Rename the latest "old" folder without "components" to ${path.basename(usual)}, then open Ruyi again.`],
    }[error?.code]; return words ? Object.assign(new Error(words.join('\n')), { code: error.code, params: error.params, ruyiStartErrorKind: 'data-dir-owned' }) : error;
  }

  // Versions before 3.3 kept the package of a restore in a folder ruyi-work-data-upload-… in TEMP. Up to 3.1.0-rc.14 every start made one, with six
  // characters of any kind at the end (mkdtemp); later ones have 24 hex digits and were made for a package only. Only what they wrote themselves
  // goes: the marker names this very folder, all else are their packages, and nobody holds its lock. To be deleted in 3.5.
  async function sweepUploadFolders({ temp = os.tmpdir(), limit = 200 } = {}) {
    if (process.platform !== 'win32') return 0;
    const OWNER = 'restore-upload-owner.json', plain = stat => stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n;
    const parent = path.resolve(temp), look = file => fsp.lstat(file, { bigint: true }); let removed = 0;
    for (const name of await fsp.readdir(parent)) {
      if (removed >= limit) break;
      if (!/^ruyi-work-data-upload-(?:[a-z0-9]{6}|[a-f0-9]{24})$/i.test(name)) continue;
      const root = path.join(parent, name), file = path.join(root, OWNER); let lease = null;
      try {
        const folder = await look(root), stat = await look(file); if (!folder.isDirectory() || folder.isSymbolicLink() || !folder.ino || !plain(stat) || stat.size > 16384n) continue;
        const mark = safeJsonParse(await fsp.readFile(file, 'utf8'), null);
        if (mark?.schema !== 1 || typeof mark.root !== 'string' || !path.isAbsolute(mark.root) || !/^[a-f0-9]{64}$/.test(mark.nonce)) continue;
        // Compared as folders, not as words: Windows may give TEMP with short names (RUNNER~1), the marker has the long ones, and so has the lock.
        const named = await look(mark.root); if (named.dev !== folder.dev || named.ino !== folder.ino) continue;
        lease = await ServerOwnership.acquire([mark.root]);
        const names = await fsp.readdir(root); if (!names.includes(OWNER) || names.some(entry => entry !== OWNER && !/^restore-upload-[a-f0-9]{48}\.sealed$/.test(entry))) continue;
        if (!(await Promise.all(names.map(entry => look(path.join(root, entry))))).every(plain)) continue;
        for (const entry of names) if (entry !== OWNER) await fsp.unlink(path.join(root, entry));
        await fsp.unlink(file); await fsp.rmdir(root); removed++;   // the marker last: an interrupted sweep is finished by the next start
      } catch { /* in use, changed or unreadable: it stays */ } finally { await lease?.release().catch(() => {}); }
    }
    return removed;
  }
  ServerOwnership.Hooks.dataMoves = () => job?.state === 'running' || Boolean(home.restart());   // 01g: a start must not wait for this Ruyi then
  // Where this data was before, for everything that cannot wait for `current`. Read again when the file is another one.
  let formerly = null;
  function former() {
    const file = path.join(paths.data, 'data-origin-v1.json'); let stamp = file;
    try { const stat = fs.statSync(file, { throwIfNoEntry: false }); if (stat) stamp += '|' + stat.mtimeMs + '|' + stat.size; if (formerly?.stamp === stamp) return formerly;
      return formerly = { stamp, ...DataFolders.former(stat && safeJsonParse(fs.readFileSync(file, 'utf8'), null)) }; } catch { return formerly || DataFolders.former(null); }
  }
  Object.assign(DataBackupHooks, { handle, former, sweepUploadFolders, startRecord,   // startRecord: 14 clearBootRootPreference
    // A folder that cannot be looked at (a network share that is away) must not keep every file from being read.
    current: file => home.current(file).catch(() => null),
    // The present place of a file or folder below `area` of a former place, '' for anything else. Whether it is there is not looked at.
    present(file, area) { const parts = DataFolders.below(file, former().roots).find(row => row.length > 1 && row[0].toLowerCase() === area); return parts ? path.join(paths.data, ...parts) : ''; },
    // Old and restored copies hold the same chats and keys as the data in use, so the file tools stay out of them too (03).
    guardRoots: () => home.known().map(dir => dir.replace(/-components$/i, '')),
    // A works folder that was moved aside is private as a whole.
    guardFolders: () => home.known().filter(dir => /-components(?:-old-[\d-]+)?(?:\.removing(?:-\d+)?)?$/i.test(dir)),
    // Closing the window: a running job is given up; a switch or move that is done keeps its pause, which 13ax takes over.
    async closeForDesktop() { if (job?.state === 'running') { if (job.phase !== 'exchanging') job.abort.abort(new DOMException('cancelled', 'AbortError')); await job.done; } },
    takeLease: () => home.takeLease(),
    tidyAtStart: () => home.tidyAtStart(),
    async finishAtStart() {
      const missed = missedDataRoot(), result = await home.finishAtStart().catch(error => { throw stopped(error); });
      if (explicitName() && !fs.existsSync(dataRoot()) && !fs.existsSync(path.parse(path.resolve(dataRoot())).root)) throw stopped({ code: 'data_backup.drive_away', params: { path: dataRoot() } });
      if (!home.notice() && missed && !result?.finished) home.setNotice({ kind: 'place-missing', path: missed.path }); return result;
    },
    // Shown once in the bar at the top; the settings page keeps showing it. The page has its own words for `notice` in both
    // languages, `message` is for the console.
    startNotice() { const row = home.notice(); if (!row) return null; const message = { 'place-missing': `登记的数据位置现在打不开${row.path ? '：' + row.path : ''}。可能是移动硬盘没有接上。现在用的是普通位置的数据；如果不对，请先关闭如意，接好硬盘再打开。`,
      'move-cancelled': `上次把数据搬回普通位置没有做完，已经取消，数据仍在原处：${row.path}`, 'move-waits': `上次把数据搬回普通位置没有做完，有程序正开着文件夹 ${row.path}，暂时收不了尾。你的数据完整可用；关掉那个程序后重新打开一次如意。`, 'move-unreadable': `上次搬动数据的记录损坏了：${row.path}。没有改动任何数据。相关的文件夹列在「设置 → 通用 → 权限与安全 → 备份与恢复 → 旧的数据副本」里。` }[row.kind]; return message ? { kind: 'data-place', notice: row.kind, path: row.path || '', message } : null; } });
  return Object.freeze({ home, backup, restore, start, cancel, status, converter });
})();
