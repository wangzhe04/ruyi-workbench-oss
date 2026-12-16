#!/usr/bin/env node
'use strict';
// Offline package archive completeness gate (release tooling; never shipped inside a package).
//
//   node tools/verify-offline-zip.cjs <stage-directory> <zip-file>
//
// Why: RC1's first Full ZIP silently omitted one staged file although bsdtar exited 0
// (docs/optimization-plan/evidence/semantic-retrieval-20261116/rc1-windows-20261208/packages.json, archiveNotes).
// An archiver's exit code is therefore not evidence that the archive is complete. package-offline.ps1 runs this
// right after creating the ZIP and refuses the release when it exits non-zero.
//
// What it compares: every regular file under the stage (relative '/' path + byte size) against the ZIP central
// directory (entry name + uncompressed size), case-insensitively because the package is extracted on Windows.
//   missing        staged file without a ZIP file entry
//   extra          ZIP file entry (or directory entry) the stage does not have
//   size mismatch  same path, different byte size
//   duplicate      two ZIP entries that collide case-insensitively (Explorer keeps only one)
//   unsafe name    absolute, drive-qualified, backslash, '.', '..' or empty segments
//   undecodable    non-ASCII name without the ZIP UTF-8 flag (Explorer would extract it under another name)
//   unsupported    stage links/special files, and stage names that collide case-insensitively
// Only central-directory metadata is read; byte-level CRC readback stays with the packager's .NET pass and the
// manual dev-harness/lib/offline-package-qualification.cjs. Classic and ZIP64 archives are supported, multi-disk
// archives are refused. Node built-ins only. Node's fs uses \\?\ namespaced paths for absolute paths on Windows, so
// the census is not limited by MAX_PATH (deep Chromium / winsdk trees).
//
// Exit codes: 0 complete, 1 incomplete (report printed), 2 usage error / unreadable stage / malformed ZIP.
// All output goes to stdout: Windows PowerShell 5.1 turns native stderr into terminating NativeCommandError records
// when the packager's own output is redirected, which would hide this report behind a generic error.
const fs = require('node:fs');
const path = require('node:path');

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const FLAG_UTF8 = 0x0800;
const MAX_CENTRAL_DIRECTORY_BYTES = 512 * 1024 * 1024;
const REPORT_LIMIT = 25;

function zipError(message) {
  return Object.assign(new Error('malformed ZIP: ' + message), { code: 'ZIP_MALFORMED' });
}

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buffer, done, length - done, position + done);
    if (n === 0) throw zipError('unexpected end of file');
    done += n;
  }
  return buffer;
}

function readU64(buffer, offset) {
  const value = buffer.readBigUInt64LE(offset);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw zipError('64-bit field exceeds the supported range');
  return Number(value);
}

function locateEndOfCentralDirectory(fd, size) {
  if (size < 22) throw zipError('file is too small to be a ZIP archive');
  const tailLength = Math.min(size, 22 + 0xffff);
  const tailStart = size - tailLength;
  const tail = readAt(fd, tailStart, tailLength);
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === SIG_EOCD && i + 22 + tail.readUInt16LE(i + 20) <= tail.length) {
      return { offset: tailStart + i, record: tail.subarray(i, i + 22) };
    }
  }
  throw zipError('end-of-central-directory record not found');
}

