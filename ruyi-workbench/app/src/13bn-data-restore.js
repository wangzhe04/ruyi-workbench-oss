// Unpacks a backup into a new, empty folder and checks every file there (docs/architecture/data-backup.md, "Restore").
// The current data is not read, not changed and not paused. Switching to the restored folder is a separate step (13bo).
const DataRestore = ((io, p, cryptoApi) => {
  const Format = DataBackupFormat, Folders = DataFolders, fail = Format.fail;
  const MARK = 'ruyi-incomplete.json', SMALL = 8 * 1024 * 1024, WRITERS = 16, HELD = 64 * 1024 * 1024;
  const MARKS = ['data/' + MARK, 'components/' + MARK], LOCKED = 'locked-from-backup', ORIGIN = 'data-origin-v1.json';
  const sha = bytes => cryptoApi.createHash('sha256').update(bytes).digest('hex');

  function create(host) {
    // Everything the switch will ask for later is asked here, before the long work: a real path without links, a free
    // name, not inside the data in use and not around it.
    async function place(target, where) {
      if (typeof target !== 'string' || !p.isAbsolute(target) || target.length > 1000 || /[\x00-\x1f]/.test(target)) fail('target_invalid');
      target = p.resolve(target); let parent;
      try { parent = await io.realpath(p.dirname(target)); } catch (error) { fail('target_parent_missing', {}, error); }
      const real = p.join(parent, p.basename(target)); if (p.parse(real).root === real || !p.basename(real)) fail('target_invalid');
      if ([where.start, where.active, where.works, where.worksReal || where.works].some(root => Folders.overlap(root, real) || Folders.overlap(root, real + '-components'))) fail('target_in_use');
      for (const dir of [real, real + '-components']) if (!await Folders.isEmptyOrMissing(dir)) fail('target_not_empty', { path: dir });
      return real;
    }
    // A staging folder is ours only if our mark is in it. One that belongs to a living process is left alone.
    async function clearStaging(dir) {
      if (!await Folders.exists(dir)) return;
      let mark = null; try { mark = JSON.parse(await io.readFile(p.join(dir, MARK), 'utf8')); } catch { /* not ours, or killed while it was written */ }
      if (mark?.kind !== 'ruyi-incomplete' && (await io.readdir(dir)).some(name => name !== MARK)) fail('target_not_empty', { path: dir });
      if (mark && mark.pid !== process.pid && host.alive(mark.pid)) fail('target_busy', { path: dir });
      await Folders.removeTree(dir, MARK);
    }
    async function openStaging(dir) { await io.mkdir(dir); await io.writeFile(p.join(dir, MARK), JSON.stringify({ kind: 'ruyi-incomplete', pid: process.pid }), { flag: 'wx' }); }

    // Writes entries as they come out of the archive, small files side by side. Only the entries that count are asked for
    // here: an earlier entry of a file that was renamed since could get in the way (Readme.md and README.md are one file).
    function writer(roots, ctx) {
      const seen = new Map(), made = new Map(), running = new Set(); let held = 0, broken = null;
      const locate = name => { const cut = name.indexOf('/'); return Folders.at(roots[name.slice(0, cut)], name.slice(cut + 1)); };
      const folder = dir => { if (!made.has(dir)) made.set(dir, io.mkdir(dir, { recursive: true })); return made.get(dir); };
      const still = async () => { while (running.size) await Promise.race(running); }, settle = async () => { await still(); if (broken) throw broken; };
      async function visit(row) {
        ctx.signal.throwIfAborted(); if (row.directory) { await folder(locate(row.name)); return; }
        const file = locate(row.name); await folder(p.dirname(file));
        if (row.size > SMALL) {
          const handle = await io.open(file, 'wx'), hash = cryptoApi.createHash('sha256'); let at = 0;
          try { await row.each(async part => { ctx.signal.throwIfAborted(); hash.update(part); for (let done = 0; done < part.length;) done += (await handle.write(part, done, part.length - done, at + done)).bytesWritten; at += part.length; ctx.progress(0, part.length); }); await handle.sync(); }
          finally { await handle.close(); }
          seen.set(row.name, { size: row.size, sha256: hash.digest('hex') }); ctx.progress(1, 0); return;
        }
        const bytes = await row.bytes(); seen.set(row.name, { size: row.size, sha256: sha(bytes) }); held += bytes.length;
        const job = (async () => { const handle = await Folders.patiently(() => io.open(file, 'wx')); try { await handle.writeFile(bytes); } finally { await handle.close(); } })()
          .catch(error => { broken ||= error; }).finally(() => { running.delete(job); held -= bytes.length; });
        running.add(job); ctx.progress(1, row.size);
        while (running.size >= WRITERS || held > HELD) { await Promise.race(running); if (broken) throw broken; }
      }
      return { visit, still, settle, seen, locate, folder };
    }
    // Flushes and reads back from the disk what was written; the times are set first.
    async function checkOnDisk(index, locate, ctx) {
      await Folders.each(index.files, 12, async ([name, row]) => {
        ctx.signal.throwIfAborted(); const file = locate(name), time = new Date(row.mtimeMs), handle = await Folders.patiently(() => io.open(file, 'r+'));
        try { await handle.sync(); await handle.utimes(time, time); } finally { await handle.close(); }
        const got = await Folders.hashFile(file, { signal: ctx.signal }); if (got.size !== row.size || got.sha256 !== row.sha256) fail('written_differs', { name }); ctx.progress(1, row.size);
      });
    }
    const readJson = async file => { try { return JSON.parse((await io.readFile(file, 'utf8')).replace(/^\uFEFF/, '')); } catch { return null; } };

    // What is locked to a Windows account: with the backup's password it is locked again to this one. Otherwise, if it
    // cannot be opened here, everything that hangs on it is set aside, because the server would refuse to start with it.
    async function locks(root, secrets) {
      // The data can already have such a folder, from an earlier computer.
      let folder = LOCKED; for (let n = 2; await Folders.exists(p.join(root, folder)); n++) folder = LOCKED + '-' + n;
      const result = { relocked: false, aside: [], lockedIn: folder }, at = name => p.join(root, name), move = async name => {
        if (!await Folders.exists(at(name))) return; await io.mkdir(at(folder), { recursive: true }); await Folders.rename(at(name), p.join(root, folder, name)); result.aside.push(name); };
      if (await Folders.exists(at('credential-vault-v1.json'))) {
        let open = false;
        if (secrets?.vault) { const state = await host.locks.relockVault(await readJson(at('credential-vault-v1.json')), Buffer.from(secrets.vault, 'base64')); if (state) { await Folders.writeDurable(at('credential-vault-v1.json'), JSON.stringify(state, null, 2)); open = result.relocked = true; } }
        if (!open) open = await host.locks.vaultOpens(at('credential-vault-v1.json'));
        if (!open) {
          const config = await readJson(at('config.json'));
          for (const name of ['credential-vault-v1.json', 'credential-import-v1.json', 'privacy-scopes', ...(await io.readdir(root)).filter(name => /^config\.json\../i.test(name))]) await move(name);
          if (config) { for (const key of ['credentialRefsV1', 'credentialWithheldRefsV1']) delete config[key]; await Folders.writeDurable(at('config.json'), JSON.stringify(config, null, 2)); }
        }
      }
      if (await Folders.exists(at('external-bot-credentials.json'))) {
        let open = false; const state = secrets?.bots ? await host.locks.relockBots(await readJson(at('external-bot-credentials.json')), Buffer.from(secrets.bots, 'base64')) : null;
        if (state) { await Folders.writeDurable(at('external-bot-credentials.json'), JSON.stringify(state)); open = result.relocked = true; }
        if (!open && !await host.locks.botsOpen(at('external-bot-credentials.json'))) await move('external-bot-credentials.json');
      }
      return result;
    }
    // Data that left the encryption of 3.1 can still have its switch on in the settings. The list that made it harmless is not part of a
    // backup, so a start on the restored folder would look for encrypted data in every file (01v). Other settings keep every byte.
    async function withoutOldSwitch(root) {
      for (const name of ['config.json', 'config.json.prev']) {
        const file = p.join(root, name), value = await readJson(file), keys = ['workDataEncryptionV1', 'workDataEncryptionExperimentalV1']; if (!value || typeof value !== 'object' || !keys.some(key => value[key] === true)) continue;
        for (const key of keys) delete value[key]; await Folders.writeDurable(file, JSON.stringify(value, null, 2));
      }
    }
    // The first start of a restored copy must not run missed tasks again, nor answer for a robot that another computer runs.
    async function quiet(root) {
      // The program takes the previous settings while the present ones are damaged; so does this.
      const settings = async name => { const value = await readJson(p.join(root, name)); return value && typeof value === 'object' && !Array.isArray(value) ? value : null; };
      const config = await settings('config.json') || await settings('config.json.prev') || {}, paused = [], tasks = await readJson(p.join(root, 'scheduler', 'tasks-v1.json')), bots = await readJson(p.join(root, 'external-bots', 'state-v1.json'));
      if (config.schedulerEnabledV1 !== false && Object.keys(tasks?.tasks || {}).length) {
        config.schedulerEnabledV1 = false; if (Array.isArray(config.configExplicitKeysV1)) config.configExplicitKeysV1 = [...new Set([...config.configExplicitKeysV1, 'schedulerEnabledV1'])].sort();
        await Folders.writeDurable(p.join(root, 'config.json'), JSON.stringify(config, null, 2)); paused.push('tasks');
      }
      if (Array.isArray(bots?.connections) && bots.connections.some(row => row?.enabled)) {
        for (const row of bots.connections) if (row?.enabled) row.enabled = false;
        await Folders.writeDurable(p.join(root, 'external-bots', 'state-v1.json'), JSON.stringify(bots, null, 2)); paused.push('robots');
      }
      return paused;
    }

    async function inspect({ file, password } = {}) {
      if (typeof file !== 'string' || !p.isAbsolute(file)) fail('file_invalid');
      let start; try { start = await Format.probe(file); } catch (error) { if (Folders.missing(error)) fail('file_missing', {}, error); throw error; }
      if (start.encrypted && !password) return { encrypted: true, size: start.size, needsPassword: true };
      const { manifest } = await Format.walk(file, { password: start.encrypted ? password : undefined, stopAfterManifest: true });
      return { encrypted: start.encrypted, size: start.size, createdAt: String(manifest.createdAt || ''), app: String(manifest.app || ''), source: String(manifest.source || ''), files: manifest.planned?.files || 0, bytes: manifest.planned?.bytes || 0, omitted: manifest.omitted || [] };
    }
    async function run({ file, password, target, pauseAutomation = true }, ctx) {
      const where = await host.where(), about = await inspect({ file, password }); if (about.needsPassword) fail('password_needed');
      if (!about.encrypted) password = undefined;
      const place_ = await place(target, where), staging = place_ + '.incomplete', works = place_ + '-components.incomplete';
      const free = await Folders.freeBytes(place_); if (free !== null && free < about.bytes * 1.02 + 64 * 1024 * 1024) fail('disk_space', { required: about.bytes, available: free });
      await clearStaging(staging); await clearStaging(works); await openStaging(staging); await openStaging(works); const out = writer({ data: staging, components: works }, ctx);
      try {
        // First the whole file is read and checked, then it is unpacked: a damaged backup is refused before anything is written.
        ctx.phase('reading'); ctx.total(0, about.size); let before = 0; const proof = await Format.verify(file, { password, signal: ctx.signal, onBytes: at => { ctx.progress(0, at - before); before = at; } });
        // Our own mark can only be in a backup of a folder whose restore was killed at the very end. It is none of the data.
        for (const name of MARKS) proof.index.files.delete(name);
        ctx.phase('unpacking'); ctx.total(proof.index.files.size, proof.index.bytes);
        const { manifest, index, end, secrets } = await Format.walk(file, { password, visit: async row => { if (!row.directory && proof.index.files.has(row.name) && proof.last.get(row.name) === row.number) await out.visit(row); else await row.each(null); } }); await out.settle();
        if (index.sha256 !== proof.index.sha256) fail('damaged', { where: 'changed' }); for (const name of MARKS) index.files.delete(name); Format.compare(index, out.seen);
        for (const name of index.directories) await out.folder(out.locate(name));
        ctx.phase('checking'); ctx.total(index.files.size, index.bytes); await checkOnDisk(index, out.locate, ctx);
        ctx.phase('finishing'); await withoutOldSwitch(staging); const hasWorks = [...index.files.keys(), ...index.directories].some(name => name.startsWith('components/')), locked = await locks(staging, secrets), paused = pauseAutomation ? await quiet(staging) : [];
        // Chats name pictures by their full path. The list of places the data lived in lets the program find them again.
        const origin = await readJson(p.join(staging, ORIGIN));
        await Folders.writeDurable(p.join(staging, ORIGIN), JSON.stringify({ schema: 1, roots: Folders.places(origin?.roots, [...Folders.places(manifest.names, []), manifest.source]), works: Folders.places(origin?.works, Folders.places(manifest.works, [])) }));
        // Backups made before this was known can hold a work copy of a helper that is not whole. It must not be merged (12b).
        for (const id of new Set((end.unreadable || []).map(row => Folders.helperCopy(row?.path, 'data/')).filter(Boolean))) { const dir = p.join(staging, 'agent-worktrees', id); if (await Folders.exists(dir)) await Folders.writeDurable(dir + '.incomplete', ''); }
        // The marks go after the renames: a folder that still has the unfinished name always has its mark.
        const settle = async (from, to) => { if (await Folders.exists(to)) await io.rmdir(to); await Folders.rename(from, to); };
        if (hasWorks) await settle(works, place_ + '-components'); else await Folders.removeTree(works, MARK);
        await settle(staging, place_); for (const dir of [place_, place_ + '-components']) await io.rm(p.join(dir, MARK), { force: true, maxRetries: 5 }).catch(() => {}); await Folders.flush([p.dirname(place_)]);
        return { target: place_, works: hasWorks ? place_ + '-components' : null, files: index.files.size, bytes: index.bytes, createdAt: about.createdAt, source: about.source, indexSha256: index.sha256, complete: end.complete !== false && !(end.links || []).length && !locked.aside.length, links: end.links || [],
          unreadable: end.unreadable || [], paused, ...locked };
      } catch (error) {
        // Nobody may still be writing while the folders are removed.
        await out.still(); for (const dir of [staging, works]) await Folders.removeTree(dir, MARK).catch(() => {});
        if (error?.code === 'ENOSPC') fail('disk_full', {}, error); throw error;
      }
    }
    return Object.freeze({ inspect, run, place });
  }
  return Object.freeze({ create, MARK, LOCKED, ORIGIN });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
