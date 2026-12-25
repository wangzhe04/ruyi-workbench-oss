// A look at a data folder before anything opens it. Reads only, creates nothing.
// The withdrawn encryption of the 3.1 previews saved some data in a form that this program no longer opens. The start then
// stops before the first write and names the converter (13bs). The backup and the settings page ask the same questions.
const DataSigns = ((io, p) => {
  const ID = /^[a-f0-9]{48}$/, LIST = '.work-data/active-v1.json', KEY = 'work-data-key-v1.json';
  const at = (root, rel) => p.join(root, ...rel.split('/'));
  const missing = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Windows refuses for a moment while another program (virus scanner, indexer, our own writer) has the file open.
  const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'EMFILE', 'ENFILE']);
  async function patiently(work, tries = 8) {
    for (let attempt = 0; ; attempt++) { try { return await work(); } catch (error) { if (!BUSY.has(error?.code) || attempt >= tries) throw error; await pause(20 + attempt * 40); } }
  }
  const text = async (file, tries) => { try { return (await patiently(() => io.readFile(file, 'utf8'), tries)).replace(/^\uFEFF/, ''); } catch (error) { if (missing(error)) return null; throw error; } };

  // ── what a sealed record looks like ────────────────────────────────────────────────────────────────────────────
  // Only folders that the program itself writes can hold sealed records. A user's file that looks like one is not touched.
  const MANAGED = /^(?:sessions|checkpoints|missions|memory|steward|scheduler|external-bots|agent-workflows|playbooks|agent-runs|migrations|logs|media-derived-v1)\/|^uploads\/_catalog-|^skills\/[^/]+\/\.ruyi-import\.json$|^(?:engine-transcripts|voice-lexicon)\.json$/i;
  const SEALED = /^\s*\{\s*(?:"workData"\s*:\s*[23]\b|"w"\s*:\s*[23]\s*,\s*")/, ROW = /\n\{"w":[23],"/, ROWS = /\.ndjson(?:\.prevbody)?$/i;
  // `body` is a file's content (latin1 is enough). Rows can be mixed, so every row start is looked at.
  const managed = rel => MANAGED.test(rel), looksSealed = (rel, body) => managed(rel) && (SEALED.test(body.slice(0, 400)) || ROWS.test(rel) && ROW.test(body));
  // The two lists of sealed attachments. Leaving encryption (3.1) left them as they were when they named none any more. In data
  // with a plain list they are no sign of sealed data: plain data needs nothing from them, and what they named is gone.
  const SPENT_LISTS = /^uploads\/_catalog-(?:attachments|tool-images)-v1\.json$/i;

  // ── at the start ───────────────────────────────────────────────────────────────────────────────────────────────
  // The list that names the folder with the present data. null: there is none, the data lies in `start` itself. undefined:
  // there is one that cannot be followed. Older data can lie around it, so the start must not fall back to that.
  async function pointer(start, tries) {
    const file = at(start, LIST); let stat; try { stat = await patiently(() => io.lstat(file), tries); } catch (error) { if (missing(error)) return null; throw error; }
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4096) return undefined;
    const body = await text(file, tries); let value; try { value = JSON.parse(body); } catch { return undefined; }
    if (!ID.test(value?.id || '') || !['plain', 'encrypted'].includes(value.mode) || value.activeRoot !== 'generations/' + value.id) return undefined;
    const root = at(start, '.work-data/generations/' + value.id), there = await patiently(() => io.lstat(root), tries).catch(error => { if (missing(error)) return null; throw error; });
    return there?.isDirectory() && !there.isSymbolicLink() ? { mode: value.mode, root } : undefined;
  }
  // `whole` false: the first and the last 4 KB. true: every byte, because sealed and plain rows can be mixed.
  // A record that cannot be opened now says nothing: one chat that is blocked for ever must not stop every start. Encrypted data has
  // other signs, and a sealed record that is met later is refused where it is read.
  async function sealed(root, rel, whole) {
    let handle; try { handle = await patiently(() => io.open(at(root, rel), 'r'), 2); } catch { return false; }
    try {
      const size = Number((await handle.stat()).size), piece = Buffer.allocUnsafe(whole ? 1 << 18 : 4096), take = async where => piece.toString('latin1', 0, (await handle.read(piece, 0, piece.length, where)).bytesRead);
      const head = await take(0); if (looksSealed(rel, head)) return true; if (!ROWS.test(rel) || size <= piece.length) return false;
      if (!whole) return ROW.test(await take(Math.max(piece.length, size - piece.length)));
      for (let where = piece.length - 16; where < size; where += piece.length - 16) if (ROW.test(await take(where))) return true;
      return false;
    } catch { return false; } finally { await handle.close(); }
  }
  const TOPS = /^(?:sessions|checkpoints|missions|memory|steward|scheduler|external-bots|agent-workflows|playbooks|agent-runs|migrations|logs|media-derived-v1|uploads|skills)$/i;
  // The name of a file with sealed records, or null. Without `whole` 16 files of each of 8 places are enough: whoever had
  // the encryption on has sealed records nearly everywhere.
  async function marks(root, whole) {
    const names = [], walk = async (rel, deep) => {
      let entries; try { entries = await patiently(() => io.readdir(at(root, rel || '.'), { withFileTypes: true }), 2); } catch { return; }
      const files = entries.filter(entry => entry.isFile()).map(entry => rel ? rel + '/' + entry.name : entry.name).filter(name => managed(name) && !SPENT_LISTS.test(name));
      names.push(...(whole || files.length <= 16 ? files : [...files.slice(0, 4), ...files.slice(-12)]));
      if (deep) for (const entry of entries) if (entry.isDirectory() && (rel || TOPS.test(entry.name))) await walk(rel ? rel + '/' + entry.name : entry.name, true);
    };
    if (whole) await walk('', true); else for (const rel of ['', 'sessions', 'memory/global', 'steward', 'scheduler', 'missions', 'uploads', 'logs']) await walk(rel, false);
    let hit = null; const next = names.values();
    await Promise.all(Array.from({ length: 16 }, async () => { for (const name of next) { if (hit) return; if (await sealed(root, name, whole)) hit = hit || name; } }));
    return hit;
  }
  // { stop: '' | 'encrypted' | 'damaged', root, sign, file }. `root` is where the data is, also plain data that 3.1 left in a generation.
  // The list and the key file are waited for up to 12 s (24 tries), then the look fails: only data that was encrypted once has them.
  async function look(start, tries = 24) {
    const found = await pointer(start, tries), stop = (kind, sign, file, root = start) => ({ stop: kind, root, sign, file });
    if (found === undefined) return stop('damaged', 'list', LIST);
    if (found) return found.mode === 'encrypted' ? stop('encrypted', 'list', LIST, found.root) : { stop: '', root: found.root, sign: '', file: '' };
    // Without a list the switch counts, unless nothing else is there: then it was left behind (a restore by 3.2 kept it), and the
    // converter would find nothing to open either. It is searched in the text: half a file still shows it. The previous settings
    // are asked when the present ones are gone or cannot be read, as the program does.
    // A key alone is no reason to stop: it stays behind when the encryption is switched off. But then every file is looked at.
    const file = await text(at(start, KEY), tries), key = file !== null && !/"instanceId"\s*:\s*""/.test(file); let on = '';
    for (const name of ['config.json', 'config.json.prev']) {
      // Without a key file settings that nobody can read are no reason to stop: the sealed records tell, and the program has its own
      // way to start without settings (01-config readConfig). Most users never had the encryption; a virus scanner must not lock them out.
      let body; try { body = await text(at(start, name), key ? tries : 8); } catch (error) { if (key) throw error; continue; }
      if (body === null) continue; if (/"workDataEncryptionV1"\s*:\s*true/.test(body)) { on = name; break; }
      try { if (JSON.parse(body)) break; } catch { /* damaged */ }
    }
    if (on && key) return stop('encrypted', 'switch', on);
    const hit = await marks(start, key || Boolean(on));
    return hit ? stop('encrypted', 'record', hit) : { stop: '', root: start, sign: '', file: '' };
  }

  // Without a list the data lies in `start` itself, and what lies below .work-data/generations is no reason to stop: a job of 3.1 that was cut off
  // leaves such a folder, too. But if only the list got lost, the present data is in there. The names of the encrypted ones, for the log.
  async function unnamed(start) {
    const dir = at(start, '.work-data/generations'), names = [];
    let entries; try { entries = await io.readdir(dir, { withFileTypes: true }); } catch { return names; }
    if (await exists(at(start, LIST))) return names;
    for (const entry of entries) if (entry.isDirectory() && ID.test(entry.name)) {
      const root = p.join(dir, entry.name), config = await text(p.join(root, 'config.json')).catch(() => '');
      if (/"workDataEncryptionV1"\s*:\s*true/.test(config || '') || await marks(root, false)) names.push(entry.name);
    }
    return names;
  }

  // ── for the backup and the settings page ───────────────────────────────────────────────────────────────────────
  // `written`: records are written sealed. `leftovers`: it was encrypted once; there may be sealed records or only an unused key file.
  const exists = file => patiently(() => io.lstat(file)).then(() => true, error => { if (missing(error)) return false; throw error; });
  async function encryptionSigns(start) {
    const readJson = async file => { try { return JSON.parse((await io.readFile(file, 'utf8')).replace(/^\uFEFF/, '')); } catch (error) { return missing(error) ? null : undefined; } };
    const list = await readJson(at(start, LIST)), id = ID.test(list?.id || '') ? list.id : null;
    const active = id ? at(start, '.work-data/generations/' + id) : start, config = await readJson(p.join(active, 'config.json'));
    const signs = { manifest: list?.mode === 'encrypted', config: config?.workDataEncryptionV1 === true, keyFile: await exists(p.join(active, KEY)) || await exists(p.join(start, KEY)), marker: false };
    // A look at the newest records of each place is enough to know; the converter reads everything.
    for (const place of ['sessions', 'memory/global', 'steward', 'scheduler', 'missions', 'uploads', 'agent-runs', 'logs', '']) {
      if (signs.marker) break;
      let names; try { names = (await io.readdir(at(active, place || '.'), { withFileTypes: true })).filter(entry => entry.isFile()).map(entry => entry.name); } catch { continue; }
      for (const name of names.slice(-60)) {
        const rel = place ? place + '/' + name : name; if (!managed(rel) || list?.mode === 'plain' && SPENT_LISTS.test(rel)) continue;
        let handle; try { handle = await io.open(at(active, rel), 'r'); const bytes = Buffer.alloc(65536), { bytesRead } = await handle.read(bytes, 0, bytes.length, 0); if (looksSealed(rel, bytes.toString('latin1', 0, bytesRead))) { signs.marker = true; break; } }
        catch { /* not readable now: the other signs and the converter decide */ } finally { await handle?.close(); }
      }
    }
    const written = list ? signs.manifest : signs.config, unfinished = await exists(at(start, '.work-data/maintenance-v1.json'));
    return { signs, written, leftovers: !written && (signs.keyFile || signs.marker), pointerDamaged: list === undefined || !!list && !id, unfinished, active, generation: id };
  }
  return Object.freeze({ look, unnamed, encryptionSigns, managed, looksSealed, SPENT_LISTS, missing, patiently, BUSY });
})(require('node:fs/promises'), require('node:path'));
