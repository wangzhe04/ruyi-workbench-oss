// A look at a data folder: does it hold data that the withdrawn encryption of the 3.1 previews saved? Reads only, creates nothing.
// The backup and the settings page ask here.
const DataSigns = ((io, p) => {
  const at = (root, rel) => p.join(root, ...rel.split('/'));
  const missing = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Windows refuses for a moment while another program (virus scanner, indexer, our own writer) has the file open.
  const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'EMFILE', 'ENFILE']);
  async function patiently(work, tries = 8) {
    for (let attempt = 0; ; attempt++) { try { return await work(); } catch (error) { if (!BUSY.has(error?.code) || attempt >= tries) throw error; await pause(20 + attempt * 40); } }
  }
  const exists = async file => { try { return await io.lstat(file, { bigint: true }); } catch (error) { if (missing(error)) return null; throw error; } };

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
  return Object.freeze({ encryptionSigns, managed, looksSealed, SPENT_LISTS, missing, patiently, BUSY });
})(require('node:fs/promises'), require('node:path'));
