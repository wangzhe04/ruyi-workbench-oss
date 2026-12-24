// 13bs-document-reading.js - after a search in a folder with many documents, reads the rest of them in the background (3.4).
// 一次搜索只有十几秒读文档,几百份以上的文件夹读不完;文件名看不出内容时,答案多半在还没读的那些里(实测 12 题里只找到 3 题,全读过是 12 题)。
// 所以搜索结束后接着读:读过的正文留在内存里(11c,同一份、同一个上限),下一次搜索直接用。不写盘,不联网,不改任何文件。
// 什么时候、读什么:
// · 只读这条线程搜过的那个文件夹里的 Office/PDF;每一批之前按线程【当前】的权限重新问一遍(线程删了、权限收了就不读)。
//   重新启动后内存是空的:打开一条以前搜过文档的线程,就从它最近搜过的文件夹开始读。
// · 有回合、班组、定时任务、管家在做事,或在备份、搬数据时一个字不读;正在读时有回合开始,0.2 秒内停下。
// · 处理器一半以上在忙、或空闲内存不到 1 GB 时等着;读取的进程用最低优先级。
// · 文件一次读进内存就关上(native-file-read.py 的 background),不会挡住用户保存;只在云端、没下载到本机的文件不碰 —— 一读就会下载。
// · 正文留满了就停,最近半小时用过的正文不会被它挤掉;一个文件夹最多从盘上读 2 GB、2 万份。
// · 隐私保护开着时不读,也不留。随程序退出一起停。
const DocumentReading = ((io, os, { AsyncResource }) => {
  const BATCH_FILES = 400, BATCH_BYTES = 200 * 1024 * 1024, BATCH_SECONDS = 20, ALONE_SECONDS = 60;
  const FOLDERS = 3, FILES_MAX = 20000, SOURCE_BYTES = 2 * 1024 * 1024 * 1024, FREE_MEMORY = 1024 * 1024 * 1024;

  // What the processors did so far, and which part of them was free since then.
  const processors = () => os.cpus().reduce((n, { times }) => ({ idle: n.idle + times.idle, all: n.all + Object.values(times).reduce((a, b) => a + b, 0) }), { idle: 0, all: 0 });
  const free = (before, now) => now.all === before.all ? 1 : (now.idle - before.idle) / (now.all - before.all);

  // host: quiet() = nothing is at work; sealed() = privacy protection; full() = no more room for text; allowed(job) = the folder as the thread
  // may read it now, or null; list(job, folder) = its documents; read(files, seconds, signal) = Map file -> row (11c documentTexts).
  function create(host) {
    const plain = new AsyncResource('ruyi-document-reading'), seen = new Set(), hopeless = new Set(), wait = host.waits || { watch: 200, turn: 1000, look: 1000, busy: 15000 };
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.()), stat = host.stat || io.stat, load = host.processors || processors;
    let jobs = [], going = null, stopping = null, stopped = false;
    const may = () => !stopped && !host.sealed() && host.quiet();
    const mark = item => [item.file, item.size, item.changed].join('\0');
    // Is most of the computer free? Looked at while nothing is read here, so that the own work does not count.
    async function calm() { const before = load(); await pause(wait.look); return os.freemem() > FREE_MEMORY && free(before, load()) > 0.5; }

    // What there is to read, the small files first. false: something else began meanwhile, later once more.
    async function prepare(job, folder) {
      const files = job.files ||= await host.list(job, folder), queue = [];
      for (let i = 0; i < files.length && queue.length < FILES_MAX; i += 64) {
        if (!may()) return false;
        const part = files.slice(i, i + 64), stats = await Promise.all(part.map(file => stat(file, { bigint: true }).catch(() => null)));
        // No block on the disk = the file is only in the cloud (OneDrive and the like). A very small one has none either: NTFS keeps it in its table.
        part.forEach((file, k) => { const st = stats[k]; if (st?.isFile() && st.size > 0n && (st.blocks !== 0n || st.size < 4096n)) queue.push({ file, size: Number(st.size), changed: String(st.mtimeNs), page: 0 }); });
      }
      job.queue = queue.filter(item => !hopeless.has(mark(item))).sort((a, b) => a.size - b.size); job.alone = [];
      return true;
    }
    // One batch. Returns why the folder is finished, or '' if there is more to do.
    async function step(job) {
      const folder = await host.allowed(job);
      if (!folder || job.folder && job.folder !== folder) return 'not allowed';
      job.folder = folder;
      if (!job.queue && !await prepare(job, folder)) return '';
      if (host.full()) return 'full';
      const alone = !job.queue.length, batch = []; let bytes = 0;
      if (alone && !job.alone.length) return 'done';
      for (const item of alone ? job.alone.slice(0, 1) : job.queue) {
        if (batch.length && (batch.length >= BATCH_FILES || bytes + item.size > BATCH_BYTES)) break;
        batch.push(item); bytes += item.size;
      }
      if (job.source + batch[0].size > SOURCE_BYTES) return 'enough';
      if (!may()) return '';
      const stop = stopping = new AbortController(), watch = setInterval(() => { if (!may()) stop.abort(); }, wait.watch); watch.unref?.();
      const before = load(); let got; try { got = await host.read(batch.map(item => item.file), alone ? ALONE_SECONDS : BATCH_SECONDS, stop.signal); } finally { clearInterval(watch); stopping = null; }
      // No Python at all. If only the part for PDF is missing, the other files still come.
      if (got.size && [...got.values()].every(row => row.code === 'reader_unavailable')) return 'no reader';
      const again = []; let came = 0;
      for (const item of batch) {
        const row = got.get(item.file);
        if (row) job.source += item.size;
        if (!row) again.push(item);
        else if (row.nextPage > item.page) { came += 1; item.page = row.nextPage; again.push(item); }   // a long PDF goes on where it was
        else if (row.partial) { came += 1; if (!alone) job.alone.push(item); else hopeless.add(mark(item)); }
        else { came += 1; job.read += 1; }
      }
      // Nothing at all came back: the first one holds up the others. It gets a longer time for itself, once. If the computer had no time for
      // this program (the lowest priority), that says nothing about the file; after three times it does.
      const stuck = !came && !stop.signal.aborted && (free(before, load()) > 0.25 || (job.tries += 1) > 3); if (came || stuck) job.tries = 0;
      if (!alone) {
        job.queue.splice(0, batch.length, ...again);
        if (stuck) job.alone.push(job.queue.shift());
      } else if (came ? !again.length : stuck) { job.alone.shift(); if (!came) hopeless.add(mark(batch[0])); }
      if (hopeless.size > 1000) hopeless.delete(hopeless.values().next().value);
      return got.full ? 'full' : '';
    }
    async function run() {
      while (jobs.length && !stopped) {
        const job = jobs[0];
        if (host.sealed()) { jobs = []; return; }
        if (!host.quiet()) { await pause(wait.turn); continue; }
        if (!await calm()) { await pause(wait.busy); continue; }
        let end; try { end = await step(job); } catch (error) { end = 'error ' + String(error?.code || error?.name || ''); }
        if (!end) continue;
        jobs = end === 'full' || end === 'no reader' ? [] : jobs.filter(other => other !== job);
        if (job.read || end !== 'done') host.log?.({ kind: 'documents_read_ahead', end, files: job.read, left: (job.queue?.length || 0) + (job.alone?.length || 0), seconds: Math.round((Date.now() - job.since) / 1000) });
      }
    }
    // The newest folder first. Outside of the turn that asks: nothing of it (its admission, its limits) may live on here.
    function add(job) {
      if (stopped || host.sealed()) return;
      jobs = [{ ...job, read: 0, source: 0, tries: 0, since: Date.now() }, ...jobs.filter(other => other.root !== job.root)].slice(0, FOLDERS);
      plain.runInAsyncScope(() => { going ||= run().finally(() => { going = null; }); });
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
      settled: () => going || Promise.resolve(),
    });
  }

  // ── in the running program ──────────────────────────────────────────────────────────────────────────────────────
  const AT_WORK = ['turns', 'agentRuns', 'scheduler', 'steward', 'consumers', 'internalMcp'];
  const quiet = () => { const { phase, busy } = WorkDataMaintenanceHooks.status(); return phase === 'open' && WorkDataMaintenanceHooks.accepting() && !AT_WORK.some(kind => busy[kind] > 0) && ServerOwnership.Hooks.dataMoves?.() !== true; };
  // What the thread may read, asked like a search asks it, with the settings and the folder of the thread as they are now.
  async function allowed({ root, sessionId }) {
    const head = await readSessionRouteHead(sessionId); if (!head) return null;
    const guard = await guardFileToolPath(root, { session: { id: sessionId, cwd: head.cwd, kind: head.kind }, sessionId, config: await readConfig() }, { tool: 'file_search', write: false });
    return guard.ok && !guard.own ? guardedWalkRoot(root, guard) : null;
  }
  async function read(files, seconds, signal) {
    const ids = await sensitiveFileIdentities();
    return FileVisualIo.documentTexts(files, path.join(externalRoot(), 'resources', 'native-file-read.py'), signal, seconds, undefined, ids.size ? st => isSensitiveHardlinkStat(st, ids) : null, true);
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
  const start = (more = {}) => {
    const reading = create({ quiet, allowed, read, lastSearch, sealed: () => !!PrivacyGateway.active(), full: () => !FileVisualIo.roomAhead(),
      list: async ({ asked }, folder) => (await withoutSensitivePaths(await searchedDocuments(folder, asked), folder)).map(row => row.path), log: logEvent, ...more });
    Object.assign(DocumentReadingHooks, { want: reading.want, opened: reading.opened, stop: reading.stop, state: reading.state });
  };
  Object.assign(DocumentReadingHooks, { start });   // 13 calls it when the server listens; a program that is no server reads nothing ahead
  return Object.freeze({ create, lastSearch, allowed, quiet });
})(require('node:fs/promises'), require('node:os'), require('node:async_hooks'));
