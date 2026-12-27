// 11c-file-visual-io.js - Bounded native image/document reads; no desktop or MCP dependency.
const FileVisualIo = (() => {
  const io = require('fs/promises');
  const paths = require('path');
  const cp = require('child_process');
  const cryptoModule = require('crypto');
  const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
  const MAX_BATCH_IMAGE_WIRE_BYTES = 12 * 1024 * 1024;
  const MAX_FILE_BYTES = 50 * 1024 * 1024;
  const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|ico|tiff?)$/i;
  const DOCUMENT_EXT = /\.(pdf|docx|docm|dotx|pptx|pptm|xlsx|xlsm|odt|ods|odp)$/i;
  const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi)$/i;
  // 隐私 M4(2026-11-05):PDF 隐藏层(嵌入文件/脚本/表单/打开动作/批注)不在「抽取出来的正文」里。
  // 判据【不能】放在 JS 里按原始字节找字面名 —— 复审实测:合法的 `/J#53cript` 名转义与 PDF 1.5+ 对象流
  // 都能 100% 绕过,而正文里出现 "/JavaScript" 的良性文档会被误拒。所以判据放在真正的解析器里
  // (resources/native-file-read.py 的 pdf_hidden_layers:查 catalog 与页面 annots),那边发现就整份拒绝
  // (code: document_hidden_content)。JS 这层只负责把结果原样交回,不再自己猜。
  const clamp = (v, fallback, min, max) => Number.isFinite(Number(v)) && v != null
    ? Math.max(min, Math.min(max, Math.floor(Number(v)))) : fallback;
  function options(args) {
    return {
      offset: clamp(args.offset, 0, 0, 10000000), limit: clamp(args.limit, 40000, 2, 50000),
      includeImages: args.includeImages !== false,
      imageOffset: clamp(args.imageOffset, 0, 0, 100000), imageLimit: clamp(args.imageLimit, 4, 1, 24),
      pageOffset: clamp(args.pageOffset, 1, 1, 100000), pageLimit: clamp(args.pageLimit, 4, 1, 24),
    };
  }
  function mime(buf) {
    if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
    if (buf.length >= 3 && buf[0] === 255 && buf[1] === 216 && buf[2] === 255) return 'image/jpeg';
    if (/^GIF8[79]a$/.test(buf.subarray(0, 6).toString('ascii'))) return 'image/gif';
    if (buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
    return '';
  }
  async function readBounded(p, cap, stableSize = false) {
    const fh = await io.open(p, 'r');
    try {
      const st = await fh.stat();
      if (!st.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'EISDIR' });
      if (st.size > cap) throw Object.assign(new Error(`file exceeds ${cap} bytes`), { code: 'file_too_large' });
      const buf = Buffer.alloc(Math.min(st.size + 1, cap + 1));
      let n = 0;
      while (n < buf.length) { const r = await fh.read(buf, n, buf.length - n, n); if (!r.bytesRead) break; n += r.bytesRead; }
      if (n > cap) throw Object.assign(new Error(`file exceeds ${cap} bytes`), { code: 'file_too_large' });
      if (stableSize && (n !== st.size || (await fh.stat()).size !== n)) throw Object.assign(new Error('file changed during read'), { code: 'file_changed' });
      return buf.subarray(0, n);
    } finally { await fh.close(); }
  }
  // Probe bytes as well as suffixes: renamed images must never be decoded as text.
  async function kind(p, protectedRead = false) {
    if (DOCUMENT_EXT.test(p)) return 'document';
    if (IMAGE_EXT.test(p)) return 'image';
    if (protectedRead && VIDEO_EXT.test(p)) return 'video';
    const fh = await io.open(p, 'r');
    try {
      const header = Buffer.alloc(protectedRead ? 1024 : 16);
      const { bytesRead } = await fh.read(header, 0, header.length, 0);
      const b = header.subarray(0, bytesRead);
      if (mime(b)) return 'image';
      if (protectedRead) {
        const first = b.subarray(0, 4).toString('hex');
        if (b.includes('%PDF-') || ['504b0304', '504b0506', '504b0708'].includes(first)) return 'document';
        if (first === '1a45dfa3' || b.subarray(4, 8).toString('ascii') === 'ftyp'
          || first === '52494646' && b.subarray(8, 12).toString('ascii') === 'AVI ') return 'video';
      }
      return null;
    }
    finally { await fh.close(); }
  }
  async function image(p, args) {
    const buf = await readBounded(p, MAX_IMAGE_BYTES);
    const media = mime(buf);
    if (!media) return null; // BMP/TIFF/ICO need conversion before sending to providers.
    const sha256 = cryptoModule.createHash('sha256').update(buf).digest('hex');
    return { ok: true, path: p, mode: 'image', size: buf.length, mimeType: media, sha256,
      content: `Image ${paths.basename(p)} (${buf.length} bytes, sha256 ${sha256}). Pixels are attached for vision models; no text/OCR was extracted.`,
      ...(args.includeImages === false ? {} : { images: [{ name: paths.basename(p), mimeType: media, data: buf.toString('base64') }] }) };
  }
  async function officePreview(p, snapshot) {
    const unavailable = { ok: true, kind: 'office', unavailable: true, reason: 'document_invalid' };
    if (!/\.(docx|xlsx|pptx)$/i.test(p) || paths.win32.basename(p).startsWith('~$')) return { ...unavailable, reason: p ? 'document_stub' : 'file_unavailable' };
    try {
      const result = await document(p, { includeImages: false }, paths.join(externalRoot(), 'resources', 'native-file-read.py'),
        undefined, { officePreview: true }, snapshot ?? await readBounded(p, MAX_FILE_BYTES));
      if (result.ok && Array.isArray(result.blocks)) {
        const { blocks, omittedParagraphs = 0, omittedSlides = 0, hidden } = result;
        return { ok: true, kind: 'office', blocks, omittedParagraphs, omittedSlides,
          ...(Array.isArray(hidden) && hidden.length ? { hidden: hidden.filter(layer => typeof layer === 'string') } : {}) };
      }
      unavailable.reason = typeof result.code === 'string' && result.code ? result.code : 'invalid_response';
      if (result.code === 'file_too_large') unavailable.tooLarge = true;
    } catch (error) {
      unavailable.reason = error.code === 'ENOENT' ? 'file_unavailable' : error.code || 'document_read_failed';
      if (error.code === 'file_too_large') unavailable.tooLarge = true;
    }
    return unavailable;
  }
  async function document(p, args, helperPath, signal, extra = {}, snapshot) {
    const st = snapshot ? { isFile: () => true, size: snapshot.length } : await io.stat(p);
    if (!st.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'EISDIR' });
    if (st.size > MAX_FILE_BYTES) return { ok: false, code: 'file_too_large', error: 'Document exceeds 50MB; split it before reading.', path: p };
    // M4:只有 PDF 能把页面渲染成像素(pdfplumber 的 page.to_image)。Office/ODF 没有渲染器 ——
    // 调用方要的是像素,这里再回一段正文就是静默的类型错配(2026-11-05 实测 as:'image' 返回 ok:true
    // + mode:'document' + 0 张图)。渲染 + 遮盖那条链路没做完之前,这条路由显式拒绝。
    if (args && args.as === 'image' && !/\.pdf$/i.test(p)) {
      return { ok: false, code: 'document_render_unavailable', path: p,
        error: 'This document format cannot be rendered to pixels by the native reader.',
        hint: 'Read it as text (omit as:"image", or use as:"text"), or export the page you need as an image/PDF from an editor and read that file.' };
    }
    const candidates = [];
    if (process.env.RUYI_BUNDLED_PYTHON) candidates.push([process.env.RUYI_BUNDLED_PYTHON, []]);
    candidates.push([programToStart('python'), []], process.platform === 'win32' ? [programToStart('py'), ['-3']] : [programToStart('python3'), []]);
    for (const [exe, pre] of candidates) {
      const res = await new Promise(resolve => {
        // Leave package-pinned Python bytecode untouched after ordinary reads.
        const child = cp.execFile(exe, [...pre, '-I', '-B', '-X', 'utf8', helperPath, p, JSON.stringify({ ...options(args), ...extra, snapshotBytes: snapshot?.length })],
          { windowsHide: true, timeout: 30000, maxBuffer: (extra.officePreview ? 32 : 16) * 1024 * 1024, ...(signal ? { signal } : {}) },
          (err, stdout) => resolve({ err, stdout }));
        if (snapshot && child.stdin) {
          child.stdin.on('error', () => {}); // execFile reports a missing interpreter. A short snapshot fails in the reader.
          child.stdin.end(snapshot);
        }
      });
      if (res.err && (res.err.code === 'ENOENT' || res.err.code === 9009)) continue;
      if (signal && signal.aborted) return { ok: false, code: 'aborted', error: 'File read cancelled', path: p };
      if (res.err) return { ok: false, code: 'document_read_failed', error: 'Document reader failed or exceeded its time/output limit', path: p };
      try { return { ...JSON.parse(res.stdout), path: p, size: st.size }; }
      catch { return { ok: false, code: 'document_read_failed', error: 'Invalid document reader response', path: p }; }
    }
    return { ok: false, code: 'reader_unavailable', error: 'Native document reading needs Python', path: p,
      hint: 'Use the bundled Python runtime or install Python. PDF requires pdfplumber; image conversion requires Pillow. No computer use/MCP connection is needed.' };
  }
  // 一批文档的正文(file_search 用):一个 Python 进程依次读,读完一份交一份,到时限就停。
  // 正文按「路径 + 大小 + 修改时间」留在内存里,同一批文件换个词再搜不必重读:文件一变就不再用,总量到上限先丢最久没用的,不写盘。
  // 留的是 UTF-8 字节,放在搜索线程不用复制就看得见的内存里(shared);要文字时用 textOf。
  const KEPT_BYTES = 96 * 1024 * 1024, FRESH_MS = 30 * 60000;
  // 读取器自己加的小标题(## Page 3、## Sheet "订单" (xl/…)、## word/document.xml)不是文档里的字:定位用它,匹配时不看它。
  const HEADING = /^## (?:Page \d+$|Sheet ".*" (?:\(hidden\) )?\([^()]*\.xml\)$|[\w./-]+\.xml$)/i;
  const SHEET_NAME = /^## Sheet "(.*)" (?:\(hidden\) )?\([^()]*\.xml\)$/i;   // 表名是人写的字,可以搜;这一行的其余部分不是
  // dropped:哪些因为满了被丢过、第几个丢的。再有时间时先读从没读过的,再按丢的先后来 —— 否则总是同样几份小的读了又丢,别的永远轮不到。
  const textCache = new Map(), dropped = new Map(), slowFiles = new Set();   // slowFiles:上次把时间用光的那一份,下次排到最后,别的才轮得到
  let keptBytes = 0, turn = 0, generation = 0;
  const sizeOf = row => 200 + (row.shared ? row.shared.byteLength : 0), textOf = row => (row.shared ? Buffer.from(row.shared.buffer).toString('utf8') : '');
  function keep({ text, ...row }) {
    if (typeof text !== 'string') return row;
    const shared = new Uint8Array(new SharedArrayBuffer(Buffer.byteLength(text, 'utf8')));
    Buffer.from(shared.buffer).write(text, 'utf8');
    return { ...row, shared, blank: !text.split(/\r?\n/).some(line => /\S/.test(line) && !HEADING.test(line)) };
  }
  // Room for text that nobody asked for yet (13bs): it never pushes out what was read or used in the last half hour. A search in turn pushes
  // out such text first (row.ahead).
  function roomAhead(size = 1024 * 1024) {
    let free = KEPT_BYTES - keptBytes;
    for (const item of textCache.values()) { if (free >= size || item.used > Date.now() - FRESH_MS) break; free += sizeOf(item); }
    return free >= size;
  }
  function forgetTexts() { textCache.clear(); dropped.clear(); keptBytes = 0; generation += 1; }   // 正在读的那一批也不再留下
  function rememberText(key, value, ahead = false) {
    const before = textCache.get(key), stale = item => item.used <= Date.now() - FRESH_MS;
    value.used = Date.now(); value.ahead = ahead && !(before && !before.ahead);
    // 两次搜索同时在读同一份长 PDF:读得更远的那份留下。
    if (before && (!before.nextPage || (value.nextPage || 0) < before.nextPage) && value.nextPage) return;
    if (before) { textCache.delete(key); keptBytes -= sizeOf(before); }
    textCache.set(key, value); keptBytes += sizeOf(value);
    for (const first of ahead ? [stale] : [item => item.ahead, () => true]) for (const [old, item] of textCache) {
      // 最新的一份总留着:否则一份特别长的文档每次都把自己的进度清掉,永远读不完。
      if (keptBytes <= KEPT_BYTES || textCache.size === 1) return;
      if (item === value || !first(item)) continue;
      textCache.delete(old); keptBytes -= sizeOf(item); dropped.set(old, turn += 1);
      if (dropped.size > 100000) dropped.delete(dropped.keys().next().value);
    }
  }
  // wanted(file) = how much the name of the file has to do with the search: those are read first, then the small ones.
  // refuse(stat): files that must not be read (another name of a protected file); they come back as { refused: true }.
  // ahead: for a later search (13bs), in the given order, with the lowest priority. Only what is complete or was read just now is in the result,
  // { gone: true } for a file that is away. Stops when there is no more room (found.full); found.noReader = there is no Python.
  async function documentTexts(files, helperPath, signal, seconds, wanted = () => 0, refuse = null, ahead = false) {
    const found = new Map(), keys = new Map(), ask = [], begun = new Map(), stats = [], since = generation; let known = 0;   // known: a search used them before
    for (let i = 0; i < files.length; i += 64) stats.push(...await Promise.all(files.slice(i, i + 64).map(file => io.stat(file, { bigint: true }).catch(() => null))));
    for (const [i, file] of files.entries()) {
      const st = stats[i];
      if (!st || !st.isFile()) { found.set(file, ahead ? { gone: true } : { code: 'file_unavailable' }); continue; }   // 列出来之后没了,或者盘够不着
      if (refuse && await refuse(st)) { found.set(file, { refused: true }); continue; }
      const key = [file, st.size, st.mtimeNs, st.ctimeNs].join('\0');
      const hit = textCache.get(key);
      if (hit && ahead) { if (!hit.nextPage) found.set(file, hit); }
      else if (hit) { if (!hit.ahead) known += 1; hit.ahead = false; hit.used = Date.now(); textCache.delete(key); textCache.set(key, hit); found.set(file, hit); }
      if (hit && hit.nextPage) begun.set(file, hit);   // 上次时间到了只读了前一部分:接着往后读
      if (hit && !hit.nextPage) continue;
      keys.set(file, key); ask.push({ file, size: Number(st.size), wanted: wanted(file), dropped: dropped.get(key) || 0 });
    }
    if (!ahead) ask.sort((a, b) => slowFiles.has(keys.get(a.file)) - slowFiles.has(keys.get(b.file)) || b.wanted - a.wanted || a.dropped - b.dropped || a.size - b.size);   // 名字对得上的先读;一样的,小的先读:时限内能搜到的份数最多
    if (!ask.length || typeof seconds === 'function' && !(seconds = seconds(known))) return found;
    const candidates = [];
    if (process.env.RUYI_BUNDLED_PYTHON) candidates.push([process.env.RUYI_BUNDLED_PYTHON, []]);
    candidates.push([programToStart('python'), []], process.platform === 'win32' ? [programToStart('py'), ['-3']] : [programToStart('python3'), []]);
    for (const [exe, pre] of candidates) {
      const out = await new Promise(resolve => {
        const child = cp.execFile(exe, [...pre, '-I', '-B', '-X', 'utf8', helperPath, '--search', JSON.stringify({ seconds, ...(ahead ? { background: true } : {}) })],
          { windowsHide: true, timeout: (seconds + 5) * 1000, maxBuffer: 64 * 1024 * 1024, ...(signal ? { signal } : {}) },
          (err, stdout) => resolve({ missing: !!err && (err.code === 'ENOENT' || err.code === 9009), killed: !!err && err.killed === true, stdout: String(stdout || '') }));
        if (ahead) try { require('os').setPriority(child.pid, 19); } catch { /* it ends in a few seconds anyway */ }
        child.stdin.on('error', () => {});
        child.stdin.end(JSON.stringify(ask.map(item => [item.file, begun.has(item.file) ? begun.get(item.file).nextPage : 1])));
      });
      if (out.missing) continue;
      let parsed = 0;
      const answered = new Set();
      for (const line of out.stdout.split('\n')) {
        if ((parsed += line.length) > 1000000) { parsed = 0; await new Promise(setImmediate); }   // much text: others get their turn in between
        let row; try { row = JSON.parse(line); } catch { continue; }   // 到时被停下时最后一行可能是半截
        if (!row || !keys.has(row.path)) continue;
        answered.add(row.path); slowFiles.delete(keys.get(row.path));
        const before = begun.get(row.path);
        if (before && typeof row.text === 'string') { row.text = textOf(before) + '\n\n' + row.text; row.notRead = [...new Set([...(before.notRead || []), ...(row.notRead || [])])].sort(); }
        if (before && typeof row.text !== 'string') { if (ahead) found.set(row.path, row); continue; }
        row = keep(row);
        if (ahead && !roomAhead(sizeOf(row))) { found.full = true; break; }
        found.set(row.path, row);
        // 只对眼下成立的原因不记(partial 而没有 nextPage):文件被占着、内存不够。记下来的话,之后每次搜索都说它坏了。
        if ((!row.partial || row.nextPage) && !['reader_unavailable', 'file_unavailable', 'read_failed'].includes(row.code) && since === generation) rememberText(keys.get(row.path), row, ahead);
      }
      const stuck = out.killed && !signal?.aborted && ask.find(item => !answered.has(item.file));
      if (stuck) slowFiles.add(keys.get(stuck.file));
      return found;
    }
    found.noReader = true;
    for (const item of ask) found.set(item.file, { code: 'reader_unavailable' });
    return found;
  }
  // 工作簿里的一张表(data_profile 用):对齐的行列,日期已还原。
  async function sheetRows(p, sheet, limit, helperPath, signal) {
    const read = await document(p, {}, helperPath, signal, { table: limit, ...(sheet ? { sheet: String(sheet) } : {}) });
    return read;
  }
  const isDocumentPath = p => DOCUMENT_EXT.test(String(p || ''));
  const documentRefusals = new Set(['document_encrypted', 'document_stub', 'document_hidden_content', 'document_projection_limit',
    'document_visual_required', 'document_render_unavailable', 'document_page_range', 'document_invalid', 'reader_unavailable']);
  // The reader puts a sign between numbers that stand apart (10^6, a struck 199 beside 99), under protection with \x01 before it. Where both
  // sides together are something private, such as a phone number whose end is struck, the sign goes: the protection has to see it whole.
  // Asked are the rules of the user and the built-in ones for personal and technical data, also when they are off: the text may still be
  // sent when they are on. Without a policy to ask (the index), or if that fails, all signs go, and numbers stand as they did before.
  async function settleAdded(text, policy, signal) {
    const [first, ...rest] = text.split('\x01'); if (!rest.length) return text;
    let joined = first; const cuts = rest.map(part => { const at = joined.length; joined += part.slice(1); return at; });
    if (!policy) return joined;
    let whole; try { whole = [...PrivacyCore.createDetector({ personal: true, technical: true }).detect(joined), ...(await policy.prepareDetector([joined], { signal, deadline: Date.now() + 10000 })).detect(joined)]; } catch { return joined; }
    return first + rest.map((part, i) => (whole.some(({ start, end }) => start < cuts[i] && cuts[i] < end) ? part.slice(1) : part)).join('');
  }
  async function protectedDocument(p, args, _helperPath, signal, bytes, mediaPolicy) {
    const refuse = (code, hint) => ({ ok: false, code, hint });
    const cancelled = () => refuse('aborted', 'The protected document read was cancelled.');
    const unavailable = () => refuse('reader_unavailable', 'Use the Full offline package with the verified media runtime.');
    const invalid = () => refuse('document_read_failed', 'The protected document reader failed or returned an invalid projection.');
    const ext = paths.extname(p).toLowerCase();
    if (signal?.aborted) return cancelled();
    if (!DOCUMENT_EXT.test(ext)) return refuse('document_unsupported', 'Use a supported document extension matching the actual file format.');
    if (!Buffer.isBuffer(bytes) || !bytes.length) return invalid();
    if (bytes.length > MAX_FILE_BYTES) return refuse('document_projection_limit', 'Split the document into smaller clean copies.');
    if (typeof MediaImageHooks === 'undefined' || typeof MediaImageHooks.runLocalMediaHelper !== 'function') return unavailable();
    const { pageOffset } = options(args);
    const pageLimit = clamp(args.pageLimit, 2, 1, 2);
    const visual = args.as === 'image';
    const opts = { pageOffset, pageLimit, visual, ownerStub: paths.win32.basename(p).startsWith('~$') };
    if (visual && ext !== '.pdf' && mediaPolicy?.config.personal === true) opts.maskOfficeEmails = true;
    let result;
    try {
      result = await MediaImageHooks.runLocalMediaHelper('native-file-read.py', ['--protected', ext, JSON.stringify(opts)], bytes,
        { signal, timeoutMs: 30000, maxBytes: 12 * 1024 * 1024 });
    } catch (error) {
      if (signal?.aborted) return cancelled();
      if (['privacy.image_runtime_unavailable', 'reader_unavailable'].includes(error?.code)) return unavailable();
      if (error?.code === 'privacy.image_worker_timeout') return refuse('document_read_timeout', 'The protected document read timed out. Split it into a smaller clean copy.');
      return invalid();
    }
    if (signal?.aborted) return cancelled();
    if (result?.ok === false && documentRefusals.has(result.code) && typeof result.hint === 'string' && result.hint.length <= 300) {
      const found = Array.isArray(result.found) && result.found.length <= 32
        && result.found.every(layer => typeof layer === 'string' && /^[a-z-]{1,40}$/.test(layer)) ? { found: result.found } : {};
      return { ...refuse(result.code, result.hint), ...found };
    }
    if (result?.ok !== true || result.mode !== 'document' || typeof result.content !== 'string' || !Array.isArray(result.images)) return invalid();
    const { projection, images } = result, content = visual || ext === '.pdf' ? result.content : await settleAdded(result.content, mediaPolicy, signal);
    if (signal?.aborted) return cancelled();
    if (!visual) {
      return projection === 'document-text' && content.length <= 40000 && !images.length
        ? { ok: true, mode: 'document', projection, content, images: [] } : invalid();
    }
    const { totalPages, nextPageOffset } = result;
    if (projection !== (ext === '.pdf' ? 'pdf-pages' : 'office-content-preview') || content.length > 200
      || !Number.isSafeInteger(totalPages) || totalPages < pageOffset || result.pageOffset !== pageOffset
      || images.length !== Math.min(pageLimit, totalPages - pageOffset + 1)) return invalid();
    const end = pageOffset + images.length;
    if (nextPageOffset !== (end <= totalPages ? end : undefined)) return invalid();
    for (const [index, image] of images.entries()) {
      if (image?.name !== `page-${pageOffset + index}.png` || image.mimeType !== 'image/png'
        || typeof image.data !== 'string' || image.data.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) return invalid();
      const buf = Buffer.from(image.data, 'base64');
      try {
        if (buf.length < 24 || buf.length > MAX_IMAGE_BYTES || buf.toString('base64') !== image.data || mime(buf) !== 'image/png'
          || buf.toString('ascii', 12, 16) !== 'IHDR' || ![buf.readUInt32BE(16), buf.readUInt32BE(20)].every(n => n > 0 && n <= 1600)) return invalid();
      } finally { buf.fill(0); }
    }
    return { ok: true, mode: 'document', projection, content, pageOffset, totalPages,
      ...(nextPageOffset === undefined ? {} : { nextPageOffset }), images: images.map(({ name, mimeType, data }) => ({ name, mimeType, data })) };
  }
  // Only explicitly requested Markdown/HTML images are followed. Every local link gets the caller's guard.
  async function linkedImages(p, content, args, guard) {
    if (args.includeImages !== true || !/\.(md|markdown|html?|xhtml)$/i.test(p)) return {};
    const refs = new Set();
    const re = /!\[[^\]\n]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+["'][^\n]*?["'])?\s*\)|<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    let m;
    while ((m = re.exec(content))) refs.add(m[1] || m[2] || m[3]);
    const unique = [...refs], opt = options(args), images = [], imageWarnings = [];
    const end = Math.min(unique.length, opt.imageOffset + opt.imageLimit);
    let index = opt.imageOffset, imageBytes = 0;
    for (; index < end; index++) {
      const ref = unique[index];
      try {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\\\\)/i.test(ref)) { imageWarnings.push({ source: ref.slice(0, 200), code: 'non_local_image', hint: 'Download remote images with http_download, then file_read the saved path.' }); continue; }
        const target = paths.resolve(paths.dirname(p), decodeURIComponent(ref.replace(/[?#].*$/, '')));
        const g = await guard(target);
        if (!g.ok) { imageWarnings.push({ source: ref, code: g.code || 'not-allowed' }); continue; }
        const r = await image(target, args);
        const sample = r?.images?.[0];
        if (sample) {
          if (imageBytes + sample.data.length > MAX_BATCH_IMAGE_WIRE_BYTES) break;
          images.push({ ...sample, source: ref });
          imageBytes += sample.data.length;
        } else imageWarnings.push({ source: ref, code: 'unsupported_image', hint: 'Read this image path directly to convert it.' });
      } catch (e) { imageWarnings.push({ source: ref, code: e.code || 'image_read_failed' }); }
    }
    return { images, imageWarnings, totalImages: unique.length,
      ...(index < unique.length ? { nextImageOffset: index } : {}),
      ...(index < end ? { imageBudgetReached: true } : {}) };
  }
  return Object.freeze({ kind, readBounded, image, document, officePreview, documentTexts, textOf, roomAhead, forgetTexts, HEADING, SHEET_NAME, sheetRows, isDocumentPath, protectedDocument, linkedImages });
})();
