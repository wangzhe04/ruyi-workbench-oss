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
      return { start, active: found.active, generation: found.generation, works, usual, usualReal, explicit: host.explicit(), mode: found.written ? 'encrypted' : 'plain', leftovers: found.leftovers, signs: found.signs, unfinished: found.unfinished,
        receipts: found.generation ? [start, ...generations].map(root => p.join(root, 'hyperlink')) : [], atHome: Folders.same(start, usualReal) && !found.generation };
    }
    // ── old copies ──────────────────────────────────────────────────────────────────────────────────────────────
    async function oldRows() { const value = await readJson(oldFile); return Array.isArray(value?.items) ? value.items.filter(row => typeof row?.path === 'string' && p.isAbsolute(row.path)) : []; }
    async function saveOld(items) { await io.mkdir(control, { recursive: true }); await Folders.writeDurable(oldFile, JSON.stringify({ schema: 1, items }, null, 2)); }
    async function remember(dirs, reason) {
      const rows = await oldRows();
      for (const dir of dirs) { const stat = dir && await Folders.exists(dir); if (!stat?.isDirectory() || stat.isSymbolicLink()) continue; const id = Folders.identity(stat); if (rows.some(row => row.dev === id.dev && row.ino === id.ino)) { rows.find(row => row.dev === id.dev && row.ino === id.ino).path = dir; continue; } rows.push({ path: dir, ...id, reason, createdAt: new Date(host.now()).toISOString() }); }
      await saveOld(rows);
    }
    const inUse = (dir, place) => [place.start, place.active, place.works, place.usual, place.usualReal, p.resolve(host.usual() + '-components')].some(root => Folders.overlap(root, dir));
    async function oldCopies({ measure = false } = {}) {
      const place = await where(), rows = [];
      for (const row of await oldRows()) {
        const stat = await Folders.exists(row.path); if (!stat || [place.start, place.works, place.usual, place.usualReal].some(dir => Folders.same(dir, row.path))) continue; const id = Folders.identity(stat), same = stat.isDirectory() && !stat.isSymbolicLink() && id.dev === row.dev && id.ino === row.ino;
        const size = measure && same ? await Folders.list(row.path) : null;
        rows.push({ path: row.path, reason: row.reason, createdAt: row.createdAt, removable: same && !inUse(row.path, place) && !restart, changed: !same, ...(size ? { files: size.files.size, bytes: size.bytes } : {}) });
      }
      return rows;
    }
    // Removes exactly the named folders, and only if they are the very folders that were recorded.
    async function removeOld({ paths }, ctx) {
      if (!Array.isArray(paths) || !paths.length) fail('nothing_chosen'); const listed = await oldCopies(), removed = []; let bytes = 0;
      for (const dir of paths) { const row = listed.find(item => item.path === dir); if (!row?.removable) fail('old_copy_not_removable', { path: String(dir) }); }
      for (const dir of paths) {
        ctx?.phase('removing', { path: dir }); bytes += (await Folders.list(dir)).bytes; const doomed = dir + '.removing', rows = await oldRows(), row = rows.find(item => item.path === dir);
        try { await Folders.rename(dir, doomed); } catch (error) { fail('folder_busy', { path: dir }, error); }
        row.path = doomed; await saveOld(rows); await Folders.removeTree(doomed); await saveOld((await oldRows()).filter(item => item.path !== doomed)); removed.push(dir);
      }
      return { removed, bytes };
    }

    // ── closing until restart ───────────────────────────────────────────────────────────────────────────────────
    const closeUntilRestart = (lease, reason, target) => { held = lease; restart = { reason, target }; };
    // The desktop's normal shutdown wants the pause for itself. The one held here is handed over, not asked for twice.
    const takeLease = () => { const lease = held; held = null; return lease; };

    async function switchTo({ target }, ctx) {
      const place = await where(); if (place.explicit) fail('place_is_set', { path: target }); if (restart) fail('restart_first');
      const stat = await Folders.exists(target).catch(() => null); if (!stat?.isDirectory() || stat.isSymbolicLink() || !Folders.same(await io.realpath(target), target) || Folders.overlap(target, place.start)) fail('target_invalid');
      if (!await Folders.exists(p.join(target, 'config.json'))) fail('target_invalid');
      return host.settle(ctx, async lease => { previous = await setStart(target); await remember([place.start, place.works], 'switched').catch(() => {}); closeUntilRestart(lease, 'switched', target); return { target }; }, { keep: true });
    }
    async function undoSwitch() {
      if (restart?.reason !== 'switched' || !previous) fail('nothing_to_undo');
      await putBack(previous); previous = null; restart = null; takeLease()?.resume(); return { start: (await where()).start };
    }
    // The start preference is the record of 13aw; its writer checks folder and record again before and after.
    async function setStart(target) {
      const before = await host.preference.inspect(), stat = await io.lstat(target, { bigint: true });
      const receipt = await host.preference.write({ schema: 1, kind: 'restored-boot-root', base: target, baseIdentity: Folders.identity(stat), authority: { generation: 0, id: null, mode: 'plain', sha256: null },
        resultId: cryptoApi.randomBytes(24).toString('hex'), resultSha256: cryptoApi.createHash('sha256').update(target).digest('hex'), createdAt: new Date(host.now()).toISOString() }, before.present ? before.receipt : null);
      return { before: before.present ? before.value : null, receipt };
    }
    const putBack = async state => state.before ? host.preference.write(state.before, state.receipt) : host.preference.remove(state.receipt);

    // ── the exchange ────────────────────────────────────────────────────────────────────────────────────────────
    const isIt = async (dir, id) => { const stat = await Folders.exists(dir); if (!stat) return false; const now = Folders.identity(stat); return now.dev === id.dev && now.ino === id.ino; };
    const idOf = async dir => Folders.identity(await io.lstat(dir, { bigint: true }));
    async function exchange(place, incoming, incomingWorks, lease) {
      const stamp = day(host.now()), usualWorks = await real(host.usual() + '-components'), free = async base => { for (let n = 0; ; n++) { const name = base + '-old-' + stamp + (n ? '-' + n : ''); if (!await Folders.exists(name)) return name; } };
      const there = await Folders.exists(place.usualReal), thereWorks = await Folders.exists(usualWorks), file = journalFile(place.usual);
      const plan = { schema: 1, createdAt: new Date(host.now()).toISOString(), usual: place.usual, explicit: !!place.explicit,
        works: incomingWorks ? { usual: usualWorks, incoming: incomingWorks, aside: await free(usualWorks), id: await idOf(incomingWorks), had: thereWorks ? Folders.identity(thereWorks) : null } : null,
        data: { usual: place.usualReal, incoming, aside: await free(place.usualReal), id: await idOf(incoming), had: there ? Folders.identity(there) : null }, others: [place.start, place.works].filter(dir => !Folders.same(dir, place.usualReal) && !Folders.same(dir, usualWorks)) };
      await remember(plan.others, 'moved');
      // From here on every start, also of an older version, finds complete data: the preference names the new copy.
      const start = place.explicit ? null : await setStart(incoming), undo = [];
      await io.mkdir(control, { recursive: true }); await Folders.writeDurable(file, JSON.stringify(plan, null, 2)); await host.flushLogs();
      try {
        for (const pair of [plan.works, plan.data]) if (pair) {
          if (pair.had) { await Folders.rename(pair.usual, pair.aside); undo.push([pair.aside, pair.usual]); }
          await Folders.rename(pair.incoming, pair.usual); undo.push([pair.usual, pair.incoming]);
        }
      } catch (error) {
        // Nothing may stay half way: back in reverse order. If even that is refused, the journal stays and the next
        // start finishes the exchange; until then nothing is written any more.
        try { for (const [from, to] of undo.reverse()) await Folders.rename(from, to); if (start) await putBack(start); await io.unlink(file); }
        catch { closeUntilRestart(lease, 'moving', place.usual); return { target: place.usual, finishAtStart: true }; }
        fail('folder_busy', { path: error?.path ? String(error.path) : place.usualReal }, error);
      }
      // The data is in its place now. What is left is tidying up, which the next start repeats if it fails here.
      host.adopt(place.usual); closeUntilRestart(lease, 'moved', place.usual); await finish(plan, file, start?.receipt).catch(() => {}); return { target: place.usual };
    }
    async function finish(plan, file, receipt) {
      await Folders.flush([p.dirname(plan.data.usual)]);
      // The preference is removed last but one: without the journal nothing would tidy it up. It names a folder that is
      // gone by now, so leaving it would do no harm either.
      if (!plan.explicit) { const now = receipt ? { present: true, receipt } : await host.preference.inspect(); if (now.present && (receipt || Folders.same(now.value.base, plan.data.incoming))) await host.preference.remove(now.receipt); }
      await remember([plan.data.had && plan.data.aside, plan.works?.had && plan.works.aside, ...plan.others], 'moved'); await io.unlink(file); await Folders.flush([control]);
    }
    // Copies that a killed move left next to the usual place are listed like old copies, so that the user can remove them.
    async function noticeOrphans(usual, file) {
      const names = await io.readdir(control).catch(() => []); for (const name of names) if (name.startsWith(p.basename(file) + '.') && name.endsWith('.tmp')) await io.unlink(p.join(control, name)).catch(() => {});
      for (const base of [await real(usual), await real(usual + '-components')]) for (const name of await io.readdir(p.dirname(base)).catch(() => [])) {
        const dir = p.join(p.dirname(base), name); if (name.startsWith(p.basename(base) + '.incoming-') && /^[a-f0-9]{8}(?:\.incomplete)?$/.test(name.slice(p.basename(base).length + 10)) && !Folders.overlap(dir, p.resolve(host.dataRoot())) && !Folders.overlap(dir, p.resolve(host.works()))) await remember([dir], 'unfinished');
      }
    }
    // Called at the very start of the server, before it chooses, locks or reads a data folder.
    async function finishAtStart() {
      const usual = p.resolve(host.usual()), file = journalFile(usual), plan = await readJson(file); if (plan === null) { await noticeOrphans(usual, file).catch(() => {}); return null; }
      const valid = plan?.schema === 1 && Folders.same(plan.usual, usual) && plan.data?.id && [plan.data, plan.works].every(pair => !pair || ['usual', 'incoming', 'aside'].every(name => typeof pair[name] === 'string' && p.isAbsolute(pair[name])) && p.dirname(pair.incoming) === p.dirname(pair.usual) && p.dirname(pair.aside) === p.dirname(pair.usual));
      if (!valid) { notice = { kind: 'move-unreadable', path: file }; return null; }
      const release = await host.own([host.dataRoot(), plan.data.usual]); if (!release) return null;     // another instance is at it
      try {
        // Nothing of the data was exchanged yet and nothing but this journal knows about the copy: give up the move. The
        // old place could have been used in between. With a start preference the copy was the one in use, so it goes on.
        if (plan.explicit && plan.data.had && await isIt(plan.data.usual, plan.data.had)) {
          for (const dir of [plan.data.incoming, plan.works?.incoming]) if (dir && await isIt(dir, dir === plan.data.incoming ? plan.data.id : plan.works.id)) await Folders.removeTree(dir).catch(() => {});
          await remember([plan.data.aside, plan.works?.aside], 'moved'); await io.unlink(file); notice = { kind: 'move-cancelled', path: plan.data.usual }; return { cancelled: true };
        }
        for (const pair of [plan.works, plan.data]) {
          if (!pair || await isIt(pair.usual, pair.id)) continue;
          if (!await isIt(pair.incoming, pair.id)) { if (pair === plan.data) fail('move_lost', { path: pair.incoming }); continue; }
          if (await Folders.exists(pair.usual)) { let aside = pair.aside; for (let n = 1; await Folders.exists(aside); n++) aside = pair.aside + '-' + n; await Folders.rename(pair.usual, aside); if (aside !== pair.aside || !pair.had) plan.others.push(aside); }
          await Folders.rename(pair.incoming, pair.usual);
        }
        host.adopt(usual); await finish(plan, file); return { finished: true, target: usual };
      } catch (error) {
        // The copy is complete and the preference names it, so the program can run from there and try again next time.
        // Without a preference (RUYI_HOME) it must not open an empty folder instead.
        notice = { kind: 'move-waits', path: plan.data.usual }; if (plan.explicit && !await isIt(plan.data.usual, plan.data.id)) fail('move_unfinished', { path: plan.data.incoming }, error);
        return { waits: true };
      } finally { await release(); }
    }

    // Copies the active data (opening what is still sealed) next to the usual place, compares it and exchanges the two.
    async function bringHome({ keyPackage, password, acceptUnreadable = false } = {}, ctx) {
      const place = await where(); if (restart) fail('restart_first'); if (place.atHome && place.mode === 'plain' && !place.leftovers) fail('already_home');
      if (place.explicit && host.desktop()) fail('window_uses_folder', { path: place.usual });
      const id = cryptoApi.randomBytes(4).toString('hex'), incoming = place.usualReal + '.incoming-' + id, usualWorks = await real(host.usual() + '-components'), incomingWorks = usualWorks + '.incoming-' + id;
      return host.settle(ctx, async lease => {
        // Works and receipts that an earlier restore left in the usual place are taken along; the current ones win.
        const report = await host.converter({ from: place.start, to: incoming, works: incomingWorks, worksFrom: place.works, extra: Folders.same(place.start, place.usualReal) ? [] : [place.usualReal], keyPackage, password, acceptUnreadable, lockHeld: true, purpose: place.mode === 'encrypted' || place.leftovers ? 'convert' : 'move' }, ctx);
        ctx.phase('exchanging');
        try { return { ...await exchange(place, incoming, report.worksTarget ? incomingWorks : null, lease), report }; }
        catch (error) { for (const dir of [incoming, incomingWorks]) await Folders.removeTree(dir).catch(() => {}); throw error; }
      }, { keep: true });
    }
    // For a data folder whose place is fixed from outside while the window has files open in it: a new folder instead.
    async function convertTo({ target, keyPackage, password, acceptUnreadable = false }, ctx) {
      const place = await where(); if (restart) fail('restart_first'); const chosen = await host.place(target, place);
      return host.settle(ctx, async lease => {
        const report = await host.converter({ from: place.start, to: chosen, works: chosen + '-components', worksFrom: place.works, extra: [], keyPackage, password, acceptUnreadable, lockHeld: true, purpose: 'convert' }, ctx);
        if (!place.explicit) previous = await setStart(chosen); await remember([place.start, place.works], 'converted').catch(() => {}); closeUntilRestart(lease, place.explicit ? 'set-place' : 'switched', chosen); return { target: chosen, report };
      }, { keep: true });
    }

    // ── pictures and files that chats name by a former place ────────────────────────────────────────────────────
    let former = null;
    async function current(file) {
      if (typeof file !== 'string' || !p.isAbsolute(file)) return null;
      if (!former || former.root !== host.dataRoot()) { const active = (await where()).active, value = await readJson(p.join(active, 'data-origin-v1.json')); former = { root: host.dataRoot(), active, roots: Array.isArray(value?.roots) ? value.roots.filter(root => typeof root === 'string' && p.isAbsolute(root)) : [] }; }
      for (const root of former.roots) {
        let rel = Folders.contains(root, file) ? p.relative(root, p.resolve(file)) : null; if (!rel) continue;
        rel = rel.replace(/^\.work-data[\\/]generations[\\/][a-f0-9]{48}[\\/]/i, ''); if (!/^(?:uploads|generated)[\\/]/i.test(rel)) continue;
        const now = p.join(former.active, rel); if (!Folders.same(now, file) && await Folders.exists(now)) return now;
      }
      return null;
    }
    return Object.freeze({ where, oldCopies, removeOld, switchTo, undoSwitch, bringHome, convertTo, finishAtStart, takeLease, current, restart: () => restart, notice: () => notice, setNotice: value => { notice = value; } });
  }
  return Object.freeze({ create });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
