// Shared filesystem owner for the three auxiliary NDJSON journals. Domain owners
// keep their own serialization chains, legacy readers/retention and action policy.
// No plaintext temporary files; no implicit key creation; a key lease belongs to
// one complete read/append/replacement operation, never to a warm count cache.
//
// 没开加密时的省读(155 号文 BS-02):整份检查过、或由我们自己刚追加完的明文日志,进程内记住它当时的
// 样子(大小、两个纳秒时间戳、卷与文件编号,外加首尾各 4 KiB 的原文)。下次一项不差,就只核对首尾、
// 不再从头扫一遍;有任何一项不同,回到整份检查。只有【追加】和【读取】用这条捷径;改写、归档、删除会
// 毁掉旧内容,照旧逐字节检查。开着加密时整条捷径不参与。
// 已知边界:Windows 的时间戳有粒度。别的程序若在我们追加后约 1 毫秒内、原地等长改写了中间的行,这几项可以
// 全都不变,下一次追加就认不出来(只会在后面接着写,不会毁掉任何一行)。
const WorkDataJournals = ((fsp, pathModule, cryptoApi) => {
  const MAX_RECORD_BYTES = 256 * 1024 * 1024;
  const MAX_CIPHER_RECORD_BYTES = WorkDataChunks.maxFileBytes(MAX_RECORD_BYTES) + 64;
  const EDGE_BYTES = 4 * 1024;
  const CACHE_MAX = 64, plainFiles = new Map(), recoveryGates = new Map(), pendingReservations = new Set(), recoveryTickets = new WeakMap();
  const fail = suffix => { throw Object.assign(new Error('work_data_journal.' + suffix), { code: 'work_data_journal.' + suffix, apiCode: 'work_data_journal.' + suffix, statusCode: 503 }); };
  const stampOf = stat => stat ? [stat.size, stat.mtimeNs, stat.ctimeNs, stat.dev, stat.ino].join('|') : 'missing';
  const volumeAndFile = stamp => stamp.split('|').slice(3).join('|');
  // A plain file that only became longer: somebody (mostly this program itself, writing the log) added rows behind the part that is
  // being read, and that part is what it was. Refusing it made one reading in five of a busy log fail. Writers still compare exactly.
  const sameOrLonger = (before, now) => now === before || before !== 'missing' && now !== 'missing'
    && volumeAndFile(before) === volumeAndFile(now) && Number(now.split('|')[0]) > Number(before.split('|')[0]);
  const fileStamp = async file => {
    try { return stampOf(await fsp.stat(file, { bigint: true })); }
    catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; }
  };
  // Some systems (Linux) change the time of a file a moment before its size when a row is added. In that moment the file looks as if it had
  // been written anew at the same length, so such a file is looked at a few times more. It stays refused when it does not become longer.
  const settledStamp = async (before, look) => {
    let now = await look();
    for (let again = 0; again < 5 && now !== before && volumeAndFile(now) === volumeAndFile(before) && now.split('|')[0] === before.split('|')[0]; again++) {
      await new Promise(resolve => setTimeout(resolve, 2)); now = await look();
    }
    return now;
  };
  // Is the file what it was at `before`? A plain one (grows) may also have become longer; every other one compares exactly, and at once.
  const fits = async (file, before, grows) => grows ? sameOrLonger(before, await settledStamp(before, () => fileStamp(file))) : await fileStamp(file) === before;
  const rememberPlain = (key, value) => {
    plainFiles.delete(key); plainFiles.set(key, value);
    while (plainFiles.size > CACHE_MAX) plainFiles.delete(plainFiles.keys().next().value);
  };
  // First and last bytes of an open file; null when it shrank while being read.
  async function edgesOf(handle, size) {
    const length = Math.min(EDGE_BYTES, size);
    const part = async start => {
      const bytes = Buffer.alloc(length); let used = 0;
      while (used < length) {
        const { bytesRead } = await handle.read(bytes, used, length - used, start + used);
        if (!bytesRead) return null; used += bytesRead;
      }
      return bytes;
    };
    const head = await part(0), tail = head && await part(size - length);
    return tail ? { head, tail } : null;
  }
  // The first `size` bytes are what they were when `edges` was taken: nothing happened to the file, or it is a plain one that only became
  // longer and still begins and ends (at `size`) with the same bytes. A file that was written anew meanwhile is refused.
  const stillThere = async (handle, file, stamp, size, edges, strict) => {
    const looks = [async () => stampOf(await handle.stat({ bigint: true })), () => fileStamp(file)], now = [];
    for (const look of looks) now.push(strict ? await look() : await settledStamp(stamp, look));
    if (now.every(value => value === stamp)) return true;
    if (strict || !now.every(value => sameOrLonger(stamp, value))) return false;
    const again = await edgesOf(handle, size);
    return !!again && !!edges && again.head.equals(edges.head) && again.tail.equals(edges.tail);
  };
  // After a failed plain append: take away what it left, but only when that is a beginning of these very rows. Another process of the
  // program (an MCP child) may have added a row to the same log meanwhile; that one stays.
  const takeBack = async (file, from, rows) => {
    const ours = Buffer.from(rows.join('\n') + '\n', 'utf8'), handle = await fsp.open(file, 'r');
    let left; try { left = (await handle.stat()).size - from; if (left > 0 && left <= ours.length) left = (await readPart(handle, from, left)).equals(ours.subarray(0, left)) ? left : 0; else left = 0; } finally { await handle.close(); }
    if (left) await fsp.truncate(file, from);
  };
  const readPart = async (handle, start, length) => {
    const bytes = Buffer.alloc(length); let used = 0;
    while (used < length) { const { bytesRead } = await handle.read(bytes, used, length - used, start + used); if (!bytesRead) break; used += bytesRead; }
    return bytes.subarray(0, used);
  };
  // The same for a path, but only while it still names the file with exactly this stamp.
  async function readEdges(file, stamp) {
    let handle;
    try { handle = await fsp.open(file, 'r'); } catch { return null; }   // the complete pass reports the real error
    try {
      const stat = await handle.stat({ bigint: true });
      return stampOf(stat) === stamp ? await edgesOf(handle, Number(stat.size)) : null;
    } catch { return null; }
    finally { await handle.close().catch(() => {}); }
  }
  const candidate = line => {
    const trimmed = String(line).trim();
    if (!trimmed.startsWith('{')) return false;
    try { const row = JSON.parse(trimmed); return !!row && typeof row === 'object' && !Array.isArray(row) && Object.hasOwn(row, 'w'); }
    catch { return /^\{\s*"(?:w|\\u0077)"\s*:/i.test(trimmed); }
  };
  const authority = credential => credential.instanceId + ':' + cryptoApi.createHash('sha256').update(credential.key).digest('hex');
  // Classify/count physical records without keeping any key, string or line.
  // This pass can discover a late escaped/reordered w after a giant value before
  // the authentication pass allocates a sealed row. Giant ordinary legacy rows
  // acquire no new cap and require no row copy merely to prove their metadata.
  // `learned` optionally receives the first and last bytes of a committed plain file.
  async function readMetadata(file, learned = null) {
    let handle;
    try { handle = await fsp.open(file, 'r'); }
    catch (error) { if (error.code === 'ENOENT') return { count: 0, committedBytes: 0, tornBytes: 0, sealed: false, authStamp: '', stamp: 'missing' }; throw error; }
    try {
      const stamp = stampOf(await handle.stat({ bigint: true })), buffer = Buffer.alloc(64 * 1024), size = Number(stamp.split('|')[0]); let left = size;
      const edges = await edgesOf(handle, size);
      let probe = WorkDataRecords.lineProbe(), rowBytes = 0, count = 0, committedBytes = 0, sealed = false;
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, left), null); if (!bytesRead) break;
        left -= bytesRead;
        let start = 0;
        while (start < bytesRead) {
          const newline = buffer.indexOf(10, start), end = newline < 0 || newline >= bytesRead ? bytesRead : newline;
          const part = buffer.subarray(start, end); probe.feed(part); rowBytes += part.length;
          if (end === bytesRead) break;
          if (probe.reserved()) {
            sealed = true;
            if (rowBytes > MAX_CIPHER_RECORD_BYTES) fail('physical_record_limit');
          }
          count++; committedBytes += rowBytes + 1; rowBytes = 0; probe = WorkDataRecords.lineProbe(); start = end + 1;
        }
      }
      if (learned && !sealed && !rowBytes) learned.edges = await edgesOf(handle, committedBytes);
      if (left || !await stillThere(handle, file, stamp, size, edges, sealed || probe.reserved())) fail('source_changed');
      return { count, committedBytes, tornBytes: rowBytes, tornReserved: probe.reserved(), sealed, authStamp: '', stamp };
    } finally { await handle.close(); }
  }
  async function readPhysicalRow(handle, start, length) {
    if (length > MAX_CIPHER_RECORD_BYTES) fail('physical_record_limit');
    const bytes = Buffer.alloc(length); let used = 0;
    while (used < length) {
      const result = await handle.read(bytes, used, Math.min(64 * 1024, length - used), start + used);
      if (!result.bytesRead) fail('source_changed'); used += result.bytesRead;
    }
    return bytes.toString('utf8');
  }
  const withLease = async (host, work) => {
    let pending = null, failed = false;
    const owner = { credential: () => pending || (pending = WorkDataStore.acquireSnapshot(host.keys || WorkDataStore.requireKeys())) };
    try { return await work(owner); }
    catch (error) { failed = true; throw error; }
    finally {
      let lease;
      try { if (pending) lease = await pending; } catch { /* acquisition already failed */ }
      if (lease) { try { await lease.release(); } catch { if (!failed) fail('snapshot_release'); } }
    }
  };
  async function validateSealed(host, plain, ordinal) {
    if (!host.validateSealedLine) return;
    try { if (await host.validateSealedLine(plain, ordinal) !== true) fail('shape'); }
    catch (error) { if (String(error && error.code || '').startsWith('work_data')) throw error; fail('shape'); }
  }
  // Each physical LF consumes an ordinal, including blank/bad legacy rows.
  // Metadata never retains row bytes. A finite window copies ordinary rows in
  // bounded pieces only after their offsets are known; only sealed rows need a
  // complete bounded allocation for the existing authenticated codec.
  async function scan(file, host, owner, visit, refuseSealed = false, includeTorn = false, visitInvalidTorn = false, proof = null, sink = null, digestSink = false) {
    const metadata = proof || await readMetadata(file);
    if (metadata.sealed && refuseSealed) fail('downgrade_refused');
    if (!visit && !sink && !metadata.sealed && !(includeTorn && metadata.tornReserved)) return metadata;
    if (includeTorn && metadata.tornReserved && metadata.tornBytes > MAX_CIPHER_RECORD_BYTES) fail('physical_record_limit');
    const strict = metadata.sealed || metadata.tornReserved;
    if (!await fits(file, metadata.stamp, !strict)) fail('source_changed');
    if (metadata.stamp === 'missing') return metadata;
    const handle = await fsp.open(file, 'r'), buffer = Buffer.alloc(64 * 1024);
    let count = 0, committedBytes = 0, rowBytes = 0, authStamp = '', sealed = false, sealedTail = false, probe = WorkDataRecords.lineProbe();
    const size = metadata.committedBytes + metadata.tornBytes; let left = size;   // only what the first pass has classified
    const digest = visit || digestSink ? cryptoApi.createHash('sha256') : null;
    const output = part => { if (digestSink && !visit) digest.update(part); sink(part); };
    // `whole`: the row, when all of it is in the block that was just read. Fetching it from the disk once more, row by row, made reading
    // a log of a thousand rows take a thousand disk accesses: many seconds on a busy computer.
    const emit = async (reserved, committed, whole = null) => {
      let plain;
      if (reserved) {
        if (refuseSealed) fail('downgrade_refused');
        const raw = await readPhysicalRow(handle, committedBytes, rowBytes);
        if (!committed) { try { JSON.parse(raw); } catch { return; } }
        const credential = await owner.credential();
        plain = await WorkDataRecords.decodeRecordLine(raw, credential.key,
          { ...host.context, instanceId: credential.instanceId, ordinal: count }, MAX_RECORD_BYTES);
        await validateSealed(host, plain, count);
        if (!committed) sealedTail = true;
        sealed = true; authStamp = authority(credential);
      } else if (visit && whole) plain = whole.toString('utf8');
      else if (visit) {
        // Full maintenance visitors preserve the old full-row legacy semantics.
        const parts = []; let used = 0;
        while (used < rowBytes) {
          const part = Buffer.alloc(Math.min(64 * 1024, rowBytes - used));
          const { bytesRead } = await handle.read(part, 0, part.length, committedBytes + used);
          if (!bytesRead) fail('source_changed'); parts.push(part.subarray(0, bytesRead)); used += bytesRead;
        }
        plain = Buffer.concat(parts, rowBytes).toString('utf8');
      }
      if (visit) { digest.update(plain, 'utf8'); if (committed) digest.update('\n'); await visit(plain, count, committed); }
      if (sink) {
        if (reserved) output(Buffer.from(plain, 'utf8'));
        else if (whole) { if (whole.length) output(Buffer.from(whole)); }   // a copy: the block is used again
        else {
          let used = 0;
          while (used < rowBytes) {
            const part = Buffer.alloc(Math.min(64 * 1024, rowBytes - used));
            const { bytesRead } = await handle.read(part, 0, part.length, committedBytes + used);
            if (!bytesRead) fail('source_changed'); output(part.subarray(0, bytesRead)); used += bytesRead;
          }
        }
        if (committed) output(Buffer.from('\n'));
      }
    };
    try {
      const edges = await edgesOf(handle, size);
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, left), null); if (!bytesRead) break;
        left -= bytesRead;
        let start = 0;
        while (start < bytesRead) {
          const newline = buffer.indexOf(10, start), end = newline < 0 || newline >= bytesRead ? bytesRead : newline;
          const part = buffer.subarray(start, end); probe.feed(part); rowBytes += part.length;
          if (probe.reserved() && rowBytes > MAX_CIPHER_RECORD_BYTES) fail('physical_record_limit');
          if (end === bytesRead) break;
          await emit(probe.reserved(), true, part.length === rowBytes ? part : null);
          count++; committedBytes += rowBytes + 1; rowBytes = 0; probe = WorkDataRecords.lineProbe(); start = end + 1;
        }
      }
      if (includeTorn && rowBytes) await emit(probe.reserved(), false);
      if (left || !await stillThere(handle, file, metadata.stamp, size, edges, strict)) fail('source_changed');
      return { ...metadata, count, committedBytes, tornBytes: rowBytes, sealed, sealedTail, authStamp, digest: digest ? digest.digest('hex') : '' };
    } finally { await handle.close(); }
  }
  function create(host) {
    const file = () => typeof host.file === 'function' ? host.file() : host.file;
    if (!host.context || !WorkDataRecords.JOURNAL_KINDS.includes(host.context.kind)) fail('kind');
    const keyFor = target => target + '\u0000' + host.context.kind + '\u0000' + host.context.sessionId + '\u0000' + (host.context.runId || '');
    const recoveryPending = () => recoveryGates.has(keyFor(file()));
    const assertAdmission = target => {
      if (recoveryGates.has(keyFor(target))) fail('recovery_required');
      // Failure gates are never LRU-evicted. Pending writers reserve the same
      // bounded slots so independent file chains cannot overfill them on failure.
      if (recoveryGates.size + pendingReservations.size >= CACHE_MAX) fail('recovery_capacity');
    };
    const reserveWrite = target => {
      const key = keyFor(target);
      assertAdmission(target);
      if (pendingReservations.has(key)) fail('write_pending');
      pendingReservations.add(key);
      return () => pendingReservations.delete(key);
    };
    const isEnabled = async () => {
      try { return await host.enabled() === true; }
      catch { fail('switch_unavailable'); }
    };
    const auth = () => withLease(host, async owner => authority(await owner.credential()));
    const checkAuthority = async expected => withLease(host, async owner => {
      const enabled = await isEnabled();
      if (enabled || expected) { const credential = await owner.credential(); return !expected || expected === authority(credential); }
      return true;
    });
    // A complete pass just classified every byte as ordinary, committed plaintext.
    const learnPlain = (target, state, edges) => {
      const key = keyFor(target); plainFiles.delete(key);
      if (edges && !state.sealed && !state.tornBytes) rememberPlain(key, { count: state.count, committedBytes: state.committedBytes, stamp: state.stamp, ...edges });
    };
    // Same file, same stat tuple, same first and last bytes as when we last knew it. `seen`: the stamp the caller
    // just took. If that already differs, the file is not opened for its edges first; the complete pass opens it anyway.
    const knownPlain = async (target, seen = null) => {
      const key = keyFor(target), known = plainFiles.get(key);
      if (!known || seen !== null && seen !== known.stamp) return null;
      const edges = await readEdges(target, known.stamp);
      if (!edges || !edges.head.equals(known.head) || !edges.tail.equals(known.tail) || await fileStamp(target) !== known.stamp) return null;
      if (plainFiles.get(key) === known) rememberPlain(key, known);
      return known;
    };
    const plainState = known => ({ count: known.count, committedBytes: known.committedBytes, tornBytes: 0, tornReserved: false,
      sealed: false, authStamp: '', stamp: known.stamp });
    // After our own append the content is the known file plus exactly these bytes. Any other
    // size (a repaired or half-written tail, a second writer) is left for a complete pass.
    const learnAppend = async (target, before, rows, tip) => {
      const key = keyFor(target); plainFiles.delete(key);
      if (!before || before.tornBytes || !rows.length) return;
      const added = Buffer.from(rows.join('\n') + '\n', 'utf8'), stamp = await fileStamp(target).catch(() => 'missing');   // the row is committed; a failed stat must not say otherwise
      if (stamp === 'missing' || Number(stamp.split('|')[0]) !== before.committedBytes + added.length) return;
      // Still the file that was admitted (volume and file number), not another one renamed into its place meanwhile.
      // A file that this append created had no stamp before.
      if (before.stamp && before.stamp !== 'missing' && volumeAndFile(before.stamp) !== volumeAndFile(stamp)) return;
      // A plain row that itself carries the reserved key is refused by the next admission, as ever.
      for (const row of rows) { const probe = WorkDataRecords.lineProbe(); probe.feed(Buffer.from(row, 'utf8')); if (probe.reserved() || row.includes('\n')) return; }
      const join = (left, right) => Buffer.concat([left, right]);
      const head = before.head.length < EDGE_BYTES ? Buffer.from(join(before.head, added.subarray(0, EDGE_BYTES)).subarray(0, EDGE_BYTES)) : before.head;
      const tail = Buffer.from(join(before.tail, added.subarray(-EDGE_BYTES)).subarray(-EDGE_BYTES));
      rememberPlain(key, { count: before.count + rows.length, committedBytes: before.committedBytes + added.length, stamp, head, tail, tip });
    };
    const stateWithin = async (target, owner, enabled, complete = false) => {
      if (!enabled && !complete) { const known = await knownPlain(target); if (known) return plainState(known); }
      const stamp = await fileStamp(target);
      // Mutation admission authenticates current bytes. File stamps are useful
      // read-cache hints, never content proof (Windows can preserve all fields).
      // The plain shortcut above therefore also compares the first and last bytes, and
      // only admits an append, which cannot destroy a row. Rewrites pass `complete`.
      const learned = enabled ? null : {}, proof = await readMetadata(target, learned);
      if (!enabled && proof.tornReserved) fail('downgrade_refused');
      const result = await scan(target, host, owner, null, !enabled, true, false, proof);
      if (result.sealedTail) fail('sealed_tail_uncommitted');
      const after = await fileStamp(target);
      if (after !== stamp) fail('source_changed');
      const state = { ...result, stamp: after };
      learnPlain(target, state, learned && learned.edges);
      return state;
    };
    // A reusable operation owns one lazy key snapshot and switch value. Domain
    // chains may borrow it for preflight + mutation + append; never for a model turn.
    const withOperation = work => withLease(host, async owner => {
      owner.enabled = await isEnabled();
      if (owner.enabled) await owner.credential();
      return work(owner);
    });
    const within = (operation, work) => operation ? work(operation) : withOperation(work);
    // `complete` is for callers about to destroy the file: every byte is checked again.
    const preflight = (operation, { complete = false } = {}) => within(operation, async owner => {
      assertAdmission(file()); return stateWithin(file(), owner, owner.enabled, complete);
    });
    // What the domain attached to its last own plain append (for example the highest sequence),
    // while the file is still exactly what that append left. Otherwise undefined: read it again.
    const plainTip = operation => within(operation, async owner => {
      if (owner.enabled || recoveryPending()) return undefined;
      const known = await knownPlain(file()); return known ? known.tip : undefined;
    });
    // Select windows AFTER decryption; ciphertext expansion is never a capacity.
    // Each read pays one bounded metadata pass: Windows can preserve the full stat
    // tuple across an external in-place replacement. The legacy reader keeps its
    // original byte window, surrounded by real stamps; no O(tail) claim is made.
    const readWindow = (fullBytes, tailBytes, visit, includeInvalidTorn = false, legacyRead = null, operation = null, digestSink = false) => within(operation, async owner => {
      const target = file(), before = await fileStamp(target), cacheKey = keyFor(target);
      const legacyWindow = !visit && !digestSink && legacyRead;
      const learned = legacyWindow && !owner.enabled ? {} : null, known = learned && await knownPlain(target, before);
      const proof = known && known.stamp === before ? plainState(known) : await readMetadata(target, learned);
      if (!proof.sealed && !proof.tornReserved && legacyWindow) {
        const window = await legacyRead();
        if (await fileStamp(target) !== before) fail('source_changed');
        if (learned && learned.edges) learnPlain(target, proof, learned.edges);
        return { ...window, ...proof, stamp: before, authStamp: '' };
      }
      const chunks = []; let size = 0, droppedHead = false;
      const sink = visit ? null : part => {
        chunks.push(part); size += part.length;
        if (size > fullBytes) droppedHead = true;
        if (droppedHead) {
          while (chunks.length && size - chunks[0].length >= tailBytes) size -= chunks.shift().length;
          if (chunks.length && size > tailBytes) {
            const cut = size - tailBytes; chunks[0] = chunks[0].subarray(cut); size -= cut;
          }
        }
      };
      const result = await scan(target, host, owner, visit, false, true, includeInvalidTorn, proof, sink, digestSink);
      if (!await fits(target, before, !result.sealed && !result.tornReserved)) fail('source_changed');
      const gate = recoveryGates.get(cacheKey); let recoveryTicket;
      // Only explicit full visitors can attest that the domain rebuilt all state.
      if (gate && visit) {
        recoveryTicket = Object.freeze({});
        recoveryTickets.set(recoveryTicket, { key: cacheKey, gate, stamp: before, authStamp: result.authStamp, digest: result.digest });
      }
      return { text: visit ? '' : Buffer.concat(chunks, size).toString('utf8'), droppedHead, ...result, stamp: before, recoveryTicket };
    });
    // Opt-in stable disclosure proof hashes exactly the logical sink bytes from
    // this scan, including bytes discarded by a tail window. Revalidation scans
    // current bytes and acquires a fresh short lease; stat is only a cheap guard.
    const readProof = async (fullBytes, tailBytes) => {
      const target = file(), result = await readWindow(fullBytes, tailBytes, null, false, null, null, true);
      const expected = { digest: result.digest, authStamp: result.authStamp, stamp: result.stamp };
      // A plain file may have become longer since: the same first part is read again. `exact` is for a caller that deletes the file.
      const plain = !result.sealed && !result.tornReserved;
      const check = ({ exact = false } = {}) => withOperation(async owner => {
        const still = () => fits(target, expected.stamp, plain && !exact);
        if (file() !== target || !await still()) fail('source_changed');
        const current = await scan(target, host, owner, null, false, true, false, plain ? result : null, () => {}, true);
        if (current.digest !== expected.digest || current.authStamp !== expected.authStamp) fail('source_changed');
        if (!await still()) fail('source_changed');
      });
      return { ...result, check };
    };
    const stage = async (target, rows, startOrdinal, credential) => {
      await fsp.mkdir(pathModule.dirname(target), { recursive: true });
      const temp = target + '.sealed-stage-' + cryptoApi.randomBytes(12).toString('hex');
      let output, complete = false;
      try {
        output = await fsp.open(temp, 'wx', 0o600);
        for (let index = 0; index < rows.length; index++) {
          await validateSealed(host, rows[index], startOrdinal + index);
          const factory = WorkDataRecords.encodeRecordFactory(rows[index], credential.key,
            { ...host.context, instanceId: credential.instanceId, ordinal: startOrdinal + index }, MAX_RECORD_BYTES);
          try {
            for await (const part of factory()) {
              const bytes = Buffer.from(part); let offset = 0;
              while (offset < bytes.length) {
                const result = await output.write(bytes, offset, bytes.length - offset, null);
                if (!result.bytesWritten) fail('short_write'); offset += result.bytesWritten;
              }
            }
          } finally { factory.dispose(); }
        }
        await output.close(); output = null; complete = true; return temp;
      } finally {
        if (output) await output.close().catch(() => {});
        if (!complete) await fsp.unlink(temp).catch(() => {});
      }
    };
    const copyStage = async (target, temp) => {
      const input = await fsp.open(temp, 'r'); let output;
      try {
        output = await fsp.open(target, 'a'); const buffer = Buffer.alloc(64 * 1024);
        for (;;) {
          const { bytesRead } = await input.read(buffer, 0, buffer.length, null); if (!bytesRead) break;
          let offset = 0;
          while (offset < bytesRead) {
            const result = await output.write(buffer, offset, bytesRead - offset, null);
            if (!result.bytesWritten) fail('short_write'); offset += result.bytesWritten;
          }
        }
      } finally { if (output) await output.close(); await input.close(); }
    };
    // Callers serialize this owner with their existing append/rewrite chain.
    const append = (rows, legacyAppend, operation = null, tip = undefined) => within(operation, async owner => {
      const target = file(), enabled = owner.enabled;
      assertAdmission(target);
      const state = await stateWithin(target, owner, enabled);
      if (!enabled) {
        const known = plainFiles.get(keyFor(target)), empty = Buffer.alloc(0);
        const before = state.committedBytes + state.tornBytes === 0 ? { count: 0, committedBytes: 0, tornBytes: 0, head: empty, tail: empty }
          : known && known.stamp === state.stamp ? known : null;
        plainFiles.delete(keyFor(target));   // a failed append leaves nothing remembered
        // Half a last row (power cut, full disk): cut it off, or the next row is welded to it and both are lost.
        if (state.tornBytes) await fsp.truncate(target, state.committedBytes);
        // A full disk may have taken the first rows of a batch. Take them back, or the next try writes them a second time.
        try { await legacyAppend(); }
        catch (error) { await takeBack(target, state.committedBytes, rows).catch(() => {}); throw error; }
        await learnAppend(target, before, rows, tip);
        return { sealed: false, authStamp: '' };
      }
      const credential = await owner.credential(), releaseReservation = reserveWrite(target);
      let temp;
      try {
        temp = await stage(target, rows, state.count, credential);
        if (await fileStamp(target) !== state.stamp) fail('source_changed');
        if (state.tornBytes) await fsp.truncate(target, state.committedBytes);
        try { await copyStage(target, temp); }
        catch (error) {
          // A failed batch must not leave its first complete rows for an inbox
          // retry to duplicate. The caller owns the per-file serialization chain.
          // A second filesystem failure during rollback is diagnosed separately;
          // neither this layer nor its caller replays an already executed action.
          try { await fsp.truncate(target, state.committedBytes); }
          catch (rollbackError) {
            pendingReservations.delete(keyFor(target));
            recoveryGates.set(keyFor(target), Object.freeze({}));
            try { if (host.onRollbackFailure) host.onRollbackFailure(rollbackError); } catch { /* diagnostics */ }
            fail('recovery_required');
          }
          throw error;
        }
        return { sealed: true, authStamp: authority(credential) };
      }
      finally { if (temp) await fsp.unlink(temp).catch(() => {}); releaseReservation(); }
    });
    const replace = (rows, legacyReplace, operation = null) => within(operation, async owner => {
      const target = file(), enabled = owner.enabled;
      assertAdmission(target);
      const state = await stateWithin(target, owner, enabled, true);
      plainFiles.delete(keyFor(target));
      if (!enabled) { await legacyReplace(); return { sealed: false, authStamp: '' }; }
      const credential = await owner.credential(), releaseReservation = reserveWrite(target);
      let temp;
      try {
        temp = await stage(target, rows, 0, credential);
        if (await fileStamp(target) !== state.stamp) fail('source_changed');
        const factory = async function* () {
          const input = await fsp.open(temp, 'r'); const buffer = Buffer.alloc(64 * 1024);
          try {
            for (;;) { const { bytesRead } = await input.read(buffer, 0, buffer.length, null); if (!bytesRead) break; yield Buffer.from(buffer.subarray(0, bytesRead)); }
          } finally { await input.close(); }
        };
        await host.writeJson(target, factory, { stream: true });
        return { sealed: rows.length > 0, authStamp: rows.length ? authority(credential) : '' };
      } finally { if (temp) await fsp.unlink(temp).catch(() => {}); releaseReservation(); }
    });
    const acknowledgeRecovery = (ticket, operation = null) => within(operation, async owner => {
      const proof = ticket && recoveryTickets.get(ticket), key = keyFor(file());
      if (!proof || proof.key !== key || proof.gate !== recoveryGates.get(key)) fail('recovery_ticket');
      if (await fileStamp(file()) !== proof.stamp) fail('source_changed');
      if (proof.authStamp && authority(await owner.credential()) !== proof.authStamp) fail('recovery_key_changed');
      const current = await scan(file(), host, owner, () => {}, false, true);
      if (current.digest !== proof.digest || current.authStamp !== proof.authStamp) fail('recovery_changed');
      if (await fileStamp(file()) !== proof.stamp) fail('source_changed');
      recoveryGates.delete(key); recoveryTickets.delete(ticket);
    });
    return Object.freeze({ append, replace, readWindow, readProof, withOperation, preflight, plainTip, checkAuthority, recoveryPending, acknowledgeRecovery, authStamp: auth, metadataProof: () => readMetadata(file()),
      fileStamp: () => fileStamp(file()), forget: () => plainFiles.delete(keyFor(file())) });
  }
  return Object.freeze({ create, candidate, MAX_RECORD_BYTES });
})(require('node:fs/promises'), require('node:path'), require('node:crypto'));