// Central directory location, honoring the ZIP64 end record when any classic field is saturated.
function centralDirectoryBounds(fd, size) {
  const eocd = locateEndOfCentralDirectory(fd, size);
  const r = eocd.record;
  let disk = r.readUInt16LE(4), cdDisk = r.readUInt16LE(6);
  let diskEntries = r.readUInt16LE(8), total = r.readUInt16LE(10);
  let cdSize = r.readUInt32LE(12), cdOffset = r.readUInt32LE(16);
  let limit = eocd.offset, zip64 = false;
  if (disk === 0xffff || cdDisk === 0xffff || diskEntries === 0xffff || total === 0xffff
    || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    if (eocd.offset < 20) throw zipError('ZIP64 end-of-central-directory locator is missing');
    const locator = readAt(fd, eocd.offset - 20, 20);
    if (locator.readUInt32LE(0) !== SIG_ZIP64_LOCATOR) throw zipError('ZIP64 end-of-central-directory locator is missing');
    if (locator.readUInt32LE(4) !== 0 || locator.readUInt32LE(16) !== 1) throw zipError('multi-disk archives are not supported');
    const recordOffset = readU64(locator, 8);
    if (recordOffset + 56 > eocd.offset - 20) throw zipError('ZIP64 end-of-central-directory record lies outside the archive');
    const record = readAt(fd, recordOffset, 56);
    if (record.readUInt32LE(0) !== SIG_ZIP64_EOCD) throw zipError('ZIP64 end-of-central-directory record signature is wrong');
    disk = record.readUInt32LE(16); cdDisk = record.readUInt32LE(20);
    diskEntries = readU64(record, 24); total = readU64(record, 32);
    cdSize = readU64(record, 40); cdOffset = readU64(record, 48);
    limit = recordOffset; zip64 = true;
  }
  if (disk !== 0 || cdDisk !== 0 || diskEntries !== total) throw zipError('multi-disk archives are not supported');
  if (cdOffset + cdSize > limit) throw zipError('central directory lies outside the archive');
  if (cdSize > MAX_CENTRAL_DIRECTORY_BYTES) throw zipError('central directory is unreasonably large');
  return { total, cdSize, cdOffset, zip64 };
}

function decodeEntryName(raw, flags) {
  let ascii = true;
  for (const byte of raw) if (byte > 0x7f) { ascii = false; break; }
  if (ascii) return raw.toString('latin1');
  if (!(flags & FLAG_UTF8)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { return null; }
}

// Entries straight from the central directory: [{ name, rawName, size, compressedSize, directory }].
// `name` is null when the name bytes cannot be decoded the way Explorer would (see decodeEntryName).
function readZipEntries(zipPath) {
  const fd = fs.openSync(path.resolve(zipPath), 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const bounds = centralDirectoryBounds(fd, size);
    const cd = readAt(fd, bounds.cdOffset, bounds.cdSize);
    const entries = [];
    let p = 0;
    for (let n = 0; n < bounds.total; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CENTRAL) throw zipError(`central directory record ${n + 1} is damaged`);
      const flags = cd.readUInt16LE(p + 8);
      let compressedSize = cd.readUInt32LE(p + 20), uncompressedSize = cd.readUInt32LE(p + 24);
      const nameLength = cd.readUInt16LE(p + 28), extraLength = cd.readUInt16LE(p + 30), commentLength = cd.readUInt16LE(p + 32);
      let diskStart = cd.readUInt16LE(p + 34), localOffset = cd.readUInt32LE(p + 42);
      const end = p + 46 + nameLength + extraLength + commentLength;
      if (end > cd.length) throw zipError(`central directory record ${n + 1} is truncated`);
      const rawName = cd.subarray(p + 46, p + 46 + nameLength);
      const extra = cd.subarray(p + 46 + nameLength, p + 46 + nameLength + extraLength);
      for (let q = 0; q + 4 <= extra.length;) {
        const id = extra.readUInt16LE(q), length = extra.readUInt16LE(q + 2);
        if (q + 4 + length > extra.length) throw zipError(`extra field of record ${n + 1} is truncated`);
        if (id === 0x0001) {
          // ZIP64 extended information: only the saturated fields are present, in this fixed order.
          const body = extra.subarray(q + 4, q + 4 + length);
          let r = 0;
          const take64 = () => { if (r + 8 > body.length) throw zipError(`ZIP64 field of record ${n + 1} is truncated`); const v = readU64(body, r); r += 8; return v; };
          if (uncompressedSize === 0xffffffff) uncompressedSize = take64();
          if (compressedSize === 0xffffffff) compressedSize = take64();
          if (localOffset === 0xffffffff) localOffset = take64();
          if (diskStart === 0xffff) { if (r + 4 > body.length) throw zipError(`ZIP64 field of record ${n + 1} is truncated`); diskStart = body.readUInt32LE(r); r += 4; }
        }
        q += 4 + length;
      }
      if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
        throw zipError(`record ${n + 1} lacks its ZIP64 sizes`);
      }
      if (diskStart !== 0) throw zipError('multi-disk archives are not supported');
      if (localOffset + 4 > bounds.cdOffset) throw zipError(`local header of record ${n + 1} lies outside the archive data`);
      const name = decodeEntryName(rawName, flags);
      entries.push({ name, rawName: rawName.toString('latin1'), size: uncompressedSize, compressedSize, localOffset,
        directory: name !== null && name.endsWith('/') });
      p = end;
    }
    if (p !== cd.length) throw zipError('central directory size does not match its entry count');
    // One local header spot check: a central directory pointing at garbage means the archive is not usable.
    if (entries.length && readAt(fd, entries[0].localOffset, 4).readUInt32LE(0) !== SIG_LOCAL) {
      throw zipError('local file header of the first entry is missing');
    }
    return { entries, zip64: bounds.zip64 };
  } finally { fs.closeSync(fd); }
}

