'use strict';
// Copies a data folder into a new one and opens every sealed record on the way. The source is only read. The new folder
// gets its name after everything in it was read back and compared and the source was seen to be unchanged.
const fs = require('node:fs/promises'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
const F = require('./formats.cjs'), D = require('./disk.cjs'), P = require('./places.cjs'), L = require('./locks.cjs'), { fail } = F;
const LF = Buffer.from('\n'), MARK = 'ruyi-incomplete.json', ASIDE = 'not-converted', REPORT = 'conversion-report.txt', WHOLE = 480 * 1024 * 1024;
const alive = pid => { if (!Number.isInteger(pid) || pid < 1) return false; try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

// Names that are taken in a folder. Windows does not tell upper from lower case, and a file cannot be a folder at once.
function names(files = []) {
  const taken = new Set(), folders = new Set(), above = (rel, visit) => { for (let end = rel.lastIndexOf('/'); end > 0; end = rel.lastIndexOf('/', end - 1)) visit(rel.slice(0, end)); };
  const add = rel => { const low = rel.toLowerCase(); taken.add(low); above(low, dir => folders.add(dir)); }, free = rel => { const low = rel.toLowerCase(); let ok = !taken.has(low) && !folders.has(low); above(low, dir => { if (taken.has(dir)) ok = false; }); return ok; };
  for (const rel of files) add(rel); return { add, free };
}
async function claim(dir, final) {
  for (const target of [final]) if (await D.exists(target) && !(await D.isDirectory(target) && !(await fs.readdir(target)).length)) fail('target_not_empty', { path: target });
  if (await D.exists(dir)) {
    let mark = null; try { mark = JSON.parse(await fs.readFile(path.join(dir, MARK), 'utf8')); } catch { /* not ours, or killed while it was written */ }
    if (mark?.kind !== 'ruyi-incomplete' && (await fs.readdir(dir)).some(name => name !== MARK)) fail('target_not_empty', { path: dir }); if (mark && mark.pid !== process.pid && alive(mark.pid)) fail('target_busy', { path: dir });
    await D.removeTree(dir, MARK);
  }
  await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, MARK), JSON.stringify({ kind: 'ruyi-incomplete', pid: process.pid }));
}

