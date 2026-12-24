// 13bs-document-reading.js - after a search in a folder with many documents, reads the rest of them in the background (3.4).
// 一次搜索只有十几秒读文档,几百份以上的文件夹读不完;文件名看不出内容时,答案多半在还没读的那些里(实测 12 题里只找到 3 题,全读过是 12 题)。
// 所以搜索结束后接着读:读过的正文留在内存里(11c,同一份、同一个上限),下一次搜索直接用。不写盘,不联网,不改任何文件。
// 什么时候、读什么:
// · 只读这条线程搜过的那个文件夹里的 Office/PDF;每一批之前按线程【当前】的权限和设置重新问一遍(线程删了、权限收了就不读),
//   每一批的文件再过一遍私有名单。重新启动后内存是空的:打开一条以前搜过文档的线程,就从它最近搜过的文件夹开始读(要有 rg 才列得出来)。
// · 有回合、班组、定时任务、管家在做事,或在备份、搬数据时一个字不读;正在读(或列文件)时有事开始,0.2 秒内停下。
// · 处理器一半以上在忙、或空闲内存不到 1 GB 时等着;读取的进程用最低优先级。
// · 文件一次读进内存就关上(native-file-read.py 的 background),不会挡住用户保存;只在云端、没下载到本机的文件不碰 —— 一读就会下载。
// · 正文留满了就停,最近半小时用过的正文不会被它挤掉;一个文件夹最多从盘上读 2 GB、2 万份。
// · 隐私保护开着时不读,也不留。问的是当前的设置(protectedNow),不是 PrivacyGateway.active():后者只在一个回合里面才有值。
// · 随程序退出一起停。
const DocumentReading = ((io, os, { AsyncResource }) => {
  const BATCH_FILES = 400, BATCH_BYTES = 200 * 1024 * 1024, BATCH_SECONDS = 20, ALONE_SECONDS = 60, GIVEN_UP_MS = 3600000, HELD_MS = 300000;
  const FOLDERS = 3, FILES_MAX = 20000, SOURCE_BYTES = 2 * 1024 * 1024 * 1024, FREE_MEMORY = 1024 * 1024 * 1024;

  // What the processors did so far, and which part of them was free since then.
  const processors = () => os.cpus().reduce((n, { times }) => ({ idle: n.idle + times.idle, all: n.all + Object.values(times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
  const free = (before, now) => now.all === before.all ? 1 : (now.idle - before.idle) / (now.all - before.all);

  // host: quiet() = nothing is at work; sealed() = privacy protection; full() = no more room for text; allowed(job) = the folder as the thread
  // may read it now, or null; list(asked, folder, signal, job) = the documents that a search looks at; read(files, seconds, signal, folder,
  // job) = Map file -> row (11c documentTexts, ahead).
  function create(host) {
    const plain = new AsyncResource('ruyi-document-reading'), seen = new Set(), givenUp = new Map(), wait = host.waits || { watch: 200, turn: 1000, look: 1000, busy: 15000, held: HELD_MS };
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.()), stat = host.stat || io.stat, load = host.processors || processors;
    let jobs = [], going = null, stopping = null, stopped = false;
    // A question that cannot be answered means no.
    const sealed = () => { try { return host.sealed(); } catch { return true; } }, quiet = () => { try { return host.quiet(); } catch { return false; } };
    const may = () => !stopped && !sealed() && quiet(), mark = item => [item.file, item.size, item.changed].join('\0');
    // Is most of the computer free? Looked at while nothing is read here, so that the own work does not count.
    async function calm() { const before = load(); await pause(wait.look); return os.freemem() > FREE_MEMORY && free(before, load()) > 0.5; }

    // What there is to read, the small files first. Interrupted: everything once more, later.
    async function prepare(job, folder, signal) {
      const files = [...new Set([...job.files || [], ...job.asked ? await host.list(job.asked, folder, signal, job) : []])], queue = [];
      for (let i = 0; i < files.length && queue.length < FILES_MAX; i += 64) {
        if (signal.aborted) return;
        const part = files.slice(i, i + 64), stats = await Promise.all(part.map(file => stat(file, { bigint: true }).catch(() => null)));
        // No block on the disk = the file is only in the cloud (OneDrive and the like). A tiny one has none either: NTFS keeps it in its table.
        // The reader asks Windows itself once more before it opens a file.
        part.forEach((file, k) => { const st = stats[k]; if (st?.isFile() && st.size > 0n && (st.blocks !== 0n || st.size < 512n)) queue.push({ file, size: Number(st.size), changed: String(st.mtimeNs) }); });
      }
      if (signal.aborted) return;
      job.queue = queue.filter(item => !(givenUp.get(mark(item)) > Date.now())).sort((a, b) => a.size - b.size); job.alone = [];
    }
    function giveUp(item, ms = GIVEN_UP_MS) { givenUp.set(mark(item), Date.now() + ms); if (givenUp.size > 1000) givenUp.delete(givenUp.keys().next().value); }
    // One batch. Returns why the folder is finished, or '' if there is more to do.
    async function step(job, signal) {
      const folder = await host.allowed(job);
      if (!folder || job.folder && job.folder !== folder) return 'not allowed';
      if (signal.aborted) return '';
      job.folder = folder;
      if (!job.queue) await prepare(job, folder, signal);
      if (!job.queue || signal.aborted) return '';
      if (host.full()) return 'full';
      const alone = !job.queue.length, batch = []; let bytes = 0;
      if (alone && !job.alone.length) return 'done';
      for (const item of alone ? job.alone.slice(0, 1) : job.queue) {
        if (batch.length && (batch.length >= BATCH_FILES || bytes + item.size > BATCH_BYTES)) break;
        batch.push(item); bytes += item.size;
      }
      if (job.source + batch[0].size > SOURCE_BYTES) return 'enough';
      const before = load(), got = await host.read(batch.map(item => item.file), alone ? ALONE_SECONDS : BATCH_SECONDS, signal, folder, job);
      if (got.noReader) return 'no reader';
      const again = []; let came = 0;
      for (const item of batch) {
        const row = got.get(item.file);
        if (!row) { again.push(item); continue; }
        came += 1;
        if (row.gone) continue;   // away since then, or private now
        job.source += item.size;
        if (row.nextPage) again.push(item);   // a long PDF goes on where it was
        else if (row.partial && row.code) giveUp(item, wait.held);   // held by another program, no right to it, only in the cloud: a longer time is no help
        else if (row.partial && !alone) job.alone.push(item);   // only a part of it in this time
        else if (row.partial) giveUp(item);
        else job.read += 1;
      }
      // Nothing at all came back: the first one holds up the others. It gets a longer time for itself, once. After an interruption, or if the
      // computer had no time for this program (the lowest priority), that says nothing about the file; after three times it does.
      const stuck = !came && !signal.aborted && (free(before, load()) > 0.25 || (job.tries += 1) > 3); if (came || stuck) job.tries = 0;
      if (!alone) {
        job.queue.splice(0, batch.length, ...again);
        if (stuck) job.alone.push(job.queue.shift());
      } else if (came ? !again.length : stuck) {
        job.alone.shift(); if (stuck) giveUp(batch[0]);
      }
      return got.full ? 'full' : '';
    }
    async function run() {
      while (jobs.length && !stopped) {
        if (sealed()) { jobs = []; return; }
        if (!quiet()) { await pause(wait.turn); continue; }
        if (!await calm()) { await pause(wait.busy); continue; }
        const job = jobs[0]; if (!job || !may()) continue;
        const stop = stopping = new AbortController(), watch = setInterval(() => { if (!may()) stop.abort(); }, wait.watch); watch.unref?.();
        let end; try { end = await step(job, stop.signal); } catch (error) { end = 'error ' + String(error?.code || error?.name || ''); } finally { clearInterval(watch); stopping = null; }
        if (!end) continue;
        jobs = end === 'full' || end === 'no reader' ? [] : jobs.filter(other => other !== job);
        if (job.read || end !== 'done') host.log?.({ kind: 'documents_read_ahead', end, files: job.read, left: (job.queue?.length || 0) + (job.alone?.length || 0), seconds: Math.round((Date.now() - job.since) / 1000) });
      }
    }
    const go = () => { going ||= run().catch(() => { jobs = []; }).finally(() => { going = null; if (jobs.length && !stopped) go(); }); };
    // The newest folder first. What an earlier search of the same folder left is not forgotten: often a second one looks at a few files only.
    // Outside of the turn that asks: nothing of it (its admission, its limits) may live on here.
    function add({ root, folder, sessionId, files = [], asked = null }) {
      if (stopped || sealed()) return;
      const old = jobs.find(job => job.root === root && (!job.folder || !folder || job.folder === folder)), left = !old ? [] : old.queue ? [...old.queue, ...old.alone].map(item => item.file) : old.files;
      jobs = [{ root, folder: folder || old?.folder, sessionId, files: [...new Set([...files, ...left])], asked: asked || !old?.queue && old?.asked || null, read: old?.read || 0, source: old?.source || 0, tries: 0, since: old?.since || Date.now() },
        ...jobs.filter(job => job.root !== root)].slice(0, FOLDERS);
      plain.runInAsyncScope(go);
    }
    return Object.freeze({
      // After a search: files = the documents that it could not read (to the end).
      want({ root, sessionId, folder, files }) { if (!sessionId) return; seen.add(sessionId); if (files?.length) add({ root, sessionId, folder, files }); },
      // A thread is opened for the first time since the start: goes on with the folder in which it last searched documents.
      opened(session) {
        if (stopped || !session?.id || seen.has(session.id) || !Array.isArray(session.messages)) return;
        seen.add(session.id);
        const last = host.lastSearch(session);
        if (last && !jobs.some(job => job.root === last.root)) add({ ...last, sessionId: session.id });
      },
      stop() { stopped = true; jobs = []; stopping?.abort(); },
      state: () => ({ folders: jobs.map(job => ({ root: job.root, read: job.read, left: job.queue ? job.queue.length + job.alone.length : null })), reading: !!stopping }),
      settled: async () => { while (going) await going; },
    });
  }

  // ── in the running program ──────────────────────────────────────────────────────────────────────────────────────
  const AT_WORK = ['turns', 'agentRuns', 'scheduler', 'steward', 'consumers', 'internalMcp'];
  const quiet = () => { const { phase, busy } = WorkDataMaintenanceHooks.status(); return phase === 'open' && WorkDataMaintenanceHooks.accepting() && !AT_WORK.some(kind => busy[kind] > 0) && ServerOwnership.Hooks.dataMoves?.() !== true; };
  // The folder, if the thread may read it: asked like a search asks it, with the settings, the model and the folder of the thread as they are now.
  async function allowed(job) {
    const { root, sessionId } = job, head = await readSessionRouteHead(sessionId); if (!head) return null;
    job.cwd = head.cwd;
    const guard = await guardFileToolPath(root, { session: { id: sessionId, cwd: head.cwd, kind: head.kind }, sessionId, config: configForSessionEngineRoute(await readConfig(), head) }, { tool: 'file_search', write: false });
    if (!guard.ok || guard.own) return null;
    const folder = guardedWalkRoot(root, guard); return (await io.stat(folder).catch(() => null))?.isDirectory() ? folder : null;
  }
  const sealed = () => { try { return PrivacyGateway.protectedNow({}); } catch { return true; } };
  const open = async (files, folder) => (await withoutSensitivePaths(files.map(file => ({ path: file })), folder)).map(row => row.path);
  // Programs are looked up as in a call of the thread itself: a python.exe or rg.exe in its folder is not started (00c).
  async function read(files, seconds, signal, folder, job) {
    const ids = await sensitiveFileIdentities(), kept = new Set(await open(files, folder));
    // Asked in the same moment as the reading begins: protection that is switched on later throws away what still comes (11c generation).
    if (signal.aborted || sealed()) return new Map();
    const got = await inWorkFolder(job?.cwd, () => FileVisualIo.documentTexts([...kept], path.join(externalRoot(), 'resources', 'native-file-read.py'), signal, seconds, undefined, ids.size ? st => isSensitiveHardlinkStat(st, ids) : null, true));
    for (const file of files) if (!kept.has(file) || got.get(file)?.refused) got.set(file, { gone: true });
    return got;
  }
  // The newest search of the thread that had documents before it. Its own result says so, whatever engine made the call.
  function lastSearch({ messages }) {
    for (const message of messages.slice(-60).reverse()) for (const call of [...(Array.isArray(message?.toolCalls) ? message.toolCalls : [])].reverse()) {
      if (!/(?:^|__)(?:file_search|tool_invoke_read)$/.test(String(call?.name || '')) || typeof call.result === 'string' && !call.result.includes('"documents')) continue;
      const result = asResultObject(call.result), asked = call.input?.arguments || call.input;
      if (result?.ok === true && typeof result.root === 'string' && (result.documentsSearched > 0 || result.documentsNotSearchedCount > 0)) return { root: result.root, asked: asked && typeof asked === 'object' ? asked : {} };
    }
    return null;
  }
  const host = { quiet, allowed, read, lastSearch, sealed, full: () => !FileVisualIo.roomAhead(), log: logEvent,
    list: async (asked, folder, signal, job) => open(await inWorkFolder(job?.cwd, () => searchedDocuments(folder, asked, signal)), folder) };
  const start = (more = {}) => { const { want, opened, stop, state } = create({ ...host, ...more }); Object.assign(DocumentReadingHooks, { want, opened, stop, state }); };
  Object.assign(DocumentReadingHooks, { start });   // 13 calls it when the server listens; a program that is no server reads nothing ahead
  return Object.freeze({ create, host });
})(require('node:fs/promises'), require('node:os'), require('node:async_hooks'));
