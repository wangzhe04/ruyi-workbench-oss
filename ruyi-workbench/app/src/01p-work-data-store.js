// The one place that reads and writes whole-file JSON and text of the user (one file per record).
//
// Two rules live here and nowhere else:
//  1. Before a write the old file is read once more. When that fails, nothing is written: a file that another program holds
//     for a moment is never replaced by a list that only has the new entry.
//  2. A file of the withdrawn encryption (3.1) is never shown and never written over. The program holds no key; the way
//     out is Convert-Encrypted-Data.cmd.
const WorkDataStore = ((fsp, pathModule) => {
  const MAX_BINARY_BYTES = 256 * 1024 * 1024;
  // What a sealed file of 256 MiB could grow to. A binary record that is no gzip is read up to here, only to say what it is.
  const MAX_FILE_BYTES = 358985056;
  const fail = (suffix, statusCode) => {
    const error = new Error('work_data_store.' + suffix);
    error.code = 'work_data_store.' + suffix;
    error.apiCode = error.code;
    error.statusCode = statusCode || (suffix === 'shape' || suffix === 'schema' || suffix === 'sanitize' || suffix === 'validate' ? 400 : 503);
    throw error;
  };
  const refuseSealed = () => fail('downgrade_refused');
  // Until the last callers are gone: there is no key any more. Whoever still asks for one has met sealed data.
  const requireKeys = () => null;
  const acquireSnapshot = async () => refuseSealed();
  // workData is a reserved container marker. Match the JSON key token itself, including per-character unicode escapes; a
  // quoted example inside an ordinary text has escaped quotation marks and does not match.
  const containerMarker = rawText => /"(?:w|\\u0077)(?:o|\\u006[fF])(?:r|\\u0072)(?:k|\\u006[bB])(?:D|\\u0044)(?:a|\\u0061)(?:t|\\u0074)(?:a|\\u0061)"\s*:/.test(rawText);
  // The key token alone. JSON can spell this key only literally or with \uXXXX, so text without a match holds no container,
  // complete or cut off, and need not be parsed.
  const containerKey = /"(?:w|\\u0077)(?:o|\\u006[fF])(?:r|\\u0072)(?:k|\\u006[bB])(?:D|\\u0044)(?:a|\\u0061)(?:t|\\u0074)(?:a|\\u0061)"/;
  // On raw bytes viewed as latin1, in windows: a single string cannot hold a record beyond about 512 MB. The overlap is
  // longer than the longest spelling of the key (eight escapes and two quotes, 50 bytes).
  const holdsContainerKey = bytes => {
    for (let at = 0; at < bytes.length; at += 1 << 20) if (containerKey.test(bytes.latin1Slice(at, Math.min(bytes.length, at + (1 << 20) + 64)))) return true;
    return false;
  };
  // A note may talk about the reserved key in its text. Only what looks like an object, an array or a string is classified.
  const markdownPlaintext = (host, rawText) => host.legacyText === 'markdown' && !/^[\s\ufeff]*[\{\["]/.test(rawText);
  // '' = ordinary, 'sealed' = a complete container or the beginning of a large one, 'corrupt' = a container that was cut off.
  const sealedKind = (host, rawText) => {
    if (!containerKey.test(rawText) || markdownPlaintext(host, rawText)) return '';
    let parsed;
    try { parsed = JSON.parse(rawText); } catch { return /"workData"\s*:\s*3\b/.test(rawText) ? 'sealed' : containerMarker(rawText) ? 'corrupt' : ''; }
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.hasOwn(parsed, 'workData') ? 'sealed' : '';
  };
  const refuseSealedText = (host, rawText) => {
    const kind = sealedKind(host, rawText);
    if (kind) kind === 'sealed' ? refuseSealed() : fail('corrupt');
  };
  // Without reading a large file into memory. A split key, or a key followed by long white space, is kept across the pieces.
  const hasContainerMarker = async target => {
    const handle = await fsp.open(target, 'r');
    try {
      const buffer = Buffer.alloc(64 * 1024);
      let carry = '';
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (!bytesRead) return false;
        const chunk = carry + buffer.subarray(0, bytesRead).toString('latin1');
        if (containerMarker(chunk)) return true;
        let end = chunk.length;
        while (end > 0 && [32, 9, 13, 10].includes(chunk.charCodeAt(end - 1))) end--;
        carry = chunk.slice(Math.max(0, end - 80), end);
      }
    } finally { await handle.close(); }
  };
  // Rules 1 and 2. Gives back the old bytes (null: there is no file), so that the same write need not read them again.
  // atomicWriteJson does not make folders, therefore mkdir comes first. `other`: what begins like this is none of ours to judge.
  const guardWrite = async (host, target, other = () => false) => {
    await fsp.mkdir(pathModule.dirname(target), { recursive: true }).catch(() => {});
    let bytes;
    try { bytes = await fsp.readFile(target); }
    catch (error) {
      if (error && error.code === 'ENOENT') return null;
      if (host.chunked === true) throw error;   // these callers tell a held file (EBUSY) from a refusal by the code
      fail('storage_unavailable');
    }
    if (!other(bytes) && holdsContainerKey(bytes)) refuseSealedText(host, bytes.toString('utf8'));
    return bytes;
  };
  // One JSON object per file. settleOld: a write reads the old file first, so that a damaged one gets its copy before it is replaced.
  function create(host, { settleOld = false } = {}) {
    // host: { file(), prepare(value) -> value, defaultValue() -> value, writeJson(file, value), quarantine?, onCorrupt?(error) }
    const file = () => String(host.file());
    const prepare = value => {
      const next = host.prepare ? host.prepare(value) : value;
      if (!next || typeof next !== 'object' || Array.isArray(next)) fail('shape');
      return next;
    };
    const fallback = () => prepare(host.defaultValue ? host.defaultValue() : {});
    let corruptLogged = false;
    const corrupt = async error => {
      // quarantine:function keeps the copy itself (01 keepDamagedCopy: never over an earlier, different copy). When it cannot,
      // the read fails: a writer must not replace the only copy.
      // quarantine:true keeps a .corrupt copy as well as it can; size-aware, because the same bad file is read several times.
      // quarantine:false leaves the file alone, and the next write replaces it.
      if (typeof host.quarantine === 'function') await host.quarantine(file());
      else if (host.quarantine === true) {
        try {
          const target = file(), copy = target + '.corrupt';
          const [stat, prev] = await Promise.all([fsp.stat(target), fsp.stat(copy).catch(() => null)]);
          if (!prev || prev.size !== stat.size) await fsp.copyFile(target, copy);
        } catch { /* best effort */ }
      }
      if (!corruptLogged) { corruptLogged = true; try { if (host.onCorrupt) host.onCorrupt(error); } catch { /* diagnostics never block */ } }
      return fallback();
    };
    async function decode(rawText) {
      refuseSealedText(host, rawText);
      let parsed;
      try { parsed = JSON.parse(rawText.replace(/^\uFEFF/, '')); } catch (error) { return corrupt(error); }   // saved with Notepad: a byte order mark is no damage
      try { return prepare(parsed); } catch (error) { return corrupt(error); }
    }
    async function read() {
      let rawText;
      try { rawText = await fsp.readFile(file(), 'utf8'); }
      catch (error) { if (error && error.code === 'ENOENT') return fallback(); throw error; }   // a read that fails is an error, never "empty"
      return decode(rawText);
    }
    async function write(value) {
      const prepared = prepare(value), target = file(), old = await guardWrite(host, target);
      if (settleOld && old) await decode(old.toString('utf8'));
      await host.writeJson(target, prepared);
      return prepared;
    }
    return Object.freeze({ read, write, filePath: file });
  }
  // One text per file, byte for byte as the caller made it. A missing file is an ENOENT for the caller (create and createJson
  // give the default): the readers of a chat wait and try again on it.
  function createText(host) {
    const file = () => String(host.file());
    async function read() {
      const rawText = await fsp.readFile(file(), 'utf8');
      refuseSealedText(host, rawText);
      return rawText;
    }
    async function write(plainText) {
      if (typeof plainText !== 'string') fail('shape');
      const target = file();
      await guardWrite(host, target);
      await host.writeJson(target, plainText);
      return plainText;
    }
    return Object.freeze({ read, write, filePath: file });
  }
  // One gzip per file.
  const gzipMagic = bytes => bytes.length >= 3 && bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 8;
  function createBinary(host) {
    if (typeof host.validateLegacyBinary !== 'function') fail('binary_codec');
    if (!Number.isSafeInteger(host.maxBinaryBytes) || host.maxBinaryBytes < 1 || host.maxBinaryBytes > MAX_BINARY_BYTES) fail('binary_file_limit');
    const file = () => String(host.file());
    const plain = { sealed: false, enabled: false };
    // A pack is no sealed file, whatever words lie in it. Only one that is damaged and also holds the mark of a container is left alone.
    const damaged = (bytes, error) => !error?.gzipValidated && holdsContainerKey(bytes) && containerMarker(bytes.toString('latin1'));
    async function read() {
      const handle = await fsp.open(file(), 'r');
      let bytes;
      try {
        const prefix = Buffer.alloc(3), { bytesRead } = await handle.read(prefix, 0, 3, 0), { size } = await handle.stat();
        const limit = !gzipMagic(prefix.subarray(0, bytesRead)) ? MAX_FILE_BYTES : Number.isSafeInteger(host.legacyReadLimit) ? host.legacyReadLimit : Infinity;
        if (size > limit) fail('binary_file_limit');
        // Bounded: a file that grows meanwhile cannot make this read go beyond the limit.
        bytes = Buffer.alloc(size); let used = 0;
        while (used < size) {
          const next = await handle.read(bytes, used, Math.min(64 * 1024, size - used), used);
          if (!next.bytesRead) break;
          used += next.bytesRead;
        }
        if ((await handle.read(Buffer.alloc(1), 0, 1, used)).bytesRead) fail('binary_changed');
        bytes = bytes.subarray(0, used);
      } finally { await handle.close(); }
      if (!gzipMagic(bytes)) {
        if (holdsContainerKey(bytes)) refuseSealedText({}, bytes.toString('utf8'));
        host.validateLegacyBinary(Buffer.alloc(0), plain);   // the error of zlib itself: callers tell a damaged pack by it
        throw new Error('invalid gzip');
      }
      try { if (host.validateLegacyBinary(bytes, plain) !== true) throw new Error('invalid gzip'); }
      catch (error) { if (error && error.code === 'ERR_BUFFER_TOO_LARGE') fail('binary_decode_limit'); if (damaged(bytes, error)) fail('corrupt'); throw error; }
      return bytes;
    }
    async function write(bytes) {
      if (!Buffer.isBuffer(bytes) || !gzipMagic(bytes)) fail('binary_shape');
      const target = file(), old = await guardWrite(host, target, gzipMagic);
      if (old && gzipMagic(old) && holdsContainerKey(old)) try { host.validateLegacyBinary(old, plain); } catch (error) { if (damaged(old, error)) fail('corrupt'); }
      if (host.validateLegacyBinary(bytes, plain) !== true) fail('binary_shape');
      await host.writeJson(target, async function* () { yield bytes; }, { stream: true });   // the stream path keeps the raw bytes
      return bytes;
    }
    return Object.freeze({ read, write, filePath: file });
  }
  // The same steps as DurableJsonStore (shape, schema, sanitize, schema stamp, capacity, validate). capacity is applied here,
  // so that this module does not name 01-config.
  function createJson(host) {
    const schemaKey = String(host.schemaKey || 'schema');
    const schemaVersion = Number.isFinite(host.schemaVersion) ? host.schemaVersion : null;
    const applyCapacity = (value, rules) => {
      for (const rule of Array.isArray(rules) ? rules : []) {
        let target = value;
        for (const key of String((rule && rule.path) || '').split('.').filter(Boolean)) {
          target = target && typeof target === 'object' ? target[key] : null;
        }
        const max = Math.max(0, Math.floor(Number(rule && rule.max) || 0));
        if (!target || !max) continue;
        if (Array.isArray(target) && target.length > max) target.splice(0, target.length - max);
        else if (typeof target === 'object') {
          const keys = Object.keys(target);
          for (const key of keys.slice(0, Math.max(0, keys.length - max))) delete target[key];
        }
      }
      return value;
    };
    const prepare = raw => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('shape');
      const actual = raw[schemaKey];
      if (schemaVersion !== null && actual !== schemaVersion && (host.strictRead === true || actual !== undefined)) fail('schema');
      let value;
      try { value = JSON.parse(JSON.stringify(raw)); } catch { fail('shape'); }
      if (typeof host.sanitize === 'function') value = host.sanitize(value);
      if (!value || typeof value !== 'object' || Array.isArray(value)) fail('sanitize');
      if (schemaVersion !== null) value[schemaKey] = schemaVersion;
      applyCapacity(value, host.capacity);
      if (typeof host.validate === 'function' && host.validate(value) !== true) fail('validate');
      return value;
    };
    return create({ ...host, prepare }, { settleOld: true });
  }
  return Object.freeze({ create, createJson, createText, createBinary, hasContainerMarker, refuseSealed, requireKeys, acquireSnapshot });
})(require('node:fs/promises'), require('node:path'));
