'use strict';
// Reads every form in which Ruyi 3.1 (previews and candidates) stored encrypted work data. Reading only: nothing here
// encrypts, writes a file or creates a key. The description of the forms is in ../README.md.
const crypto = require('node:crypto'), zlib = require('node:zlib');

const RECORD_MAX = 256 * 1024 * 1024;       // the format's own limit for one record
const fail = (code, params = {}, cause) => { throw Object.assign(new Error('converter.' + code, cause ? { cause } : undefined), { code: 'converter.' + code, params }); };
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const keysOf = value => object(value) ? Object.keys(value).sort().join(',') : '';
const count = value => Number.isSafeInteger(value) && value >= 0;
const base64 = (value, size) => { if (typeof value !== 'string') fail('record_damaged'); const bytes = Buffer.from(value, 'base64'); if (size !== undefined && bytes.length !== size || bytes.toString('base64') !== value) fail('record_damaged'); return bytes; };

// ── one sealed piece ───────────────────────────────────────────────────────────────────────────────────────────────
// The key belongs to one data folder (instanceId). Every purpose and key generation has a key of its own.
class Key {
  constructor(master, instanceId) { if (!Buffer.isBuffer(master) || master.length !== 32) fail('key_invalid'); this.master = Buffer.from(master); this.instanceId = instanceId; this.derived = new Map(); }
  for(purpose, generation) {
    const id = purpose + ':k' + generation;
    if (!this.derived.has(id)) this.derived.set(id, Buffer.from(crypto.hkdfSync('sha256', this.master, 'ruyi.work-data.v1', 'purpose:' + id, 32)));
    return this.derived.get(id);
  }
  clear() { this.master.fill(0); for (const key of this.derived.values()) key.fill(0); this.derived.clear(); }
}
const CONTAINER = 'envelope,instanceId,keyId,purpose,recordId,schema,scopeId,seq,version', ENVELOPE = 'algorithm,ciphertext,keyId,nonce,tag,version';
const generationOf = keyId => { const found = /^work-data-v2\.k([1-9][0-9]?)$/.exec(String(keyId || '')); return found ? Number(found[1]) : fail('record_damaged'); };
// Opens one container with the identity that is written in it. The identity is part of what is authenticated, so a
// container whose identity was altered does not open. Whether it fits its place is the caller's question.
function openContainer(container, key) {
  if (keysOf(container) !== CONTAINER || container.version !== 2 || keysOf(container.envelope) !== ENVELOPE || !count(container.schema) || !count(container.seq)) fail('record_damaged');
  if (container.instanceId !== key.instanceId) fail('key_other', { instanceId: String(container.instanceId) });
  const envelope = container.envelope, generation = generationOf(container.keyId);
  if (envelope.version !== 1 || envelope.algorithm !== 'A256GCM' || envelope.keyId !== container.keyId) fail('record_damaged');
  const aad = JSON.stringify(['ruyi-privacy', 1, container.keyId, container.instanceId, container.purpose, container.recordId, container.schema, container.scopeId, container.seq]);
  const cipher = crypto.createDecipheriv('aes-256-gcm', key.for(container.purpose, generation), base64(envelope.nonce, 12)); cipher.setAAD(Buffer.from(aad)); cipher.setAuthTag(base64(envelope.tag, 16));
  try { return Buffer.concat([cipher.update(base64(envelope.ciphertext)), cipher.final()]); } catch (error) { if (error.code?.startsWith('converter.')) throw error; return fail('record_not_opened', {}, error); }
}
const identityOf = value => ({ purpose: value.purpose, scopeId: value.scopeId, recordId: value.recordId, schema: value.schema, seq: value.seq });