// final, finalWorks: where the new folders will be in the end (links into the data are turned there).
// from: what source.look found. extra: other start folders whose receipts, work trees and works are taken along.
async function convert({ found, key, target, works, final = target, finalWorks = works, worksFrom, extra = [], acceptUnreadable = false, purpose = 'convert', keys = [], extras = [], unprotect = D.unprotect, protect = D.protect, signal, onProgress = () => {} }) {
  const staging = target + '.incomplete', worksStaging = works + '.incomplete', report = { records: 0, rows: 0, files: 0, bytes: 0, attachments: 0, skillVersions: 0, leftOut: {}, aside: [], unreadable: [], misplaced: [], links: [], locked: [], relocked: [], unfinished: found.unfinished };
  const written = new Map(), expect = [], check = () => signal?.throwIfAborted();
  const note = (rel, row) => { expect.push([rel, row]); report.files++; report.bytes += row.size; };
  const sources = [];     // every listing that was used, to see at the end that nothing moved
  const listed = async (root, options) => { const value = await D.list(root, options); sources.push({ root, options, value }); return value; };
  const taken = new Set(); const reserve = rel => { const name = rel.toLowerCase(); if (taken.has(name)) return false; taken.add(name); return true; };
  const put = async (rel, pieces, mtimeMs) => { reserve(rel); note(rel, await D.writeNew(D.at(staging, rel), pieces, mtimeMs)); };
  const aside = async (rel, file, why, error) => { const name = ASIDE + '/' + rel; await put(name, D.pieces(file)); (why === 'unreadable' ? report.unreadable : report.aside).push({ path: rel, reason: error ? String(error.code || error.message).replace('converter.', '') : why }); };
  const misplaced = rel => { if (report.misplaced.at(-1) !== rel) report.misplaced.push(rel); };

  // Rows are read and opened one by one, whatever the size of the file; plain rows pass byte for byte. A last row
  // without line end was never finished; the program ignores it as well.
  async function* rowsOf(rel, source, fits) {
    let held = [], number = 0;
    const open = line => { if (line.length > 8 && line.includes('"') && /^\s*\{/.test(line.toString('latin1', 0, 16)) && (line.includes('"w"') || line.includes('\\u0077'))) { const text = line.toString('utf8'); if (key || /^\{"w":[23],/.test(text)) return F.openRow(text, needKey(line, true)); } return null; };
    for await (const piece of source) {
      let start = 0;
      for (let end = piece.indexOf(10); end >= 0; end = piece.indexOf(10, start)) {
        const line = held.length ? Buffer.concat([...held, piece.subarray(start, end)]) : piece.subarray(start, end); held = []; start = end + 1; check();
        const row = open(line); if (row) { report.rows++; if (!fits(row.identity, number)) misplaced(rel); yield row.bytes; yield LF; } else { yield line; yield LF; } number++;
      }
      if (start < piece.length) held.push(piece.subarray(start));
    }
    const tail = Buffer.concat(held); if (!tail.length) return;
    let row; try { row = open(tail); } catch { row = undefined; } if (row === null) { yield tail; return; }
    // The program does not read a row without line end. If it is whole all the same, its text is kept beside the data.
    await put(ASIDE + '/' + rel + '.last-row', [row ? row.bytes : tail]); report.aside.push({ path: rel, reason: row ? 'last-row' : 'cut-row' });
  }
  async function one(rel, info) {
    const file = D.at(found.active, rel), place = P.placeOf(rel), name = rel.toLowerCase();
    if (locks.vault !== null && L.belongsToVault(rel)) {
      if (locks.vault && name === L.VAULT) { await put(rel, [Buffer.from(locks.vault)], info.mtimeMs); return; }
      if (!locks.vault) { await put(lockFolder + '/' + rel, /^config/.test(name) ? [switchOff(await fs.readFile(file))] : D.pieces(file), info.mtimeMs); return; }
    }
    if (locks.bots !== null && name === L.BOTS) { await put(locks.bots ? rel : lockFolder + '/' + rel, locks.bots ? [Buffer.from(locks.bots)] : D.pieces(file), info.mtimeMs); return; }
    if (/^config\.json(?:$|\.)/.test(name)) { const off = switchOff(await fs.readFile(file)); await put(rel, [locks.vault === false ? L.forgetVault(off) : off], info.mtimeMs); return; }
    if (P.isRemains(rel)) { const start = (await fs.readFile(file)).subarray(0, 65536).toString('utf8'); if (F.sealedText(start) || /^\{"w":[23],/m.test(start) || /tmp$|stage/i.test(rel)) { await aside(rel, file, 'remains'); return; } }
    // A sealed whole record cannot be larger than WHOLE, so a larger file is plain.
    if (!place && key && P.managed(rel) && info.size && info.size <= 64 * 1024 * 1024) {
      // Not a name the program uses, but in a folder that only the program writes, and this key opens it: a copy of a
      // record, made by hand or by a tool. Left sealed it would be lost with the key.
      const text = await fs.readFile(file, 'utf8'); if (F.sealedText(text)) try { const opened = F.openText(text, key); if (opened) { report.records++; misplaced(rel); await put(rel, [opened.bytes], info.mtimeMs); return; } } catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await aside(rel, file, 'unreadable', error); return; }
      if (/^\{"w":[23],"/m.test(text)) { await put(rel, rowsOf(rel, D.pieces(file), () => false), info.mtimeMs); return; }
    }
    if (!place || !info.size || place.kind !== 'rows' && info.size > WHOLE) { await put(rel, D.pieces(file), info.mtimeMs); return; }
    const before = [report.rows, report.misplaced.length];
    try {
      if (place.kind === 'rows') { await put(rel, rowsOf(rel, D.pieces(file), place.fits), info.mtimeMs); return; }
      const bytes = await fs.readFile(file), zipped = bytes[0] === 0x1f && bytes[1] === 0x8b; let out = null;
      if (place.kind === 'text') { const opened = zipped ? null : F.openText(bytes.toString('utf8'), needKey(bytes)); if (opened) { report.records++; if (!place.fits(opened.identity)) misplaced(rel); out = [opened.bytes]; } }
      else {
        let inner = bytes; if (!zipped) { const opened = F.openBinary(bytes.toString('utf8'), needKey(bytes)); if (!opened) fail('record_damaged'); report.records++; if (!place.fits(opened.identity)) misplaced(rel); inner = opened.bytes; out = [inner]; }
        // An archived journal of an agent run: its rows can be sealed once more inside. Other archives are the user's files.
        if (place.kind === 'archive') { const plain = F.unzip(inner), rows = []; for await (const row of rowsOf(rel, [plain], (identity, n) => P.archiveRow(rel, identity, n))) rows.push(row); const text = Buffer.concat(rows); if (!text.equals(plain)) out = [zlib.gzipSync(text)]; }
      }
      await put(rel, out || [bytes], info.mtimeMs);
    } catch (error) {
      if (!String(error.code || '').startsWith('converter.')) throw error; report.rows = before[0]; report.misplaced.length = before[1]; await fs.unlink(D.at(staging, rel)).catch(() => {}); await aside(rel, file, 'unreadable', error);
    }
  }
  let locks = { vault: null, bots: null }, lockFolder = L.FOLDER;
  const needKey = (bytes, row = false) => key || (row || F.sealedText(bytes.toString('utf8')) ? fail('key_missing') : { instanceId: '' });
  // Attachments: the catalog knows the original id and file name of every sealed folder.
  async function attachments(listing) {
    const used = new Set(); let lost = false;
    // One line for each attachment, not one for each of its parts.
    const wholeAside = async (dir, names, why, error) => { for (const name of names) await put(ASIDE + '/' + name, D.pieces(D.at(found.active, name))); (why === 'unreadable' ? report.unreadable : report.aside).push({ path: dir, reason: error ? String(error.code || error.message).replace('converter.', '') : why }); };
    for (const [catalog, scopeId, recordId, purpose_] of [['uploads/_catalog-attachments-v1.json', 'sessions', 'attachment-catalog', 'session'], ['uploads/_catalog-tool-images-v1.json', 'index-cache', 'tool-image-catalog', 'cache']]) {
      if (!listing.files.has(catalog)) continue; const file = D.at(found.active, catalog); let rows;
      try { const text = await fs.readFile(file, 'utf8'), opened = F.openText(text, needKey(Buffer.from(text))); if (!opened || opened.identity.scopeId !== scopeId || opened.identity.recordId !== recordId || opened.identity.purpose !== purpose_) fail('record_misplaced'); rows = JSON.parse(opened.bytes).rows; }
      catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await aside(catalog, file, 'unreadable', error); lost = true; continue; }
      for (const row of rows) {
        check(); const dir = `uploads/${row.opaque}/${row.revision}`, mine = [...listing.files.keys()].filter(name => name.startsWith(dir + '/')); for (const name of mine) used.add(name);
        if (row.state !== 'sealed') { await wholeAside(`uploads/${row.id}/${row.logicalName}`, mine, 'never-finished'); continue; }
        const rel = `uploads/${row.id}/${path.win32.basename(String(row.logicalName))}`;
        try {
          if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(row.id) || /^\.*$/.test(row.id) || !path.win32.basename(String(row.logicalName))) fail('record_damaged');
          const text = await fs.readFile(D.at(found.active, dir + '/manifest.json'), 'utf8').catch(error => fail('record_incomplete', {}, error)); if (F.sha(text) !== row.manifestSha256) fail('record_damaged');
          const list = F.openManifest(text, key, row), info = listing.files.get(dir + '/manifest.json'), hash = crypto.createHash('sha256');
          async function* parts() { for (let n = 0; n < list.count; n++) { check(); const part = await fs.readFile(D.at(found.active, `${dir}/part-${String(n).padStart(6, '0')}.json`), 'utf8').catch(error => fail('record_incomplete', {}, error)), bytes = F.openPart(part, key, row, list, n); hash.update(bytes); yield bytes; } }
          const got = await D.writeNew(D.at(staging, rel), parts(), info.mtimeMs); if (got.size !== list.totalBytes || hash.digest('hex') !== list.sha256) fail('record_damaged'); reserve(rel); note(rel, got); report.attachments++;
        } catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await fs.unlink(D.at(staging, rel)).catch(() => {}); await wholeAside(rel, mine, 'unreadable', error); }
      }
    }
    // Sealed folders that no catalog names: an upload that was interrupted before it was entered. But without a readable
    // catalog nobody knows that, and a complete one is a loss.
    const nameless = new Map(); for (const name of listing.files.keys()) { const hit = /^(uploads\/[a-f0-9]{32}\/[a-f0-9]{32})\//i.exec(name); if (hit && !used.has(name)) { used.add(name); if (!nameless.has(hit[1])) nameless.set(hit[1], []); nameless.get(hit[1]).push(name); } }
    lost ||= nameless.size > 0 && ![...listing.files.keys()].some(name => /^uploads\/_catalog-/i.test(name));
    for (const [dir, names] of nameless) await wholeAside(dir, names, lost && names.some(name => name.endsWith('/manifest.json')) ? 'unreadable' : 'never-finished', lost && names.some(name => name.endsWith('/manifest.json')) ? { code: 'catalog_lost' } : undefined);
    return used;
  }

  // Earlier versions of skills. They can be in several places and forms at once, also half way through a job.
  async function skillVersions() {
    const seen = new Map(), roots = [...new Set([path.join(found.active, 'migrations', 'skill-backups'), path.join(found.start, 'migrations', 'skill-backups'), ...found.generations.map(root => path.join(root, 'migrations', 'skill-backups')), path.join(found.control, 'skill-backups')].map(root => path.resolve(root)))];
    const keep = async (stamp, id, files) => {
      if (!files.length) return; files.sort((a, b) => a.rel < b.rel ? -1 : 1);
      for (const row of files) if (row.rel.toLowerCase() === '.ruyi-import.json' && key) try { const opened = F.openText(row.bytes.toString('utf8'), key); if (opened) row.bytes = opened.bytes; } catch { /* stays as it was saved */ }
      const print = F.sha(JSON.stringify(files.map(row => [row.rel, F.sha(row.bytes)]))), name = stamp + '/' + id, known = seen.get(name.toLowerCase()) || []; if (known.includes(print)) return; known.push(print); seen.set(name.toLowerCase(), known);
      const dir = 'migrations/skill-backups/' + name + (known.length > 1 ? '~' + known.length : ''); for (const row of files) if (safe(row.rel)) await put(dir + '/' + row.rel, [row.bytes]); report.skillVersions++;
    };
    for (const root of roots) {
      if (!await D.isDirectory(root)) continue; const listing = await listed(root), folders = new Map();
      for (const rel of listing.files.keys()) { const cut = rel.lastIndexOf('/'), dir = rel.slice(0, Math.max(0, cut)); if (!folders.has(dir)) folders.set(dir, []); folders.get(dir).push(rel); }
      const boxes = [...folders.keys()].filter(dir => folders.get(dir).some(rel => /(?:^|\/)(?:archive|history)$/.test(rel))), inBox = new Set();
      for (const dir of boxes) for (const rel of folders.get(dir)) {
        if (!/(?:^|\/)(?:archive|history)$/.test(rel)) continue; const text = await fs.readFile(D.at(root, rel), 'utf8'), sealed = F.sealedText(text); if (!sealed && !text.startsWith('{"schema":1,"type":"terminal-skill-backup-history"')) continue; inBox.add(dir);
        try {
          let identity = null, snapshot;
          if (sealed) { const box = rel.endsWith('archive') ? F.openBinary(text, needKey(Buffer.from(text))) : F.openText(text, needKey(Buffer.from(text))); identity = box.identity; snapshot = JSON.parse(rel.endsWith('archive') ? F.unzip(box.bytes) : box.bytes); } else snapshot = JSON.parse(text);
          const parts = dir.split('/'), stamp = snapshot.stamp || /^skill-backup(?:s|-history):([0-9TZ-]+)$/.exec(identity?.scopeId || '')?.[1], folded = /^skill-backup:([a-z0-9_-]{1,64}):/i.exec(identity?.recordId || '')?.[1];
          const id = snapshot.id || (parts.at(-1).toLowerCase() === folded ? parts.at(-1) : folded); if (!/^[0-9TZ-]+$/.test(stamp || '') || !/^[A-Za-z0-9_-]{1,64}$/.test(id || '')) fail('record_misplaced');
          await keep(stamp, id, F.skillFiles(snapshot.snapshot || snapshot)); report.records += sealed ? 1 : 0;
        } catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await aside('skill-versions/' + rel, D.at(root, rel), 'unreadable', error); }
      }
      // Plain copies <stamp>/<id>/…, not the emptied originals next to a sealed archive.
      const plain = new Map();
      for (const rel of listing.files.keys()) { const hit = /^(?:objects-v1\/)?([0-9TZ-]+)\/([A-Za-z0-9_-]{1,64})\/(.+)$/.exec(rel); if (!hit || inBox.has(rel.slice(0, rel.length - hit[3].length - 1))) continue; const name = hit[1] + '/' + hit[2]; if (!plain.has(name)) plain.set(name, []); plain.get(name).push([hit[3], rel]); }
      for (const [name, rows] of plain) { check(); const files = []; for (const [rel, from] of rows) files.push({ rel, bytes: await fs.readFile(D.at(root, from)) }); await keep(...name.split('/'), files); }
    }
  }
  const safe = rel => typeof rel === 'string' && rel && !/[\x00-\x1f<>:"|?*\\]/.test(rel) && rel.split('/').every(part => part && part !== '.' && part !== '..');

  // ── the steps ────────────────────────────────────────────────────────────────────────────────────────────────────
  if (D.contains(found.start, target) || D.contains(target, found.start)) fail('target_in_source', { path: target });
  const skip = rel => { const why = P.leaveOut(rel); if (why) report.leftOut[why] = (report.leftOut[why] || 0) + 1; return !!why; };
  onProgress({ phase: 'listing' }); // Behind a link there can be sealed records, too. In the new folder nobody has the key any more, so they are opened here.
  const main = await listed(found.active, { skip, follow: rel => !!key && (P.managed(rel + '/') || /^uploads(?:\/|$)/i.test(rel)) }), total = [...main.files.values()].reduce((sum, row) => sum + row.size, 0);
  const worksRoots = []; for (const named of [...new Set([worksFrom, ...extra.map(root => root + '-components')])]) { const root = named && await D.realDirectory(named); if (root && !D.same(root, works) && !worksRoots.some(([known]) => D.same(known, root))) worksRoots.push([root, await listed(root, { skip: rel => rel === MARK }), named]); }
  // The data can already have such a folder, from an earlier computer.
  let lockedIn = L.FOLDER; for (let n = 2; [...main.files.keys()].some(rel => rel.toLowerCase().startsWith(lockedIn + '/')); n++) lockedIn = L.FOLDER + '-' + n;
  const worksBytes = worksRoots.reduce((sum, [, value]) => sum + [...value.files.values()].reduce((all, row) => all + row.size, 0), 0), free = await D.freeBytes(target);
  if (free !== null && free < (total + worksBytes) * 1.02 + 64 * 1024 * 1024) fail('disk_space', { required: total + worksBytes, available: free });
  const text = async name => main.files.has(name) ? fs.readFile(D.at(found.active, name), 'utf8') : null;
  // While the program runs on this data (a move) its key stores are open.
  if (purpose === 'convert') locks = await L.look({ vault: await text(L.VAULT), bots: await text(L.BOTS), keys, extras, unprotect, protect });
  for (const name of ['vault', 'bots']) if (locks[name] === false) report.locked.push(name); else if (locks[name]) report.relocked.push(name);
  if (report.locked.length) report.lockedIn = lockedIn; lockFolder = lockedIn;
  await claim(staging, target); if (worksRoots.length) await claim(worksStaging, works);
  try {
    let done = 0; const tick = row => { done += row.size; onProgress({ phase: 'converting', files: report.files, bytes: done, totalFiles: main.files.size, totalBytes: total + worksBytes }); };
    const sealedUploads = await attachments(main);
    await D.each(main.files, 6, async ([rel, info]) => { check(); if (!/^uploads\/_catalog-/i.test(rel) && !sealedUploads.has(rel)) await one(rel, info); tick(info); });
    const worksExpect = [], put2 = async (rel, from, mtimeMs) => worksExpect.push([rel, await D.writeNew(D.at(worksStaging, rel), D.pieces(from), mtimeMs)]);
    const data = names(taken), art = names(), own = worksRoots.length && worksRoots[0][2] === worksFrom ? worksRoots[0] : null;
    if (own) for (const [rel, info] of own[1].files) { check(); art.add(rel); await put2(rel, D.at(own[0], rel), info.mtimeMs); tick(info); }
    // Kept in the start folder when an older version switched generations, or left behind by an earlier restore.
    const older = [], olderLinks = []; for (const start of [...(D.same(found.start, found.active) ? [] : [found.start]), ...found.generations.filter(root => !D.same(root, found.active)), ...extra]) for (const place of ['hyperlink', 'agent-worktrees']) {
      const root = await D.realDirectory(path.join(start, place)); if (!root) continue; const inside = await listed(root);
      for (const [rel, info] of inside.files) older.push([place + '/' + rel, D.at(root, rel), info]); for (const link of inside.links) olderLinks.push({ link: { ...link, path: place + '/' + link.path }, root: null, real: D.at(root, link.path), into: staging }); for (const rel of inside.odd) report.unreadable.push({ path: place + '/' + rel, reason: 'name_invalid' });
    }
    const olderWorks = worksRoots.filter(row => row !== own).flatMap(([root, value]) => [...value.files].map(([rel, info]) => [rel, D.at(root, rel), info]));

    // Links to other folders (a skill, the uploads on another disk) keep working: they are made again at the end. One into
    // the data itself then points to its new place. But a link into a folder that is renamed now or can be removed later
    // (the old usual place) would lead nowhere, and one in whose place older files are taken along would hide them or be
    // hidden: there the content is copied.
    const moved = [[found.active, final, staging, rel => !P.leaveOut(rel)], [found.start, final, staging], ...worksRoots.map(row => [row[0], finalWorks, worksStaging, row === own ? () => true : undefined])], goes = [found.start, final, finalWorks, ...extra, ...extra.map(root => root + '-components')], again = [];
    const leads = async (root, link) => {      // { real, to, there }: where it leads now, where the new one leads, whether that is in the new folder
      const real = await fs.realpath(D.at(root, link.path)).catch(() => null), from = real && moved.find(([old]) => D.contains(old, real)); if (!from) return { real, to: link.target, there: !!link.target && !(real && goes.some(dir => D.contains(dir, real))) };
      const rel = path.relative(from[0], real); return { real, to: path.join(from[1], rel), there: from[3]?.(rel.replace(/\\/g, '/')) || !!await D.exists(path.join(from[2], rel)) };
    };
    const covers = (link, rows) => { const low = link.toLowerCase(); return rows.some(([rel]) => { const name = rel.toLowerCase(); return name === low || name.startsWith(low + '/') || low.startsWith(name + '/'); }); };
    for (const [root, links, space, rows, write] of [[found.active, main.links, data, older, async (rel, from, time) => note(rel, await D.writeNew(D.at(staging, rel), D.pieces(from), time))], ...(own ? [[own[0], own[1].links, art, olderWorks, put2]] : [])]) for (const link of links) {
      check(); const way = await leads(root, link), into = write === put2 ? worksStaging : staging; if (way.there && !covers(link.path, rows) || !way.real) { again.push({ link, root, into, space }); space.add(link.path); continue; }
      const inside = link.file ? null : await listed(way.real, { skip: rel => rel === MARK }), files = link.file ? [[link.path, way.real, await fs.stat(way.real)]] : [...inside.files].map(([rel, info]) => [link.path + '/' + rel, D.at(way.real, rel), info]);
      const size = files.reduce((sum, [, , info]) => sum + info.size, 0), left = await D.freeBytes(target); if (left !== null && left < size * 1.02 + 64 * 1024 * 1024) fail('disk_space', { required: size, available: left });
      for (const [rel, from, info] of files) { check(); space.add(rel); await write(rel, from, info.mtimeMs); }
      if (inside) { for (const dir of ['', ...inside.empty]) await fs.mkdir(D.at(into, dir ? link.path + '/' + dir : link.path), { recursive: true }); for (const more of inside.links) again.push({ link: { ...more, path: link.path + '/' + more.path }, root: null, real: D.at(way.real, more.path), into, space }); for (const rel of inside.odd) report.unreadable.push({ path: link.path + '/' + rel, reason: 'name_invalid' }); }
      report.links.push({ path: link.path, target: way.real, kept: true, copied: true });
    }
    for (const row of main.followed) report.links.push({ ...row, kept: true, copied: true });
    for (const [rel, from, info] of older) { check(); if (!data.free(rel)) continue; data.add(rel); note(rel, await D.writeNew(D.at(staging, rel), D.pieces(from), info.mtimeMs)); }
    for (const row of olderLinks) if (data.free(row.link.path)) { data.add(row.link.path); again.push(row); }
    for (const [rel, from, info] of olderWorks) { check(); if (!art.free(rel)) continue; art.add(rel); await put2(rel, from, info.mtimeMs); tick(info); }
    for (const [root, value] of worksRoots) if (root !== own?.[0]) for (const link of value.links) if (art.free(link.path)) { art.add(link.path); again.push({ link, root, into: worksStaging, space: art }); }
    await skillVersions(); for (const dir of main.empty) await fs.mkdir(D.at(staging, dir), { recursive: true });
    for (const { value } of sources.slice(0, 1 + worksRoots.length)) for (const rel of value.odd) report.unreadable.push({ path: rel, reason: 'name_invalid' });
    for (const { link, root, real, into } of again) {
      const file = D.at(into, link.path), way = await leads(root || path.dirname(real), root ? link : { ...link, path: path.basename(real) }); let kept = false;
      if (way.to && (way.there || !way.real) && !await D.exists(file)) try { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.symlink(way.to, file, link.file ? 'file' : path.isAbsolute(way.to) ? 'junction' : 'dir'); kept = true; } catch { /* a link to a file needs a right that not everybody has */ }
      report.links.push({ path: link.path, target: way.to || link.target, kept });
    }
    if (report.unreadable.length && !acceptUnreadable) fail('unreadable', { count: report.unreadable.length, files: report.unreadable.slice(0, 20) });

    onProgress({ phase: 'checking', files: 0, bytes: 0, totalFiles: expect.length + worksExpect.length }); let checked = 0;
    for (const [root, rows] of [[staging, expect], [worksStaging, worksExpect]]) await D.each(rows, 8, async ([rel, row]) => { check(); const got = await D.hashFile(D.at(root, rel)); if (got.size !== row.size || got.sha256 !== row.sha256) fail('written_differs', { path: rel }); onProgress({ phase: 'checking', files: ++checked, totalFiles: expect.length + worksExpect.length }); });
    // Started from the settings page, the paused program still writes its own log; nothing else may have moved.
    const isLog = rel => /^logs\/[^/]+\.ndjson$/i.test(rel);
    for (const { root, options, value } of sources) { const now = (await D.list(root, options)).files; for (const rel of now.keys()) if (!value.files.has(rel) && !isLog(rel)) fail('source_changed', { path: rel }); for (const [rel, row] of value.files) if (now.get(rel)?.id !== row.id && !isLog(rel)) fail('source_changed', { path: rel }); }
    // Chats name pictures by their full path; the program looks below the present folder when the old one is meant.
    const former = JSON.parse(await fs.readFile(path.join(staging, 'data-origin-v1.json'), 'utf8').catch(() => '{}')), origin = [...new Set([...(Array.isArray(former.roots) ? former.roots : []), ...(found.package ? [] : [found.start, found.active]), ...extra])].slice(-20);
    await fs.rm(path.join(staging, 'data-origin-v1.json'), { force: true }); await D.writeNew(path.join(staging, 'data-origin-v1.json'), [Buffer.from(JSON.stringify({ schema: 1, roots: origin }))]);
    report.digest = F.sha(JSON.stringify(expect.map(([rel, row]) => [rel, row.sha256]).sort())); report.works = worksExpect.length;
    if (purpose === 'convert') { await fs.rm(path.join(staging, REPORT), { force: true }); await D.writeNew(path.join(staging, REPORT), [Buffer.from(describe(report, found))]); }
    // The mark goes after the renames: a folder that still has the unfinished name always has it.
    const settle = async (from, to) => { if (await D.exists(to)) await fs.rmdir(to); await D.rename(from, to); };
    if (worksRoots.length) await settle(worksStaging, works);
    await settle(staging, target); for (const dir of worksRoots.length ? [works, target] : [target]) await fs.rm(path.join(dir, MARK), { force: true, maxRetries: 5 }).catch(() => {}); await D.flush(path.dirname(target)); return { ...report, target, worksTarget: worksRoots.length ? works : null };
  } catch (error) { await D.removeTree(staging, MARK).catch(() => {}); if (worksRoots.length) await D.removeTree(worksStaging, MARK).catch(() => {}); if (error?.code === 'ENOSPC') fail('disk_full', {}, error); throw error; }
}
// The old switch goes off in the settings and in every copy of them, or a later fallback would turn it on again.
function switchOff(bytes) {
  let value; try { value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch { return bytes; }
  if (!value || typeof value !== 'object' || !value.workDataEncryptionV1 && !value.workDataEncryptionExperimentalV1) return bytes;
  value.workDataEncryptionV1 = false; if ('workDataEncryptionExperimentalV1' in value) value.workDataEncryptionExperimentalV1 = false; return Buffer.from(JSON.stringify(value, null, 2));
}
function describe(report, found) {
  const why = { 'cut-row': '最后一行没写完，程序本来就不读', 'never-finished': '上传没有完成', remains: '崩溃或修复时留下的副本', record_not_opened: '解不开（内容损坏）', record_damaged: '内容损坏', record_incomplete: '内容不完整', key_other: '属于另一个密钥', record_misplaced: '位置不对', catalog_lost: '附件目录读不出来，不知道它原来的文件名', name_invalid: '文件名不是有效的文字，打不开；请先给它改名', 'last-row': '最后一行没有换行，程序本来就不读；内容已经另放' };
  const lines = ['如意工作台 · 加密数据已转成普通数据', '', (found.package ? '来自恢复包：' + found.package : '原来的文件夹（没有改动）：' + found.start), `文件 ${report.files} 个，解开的记录 ${report.records} 条、日志行 ${report.rows} 行、附件 ${report.attachments} 个、技能旧版本 ${report.skillVersions} 份。`, '每个文件写完后都重新读出来核对过。搜索索引和网页缓存没有带过来，程序会重新生成。'];
  // The old backup forgot them (finding BS-01 of the 3.1 to 3.5 plan); they can still lie in the folder it was made from.
  if (found.package) lines.push('旧的恢复包里没有这几样：HyperLink 记录、代理的工作副本、组件做出的作品。原来的数据文件夹还在的话，请直接转换那个文件夹。');
  if (found.unfinished) lines.push(`原数据里有一个没做完的维护作业（${found.unfinished.operation || '未知'}，${found.unfinished.phase || '未知'}）。转换以有效的那一份数据为准，不受它影响。`);
  if (report.unreadable.length) lines.push('', `下面 ${report.unreadable.length} 项打不开，原样放在 ${ASIDE} 文件夹（名字无效的除外）：`, ...report.unreadable.map(row => `  ${row.path}（${why[row.reason] || row.reason}）`));
  if (report.aside.length) lines.push('', '下面是本来就不完整的内容，不影响使用：', ...report.aside.map(row => `  ${row.path}（${why[row.reason] || row.reason}）`));
  if (report.misplaced.length) lines.push('', '下面的记录能解开，但登记的位置与文件不一致，请核对：', ...report.misplaced.map(rel => '  ' + rel));
  const kept = report.links.filter(row => row.kept && !row.copied), copied = report.links.filter(row => row.copied), dropped = report.links.filter(row => !row.kept);
  if (kept.length) lines.push('', '下面是指向别处的链接，已经照样建好，指向的内容没有复制：', ...kept.map(row => `  ${row.path} → ${row.target}`));
  if (copied.length) lines.push('', '下面的链接指向会改名、会删除或带有加密内容的文件夹，所以把里面的内容复制了过来：', ...copied.map(row => `  ${row.path} ← ${row.target}`));
  if (dropped.length) lines.push('', '下面的链接建不起来，请自己重建：', ...dropped.map(row => `  ${row.path} → ${row.target}`));
  if (report.locked.length) lines.push('', `${report.locked.map(name => name === 'vault' ? '保存的模型密钥' : '机器人的密钥').join('和')}锁在原来的 Windows 账户，这里打不开，已经放到 ${report.lockedIn} 文件夹。请在如意里重新填写。`);
  if (report.relocked.length) lines.push('', '恢复包里带着模型密钥或机器人密钥的钥匙，已经改锁到当前的 Windows 账户，可以直接用。');
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
module.exports = { convert, alive, ASIDE, REPORT, MARK };
