'use strict';
// Files and folders for the converter: list without following links, write and read back, take the folder lock of the
// server, remember the start folder. The source is only ever opened for reading.
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), net = require('node:net'), crypto = require('node:crypto'), cp = require('node:child_process');
const { fail } = require('./formats.cjs');
const win = process.platform === 'win32';
const fold = value => win ? path.resolve(value).toLowerCase() : path.resolve(value);
const same = (a, b) => fold(a) === fold(b);
const contains = (outer, inner) => { const rel = path.relative(fold(outer), fold(inner)); return rel === '' || rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); };
const at = (root, rel) => rel ? path.join(root, ...rel.split('/')) : root;
const missing = error => error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES', 'EMFILE', 'ENFILE']);
async function patiently(work, tries = 8) { for (let n = 0; ; n++) try { return await work(); } catch (error) { if (!BUSY.has(error?.code) || n >= tries) throw error; await new Promise(resolve => setTimeout(resolve, 20 + n * 40)); } }
// Side by side, at most `limit` at a time. After an error it waits for the others: nobody writes any more when it is told.
async function each(rows, limit, work) {
  const iterator = rows[Symbol.iterator](); let failed = null;
  await Promise.all(Array.from({ length: limit }, async () => { for (;;) { const next = iterator.next(); if (next.done || failed) return; try { await work(next.value); } catch (error) { failed ||= { error }; } } }));
  if (failed) throw failed.error;
}
const exists = async file => { try { return await fs.lstat(file, { bigint: true }); } catch (error) { if (missing(error)) return null; throw error; } };
const isDirectory = async file => { const stat = await exists(file); return !!stat && stat.isDirectory() && !stat.isSymbolicLink(); };
// The folder itself, also when its name is a link to it (works on another disk). null: there is none.
const realDirectory = async dir => { try { const real = await fs.realpath(dir); return (await fs.stat(real)).isDirectory() ? real : null; } catch (error) { if (missing(error)) return null; throw error; } };
// What a name stands for: a folder (also behind a link), nothing, or a link to something that cannot be reached now.
const reach = async dir => { const root = await realDirectory(dir); return { root, away: !root && !!(await exists(dir))?.isSymbolicLink() }; };
const stampOf = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');

