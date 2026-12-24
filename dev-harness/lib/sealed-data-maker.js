'use strict';
// Seals records the way Ruyi 3.1 did, for the tests of the converter. Written from the format description, on purpose
// not with the program's own modules: 3.3 deletes those, the converter and its tests stay. That the forms are the real
// ones is shown by data-converter-old-versions.js with data that the published versions sealed.
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const MASTER = crypto.createHash('sha256').update('synthetic master').digest(), INSTANCE = 'c0ffee00c0ffee00c0ffee00c0ffee00', PASSWORD = 'synthetic package only 2026';

function container(plain, { purpose, scopeId, recordId, schema = 1, seq = 1, master = MASTER, instanceId = INSTANCE, generation = 1 }) {
  const keyId = 'work-data-v2.k' + generation, key = Buffer.from(crypto.hkdfSync('sha256', master, 'ruyi.work-data.v1', `purpose:${purpose}:k${generation}`, 32)), nonce = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(['ruyi-privacy', 1, keyId, instanceId, purpose, recordId, schema, scopeId, seq])));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]).toString('base64');
  return { version: 2, keyId, purpose, instanceId, schema, scopeId, recordId, seq, envelope: { version: 1, algorithm: 'A256GCM', keyId, nonce: nonce.toString('base64'), ciphertext, tag: cipher.getAuthTag().toString('base64') } };
}
const whole = (plain, id) => JSON.stringify({ workData: 2, ...container(plain, id) }, null, 2);
function pieces(plain, id, size = 512 * 1024) {
  const bytes = Buffer.from(plain), full = { schema: 1, seq: 1, instanceId: INSTANCE, ...id }, revision = crypto.randomBytes(16).toString('hex'), lengths = [];
  for (let at = 0; at < bytes.length;) { let end = Math.min(bytes.length, at + size); while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--; lengths.push(end - at); at = end; }
  const prefix = 'chunks:' + sha(JSON.stringify([full.purpose, full.instanceId, full.schema, full.scopeId, full.recordId, full.seq])) + ':' + revision;
  const list = { format: 1, revision, totalBytes: bytes.length, count: lengths.length, chunkBytes: size, lengths, sha256: sha(bytes) }; let at = 0;
  const header = { workData: 3, format: 'chunks-v1', purpose: full.purpose, instanceId: full.instanceId, schema: full.schema, scopeId: full.scopeId, recordId: full.recordId, seq: full.seq, keyId: 'work-data-v2.k1', revision, manifest: container(JSON.stringify(list), { ...full, recordId: prefix + ':m', seq: 0 }) };
  return { header, rows: lengths.map((length, i) => { const part = bytes.subarray(at, at + length); at += length; return { i, e: container(part, { ...full, recordId: prefix + ':c:' + i, seq: i }) }; }) };
}
const chunked = (plain, id, size) => { const made = pieces(plain, id, size); return [made.header, ...made.rows].map(row => JSON.stringify(row) + '\n').join(''); };
const binary = (bytes, id) => chunked(JSON.stringify({ encoding: 'gzip-base64-v1', data: bytes.toString('base64') }), id);
const row = (plain, id, large) => { if (!large) return JSON.stringify({ w: 2, e: container(plain, { schema: 2, ...id }) }) + '\n'; const made = pieces(plain, { ...id, schema: 3 }); return JSON.stringify({ w: 3, h: made.header, b: made.rows }) + '\n'; };
const session = (sid, kind, n) => ({ purpose: 'session', scopeId: sid, recordId: kind + ':' + n, seq: n });
function skillBox(stamp, id, files, revision) {
  const entries = [{ rel: '', dir: true, streams: [] }]; const dirs = new Set();
  for (const [rel, body] of Object.entries(files)) { const cut = rel.lastIndexOf('/'); if (cut > 0 && !dirs.has(rel.slice(0, cut))) { dirs.add(rel.slice(0, cut)); entries.push({ rel: rel.slice(0, cut), dir: true, streams: [] }); } const bytes = Buffer.from(body); entries.push({ rel, dir: false, streams: [{ name: '', size: bytes.length, hash: sha(bytes), data: bytes.toString('base64') }] }); }
  return binary(zlib.gzipSync(JSON.stringify({ schema: 1, platform: 'ntfs-objects-v1', revision, entries })), { purpose: 'backup', scopeId: 'skill-backups:' + stamp, recordId: `skill-backup:${id.toLowerCase()}:archive` });
}
const keyFile = (master = MASTER) => JSON.stringify({ schema: 1, instanceId: INSTANCE, protectedKey: Buffer.concat([Buffer.from('locked:'), master]).toString('base64') });
// Stands for Windows' protection: opens what keyFile() made.
const unprotect = async bytes => bytes.subarray(7);