// ── a whole record in one file ─────────────────────────────────────────────────────────────────────────────────────
// Recognises `{"workData":2,…}` (also with line breaks and spaces) and the first line `{"workData":3,…}`.
const MARK = /"workData"\s*:\s*([23])\b/;
function sealedText(text) {
  const start = text.slice(0, 16384).trimStart(); if (!start.startsWith('{')) return null;
  const line = start.indexOf('\n') < 0 ? start : start.slice(0, start.indexOf('\n'));
  try { const header = JSON.parse(line); if (header.workData === 3) return { form: 3, header }; } catch { /* not one line */ }
  if (!MARK.test(start)) return null;
  let value; try { value = JSON.parse(text); } catch { return MARK.exec(start)[0] && /^\{\s*"(?:workData|envelope|version|keyId|purpose|instanceId|schema|scopeId|recordId|seq)"/.test(start) ? { form: 0 } : null; }
  return value?.workData === 2 && object(value.envelope) ? { form: 2, value } : value?.workData === 3 ? { form: 0 } : null;
}
const HEADER = 'format,instanceId,keyId,manifest,purpose,recordId,revision,schema,scopeId,seq,workData';
// A record in pieces: a sealed list of the pieces, then the pieces, each at its place. Yields the plain pieces.
function* openPieces(header, rows, key) {
  if (keysOf(header) !== HEADER || header.workData !== 3 || header.format !== 'chunks-v1' || !/^[a-f0-9]{32}$/.test(header.revision)) fail('record_damaged');
  const prefix = 'chunks:' + sha(JSON.stringify([header.purpose, header.instanceId, header.schema, header.scopeId, header.recordId, header.seq])) + ':' + header.revision;
  const piece = (container, recordId, seq) => {
    if (container?.recordId !== recordId || container.seq !== seq || ['purpose', 'instanceId', 'schema', 'scopeId', 'keyId'].some(name => container[name] !== header[name])) fail('record_damaged');
    return openContainer(container, key);
  };
  let list; try { list = JSON.parse(piece(header.manifest, prefix + ':m', 0)); } catch (error) { if (error.code) throw error; fail('record_damaged'); }
  if (list.format !== 1 || list.revision !== header.revision || !Array.isArray(list.lengths) || list.lengths.length !== list.count || !count(list.totalBytes) || list.totalBytes > RECORD_MAX) fail('record_damaged');
  const hash = crypto.createHash('sha256'); let at = 0, total = 0;
  for (const row of rows) {
    if (at >= list.count || keysOf(row) !== 'e,i' || row.i !== at) fail('record_damaged');
    const bytes = piece(row.e, prefix + ':c:' + at, at); if (bytes.length !== list.lengths[at]) fail('record_damaged');
    hash.update(bytes); total += bytes.length; at++; yield bytes;
  }
  if (at !== list.count || total !== list.totalBytes || hash.digest('hex') !== list.sha256) fail('record_incomplete');
}
function openText(text, key) {
  const found = sealedText(text); if (!found) return null; if (!found.form) fail('record_damaged');
  if (found.form === 2) { const { workData, ...container } = found.value; return { bytes: openContainer(container, key), identity: identityOf(container) }; }
  const lines = text.split('\n'); if (lines.pop() !== '') fail('record_incomplete');
  const rows = (function* () { for (const line of lines.slice(1)) { let row; try { row = JSON.parse(line); } catch { fail('record_damaged'); } yield row; } })();
  return { bytes: Buffer.concat([...openPieces(found.header, rows, key)]), identity: identityOf(found.header) };
}
// Compressed files were sealed as text: {"encoding":"gzip-base64-v1","data":…}.
function openBinary(text, key) {
  const opened = openText(text, key); if (!opened) return null;
  let value; try { value = JSON.parse(opened.bytes); } catch { fail('record_damaged'); }
  if (keysOf(value) !== 'data,encoding' || value.encoding !== 'gzip-base64-v1') fail('record_damaged');
  return { bytes: base64(value.data), identity: opened.identity };
}

// ── rows ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// One line of a journal: {"w":2,"e":container} or, when large, {"w":3,"h":header,"b":[pieces]}. Null: a plain line.
function openRow(line, key) {
  if (!/^\s*\{/.test(line) || !/"(?:w|\\u0077)"/.test(line.slice(0, 64)) && !/"w"\s*:\s*[23]\s*[,}]/.test(line)) return null;
  let row; try { row = JSON.parse(line); } catch { return /^\s*\{\s*"w"\s*:\s*[23]\b/.test(line) ? fail('record_damaged') : null; }
  if (row.w === 2 && keysOf(row) === 'e,w') return { bytes: openContainer(row.e, key), identity: identityOf(row.e) };
  if (row.w === 3 && keysOf(row) === 'b,h,w' && Array.isArray(row.b)) return { bytes: Buffer.concat([...openPieces(row.h, row.b, key)]), identity: identityOf(row.h) };
  return null;
}

// ── attachments ────────────────────────────────────────────────────────────────────────────────────────────────────
// uploads/<opaque>/<revision>/manifest.json lists part-000000.json …; the catalog names the original id and file name.
function openManifest(text, key, row) {
  const found = sealedText(text); if (found?.form !== 2) fail('record_damaged');
  const { workData, ...container } = found.value, bytes = openContainer(container, key);
  if (container.recordId !== 'blob-manifest:' + sha(row.recordId + '\0' + row.revision)) fail('record_misplaced');
  const list = JSON.parse(bytes); if (list.type !== 'attachment-chunks-v1' || list.revision !== row.revision || !Array.isArray(list.chunks) || list.chunks.length !== list.count) fail('record_damaged');
  return list;
}
function openPart(text, key, row, list, ordinal) {
  if (sha(text) !== list.chunks[ordinal].physicalSha256) fail('record_damaged');
  const { workData, ...container } = JSON.parse(text);
  if (container.recordId !== 'blob-chunk:' + sha(row.recordId + '\0' + row.revision) || container.seq !== ordinal + 1) fail('record_misplaced');
  const bytes = base64(openContainer(container, key).toString('latin1')); if (bytes.length !== list.chunks[ordinal].bytes || sha(bytes) !== list.chunks[ordinal].sha256) fail('record_damaged');
  return bytes;
}

// ── a skill version that was sealed away ───────────────────────────────────────────────────────────────────────────
// A gzip of {entries:[{rel,dir,streams:[{name,size,hash,data}]}]}. Yields the plain files (default stream only).
function skillFiles(snapshot) {
  if (!Array.isArray(snapshot?.entries)) fail('record_damaged');
  const files = [];
  for (const entry of snapshot.entries) {
    if (entry.dir) continue; const stream = (entry.streams || []).find(item => item.name === ''); if (!stream) fail('record_damaged');
    const bytes = base64(stream.data, stream.size); if (sha(bytes) !== stream.hash) fail('record_damaged'); files.push({ rel: entry.rel, bytes });
  }
  return files;
}
const unzip = bytes => { try { return zlib.gunzipSync(bytes, { maxOutputLength: 2 * RECORD_MAX }); } catch (error) { return fail('record_damaged', {}, error); } };

// ── the old recovery package ───────────────────────────────────────────────────────────────────────────────────────
const PACKAGE = 'ruyi-work-data-recovery';
async function openPackage(text, password) {
  let box; try { box = JSON.parse(text); } catch { fail('package_damaged'); }
  if (box?.kind !== PACKAGE) fail('package_unknown'); if (![1, 2].includes(box.version)) fail('package_newer');
  const kdf = box.kdf; if (box.cipher !== 'aes-256-gcm' || kdf?.name !== 'scrypt' || kdf.N !== 32768 || kdf.r !== 8 || kdf.p !== 1) fail('package_damaged');
  if (typeof password !== 'string' || !password) fail('password_needed');
  const salt = base64(kdf.salt, 16), key = await new Promise((resolve, reject) => crypto.scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, value) => error ? reject(error) : resolve(value)));
  let plain; const cipher = crypto.createDecipheriv('aes-256-gcm', key, base64(box.nonce, 12));
  cipher.setAAD(Buffer.from(JSON.stringify({ kind: box.kind, version: box.version, exportId: box.exportId, kdf: box.kdf, cipher: box.cipher }))); cipher.setAuthTag(base64(box.tag, 16));
  try { plain = Buffer.concat([cipher.update(base64(box.data)), cipher.final()]); } catch (error) { fail('password_or_package', {}, error); } finally { key.fill(0); }
  let value; try { value = JSON.parse(plain.toString('utf8')); } catch { fail('package_damaged'); } finally { plain.fill(0); }
  if (sha(JSON.stringify(value.manifest)) !== value.manifestSha256) fail('package_damaged');
  const list = value.manifest, keys = [], files = [];
  list.keys.forEach((row, n) => { const master = base64(value.keys[n]?.master, 32); if (value.keys[n].id !== row.id || sha(master) !== row.masterSha256) fail('package_damaged'); keys.push({ purpose: row.purpose, instanceId: row.instanceId, master }); });
  list.files.forEach((row, n) => { const data = base64(value.files[n]?.data, row.size); if (value.files[n].path !== row.path || sha(data) !== row.sha256) fail('package_damaged'); files.push({ path: row.path, data }); });
  return { app: list.appVersion, createdAt: list.createdAt, directories: list.directories, keys, files, extras: (value.auxiliaries || []).map(row => ({ type: row.type, path: row.sourcePath, data: Buffer.from(row.data, 'base64') })) };
}
module.exports = { Key, fail, sha, sealedText, openContainer, openText, openBinary, openRow, openManifest, openPart, skillFiles, unzip, openPackage, PACKAGE, RECORD_MAX };
