'use strict';
// Reading a ZIP by its own list of files: what the check program compares the extracted folder with. Built-in modules only,
// because it has to work when the Ruyi package is broken. Zip64 ends and sizes are understood.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');

function read(fd, length, position) {
  const bytes = Buffer.alloc(length);
  let at = 0;
  while (at < length) { const n = fs.readSync(fd, bytes, at, length - at, position + at); if (!n) throw Error('short zip'); at += n; }
  return bytes;
}
function entries(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, tail = read(fd, Math.min(size, 65557), size - Math.min(size, 65557));
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { end = i; break; }
    if (end < 0) throw Error('not a zip');
    let total = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16);
    if (total === 0xffff || length === 0xffffffff || start === 0xffffffff) {
      const locator = read(fd, 20, size - tail.length + end - 20);
      if (locator.readUInt32LE(0) !== 0x07064b50) throw Error('bad zip64');
      const big = read(fd, 56, Number(locator.readBigUInt64LE(8)));
      total = Number(big.readBigUInt64LE(32)); length = Number(big.readBigUInt64LE(40)); start = Number(big.readBigUInt64LE(48));
    }
    const list = read(fd, length, start), out = [];
    for (let at = 0, i = 0; i < total; i++) {
      if (list.readUInt32LE(at) !== 0x02014b50) throw Error('bad zip list');
      const method = list.readUInt16LE(at + 10), nameLength = list.readUInt16LE(at + 28), extraLength = list.readUInt16LE(at + 30), commentLength = list.readUInt16LE(at + 32);
      let packed = list.readUInt32LE(at + 20), plain = list.readUInt32LE(at + 24), offset = list.readUInt32LE(at + 42);
      const name = list.toString('utf8', at + 46, at + 46 + nameLength);
      for (let x = at + 46 + nameLength, stop = x + extraLength; x + 4 <= stop; x += 4 + list.readUInt16LE(x + 2)) {
        if (list.readUInt16LE(x) !== 1) continue;
        let y = x + 4;
        const next = () => { const v = Number(list.readBigUInt64LE(y)); y += 8; return v; };
        if (plain === 0xffffffff) plain = next();
        if (packed === 0xffffffff) packed = next();
        if (offset === 0xffffffff) offset = next();
      }
      out.push({ name, method, packed, size: plain, offset, directory: name.endsWith('/') });
      at += 46 + nameLength + extraLength + commentLength;
    }
    return out;
  } finally { fs.closeSync(fd); }
}
// How the extracted folder differs from the list. A single top folder of the ZIP is the folder itself.
function compare(file, folder) {
  const files = entries(file).filter(e => !e.directory);
  const top = files.length && files.every(e => e.name.includes('/') && e.name.split('/')[0] === files[0].name.split('/')[0]) ? files[0].name.split('/')[0] + '/' : '';
  let missing = 0, wrongSize = 0;
  for (const e of files) {
    let stat = null;
    try { stat = fs.statSync(path.join(folder, e.name.slice(top.length))); } catch { /* not there */ }
    if (!stat) missing++; else if (stat.size !== e.size) wrongSize++;
  }
  // extra: files of the folder that the ZIP does not name. The ZIP of a smaller package leaves many.
  const named = new Set(files.map(e => e.name.slice(top.length).toLowerCase()));
  let extra = 0, seen = 0;
  const walk = (dir, under) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (seen >= 100000) return;
      if (e.isDirectory()) walk(path.join(dir, e.name), under + e.name + '/');
      else { seen++; if (!named.has((under + e.name).toLowerCase())) extra++; }
    }
  };
  walk(folder, '');
  return { files: files.length, missing, wrongSize, extra };
}
// Small ZIPs only (the check package itself, in its test).
function extract(file, target) {
  const fd = fs.openSync(file, 'r');
  try {
    for (const e of entries(file)) {
      const out = path.resolve(target, e.name);
      if (!out.startsWith(path.resolve(target) + path.sep)) throw Error('entry leaves the folder');
      if (e.directory) { fs.mkdirSync(out, { recursive: true }); continue; }
      const head = read(fd, 30, e.offset), data = read(fd, e.packed, e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.method === 8 ? zlib.inflateRawSync(data) : data);
    }
  } finally { fs.closeSync(fd); }
}
module.exports = { entries, compare, extract };
