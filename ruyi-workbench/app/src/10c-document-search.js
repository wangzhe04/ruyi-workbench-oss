// 10c-document-search.js - which hits file_search shows first in a folder with documents (3.4).
// 修前在有几千份文档的文件夹里搜「公司名|2024|违约金」,回来的是每一行含任何一个词的字,按文件夹顺序,真正写着答案的那一处排在中间或者已经截掉。
// 现在先给最合适的几段:pattern 按顶层的 | 拆成几个部分,一段里占得越多越靠前,少见的部分算得重,同一份文件别处和路径里有的也算一些。
// 没有模型,没有索引,没有要维护的东西。找在 11 的搜索线程里做(REGEX_SCAN_WORKER_SRC 的 best),这里只拆 pattern、收结果、排先后;
// 本模块不认识别的模块,线程的正文由调用方给。用户的正则只在线程里跑;文件名和路径只按字面比 —— 正则可能一跑几分钟。
// 只在文件夹里真有 Office/PDF 时这样做(连同 .md/.txt/.csv);代码等其它文本仍逐行全给 —— 改名字的人要的是每一处。
// allLines:true 时文档也逐行全给。
const DocumentSearch = (() => {
  const PROSE_EXT = /\.(?:md|markdown|txt|csv|tsv)$/i, PROSE_TYPES = 'md,markdown,txt,csv,tsv', PROSE_GLOB = '*.{' + PROSE_TYPES + '}';
  const PASSAGE_CHARS = 4000, PASSAGES_MAX = 40, FILES_LISTED = 20, PARTS_MAX = 30;

  // The alternatives of a regex at its top level: 'a|b(c|d)' -> ['a', 'b(c|d)']. One group around everything is looked through.
  function parts(pattern) {
    const split = text => {
      const out = []; let depth = 0, inClass = false, from = 0;
      for (let i = 0; i < text.length; i += 1) {
        const c = text[i];
        if (c === '\\') i += 1;
        else if (inClass) inClass = c !== ']';
        else if (c === '[') inClass = true;
        else if (c === '(') depth += 1;
        else if (c === ')') { if (depth === 0) return null; depth -= 1; }
        else if (c === '|' && depth === 0) { out.push(text.slice(from, i)); from = i + 1; }
      }
      return depth || inClass ? null : [...out, text.slice(from)];
    };
    let text = String(pattern || '');
    for (let m; (m = /^\((?:\?:|(?!\?))([\s\S]*)\)$/.exec(text)) && split(m[1]);) text = m[1];
    const valid = part => { try { return part.trim() !== '' && !!new RegExp(part); } catch { return false; } };
    const found = [...new Set((split(text) || []).filter(valid))];
    // A part with a group number or a name belongs to the whole pattern; it means something else alone.
    return found.length > 1 && found.length <= PARTS_MAX && !/\\[1-9k]/.test(text) ? found : [String(pattern || '')];
  }
  // 金额(元)|总价(元): as a regex this finds 金额元, and not what was meant. Each part that has such a sign and no backslash (then the signs
  // are meant) is also looked for as it stands, in the same pass. parts: first those of the regex (as many as `given`), then the `words` as regex.
  const literal = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function bothWays(pattern) {
    const given = parts(pattern), words = [...new Set(given.filter(part => !/\\/.test(part) && /[()[\]{}+*?]|\$.|.\^/.test(part)))].slice(0, PARTS_MAX - given.length);
    return { pattern: [pattern, ...words.map(literal)].join('|'), parts: [...given, ...words.map(literal)], given: given.length, words };
  }
  // The parts that are plain words, for names of files and folders; null for the others.
  function words(list, ignoreCase = true) {
    return list.map(part => { const plain = part.replace(/\\([^A-Za-z0-9])/g, '$1'); return /[.*+?^${}()|[\]\\]/.test(part.replace(/\\[^A-Za-z0-9]/g, '')) ? null : ignoreCase ? plain.toLowerCase() : plain; });
  }
  const inName = (list, name, ignoreCase = true) => { const text = ignoreCase ? name.toLowerCase() : name; return list.reduce((bits, word, k) => (word && text.includes(word) ? bits | (1 << k) : bits), 0); };

  // Which lines of which files have what part of the pattern. files: [{ shared, headings }] = the kept text of a document, in memory that the
  // thread sees without a copy, or [{ rows: [[line, text, where]], hits }] = lines that were found already.
  // thread: { source, heading, name, limitMs } = the text of the search thread, what a heading of the reader looks like, the name of a sheet in
  // it (that is searched, the rest of a heading is not), the longest time.
  // Never rejects: { files: [{ at, hits, all, found: [{ from, to, bits, hits, size }], cuts }], done, error }; done = so many files were looked at.
  function find(files, pattern, list, thread, { flags = 'i', regexTimeoutMs = 0, signal } = {}) {
    return new Promise(resolve => {
      const got = { files: [], done: 0, error: '' }; let worker = null, settled = false;
      const finish = error => {
        if (settled) return;
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', stop);
        try { worker?.terminate(); } catch { /* already gone */ }
        resolve({ ...got, error: error || '' });
      };
      const stop = () => finish(), timer = setTimeout(stop, Math.max(50, Math.min(thread.limitMs, Number(regexTimeoutMs) || thread.limitMs)));
      if (signal?.aborted) { stop(); return; }
      signal?.addEventListener('abort', stop, { once: true });
      try {
        const { Worker } = require('worker_threads');
        worker = new Worker(thread.source, { eval: true, workerData: { files, pattern, flags, best: { parts: list, heading: thread.heading, name: thread.name } } });
      } catch (e) { finish(String((e && e.message) || e)); return; }
      worker.on('message', m => {
        if (settled || !m) return;
        if (m.type === 'error') { finish(String(m.error || 'regex error')); return; }
        if (m.type !== 'best') return;
        if (m.batch.length) got.done = m.batch[m.batch.length - 1].at + 1;
        got.files.push(...m.batch.filter(file => file.hits));
        if (m.done) { got.done = files.length; finish(); }
      });
      worker.on('error', e => finish(String((e && e.message) || e)));
      worker.on('exit', () => finish('the search worker stopped early'));
    });
  }

  // The order. files as from find, each with inPath = the parts that its name has; total = how many files there are in the folder;
  // textOf(file, passage) gives the text that is shown. Returns { passages: [{ file, from, to, hits, text }], rest: [file], hits, shown }.
  // With thousands of files it takes a while, so others get their turn in between.
  async function order(files, count, { total, most = PASSAGES_MAX, chars = PASSAGE_CHARS, textOf }) {
    const inFiles = Array.from({ length: count }, () => 0), pause = () => new Promise(setImmediate);
    for (const file of files) { file.has = file.all | file.inPath; for (let k = 0; k < count; k += 1) if (file.has & (1 << k)) inFiles[k] += 1; }
    // A part that few files have says more. What the passage itself has counts fully, the rest of its file and its path a little less.
    const weight = inFiles.map(n => Math.log(1 + Math.max(total, files.length) / (n || 1))), known = new Map();
    const sum = bits => { if (!known.has(bits)) known.set(bits, weight.reduce((n, w, k) => n + (bits & (1 << k) ? w : 0), 0)); return known.get(bits); };
    await pause();
    for (const [i, file] of files.entries()) {
      if (i % 2000 === 1999) await pause();
      for (const p of file.found) { p.file = file; p.score = sum(p.bits) + 0.8 * sum(file.has & ~p.bits); }
      file.found.sort((a, b) => b.score - a.score || a.from - b.from);
      file.found.forEach((p, rank) => { p.rank = rank; });
      file.score = file.found.length ? file.found[0].score : 0.8 * sum(file.has);
    }
    await pause();
    // The best files with all their passages. No other passage can be better than these: a file is as good as the best one in it.
    const byScore = (a, b) => b.score - a.score || a.at - b.at, front = [];
    files.sort(byScore);
    for (const file of files) { if (front.length >= 5000) break; front.push(...file.found); }
    front.sort((a, b) => b.score - a.score || a.rank - b.rank || a.file.at - b.file.at || a.from - b.from);
    await pause();
    // Three passages of a file at most, until every file had its turn; then what is left of the room.
    const passages = []; let room = chars;
    for (const again of [false, true]) for (const p of front) {
      if (passages.length >= Math.min(most, PASSAGES_MAX) || room < 100) break;
      if (p.rank >= 3 !== again || Math.min(p.size, 500) + p.file.relativePath.length + 60 > room && passages.length) continue;
      const text = textOf(p.file, p), size = text.length + p.file.relativePath.length + 60;   // with the name of the file and the marks around it
      if (!text || size > room && passages.length) continue;
      room -= size; p.file.shown = true;
      passages.push({ file: p.file, from: p.from, to: p.to, hits: p.hits, text });
    }
    return { passages, rest: files.filter(file => !file.shown), hits: files.reduce((n, file) => n + file.hits, 0), shown: passages.reduce((n, p) => n + p.hits, 0) };
  }
  return Object.freeze({ PROSE_EXT, PROSE_TYPES, PROSE_GLOB, FILES_LISTED, parts, literal, bothWays, words, inName, find, order });
})();