// Every staged regular file and directory as a relative '/' path. Iterative walk, lstat-based sizes.
function stageCensus(stageDir) {
  const root = path.resolve(stageDir);
  let rootInfo;
  try { rootInfo = fs.lstatSync(root); } catch (error) { throw Object.assign(new Error('stage directory is not readable: ' + root + ' (' + error.code + ')'), { code: 'STAGE_UNREADABLE' }); }
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw Object.assign(new Error('stage is not a plain directory: ' + root), { code: 'STAGE_UNREADABLE' });
  const files = [], directories = [], unsupported = [];
  const stack = [[root, '']];
  while (stack.length) {
    const [dir, prefix] = stack.pop();
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix ? prefix + '/' + dirent.name : dirent.name;
      const full = path.join(dir, dirent.name);
      const info = fs.lstatSync(full);
      if (info.isSymbolicLink()) unsupported.push({ path: relative, reason: 'link or junction (archivers disagree on links; stage real files)' });
      else if (info.isDirectory()) { directories.push(relative); stack.push([full, relative]); }
      else if (info.isFile()) files.push({ path: relative, bytes: info.size });
      else unsupported.push({ path: relative, reason: 'not a regular file' });
    }
  }
  const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  files.sort(byPath); directories.sort();
  const seen = new Map();
  for (const name of [...files.map(row => row.path), ...directories]) {
    const key = name.toLowerCase();
    if (seen.has(key)) unsupported.push({ path: name, reason: 'collides case-insensitively with ' + seen.get(key) });
    else seen.set(key, name);
  }
  return { root, files, directories, unsupported, bytes: files.reduce((sum, row) => sum + row.bytes, 0) };
}

function unsafeEntryName(name) {
  if (!name || name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[A-Za-z]:/.test(name)) return true;
  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
  return trimmed.split('/').some(part => part === '' || part === '.' || part === '..');
}

// Pure comparison of a stage census and ZIP entries; `ok` is true only when every category is empty.
function compareCensus(stage, entries) {
  const result = { missing: [], extra: [], sizeMismatch: [], duplicate: [], unsafe: [], undecodable: [],
    unsupported: [...stage.unsupported], zipFiles: 0, zipDirectories: 0 };
  const stageFiles = new Map(stage.files.map(row => [row.path.toLowerCase(), row]));
  const stageDirectories = new Set(stage.directories.map(name => name.toLowerCase()));
  const seen = new Map();
  for (const entry of entries) {
    if (entry.name === null) { result.undecodable.push(entry.rawName); continue; }
    if (unsafeEntryName(entry.name)) { result.unsafe.push(entry.name); continue; }
    const key = (entry.directory ? entry.name.slice(0, -1) : entry.name).toLowerCase();
    if (seen.has(key)) { result.duplicate.push(entry.name); continue; }
    seen.set(key, entry);
    if (entry.directory) {
      result.zipDirectories++;
      if (!stageDirectories.has(key)) result.extra.push(entry.name);
      continue;
    }
    result.zipFiles++;
    const staged = stageFiles.get(key);
    if (!staged) result.extra.push(entry.name);
    else if (staged.bytes !== entry.size) result.sizeMismatch.push({ path: staged.path, stageBytes: staged.bytes, zipBytes: entry.size });
  }
  for (const [key, row] of stageFiles) {
    const entry = seen.get(key);
    if (!entry || entry.directory) result.missing.push(row);
  }
  result.ok = ['missing', 'extra', 'sizeMismatch', 'duplicate', 'unsafe', 'undecodable', 'unsupported'].every(name => result[name].length === 0);
  return result;
}

