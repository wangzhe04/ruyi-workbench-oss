// The backup file of 3.2 (docs/architecture/data-backup.md): a normal tar in gzip, optionally wrapped in frames that
// are encrypted with a password. This module knows bytes only: no data folder, no maintenance gate, no routes.
// Everything is streamed; memory is bounded by one frame, one small file and the index.
const DataBackupFormat = ((io, nodeStream, zip, cryptoApi, textModule) => {
  const FORMAT = 1, KIND = 'ruyi-data-backup', MAGIC = 'RUYI-BACKUP-1 ';
  const MANIFEST = 'ruyi-backup/manifest.json', README = 'ruyi-backup/README.txt', INDEX = 'ruyi-backup/index.ndjson', END = 'ruyi-backup/end.json', SECRETS = 'ruyi-backup/secrets.json';
  const FRAME = 1024 * 1024, HEADER_MAX = 4096, SMALL_ENTRY = 64 * 1024 * 1024;
  const KDF = Object.freeze({ name: 'scrypt', N: 131072, r: 8, p: 1 });
  const fail = (suffix, details = {}, cause) => { const code = 'data_backup.' + suffix;
    throw Object.assign(new Error(code, cause === undefined ? undefined : { cause }), { code, apiCode: code, statusCode: 409, params: details }); };
  const known = error => String(error?.code || '').startsWith('data_backup.');
  const passwordOk = value => typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value) <= 1024 && Buffer.from(value).toString('utf8') === value;

  // ── names ──────────────────────────────────────────────────────────────────────────────────────────────────────
  // A path from a backup file is foreign input: it must stay below the folder it is unpacked into on Windows too.
  // Only what could leave it is refused. Names like aux.md are legal files here (Node opens them by the long form),
  // and a rule that is stricter than the file system would make a backup that cannot be restored.
  function safeName(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 4096 && !/[\x00-\x1f<>:"|?*\\]/.test(value)
      && value.split('/').every(part => part && part !== '.' && part !== '..');
  }
  const foldName = value => value.toLowerCase();       // Windows keeps composed and decomposed letters apart

  // ── tar ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const octal = (value, width) => value.toString(8).padStart(width - 1, '0') + '\0';
  function block(name, size, mtimeMs, type) {
    const head = Buffer.alloc(512);
    head.write(name, 0, 100, 'utf8'); head.write(octal(type === '5' ? 0o755 : 0o644, 8), 100); head.write(octal(0, 8), 108); head.write(octal(0, 8), 116);
    head.write(octal(size > 0o77777777777 ? 0 : size, 12), 124); head.write(octal(Math.max(0, Math.floor(mtimeMs / 1000)), 12), 136);
    head.write('        ', 148); head.write(type, 156); head.write('ustar\0' + '00', 257);
    let sum = 0; for (const byte of head) sum += byte;
    head.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    return head;
  }
  const padding = size => Buffer.alloc((512 - size % 512) % 512);
  function paxRecord(key, value) {
    const rest = ' ' + key + '=' + value + '\n', bytes = Buffer.byteLength(rest);
    let length = bytes + 1; while (String(length).length + bytes !== length) length = String(length).length + bytes;
    return length + rest;
  }
  function header(name, size, mtimeMs, type = '0') {
    const full = type === '5' ? name + '/' : name, wide = Buffer.byteLength(full) > 100 || /[^\x20-\x7e]/.test(full), big = size > 0o77777777777;
    if (!wide && !big) return block(full, size, mtimeMs, type);
    const pax = Buffer.from((wide ? paxRecord('path', full) : '') + (big ? paxRecord('size', String(size)) : ''));
    return Buffer.concat([block('PaxHeaders/entry', pax.length, mtimeMs, 'x'), pax, padding(pax.length), block(wide ? 'entry' : full, size, mtimeMs, type)]);
  }
  const entry = (name, body, mtimeMs) => { const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body); return Buffer.concat([header(name, bytes.length, mtimeMs), bytes, padding(bytes.length)]); };
  const tarEnd = () => Buffer.alloc(1024);

  // Reads whole blocks from any chunked source. take(n) returns exactly n bytes; each(n, visit) does not collect them.
  function reader(source) {
    const iterator = source[Symbol.asyncIterator](); let rest = Buffer.alloc(0), ended = false;
    const more = async () => { while (!rest.length && !ended) { const next = await iterator.next(); if (next.done) ended = true; else rest = next.value; } return rest.length > 0; };
    async function each(size, visit) {
      while (size > 0) {
        if (!await more()) fail('truncated');
        const part = rest.subarray(0, Math.min(size, rest.length)); rest = rest.subarray(part.length); size -= part.length;
        if (visit) await visit(part);
      }
    }
    async function take(size) { const parts = []; await each(size, part => { parts.push(part); }); return parts.length === 1 ? Buffer.from(parts[0]) : Buffer.concat(parts, size); }
    return { each, take, more, async drain() { while (await more()) rest = Buffer.alloc(0); }, async close() { await iterator.return?.(); } };
  }
  const text = (bytes, start, length) => { const end = bytes.indexOf(0, start); return bytes.toString('utf8', start, end < 0 || end > start + length ? start + length : end); };
  async function* readTar(source) {
    const input = reader(source); let pax = {};
    try {
      for (;;) {
        const head = await input.take(512);
        if (head.every(byte => byte === 0)) { await input.drain(); return; }
        const stored = parseInt(text(head, 148, 8).trim(), 8); let sum = 0;
        for (let n = 0; n < 512; n++) sum += n >= 148 && n < 156 ? 32 : head[n];
        if (sum !== stored) fail('damaged', { where: 'tar-header' });
        const type = String.fromCharCode(head[156] || 48), sizeField = text(head, 124, 12).trim();
        if (!/^[0-7]{1,12}$/.test(sizeField)) fail('damaged', { where: 'tar-size' });
        if (type === 'x') {
          const size = parseInt(sizeField, 8); if (size > 64 * 1024) fail('damaged', { where: 'tar-extension' });
          const bytes = await input.take(size); await input.each((512 - size % 512) % 512); pax = {};
          for (let at = 0; at < bytes.length;) {
            const space = bytes.indexOf(32, at), length = Number(bytes.toString('ascii', at, space));
            if (space < 0 || !Number.isSafeInteger(length) || length < 5 || at + length > bytes.length) fail('damaged', { where: 'tar-extension' });
            const record = bytes.toString('utf8', space + 1, at + length - 1), equals = record.indexOf('=');
            pax[record.slice(0, equals)] = record.slice(equals + 1); at += length;
          }
          continue;
        }
        if (type !== '0' && type !== '5') fail('damaged', { where: 'tar-type' });
        const name = pax.path || text(head, 0, 100), size = pax.size === undefined ? parseInt(sizeField, 8) : Number(pax.size); pax = {};
        if (!Number.isSafeInteger(size) || size < 0 || type === '5' && size) fail('damaged', { where: 'tar-size' });
        let used = false;
        const once = work => async (...args) => { if (used) fail('damaged', { where: 'reader' }); used = true; const value = await work(...args); await input.each((512 - size % 512) % 512); return value; };
        const row = { name: type === '5' ? name.replace(/\/$/, '') : name, directory: type === '5', size,
          bytes: once(() => { if (size > SMALL_ENTRY) fail('damaged', { where: 'entry-size' }); return input.take(size); }), each: once(visit => input.each(size, visit)) };
        yield row;
        if (!used) await row.each(null);
      }
    } finally { await input.close(); }
  }

  // ── password ───────────────────────────────────────────────────────────────────────────────────────────────────
  async function derive(password, salt, kdf) {
    const master = await new Promise((resolve, reject) => cryptoApi.scrypt(password, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r },
      (error, key) => error ? reject(error) : resolve(key)));
    const part = (label, size) => Buffer.from(cryptoApi.hkdfSync('sha256', master, salt, 'ruyi-backup-1:' + label, size));
    try { return { key: part('data', 32), check: part('check', 16).toString('hex') }; } finally { master.fill(0); }
  }
  // Nonce = frame number, and a different first byte for the last frame. The key is new for every file (random salt).
  const nonceOf = (number, last) => { const nonce = Buffer.alloc(12); nonce[0] = last ? 1 : 0; nonce.writeBigUInt64BE(BigInt(number), 4); return nonce; };
  async function sealer(password) {
    if (!passwordOk(password)) fail('password_invalid');
    const salt = cryptoApi.randomBytes(32), { key, check } = await derive(password, salt, KDF);
    const line = Buffer.from(MAGIC + JSON.stringify({ kind: KIND, format: FORMAT, kdf: { ...KDF, salt: salt.toString('hex') }, cipher: 'aes-256-gcm', frame: FRAME, check }) + '\n');
    let number = 0;
    const frame = (plain, last) => {
      const cipher = cryptoApi.createCipheriv('aes-256-gcm', key, nonceOf(number++, last)); cipher.setAAD(line);
      const size = Buffer.alloc(4); size.writeUInt32BE(plain.length);
      return Buffer.concat([size, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    };
    return async function* (source) {
      try {
        yield line; let held = [], used = 0;
        for await (const chunk of source) {
          held.push(chunk); used += chunk.length;
          while (used > FRAME) { const all = Buffer.concat(held, used); yield frame(all.subarray(0, FRAME), false); held = [all.subarray(FRAME)]; used -= FRAME; }
        }
        yield frame(Buffer.concat(held, used), true);
      } finally { key.fill(0); }
    };
  }
  function parseHeader(line) {
    let value; try { value = JSON.parse(line.slice(MAGIC.length)); } catch { fail('damaged', { where: 'header' }); }
    const kdf = value?.kdf;
    if (value?.kind !== KIND || value.cipher !== 'aes-256-gcm' || kdf?.name !== 'scrypt' || !/^[a-f0-9]{64}$/.test(kdf.salt || '') || !/^[a-f0-9]{32}$/.test(value.check || '')) fail('damaged', { where: 'header' });
    if (value.format !== FORMAT) fail('format_newer', { format: String(value.format) });
    // Bounds before the expensive derivation: a foreign file must not choose gigabytes of memory.
    if (!Number.isSafeInteger(kdf.N) || kdf.N < 16384 || kdf.N > 1048576 || (kdf.N & (kdf.N - 1)) || kdf.r !== 8 || kdf.p !== 1 || value.frame !== FRAME) fail('damaged', { where: 'header' });
    return value;
  }
  async function* unseal(source, line, value, password) {
    if (!passwordOk(password)) fail('password_wrong');
    const { key, check } = await derive(password, Buffer.from(value.kdf.salt, 'hex'), value.kdf), aad = Buffer.from(line + '\n');
    if (!cryptoApi.timingSafeEqual(Buffer.from(check), Buffer.from(value.check))) { key.fill(0); fail('password_wrong'); }
    const input = reader(source);
    try {
      for (let number = 0; ; number++) {
        if (!await input.more()) fail('truncated');
        const size = (await input.take(4)).readUInt32BE(0); if (size > FRAME) fail('damaged', { where: 'frame' });
        const body = await input.take(size + 16), last = !await input.more();
        const open = end => { const decipher = cryptoApi.createDecipheriv('aes-256-gcm', key, nonceOf(number, end)); decipher.setAAD(aad); decipher.setAuthTag(body.subarray(size));
          try { return Buffer.concat([decipher.update(body.subarray(0, size)), decipher.final()]); } catch { return null; } };
        const plain = open(last); if (!plain) fail(last && open(false) ? 'truncated' : 'damaged', { where: 'frame' });
        yield plain; if (last) return;
      }
    } finally { key.fill(0); await input.close(); }
  }

  // ── files ──────────────────────────────────────────────────────────────────────────────────────────────────────
  // Writes the tar produced by `body` (an async generator of buffers) into a new file and flushes it.
  async function write(file, body, { password, signal } = {}) {
    const wrap = password === undefined ? null : await sealer(password);
    const handle = await io.open(file, 'wx', 0o600);
    try {
      const sink = async source => { for await (const chunk of source) for (let at = 0; at < chunk.length;) at += (await handle.write(chunk, at, chunk.length - at, null)).bytesWritten; };
      await nodeStream.pipeline([body, zip.createGzip({ level: 1, chunkSize: 256 * 1024 }), ...(wrap ? [wrap] : []), sink], { signal });
      await handle.sync();
    } finally { await handle.close(); }
  }
  // The first bytes say what a file is, without a password and without reading the rest.
  async function probe(file) {
    const handle = await io.open(file, 'r');
    try {
      const stat = await handle.stat(); if (!stat.isFile()) fail('not_a_backup');
      const bytes = Buffer.alloc(HEADER_MAX), { bytesRead } = await handle.read(bytes, 0, HEADER_MAX, 0), start = bytes.subarray(0, bytesRead);
      if (start.toString('latin1', 0, MAGIC.length) === MAGIC) {
        const end = start.indexOf(10); if (end < 0) fail('damaged', { where: 'header' });
        const line = start.toString('utf8', 0, end); return { encrypted: true, size: stat.size, line, value: parseHeader(line), skip: end + 1 };
      }
      if (start[0] === 0x1f && start[1] === 0x8b) return { encrypted: false, size: stat.size, skip: 0 };
      if (start.toString('utf8').includes('"ruyi-work-data-recovery"')) fail('old_package');
      return fail('not_a_backup');
    } finally { await handle.close(); }
  }
  async function* readFile(file, start, onBytes) {
    const handle = await io.open(file, 'r');
    try {
      for (let at = start; ;) {
        const bytes = Buffer.allocUnsafe(FRAME), { bytesRead } = await handle.read(bytes, 0, FRAME, at);
        if (!bytesRead) return; at += bytesRead; onBytes?.(at); yield bytes.subarray(0, bytesRead);
      }
    } finally { await handle.close(); }
  }
  async function* unzip(source) {
    // Fed by hand: a consumer that stops early must also end the file read behind this, without waiting for more input.
    const gunzip = zip.createGunzip({ chunkSize: 256 * 1024 }); let stop = false, wake = () => {};
    gunzip.on('drain', () => wake()); gunzip.on('close', () => wake());
    const feeding = (async () => {
      for await (const chunk of source) {
        if (stop) return;
        if (!gunzip.write(chunk) && !gunzip.destroyed) await new Promise(resolve => { wake = resolve; });
        if (stop) return;
      }
      gunzip.end();
    })().catch(error => { gunzip.destroy(error); });
    try { for await (const chunk of gunzip) yield chunk; }
    catch (error) { if (known(error)) throw error; if (error?.code === 'Z_BUF_ERROR') fail('truncated', {}, error); if (/^Z_/.test(error?.code || '')) fail('damaged', { where: 'gzip' }, error); throw error; }
    finally { stop = true; gunzip.destroy(); await feeding; }
  }
  // Walks a whole backup. visit(entry) sees every entry between manifest and index and may consume its bytes once.
  // Returns only when manifest, index and end agree; anything else throws, so a caller can never take half a backup.
  async function walk(file, { password, onManifest, visit, onBytes, stopAfterManifest = false } = {}) {
    const start = await probe(file), raw = readFile(file, start.skip, onBytes);
    if (start.encrypted && password === undefined) fail('password_needed');
    const source = unzip(start.encrypted ? unseal(raw, start.line, start.value, password) : raw);
    let manifest = null, index = null, end = null, secrets = null, number = 0;
    const json = async row => { try { return JSON.parse((await row.bytes()).toString('utf8')); } catch (error) { if (known(error)) throw error; return fail('damaged', { where: row.name }); } };
    for await (const row of readTar(source)) {
      if (end) fail('damaged', { where: 'after-end' });
      if (!manifest) {
        if (row.name !== MANIFEST) fail('not_a_backup');
        manifest = await json(row); if (manifest?.kind !== KIND) fail('not_a_backup'); if (manifest.format !== FORMAT) fail('format_newer', { format: String(manifest.format) });
        await onManifest?.(manifest); if (stopAfterManifest) return { manifest };
      } else if (row.name === README) { await row.each(null); }
      else if (row.name === END) { end = await json(row); }
      else if (row.name === INDEX) { if (index) fail('damaged', { where: 'index' }); const reader = indexReader(); await row.each(part => { reader.push(part); }); index = reader.end(); }
      else if (row.name === SECRETS && start.encrypted) { secrets = await json(row); }
      else {
        if (index || !safeName(row.name) || !/^(?:data|components)\//.test(row.name)) fail('damaged', { where: 'name' });
        row.number = number++; await visit?.(row);
      }
    }
    if (!manifest) fail('not_a_backup');
    if (!index || !end) fail('truncated');
    if (end.index !== index.sha256 || end.files !== index.files.size || end.bytes !== index.bytes) fail('damaged', { where: 'end' });
    return { manifest, index, end, secrets };
  }
  // Index rows: {p,s,h,m} a file, {d} an empty folder, {x} a path that was deleted while the backup was made.
  const indexText = (files, directories, dropped) => [...files].map(([p, row]) => JSON.stringify({ p, s: row.size, h: row.sha256, m: row.mtimeMs }))
    .concat(directories.map(d => JSON.stringify({ d })), dropped.map(x => JSON.stringify({ x }))).map(line => line + '\n').join('');
  // Read line by line: the index of some hundred thousand files is larger than what other entries may be.
  function indexReader() {
    const files = new Map(), directories = [], dropped = new Set(), names = new Set(), hash = cryptoApi.createHash('sha256'), decoder = new textModule.StringDecoder('utf8'); let total = 0, rest = '';
    const damaged = () => fail('damaged', { where: 'index' });
    function take(line) {
      if (!line) return;
      let row; try { row = JSON.parse(line); } catch { damaged(); }
      const name = row.p ?? row.d ?? row.x; if (!safeName(name) || !/^(?:data|components)\//.test(name)) damaged();
      if (row.x !== undefined) { dropped.add(name); return; }
      const folded = foldName(name); if (names.has(folded)) fail('names_collide', { name }); names.add(folded);
      if (row.d !== undefined) { directories.push(name); return; }
      if (!Number.isSafeInteger(row.s) || row.s < 0 || !/^[a-f0-9]{64}$/.test(row.h || '') || !Number.isFinite(row.m)) damaged();
      files.set(name, { size: row.s, sha256: row.h, mtimeMs: row.m }); total += row.s;
    }
    const push = part => { hash.update(part); const lines = (rest + decoder.write(part)).split('\n'); rest = lines.pop(); if (rest.length > 1024 * 1024) damaged(); lines.forEach(take); };
    function end() {
      take(rest + decoder.end());
      // A name cannot be a file and a folder at once; such a backup could not be unpacked.
      const folded = new Set([...files.keys()].map(foldName)), clear = new Set();
      for (const name of names) for (let end = name.lastIndexOf('/'); end > 0; end = name.lastIndexOf('/', end - 1)) { const dir = name.slice(0, end); if (clear.has(dir)) break; if (folded.has(dir)) fail('names_collide', { name: dir }); clear.add(dir); }
      return { files, directories, dropped, bytes: total, sha256: hash.digest('hex') };
    }
    return { push, end };
  }
  const parseIndex = bytes => { const reader = indexReader(); reader.push(bytes); return reader.end(); };
  // Every entry that counts was seen with exactly this size and content, and nothing unexplained was in the file.
  function compare(index, seen) {
    for (const [name, row] of index.files) { const got = seen.get(name); if (!got || got.size !== row.size || got.sha256 !== row.sha256) fail('damaged', { where: 'content', name }); }
    for (const name of seen.keys()) if (!index.files.has(name) && !index.dropped.has(name)) fail('damaged', { where: 'unlisted', name });
  }
  // Read the finished file back completely and compare every hash with its own index. `last` tells which entry of a name
  // counts (the later one), so that whoever unpacks writes only those.
  async function verify(file, options = {}) {
    const seen = new Map(), last = new Map();
    const result = await walk(file, { ...options, visit: async row => {
      if (row.directory) return;
      const hash = cryptoApi.createHash('sha256'); await row.each(part => { options.signal?.throwIfAborted(); hash.update(part); });
      seen.set(row.name, { size: row.size, sha256: hash.digest('hex') }); last.set(row.name, row.number);
    } });
    compare(result.index, seen); return { ...result, last };
  }
  return Object.freeze({ FORMAT, KIND, MANIFEST, README, INDEX, END, SECRETS, fail, passwordOk, safeName, foldName, header, padding, entry, tarEnd, readTar, write, probe, walk, verify, compare, indexText, parseIndex });
})(require('node:fs/promises'), require('node:stream/promises'), require('node:zlib'), require('node:crypto'), require('node:string_decoder'));
