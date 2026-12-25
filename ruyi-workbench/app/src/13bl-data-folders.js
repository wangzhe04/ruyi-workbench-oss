// Folders of the user's data, for backup, restore and moving (docs/architecture/data-backup.md): what belongs to the
// data and what is left out, listing without following links, copying with a check, and removing only what we own.
const DataFolders = ((io, p, cryptoApi) => {
  const win = process.platform === 'win32', Format = DataBackupFormat, fail = Format.fail;
  const key = value => win ? p.resolve(value).toLowerCase() : p.resolve(value);
  const same = (a, b) => key(a) === key(b);
  const contains = (outer, inner) => { const rel = p.relative(key(outer), key(inner)); return rel === '' || rel !== '..' && !rel.startsWith('..' + p.sep) && !p.isAbsolute(rel); };
  const overlap = (a, b) => contains(a, b) || contains(b, a);
  const at = (root, rel) => p.join(root, ...rel.split('/'));
  const missing = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Windows refuses for a moment while another program (virus scanner, indexer, our own writer) has the file open.
  const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'EMFILE', 'ENFILE']);
  async function patiently(work, tries = 8) {
    for (let attempt = 0; ; attempt++) { try { return await work(); } catch (error) { if (!BUSY.has(error?.code) || attempt >= tries) throw error; await pause(20 + attempt * 40); } }
  }
  // Side by side, at most `limit` at a time. After an error it waits for the others: nobody writes any more when it is told.
  async function each(rows, limit, work) {
    const iterator = rows[Symbol.iterator](); let failed = null;
    await Promise.all(Array.from({ length: limit }, async () => {
      for (;;) { const next = iterator.next(); if (next.done || failed) return; try { await work(next.value); } catch (error) { failed ||= { error }; } }
    }));
    if (failed) throw failed.error;
  }

  // ── what is left out ───────────────────────────────────────────────────────────────────────────────────────────
  // OPTIONAL ones can be included on request. The others describe this run or this machine, or are older copies.
  const OPTIONAL = Object.freeze({ webcache: 'cache', 'agent-worktrees': 'worktrees' });
  const TOP = Object.freeze({ ...OPTIONAL, '.work-data': 'old-copies', 'gemma2-resident-owners': 'runtime', 'runtime.json': 'runtime', 'mcp-host-v1.json': 'runtime', 'claude-mcp-sync.json': 'runtime', 'last-start-error.json': 'runtime', 'ruyi-incomplete.json': 'runtime' });
  const STAGE = /\.\d{1,10}\.[a-f0-9]{8}\.tmp$/;
  function omitReason(rel, include = []) {
    const low = rel.toLowerCase(), top = low.split('/')[0];
    if (Object.hasOwn(TOP, top)) return include.includes(top) && Object.hasOwn(OPTIONAL, top) ? null : { reason: TOP[top], scope: rel.split('/')[0] };
    if (/^desktop\/ebwebview(?:\/|$)/.test(low)) return { reason: 'browser', scope: rel.split('/').slice(0, 2).join('/') };
    // Rebuilt at every start; it holds the access data of connected tools in plain text.
    if (/^generated\/workbench\.mcp[^/]*\.json$/.test(low)) return { reason: 'runtime', scope: 'generated/workbench.mcp*.json' };
    // An entry on its way into the settings of the Claude program, keys included. It is there for a moment only.
    if (low === 'generated/claude-component-entry.json') return { reason: 'runtime', scope: rel };
    if (top !== 'uploads' && top !== 'skills' && STAGE.test(low) || /^\.write-probe-/.test(low)) return { reason: 'unfinished', scope: '*.tmp' };
    return null;
  }

  // ── listing ────────────────────────────────────────────────────────────────────────────────────────────────────
  const stamp = stat => ({ size: Number(stat.size), mtimeMs: Number(stat.mtimeNs / 1000n) / 1000, id: [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') });
  // files: relative path -> {size, mtimeMs, id}. Links are named, never followed. With measure:false the left out
  // folders are not walked (the paused pass only needs what goes into the backup).
  async function list(root, { omit = () => null, measure = true, signal, onCount } = {}) {
    const files = new Map(), empty = [], links = [], unreadable = [], omitted = new Map(); let bytes = 0;
    const leftOut = (hit, size) => { const id = hit.reason + '\0' + hit.scope, row = omitted.get(id) || { path: hit.scope, reason: hit.reason, files: 0, bytes: 0 }; row.files++; row.bytes += size; omitted.set(id, row); };
    // Windows allows names that are no valid text (half an emoji). They cannot be opened by the name that is listed, which
    // looks as if the file had just been deleted. Those that are still listed then are named, not forgotten.
    const stillThere = async rel => { const cut = rel.lastIndexOf('/'); return (await io.readdir(at(root, rel.slice(0, Math.max(0, cut)) || '.')).catch(() => [])).includes(rel.slice(cut + 1)); };
    let level = [''];
    while (level.length) {
      const next = [];
      await each(level, 24, async dir => {
        signal?.throwIfAborted();
        let entries; try { entries = await io.readdir(at(root, dir || '.'), { withFileTypes: true }); }
        catch (error) { if (missing(error) && dir) { if (await stillThere(dir)) unreadable.push({ path: dir, code: 'NAME' }); return; } if (!dir) throw error; unreadable.push({ path: dir, code: error.code }); return; }
        let kept = 0;
        for (const entry of entries) {
          const rel = dir ? dir + '/' + entry.name : entry.name, hit = omit(rel), file = at(root, rel);
          if (entry.isSymbolicLink()) { if (!hit) { kept++; links.push({ path: rel, target: await io.readlink(file).catch(() => '') }); } continue; }
          if (entry.isDirectory()) { if (!hit) { kept++; next.push(rel); } else if (measure) next.push(rel); else leftOut(hit, 0); continue; }
          let stat; try { stat = await io.lstat(file, { bigint: true }); }
          catch (error) { if (!missing(error) || await stillThere(rel)) { kept++; if (!hit) unreadable.push({ path: rel, code: missing(error) ? 'NAME' : error.code }); } continue; }
          if (hit) { leftOut(hit, Number(stat.size)); continue; }
          kept++;
          if (!stat.isFile() || !Format.safeName(rel)) { unreadable.push({ path: rel, code: stat.isFile() ? 'NAME' : 'KIND' }); continue; }
          files.set(rel, stamp(stat)); bytes += Number(stat.size);
        }
        if (!kept && dir && !omit(dir)) empty.push(dir);
        onCount?.(files.size, bytes);
      });
      level = next;
    }
    return { files: new Map([...files].sort((a, b) => a[0] < b[0] ? -1 : 1)), empty: empty.sort(), links, unreadable, omitted: [...omitted.values()].sort((a, b) => b.bytes - a.bytes), bytes };
  }
  const exists = async file => { try { return await io.lstat(file, { bigint: true }); } catch (error) { if (missing(error)) return null; throw error; } };
  const identity = stat => ({ dev: String(stat.dev), ino: String(stat.ino) });
  async function isEmptyOrMissing(dir) { const stat = await exists(dir); return !stat || stat.isDirectory() && (await io.readdir(dir)).length === 0; }
  async function freeBytes(dir) {
    for (let cursor = p.resolve(dir); ; cursor = p.dirname(cursor)) {
      try { const value = await io.statfs(cursor); return Number(value.bavail) * Number(value.bsize); }
      catch (error) { if (!missing(error) || p.dirname(cursor) === cursor) return null; }
    }
  }

  // ── does another folder have everything that is in this one ────────────────────────────────────────────────────
  // What a program writes by itself at every start does not count, nor do settings and key stores, which a restore writes anew.
  const MACHINE = /^(?:logs|webcache|desktop|gemma2-resident-owners|sessions\/_fulltext-index-v1)\/|^\.work-data\/(?!skill-backups\/)|^generated\/(?:workbench[^/]*$|claude-component-entry\.json$|scripts\/)|^sessions\/(?:index\.json$|_|\.pretender)|^(?:runtime|mcp-host-v1|last-start-error|storage-trend|proxy-models-cache|install-registry|claude-settings-sync|claude-mcp-sync|kimi-mcp-sync|data-origin-v1|ruyi-incomplete)\.json$|^memory\/(?:_usage-v1\.json$|\.)|^checkpoints\/[^/]+\/observation-owners-v1\.json$|^conversion-report\.txt$|\.tmp$/i;
  const SETTINGS = /^(?:config\.json|credential-|external-bot-credentials|privacy-scopes\/)/i;
  const plainName = rel => rel.replace(/^\.work-data[\\/]generations[\\/][a-f0-9]{48}[\\/]/i, '');
  // A listing as one value. Whatever is new, gone or written again makes another one; the clock does not matter.
  function fingerprint(listing) {
    const hash = cryptoApi.createHash('sha256'), rows = [...listing.links, ...listing.unreadable].map(row => JSON.stringify([row.path, row.target ?? row.code])).sort();
    for (const [rel, row] of listing.files) if (!MACHINE.test(plainName(rel))) rows.push(JSON.stringify([rel, row.size, row.mtimeMs])); for (const row of rows) hash.update(row + '\n'); return hash.digest('hex');
  }
  // Is `file` (size bytes) still there in `whole`: the same, or its beginning, because rows were added since?
  async function beginsWith(file, whole, size) {
    const a = await patiently(() => io.open(file, 'r')); let b;
    try {
      b = await patiently(() => io.open(whole, 'r')); const one = Buffer.allocUnsafe(Math.min(size, 1024 * 1024) || 1), two = Buffer.allocUnsafe(one.length);
      const fill = async (handle, bytes, want, at) => { let used = 0; while (used < want) { const { bytesRead } = await handle.read(bytes, used, want - used, at + used); if (!bytesRead) break; used += bytesRead; } return used; };
      for (let at = 0; at < size;) { const want = Math.min(one.length, size - at); if (await fill(a, one, want, at) !== want || await fill(b, two, want, at) !== want || one.compare(two, 0, want, 0, want)) return false; at += want; }
      return true;
    } finally { await a.close(); await b?.close(); }
  }
  // ── scheduled tasks of a copy ───────────────────────────────────────────────────────────────────────────────────
  // Every task has its next time in the file, and a time that is past means a missed run that is made up. In a copy that
  // lay aside this is wrong: the data in use made that run. Without a time the program counts from the present moment.
  const TASKS = 'scheduler/tasks-v1.json';
  // null: no such file, undefined: it is no JSON.
  async function readTasks(root) {
    let text; try { text = await patiently(() => io.readFile(at(root, TASKS), 'utf8')); } catch (error) { if (missing(error)) return null; throw error; }
    try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return undefined; }
  }
  function takeDueTimes(tasks, ran = () => true) {
    let taken = false;
    for (const state of Object.values(tasks?.tasks || {}).filter(row => ran(row?.id)).map(row => row?.state)) if (state?.nextFireAt || state?.queuedOccurrence) { delete state.nextFireAt; delete state.queuedOccurrence; taken = true; }
    return taken;
  }
  // `ran`: only for the tasks with these ids. Returns null if there was nothing to take out, else what puts the file back,
  // with its time: an old copy is known by the size and time of its files. The half microsecond keeps the time from being cut.
  async function dropDueTimes(root, ran) {
    const tasks = await readTasks(root); if (!takeDueTimes(tasks, ran)) return null;
    const file = at(root, TASKS), former = await patiently(() => io.readFile(file)), time = stamp(await io.lstat(file, { bigint: true })).mtimeMs / 1000 + 5e-7;
    await writeDurable(file, JSON.stringify(tasks, null, 2)); return async () => { await writeDurable(file, former); await io.utimes(file, time, time); };
  }
  async function sameTasks(root, other) { const both = [await readTasks(root), await readTasks(other)]; both.forEach(tasks => takeDueTimes(tasks)); return !!both[0]?.tasks && JSON.stringify(both[0]) === JSON.stringify(both[1]); }

  // The first thing in `root` that `other` does not have: {path, why}, or null. The same size and time count as the same
  // file (copies keep the time); everything else is compared by content. A name alone says nothing: after an older backup
  // was restored, both folders can have gone on in the same chat. 'unread': something here could not be looked at.
  async function onlyHere(root, listing, other, there) {
    if (listing.unreadable.length) return { path: listing.unreadable[0].path, why: 'unread' };
    for (const row of listing.links) if (!there.links.some(item => item.path === plainName(row.path) && item.target === row.target)) return { path: row.path, why: 'only' };
    for (const [rel, row] of listing.files) {
      const name = plainName(rel); if (MACHINE.test(name) || SETTINGS.test(name)) continue; const its = there.files.get(name);
      if (its && its.size === row.size && Math.abs(its.mtimeMs - row.mtimeMs) <= 5) continue;
      if (its && name === TASKS && await sameTasks(p.dirname(p.dirname(at(root, rel))), other)) continue;
      if (!its || its.size < row.size || !await beginsWith(at(root, rel), at(other, name), row.size)) return { path: name, why: 'only' };
    }
    return null;
  }

  // ── sealed data of the withdrawn encryption ────────────────────────────────────────────────────────────────────
  // Only folders that the program itself writes can hold sealed records. A user's file that looks like one is not touched.
  const MANAGED = /^(?:sessions|checkpoints|missions|memory|steward|scheduler|external-bots|agent-workflows|playbooks|agent-runs|migrations|logs|media-derived-v1)\/|^uploads\/_catalog-|^skills\/[^/]+\/\.ruyi-import\.json$|^(?:engine-transcripts|voice-lexicon)\.json$/i;
  const SEALED = /^\s*\{\s*(?:"workData"\s*:\s*[23]\b|"w"\s*:\s*[23]\s*,\s*")/;
  // `text` is a file's content (latin1 is enough). Rows can be mixed, so every row start is looked at.
  const managed = rel => MANAGED.test(rel), looksSealed = (rel, text) => managed(rel) && (SEALED.test(text.slice(0, 400)) || /\.ndjson(?:\.prevbody)?$/i.test(rel) && /\n\{"w":[23],"/.test(text));
  // The two lists of sealed attachments. Leaving encryption (3.1) left them as they were when they named none any more. In data
  // with a plain manifest they are no sign of sealed data: plain data needs nothing from them, and what they named is gone.
  const SPENT_LISTS = /^uploads\/_catalog-(?:attachments|tool-images)-v1\.json$/i;
  // The four signs of encrypted data (3.3 refuses to start on them and offers the converter). `written`: records are
  // written sealed now. `leftovers`: it was encrypted once; there may be sealed records or only an unused key file.
  async function encryptionSigns(start) {
    const readJson = async file => { try { return JSON.parse((await io.readFile(file, 'utf8')).replace(/^\uFEFF/, '')); } catch (error) { return missing(error) ? null : undefined; } };
    const pointer = await readJson(p.join(start, '.work-data', 'active-v1.json')), id = /^[a-f0-9]{48}$/.test(pointer?.id || '') ? pointer.id : null;
    const active = id ? p.join(start, '.work-data', 'generations', id) : start, config = await readJson(p.join(active, 'config.json'));
    const signs = { manifest: pointer?.mode === 'encrypted', config: config?.workDataEncryptionV1 === true, keyFile: !!await exists(p.join(active, 'work-data-key-v1.json')) || !!await exists(p.join(start, 'work-data-key-v1.json')), marker: false };
    // A look at the newest records of each place is enough to know; the converter reads everything.
    for (const place of ['sessions', 'memory/global', 'steward', 'scheduler', 'missions', 'uploads', 'agent-runs', 'logs', '']) {
      if (signs.marker) break;
      let names; try { names = (await io.readdir(at(active, place || '.'), { withFileTypes: true })).filter(entry => entry.isFile()).map(entry => entry.name); } catch { continue; }
      for (const name of names.slice(-60)) {
        const rel = place ? place + '/' + name : name; if (!MANAGED.test(rel) || pointer?.mode === 'plain' && SPENT_LISTS.test(rel)) continue;
        let handle; try { handle = await io.open(at(active, rel), 'r'); const bytes = Buffer.alloc(65536), { bytesRead } = await handle.read(bytes, 0, bytes.length, 0); if (looksSealed(rel, bytes.toString('latin1', 0, bytesRead))) { signs.marker = true; break; } }
        catch { /* not readable now: the other signs and the converter decide */ } finally { await handle?.close(); }
      }
    }
    const written = pointer ? signs.manifest : signs.config, unfinished = !!await exists(p.join(start, '.work-data', 'maintenance-v1.json'));
    return { signs, written, leftovers: !written && (signs.keyFile || signs.marker), pointerDamaged: pointer === undefined || !!pointer && !id, unfinished, active, generation: id };
  }

  // ── writing ────────────────────────────────────────────────────────────────────────────────────────────────────
  // Our own flush of a folder's entries. Windows needs a writable handle for it, which 'r+' gives. A file system that
  // cannot do it is no error: the worst case after a power cut is the state before the rename, and that is intact.
  async function flush(directories) {
    for (const dir of directories) {
      let handle; try { handle = await io.open(dir, win ? 'r+' : 'r'); await handle.sync(); }
      catch (error) { if (missing(error)) throw error; } finally { await handle?.close(); }
    }
  }
  async function writeDurable(file, bytes) {
    const stage = file + '.' + process.pid + '.' + cryptoApi.randomBytes(4).toString('hex') + '.tmp', handle = await io.open(stage, 'wx', 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    try { await patiently(() => io.rename(stage, file)); } catch (error) { await io.unlink(stage).catch(() => {}); throw error; }
    await flush([p.dirname(file)]);
  }
  async function hashFile(file, { signal, onBytes } = {}) {
    const handle = await patiently(() => io.open(file, 'r')), hash = cryptoApi.createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024); let size = 0;
    try { for (;;) { signal?.throwIfAborted(); const { bytesRead } = await handle.read(buffer, 0, buffer.length, null); if (!bytesRead) break; hash.update(buffer.subarray(0, bytesRead)); size += bytesRead; onBytes?.(bytesRead); } }
    finally { await handle.close(); }
    return { size, sha256: hash.digest('hex') };
  }
  const rename = (from, to) => patiently(() => io.rename(from, to), 12);
  // Removes a folder tree without ever following a link out of it. last: the name of a file that goes at the very end,
  // so that a half removed folder can still be recognised by it.
  async function removeTree(dir, last) {
    const stat = await exists(dir); if (!stat) return;
    if (!stat.isDirectory() || stat.isSymbolicLink()) { await patiently(() => io.unlink(dir)); return; }
    const entries = await io.readdir(dir, { withFileTypes: true }), remove = async entry => { const file = p.join(dir, entry.name); if (entry.isDirectory() && !entry.isSymbolicLink()) await removeTree(file); else await patiently(() => io.unlink(file)).catch(error => { if (!missing(error)) throw error; }); };
    await each(entries.filter(entry => entry.name !== last), 16, remove); for (const entry of entries) if (entry.name === last) await remove(entry);
    await patiently(() => io.rmdir(dir));
  }
  // ── former places (data-origin-v1.json: { roots, works }) ─────────────────────────────────────────────────────
  // Chats, records and works name files by the path of their time. A path keeps the rules of the computer that wrote it: a
  // drive letter means Windows, whatever this one is.
  const rulesOf = value => /^(?:[a-z]:[\\/]|\\\\)/i.test(value) ? p.win32 : p;
  function former(origin) {
    const full = rows => (Array.isArray(rows) ? rows.slice(0, 200) : []).filter(row => typeof row === 'string' && rulesOf(row).isAbsolute(row)), roots = new Set();
    // Until 3.0 the usual folder had another name, and a link of that name was left behind: older chats still name it.
    for (const root of full(origin?.roots)) { const rules = rulesOf(root); roots.add(root); if (rules.basename(root).toLowerCase() === '.ruyi-workbench') roots.add(rules.join(rules.dirname(root), '.win-claude-workbench')); }
    return { roots: [...roots], works: [...new Set([...full(origin?.works), ...[...roots].map(root => root + '-components')])] };
  }
  // The parts of a path below any of these folders, one row for each folder that it lies in.
  function below(file, roots) {
    if (typeof file !== 'string' || !file) return []; const rules = rulesOf(file); if (!rules.isAbsolute(file)) return [];
    return roots.filter(root => rulesOf(root) === rules).map(root => rules.relative(root, rules.resolve(file))).filter(rel => rel && rel !== '..' && !rel.startsWith('..' + rules.sep) && !rules.isAbsolute(rel))
      .map(rel => rel.replace(/^\.work-data[\\/]generations[\\/][a-f0-9]{48}[\\/]/i, '').split(rules.sep));
  }
  // The work copy of a helper that a file belongs to: something in it, its record or its mark (12b).
  const helperCopy = (name, prefix = '') => typeof name === 'string' && name.startsWith(prefix) && /^agent-worktrees\/([^/]+?)(?:\.json|\.incomplete)?(?:\/|$)/i.exec(name.slice(prefix.length))?.[1] || null;
  // More names of one place are listed than places: as it was typed, as a link and as it really is.
  const places = (rows, more) => [...new Set([...(Array.isArray(rows) ? rows : []), ...more].filter(row => typeof row === 'string' && row))].slice(-60);
  return Object.freeze({ former, below, helperCopy, places, key, same, contains, overlap, at, missing, patiently, each, OPTIONAL, SPENT_LISTS, omitReason, managed, looksSealed, encryptionSigns, list, exists, identity, isEmptyOrMissing, freeBytes, flush, writeDurable, hashFile, rename, removeTree, fingerprint, onlyHere, readTasks, dropDueTimes });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
