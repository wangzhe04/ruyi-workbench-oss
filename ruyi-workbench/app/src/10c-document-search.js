// 10c-document-search.js - which hits file_search shows first in a folder with documents (3.4).
// 修前在有几千份文档的文件夹里搜「公司名|2024|违约金」,回来的是每一行含任何一个词的字,按文件夹顺序,真正写着答案的那一处排在中间或者已经截掉。
// 现在先给最合适的几段:pattern 按顶层的 | 拆成几个部分,一段里占得越多越靠前,少见的部分算得重,同一份文件别处和路径里有的也算一些。
// 没有模型,没有索引,没有要维护的东西。找和排都在 11 的搜索线程里做(REGEX_SCAN_WORKER_SRC 的 best);本模块不认识别的模块,线程的正文由调用方给。只在文件夹里真有 Office/PDF 时这样做(连同 .md/.txt/.csv);代码等其它文本仍逐行全给 ——
// 改名字的人要的是每一处。allLines:true 时文档也逐行全给。
const DocumentSearch = (() => {
  const PROSE_EXT = /\.(?:md|markdown|txt|csv|tsv)$/i, PROSE_GLOB = '*.{md,markdown,txt,csv,tsv}';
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

  // files: [{ path, relativePath, shared? }], those with hits at least; total = how many there are in the folder. shared = the kept text of a document, in memory that the thread sees without a copy.
  // Never rejects: { passages: [{ at, line, text, hits }], files: [{ at, hits }], hits, encs, timedOut, error }.
  // thread: { source, heading, limitMs } = the text of the search thread, what a heading of the reader looks like, the longest time.
  function rank(files, pattern, thread, { flags = 'i', context = 0, maxResults = PASSAGES_MAX, regexTimeoutMs = 0, total = files.length } = {}) {
    const budgetMs = Math.max(50, Math.min(thread.limitMs, Number(regexTimeoutMs) || thread.limitMs));
    return new Promise(resolve => {
      let worker = null, settled = false;
      const finish = found => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        try { worker?.terminate(); } catch { /* already gone */ }
        resolve({ passages: [], files: [], hits: 0, encs: [], timedOut: false, error: '', ...found });
      };
      const timer = setTimeout(() => finish({ timedOut: true }), budgetMs);
      try {
        const { Worker } = require('worker_threads');
        worker = new Worker(thread.source, { eval: true, workerData: { files, pattern, flags, best: {
          parts: parts(pattern), heading: thread.heading, ctx: Math.max(0, Math.min(5, Number(context) || 0)), budgetMs: budgetMs * 0.8,
          total, passages: Math.max(1, Math.min(PASSAGES_MAX, Number(maxResults) || PASSAGES_MAX)), chars: PASSAGE_CHARS } } });
      } catch (e) { finish({ error: String((e && e.message) || e) }); return; }
      worker.on('message', m => { if (m?.type === 'best') finish(m.found); else if (m?.type === 'error') finish({ error: String(m.error || 'regex error') }); });
      worker.on('error', e => finish({ error: String((e && e.message) || e) }));
      worker.on('exit', () => finish({ error: 'the search worker stopped early' }));
    });
  }
  return Object.freeze({ PROSE_EXT, PROSE_GLOB, FILES_LISTED, parts, rank });
})();