// {files: Map rel -> {size, mtimeMs, id}, empty: [rel], links: [{path, target, file}], odd: [rel]}. odd: Windows allows names
// that are no valid text (half an emoji); they cannot be opened by the name that is listed. Anything unreadable stops it.
// follow: which links to folders are walked like folders; one inside another is not (that could go round in circles).
async function list(root, { skip = () => false, follow = () => false } = {}) {
  const files = new Map(), empty = [], links = [], odd = [], followed = []; let level = [''];
  const gone = async (rel, error) => { const cut = rel.lastIndexOf('/'); if (missing(error) && (await fs.readdir(at(root, rel.slice(0, Math.max(0, cut))))).includes(rel.slice(cut + 1))) { odd.push(rel); return; } throw missing(error) ? Object.assign(Error('source_changed'), { code: 'converter.source_changed', params: { path: rel } }) : error; };
  while (level.length) {
    const next = [];
    await each(level, 16, async dir => {
      let entries, kept = 0; try { entries = await patiently(() => fs.readdir(at(root, dir), { withFileTypes: true })); } catch (error) { if (!dir) throw error; await gone(dir, error); return; }
      for (const entry of entries) {
        const rel = dir ? dir + '/' + entry.name : entry.name; if (skip(rel)) continue; kept++;
        if (entry.isSymbolicLink() && !followed.some(row => rel.startsWith(row.path + '/')) && await realDirectory(at(root, rel)) && await follow(rel, at(root, rel))) { followed.push({ path: rel, target: await fs.realpath(at(root, rel)) }); next.push(rel); continue; }
        if (entry.isSymbolicLink()) { links.push({ path: rel, target: await fs.readlink(at(root, rel)).catch(() => ''), file: !!(await fs.stat(at(root, rel)).catch(() => null))?.isFile() }); continue; }
        if (entry.isDirectory()) { next.push(rel); continue; }
        let stat; try { stat = await fs.lstat(at(root, rel), { bigint: true }); } catch (error) { await gone(rel, error); continue; } files.set(rel, { size: Number(stat.size), mtimeMs: Number(stat.mtimeNs / 1000n) / 1000, id: stampOf(stat) });
      }
      if (!kept && dir) empty.push(dir);
    });
    level = next;
  }
  return { files: new Map([...files].sort((a, b) => a[0] < b[0] ? -1 : 1)), empty: empty.sort(), links, odd, followed };
}
async function hashFile(file, onBytes) {
  const handle = await patiently(() => fs.open(file, 'r')), hash = crypto.createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024); let size = 0;
  try { for (;;) { const { bytesRead } = await handle.read(buffer, 0, buffer.length, null); if (!bytesRead) return { size, sha256: hash.digest('hex') }; hash.update(buffer.subarray(0, bytesRead)); size += bytesRead; onBytes?.(bytesRead); } } finally { await handle.close(); }
}
// Writes a new file from pieces, flushes it, gives it the time of the original and returns what must be on the disk.
async function writeNew(file, pieces, mtimeMs) {
  await fs.mkdir(path.dirname(file), { recursive: true }); const handle = await patiently(() => fs.open(file, 'wx')), hash = crypto.createHash('sha256'); let size = 0, held = [], waiting = 0;
  // Rows come one by one; a disk write for each of them would take minutes for a long chat.
  const write = async () => { const piece = held.length === 1 ? held[0] : Buffer.concat(held); held = []; waiting = 0; for (let done = 0; done < piece.length;) done += (await handle.write(piece, done, piece.length - done, null)).bytesWritten; };
  try {
    for await (const piece of pieces) { hash.update(piece); size += piece.length; held.push(piece); waiting += piece.length; if (waiting >= 1024 * 1024) await write(); }
    if (held.length) await write();
    await handle.sync(); if (mtimeMs !== undefined) await handle.utimes(new Date(mtimeMs), new Date(mtimeMs));
  } finally { await handle.close(); }
  return { size, sha256: hash.digest('hex') };
}
async function* pieces(file) {
  const handle = await patiently(() => fs.open(file, 'r'));
  try { for (;;) { const buffer = Buffer.allocUnsafe(1024 * 1024), { bytesRead } = await handle.read(buffer, 0, buffer.length, null); if (!bytesRead) return; yield buffer.subarray(0, bytesRead); } } finally { await handle.close(); }
}
// last: the name of a file that goes at the very end, so that a half removed folder can still be recognised by it.
async function removeTree(dir, last) {
  const stat = await exists(dir); if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink()) { await patiently(() => fs.unlink(dir)); return; }
  const entries = await fs.readdir(dir, { withFileTypes: true }), remove = async entry => { const file = path.join(dir, entry.name); if (entry.isDirectory() && !entry.isSymbolicLink()) await removeTree(file); else await patiently(() => fs.unlink(file)); };
  await each(entries.filter(entry => entry.name !== last), 16, remove); for (const entry of entries) if (entry.name === last) await remove(entry);
  await patiently(() => fs.rmdir(dir));
}
async function flush(dir) { let handle; try { handle = await fs.open(dir, win ? 'r+' : 'r'); await handle.sync(); } catch { /* a file system without this: the state before the rename is intact */ } finally { await handle?.close(); } }
const rename = (from, to) => patiently(() => fs.rename(from, to), 12);
async function freeBytes(dir) { for (let cursor = path.resolve(dir); ; cursor = path.dirname(cursor)) try { const value = await fs.statfs(cursor); return Number(value.bavail) * Number(value.bsize); } catch (error) { if (!missing(error) || path.dirname(cursor) === cursor) return null; } }

