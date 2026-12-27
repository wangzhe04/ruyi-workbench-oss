// Files with one JSON row per line that only grow: the log, the inbox and the decisions of the steward, the events of a team
// run, the history of the scheduled tasks. The domain keeps its own chain, its own text and its own way to append; here are
// the rules that all of them share:
//  - half a last row (power cut, full disk) is cut off before the next row is written, or both are lost;
//  - a batch that was only partly written is taken back, or the next try writes its first rows a second time;
//  - refuse to display encrypted records or change a file containing them.
//  - a file that only became longer while it was read is no error; deletion and replacement require an exact match.
//
// 省读(155 号文 BS-02):整份检查过、或由我们自己刚追加完的日志,进程内记住它当时的样子(大小、两个纳秒时间戳、卷与文件编号,
// 外加首尾各 4 KiB 的原文)。下次一项不差,就只核对首尾、不再从头扫一遍;有任何一项不同,回到整份检查。只有【追加】和【读取】
// 用这条捷径;改写、归档、删除会毁掉旧内容,照旧逐字节检查。
// 已知边界:Windows 的时间戳有粒度。别的程序若在我们追加后约 1 毫秒内、原地等长改写了中间的行,这几项可以
// 全都不变,下一次追加就认不出来(只会在后面接着写,不会毁掉任何一行)。
const WorkDataJournals = ((fsp, cryptoApi) => {
  const EDGE_BYTES = 4 * 1024, CACHE_MAX = 64, plainFiles = new Map();   // file -> what it was when we last knew every byte of it
  const fail = suffix => { throw Object.assign(new Error('work_data_journal.' + suffix), { code: 'work_data_journal.' + suffix, apiCode: 'work_data_journal.' + suffix, statusCode: 503 }); };
  const stampOf = stat => [stat.size, stat.mtimeNs, stat.ctimeNs, stat.dev, stat.ino].join('|');
  const volumeAndFile = stamp => stamp.split('|').slice(3).join('|');
  // Only longer: somebody (mostly this program itself, writing the log) added rows behind the part that is being read, and that
  // part is what it was. Refusing it made one reading in five of a busy log fail. Writers still compare exactly.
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
  // Only reads can accept a longer file.
  const fits = async (file, before, grows) => grows ? sameOrLonger(before, await settledStamp(before, () => fileStamp(file))) : await fileStamp(file) === before;
  const remember = (file, value) => {
    plainFiles.delete(file); plainFiles.set(file, value);
    while (plainFiles.size > CACHE_MAX) plainFiles.delete(plainFiles.keys().next().value);
  };
  const readPart = async (handle, start, length) => {
    const bytes = Buffer.alloc(length); let used = 0;
    while (used < length) { const { bytesRead } = await handle.read(bytes, used, length - used, start + used); if (!bytesRead) break; used += bytesRead; }
    return bytes.subarray(0, used);
  };
  // First and last bytes of an open file; null when it shrank while being read.
  const edgesOf = async (handle, size) => {
    const length = Math.min(EDGE_BYTES, size), head = await readPart(handle, 0, length), tail = await readPart(handle, size - length, length);
    return head.length === length && tail.length === length ? { head, tail } : null;
  };
  const sameEdges = (left, right) => !!left && !!right && left.head.equals(right.head) && left.tail.equals(right.tail);
  // The first `size` bytes are what they were when `edges` was taken: nothing happened to the file, or it only became longer and
  // still begins and ends (at `size`) with the same bytes. A file that was written anew meanwhile is refused.
  const stillThere = async (handle, file, stamp, size, edges, strict) => {
    const looks = [async () => stampOf(await handle.stat({ bigint: true })), () => fileStamp(file)], now = [];
    for (const look of looks) now.push(strict ? await look() : await settledStamp(stamp, look));
    if (now.every(value => value === stamp)) return true;
    return !strict && now.every(value => sameOrLonger(stamp, value)) && sameEdges(await edgesOf(handle, size), edges);
  };
  // After a failed append: take away what it left, but only when that is a beginning of these very rows. Another process of the
  // program (an MCP child) may have added a row to the same log meanwhile; that one stays.
  const trimTail = async (file, { committedBytes: from, stamp }, rows) => {
    const handle = await fsp.open(file, 'r+');
    try {
      if (rows) {
        const ours = Buffer.from(rows.join('\n') + '\n', 'utf8'), stat = await handle.stat({ bigint: true }), left = Number(stat.size) - from;
        if (stamp !== 'missing' && volumeAndFile(stampOf(stat)) !== volumeAndFile(stamp)) return;
        if (left <= 0 || left > ours.length || !(await readPart(handle, from, left)).equals(ours.subarray(0, left))) return;
        stamp = stampOf(stat);
      }
      if (stampOf(await handle.stat({ bigint: true })) !== stamp) fail('source_changed');
      await handle.truncate(from);
    } finally { await handle.close(); }
  };
  // Every byte once. Counts the rows, measures the complete part and the half row behind it, and looks for sealed rows; keeps no
  // row in memory. With `visit` or `sink` it also hands over the rows: visit(text, number, committed) one by one, sink(bytes) in
  // pieces of 64 KiB. `limit`: only this many bytes, what an earlier pass has already classified. `hash`: a digest of what was handed over.
  async function pass(file, { visit = null, sink = null, limit = Infinity, stamp: expected = null, strict = false, hash = !!visit } = {}) {
    let handle;
    try { handle = await fsp.open(file, 'r'); }
    catch (error) { if (error.code === 'ENOENT') return { count: 0, committedBytes: 0, tornBytes: 0, tornReserved: false, sealed: false, stamp: 'missing', edges: null, digest: '' }; throw error; }
    try {
      const look = async () => stampOf(await handle.stat({ bigint: true })), stamp = expected === null || strict ? await look() : await settledStamp(expected, look), size = Math.min(limit, Number(stamp.split('|')[0])), buffer = Buffer.alloc(64 * 1024);
      if (expected !== null && !(strict ? stamp === expected : sameOrLonger(expected, stamp))) fail('source_changed');
      const edges = await edgesOf(handle, size), wanted = visit || sink, digest = hash ? cryptoApi.createHash('sha256') : null;
      let probe = WorkDataRecords.lineProbe(), left = size, rowBytes = 0, count = 0, committedBytes = 0, sealed = false;
      // `whole`: the row, when all of it lies in the block that was just read. Fetching it once more, row by row, made a log of a
      // thousand rows cost a thousand disk accesses: many seconds on a busy computer.
      const emit = async (committed, whole = null) => {
        const parts = [];
        if (whole) { if (digest) digest.update(whole); if (visit) parts.push(whole); else if (whole.length) sink(Buffer.from(whole)); }   // a copy: the block is used again
        else for (let used = 0; used < rowBytes;) {
          const part = await readPart(handle, committedBytes + used, Math.min(64 * 1024, rowBytes - used));
          if (!part.length) fail('source_changed');
          used += part.length; if (digest) digest.update(part); if (visit) parts.push(part); else sink(part);
        }
        if (committed) { if (digest) digest.update('\n'); if (sink) sink(Buffer.from('\n')); }
        if (visit) await visit(Buffer.concat(parts, rowBytes).toString('utf8'), count, committed);
      };
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, left), size - left); if (!bytesRead) break;
        left -= bytesRead;
        for (let start = 0; start < bytesRead;) {
          const newline = buffer.indexOf(10, start), end = newline < 0 || newline >= bytesRead ? bytesRead : newline;
          probe.feed(buffer.subarray(start, end)); rowBytes += end - start;
          if (end === bytesRead) break;
          if (probe.reserved()) { sealed = true; if (wanted) fail('downgrade_refused'); }
          if (wanted) await emit(true, end - start === rowBytes ? buffer.subarray(start, end) : null);
          count++; committedBytes += rowBytes + 1; rowBytes = 0; probe = WorkDataRecords.lineProbe(); start = end + 1;
        }
      }
      const tornReserved = probe.reserved();
      if (wanted && rowBytes && !tornReserved) await emit(false);   // half a row that looks sealed is only reported, never shown
      if (left || !await stillThere(handle, file, stamp, size, edges, strict || sealed || tornReserved)) fail('source_changed');
      return { count, committedBytes, tornBytes: rowBytes, tornReserved, sealed, stamp: expected ?? stamp, edges, digest: digest ? digest.digest('hex') : '' };
    } finally { await handle.close(); }
  }
  // A sealed last row that only lacks its line end is refused like any other. Half a row was never finished: nothing is hidden by leaving it out.
  const wholeLastRow = async (file, { committedBytes, tornBytes }) => {
    const handle = await fsp.open(file, 'r');
    try { JSON.parse((await readPart(handle, committedBytes, tornBytes)).toString('utf8').trim()); return true; }
    catch (error) { if (error instanceof SyntaxError) return false; throw error; }
    finally { await handle.close(); }
  };
  const facts = ({ count, committedBytes, tornBytes, tornReserved, stamp }) => ({ count, committedBytes, tornBytes, tornReserved, stamp });
  // A complete pass has just classified every byte as ordinary, complete rows.
  const learn = (file, state) => {
    plainFiles.delete(file);
    if (state.edges && !state.sealed && !state.tornBytes) remember(file, { ...facts(state), ...state.edges });
  };
  // Same file, same stamp, same first and last bytes as when we last knew it. `seen`: the stamp that the caller has just taken; when
  // that already differs, the file is not opened for its edges first, because the complete pass opens it anyway.
  const knownPlain = async (file, seen = null) => {
    const known = plainFiles.get(file);
    if (!known || seen !== null && seen !== known.stamp) return null;
    let handle;
    try {
      handle = await fsp.open(file, 'r');
      const stat = await handle.stat({ bigint: true });
      if (stampOf(stat) !== known.stamp || !sameEdges(await edgesOf(handle, Number(stat.size)), known)) return null;
    } catch { return null; }   // the complete pass reports the real error
    finally { if (handle) await handle.close().catch(() => {}); }
    if (await fileStamp(file) !== known.stamp) return null;
    if (plainFiles.get(file) === known) remember(file, known);
    return known;
  };
  // After our own append the content is the known file plus exactly these bytes. Any other size (a repaired tail, a second writer)
  // is left for a complete pass.
  const learnAppend = async (file, before, rows, tip) => {
    plainFiles.delete(file);
    if (!before || before.tornBytes || !rows.length) return;
    const added = Buffer.from(rows.join('\n') + '\n', 'utf8'), stamp = await fileStamp(file).catch(() => 'missing');   // the row is committed; a failed stat must not say otherwise
    if (stamp === 'missing' || Number(stamp.split('|')[0]) !== before.committedBytes + added.length) return;
    // Still the file that was admitted (volume and file number), not another one renamed into its place meanwhile.
    // A file that this append created had no stamp before.
    if (before.stamp && before.stamp !== 'missing' && volumeAndFile(before.stamp) !== volumeAndFile(stamp)) return;
    // A row of ours that itself carries the reserved key is refused by the next admission, as ever.
    for (const row of rows) { const probe = WorkDataRecords.lineProbe(); probe.feed(Buffer.from(row, 'utf8')); if (probe.reserved() || row.includes('\n')) return; }
    const head = before.head.length < EDGE_BYTES ? Buffer.from(Buffer.concat([before.head, added.subarray(0, EDGE_BYTES)]).subarray(0, EDGE_BYTES)) : before.head;
    const tail = Buffer.from(Buffer.concat([before.tail, added.subarray(-EDGE_BYTES)]).subarray(-EDGE_BYTES));
    remember(file, { count: before.count + rows.length, committedBytes: before.committedBytes + added.length, tornBytes: 0, tornReserved: false, stamp, head, tail, tip });
  };
  // May this file be written? `complete` is for callers about to destroy it: every byte is checked again.
  const admit = async (file, complete = false) => {
    const known = complete ? null : await knownPlain(file);
    if (known) return facts(known);
    const stamp = await fileStamp(file), state = await pass(file);
    if (state.sealed || state.tornReserved) fail('downgrade_refused');
    if (state.stamp !== stamp || await fileStamp(file) !== stamp) fail('source_changed');
    learn(file, state);
    return facts(state);
  };
  function create({ file: where }) {   // a path, or a function that gives one
    const file = () => typeof where === 'function' ? where() : where;
    const preflight = async ({ complete = false } = {}) => admit(file(), complete);
    // What the domain attached to its last own append (for example the highest sequence), while the file is still exactly what that
    // append left. Otherwise undefined: read it again.
    const plainTip = async () => (await knownPlain(file()))?.tip;
    // The caller serialises append and replace with its own chain and writes the bytes itself.
    const append = async (rows, writeRows, tip = undefined) => {
      const target = file(), state = await admit(target), known = plainFiles.get(target), empty = Buffer.alloc(0);
      const before = state.committedBytes + state.tornBytes === 0 ? { count: 0, committedBytes: 0, tornBytes: 0, head: empty, tail: empty }
        : known && known.stamp === state.stamp ? known : null;
      plainFiles.delete(target);   // a failed append leaves nothing remembered
      if (state.tornBytes) await trimTail(target, state);
      try { await writeRows(); }
      catch (error) { await trimTail(target, state, rows).catch(() => {}); throw error; }
      await learnAppend(target, before, rows, tip);
    };
    const replace = async (writeAll, scanned) => {
      const target = file();
      if (scanned) {
        const current = await pass(target, { stamp: scanned.stamp, strict: true, sink: () => {}, hash: true });
        if (current.tornReserved || current.digest !== scanned.digest) fail('source_changed');
      } else await admit(target, true);
      plainFiles.delete(target);
      await writeAll();
    };
    // The same first part once more, the one that `proof` has classified.
    const again = (target, proof, options) => pass(target, { ...options, limit: proof.committedBytes + proof.tornBytes, stamp: proof.stamp, strict: proof.tornReserved });
    // The whole text up to fullBytes, otherwise its last tailBytes (droppedHead). `visit` gets every row instead. `read` is the caller's own way
    // to read; it is used when nothing in the file has to be left out.
    const readWindow = async (fullBytes, tailBytes, { visit = null, read = null, hash = !!visit } = {}) => {
      const target = file(), before = await fileStamp(target), known = read ? await knownPlain(target, before) : null;
      const proof = known && known.stamp === before ? known : await pass(target);
      if (proof.sealed || proof.tornReserved && await wholeLastRow(target, proof)) fail('downgrade_refused');
      if (read && !proof.tornReserved) {
        const text = await read();
        if (await fileStamp(target) !== before) fail('source_changed');
        if (!known) learn(target, proof);
        return { ...text, ...facts(proof), stamp: before };
      }
      const chunks = []; let size = 0, droppedHead = false;
      const sink = visit ? null : part => {
        chunks.push(part); size += part.length;
        if (size > fullBytes) droppedHead = true;
        if (droppedHead) {
          while (chunks.length && size - chunks[0].length >= tailBytes) size -= chunks.shift().length;
          if (chunks.length && size > tailBytes) { const cut = size - tailBytes; chunks[0] = chunks[0].subarray(cut); size -= cut; }
        }
      };
      const result = await again(target, proof, { visit, sink, hash });
      if (!await fits(target, before, !proof.tornReserved)) fail('source_changed');
      return { text: visit ? '' : Buffer.concat(chunks, size).toString('utf8'), droppedHead, ...facts(result), digest: result.digest, stamp: before };
    };
    // For text that goes to a model or a file that is deleted: check() reads the same first part again and compares its digest. The
    // file may have become longer since; `exact` is for a caller that deletes it.
    const readProof = async (fullBytes, tailBytes) => {
      const target = file(), result = await readWindow(fullBytes, tailBytes, { hash: true });
      const check = async ({ exact = false } = {}) => {
        const still = async () => { if (!await fits(target, result.stamp, !exact && !result.tornReserved)) fail('source_changed'); };
        if (file() !== target) fail('source_changed');
        await still();
        if ((await again(target, result, { sink: () => {}, hash: true })).digest !== result.digest) fail('source_changed');
        await still();
      };
      return { ...result, check };
    };
    return Object.freeze({ append, replace, readWindow, readProof, preflight, plainTip, fileStamp: () => fileStamp(file()), forget: () => plainFiles.delete(file()) });
  }
  return Object.freeze({ create });
})(require('node:fs/promises'), require('node:crypto'));