// A sealed data folder with every form. Returns what the plain folder must contain.
function sealedFolder(base, { generation = true, big = 0 } = {}) {
  const plain = new Map(), id = 'a1'.repeat(24), root = generation ? path.join(base, '.work-data', 'generations', id) : base;
  const write = (rel, body, where = root) => { const file = path.join(where, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  const put = (rel, body, seal) => { plain.set(rel, Buffer.from(body)); write(rel, seal ? seal(body) : body); };
  if (generation) write('.work-data/active-v1.json', JSON.stringify({ schema: 1, generation: 1, id, mode: 'encrypted', activeRoot: 'generations/' + id }) + '\n', base);
  write('config.json', JSON.stringify({ workDataEncryptionV1: true, workDataEncryptionExperimentalV1: true, locale: 'zh-CN' })); write('config.json.prev', JSON.stringify({ workDataEncryptionV1: true })); write('work-data-key-v1.json', keyFile());
  put('sessions/sess_one.json', JSON.stringify({ id: 'sess_one', title: '中文 "标题"' }), body => whole(body, { purpose: 'session', scopeId: 'sessions', recordId: 'sess_one', schema: 2 }));
  const lines = ['{"role":"user","content":"第一条"}', '{"role":"assistant","content":"' + '长'.repeat(1000) + '"}', '{"role":"user","content":"plain in between"}'];
  put('sessions/sess_one.messages.ndjson', lines.join('\n') + '\n', () => row(lines[0], session('sess_one', 'messages', 0)) + row(lines[1], session('sess_one', 'messages', 1)) + lines[2] + '\n');
  put('sessions/sess_one.messages.ndjson.prevbody', lines[0] + '\n', () => row(lines[0], session('sess_one', 'messages', 0)));
  put('sessions/index.json', JSON.stringify([{ id: 'sess_one' }]), body => chunked(body, { purpose: 'session', scopeId: 'sessions', recordId: 'session-index' }));
  put('checkpoints/sess_one/index.json', JSON.stringify(Array.from({ length: 200 }, (_, n) => ({ n, 路径: 'C:/x' }))), body => chunked(body, { purpose: 'session', scopeId: 'sess_one', recordId: 'journal-index' }, 1000));
  const old = zlib.gzipSync('用户的旧文件 {"w":2,"e":{}}\n'); put('checkpoints/sess_one/1-1.gz', old, body => binary(body, { purpose: 'session', scopeId: 'sess_one', recordId: '1-1.gz' }));
  put('memory/global/note.md', '---\nname: note\n---\n"workData": 2 im Text', body => chunked(body, { purpose: 'memory', scopeId: 'global', recordId: 'memory:note' })); put('memory/global/plain.md', '{"workData" ist nur Text', null);
  put('memory/project/0123456789abcdef/meta.json', '{"path":"C:/项目"}', body => whole(body, { purpose: 'memory', scopeId: 'project:0123456789abcdef', recordId: 'memory-meta' }));
  put('playbooks/Mein 剧本.json', '{"a":1}', body => chunked(body, { purpose: 'workflow', scopeId: 'user', recordId: 'playbook:' + sha('Mein 剧本.json') }));
  const event = n => JSON.stringify({ seq: n, type: 'step' }), run = n => ({ purpose: 'task', scopeId: 'sess_one', recordId: 'agent-run-events:run_one:' + n, seq: n }), large = JSON.stringify({ seq: 1, text: '大'.repeat(600000) });
  put('agent-runs/sess_one/run_one.events.ndjson', event(0) + '\n' + large + '\n', () => row(event(0), run(0)) + row(large, run(1), true));
  const packed = [event(0), event(1)]; write('agent-runs/sess_one/run_old.events.ndjson.gz', binary(zlib.gzipSync(packed.map((line, n) => row(line, { purpose: 'task', scopeId: 'sess_one', recordId: 'agent-run-events:run_old:' + n, seq: n })).join('')), { purpose: 'task', scopeId: 'sess_one', recordId: 'agent-run-events-archive:run_old' }));
  plain.set('agent-runs/sess_one/run_old.events.ndjson.gz', { gunzip: packed.map(line => line + '\n').join('') });
  put('logs/workbench-2026-12-20.ndjson', '{"kind":"a"}\n', () => row('{"kind":"a"}', { purpose: 'audit', scopeId: '2026-12-20', recordId: 'audit-log:0', seq: 0 }));
  // Attachments: the catalog, one sealed (two parts), one that was never finished.
  const file = crypto.createHash('shake256', { outputLength: 300000 + big }).update('attachment').digest(), rowOf = (attachment, name, state) => ({ id: attachment, opaque: sha('opaque' + attachment).slice(0, 32), revision: sha(attachment).slice(0, 32), kind: 'original', logicalName: name, mime: 'text/plain', generation: 1, state, manifestSha256: null, manifestBytes: null, recordId: 'attachment:' + attachment });
  const sealed = rowOf('file_1', '报告 一.bin', 'sealed'), pending = rowOf('file_2', 'halb.bin', 'pending'), at = item => `uploads/${item.opaque}/${item.revision}`, base_ = { purpose: 'session', scopeId: 'sessions' }, parts = [];
  for (let from = 0; from < file.length; from += 262144) { const bytes = file.subarray(from, from + 262144), n = parts.length, body = JSON.stringify({ workData: 2, ...container(bytes.toString('base64'), { ...base_, recordId: 'blob-chunk:' + sha(sealed.recordId + '\0' + sealed.revision), seq: n + 1 }) }); write(`${at(sealed)}/part-${String(n).padStart(6, '0')}.json`, body); parts.push({ ordinal: n, bytes: bytes.length, sha256: sha(bytes), physicalBytes: Buffer.byteLength(body), physicalSha256: sha(body) }); }
  const manifest = JSON.stringify({ workData: 2, ...container(JSON.stringify({ type: 'attachment-chunks-v1', schema: 1, revision: sealed.revision, bindingHash: '', metadata: {}, chunkBytes: 262144, totalBytes: file.length, sha256: sha(file), count: parts.length, chunks: parts }), { ...base_, recordId: 'blob-manifest:' + sha(sealed.recordId + '\0' + sealed.revision), seq: 1 }) });
  write(at(sealed) + '/manifest.json', manifest); sealed.manifestSha256 = sha(manifest); sealed.manifestBytes = Buffer.byteLength(manifest); plain.set('uploads/file_1/报告 一.bin', file); write(at(pending) + '/part-000000.json', '{}');
  write('uploads/_catalog-attachments-v1.json', chunked(JSON.stringify({ schema: 1, rows: [sealed, pending] }), { ...base_, recordId: 'attachment-catalog' }));
  put('uploads/file_3/sieht so aus.json', JSON.stringify({ workData: 2, ...container('x', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_one' }) }), null);     // the user's own file
  put('usage/2026-12.jsonl', '{"cost":1}\n', null); put('skills/one/SKILL.md', 'skill', null);
  // Skill versions: sealed in the shared store, a plain one in the start folder, the emptied originals beside the box.
  const stamp = '2026-11-01T10-00-00-000Z', box = `.work-data/skill-backups/objects-v1/${stamp}/One`; write(box + '/archive', skillBox(stamp, 'One', { 'SKILL.md': 'alt', 'sub/x.md': 'y' }), base); write(box + '/intent', 'sealed intent', base); write(box + '/objects/' + sha('o'), '', base); write(box + '/.ruyi-capsule-v1', '{"version":1}', base);
  plain.set(`migrations/skill-backups/${stamp}/One/SKILL.md`, Buffer.from('alt')); plain.set(`migrations/skill-backups/${stamp}/One/sub/x.md`, Buffer.from('y')); write(`migrations/skill-backups/2026-10-01T10-00-00-000Z/two/SKILL.md`, 'plain version', base); plain.set('migrations/skill-backups/2026-10-01T10-00-00-000Z/two/SKILL.md', Buffer.from('plain version'));
  if (generation) { write('hyperlink/p/r.json', '{"kept":"in the start folder"}', base); plain.set('hyperlink/p/r.json', Buffer.from('{"kept":"in the start folder"}')); write('sessions/old.json', 'superseded', base); }
  return { root, plain, write, id };
}
// An old recovery package of a folder.
// keys: more keys [{purpose, instanceId, master}]; extras: what the old backup saved apart [{type, sourcePath, data}].
function packageOf(base, { password = PASSWORD, master = MASTER, instanceId = INSTANCE, keys = [], extras = [] } = {}) {
  const files = [], directories = []; const walk = rel => { for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) { const next = rel ? rel + '/' + entry.name : entry.name; if (entry.isDirectory()) { directories.push(next); walk(next); } else files.push({ path: next, data: fs.readFileSync(path.join(base, next)) }); } }; walk('');
  const manifest = { schema: 2, appVersion: '3.1.0', generation: 1, createdAt: '2026-12-01T00:00:00.000Z', directories, keys: [{ id: 'k', purpose: 'work-data', instanceId, protectedKey: 'AA==', masterSha256: sha(master) }, ...keys.map((row, n) => ({ id: 'k' + n, purpose: row.purpose, instanceId: row.instanceId, protectedKey: 'AA==', masterSha256: sha(row.master) }))], files: files.map(file => ({ path: file.path, size: file.data.length, sha256: sha(file.data), keyRefs: [] })), auxiliaries: [], bytes: 0 };
  const header = { kind: 'ruyi-work-data-recovery', version: 2, exportId: 'e'.repeat(32), kdf: { name: 'scrypt', N: 32768, r: 8, p: 1, salt: crypto.randomBytes(16).toString('base64') }, cipher: 'aes-256-gcm' };
  const key = crypto.scryptSync(password, Buffer.from(header.kdf.salt, 'base64'), 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }), nonce = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, nonce); cipher.setAAD(Buffer.from(JSON.stringify(header)));
  const data = Buffer.concat([cipher.update(JSON.stringify({ manifest, manifestSha256: sha(JSON.stringify(manifest)), keys: [{ id: 'k', master: master.toString('base64') }, ...keys.map((row, n) => ({ id: 'k' + n, master: row.master.toString('base64') }))], files: files.map(file => ({ path: file.path, data: file.data.toString('base64') })), auxiliaries: extras.map(row => ({ ...row, data: row.data.toString('base64') })) })), cipher.final()]);
  return JSON.stringify({ ...header, nonce: nonce.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
}
module.exports = { MASTER, INSTANCE, PASSWORD, container, whole, chunked, binary, row, session, skillBox, keyFile, unprotect, sealedFolder, packageOf, sha };
