'use strict';
// Looks at a data folder: is it (or was it) encrypted, which part counts, is a job unfinished, does a key fit.
const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const F = require('./formats.cjs'), D = require('./disk.cjs'), { fail } = F;
const ID = /^[a-f0-9]{48}$/;
const readJson = async file => { let text; try { text = await fs.readFile(file, 'utf8'); } catch (error) { if (D.missing(error)) return null; throw error; } try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return undefined; } };

// The active manifest is written in one step. Before that the old generation counts, afterwards the new one, in every
// phase of a job that was interrupted. A damaged manifest is not guessed at.
async function look(start) {
  // The program keeps its data behind a link, too (another disk). A link that leads nowhere names where it should lead.
  const found = await D.reach(start); if (!found.root) fail('folder_missing', { path: found.away ? path.resolve(path.dirname(start), await fs.readlink(start)) : start });
  start = found.root; const control = path.join(start, '.work-data'), pointer = await readJson(path.join(control, 'active-v1.json'));
  if (pointer === undefined || pointer && (!ID.test(pointer.id || '') || !['plain', 'encrypted'].includes(pointer.mode))) fail('manifest_damaged', { path: path.join(control, 'active-v1.json') });
  const active = pointer ? path.join(control, 'generations', pointer.id) : start; if (!await D.isDirectory(active)) fail('generation_missing', { path: active });
  const config = await readJson(path.join(active, 'config.json')), job = await readJson(path.join(control, 'maintenance-v1.json')), names = await fs.readdir(control).catch(() => []);
  const generations = (await fs.readdir(path.join(control, 'generations')).catch(() => [])).filter(name => ID.test(name)).map(name => path.join(control, 'generations', name));
  const unfinished = job === null ? names.some(name => name.startsWith('.maintenance-v1.stage-')) ? { operation: '', phase: 'prepared' } : null : { operation: String(job?.operation || ''), phase: String(job?.phase || '') };
  const signs = { manifest: pointer?.mode === 'encrypted', config: config?.workDataEncryptionV1 === true, keyFile: !!await D.exists(path.join(active, 'work-data-key-v1.json')), marker: false };
  return { start, active, control, generation: pointer?.id || null, mode: pointer ? pointer.mode : signs.config ? 'encrypted' : 'plain', signs, unfinished, generations };
}
// Sealed records name the key they need. A few of them prove that a key is the right one.
async function samples(found, limit = 24) {
  const rows = [];
  for (const place of ['sessions', 'memory/global', 'steward', 'missions', 'scheduler', 'playbooks', 'agent-workflows', '']) {
    let names; try { names = await fs.readdir(D.at(found.active, place)); } catch { continue; }
    for (const name of names) {
      if (rows.length >= limit) return rows; if (!/\.(?:json|md|ndjson)$/.test(name)) continue;
      const file = D.at(found.active, place ? place + '/' + name : name), stat = await D.exists(file); if (!stat?.isFile() || stat.size > 4n * 1024n * 1024n) continue;
      const text = await fs.readFile(file, 'utf8').catch(() => ''), sealed = F.sealedText(text); let container = null;
      if (sealed?.form === 2) { const { workData, ...rest } = sealed.value; container = rest; }
      else if (sealed?.form === 3) container = sealed.header.manifest;
      else if (/^\{"w":2,/.test(text)) try { container = JSON.parse(text.slice(0, text.indexOf('\n'))).e; } catch { /* a cut row */ }
      if (container && typeof container.instanceId === 'string') rows.push(container);
    }
  }
  return rows;
}
const opens = (container, key) => { try { F.openContainer(container, key); return true; } catch { return false; } };
// Returns a key that is proven by records of this folder, or null if nothing here is sealed and no key is needed.
async function unlock(found, { offered = [], unprotect = D.unprotect } = {}) {
  const rows = await samples(found), wanted = [...new Set(rows.map(row => row.instanceId))]; found.signs.marker = rows.length > 0;
  const proven = key => { const mine = rows.filter(row => row.instanceId === key.instanceId), good = mine.filter(row => opens(row, key)).length; return !rows.length || good > 0 && good * 2 > mine.length; };
  for (const row of offered) { if (row.purpose !== 'work-data' || wanted.length && !wanted.includes(row.instanceId)) continue; const key = new F.Key(row.master, row.instanceId); if (proven(key)) return key; key.clear(); }
  if (offered.length && (wanted.length || found.signs.keyFile)) fail('package_other_folder');
  let trouble = null;
  for (const root of [found.active, ...(found.active === found.start ? [] : [found.start])]) {
    const head = await readJson(path.join(root, 'work-data-key-v1.json')); if (head === null || head?.instanceId === '') continue;
    if (!/^[a-f0-9]{32}$/.test(head?.instanceId || '') || typeof head.protectedKey !== 'string') { trouble ||= 'key_file_damaged'; continue; }
    let master; try { master = await unprotect(Buffer.from(head.protectedKey, 'base64'), Buffer.from('ruyi.work-data.v1:' + head.instanceId)); } catch (error) { trouble ||= String(error.code || '').replace('converter.', ''); continue; }
    if (master.length !== 32) { trouble ||= 'key_file_damaged'; continue; }
    const key = new F.Key(master, head.instanceId); master.fill(0); if (proven(key)) return key; key.clear(); trouble ||= 'key_other';
  }
  if (rows.length || found.mode === 'encrypted') fail(trouble || 'key_missing');
  return null;
}
module.exports = { look, unlock, samples };
