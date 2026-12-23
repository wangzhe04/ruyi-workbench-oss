'use strict';
// Copies a data folder into a new one and opens every sealed record on the way. The source is only read. The new folder
// gets its name after everything in it was read back and compared and the source was seen to be unchanged.
//
// Nothing is left out silently. What cannot be read stops the job (`unreadable`) until the user says "go on without it";
// what was read but is not whole, or leads nowhere, is a gap (`gaps`). With either the result is not `complete`.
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

// from: what source.look found. extra: the older data of the usual place ("move back"): its receipts, work trees and works
// are taken along; the current ones win.
async function convert({ found, key, target, works, worksFrom, extra = [], spelled = [], acceptUnreadable = false, purpose = 'convert', keys = [], extras = [], unprotect = D.unprotect, protect = D.protect, signal, onProgress = () => {} }) {
  const staging = target + '.incomplete', worksStaging = works + '.incomplete', report = { records: 0, rows: 0, files: 0, bytes: 0, attachments: 0, skillVersions: 0, leftOut: {}, aside: [], unreadable: [], gaps: [], renamed: [], revived: [], links: [], locked: [], relocked: [], noWorks: '', unfinished: found.unfinished };
  const expect = [], check = () => signal?.throwIfAborted();
  const note = (rel, row) => { expect.push([rel, row]); report.files++; report.bytes += row.size; };
  const sources = [];     // every listing that was used, to see at the end that nothing moved
  const listed = async (root, options) => { const value = await D.list(root, options); sources.push({ root, options, value }); return value; };
  const taken = new Set(); const reserve = rel => { const name = rel.toLowerCase(); if (taken.has(name)) return false; taken.add(name); return true; };
  const put = async (rel, pieces, mtimeMs) => { reserve(rel); note(rel, await D.writeNew(D.at(staging, rel), pieces, mtimeMs)); };
  // A file that failed half way is not in the new folder, whatever was noted about it.
  const forgetFile = rel => { const n = expect.findIndex(([name]) => name === rel); if (n >= 0) { report.files--; report.bytes -= expect[n][1].size; expect.splice(n, 1); } for (const list of [report.unreadable, report.gaps]) for (let i = list.length - 1; i >= 0; i--) if (list[i].path === rel) list.splice(i, 1); };
  const aside = async (rel, file, why, error) => { const name = ASIDE + '/' + rel; await put(name, D.pieces(file)); (why === 'unreadable' ? report.unreadable : report.aside).push({ path: rel, reason: error ? String(error.code || error.message).replace('converter.', '') : why }); };
  const lost = (path, reason) => { if (!report.unreadable.some(row => row.path === path)) report.unreadable.push({ path, reason }); };
  const gap = (path, kind) => { if (!report.gaps.some(row => row.path === path && row.kind === kind)) report.gaps.push({ path, kind }); };
  // The last look: a sealed envelope can also lie behind a damaged beginning, where nothing recognises it. In a folder that
  // only the program writes no text looks like this.
  const SEAL = /"algorithm"\s*:\s*"A256GCM"\s*,\s*"keyId"\s*:\s*"work-data-v2\.k/;
  async function* watch(rel, pieces) {
    let carry = '', seen = !P.managed(rel); for await (const piece of pieces) { if (!seen) { const text = carry + piece.toString('latin1'); if (SEAL.test(text)) { seen = true; lost(rel, 'still_sealed'); } carry = text.slice(-160); } yield piece; }
  }

  // Rows are read and opened one by one, whatever the size of the file; plain rows pass byte for byte. A last row
  // without line end was never finished; the program ignores it as well.
  // `tally` belongs to this file; it counts only when the whole file came through (several files are read side by side).
  async function* rowsOf(rel, source, fits, tally) {
    let held = [], number = 0;
    const open = line => { if (line.length > 8 && line.includes('"') && /^\s*\{/.test(line.toString('latin1', 0, 16)) && (line.includes('"w"') || line.includes('\\u0077'))) { const text = line.toString('utf8'); if (key || /^\{"w":[23],/.test(text)) return F.openRow(text, needKey(line, true)); } return null; };
    for await (const piece of source) {
      let start = 0;
      for (let end = piece.indexOf(10); end >= 0; end = piece.indexOf(10, start)) {
        const line = held.length ? Buffer.concat([...held, piece.subarray(start, end)]) : piece.subarray(start, end); held = []; start = end + 1; check();
        const row = open(line); if (row) { tally.rows++; if (!fits(row.identity, number)) tally.order = true; yield row.bytes; yield LF; } else { yield line; yield LF; } number++;
      }
      if (start < piece.length) held.push(piece.subarray(start));
    }
    const tail = Buffer.concat(held); if (!tail.length) return;
    let row; try { row = open(tail); } catch { row = undefined; } if (row === null) { yield tail; return; }
    // The program does not read a row without line end. If it is whole all the same, its text is kept beside the data.
    tally.tail = row ? row.bytes : tail; tally.cut = row ? 'last-row' : 'cut-row';
  }
  const count = async (rel, tally) => {
    report.rows += tally.rows; if (tally.order) gap(rel, 'rows'); if (!tally.cut) return;
    await put(ASIDE + '/' + rel + '.last-row', [tally.tail]); report.aside.push({ path: rel, reason: tally.cut }); gap(rel, tally.cut);
  };
  const fresh = () => ({ rows: 0, order: false, cut: null, tail: null }), ours = error => String(error?.code || '').startsWith('converter.');
  const head = async file => { const handle = await fs.open(file, 'r'); try { const bytes = Buffer.alloc(65536), { bytesRead } = await handle.read(bytes, 0, bytes.length, 0); return bytes.toString('utf8', 0, bytesRead); } finally { await handle.close(); } };
  async function one(rel, info, from = rel) {
    const file = D.at(found.active, from), place = P.placeOf(rel), name = rel.toLowerCase();
    if (locks.vault !== null && L.belongsToVault(rel)) {
      if (locks.vault && name === L.VAULT) { await put(rel, [Buffer.from(locks.vault)], info.mtimeMs); return; }
      if (!locks.vault) { await put(lockFolder + '/' + rel, /^config/.test(name) ? [switchOff(await fs.readFile(file))] : D.pieces(file), info.mtimeMs); return; }
    }
    if (locks.bots !== null && name === L.BOTS) { await put(locks.bots ? rel : lockFolder + '/' + rel, locks.bots ? [Buffer.from(locks.bots)] : D.pieces(file), info.mtimeMs); return; }
    if (/^config\.json(?:$|\.)/.test(name)) { const off = switchOff(await fs.readFile(file)); await put(rel, [locks.vault === false ? L.forgetVault(off) : off], info.mtimeMs); return; }
    // Copies that a crash or a repair left, and names in the program's own folders that it does not use (a copy that somebody
    // made by hand). Sealed ones are opened like any other: with the key gone nobody could later.
    // The note where a skill was copied from is sealed too, also in a folder that is no skill (any more).
    const remains = P.isRemains(rel);
    if ((remains || !place) && info.size && (key || remains) && (P.managed(rel) || /^skills\/[^/]+\/\.ruyi-import\.json$/i.test(rel))) {
      const start = await head(file), whole = !!F.sealedText(start), rows = /^\{"w":[23],"/m.test(start) || /\.ndjson/i.test(name);
      if (key && (whole && info.size <= WHOLE || rows)) try {
        if (whole) { const opened = F.openText(await fs.readFile(file, 'utf8'), key); if (!opened) fail('record_damaged'); await put(rel, watch(rel, [opened.bytes]), info.mtimeMs); report.records++; }
        else { const tally = fresh(); await put(rel, watch(rel, rowsOf(rel, D.pieces(file), () => true, tally)), info.mtimeMs); await count(rel, tally); if (!tally.rows) return; }
        report.renamed.push(rel); return;
      } catch (error) { if (!ours(error)) throw error; await fs.unlink(D.at(staging, rel)).catch(() => {}); forgetFile(rel); if (remains) { await aside(rel, file, 'remains'); gap(rel, 'remains'); } else await aside(rel, file, 'unreadable', error); return; }
      if (remains && (whole || rows && SEAL.test(start) || /tmp$|stage/i.test(rel))) { await aside(rel, file, 'remains'); if (whole || SEAL.test(start)) gap(rel, 'remains'); return; }
    }
    // A sealed whole record cannot be larger than WHOLE, so a larger file is plain.
    if (!place || !info.size || place.kind !== 'rows' && info.size > WHOLE) { await put(rel, watch(rel, D.pieces(file)), info.mtimeMs); return; }
    const tally = fresh(); let records = 0, wrong = false; const opened_ = row => { records++; if (!place.fits(row.identity)) wrong = true; };
    try {
      if (place.kind === 'rows') { await put(rel, watch(rel, rowsOf(rel, D.pieces(file), place.fits, tally)), info.mtimeMs); await count(rel, tally); return; }
      const bytes = await fs.readFile(file), zipped = bytes[0] === 0x1f && bytes[1] === 0x8b; let out = null;
      if (place.kind === 'text') { const opened = zipped ? null : F.openText(bytes.toString('utf8'), needKey(bytes)); if (opened) { opened_(opened); out = [opened.bytes]; } }
      else {
        let inner = bytes; if (!zipped) { const opened = F.openBinary(bytes.toString('utf8'), needKey(bytes)); if (!opened) fail('record_damaged'); opened_(opened); inner = opened.bytes; out = [inner]; }
        // An archived journal of an agent run: its rows can be sealed once more inside. Other archives are the user's files.
        if (place.kind === 'archive') { const plain = F.unzip(inner), rows = []; for await (const row of watch(rel, rowsOf(rel, [plain], (identity, n) => P.archiveRow(rel, identity, n), tally))) rows.push(row); const text = Buffer.concat(rows); if (!text.equals(plain)) out = [zlib.gzipSync(text)]; }
      }
      await put(rel, watch(rel, out || [bytes]), info.mtimeMs); report.records += records; if (wrong) gap(rel, 'place'); await count(rel, tally);
    } catch (error) {
      if (!ours(error)) throw error; await fs.unlink(D.at(staging, rel)).catch(() => {}); forgetFile(rel); await aside(rel, file, 'unreadable', error);
    }
  }
  let locks = { vault: null, bots: null }, lockFolder = L.FOLDER;
  const needKey = (bytes, row = false) => key || (row || F.sealedText(bytes.toString('utf8')) ? fail('key_missing') : { instanceId: '' });
  // Attachments: the catalog knows the original id and file name of every sealed folder.
  async function attachments(listing) {
    const used = new Set(), known = new Set();
    // One line for each attachment, not one for each of its parts.
    const wholeAside = async (dir, names, why, error) => { for (const name of names) await put(ASIDE + '/' + name, D.pieces(D.at(found.active, name))); (why === 'unreadable' ? report.unreadable : report.aside).push({ path: dir, reason: error ? String(error.code || error.message).replace('converter.', '') : why }); };
    for (const [catalog, scopeId, recordId, purpose_] of [['uploads/_catalog-attachments-v1.json', 'sessions', 'attachment-catalog', 'session'], ['uploads/_catalog-tool-images-v1.json', 'index-cache', 'tool-image-catalog', 'cache']]) {
      if (!listing.files.has(catalog)) continue;
      // 3.1 left these two lists, emptied, in data that it had made plain again. They need the old key and name nothing.
      if (!key && found.mode === 'plain' && ![...listing.files.keys()].some(name => /^uploads\/[a-f0-9]{32}\/[a-f0-9]{32}\//i.test(name))) { report.leftOut['old-key'] = (report.leftOut['old-key'] || 0) + 1; continue; }
      const file = D.at(found.active, catalog); let rows;
      try { const text = await fs.readFile(file, 'utf8'), opened = F.openText(text, needKey(Buffer.from(text))); if (!opened || opened.identity.scopeId !== scopeId || opened.identity.recordId !== recordId || opened.identity.purpose !== purpose_) fail('record_misplaced'); rows = JSON.parse(opened.bytes).rows; }
      catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await aside(catalog, file, 'unreadable', error); continue; }
      for (const row of rows) {
        check(); const dir = `uploads/${row.opaque}/${row.revision}`, mine = [...listing.files.keys()].filter(name => name.startsWith(dir + '/')); for (const name of mine) used.add(name); known.add(String(row.opaque).toLowerCase());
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
    // Sealed folders that no catalog names. The program enters an upload before it writes the first part and takes it out
    // after the last one is gone, so a folder with a list of its parts is a complete attachment whose entry was lost. Only an
    // older state of an attachment that is still listed is a normal remainder.
    const nameless = new Map(); for (const name of listing.files.keys()) { const hit = /^(uploads\/[a-f0-9]{32}\/[a-f0-9]{32})\//i.exec(name); if (hit && !used.has(name)) { used.add(name); if (!nameless.has(hit[1])) nameless.set(hit[1], []); nameless.get(hit[1]).push(name); } }
    for (const [dir, names] of nameless) { const whole = names.some(name => name.endsWith('/manifest.json')) && !known.has(dir.split('/')[1].toLowerCase()); await wholeAside(dir, names, whole ? 'unreadable' : 'never-finished', whole ? { code: 'catalog_lost' } : undefined); }
    return used;
  }

  // Earlier versions of skills. They can be in several places and forms at once, also half way through a job.
  const seen = new Map(), updates = new Map();      // updates: the number of an update -> which skill, and when
  const keep = async (stamp, id, files) => {
    if (!files.length) return; files.sort((a, b) => a.rel < b.rel ? -1 : 1);
    for (const row of files) if (row.rel.toLowerCase() === '.ruyi-import.json' && key) try { const opened = F.openText(row.bytes.toString('utf8'), key); if (opened) row.bytes = opened.bytes; } catch { /* stays as it was saved */ }
    const print = F.sha(JSON.stringify(files.map(row => [row.rel, F.sha(row.bytes)]))), name = stamp + '/' + id, known = seen.get(name.toLowerCase()) || []; if (known.includes(print)) return; known.push(print); seen.set(name.toLowerCase(), known);
    // The program looks at every folder <time>/<skill> when it starts and refuses a name that is no skill. It passes over a time
    // that is none, so another version of the same time and skill gets its number there.
    const dir = 'migrations/skill-backups/' + stamp + (known.length > 1 ? '~' + known.length : '') + '/' + id; for (const row of files) if (safe(row.rel)) await put(dir + '/' + row.rel, [row.bytes]); report.skillVersions++;
  };
  async function skillVersions() {
    const roots = [...new Set([path.join(found.active, 'migrations', 'skill-backups'), path.join(found.start, 'migrations', 'skill-backups'), ...found.generations.map(root => path.join(root, 'migrations', 'skill-backups')), path.join(found.control, 'skill-backups')].map(root => path.resolve(root)))];
    for (const named of roots) {
      const { root, away } = await D.reach(named); if (away) lost(named, 'link_away'); if (!root) continue; const listing = await listed(root), folders = new Map();
      for (const rel of listing.files.keys()) { const cut = rel.lastIndexOf('/'), dir = rel.slice(0, Math.max(0, cut)); if (!folders.has(dir)) folders.set(dir, []); folders.get(dir).push(rel); }
      const boxes = [...folders.keys()].filter(dir => folders.get(dir).some(rel => /(?:^|\/)(?:archive|history)$/.test(rel))), inBox = new Set();
      for (const dir of boxes) for (const rel of folders.get(dir)) {
        if (!/(?:^|\/)(?:archive|history)$/.test(rel)) continue; const text = await fs.readFile(D.at(root, rel), 'utf8'), sealed = F.sealedText(text); if (!sealed && !text.startsWith('{"schema":1,"type":"terminal-skill-backup-history"')) continue; inBox.add(dir);
        try {
          let identity = null, snapshot;
          if (sealed) { const box = rel.endsWith('archive') ? F.openBinary(text, needKey(Buffer.from(text))) : F.openText(text, needKey(Buffer.from(text))); identity = box.identity; snapshot = JSON.parse(rel.endsWith('archive') ? F.unzip(box.bytes) : box.bytes); } else snapshot = JSON.parse(text);
          const parts = dir.split('/'), stamp = snapshot.stamp || /^skill-backup(?:s|-history):([0-9TZ-]+)$/.exec(identity?.scopeId || '')?.[1], folded = /^skill-backup:([a-z0-9_-]{1,64}):/i.exec(identity?.recordId || '')?.[1];
          const id = snapshot.id || (parts.at(-1).toLowerCase() === folded ? parts.at(-1) : folded); if (!/^[0-9TZ-]+$/.test(stamp || '') || !/^[A-Za-z0-9_-]{1,64}$/.test(id || '')) fail('record_misplaced');
          const files = F.skillFiles(snapshot.snapshot || snapshot); updates.set(String((snapshot.snapshot || snapshot).revision || '').toLowerCase(), { stamp, id, files: new Map(files.filter(row => !isNote(row.rel)).map(row => [row.rel, F.sha(row.bytes)])) }); await keep(stamp, id, files); report.records += sealed ? 1 : 0;
        } catch (error) { if (!String(error.code || '').startsWith('converter.')) throw error; await aside('skill-versions/' + rel, D.at(root, rel), 'unreadable', error); }
      }
      // Plain copies <stamp>/<id>/…, not the emptied originals next to a sealed archive.
      const plain = new Map();
      for (const rel of listing.files.keys()) { const hit = /^(?:objects-v1\/)?([0-9TZ-]+(?:~\d+)?)\/([A-Za-z0-9_-]{1,64})\/(.+)$/.exec(rel); if (!hit || inBox.has(rel.slice(0, rel.length - hit[3].length - 1))) continue; const name = hit[1] + '/' + hit[2]; if (!plain.has(name)) plain.set(name, []); plain.get(name).push([hit[3], rel]); }
      for (const [name, rows] of plain) { check(); const files = []; for (const [rel, from] of rows) files.push({ rel, bytes: await fs.readFile(D.at(root, from)) }); await keep(...name.replace(/~\d+(?=\/)/, '').split('/'), files); }
    }
  }
  // A copy, an update or an undo of a skill works in folders of its own: .ruyi-copy-… is the new one in the making, .ruyi-retired-…
  // the former one, put aside until the new one has its place. If it was interrupted, the program finishes it at its next start,
  // with a list that is not taken along. So it is done here, by the same rules, and nobody has to know these names later.
  const HALF = /^skills\/(\.ruyi-(?:retired-([a-f0-9]{64})|copy-[^/]+))\//i, isNote = rel => rel.toLowerCase() === '.ruyi-import.json', halfPlaces = new Map();
  async function interruptedUpdates(main, tick) {
    const folders = new Map(); for (const [rel, info] of main.files) { const hit = HALF.exec(rel); if (!hit) continue; if (!folders.has(hit[1])) folders.set(hit[1], { number: hit[2]?.toLowerCase(), rows: [] }); folders.get(hit[1]).rows.push([rel, rel.slice(hit[0].length), info]); }
    const present = new Set(); for (const rel of [...main.files.keys(), ...main.links.map(link => link.path + '/')]) if (!HALF.test(rel)) { const hit = /^skills\/([^/]+)\//i.exec(rel); if (hit) present.add(hit[1].toLowerCase()); }
    const bring = async (id, rows, from) => { for (const [rel, name, info] of rows) { check(); await one('skills/' + id + '/' + name, info, rel); } present.add(id.toLowerCase()); halfPlaces.set(from, 'skills/' + id); report.revived.push(id); };
    for (const [folder, { number, rows }] of folders) {
      const place = 'skills/' + folder; for (const [, , info] of rows) tick(info);
      if (!number) {
        // An undo puts the earlier version together before it exchanges the two; between the two renames the skill is missing.
        const built = new Map(); if (/^\.ruyi-copy-restore-/i.test(folder)) for (const [rel, name, info] of rows) { const hit = /^rebuilt\/([A-Za-z0-9_-]{1,64})\/(.+)$/i.exec(name); if (!hit) continue; if (!built.has(hit[1])) built.set(hit[1], []); built.get(hit[1]).push([rel, hit[2], info]); }
        for (const [id, files] of built) if (!present.has(id.toLowerCase())) await bring(id, files, place + '/rebuilt/' + id);
        report.aside.push({ path: place, reason: 'never-finished' }); continue;
      }
      const update = updates.get(number);
      if (!update) { for (const [rel, , info] of rows) { check(); await one(rel, info); } halfPlaces.set(place, place); gap(place, 'skill_half'); continue; }
      const files = []; for (const [rel, name] of rows) { check(); files.push({ rel: name, bytes: await fs.readFile(D.at(found.active, rel)) }); }
      // The program removes this folder when the new version is in its place. If it began with that, parts are missing here that
      // the saved version has: then the update was finished, and nothing in this folder is needed.
      const own = files.filter(row => !isNote(row.rel)), saved = own.every(row => update.files.get(row.rel) === F.sha(row.bytes)), begun = saved && own.length < update.files.size;
      if (present.has(update.id.toLowerCase())) { if (!saved) await keep(update.stamp, update.id, files); } else if (!begun) await bring(update.id, rows, place);
    }
  }
  const safe = rel => typeof rel === 'string' && rel && !/[\x00-\x1f<>:"|?*\\]/.test(rel) && rel.split('/').every(part => part && part !== '.' && part !== '..');

  // ── the steps ────────────────────────────────────────────────────────────────────────────────────────────────────
  if (D.contains(found.start, target) || D.contains(target, found.start)) fail('target_in_source', { path: target });
  const skip = rel => { const why = P.leaveOut(rel); if (why) report.leftOut[why] = (report.leftOut[why] || 0) + 1; return !!why; };
  onProgress({ phase: 'listing' });
  // Behind a link there can be sealed records, too. In the new folder nobody has the key any more, so they are opened here.
  const sealedPlace = rel => P.managed(rel + '/') || /^(?:uploads|skills)(?:\/|$)/i.test(rel), sealedNote = async file => !!F.sealedText(await fs.readFile(file, 'utf8').catch(() => ''));
  const follow = async (rel, dir) => { if (!key || !sealedPlace(rel)) return false; if (!/^skills/i.test(rel)) return true;
    // A linked skill stays linked, unless the note where it was imported from is sealed.
    if (await sealedNote(path.join(dir, '.ruyi-import.json'))) return true; for (const name of rel.includes('/') ? [] : await fs.readdir(dir)) if (await sealedNote(path.join(dir, name, '.ruyi-import.json'))) return true; return false; };
  const main = await listed(found.active, { skip, follow }), total = [...main.files.values()].reduce((sum, row) => sum + row.size, 0);
  const worksRoots = []; for (const named of [...new Set([worksFrom, ...extra.map(root => root + '-components')])]) {
    const { root, away } = named ? await D.reach(named) : {}; if (away) lost(named, 'works_away'); else if (!root && named && named === worksFrom) report.noWorks = named;
    if (root && !D.same(root, works) && !worksRoots.some(row => D.same(row.root, root))) worksRoots.push({ root, value: await listed(root, { skip: rel => rel === MARK }), own: named === worksFrom });
  }
  // The data can already have such a folder, from an earlier computer.
  let lockedIn = L.FOLDER; for (let n = 2; [...main.files.keys()].some(rel => rel.toLowerCase().startsWith(lockedIn + '/')); n++) lockedIn = L.FOLDER + '-' + n;
  const worksBytes = worksRoots.reduce((sum, { value }) => sum + [...value.files.values()].reduce((all, row) => all + row.size, 0), 0), free = await D.freeBytes(target);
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
    await D.each(main.files, 6, async ([rel, info]) => { check(); if (HALF.test(rel)) return; if (!/^uploads\/_catalog-/i.test(rel) && !sealedUploads.has(rel)) await one(rel, info); tick(info); });
    const worksExpect = [], put2 = async (rel, from, mtimeMs) => worksExpect.push([rel, await D.writeNew(D.at(worksStaging, rel), D.pieces(from), mtimeMs)]);
    const data = names(taken), art = names(), own = worksRoots.find(row => row.own);
    if (own) for (const [rel, info] of own.value.files) { check(); art.add(rel); await put2(rel, D.at(own.root, rel), info.mtimeMs); tick(info); }
    // Kept in the start folder when an older version switched generations, or left behind by an earlier restore.
    const older = [], again = []; for (const start of [...(D.same(found.start, found.active) ? [] : [found.start]), ...found.generations.filter(root => !D.same(root, found.active)), ...extra]) for (const place of ['hyperlink', 'agent-worktrees']) {
      const named = path.join(start, place), { root, away } = await D.reach(named); if (away) lost(named, 'link_away'); if (!root) continue; const inside = await listed(root);
      for (const [rel, info] of inside.files) older.push([place + '/' + rel, D.at(root, rel), info]); for (const link of inside.links) again.push({ rel: place + '/' + link.path, from: D.at(root, link.path), into: staging, space: data }); for (const rel of inside.odd) lost(place + '/' + rel, 'name_invalid');
    }

    // Links to other folders (a skill, a folder on another disk) are made again at the end. One into the data itself then
    // points to its new place. The former folder can be removed later, so what a link needs from it is copied; so is a linked
    // folder in whose place older files are taken along, or one would hide the other.
    const moved = [[found.active, target, staging, rel => !P.leaveOut(rel)], [found.start, target, staging], ...(own ? [[own.root, works, worksStaging, () => true]] : [])];
    const lead = async file => {      // away: it leads nowhere now; to: where the new one leads; copy: what has to be copied instead
      const literal = path.resolve(path.dirname(file), await fs.readlink(file).catch(() => '.')), real = await fs.realpath(file).catch(() => null), ways = [literal, real].filter(Boolean);
      for (const way of ways) { const from = moved.find(([old]) => D.contains(old, way)); if (!from) continue; const rel = path.relative(from[0], way), to = path.join(from[1], rel); if (!real) return { away: true, to }; return from[3]?.(rel.replace(/\\/g, '/')) || await D.exists(path.join(from[2], rel)) ? { to } : { copy: real }; }
      return real ? { to: real } : { away: true, to: literal };
    };
    const covers = rel => { const low = rel.toLowerCase(); return older.some(([other]) => { const name = other.toLowerCase(); return name.startsWith(low + '/') || low.startsWith(name + '/'); }); };
    for (const [root, links, space, into, write] of [[found.active, main.links, data, staging, async (rel, from, time) => note(rel, await D.writeNew(D.at(staging, rel), D.pieces(from), time))], ...(own ? [[own.root, own.value.links, art, worksStaging, put2]] : [])]) for (const link of links) {
      check(); const from = D.at(root, link.path), way = await lead(from), real = way.copy || into === staging && !way.away && covers(link.path) && await fs.realpath(from); if (!real) { again.push({ rel: link.path, from, into, space, current: true }); space.add(link.path); continue; }
      const inside = link.file ? null : await listed(real, { skip: rel => rel === MARK }), files = link.file ? [[link.path, real, await fs.stat(real)]] : [...inside.files].map(([rel, info]) => [link.path + '/' + rel, D.at(real, rel), info]);
      const size = files.reduce((sum, [, , info]) => sum + info.size, 0), left = await D.freeBytes(target); if (left !== null && left < size * 1.02 + 64 * 1024 * 1024) fail('disk_space', { required: size, available: left });
      for (const [rel, file, info] of files) { check(); space.add(rel); await write(rel, file, info.mtimeMs); }
      if (inside) { for (const dir of ['', ...inside.empty]) await fs.mkdir(D.at(into, dir ? link.path + '/' + dir : link.path), { recursive: true }); for (const more of inside.links) again.push({ rel: link.path + '/' + more.path, from: D.at(real, more.path), into, space, current: true }); for (const rel of inside.odd) lost(link.path + '/' + rel, 'name_invalid'); }
      report.links.push({ path: link.path, target: real, kept: true, copied: true });
    }
    for (const row of main.followed) report.links.push({ ...row, kept: true, copied: true });
    for (const [rel, from, info] of older) { check(); if (!data.free(rel)) continue; data.add(rel); note(rel, await D.writeNew(D.at(staging, rel), D.pieces(from), info.mtimeMs)); }
    for (const { root, value, own: mine } of worksRoots) if (!mine) for (const [rel, info] of value.files) { check(); if (!art.free(rel)) continue; art.add(rel); await put2(rel, D.at(root, rel), info.mtimeMs); tick(info); }
    await skillVersions(); await interruptedUpdates(main, tick);
    for (const dir of main.empty) { const half = HALF.test(dir + '/') ? [...halfPlaces].find(([from]) => (dir + '/').startsWith(from + '/')) : ['', '']; if (half) await fs.mkdir(D.at(staging, half[1] + dir.slice(half[0].length)), { recursive: true }); }
    for (const rel of main.odd) lost(rel, 'name_invalid'); for (const { value } of worksRoots) for (const rel of value.odd) lost('components/' + rel, 'name_invalid');
    for (const { rel, from, into, space, current } of again) {
      if (!current) { if (!space.free(rel)) continue; space.add(rel); } const file = D.at(into, rel), way = await lead(from), name = (into === worksStaging ? 'components/' : '') + rel; let kept = false;
      if (way.to && !await D.exists(file)) try { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.symlink(way.to, file, (await fs.stat(from).catch(() => null))?.isFile() ? 'file' : 'junction'); kept = true; } catch { /* a link to a file needs a right that not everybody has */ }
      // Sealed records can lie on a disk that is away, and the only key stays in the former folder.
      if (way.away && into === staging && key && sealedPlace(rel)) lost(name, 'link_away'); else if (way.away) gap(name, 'link_away'); else if (!kept) gap(name, 'link_lost');
      report.links.push({ path: name, target: way.to || way.copy, kept });
    }
    if (report.unreadable.length && !acceptUnreadable) fail('unreadable', { count: report.unreadable.length, files: report.unreadable.slice(0, 20) });
    report.purpose = purpose; report.complete = !report.unreadable.length && !report.gaps.length && !report.locked.length;

    onProgress({ phase: 'checking', files: 0, bytes: 0, totalFiles: expect.length + worksExpect.length }); let checked = 0;
    for (const [root, rows] of [[staging, expect], [worksStaging, worksExpect]]) await D.each(rows, 8, async ([rel, row]) => { check(); const got = await D.hashFile(D.at(root, rel)); if (got.size !== row.size || got.sha256 !== row.sha256) fail('written_differs', { path: rel }); onProgress({ phase: 'checking', files: ++checked, totalFiles: expect.length + worksExpect.length }); });
    // Started from the settings page, the paused program still writes its own log, and it may make its list of chats anew when
    // somebody looks at them. That list is only made from the chats: the copy goes without it then. Nothing else may have moved.
    const INDEX = 'sessions/index.json', isLog = rel => /^logs\/[^/]+\.ndjson$|^sessions\/index\.json(?:\.\d+\.[a-f0-9]{8}\.tmp)?$/i.test(rel); let listMoved = false;
    for (const { root, options, value } of sources) { const now = (await D.list(root, options)).files; for (const rel of now.keys()) if (!value.files.has(rel) && !isLog(rel)) fail('source_changed', { path: rel }); for (const [rel, row] of value.files) if (now.get(rel)?.id !== row.id) { if (!isLog(rel)) fail('source_changed', { path: rel }); if (root === found.active && rel === INDEX) listMoved = true; } }
    if (listMoved) { await fs.rm(D.at(staging, INDEX), { force: true }); forgetFile(INDEX); }
    // Chats name pictures by their full path; the program looks below the present folder when the old one is meant.
    let former = null; try { former = JSON.parse(await fs.readFile(path.join(staging, 'data-origin-v1.json'), 'utf8')); } catch { /* none, or damaged: the list starts anew */ }
    const texts = rows => (Array.isArray(rows) ? rows : []).filter(row => typeof row === 'string' && row), origin = [...new Set([...texts(former?.roots), ...(found.package ? [] : [...texts(spelled), found.start, found.active]), ...extra])].slice(-60);
    const formerWorks = [...new Set([...texts(former?.works), ...(worksFrom ? [worksFrom] : []), ...worksRoots.map(row => row.root)])].slice(-60);
    await fs.rm(path.join(staging, 'data-origin-v1.json'), { force: true }); await D.writeNew(path.join(staging, 'data-origin-v1.json'), [Buffer.from(JSON.stringify({ schema: 1, roots: origin, works: formerWorks }))]);
    // A work copy of a helper that is not whole must not be merged: what is missing would be deleted in the project (12b).
    // A missing link does not: the merge refuses links by itself.
    for (const id of new Set([...report.unreadable, ...report.gaps].filter(row => !/^link_/.test(row.reason || row.kind)).map(row => /^agent-worktrees\/([^/]+?)(?:\.json|\.incomplete)?(?:\/|$)/i.exec(row.path)?.[1]).filter(Boolean))) {
      const dir = path.join(staging, 'agent-worktrees', id); if (await fs.stat(dir).then(stat => stat.isDirectory(), () => false)) await fs.writeFile(dir + '.incomplete', '');
    }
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
// The words for the report and the command line. The settings page has its own (dataBackup.gap.*).
const WHY = { skill_half: '更新到一半的技能，不知道它原来的名字；内容还在这个文件夹里', 'cut-row': '最后一行没写完，已经另放', 'last-row': '最后一行没有换行，程序不读它；内容已经另放', rows: '缺了几行，或者顺序被改过', place: '能解开，但内容登记的是另一个位置，请核对', 'never-finished': '上传没有完成', remains: '崩溃或修复时留下的副本，解不开', record_not_opened: '解不开（内容损坏）', record_damaged: '内容损坏', record_incomplete: '内容不完整', key_other: '属于另一个密钥', record_misplaced: '位置不对', still_sealed: '里面还有解不开的加密内容', catalog_lost: '附件目录里没有它，不知道原来的文件名', name_invalid: '文件名不是有效的文字，打不开；请先给它改名', link_away: '链接指向的文件夹现在打不开，可能是磁盘没有接上', link_lost: '链接建不起来，请自己重建', works_away: '作品文件夹在一个现在打不开的位置，可能是磁盘没有接上' };
const LIMITS = '有两种情况看不出来：聊天或日志末尾整行被删掉，以及某条记录被换成它自己更早的样子。';
function describe(report, found) {
  const why = row => `  ${row.path}（${WHY[row.reason || row.kind] || row.reason || row.kind}）`, block = (title, rows) => { if (rows.length) lines.push('', title, ...rows); };
  const lines = ['如意工作台 · ' + (report.complete ? '加密数据已转成普通数据' : '转换做完了，但有缺口'), '', (found.package ? '来自恢复包：' + found.package : '原来的文件夹（没有改动）：' + found.start), `文件 ${report.files} 个，解开的记录 ${report.records} 条、日志行 ${report.rows} 行、附件 ${report.attachments} 个、技能旧版本 ${report.skillVersions} 份。`, '每个文件写完后都重新读出来核对过。搜索索引和网页缓存没有带过来，程序会重新生成。', LIMITS];
  if (!report.complete) lines.push('有缺口的时候，请留着原来的文件夹：没能带过来的内容和唯一的密钥都在那里。');
  // The old backup forgot them (finding BS-01 of the 3.1 to 3.5 plan); they can still lie in the folder it was made from.
  if (found.package) lines.push('旧的恢复包里没有这几样：HyperLink 记录、代理的工作副本、组件做出的作品。原来的数据文件夹还在的话，请直接转换那个文件夹。');
  else if (report.noWorks) lines.push(`旁边没有组件作品的文件夹（${report.noWorks}）。用过配音这类组件的话，请确认它没有放在别处。`);
  if (found.unfinished) lines.push(`原数据里有一个没做完的维护作业（${found.unfinished.operation || '未知'}，${found.unfinished.phase || '未知'}）。转换以有效的那一份数据为准，不受它影响。`);
  if (report.revived.length) lines.push('', `这些技能更新到一半时中断了，已经恢复成中断以前的样子：${report.revived.join('、')}。需要的话请再更新一次。`);
  block(`下面 ${report.unreadable.length} 项没能带过来，能复制的原件在 ${ASIDE} 文件夹：`, report.unreadable.map(why)); block(`下面 ${report.gaps.length} 项不完整：`, report.gaps.map(why));
  block('下面是本来就没有做完的内容，不影响使用：', report.aside.filter(row => row.reason === 'never-finished').map(why)); block('下面这些文件的名字不是程序用的，加密内容已经解开：', report.renamed.map(rel => '  ' + rel));
  block('下面是指向别处的链接，已经照样建好，指向的内容没有复制：', report.links.filter(row => row.kept && !row.copied).map(row => `  ${row.path} → ${row.target}`));
  block('下面的链接指向以后会删除、或带有加密内容的文件夹，所以把里面的内容复制了过来：', report.links.filter(row => row.copied).map(row => `  ${row.path} ← ${row.target}`));
  if (report.locked.length) lines.push('', `${report.locked.map(name => name === 'vault' ? '保存的模型密钥' : '机器人的密钥').join('和')}锁在原来的 Windows 账户，这里打不开，已经放到 ${report.lockedIn} 文件夹。请在如意里重新填写。`);
  if (report.relocked.length) lines.push('', '恢复包里带着模型密钥或机器人密钥的钥匙，已经改锁到当前的 Windows 账户，可以直接用。');
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
module.exports = { convert, alive, WHY, LIMITS, ASIDE, REPORT, MARK };
