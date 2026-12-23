// Where the data lives, and moving it (docs/architecture/data-backup.md, "Restore" step 7, "Back to the usual place",
// "Old copies"). The copying itself is done by the converter program; this module only exchanges complete, checked folders.
const DataHome = ((io, p, cryptoApi) => {
  const Format = DataBackupFormat, Folders = DataFolders, fail = Format.fail;
  const day = now => new Date(now).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 13);
  const readJson = async file => { try { return JSON.parse(await io.readFile(file, 'utf8')); } catch (error) { if (Folders.missing(error)) return null; return undefined; } };

  function create(host) {
    const control = p.join(host.home, '.ruyi'), oldFile = p.join(control, 'data-old-copies-v1.json');
    // One journal for each usual place: several installations of one user must not touch each other's.
    const journalFile = usual => p.join(control, 'data-move-' + cryptoApi.createHash('sha256').update(Folders.key(usual)).digest('hex').slice(0, 16) + '.json');
    let held = null, restart = null, notice = null, previous = null;
    const real = async dir => { try { return await io.realpath(dir); } catch (error) { if (!Folders.missing(error)) throw error; const link = await io.readlink(dir).catch(() => null); return link ? p.resolve(p.dirname(dir), link) : p.join(await real(p.dirname(dir)), p.basename(dir)); } };

    async function where() {
      const start = await real(host.dataRoot()), found = await Folders.encryptionSigns(start), usual = p.resolve(host.usual()), usualReal = await real(usual), works = p.resolve(host.works());
      const generations = found.generation ? (await io.readdir(p.join(start, '.work-data', 'generations')).catch(() => [])).filter(name => /^[a-f0-9]{48}$/.test(name) && name !== found.generation).map(name => p.join(start, '.work-data', 'generations', name)) : [];
      return { start, active: found.active, generation: found.generation, works, worksReal: await real(works), usual, usualReal, explicit: host.explicit(), mode: found.written ? 'encrypted' : 'plain', leftovers: found.leftovers, signs: found.signs, unfinished: found.unfinished,
        receipts: found.generation ? [start, ...generations].map(root => p.join(root, 'hyperlink')) : [], atHome: Folders.same(start, usualReal) && !found.generation };
    }
    // ── old copies ──────────────────────────────────────────────────────────────────────────────────────────────
    // items: the copies. late: works folders that a component could still write into until the restart after a move.
    let known = [];
    const usable = row => typeof row?.path === 'string' && p.isAbsolute(row.path);
    async function oldState() { const value = await readJson(oldFile), items = Array.isArray(value?.items) ? value.items.filter(usable) : [], late = Array.isArray(value?.late) ? value.late.filter(row => usable({ path: row?.from }) && usable({ path: row?.to })) : []; known = items.map(row => row.path); return { items, late }; }
    async function saveOld({ items, late }) { await io.mkdir(control, { recursive: true }); await Folders.writeDurable(oldFile, JSON.stringify({ schema: 1, items, late }, null, 2)); known = items.map(row => row.path); }
    async function remember(dirs, reason) {
      const state = await oldState(), rows = state.items;
      for (const dir of dirs) {
        const stat = dir && await Folders.exists(dir); if (!stat?.isDirectory() || stat.isSymbolicLink()) continue; const id = Folders.identity(stat), row = rows.find(item => item.dev === id.dev && item.ino === id.ino);
        if (row) { row.path = dir; if (reason !== 'restored') row.reason = reason; } else rows.push({ path: dir, ...id, reason, createdAt: new Date(host.now()).toISOString() });
      }
      await saveOld(state);
    }
    // A folder that is in use (again) is no old copy, for no program of this user.
    async function forget(dirs) {
      const state = await oldState(), used = []; for (const dir of dirs) { const stat = dir && await Folders.exists(dir); if (stat) used.push({ path: dir, ...Folders.identity(stat) }); }
      const items = state.items.filter(row => !used.some(dir => Folders.same(dir.path, row.path) || dir.dev === row.dev && dir.ino === row.ino)); if (items.length !== state.items.length) await saveOld({ ...state, items });
    }
    const lateOf = plan => [].concat(plan?.late || []).filter(row => usable({ path: row?.from }) && usable({ path: row?.to }));
    // Other programs of the same user: the next start of the default one, and moves that are not finished.
    async function claims() {
      const out = [], add = dir => { if (typeof dir === 'string' && p.isAbsolute(dir)) out.push(dir); }, record = await host.preference.inspect(); if (record.present) { add(record.value?.base); if (typeof record.value?.base === 'string') add(await real(record.value.base + '-components')); }     // works can lie behind a link
      for (const name of await io.readdir(control).catch(() => [])) if (/^data-move-[a-f0-9]{16}\.json$/.test(name)) { const plan = await readJson(p.join(control, name)); for (const pair of [plan?.data, plan?.works]) for (const key of ['usual', 'incoming', 'aside']) add(pair?.[key]); for (const dir of [plan?.former, ...(Array.isArray(plan?.others) ? plan.others : []), ...lateOf(plan).map(row => row.from)]) add(dir); }
      return out;
    }
    // The works of a data folder lie next to it.
    const baseOf = dir => /-components$/i.test(dir) ? dir.slice(0, -'-components'.length) : dir;
    const claimed = (dir, list) => list.some(root => Folders.overlap(root, dir) || Folders.overlap(root, baseOf(dir)));
    const inUse = (dir, place) => [place.start, place.active, place.works, place.worksReal, place.usual, place.usualReal, p.resolve(host.usual() + '-components')].some(root => Folders.overlap(root, dir));
    async function oldCopies({ measure = false } = {}) {
      const place = await where(), state = await oldState(), rows = []; let list = null; try { list = await claims(); } catch { /* unreadable: then nothing is offered */ }
      for (const row of state.items) {
        if (row.reason === 'restored') continue;      // the user's own restored folder; it is only kept in mind (guardRoots)
        const stat = await Folders.exists(row.path); if (!stat || [place.start, place.works, place.worksReal, place.usual, place.usualReal].some(dir => Folders.same(dir, row.path))) continue; const id = Folders.identity(stat), same = stat.isDirectory() && !stat.isSymbolicLink() && id.dev === row.dev && id.ino === row.ino;
        const size = measure && same ? await Folders.list(row.path) : null, free = same && !!list && !inUse(row.path, place) && !claimed(row.path, list) && !state.late.some(item => Folders.overlap(item.from, row.path));
        rows.push({ path: row.path, reason: row.reason, createdAt: row.createdAt, removable: free && !restart, changed: !same, ...(size ? { files: size.files.size, bytes: size.bytes } : {}) });
      }
      return rows;
    }
    // Removes exactly the named folders, and only if they are the very folders that were recorded and no Ruyi, also none
    // that was started with RUYI_HOME, works in them now.
    async function removeOld({ paths }, ctx) {
      if (!Array.isArray(paths) || !paths.length) fail('nothing_chosen'); const listed = await oldCopies(), removed = []; let bytes = 0;
      for (const dir of paths) { const row = listed.find(item => item.path === dir); if (!row?.removable) fail('old_copy_not_removable', { path: String(dir) }); }
      // The present data can use a folder of an old copy through a link (attachments on another disk, for example).
      const place = await where(); for (const root of [place.active, place.works]) if (await Folders.exists(root)) for (const link of (await Folders.list(await real(root))).links) {
        const leads = await io.realpath(Folders.at(await real(root), link.path)).catch(() => null), hit = leads && paths.find(dir => Folders.contains(dir, leads)); if (hit) fail('old_copy_linked', { path: hit, name: link.path });
      }
      for (const dir of paths) {
        const base = baseOf(dir), release = await Folders.exists(base) ? await host.own([base]) : async () => {}; if (!release) fail('old_copy_not_removable', { path: dir });
        try {
          ctx?.phase('removing', { path: dir }); bytes += (await Folders.list(dir)).bytes; const doomed = dir + '.removing', state = await oldState(), row = state.items.find(item => item.path === dir); if (!row) fail('old_copy_not_removable', { path: dir });
          try { await Folders.rename(dir, doomed); } catch (error) { fail('folder_busy', { path: dir }, error); }
          row.path = doomed; await saveOld(state); await Folders.removeTree(doomed); const after = await oldState(); await saveOld({ ...after, items: after.items.filter(item => item.path !== doomed) }); removed.push(dir);
        } finally { await release(); }
      }
      return { removed, bytes };
    }
    // Works that a component finished after the copy was made: until the restart it still wrote into the former folder.
    // Only the program that has them now does this. `only`: what a locked file left over at an earlier start.
    async function catchUp() {
      const state = await oldState(), mine = await real(p.resolve(host.works())); if (!state.late.some(row => Folders.same(row.to, mine))) return; const left = state.late.filter(row => !Folders.same(row.to, mine));
      for (const row of state.late) if (!left.includes(row)) {
        const failed = []; let files; try { if (!(await Folders.exists(row.from))?.isDirectory()) continue; files = (await Folders.list(row.from)).files; } catch { left.push(row); continue; }
        for (const [rel, info] of files) if (!Array.isArray(row.only) || row.only.includes(rel)) try {
          // The copy has the time of the original, cut to milliseconds.
          const target = Folders.at(row.to, rel), there = await Folders.exists(target); if (there && (!there.isFile() || Number(there.mtimeNs / 1000n) / 1000 >= info.mtimeMs - 5)) continue;
          await io.mkdir(p.dirname(target), { recursive: true });
          const stage = target + '.' + process.pid + '.' + cryptoApi.randomBytes(4).toString('hex') + '.tmp';
          try { await Folders.patiently(() => io.copyFile(Folders.at(row.from, rel), stage)); await io.utimes(stage, new Date(info.mtimeMs), new Date(info.mtimeMs)); await Folders.rename(stage, target); } catch (error) { await io.unlink(stage).catch(() => {}); throw error; }
        } catch { failed.push(rel); }
        if (failed.length) left.push({ from: row.from, to: row.to, only: failed });     // tried again at the next start; until then the folder cannot be removed
      }
      await saveOld({ ...await oldState(), late: left });
    }

    // ── closing until restart ───────────────────────────────────────────────────────────────────────────────────
    const closeUntilRestart = (lease, reason, target) => { held = lease; restart = { reason, target }; };
    // The desktop's normal shutdown wants the pause for itself. The one held here is handed over, not asked for twice.
    const takeLease = () => { const lease = held; held = null; return lease; };

    // A move that waits for the next start owns the start record; nothing else may change it before that.
    // Unless its copy is out of reach (a disk that is gone): then the move is given up, and the copy is named if it comes back.
    async function noMoveWaiting(place) {
      const file = journalFile(place.usual), plan = await readJson(file); if (!plan) return;
      if (typeof plan.data?.incoming !== 'string' || await Folders.exists(plan.data.incoming)) fail('restart_first'); await Folders.rename(file, await freeName(file + '.lost'));
    }
    // From here on the job cannot be cancelled any more (13bp): a cancel would open the program again in the middle of it.
    const pointOfNoReturn = ctx => { ctx.signal.throwIfAborted(); ctx.phase('exchanging'); };
    async function switchTo({ target }, ctx) {
      const place = await where(); if (place.explicit) fail('place_is_set', { path: target }); if (restart) fail('restart_first'); await noMoveWaiting(place);
      const stat = await Folders.exists(target).catch(() => null); if (!stat?.isDirectory() || stat.isSymbolicLink() || !Folders.same(await io.realpath(target), target) || Folders.overlap(target, place.start)) fail('target_invalid');
      if (!await Folders.exists(p.join(target, 'config.json'))) fail('target_invalid');
      return host.settle(ctx, async lease => { pointOfNoReturn(ctx); previous = { ...await setStart(target), dirs: [place.start, place.works] }; await remember(previous.dirs, 'switched').catch(() => {}); closeUntilRestart(lease, 'switched', target); return { target }; }, { keep: true });
    }
    async function undoSwitch() {
      if (restart?.reason !== 'switched' || !previous) fail('nothing_to_undo');
      await startBack(previous.target, previous.before); await forget(previous.dirs).catch(() => {}); previous = null; restart = null; takeLease()?.resume(); return { start: (await where()).start };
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
    // Looks what the record says now: whoever asks for this does not know how far the writing got.
    async function startBack(target, before) {
      const now = await host.preference.inspect(); if (now.present && !Folders.same(now.value.base, target)) return;
      if (before.present) await host.preference.write(before.value, now.present ? now.receipt : null); else if (now.present) await host.preference.remove(now.receipt);
    }

    // ── the exchange ────────────────────────────────────────────────────────────────────────────────────────────
    const isIt = async (dir, id) => { const stat = await Folders.exists(dir); if (!stat) return false; const now = Folders.identity(stat); return now.dev === id.dev && now.ino === id.ino; };
    const idOf = async dir => Folders.identity(await io.lstat(dir, { bigint: true }));
    async function freeName(base) { for (let n = 0; ; n++) { const name = n ? base + '-' + n : base; if (!await Folders.exists(name)) return name; } }
    async function rememberLate(rows) { const state = await oldState(), more = rows.filter(row => !state.late.some(known => Folders.same(known.from, row.from))); if (more.length) await saveOld({ ...state, late: [...state.late, ...more] }); }
    // Puts the works back as they were before the exchange, from every half way state that a kill can leave.
    async function worksBack({ works }) {
      if (!works) return; if (await isIt(works.usual, works.id)) await Folders.rename(works.usual, works.incoming);
      if (!works.had || !await isIt(works.aside, works.had)) return;
      // Something made the folder again meanwhile (a component that outlived the kill). What is in it is taken along.
      if (await Folders.exists(works.usual)) { const stray = await freeName(works.aside); await Folders.rename(works.usual, stray); await remember([stray], 'moved'); await rememberLate([{ from: stray, to: works.usual }]); }
      await Folders.rename(works.aside, works.usual);
    }
    async function exchange(place, incoming, incomingWorks, lease) {
      const stamp = '-old-' + day(host.now()), usualWorks = await real(host.usual() + '-components'), worksNow = await real(place.works);
      const there = await Folders.exists(place.usualReal), thereWorks = await Folders.exists(usualWorks), file = journalFile(place.usual), asideWorks = await freeName(usualWorks + stamp);
      const plan = { schema: 1, createdAt: new Date(host.now()).toISOString(), usual: place.usual, explicit: !!place.explicit, former: place.start,
        works: incomingWorks ? { usual: usualWorks, incoming: incomingWorks, aside: asideWorks, id: await idOf(incomingWorks), had: thereWorks ? Folders.identity(thereWorks) : null } : null,
        data: { usual: place.usualReal, incoming, aside: await freeName(place.usualReal + stamp), id: await idOf(incoming), had: there ? Folders.identity(there) : null }, others: [place.start, place.works].filter(dir => !Folders.same(dir, place.usualReal) && !Folders.same(dir, usualWorks)),
        worksPlace: usualWorks, late: !Folders.same(worksNow, usualWorks) ? [{ from: worksNow, to: usualWorks }] : incomingWorks ? [{ from: asideWorks, to: usualWorks }] : [] };
      const before = place.explicit ? null : await host.preference.inspect(), undo = []; let renaming = false;
      try {
        await remember(plan.others, 'moved');
        // From here on every start, also of an older version, finds complete data: the preference names the new copy.
        if (!place.explicit) await setStart(incoming);
        await io.mkdir(control, { recursive: true }); await Folders.writeDurable(file, JSON.stringify(plan, null, 2)); await host.flushLogs(); renaming = true;
        for (const pair of [plan.works, plan.data]) if (pair) {
          if (pair.had) { await Folders.rename(pair.usual, pair.aside); undo.push([pair.aside, pair.usual]); }
          await Folders.rename(pair.incoming, pair.usual); undo.push([pair.usual, pair.incoming]);
        }
      } catch (error) {
        // Nothing may stay half way: back in reverse order. If even that is refused, the copy stays where the start
        // record or the journal finds it, and until the restart nothing is written any more.
        try { for (const [from, to] of undo.reverse()) await Folders.rename(from, to); if (before) await startBack(incoming, before); await io.unlink(file).catch(gone => { if (!Folders.missing(gone)) throw gone; }); }
        catch { closeUntilRestart(lease, 'moving', place.usual); return { target: place.usual, finishAtStart: true }; }
        await forget(plan.others).catch(() => {}); if (error?.code === 'ENOSPC') fail('disk_full', {}, error); if (renaming) fail('folder_busy', { path: error?.path ? String(error.path) : place.usualReal }, error); throw error;
      }
      // The data is in its place now. What is left is tidying up, which the next start repeats if it fails here.
      host.adopt(place.usual); closeUntilRestart(lease, 'moved', place.usual); await finish(plan, file).catch(() => {}); return { target: place.usual };
    }
    async function finish(plan, file) {
      await Folders.flush([p.dirname(plan.data.usual)]); const beside = plan.data.incoming + '-components', stat = await Folders.exists(beside), late = lateOf(plan), others = [...plan.others];
      // A program that ran from the copy meanwhile found or made its works next to it.
      if (stat?.isSymbolicLink()) await io.unlink(beside); else if (stat && plan.worksPlace) { late.push({ from: beside, to: plan.worksPlace }); others.push(beside); }
      // The preference is removed last but one: without the journal nothing would tidy it up. It names a folder that is
      // gone by now, so leaving it would do no harm either.
      if (!plan.explicit) { const now = await host.preference.inspect(); if (now.present && Folders.same(now.value.base, plan.data.incoming)) await host.preference.remove(now.receipt); }
      await remember([plan.data.had && plan.data.aside, plan.works?.had && plan.works.aside, ...others], 'moved'); await rememberLate(late);
      await io.unlink(file); await Folders.flush([control]);
    }
    // Copies that a killed move left next to the usual place are listed like old copies, so that the user can remove them.
    async function noticeOrphans(usual, file) {
      const names = await io.readdir(control).catch(() => []), ran = []; for (const name of names) if (/^data-move-[a-f0-9]{16}\.json\.lost/.test(name)) { const plan = await readJson(p.join(control, name)); if (plan?.ran) ran.push(plan.data?.incoming, plan.works?.incoming); } for (const name of names) if (name.startsWith(p.basename(file) + '.') && name.endsWith('.tmp')) await io.unlink(p.join(control, name)).catch(() => {});
      const worksNow = await real(p.resolve(host.works()));
      for (const base of [await real(usual), await real(usual + '-components')]) for (const name of await io.readdir(p.dirname(base)).catch(() => [])) {
        const dir = p.join(p.dirname(base), name); if (name.startsWith(p.basename(base) + '.incoming-') && /^[a-f0-9]{8}(?:-components)?(?:\.incomplete)?$/.test(name.slice(p.basename(base).length + 10)) && !Folders.overlap(dir, p.resolve(host.dataRoot())) && !Folders.overlap(dir, p.resolve(host.works())) && !Folders.overlap(dir, worksNow)) await remember([dir], ran.some(known => typeof known === 'string' && Folders.same(known, dir)) ? 'newer' : 'unfinished');
      }
    }
    // Called at the very start of the server, before it chooses, locks or reads a data folder.
    async function finishAtStart() {
      const result = await finishMove(); await forget([await real(host.dataRoot()), await real(p.resolve(host.works()))]).catch(() => {}); await catchUp().catch(() => {}); return result;
    }
    async function finishMove() {
      const usual = p.resolve(host.usual()), file = journalFile(usual), plan = await readJson(file); if (plan === null) { await noticeOrphans(usual, file).catch(() => {}); return null; }
      const valid = plan?.schema === 1 && Folders.same(plan.usual, usual) && plan.data?.id && [plan.data, plan.works].every(pair => !pair || ['usual', 'incoming', 'aside'].every(name => typeof pair[name] === 'string' && p.isAbsolute(pair[name])) && p.dirname(pair.incoming) === p.dirname(pair.usual) && p.dirname(pair.aside) === p.dirname(pair.usual));
      if (!valid) { notice = { kind: 'move-unreadable', path: file }; return null; }
      const release = await host.own([host.dataRoot(), plan.data.usual]); if (!release) return null;     // another instance is at it
      try {
        // Nothing of the data was exchanged yet and nothing but this journal knows about the copy: give up the move. The
        // old place could have been used in between. With a start preference the copy was the one in use, so it goes on.
        if (plan.explicit && plan.data.had && await isIt(plan.data.usual, plan.data.had)) {
          // Works that are already exchanged stay: they are a complete copy, and somebody can have added to them since.
          if (plan.works && await isIt(plan.works.usual, plan.works.id)) await remember([plan.works.had && plan.works.aside], 'moved'); else await worksBack(plan);
          for (const pair of [plan.data, plan.works]) if (pair && await isIt(pair.incoming, pair.id)) await Folders.removeTree(pair.incoming).catch(() => {});
          await io.unlink(file); notice = { kind: 'move-cancelled', path: plan.data.usual }; return { cancelled: true };
        }
        // The copy is gone (somebody deleted it), and nothing of the data was exchanged or it can be put back: then the
        // former folder is the current data again. Otherwise the program would go on with the old data of the usual place.
        if (!plan.explicit && !await isIt(plan.data.incoming, plan.data.id) && !await isIt(plan.data.usual, plan.data.id)) {
          // Deleted, or on a disk that is not there now? The folder that held it tells: it must be on the same disk.
          const holder = await io.stat(p.dirname(plan.data.incoming), { bigint: true }).catch(() => null); if (!holder || String(holder.dev) !== plan.data.id.dev) fail('move_lost', { path: plan.data.incoming });
          const former = plan.former || plan.others[0]; if (!former || !(await Folders.exists(former))?.isDirectory()) fail('move_lost', { path: plan.data.incoming });
          await worksBack(plan); if (plan.data.had && !await Folders.exists(plan.data.usual) && await isIt(plan.data.aside, plan.data.had)) await Folders.rename(plan.data.aside, plan.data.usual);
          if (Folders.same(former, plan.data.usual)) { const now = await host.preference.inspect(); if (now.present && Folders.same(now.value.base, plan.data.incoming)) await host.preference.remove(now.receipt); } else await setStart(former);
          // Works that were made while the program ran from the copy.
          const beside = plan.data.incoming + '-components', stat = await Folders.exists(beside); if (stat?.isDirectory() && !stat.isSymbolicLink()) { await remember([beside], 'moved'); await rememberLate([{ from: beside, to: await real(former + '-components') }]); }
          await io.unlink(file); host.adopt(Folders.same(former, plan.data.usual) ? usual : former); notice = { kind: 'move-cancelled', path: former }; return { cancelled: true };
        }
        // Data folders that an older version made here in between. It opened an empty folder; what it saved is in them.
        const strays = [], undo = [], step = async (from, to) => { await Folders.rename(from, to); undo.push([to, from]); };
        try {
          for (const pair of [plan.works, plan.data]) {
            if (!pair || await isIt(pair.usual, pair.id)) continue;
            if (!await isIt(pair.incoming, pair.id)) { if (pair === plan.data) fail('move_lost', { path: pair.incoming }); continue; }
            if (await Folders.exists(pair.usual)) { let aside = pair.aside; for (let n = 1; await Folders.exists(aside); n++) aside = pair.aside + '-' + n; await step(pair.usual, aside); if (aside !== pair.aside || !pair.had) { (pair === plan.data ? strays : plan.others).push(aside); if (pair === plan.works) plan.late = [...lateOf(plan), { from: aside, to: pair.usual }]; } }
            await step(pair.incoming, pair.usual);
          }
        } catch (error) {
          // The program runs from the copy meanwhile, so its works have to be next to that copy again.
          for (const [from, to] of undo.reverse()) await Folders.rename(from, to).catch(() => {}); await worksBack(plan).catch(() => {}); throw error;
        }
        host.adopt(usual); await finish(plan, file); await remember(strays, 'newer').catch(() => {}); return { finished: true, target: usual };
      } catch (error) {
        // The copy is complete and the preference names it, so the program can run from there and try again next time.
        // Without a preference (RUYI_HOME) it must not open an empty folder instead.
        const lost = error?.code === 'data_backup.move_lost'; notice = lost ? { kind: 'place-missing', path: plan.data.incoming } : { kind: 'move-waits', path: error?.path ? String(error.path) : plan.data.usual };
        // From now on the copy can hold newer content than any other folder.
        if (!lost && !plan.explicit && !plan.ran) await Folders.writeDurable(file, JSON.stringify({ ...plan, others: [...new Set(plan.others)], ran: true }, null, 2)).catch(() => {});
        if (plan.explicit && !await isIt(plan.data.usual, plan.data.id)) fail('move_unfinished', { path: plan.data.incoming }, error);
        return { waits: true };
      } finally { await release(); }
    }

    // Copies the active data (opening what is still sealed) next to the usual place, compares it and exchanges the two.
    async function bringHome({ keyPackage, password, acceptUnreadable = false } = {}, ctx) {
      const place = await where(); if (restart) fail('restart_first'); if (place.atHome && place.mode === 'plain' && !place.leftovers) fail('already_home');
      if (place.explicit && host.desktop()) fail('window_uses_folder', { path: place.usual });
      await noMoveWaiting(place); const incoming = place.usualReal + '.incoming-' + cryptoApi.randomBytes(4).toString('hex'), usualWorks = await real(host.usual() + '-components');
      // A program that starts from the copy looks for its works next to it. Works on another disk get a link there.
      const near = Folders.same(p.dirname(usualWorks), p.dirname(place.usualReal)), incomingWorks = near ? incoming + '-components' : usualWorks + incoming.slice(-'.incoming-12345678'.length);
      return host.settle(ctx, async lease => {
        try {
          // Works and receipts that an earlier restore left in the usual place are taken along; the current ones win.
          const report = await host.converter({ from: place.start, to: incoming, works: incomingWorks, final: place.usualReal, finalWorks: usualWorks, worksFrom: place.works, extra: Folders.same(place.start, place.usualReal) ? [] : [place.usualReal], keyPackage, password, acceptUnreadable, lockHeld: true, purpose: place.mode === 'encrypted' || place.leftovers ? 'convert' : 'move' }, ctx);
          pointOfNoReturn(ctx); if (!near && report.worksTarget) await io.symlink(incomingWorks, incoming + '-components', 'junction');
          return { ...await exchange(place, incoming, report.worksTarget ? incomingWorks : null, lease), report };
        } catch (error) { for (const dir of [incoming, incoming + '-components', incomingWorks]) await Folders.removeTree(dir).catch(() => {}); throw error; }
      }, { keep: true });
    }
    // For a data folder whose place is fixed from outside while the window has files open in it: a new folder instead.
    async function convertTo({ target, keyPackage, password, acceptUnreadable = false }, ctx) {
      const place = await where(); if (restart) fail('restart_first'); await noMoveWaiting(place); const chosen = await host.place(target, place);
      return host.settle(ctx, async lease => {
        const report = await host.converter({ from: place.start, to: chosen, works: chosen + '-components', worksFrom: place.works, extra: [], keyPackage, password, acceptUnreadable, lockHeld: true, purpose: 'convert' }, ctx);
        try { pointOfNoReturn(ctx); if (!place.explicit) previous = { ...await setStart(chosen), dirs: [place.start, place.works] }; } catch (error) { for (const dir of [chosen, chosen + '-components']) await Folders.removeTree(dir).catch(() => {}); throw error; }
        await remember([place.start, place.works], 'converted').catch(() => {}); closeUntilRestart(lease, place.explicit ? 'set-place' : 'switched', chosen); return { target: chosen, report };
      }, { keep: true });
    }

    // ── pictures and files that chats name by a former place ────────────────────────────────────────────────────
    let former = null;
    async function current(file) {
      if (typeof file !== 'string' || !p.isAbsolute(file)) return null;
      if (!former || former.root !== host.dataRoot()) { const active = (await where()).active, value = await readJson(p.join(active, 'data-origin-v1.json')); former = { root: host.dataRoot(), active, roots: Array.isArray(value?.roots) ? value.roots.filter(root => typeof root === 'string' && p.isAbsolute(root)) : [] }; }
      for (const root of former.roots) {
        let rel = Folders.contains(root, file) ? p.relative(root, p.resolve(file)) : null; if (!rel) continue;
        rel = rel.replace(/^\.work-data[\\/]generations[\\/][a-f0-9]{48}[\\/]/i, ''); if (!/^uploads[\\/]/i.test(rel)) continue;
        const now = p.join(former.active, rel); if (!Folders.same(now, file) && await Folders.exists(now)) return now;
      }
      return null;
    }
    return Object.freeze({ where, oldCopies, removeOld, switchTo, undoSwitch, bringHome, convertTo, finishAtStart, takeLease, current, noteRestored: dirs => remember(dirs, 'restored'), known: () => known, restart: () => restart, notice: () => notice, setNotice: value => { notice = value; } });
  }
  return Object.freeze({ create });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