function verifyOfflineZip(stageDir, zipPath) {
  const stage = stageCensus(stageDir);
  if (!stage.files.length) throw Object.assign(new Error('stage contains no files: ' + stage.root), { code: 'STAGE_UNREADABLE' });
  const zip = readZipEntries(zipPath);
  return { stage: { root: stage.root, files: stage.files.length, directories: stage.directories.length, bytes: stage.bytes },
    zip: { path: path.resolve(zipPath), entries: zip.entries.length, zip64: zip.zip64 }, ...compareCensus(stage, zip.entries) };
}

function formatReport(report) {
  const lines = [];
  if (report.ok) {
    lines.push(`ZIP completeness verified: ${report.stage.files} staged files (${report.stage.bytes} bytes) all present in ${report.zip.path} with matching sizes; no extra entries.`);
    return lines.join('\n') + '\n';
  }
  lines.push(`ZIP completeness check FAILED: ${report.zip.path} does not contain exactly the staged files of ${report.stage.root}.`);
  lines.push(`  stage: ${report.stage.files} files, ${report.stage.bytes} bytes; ZIP: ${report.zipFiles} file entries, ${report.zipDirectories} directory entries.`);
  const section = (title, rows, show) => {
    if (!rows.length) return;
    lines.push(`  ${title} (${rows.length}):`);
    for (const row of rows.slice(0, REPORT_LIMIT)) lines.push('    ' + show(row));
    if (rows.length > REPORT_LIMIT) lines.push(`    ... and ${rows.length - REPORT_LIMIT} more`);
  };
  section('missing from ZIP', report.missing, row => `${row.path} (${row.bytes} bytes)`);
  section('extra in ZIP (not staged)', report.extra, name => name);
  section('size mismatch', report.sizeMismatch, row => `${row.path}: stage ${row.stageBytes} bytes, ZIP ${row.zipBytes} bytes`);
  section('duplicate entries (case-insensitive)', report.duplicate, name => name);
  section('unsafe entry names', report.unsafe, name => JSON.stringify(name));
  section('undecodable entry names (non-ASCII without the UTF-8 flag)', report.undecodable, raw => JSON.stringify(raw));
  section('unsupported stage entries', report.unsupported, row => `${row.path}: ${row.reason}`);
  // Windows bsdtar prints "Can't translate pathname ... to CP437", stores '?' for each such character and still exits 0.
  if (report.missing.some(row => /[^\x00-\x7f]/.test(row.path)) && report.extra.some(name => name.includes('?'))) {
    lines.push('  Hint: a non-ASCII staged name reappears with \'?\' characters: the archiver could not encode it. Rename the staged file to ASCII or build the ZIP with UTF-8 entry names.');
  }
  lines.push('  The archiver exit code is not trusted. Rebuild the ZIP from the stage (do not publish this one).');
  return lines.join('\n') + '\n';
}

function main(argv, out = process.stdout) {
  if (argv.length !== 2 || argv.some(value => typeof value !== 'string' || !value || value.startsWith('--'))) {
    out.write('Usage: node verify-offline-zip.cjs <stage-directory> <zip-file>\n');
    return 2;
  }
  let report;
  try { report = verifyOfflineZip(argv[0], argv[1]); }
  catch (error) {
    out.write(`ZIP completeness check could not run: ${error && error.message ? error.message : String(error)}\n`);
    return 2;
  }
  out.write(formatReport(report));
  return report.ok ? 0 : 1;
}

module.exports = { stageCensus, readZipEntries, compareCensus, verifyOfflineZip, formatReport, unsafeEntryName, main };

if (require.main === module) process.exitCode = main(process.argv.slice(2));
