// Makes one backup file while the program keeps running (docs/architecture/data-backup.md, "Backup").
// First pass: everything is copied while work goes on. Second pass: intake is paused for a moment and only what
// changed since is copied again. The finished file is read back completely before it gets its final name.
const DataBackup = ((io, p, cryptoApi, streams, zip) => {
  const Format = DataBackupFormat, Folders = DataFolders, fail = Format.fail;
  // Larger files are read in pieces and closed in between: Windows refuses to replace a file that is open.
  const SMALL = 8 * 1024 * 1024, AHEAD = 16, AHEAD_BYTES = 48 * 1024 * 1024;
  // Two writes can carry one timestamp: a file that was changed less than this before it was read is read again.
  const RACY_MS = 3000;
  // The list of the files is kept in memory: about 1.2 GB for this many. Far above what a data folder has; copied work
  // trees can come near it. Said right after listing, before anything is written.
  const MAX_FILES = 500000;
  const QUIET_LIMIT_MS = 10 * 60000, CLOSE_LIMIT_MS = 60000, OPEN_AGAIN_MS = 30000;
  const pause = (ms, signal) => new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); }, timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
  });
  const stampName = date => date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const PARTIAL = /^Ruyi-\d{8}-\d{6}(?:-\d+)?\.(?:tar\.gz|ruyi-backup)\.(\d{1,10})\.partial$/;

  const README = '\uFEFF' + ['这是如意工作台的数据备份。请在如意里打开：设置 → 通用 → 权限与安全 → 备份与恢复 → 从备份恢复。',
    '如果要手工解压：data 是数据文件夹，components 是组件作品。同一个文件可能出现两次，以后一份为准；',
    'index.ndjson 里列出的才是完整清单，每行有路径、大小和 SHA-256。', '在没有中文代码页的 Windows 上，系统自带的 tar 会漏掉中文名的文件；请用 7-Zip 之类的程序。', '',
    'Backup of Ruyi workbench. Restore it in the program: Settings → General → Permissions & safety → Backup and restore.',
    'When unpacking by hand, a later entry replaces an earlier one with the same path, and only the files listed in index.ndjson (path, size, SHA-256) belong to the backup.',
    'The tar that comes with Windows leaves out names that the code page of the computer cannot show; use 7-Zip or the like.', ''].join('\r\n');

  // Everything that belongs into a backup: name in the backup -> { file, size, mtimeMs, id }.
  async function census(where, { include = [], measure = true, signal, onCount } = {}) {
    const rows = new Map(), empty = [], links = [], unreadable = [], omitted = []; let bytes = 0;
    const add = (listing, root, prefix) => {
      for (const [rel, row] of listing.files) { const name = prefix + rel; if (rows.has(name)) continue; rows.set(name, { file: Folders.at(root, rel), ...row }); bytes += row.size; }
      for (const dir of listing.empty) empty.push(prefix + dir);
      for (const row of listing.links) links.push({ path: prefix + row.path, target: row.target });
      for (const row of listing.unreadable) unreadable.push({ path: prefix + row.path, code: row.code });
      for (const row of listing.omitted) omitted.push({ ...row, path: prefix + row.path });
    };
    // The key file and the sealed owner list of data that left encryption open nothing any more (sealed leftovers are
    // refused below); in a backup they would only make plain data look encrypted.
    const omit = rel => Folders.omitReason(rel, include) || (/^(?:work-data-key-v1\.json|migrations\/skill-backup-bindings-v2\.sealed)$/i.test(rel) || where.generation && where.mode === 'plain' && Folders.SPENT_LISTS.test(rel) ? { reason: 'old-key', scope: rel } : null);
    add(await Folders.list(where.active, { omit, measure, signal, onCount }), where.active, 'data/');
    // Receipts that stayed behind when an older version switched to a new generation. What the active data has, counts.
    for (const root of where.receipts || []) if (await Folders.exists(root)) add(await Folders.list(root, { omit: rel => Folders.omitReason('hyperlink/' + rel), signal }), root, 'data/hyperlink/');
    // A folder of works that is there and cannot be opened (a link to a disk that is not connected) counts as not read.
    if (await Folders.exists(where.works)) {
      const listing = await Folders.list(where.works, { omit: rel => /^ruyi-incomplete\.json$/i.test(rel) ? { reason: 'runtime', scope: rel } : Folders.omitReason('uploads/' + rel), signal }).catch(error => { if (!error?.syscall) throw error; unreadable.push({ path: 'components', code: error.code }); });
      if (listing) add(listing, where.works, 'components/');
    }
    const filled = new Set(); for (const name of rows.keys()) for (let end = name.lastIndexOf('/'); end > 0; end = name.lastIndexOf('/', end - 1)) { const dir = name.slice(0, end); if (filled.has(dir)) break; filled.add(dir); }
    return { rows, empty: [...new Set(empty)].filter(dir => !filled.has(dir)), links, unreadable, omitted, bytes };
  }

  // The program's own log goes on while everything else is paused. It only grows, so what was there at the beginning counts.
  const grows = name => /^data\/logs\/[^/]+\.ndjson$/i.test(name);
  // Rows that are still sealed inside a packed journal of an agent run.
  async function sealedInside(file) {
    const source = streams.createReadStream(file), text = source.pipe(zip.createGunzip()); source.on('error', error => text.destroy(error)); let carry = '\n';
    try { for await (const part of text) { const now = carry + part.toString('latin1'); if (/\n\{"w":[23],"/.test(now)) return true; carry = now.slice(-16); } return false; } catch { return false; /* no archive of ours */ } finally { source.destroy(); text.destroy(); }
  }
  const stampOf = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
  // One small file: read at once and closed, so that no writer of ours has to wait for the archive.
  async function readSmall(file, growing) {
    const startedAt = Date.now(), handle = await Folders.patiently(() => io.open(file, 'r'), 5);
    try {
      const before = await handle.stat({ bigint: true }), bytes = Buffer.allocUnsafe(Number(before.size)); let used = 0;
      while (used < bytes.length) { const { bytesRead } = await handle.read(bytes, used, bytes.length - used, used); if (!bytesRead) break; used += bytesRead; }
      const after = await handle.stat({ bigint: true }), body = bytes.subarray(0, used);
      return { body, size: used, mtimeMs: Number(after.mtimeNs / 1000n) / 1000, sha256: cryptoApi.createHash('sha256').update(body).digest('hex'),
        id: growing && used === bytes.length ? stampOf(before) : stampOf(before) === stampOf(after) && used === Number(after.size) ? stampOf(after) : null, startedAt };
    } finally { await handle.close(); }
  }
  // Yields the archive entries of `names` in order, small files read ahead. `done(name, record)` is told what went in,
  // `lost(name, error)` what could not be read at all.
  async function piece(file, at, length, id) {
    const handle = await Folders.patiently(() => io.open(file, 'r'), 5);
    try {
      const stat = await handle.stat({ bigint: true }), bytes = Buffer.allocUnsafe(length); let used = 0;
      if (id !== undefined && stampOf(stat) !== id) return { bytes: bytes.fill(0), whole: false };
      while (used < length) { const { bytesRead } = await handle.read(bytes, used, length - used, at + used); if (!bytesRead) break; used += bytesRead; }
      bytes.fill(0, used); return { bytes, stat, whole: used === length };
    } finally { await handle.close(); }
  }
  async function* pack(names, rows, { done, lost, progress, signal, inspect }) {
    const queue = []; let next = 0, ahead = 0;
    const fill = () => {
      while (next < names.length && queue.length < AHEAD && (ahead < AHEAD_BYTES || !queue.length)) {
        const name = names[next++], row = rows.get(name), small = row.size <= SMALL; ahead += small ? row.size : 0;
        const job = { name, row, small, reading: small ? readSmall(row.file, grows(name)) : null }; job.reading?.catch(() => {}); queue.push(job);
      }
    };
    for (fill(); queue.length; fill()) {
      signal?.throwIfAborted(); const job = queue.shift(); if (job.small) ahead -= job.row.size;
      let record;
      try { record = job.small ? await job.reading : null; }
      catch (error) { if (!Folders.missing(error)) lost(job.name, error); continue; }
      if (record) inspect?.(job.name, record.body, true);
      if (record) { yield Buffer.concat([Format.header(job.name, record.size, record.mtimeMs), record.body, Format.padding(record.size)]); done(job.name, record); progress(1, record.size); continue; }
      // The size is written first, so exactly that many bytes follow. A file that changes half way is filled up; its
      // record then has no stamp and the second pass copies it again.
      const startedAt = Date.now(); let first; try { first = await piece(job.row.file, 0, 0); } catch (error) { if (!Folders.missing(error)) lost(job.name, error); continue; }
      const size = Number(first.stat.size), id = stampOf(first.stat), mtimeMs = Number(first.stat.mtimeNs / 1000n) / 1000, hash = cryptoApi.createHash('sha256');
      yield Format.header(job.name, size, mtimeMs); let whole = true, trouble = null;
      for (let at = 0; at < size;) {
        signal?.throwIfAborted(); const length = Math.min(SMALL, size - at); let part = null;
        if (whole) try { part = await piece(job.row.file, at, length, grows(job.name) ? undefined : id); } catch (error) { if (!Folders.missing(error)) trouble = error; }
        if (!part?.whole) whole = false;
        const body = part ? part.bytes : Buffer.alloc(length); if (whole) inspect?.(job.name, body, at === 0); hash.update(body); at += length; yield body; progress(0, length);
      }
      yield Format.padding(size); if (whole && !grows(job.name)) try { whole = stampOf(await io.stat(job.row.file, { bigint: true })) === id; } catch { whole = false; }
      done(job.name, { size, mtimeMs, sha256: hash.digest('hex'), id: whole ? id : null, startedAt }); if (trouble) lost(job.name, trouble); progress(1, 0);
    }
  }

  function create(host) {
    // Small questions to a model beside the turns (worth remembering? a name for the thread; has a job ended?). With a slow model one takes
    // up to a minute, so it is waited for while everything still works, also when it comes later.
    const ASIDE = new Set(['memory-proposal', 'thread-brief', 'hyperlink-wake', 'hyperlink-ask']);
    const busyNow = () => {
      const { busy, owners } = host.maintenance.status(), aside = (owners?.open || []).filter(row => ASIDE.has(row.kind)).length;
      return Object.entries(busy || {}).filter(([, count]) => count > 0).map(([kind, count]) => ({ kind, count })).concat(aside ? [{ kind: 'other', count: aside }] : []);
    };
    // Waits while everything still works, then closes intake. If running work does not end within a minute after that,
    // intake opens again and the waiting goes on: the interface is never closed for long. With `keep` a successful
    // `work` leaves intake closed; it has taken over the lease then.
    // A request of the page can stay open for long without being in `busy`, for example while its question waits for the user,
    // and with intake closed nobody could answer. So those that are open at the start are waited for first, and so is whatever
    // made intake open again. Later ones do not count: a page that asks all the time must not hold this up.
    // Something without a name (a write that never ends) can also keep the program from getting quiet. Then intake is open
    // for half a minute between the attempts, and the time limit still counts.
    async function settle(ctx, work, { keep = false } = {}) {
      const open = () => (host.maintenance.status().owners?.open || []).map(row => row.id); let held = new Set(open());
      // Questions that the program itself asks a model after a turn are in no table either, and a slow one takes a minute.
      const asking = () => (host.maintenance.status().owners?.open || []).filter(row => ['memory-proposal', 'thread-brief', 'hyperlink-wake'].includes(row.kind)).length;
      const waitsFor = () => { const own = asking(), busy = [...busyNow(), ...(own ? [{ kind: 'other', count: own }] : [])], count = open().filter(id => held.has(id)).length; const rows = busy.length || !count ? busy : [{ kind: 'requests', count }], asks = rows.length && host.questions?.() || 0;
        return asks ? [{ kind: 'questions', count: asks }, ...rows] : rows; };
      const unnamed = () => { const now = host.maintenance.status(); return now.dirty ? [{ kind: 'pendingWrites', count: now.dirty }] : now.writers ? [{ kind: 'writes', count: now.writers }] : [{ kind: 'other', count: 1 }]; };
      const until = Date.now() + (host.quietLimitMs || QUIET_LIMIT_MS);
      for (let stuck = null; ;) {
        if (stuck) { ctx.phase('waiting', { blockers: stuck }); if (Date.now() > until) fail('still_busy', { blockers: stuck }); if (!waitsFor().length) await pause(host.openAgainMs || OPEN_AGAIN_MS, ctx.signal); }
        for (let waiting = waitsFor(); waiting.length || !host.maintenance.accepting(); waiting = waitsFor()) {
          const blockers = waiting.length ? waiting : [{ kind: 'other', count: 1 }];
          ctx.phase('waiting', { blockers }); if (Date.now() > until) fail('still_busy', { blockers });
          await pause(500, ctx.signal);
        }
        ctx.phase('settling'); const closed = new AbortController(), signal = AbortSignal.any([ctx.signal, closed.signal]);
        const lease = host.maintenance.begin({ signal }), timer = setTimeout(() => { held = new Set(open()); stuck = waitsFor(); if (!stuck.length) stuck = unnamed(); closed.abort(); }, (host.closeLimitMs || CLOSE_LIMIT_MS) / (stuck ? 3 : 1));
        const reopen = () => { clearTimeout(timer); if (!signal.aborted) lease.resume(); };
        try { await lease.idle(); } catch (error) { reopen(); if (closed.signal.aborted && !ctx.signal.aborted) continue; throw error; }
        clearTimeout(timer);
        try { const value = await work(lease); if (!keep) reopen(); return value; } catch (error) { reopen(); throw error; }
      }
    }
    async function checkDirectory(directory, where) {
      if (typeof directory !== 'string' || !p.isAbsolute(directory) || directory.length > 1024) fail('directory_invalid');
      directory = p.resolve(directory);
      if ([where.start, where.active, where.works, where.worksReal || where.works].some(root => Folders.contains(root, directory))) fail('directory_inside_data');
      await io.mkdir(directory, { recursive: true }).catch(error => fail('directory_unusable', { code: error.code }, error));
      const real = await io.realpath(directory); if ([where.start, where.active, where.works, where.worksReal || where.works].some(root => Folders.contains(root, real))) fail('directory_inside_data');
      return directory;
    }
    // Leftovers of a backup that was killed. The name carries the process that wrote it; a living one is left alone.
    async function sweep(directory) {
      for (const name of await io.readdir(directory)) { const found = PARTIAL.exec(name); if (found && Number(found[1]) !== process.pid && !host.alive(Number(found[1]))) await io.unlink(p.join(directory, name)).catch(() => {}); }
    }
    // Two programs can finish a backup of the same second in one folder. A rename would replace the other one's file.
    async function nameIt(partial, target) {
      const cut = target.endsWith('.tar.gz') ? target.length - 7 : target.length - p.extname(target).length;
      for (let n = 0; ; n++) {
        const name = n ? target.slice(0, cut) + '-' + n + target.slice(cut) : target;
        try { await io.link(partial, name); await Folders.patiently(() => io.unlink(partial)).catch(() => {}); return name; }
        catch (error) { if (error?.code === 'EEXIST' || await Folders.exists(name) && await Folders.exists(partial) && error?.syscall === 'link') continue; if (error?.syscall !== 'link') throw error; await Folders.rename(partial, name); return name; }     // a disk without hard links
      }
    }
    async function run({ directory, password, include = [], skipUnreadable = false }, ctx) {
      const where = await host.where();
      if (where.mode !== 'plain') fail('encrypted_first');
      const sealed = new Set();
      if (password !== undefined && !Format.passwordOk(password)) fail('password_invalid');
      directory = await checkDirectory(directory, where); await sweep(directory);
      ctx.phase('listing'); const first = await census(where, { include, signal: ctx.signal });
      const limit = host.maxFiles || MAX_FILES; if (first.rows.size > limit) fail('too_many_files', { count: first.rows.size, limit });
      ctx.total(first.rows.size, first.bytes);
      const created = new Date(host.now()), extension = password === undefined ? '.tar.gz' : '.ruyi-backup';
      let target; for (let n = 0; ; n++) { target = p.join(directory, 'Ruyi-' + stampName(created) + (n ? '-' + n : '') + extension); if (!await Folders.exists(target)) break; }
      const partial = target + '.' + process.pid + '.partial', records = new Map(), lost = new Map(), seen = new Set(); let last = first, summary = null, carry = '', keysMissing = [];
      // Whatever ends the writing (cancel, full disk) must also end the quiet pass, or intake would stay closed.
      const broken = new AbortController(), signal = AbortSignal.any([ctx.signal, broken.signal]);
      const options = { signal, progress: ctx.progress, done: (name, record) => { delete record.body; records.set(name, record); seen.add(name); lost.delete(name); }, lost: (name, error) => { records.delete(name); lost.set(name, error.code || 'EIO'); },
        inspect: (name, bytes, first) => { if (!name.startsWith('data/') || !Folders.managed(name.slice(5))) return; if (first) { sealed.delete(name); carry = ''; } const text = carry + bytes.toString('latin1'); if (Folders.looksSealed(name.slice(5), text)) sealed.add(name); carry = text.slice(-16); } };
      async function* body() {
        yield Format.entry(Format.MANIFEST, JSON.stringify({ kind: Format.KIND, format: Format.FORMAT, createdAt: created.toISOString(), app: host.version, source: where.start, names: where.names, works: [...new Set([where.works, where.worksReal])],
          planned: { files: first.rows.size, bytes: first.bytes }, include, omitted: first.omitted }), created.getTime());
        yield Format.entry(Format.README, README, created.getTime());
        ctx.phase('copying'); yield* pack([...first.rows.keys()], first.rows, options);
        // The second pass is part of the same stream: the archive waits here until the program is quiet.
        const queue = [], signals = []; let finished = false, failure = null;
        const wake = () => { while (signals.length) signals.shift()(); }, turn = async () => { signal.throwIfAborted(); await new Promise(resolve => signals.push(resolve)); signal.throwIfAborted(); };
        signal.addEventListener('abort', wake, { once: true });
        const settled = settle({ ...ctx, signal, phase: ctx.phase.bind(ctx) }, async lease => {
          // Intake is closed, but a write that was already queued can still land. Then the list is read once more. The
          // program's log goes on (refused requests are noted there); one row more or less does not matter.
          const admitted = () => { const now = host.maintenance.status(); return [now.owners?.admittedTotal, now.admitted, now.writers].join(); };
          for (let round = 0; ; round++) { const before = admitted(); await pass(); if (before === admitted()) break; if (round === 4) fail('still_busy', { blockers: busyNow() }); await lease.idle(); }
          const secrets = password === undefined ? null : await host.secrets(); if (secrets) { keysMissing = secrets.problems || []; queue.push(Format.entry(Format.SECRETS, JSON.stringify(secrets), created.getTime())); }
        }).then(() => { finished = true; wake(); }, error => { failure = error || Error('aborted'); wake(); });
        async function pass() {
          last = await census(where, { include, measure: false, signal });
          const changed = [...last.rows].filter(([name, row]) => { const record = records.get(name); return !record || record.id !== row.id || record.startedAt - row.mtimeMs < RACY_MS; }).map(([name]) => name);
          for (const row of last.unreadable) lost.set(row.path, row.code);
          for await (const part of pack(changed, last.rows, options)) { queue.push(part); wake(); while (queue.length > 8) await turn(); }
        }
        while (!finished || queue.length) { if (failure) throw failure; if (queue.length) { yield queue.shift(); wake(); } else await turn(); }
        await settled; if (failure) throw failure;
        // A record without a stamp changed while it was read even in the quiet pass: another program writes to it. What
        // was read is a mixture (a large file even has gaps), so it does not count.
        for (const [name, record] of records) if (!last.rows.has(name)) records.delete(name); else if (!record.id) { records.delete(name); lost.set(name, 'CHANGING'); }
        const gone = [...lost].map(([path, code]) => ({ path, code }));
        if (gone.length && !skipUnreadable) fail('unreadable', { count: gone.length, files: gone.slice(0, 20) });
        // A work copy of a helper is merged by comparing it with where it began: a file that is missing would count as deleted,
        // and the merge would delete it in the project. So a copy that is not whole stays out of the backup as a whole.
        // Beside it lie its record (.json) and the mark of an earlier gap (.incomplete): they belong to it.
        const copyOf = name => Folders.helperCopy(name, 'data/'), torn = new Set(gone.map(row => copyOf(row.path)).filter(Boolean)), inTorn = name => torn.has(copyOf(name));
        if (torn.size) { for (const name of records.keys()) if (inTorn(name)) records.delete(name); last.empty = last.empty.filter(dir => !inTorn(dir)); for (const id of torn) { const path = 'data/agent-worktrees/' + id; if (!gone.some(row => row.path === path)) gone.unshift({ path, code: 'HELPER_COPY' }); } }
        // A sealed record needs a key that stays on this computer. Such a backup could not be read anywhere else.
        for (const name of sealed) if (!records.has(name)) sealed.delete(name);
        if (where.leftovers || first.omitted.some(row => row.reason === 'old-key')) for (const name of records.keys()) if (/^data\/agent-runs\/.+\.events\.ndjson\.gz$/i.test(name) && await sealedInside(last.rows.get(name).file)) sealed.add(name);
        if (sealed.size) fail('sealed_leftovers', { count: sealed.size, files: [...sealed].slice(0, 20) });
        const text = Format.indexText(records, last.empty, [...seen].filter(name => !records.has(name)));
        const bytes = [...records.values()].reduce((sum, row) => sum + row.size, 0); summary = { files: records.size, bytes, unreadable: gone, links: last.links, omitted: first.omitted, keysMissing, keysHere: password === undefined && ['data/credential-vault-v1.json', 'data/external-bot-credentials.json'].some(name => records.has(name)), complete: !gone.length && !last.links.length && !keysMissing.length };
        yield Format.entry(Format.INDEX, text, created.getTime());
        yield Format.entry(Format.END, JSON.stringify({ files: records.size, bytes, index: cryptoApi.createHash('sha256').update(text).digest('hex'), complete: summary.complete, unreadable: gone, links: last.links }), created.getTime());
        yield Format.tarEnd();
      }
      try {
        await Format.write(partial, body(), { password, signal });
        ctx.phase('checking'); const size = (await io.stat(partial)).size; ctx.total(0, size);
        let before = 0; await Format.verify(partial, { password, signal: ctx.signal, onBytes: at => { ctx.progress(0, at - before); before = at; } });
        target = await nameIt(partial, target); await Folders.flush([directory]);
        return { file: target, size, encrypted: password !== undefined, ...summary };
      } catch (error) { broken.abort(error); await io.unlink(partial).catch(() => {}); if (error?.code === 'ENOSPC') fail('disk_full', {}, error); throw error; }
    }
    const scan = async ({ include = [], signal } = {}) => { const where = await host.where(), found = await census(where, { include, signal });
      return { files: found.rows.size, bytes: found.bytes, omitted: found.omitted, links: found.links.slice(0, 50), linkCount: found.links.length, unreadable: found.unreadable.slice(0, 20) }; };
    return Object.freeze({ run, scan, settle, census });
  }
  return Object.freeze({ create, PARTIAL });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'), require('node:fs'), require('node:zlib'));
