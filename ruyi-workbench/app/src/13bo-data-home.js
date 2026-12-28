// Where the data lives, and moving it (docs/architecture/data-backup.md, "Back to the usual place", "Old copies"). The
// copying itself is done by the converter program; this module only exchanges complete, checked folders.
//
// Moving back is offered in the plain case only: no links, everything on one disk, nobody else at work there. The former
// folder stays the current data until the exchange is complete, and nobody ever works in the copy. So a start after a
// kill has two ways only: finish the exchange, or take everything back.
const DataHome = ((io, p, cryptoApi, fs) => {
  const Format = DataBackupFormat, Folders = DataFolders, fail = Format.fail;
  const day = now => new Date(now).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  const readJson = async file => { try { return JSON.parse(await io.readFile(file, 'utf8')); } catch (error) { if (Folders.missing(error)) return null; return undefined; } };
  const WORKS = '-components';
  // Folders that were the data in use until this program put another one in their place. Only these can be offered for removal.
  const REPLACED = new Set(['moved', 'switched', 'converted', 'rehearsal']);

  // Plain data that can be used (again). What a conversion left is encrypted.
  const USABLE = new Set(['restored', 'moved', 'switched', 'between']);

  // Nothing is above a drive, also when it is away.
  const real = async dir => { try { return await io.realpath(dir); } catch (error) { if (!Folders.missing(error)) throw error; const link = await io.readlink(dir).catch(() => null); return link ? p.resolve(p.dirname(dir), link) : p.dirname(dir) === dir ? dir : p.join(await real(p.dirname(dir)), p.basename(dir)); } };
  // A folder is known by its id, not by its name.
  const isIt = async (dir, id) => { const stat = id && await Folders.exists(dir); if (!stat) return false; const now = Folders.identity(stat); return now.dev === id.dev && now.ino === id.ino; };
  const idOf = async dir => { const stat = await Folders.exists(dir); return stat ? Folders.identity(stat) : null; };
  const fsHas = file => { try { fs.lstatSync(file); return true; } catch { return false; } };
  const PASSED = Symbol('another Ruyi has the folders'), pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });
  // beside: the name with this ending has to be free too.
  async function freeName(base, beside = '') { for (let n = 0; ; n++) { const name = n ? base + '-' + n : base; if (!await Folders.exists(name) && !(beside && await Folders.exists(name + beside))) return name; } }
  const pairs = plan => [plan.works, plan.data].filter(Boolean);
  // Copies the files that `to` does not have, or has in an older state. Returns the names that could not be read.
  async function bringAlong(from, to, only) {
    if (!(await Folders.exists(from))?.isDirectory()) return []; const listing = await Folders.list(from), wanted = rel => !Array.isArray(only) || only.some(name => rel === name || rel.startsWith(name + '/')), failed = listing.unreadable.map(row => row.path).filter(wanted);
    for (const [rel, info] of listing.files) if (wanted(rel)) try {
      // The copy has the time of the original, cut to milliseconds.
      const target = Folders.at(to, rel), there = await Folders.exists(target); if (there && (!there.isFile() || Number(there.mtimeNs / 1000n) / 1000 >= info.mtimeMs - 5)) continue;
      await io.mkdir(p.dirname(target), { recursive: true });
      const stage = target + '.' + process.pid + '.' + cryptoApi.randomBytes(4).toString('hex') + '.tmp';
      try { await Folders.patiently(() => io.copyFile(Folders.at(from, rel), stage)); await io.utimes(stage, new Date(info.mtimeMs), new Date(info.mtimeMs)); await Folders.rename(stage, target); } catch (error) { await io.unlink(stage).catch(() => {}); throw error; }
    } catch { failed.push(rel); }
    return failed;
  }
  // The fingerprint of `dir` if `other` has everything that is in it now, else null.
  async function everythingIn(dir, other) {
    try { if (!await Folders.exists(dir)) return null; const listing = await Folders.list(dir); return await Folders.onlyHere(dir, listing, other, await Folders.exists(other) ? await Folders.list(other) : { files: new Map(), links: [] }) ? null : Folders.fingerprint(listing); } catch { return null; }
  }
  // null: there is none. undefined: damaged. One that cannot be opened now stops the start: without it a folder that is
  // missing for the moment would be made anew.
  async function readPlan(file) {
    let bytes; try { bytes = await Folders.patiently(() => io.readFile(file, 'utf8'), 12); } catch (error) { if (Folders.missing(error)) return null; return fail('move_journal_busy', { path: file }, error); }
    try { return JSON.parse(bytes) ?? undefined; } catch { return undefined; }
  }
  // Folders next to the usual place that a move left: its copies, and with `more` also what it put aside.
  async function leftOvers(usual, more) {
    const base = await real(usual), out = []; for (const name of (await io.readdir(p.dirname(base)).catch(() => [])).sort().reverse()) { const rest = name.startsWith(p.basename(base)) ? name.slice(p.basename(base).length) : ''; if (/^\.incoming-[a-f0-9]{8}(?:-components)?(?:\.incomplete)?$/.test(rest) || more?.test(rest.replace(/^-components/, ''))) out.push(p.join(p.dirname(base), name)); }
    return out;
  }

  function create(host) {
    const control = p.join(host.home, '.ruyi'), oldFile = p.join(control, 'data-old-copies-v1.json');
    // One journal for each usual place: several installations of one user must not touch each other's.
    const journalFile = usual => p.join(control, 'data-move-' + cryptoApi.createHash('sha256').update(Folders.key(usual)).digest('hex').slice(0, 16) + '.json');
    let held = null, locks = null, restart = null, notice = null, previous = null, tasksBack = null;

    // A folder that the program can start from. The settings can lie in a generation (.work-data), as 3.1 left them.
    const holdsData = async dir => { const id = String((await readJson(p.join(dir, '.work-data', 'active-v1.json')))?.id || ''); return !!await Folders.exists(p.join(dir, ...(/^[a-f0-9]{48}$/.test(id) ? ['.work-data', 'generations', id] : []), 'config.json')); };

    // Asked of the folder and not of the list: the converter on the command line writes nothing into it. The start asks the same
    // question (13bs): on data where it stops, nobody could switch back. Remembered for a moment, because the page asks often; a
    // folder with a key file is read as a whole, so what took long is remembered longer.
    const plainSeen = new Map();
    async function holdsPlainData(dir, fresh = false) {
      if (!await holdsData(dir)) return false; const id = Folders.identity(await io.stat(dir, { bigint: true })), name = id.dev + ':' + id.ino, seen = plainSeen.get(name); if (seen && !fresh && Math.abs(host.now() - seen.at) < seen.keep) return seen.plain;
      const began = host.now(), plain = (await DataSigns.look(dir, 8)).stop === '', at = host.now(); plainSeen.set(name, { at, plain, keep: Math.max(30000, 10 * (at - began)) }); return plain;
    }

    async function where() {
      const start = await real(host.dataRoot()), found = await Folders.encryptionSigns(start), usual = p.resolve(host.usual()), usualReal = await real(usual), works = p.resolve(host.works());
      const generations = found.generation ? (await io.readdir(p.join(start, '.work-data', 'generations')).catch(() => [])).filter(name => /^[a-f0-9]{48}$/.test(name) && name !== found.generation).map(name => p.join(start, '.work-data', 'generations', name)) : [];
      const place = { start, active: found.active, generation: found.generation, works, worksReal: await real(works), usual, usualReal, explicit: host.explicit(), names: Folders.places(host.names?.(), [start]), mode: found.written ? 'encrypted' : 'plain', leftovers: found.leftovers, signs: found.signs, unfinished: found.unfinished,
        receipts: found.generation ? [start, ...generations].map(root => p.join(root, 'hyperlink')) : [], atHome: Folders.same(start, usualReal) && !found.generation };
      return { ...place, obstacle: await obstacleOf(place) };
    }

    // ── what stands in the way of moving back ───────────────────────────────────────────────────────────────────
    // Seen with a look at four folders, so the page can say it before anybody tries. null: nothing.
    // `encrypted` tells which other way there is: a backup and its restore, or converting into a new folder.
    async function obstacleOf({ start, works, usual, explicit, mode, leftovers }) {
      const encrypted = mode === 'encrypted' || leftovers, because = (suffix, path) => ({ code: 'data_backup.' + suffix, params: { path, encrypted } });
      if (host.legacy()) return because('move_legacy', start); if (explicit && host.desktop()) return because('move_window', usual);
      let disk = null;
      for (const dir of [p.resolve(host.dataRoot()), works, usual, usual + WORKS]) {
        const stat = await Folders.exists(dir); if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) return because('move_link', dir);
        const on = (stat || await io.stat(p.dirname(dir), { bigint: true }).catch(() => null))?.dev; if (on === undefined || disk !== null && on !== disk) return because('move_volume', dir); disk = on;
      }
      return null;
    }
    // Links inside what would be moved or merged: whether one leads to another disk, to one that is away or back into the
    // data, moving it right is guesswork. The user is told its name.
    async function refuseLinks(place) {
      for (const root of [place.start, place.works, p.join(place.usualReal, 'hyperlink'), p.join(place.usualReal, 'agent-worktrees'), place.usualReal + WORKS]) {
        const stat = await Folders.exists(root); if (!stat) continue; const links = stat.isSymbolicLink() ? [{ path: '' }] : (await Folders.list(root)).links; if (links.length) fail('move_links_inside', { path: p.join(root, links[0].path), count: links.length, encrypted: place.mode === 'encrypted' || place.leftovers });
      }
    }

    // ── old copies ──────────────────────────────────────────────────────────────────────────────────────────────
    // items: the copies. late: works folders that a component could still write into until the restart after a move.
    let known = [];
    const usable = row => typeof row?.path === 'string' && p.isAbsolute(row.path);
    async function oldState() { const value = await readJson(oldFile), items = Array.isArray(value?.items) ? value.items.filter(usable) : [], late = Array.isArray(value?.late) ? value.late.filter(row => usable({ path: row?.from }) && usable({ path: row?.to })) : []; known = items.map(row => row.path); return { items, late }; }
    async function saveOld({ items, late }) { await io.mkdir(control, { recursive: true }); await Folders.writeDurable(oldFile, JSON.stringify({ schema: 1, items, late }, null, 2)); known = items.map(row => row.path); }
    // into: the data folder (its id) that had everything in it when it had the fingerprint `seen`. What is missing there now
    // was deleted by the user. Without them, or when something was written since, a copy is compared file by file.
    async function remember(dirs, reason, { into = null, seen = null, since = host.now() } = {}) {
      const state = await oldState(), rows = state.items, now = new Date(since).toISOString();
      for (const dir of dirs) {
        const stat = dir && await Folders.exists(dir); if (!stat?.isDirectory() || stat.isSymbolicLink()) continue; const id = Folders.identity(stat), row = rows.find(item => item.dev === id.dev && item.ino === id.ino);
        // What is known about a folder is not overwritten by a guess from its name, and gaps stay gaps.
        if (!row) rows.push({ path: dir, ...id, reason, createdAt: now, into, seen }); else { row.path = dir; if (reason !== 'unfinished' && reason !== 'restored') Object.assign(row, { reason: row.reason === 'gaps' ? 'gaps' : reason, createdAt: now, ...(into ? { into, seen } : {}) }); }
        // What went into this folder is in the new one too, if the new one has everything of it.
        if (into && seen && reason !== 'gaps') for (const item of rows) if (item.into?.dev === id.dev && item.into.ino === id.ino) item.into = into;
      }
      await saveOld(state);
    }
    // A folder that is in use (again) is no old copy, for no program of this user.
    async function forget(dirs) {
      const state = await oldState(), used = []; for (const dir of dirs) { const stat = dir && await Folders.exists(dir); if (stat) used.push({ path: dir, ...Folders.identity(stat) }); }
      const items = state.items.filter(row => !used.some(dir => Folders.same(dir.path, row.path) || dir.dev === row.dev && dir.ino === row.ino)); if (items.length !== state.items.length) await saveOld({ ...state, items });
    }
    // What the next start of the default program and moves that are not finished still need.
    async function claims() {
      const out = [], add = dir => { if (typeof dir === 'string' && p.isAbsolute(dir)) out.push(dir); }, record = await host.preference.inspect(); if (record.present) add(record.value?.base);
      for (const name of await io.readdir(control).catch(() => [])) if (/^data-move-[a-f0-9]{16}\.json$/.test(name)) { const plan = await readJson(p.join(control, name)); add(plan?.former); for (const pair of [plan?.data, plan?.works]) for (const key of ['usual', 'incoming', 'aside']) add(pair?.[key]); }
      return out;
    }
    // The works of a data folder lie next to it.
    const baseOf = dir => /-components$/i.test(dir) ? dir.slice(0, -WORKS.length) : dir, isWorks = dir => /-components(?:-old-[\d-]+)?(?:\.removing(?:-\d+)?)?$/i.test(dir), REMOVING = /\.removing(?:-\d+)?$/;
    const claimed = (dir, list) => list.some(root => Folders.overlap(root, dir) || Folders.overlap(root, baseOf(dir)));
    const inUse = (dir, place) => [place.start, place.active, place.works, place.worksReal, place.usual, place.usualReal, place.usualReal + WORKS].some(root => Folders.overlap(root, dir));
    // `why` a copy is only shown: 'kind' (no replaced data: restored, unfinished, …), 'changed' (another folder by now),
    // 'held' (in use, or needed until the next start), 'only' (`only` names something that the data in use does not have),
    // 'unread' (something in it cannot be looked at now), 'unmeasured'. In doubt a copy cannot be removed here; the user
    // sees its path and can look into it. `usable`: plain data that is not in use; the page offers to switch to it.
    async function oldCopies({ measure = false, just } = {}) {
      const place = await where(), state = await oldState(), rows = [], listings = {}, mine = await idOf(place.start); let list = null; try { list = await claims(); } catch { /* unreadable: then nothing is offered */ }
      const present = async root => listings[root] ||= await Folders.exists(root) ? await Folders.list(root) : { files: new Map(), links: [] };
      // Older data in the usual place while the data in use is elsewhere: no old copy, but the way back to it.
      if (!Folders.same(place.start, place.usualReal) && !place.explicit && !restart && !just) try { if (await holdsData(place.usual)) { const size = measure ? await Folders.list(place.usual) : null, id = await idOf(place.usualReal), before = state.items.find(row => row.dev === id?.dev && row.ino === id?.ino)?.reason; rows.push({ path: place.usual, reason: before === 'gaps' ? 'gaps' : 'usual', createdAt: null, removable: false, why: 'kind', changed: false, usable: !['gaps', 'converted'].includes(before) && await holdsPlainData(place.usual), ...(size ? { files: size.files.size, bytes: size.bytes } : {}) }); } } catch { /* cannot be looked at now */ }
      for (const row of state.items) try {
        // A removal that was interrupted, before or after the list was written: the same folder under its last name.
        let dir = row.path, stat = await Folders.exists(dir); for (let n = 0; !stat && n < 10; n++) { dir = row.path + '.removing' + (n ? '-' + n : ''); if (await isIt(dir, row)) stat = await Folders.exists(dir); }
        if (!stat || just && dir !== just || [place.start, place.works, place.worksReal, place.usual, place.usualReal].some(used => Folders.same(used, dir))) continue; const same = stat.isDirectory() && !stat.isSymbolicLink() && await isIt(dir, row);
        let why = null, only = null, size = null;
        if (!same) why = 'changed'; else if (!REPLACED.has(row.reason)) why = 'kind';
        else if (restart || !list || inUse(dir, place) || claimed(dir, list) || state.late.some(item => Folders.overlap(item.from, dir))) why = 'held';
        if (measure && same) try {
          size = await Folders.list(dir); const root = isWorks(dir) ? place.works : place.active, taken = row.into && row.seen && mine && row.into.dev === mine.dev && row.into.ino === mine.ino && Folders.fingerprint(size) === row.seen && !size.unreadable.length;
          if (!why && !taken && row.reason !== 'rehearsal' && !REMOVING.test(dir)) { only = await Folders.onlyHere(dir, size, root, await present(root)); why = only?.why || null; }
        } catch { why ||= 'unread'; }
        else why ||= 'unmeasured';
        rows.push({ path: dir, reason: row.reason, createdAt: row.createdAt, removable: why === null, why, changed: !same, usable: same && why !== 'held' && USABLE.has(row.reason) && !isWorks(dir) && !REMOVING.test(dir) && !place.explicit && !restart && await holdsPlainData(dir), ...(only ? { only: only.path } : {}), ...(size ? { files: size.files.size, bytes: size.bytes } : {}) });
      } catch { if (!just) rows.push({ path: row.path, reason: row.reason, createdAt: row.createdAt, removable: false, why: 'unread', changed: false, usable: false }); /* its disk answers with an error: the others are shown all the same */ }
      return rows;
    }
    // Removes exactly the named folders, and only if they are the very folders that were recorded and no Ruyi, also none
    // that was started with RUYI_HOME, works in them now.
    async function removeOld({ paths }, ctx) {
      if (!Array.isArray(paths) || !paths.length) fail('nothing_chosen'); const listed = await oldCopies({ measure: true }), removed = []; let bytes = 0;
      const refuse = dir => fail('old_copy_not_removable', { path: String(dir) }); for (const dir of paths) if (!listed.find(item => item.path === dir)?.removable) refuse(dir);
      // The present data can use a folder of an old copy through a link (attachments on another disk, for example).
      const place = await where(); for (const named of [place.active, place.works]) { const root = await real(named); if (await Folders.exists(root)) for (const link of (await Folders.list(root)).links) {
        const file = Folders.at(root, link.path), leads = [await io.realpath(file).catch(() => null), link.target && p.resolve(p.dirname(file), link.target)], hit = paths.find(dir => leads.some(to => to && Folders.contains(dir, to))); if (hit) fail('old_copy_linked', { path: hit, name: link.path });
      } }
      for (const dir of paths) {
        if (ctx?.signal?.aborted) break;   // "Cancel": what is gone is gone, the rest stays
        const base = baseOf(dir), release = await Folders.exists(base) ? await host.own([base]) : async () => {}; if (!release) refuse(dir);
        try {
          ctx?.phase('removing', { path: dir }); const [row] = await oldCopies({ measure: true, just: dir }); if (!row?.removable) refuse(dir); const id = await idOf(dir);
          // On a full disk the list cannot be written now. The name says enough, and the list is written when there is room.
          let doomed = dir; if (!REMOVING.test(dir)) { doomed = await freeName(dir + '.removing'); try { await Folders.rename(dir, doomed); } catch (error) { fail('folder_busy', { path: dir }, error); } }
          const update = async change => { const state = await oldState(); await saveOld({ ...state, items: change(state.items, item => item.dev === id.dev && item.ino === id.ino) }); };
          await update((items, isRow) => items.map(item => isRow(item) ? { ...item, path: doomed } : item)).catch(() => {});
          try { await Folders.removeTree(doomed); } catch (error) { fail('folder_busy', { path: error?.path ? String(error.path) : doomed }, error); }
          await update((items, isRow) => items.filter(item => !isRow(item))).catch(() => {}); removed.push(dir); bytes += row.bytes;
        } finally { await release(); }
      }
      return { removed, bytes };
    }

    // ── works that come late ────────────────────────────────────────────────────────────────────────────────────
    // A component that was at work during the move still wrote into the former works folder until the restart. The next
    // start of the program that has these works takes them along. `only`: what a locked file left over at an earlier start.
    async function catchUp() {
      const state = await oldState(), mine = await real(p.resolve(host.works())), into = await idOf(await real(host.dataRoot())); if (!state.late.some(row => Folders.same(row.to, mine))) return; const left = [];
      for (const row of state.late) {
        if (!Folders.same(row.to, mine)) { left.push(row); continue; } let failed; try { failed = await bringAlong(row.from, row.to, row.only); } catch { left.push(row); continue; }
        if (failed.length) { left.push({ from: row.from, to: row.to, only: failed }); continue; } const seen = await everythingIn(row.from, row.to);
        if (seen) for (const item of state.items) if (Folders.same(item.path, row.from)) Object.assign(item, { into, seen });
      }
      await saveOld({ items: state.items, late: left });
    }

    // ── closing until restart ───────────────────────────────────────────────────────────────────────────────────
    const closeUntilRestart = (lease, reason, target, release) => { held = lease; locks = release; restart = { reason, target }; };
    // The desktop's normal shutdown wants the pause for itself. The one held here is handed over, not asked for twice.
    const takeLease = () => { const lease = held; held = null; return lease; };
    const noMoveWaiting = async place => { if (await readPlan(journalFile(place.usual)).catch(() => true)) fail('restart_first'); };
    // From here on the job cannot be cancelled any more (13bp): a cancel would open the program again in the middle of it.
    const pointOfNoReturn = ctx => { ctx.signal.throwIfAborted(); ctx.phase('exchanging'); };
    // Takes the locks of folders that are about to become the data, so that no other Ruyi can start there. They are kept
    // until this program ends, or until everything is taken back.
    async function own(dirs, code, params) { const release = await host.own(dirs); if (!release) fail(code, { path: dirs[0], ...params }); return release; }

    // Which tasks did the data in use run? What is due for them in another copy was already made. A task that it does not
    // have (set after the backup, for example), or all of them if they were switched off, was made by nobody and is still
    // made up. In doubt nothing runs twice.
    async function ranTasks(root) {
      const tasks = await Folders.readTasks(root).catch(() => undefined), ids = tasks === null ? [] : tasks?.tasks && Object.values(tasks.tasks).map(row => row?.id);
      if ((await readJson(p.join(root, 'config.json')) || await readJson(p.join(root, 'config.json.prev')))?.schedulerEnabledV1 === false) return () => false;
      return id => !ids || ids.includes(id);
    }
    async function switchTo({ target }, ctx) {
      const place = await where(); if (place.explicit) fail('place_is_set', { path: target }); if (restart) fail('restart_first'); await noMoveWaiting(place);
      // The usual place itself can be a link to another disk; the program starts through it, without a start record.
      const usual = Folders.same(target, place.usual) || Folders.same(target, place.usualReal), dir = usual ? place.usualReal : target; if (usual) target = place.usual;
      const stat = await Folders.exists(dir).catch(() => null); if (!stat?.isDirectory() || stat.isSymbolicLink() || !Folders.same(await io.realpath(dir), dir) || Folders.overlap(dir, place.start)) fail('target_invalid');
      if (!await holdsData(dir)) fail('target_invalid'); if (!await holdsPlainData(dir, true).catch(error => fail('folder_busy', { path: String(error?.path || target) }, error))) fail('target_encrypted', { path: target });
      const release = await own([dir], 'folder_in_use');
      try { return await host.settle(ctx, async lease => { pointOfNoReturn(ctx); const dirs = [place.start, place.works];
        // Noted before the start record changes: a kill in between must not make the former folder unknown.
        await remember(dirs, 'switched').catch(() => {}); try { tasksBack = await Folders.dropDueTimes((await Folders.encryptionSigns(dir)).active, await ranTasks(place.active)); previous = { ...await (usual ? setUsual(target) : setStart(target)), dirs }; } catch (error) { await forget(dirs).catch(() => {}); throw error; } closeUntilRestart(lease, 'switched', target, release);
        // Now is the moment to see whether the new data has everything of the former: nobody has worked in it yet.
        const into = await idOf(dir); for (const [former, now] of [[place.start, dir], [place.works, target + WORKS]]) await remember([former], 'switched', { into, seen: await everythingIn(former, now) }).catch(() => {});
        await rememberAway(previous.before.value, place.start).catch(() => {}); return { target }; }, { keep: true }); }
      catch (error) { tasksBack = null; await release(); throw error; }
    }
    async function undoSwitch() {
      if (restart?.reason !== 'switched' || !previous) fail('nothing_to_undo');
      await startBack(previous.target, previous.before); await forget(previous.dirs).catch(() => {}); if (previous.made) await remember(previous.made, 'restored').catch(() => {}); previous = null; restart = null; const release = locks; locks = null; await release?.(); takeLease()?.resume(); return { start: (await where()).start };
    }
    // The start record named a folder that is away (a disk that is not connected), so the program ran elsewhere. After the
    // switch nothing else names it any more; when it is back, the page shows it.
    async function rememberAway(value, start) {
      if (!value?.base || !value.baseIdentity || Folders.same(value.base, start)) return; const state = await oldState(), { dev, ino } = value.baseIdentity; if (state.items.some(row => row.dev === dev && row.ino === ino)) return;
      await saveOld({ ...state, items: [...state.items, { path: value.base, dev, ino, reason: 'switched', createdAt: new Date(host.now()).toISOString(), into: null, seen: null }] });
    }
    // The start preference is the record of 13aw; its writer checks folder and record again before and after.
    async function setStart(target) {
      const before = await host.preference.inspect(), stat = await io.lstat(target, { bigint: true });
      try {
        await host.preference.write({ schema: 1, kind: 'restored-boot-root', base: target, baseIdentity: Folders.identity(stat), authority: { generation: 0, id: null, mode: 'plain', sha256: null },
          resultId: cryptoApi.randomBytes(24).toString('hex'), resultSha256: cryptoApi.createHash('sha256').update(target).digest('hex'), createdAt: new Date(host.now()).toISOString() }, before.present ? before.receipt : null);
      } catch (error) { await startBack(target, before); throw error; }     // the record can be written although its writer reports an error
      return { target, before };
    }
    // The usual place needs no record: without one the program starts there.
    async function setUsual(target) {
      const before = await host.preference.inspect(); if (before.present) try { await host.preference.remove(before.receipt); } catch (error) { await startBack(target, before).catch(() => {}); throw error; }
      return { target, before };
    }
    // Looks what the record says now: whoever asks for this does not know how far the writing got.
    async function startBack(target, before) {
      const now = await host.preference.inspect();
      if (now.present && !Folders.same(now.value.base, target)) { /* it names the former folder, or another one */ }
      else if (before.present) await host.preference.write(before.value, now.present ? now.receipt : null, { back: true }); else if (now.present) await host.preference.remove(now.receipt);
      // No start goes to the target any more, so its tasks get their times back.
      const back = tasksBack; tasksBack = null; await back?.().catch(() => {});
    }

    // ── the exchange ────────────────────────────────────────────────────────────────────────────────────────────
    // The plan lies in the journal from before the first rename until everything is tidy. Each pair is a folder at the
    // usual place: `incoming` is the complete copy (known by its id), `aside` where the present one goes (`had` is its id).
    // gaps: something of the former folder could not be taken along. Then it is never offered for removal: what is missing,
    // and for encrypted data the only key, are in it.
    // seen: the former data as it was before the copy began. A file that came after that is not in the copy.
    async function draw(place, incoming, seen, { worksTarget, complete }) {
      // The works are put aside next to their data and under its name. So that folder can be used again with its own works.
      const old = await freeName(place.usualReal + '-old-' + day(host.now()), WORKS), pair = async (usual, copy, aside) => ({ usual, incoming: copy, aside, id: await idOf(copy), had: await idOf(usual), seen: Folders.fingerprint(await Folders.list(copy)) });
      return { schema: 2, at: host.now(), usual: place.usual, former: place.start, formerId: await idOf(place.start), seen, gaps: complete === false, data: await pair(place.usualReal, incoming, old), works: worksTarget ? await pair(place.usualReal + WORKS, incoming + WORKS, old + WORKS) : null };
    }
    // Something that is neither the copy nor the folder of the plan: only an older version, or a component that outlived a
    // kill, can have made it in between. It is never thrown away.
    async function setStrayAside(pair) {
      const works = pair.aside.endsWith(WORKS); let stray; for (let n = 0; !stray || await Folders.exists(stray); n++) stray = baseOf(pair.aside) + '-between' + (n ? '-' + n : '') + (works ? WORKS : '');
      await Folders.rename(pair.usual, stray); await remember([stray], 'between'); return stray;
    }
    // Every step is a rename that is skipped when it is done already, so this can be repeated from every half way state.
    async function forward(plan) {
      for (const pair of pairs(plan)) {
        if (await isIt(pair.usual, pair.id)) continue; if (!await isIt(pair.incoming, pair.id)) fail('move_lost', { path: pair.incoming });
        let stray = null; if (await Folders.exists(pair.usual)) { if (await isIt(pair.usual, pair.had)) await Folders.rename(pair.usual, pair.aside); else stray = await setStrayAside(pair); }
        await Folders.rename(pair.incoming, pair.usual); if (stray && pair === plan.works) await bringAlong(stray, pair.usual);
      }
    }
    // The same in reverse. Afterwards the former data and works are where they were and the copy is gone, except if somebody
    // saved something in it: then it stays and is shown.
    async function takeBack(plan) {
      for (const pair of pairs(plan).reverse()) {
        if (await isIt(pair.usual, pair.id)) await Folders.rename(pair.usual, pair.incoming);
        if (!await isIt(pair.aside, pair.had)) continue; const stray = await Folders.exists(pair.usual) ? await setStrayAside(pair) : null;
        await Folders.rename(pair.aside, pair.usual); if (stray && pair === plan.works) await bringAlong(stray, pair.usual);
      }
      // Did somebody save something in the copy? (An older version, while it was in the usual place already.)
      const written = async pair => Folders.fingerprint(await Folders.list(pair.incoming)) !== pair.seen;
      if (plan.works) { const own = plan.former + WORKS; if (await isIt(plan.works.incoming, plan.works.id) && await written(plan.works) && (await bringAlong(plan.works.incoming, own)).length) await remember([plan.works.incoming], 'between'); }
      for (const pair of pairs(plan)) if (await isIt(pair.incoming, pair.id)) {
        const kept = (await oldState()).items.some(row => Folders.same(row.path, pair.incoming)) || pair === plan.data && await written(pair);
        if (kept) await remember([pair.incoming], 'between'); else await Folders.removeTree(pair.incoming).catch(() => {});
      }
    }
    async function finish(plan, file) {
      await Folders.flush([p.dirname(plan.data.usual)]);
      const now = await host.preference.inspect(); if (now.present && Folders.same(now.value.base, plan.former)) await host.preference.remove(now.receipt);
      const elsewhere = !Folders.same(plan.former, plan.data.usual), usualWorks = plan.data.usual + WORKS, from = elsewhere ? plan.former + WORKS : plan.works?.aside;
      const asides = [plan.data.had && plan.data.aside, plan.works?.had && plan.works.aside], formers = [plan.former, plan.former + WORKS]; if (elsewhere) await remember(asides, 'moved');
      // The former data as it was copied. Its works are looked at when the late ones have been taken along (catchUp).
      const [formerData, formerWorks] = elsewhere ? formers : asides, reason = plan.gaps ? 'gaps' : 'moved'; await remember([formerData], reason, { into: plan.data.id, seen: plan.seen }); await remember([formerWorks], reason);
      if (from) { const state = await oldState(); if (!state.late.some(row => Folders.same(row.from, from))) await saveOld({ ...state, late: [...state.late, { from, to: usualWorks }] }); }
      await io.unlink(file); await Folders.flush([control]);
    }

    // Another program can write into the folder although this one pauses. The converter looks for that while it copies; this
    // is the last look before the exchange. What comes even later makes the fingerprint wrong, and the copy is kept.
    async function unchanged(place, seen) { if (Folders.fingerprint(await Folders.list(place.start)) !== seen) throw Object.assign(new Error('converter.source_changed'), { code: 'converter.source_changed', apiCode: 'converter.source_changed', statusCode: 409, params: {} }); }
    // Copies the active data (opening what is still sealed) next to the usual place, compares it and exchanges the two.
    async function bringHome({ keyPackage, password, acceptUnreadable = false } = {}, ctx) {
      const place = await where(); if (restart) fail('restart_first'); if (place.atHome && place.mode === 'plain' && !place.leftovers) fail('already_home');
      if (place.obstacle) fail(place.obstacle.code.replace('data_backup.', ''), place.obstacle.params); await noMoveWaiting(place); await refuseLinks(place);
      const incoming = place.usualReal + '.incoming-' + cryptoApi.randomBytes(4).toString('hex'), away = !Folders.same(place.start, place.usualReal);
      // This program holds the lock of its own folder already.
      const release = await own(away ? [place.usualReal, incoming] : [incoming], 'move_in_use', { encrypted: place.mode === 'encrypted' || place.leftovers });
      try {
        return await host.settle(ctx, async lease => {
          const file = journalFile(place.usual); let plan = null;
          try {
            await refuseLinks(place);      // once more: waiting for the pause can take minutes
            // Works and receipts that an earlier restore left in the usual place are taken along; the current ones win.
            const seen = Folders.fingerprint(await Folders.list(place.start)), report = await host.converter({ from: place.start, to: incoming, works: incoming + WORKS, worksFrom: place.works, extra: away ? [place.usualReal] : [], names: place.names, keyPackage, password, acceptUnreadable, lockHeld: true, purpose: place.mode === 'encrypted' || place.leftovers ? 'convert' : 'move' }, ctx);
            await unchanged(place, seen); pointOfNoReturn(ctx); plan = await draw(place, incoming, seen, report);
            await io.mkdir(control, { recursive: true }); await Folders.writeDurable(file, JSON.stringify(plan, null, 2)); await host.flushLogs();
            await forward(plan);
            // The data is in its place now. What is left is tidying up, which the next start repeats if it fails here.
            host.adopt(place.usual); closeUntilRestart(lease, 'moved', place.usual, release); await finish(plan, file).catch(() => {}); return { target: place.usual, report };
          } catch (error) {
            if (!plan) { for (const dir of [incoming, incoming + WORKS]) await Folders.removeTree(dir).catch(() => {}); throw error; }
            // If even the way back is refused, the journal stays: the next start goes on, and until then nothing is written.
            try { await takeBack(plan); await io.unlink(file).catch(gone => { if (!Folders.missing(gone)) throw gone; }); }
            catch { closeUntilRestart(lease, 'moving', place.usual, release); return { target: place.usual, finishAtStart: true }; }
            if (error?.code === 'ENOSPC') fail('disk_full', {}, error); if (String(error?.code || '').startsWith('data_backup.')) throw error; fail('folder_busy', { path: error?.path ? String(error.path) : place.usualReal }, error);
          }
        }, { keep: true });
      } catch (error) { await release(); throw error; }
    }
    // Into a new folder instead: always possible, also where moving back is not. The former folder is only read.
    async function convertTo({ target, keyPackage, password, acceptUnreadable = false }, ctx) {
      const place = await where(); if (restart) fail('restart_first'); await noMoveWaiting(place); const chosen = await host.place(target, place), release = await own([chosen], 'folder_in_use');
      try {
        return await host.settle(ctx, async lease => {
          const reasonOf = made => made.complete === false ? 'gaps' : 'converted', formers = [place.start, place.worksReal], seen = Folders.fingerprint(await Folders.list(place.start)), report = await host.converter({ from: place.start, to: chosen, works: chosen + WORKS, worksFrom: place.worksReal, extra: [], names: place.names, keyPackage, password, acceptUnreadable, lockHeld: true, purpose: 'convert' }, ctx);
          // The former folder is noted before the start record changes: a kill in between must not make it unknown.
          try { await unchanged(place, seen); pointOfNoReturn(ctx); await remember(formers, reasonOf(report)).catch(() => {}); if (!place.explicit) previous = { ...await setStart(chosen), dirs: [place.start, place.works], made: [chosen, chosen + WORKS] }; } catch (error) { await forget(formers).catch(() => {}); for (const dir of [chosen, chosen + WORKS]) await Folders.removeTree(dir).catch(() => {}); throw error; }
          await remember([place.start], reasonOf(report), { into: await idOf(chosen), seen }).catch(() => {}); closeUntilRestart(lease, place.explicit ? 'set-place' : 'switched', chosen, release); return { target: chosen, report };
        }, { keep: true });
      } catch (error) { await release(); throw error; }
    }

    // ── at the start, before a data folder is chosen, locked or read ────────────────────────────────────────────
    // Copies that a killed move left next to the usual place are shown, so that the user knows of them.
    async function noticeOrphans(usual, file, more) {
      const names = await io.readdir(control).catch(() => []); for (const name of names) if (name.startsWith(p.basename(file) + '.') && name.endsWith('.tmp')) await io.unlink(p.join(control, name)).catch(() => {});
      const found = await leftOvers(usual, more); if (found.length) await remember(found, 'unfinished');
    }
    // 3.1 tried its encryption on a whole copy next to the data, keys included. One whose process was killed stays there, and nothing
    // else removes it. Its name says for sure what it is, so nothing in it has to be compared before it goes. The data can have
    // moved since then, so the usual place and the old copies are asked, too, but a disk that does not answer is not waited for.
    async function noticeRehearsals() {
      const rows = (await oldState()).items, known = new Set(rows.map(row => Folders.key(row.path))), found = [], search = async () => {
        const asked = new Set(); for (const dir of [host.dataRoot(), p.resolve(host.usual()), ...rows.map(row => row.path)]) { const base = p.dirname(await real(dir).catch(() => dir)); if (asked.has(Folders.key(base))) continue; asked.add(Folders.key(base));
          for (const name of await io.readdir(base).catch(() => [])) if (/^\.ruyi-work-data-rehearsal-[a-f0-9]{48}$/.test(name)) found.push(p.join(base, name)); }
      };
      await Promise.race([search(), new Promise(resolve => AbortSignal.timeout(3000).addEventListener('abort', resolve))]);
      for (const dir of found.splice(0)) if (!known.has(Folders.key(dir))) { const stat = await Folders.exists(dir); if (stat?.isDirectory() && !stat.isSymbolicLink()) await remember([dir], 'rehearsal', { since: Number(stat.mtimeMs) }); }
    }
    // Before the start looks at the data (13bs DataStop) only an unfinished move is finished. The lists of old copies wait
    // until the data is really opened: a start that stops leaves everything as it is.
    let later = null;
    async function finishAtStart() {
      later = async () => {}; const result = await finishMove();
      // Another start of the same moment can still have read the plan. It holds this folder for a moment, sees that the move is over and
      // ends. If this one asked for its lock just then, nobody would run. Somebody who stays is told by the start itself.
      if (result?.finished || result?.cancelled) for (let looks = 0; looks < 10; looks++) { const free = await host.own([host.dataRoot()]); if (free) { await free(); break; } await pause(150); }
      // Another start can have finished the move meanwhile. Then the folder of this one is a former copy: it must stay in the list.
      // It is only read, because the file tools stay out of what it names (13bp guardRoots).
      host.confirm?.(); if (result !== PASSED) return result; later = null; await oldState().catch(() => {}); return null;
    }
    async function tidyAtStart() {
      const orphans = later; if (!orphans) return; later = null;
      await orphans().catch(() => {}); await noticeRehearsals().catch(() => {}); await Promise.all([host.dataRoot(), p.resolve(host.works())].map(real)).then(forget).catch(() => {}); await catchUp().catch(() => {});
    }
    async function finishMove(until = host.now() + 3000, looks = 20) {
      // While a move is open the usual place can be missing for a moment. A folder of the former product name counts as the
      // usual place then, so the present name is asked first.
      const usual = [...(host.legacy() ? [host.next()] : []), host.usual()].map(dir => p.resolve(dir)).find((dir, n, all) => n === all.length - 1 || fsHas(journalFile(dir))), file = journalFile(usual), plan = await readPlan(file); if (plan === null) {
        // The usual place was missing when this start chose its folder; now it is there again.
        if (host.legacy() && await Folders.exists(host.next())) host.adopt(host.next());
        later = () => noticeOrphans(usual, file); return null;
      }
      const absolute = dir => typeof dir === 'string' && p.isAbsolute(dir), valid = plan?.schema === 2 && Folders.same(plan.usual, usual) && Number.isFinite(plan.at) && absolute(plan.former) && plan.formerId && plan.data?.id
        && pairs(plan).every(pair => pair.id && ['usual', 'incoming', 'aside'].every(name => absolute(pair[name]) && Folders.same(p.dirname(pair[name]), p.dirname(pair.usual))));
      if (!valid) {
        // Damaged. Nobody can finish that move any more, so its folders are shown. A missing data folder is not made anew.
        later = () => noticeOrphans(usual, file, /^-old-[\d-]+(?:-components)?$/); if (!await Folders.exists(usual) && Folders.same(await real(host.dataRoot()), await real(host.legacy() ? host.usual() : usual))) { const names = await leftOvers(usual, /^-old-[\d-]+(?:-components)?$/); if (names.length) fail('move_journal_damaged', { path: file, usual, names: names.map(name => p.basename(name)) }); }
        notice = { kind: 'move-unreadable', path: file }; return null;
      }
      // Another Ruyi is at it, or works in one of these folders. This start checks its folder again when it has the lock.
      // Every start holds its data folder for a few milliseconds before it comes here, so two starts at the same moment are in
      // each other's way. Both would pass over the move then: look again for three seconds, also whether it is still open. (One look
      // can take a second. The number of looks is for a clock that is set back.)
      const stays = Folders.same(plan.former, plan.data.usual), release = await host.own([...new Set([plan.data.usual, plan.data.incoming, ...(stays ? [] : [plan.former])])]); if (!release) {
        if (looks > 0 && host.now() < until) { await pause(150); return finishMove(until, looks - 1); }
        // Which folder is which is known by its id, not by its name or by the start record, which can be left over.
        // The moved data is in its place: this start goes there too, and is refused there if somebody works in it. The one exception
        // is an older version that works in the former data. This start stays with its folder then: where its start record leads there,
        // it is refused there. (Without a record its folder is the moved data. What the older one saves is kept and shown, see `over`.)
        // Another start holds a folder for a moment only, so each lock is asked for twice.
        if (await isIt(plan.data.usual, plan.data.id)) {
          const busy = async dir => { const free = await host.own([dir]); await free?.(); return !free; }, taken = async dir => await busy(dir) && (await pause(150), await busy(dir));
          if (host.legacy() || await taken(plan.data.usual) || !await taken(plan.former)) host.adopt(usual);
          return PASSED;
        }
        // Not moved yet: only the former data itself is opened. Anything else is a folder that is missing between two renames, one that
        // was made in between, or one of the former product name.
        return await isIt(host.dataRoot(), plan.formerId) ? PASSED : fail('move_unfinished', { path: plan.data.usual });
      }
      // The other one can have ended the move between the look at the journal and the locks.
      if (!fsHas(file)) { await release(); return finishMove(until, looks); }
      try {
        // Where the former data is now, and whether somebody (an older version) worked in it since the copy was made.
        const place = stays && !await isIt(plan.data.usual, plan.data.had) ? plan.data.aside : plan.former, there = await isIt(place, plan.formerId);
        // The moved data is in its place (the works went before it) and no start record leads to the former folder: nobody has gone on
        // there by a normal start, and somebody may have worked in the moved data for days. Only the tidying is left, whatever has
        // changed in the former folder or in the works.
        const leads = async () => { const now = await host.preference.inspect().catch(() => null); return !now || now.present && Folders.same(now.value.base, plan.former); };
        const over = await isIt(plan.data.usual, plan.data.id) && (stays || !await leads());
        let onward = over || !there || Folders.fingerprint(await Folders.list(place)) === plan.seen; if (!over) for (const pair of pairs(plan)) if (!await isIt(pair.incoming, pair.id) && !await isIt(pair.usual, pair.id)) onward = false;
        if (onward && !over) try { await forward(plan); } catch { onward = false; }
        // Tidying up is repeated by the next start if it fails here; the data itself is in its place.
        if (onward) { host.adopt(usual); await finish(plan, file).catch(() => {}); return { finished: true, target: usual }; }
        await takeBack(plan); await io.unlink(file); if (host.legacy()) host.adopt(usual); notice = { kind: 'move-cancelled', path: plan.former }; return { cancelled: true };
      } catch (error) {
        // Neither forward nor back: a program has one of the folders open. The former data and its works are complete if
        // they are where they were; then this start uses them, and the next one takes the rest back. Otherwise it stops:
        // going on would open an empty folder.
        const path = error?.path ? String(error.path) : plan.data.usual, works = plan.former + WORKS;
        if (await isIt(plan.former, plan.formerId) && (!stays || !plan.works?.had || await isIt(works, plan.works.had) || await isIt(works, plan.works.id))) { if (host.legacy()) host.adopt(plan.former); notice = { kind: 'move-waits', path }; return { waits: true }; }
        return fail('move_unfinished', { path }, error);
      } finally { await release(); }
    }

    // ── pictures and files that chats name by a former place ────────────────────────────────────────────────────
    let former = null;
    async function current(file) {
      if (typeof file !== 'string') return null;
      if (!former || former.root !== host.dataRoot()) { const place = await where(); former = { root: host.dataRoot(), active: place.active, worksNow: place.works, ...Folders.former(await readJson(p.join(place.active, 'data-origin-v1.json'))) }; }
      // What a component made lies beside the data and moved with it.
      for (const [root, rows] of [[former.active, Folders.below(file, former.roots).filter(parts => parts.length > 1 && /^uploads$/i.test(parts[0]))], [former.worksNow, Folders.below(file, former.works)]])
        for (const parts of rows) { const now = p.join(root, ...parts); if (!Folders.same(now, file) && await Folders.exists(now)) return now; }
      return null;
    }
    return Object.freeze({ where, oldCopies, removeOld, switchTo, undoSwitch, bringHome, convertTo, finishAtStart, tidyAtStart, takeLease, current, noteRestored: dirs => remember(dirs, 'restored'), known: () => known, restart: () => restart, notice: () => notice, setNotice: value => { notice = value; } });
  }
  return Object.freeze({ create });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'), require('node:fs'));