// ── the lock of the server (app/src/01g): one named pipe for each data folder, held by the operating system ─────────
async function canonical(root) {
  const rest = [];
  for (let cursor = path.resolve(root); ; cursor = path.dirname(cursor)) try { const full = path.join(await fs.realpath(cursor), ...rest); return win ? full.toLowerCase() : full; }
  catch (error) { if (!missing(error) || path.dirname(cursor) === cursor) throw error; rest.unshift(path.basename(cursor)); }
}
async function lock(root) {
  const digest = crypto.createHash('sha256').update(await canonical(root)).digest('hex'), endpoint = win ? '\\\\.\\pipe\\ruyi-serve-' + digest : '\0ruyi-serve-' + digest;
  const server = net.createServer(socket => socket.destroy());
  await new Promise((resolve, reject) => { server.once('error', error => { try { fail(['EADDRINUSE', 'EACCES'].includes(error.code) ? 'folder_in_use' : 'lock_failed', { path: root }, error); } catch (known) { reject(known); } }); server.listen(endpoint, resolve); });
  server.unref(); return () => new Promise(resolve => server.close(resolve));
}

// ── Windows' own protection of the key file (only the same Windows account can open it) ───────────────────────────
const script = verb => `$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$stage='host'
try{[void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
$b=[Convert]::FromBase64String([Console]::In.ReadLine());$e=[Convert]::FromBase64String([Console]::In.ReadLine());$stage='open'
$r=[Security.Cryptography.ProtectedData]::${verb}($b,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write('ok '+[Convert]::ToBase64String($r));exit 0}catch{[Console]::Out.Write($stage);exit 1}`;
const unprotect = (bytes, entropy) => dpapi('Unprotect', bytes, entropy), protect = (bytes, entropy) => dpapi('Protect', bytes, entropy);
function dpapi(verb, bytes, entropy) {
  if (!win) return fail('windows_only');
  return new Promise((resolve, reject) => {
    const executable = path.join(process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), refuse = (code, cause) => { try { fail(code, {}, cause); } catch (error) { reject(error); } };
    const child = cp.spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script(verb), 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }), parts = [];
    const timer = setTimeout(() => child.kill(), 60000); child.on('error', error => { clearTimeout(timer); refuse('key_helper', error); }); child.stdout.on('data', part => parts.push(part)); child.stdin.on('error', () => {});
    child.on('close', () => { clearTimeout(timer); const text = Buffer.concat(parts).toString('latin1'); if (text.startsWith('ok ')) resolve(Buffer.from(text.slice(3), 'base64')); else refuse(text === 'open' ? 'key_locked' : 'key_helper'); });
    child.stdin.end(bytes.toString('base64') + '\n' + entropy.toString('base64') + '\n');
  });
}

// ── the start folder: ~/.ruyi/boot-root-v1.json, the format that app/src/00-boot reads ─────────────────────────────
async function setStartFolder(root, proof, home = os.homedir()) {
  const real = await fs.realpath(root), stat = await fs.lstat(real, { bigint: true }), dir = path.join(home, '.ruyi'), file = path.join(dir, 'boot-root-v1.json');
  const record = { schema: 1, kind: 'restored-boot-root', base: real, baseIdentity: { dev: String(stat.dev), ino: String(stat.ino) }, authority: { generation: 0, id: null, mode: 'plain', sha256: null },
    resultId: crypto.randomBytes(24).toString('hex'), resultSha256: proof, createdAt: new Date().toISOString() };
  await fs.mkdir(dir, { recursive: true }); if (!await isDirectory(dir)) fail('start_folder', { path: dir });
  const stage = path.join(dir, '.boot-root-v1.stage-' + crypto.randomBytes(24).toString('hex')); await writeNew(stage, [Buffer.from(JSON.stringify(record))]);
  try { await rename(stage, file); } catch (error) { await fs.unlink(stage).catch(() => {}); throw error; } await flush(dir); return file;
}
module.exports = { win, fold, same, contains, at, missing, each, exists, isDirectory, realDirectory, reach, protect, stampOf, list, hashFile, writeNew, pieces, removeTree, flush, rename, freeBytes, canonical, lock, unprotect, setStartFolder };
