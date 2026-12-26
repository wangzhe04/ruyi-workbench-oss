// The numbers behind the second group of the conversation search, 「可能相关」: how a passage is kept, and how conversations are
// ranked by it. Only arithmetic lives here. Who may see a row, and whether its text still stands there, is decided in 13ap and
// 13as before anything leaves. Nothing here says that a passage answers a question: it only says how near it is.
//
// A passage is 96 characters of a message (13ap semanticWindows). The model gives 768 numbers for it; the first 384 are kept, one
// byte each. On the development questions that found as many right conversations as the full form, and takes a seventh of the
// space (document 153). One file per conversation, vectors.json: 3.2.1 and older read the new form as "none" and write their own.
const SessionPassages = ((c) => {
  const DIMS = 384, SCHEMA = 4, KEY_BYTES = 32;
  // The newest passages, about one million characters of one conversation. 8 MB is what the other
  // reader of the file accepts: 3.2.1 after a step back.
  const PASSAGES_PER_SESSION = 13000, FILE_BYTES = 8 * 1024 * 1024, MEMORY_BYTES = 160 * 1024 * 1024, IDLE_MS = 10 * 60 * 1000;
  // Below the floor nothing is shown. Chosen across all sets of development questions (document 153): among about 8,500 passages, two of
  // three questions about something that is not there then stay without an answer. The larger the library, the fewer.
  // HINT: when a whole question was asked, a conversation that only shares some words with it has to come this near, or it is left out.
  const FLOOR = 0.72, HINT = 0.67;
  // The model puts a question nearer to texts of its own language, whatever they say. Much of that is one and the same step for all
  // questions: the mean difference between a question in Chinese and one in English about the same text. A question takes the step before it is
  // compared with passages of the other language, and then one floor holds for both. Measured on 562 pairs of development questions
  // (dev-harness/search-groups/language-step.cjs); one byte for each number that is kept. It belongs to this model, as the floor does.
  const STEP = 0.0003115, TO_CHINESE = Int8Array.from(Buffer.from('PfPFPAUiUhYcHOryLf0QSAf1E9vWRrH/BRA4sH29HQD7+C4R2/EU7i8L4DUz3t4n7NDGytX31QPu6OoN4fIX9xIc3EmgMUYMKy/yG39a6P63HwID/D3AIeQEFwQB'
    + 'JNPICxgI8SohL/7S8O8WK/oDVC/hxToP4xW8Ee4c3R3XyA4G7Rnw7O3Z1EPxFQoC8xRABi0OJzv7zjSm+fg19NIA3xg97w0kzvbBLe/SMAcASRm26tXq1A8sBjUCF8/D0hxC/L4o2xCwDj1e1h/+HfXKvjEl2NgX'
    + '/d8EB9fXwcgDs/i/+AIUa7TiMkOzEB8LBQZB5Y4LDfjWIyQQux7xFxMABRY00QvR9bvz+LwOKPf5/BL19OX/HefL7hhX/dwnsQAjHdz70uG1/P0L9fvRPjQeuucOFvUZISEINwLn1QXf7CAJAikM2zDwLfUR0v0B'
    + 'DtbU/eI7IfpC1fAP1hjtMS/6Gyod2wvNCzUnt+TnB+kL99nj+NPSsvOlCQX4/x8FOv4v', 'base64'));
  const TOWARDS = Float32Array.from(TO_CHINESE, value => value * STEP);
  // Bits of the mark of a passage. BOTH: the letters do not say which of the two languages it is. People who work with software write
  // Chinese with commands and error messages in it, and by its letters much of that counts as English. (Also: neither, or another script.)
  const ENGLISH = 1, HEAD = 2, BOTH = 4;
  // Such a text lies between the languages: with the step it often moves away, and without the step it stands a little lower than a text in
  // the language of the question. So the larger value counts, and without the step this much is added. Chosen like the floor
  // (dev-harness/search-groups/mixed-questions.cjs): the smallest addition with which these pairs are found as well as before the step.
  const BETWEEN = 0.025;
  const NO_PLACE = 0xffffffff;                         // name and summary stand in no message
  const HEX = /^[a-f0-9]{64}$/;
  const hash = value => c.createHash('sha256').update(value).digest('hex');

  function markOf(text, head = false) {
    let han = 0, latin = 0, others = 0;
    for (const char of text) { if (/[A-Za-z]/.test(char)) latin++; else if (/\p{Script=Han}/u.test(char)) han++; else if (/(?!\p{Script=Latin})\p{L}/u.test(char)) others++; }
    return (han * 2 >= latin ? 0 : ENGLISH) | (head ? HEAD : 0) | (others || !han === !latin ? BOTH : 0);
  }
  // The largest number becomes 127. The length is taken from the rounded numbers, so that every passage is compared alike.
  function compress(vector) {
    const dims = Math.min(DIMS, vector.length), codes = new Int8Array(dims); let top = 0;
    for (let n = 0; n < dims; n++) top = Math.max(top, Math.abs(vector[n]));
    if (!(top > 0) || !Number.isFinite(top)) return null;
    for (let n = 0; n < dims; n++) codes[n] = Math.round(vector[n] / top * 127);
    return codes;
  }
  function unit(values) {
    const out = Float32Array.from(values); let sum = 0;
    for (const value of out) sum += value * value;
    const length = Math.sqrt(sum); if (!(length > 0)) return null;
    for (let n = 0; n < out.length; n++) out[n] /= length;
    return out;
  }
  // own: the question as it is, for passages in its own language. For the rest it takes the step: way says in which direction, and length how
  // long it is afterwards. What the step adds to a passage is known beforehand (steps), so a search multiplies its numbers only once.
  function question(vector, mark, towards = TOWARDS) {
    const own = unit(vector.slice(0, DIMS)), way = mark & ENGLISH ? 1 : -1; if (!own) return null;
    let sum = 0; for (let n = 0; n < own.length; n++) { const value = own[n] + way * towards[n]; sum += value * value; }
    return sum > 0 ? { own, way, length: Math.sqrt(sum) } : null;
  }
  // Name and summary as they count for the search. A name that stands in both places counts once.
  const headTexts = meta => [...new Map([['title', meta?.title], ['brief.title', meta?.brief?.title], ['summary', meta?.summary], ['brief.gist', meta?.brief?.gist]]
    .filter(([, text]) => typeof text === 'string' && text.trim().length > 1).map(([field, text]) => [text, [field, text.slice(0, 8192)]])).values()];
  // rows: [{ key, sha, mark, place, codes }], the newest first. place: which message.
  // basis: digest of the stored rows of the conversation that this file was prepared from. complete holds for exactly those.
  function pack(rows, { sessionId, space, basis, complete }) {
    const dims = rows[0]?.codes.length || DIMS, codes = Buffer.alloc(rows.length * dims), keys = Buffer.alloc(rows.length * KEY_BYTES), texts = Buffer.alloc(rows.length * KEY_BYTES), marks = Buffer.alloc(rows.length), places = Buffer.alloc(rows.length * 4);
    rows.forEach((row, n) => {
      codes.set(new Uint8Array(row.codes.buffer, row.codes.byteOffset, dims), n * dims);
      keys.write(row.key, n * KEY_BYTES, 'hex'); texts.write(row.sha, n * KEY_BYTES, 'hex'); marks[n] = row.mark; places.writeUInt32LE(row.place, n * 4);
    });
    return { schema: SCHEMA, sessionId, space, basis, complete: complete === true, scripts: 1, dims, count: rows.length,
      keys: keys.toString('base64'), texts: texts.toString('base64'), marks: marks.toString('base64'), places: places.toString('base64'), codes: codes.toString('base64') };
  }
  // scripts: the marks know BOTH. The previews of 3.3 wrote files without it. They serve as they are, and get it without the model (13ap).
  function unpack(value, sessionId, space, towards = TOWARDS) {
    if (!value || value.schema !== SCHEMA || value.sessionId !== sessionId || value.space !== space || !HEX.test(value.basis || '')
      || !Number.isSafeInteger(value.dims) || value.dims < 1 || value.dims > DIMS || !Number.isSafeInteger(value.count) || value.count < 0 || value.count > PASSAGES_PER_SESSION) return null;
    const field = (name, size) => { const bytes = typeof value[name] === 'string' ? Buffer.from(value[name], 'base64') : null; return bytes && bytes.length === value.count * size ? bytes : null; };
    const keys = field('keys', KEY_BYTES), texts = field('texts', KEY_BYTES), marks = field('marks', 1), where = field('places', 4), raw = field('codes', value.dims);
    if (!keys || !texts || !marks || !where || !raw) return null;
    // Buffers of this size share one block of memory with others: numbers that stay get memory of their own.
    const codes = new Int8Array(raw.length); codes.set(new Int8Array(raw.buffer, raw.byteOffset, raw.length));
    const lengths = new Float32Array(value.count), steps = new Float32Array(value.count), dims = value.dims;
    for (let n = 0, at = 0; n < value.count; n++, at += dims) { let sum = 0, step = 0; for (let k = 0; k < dims; k++) { const code = codes[at + k]; sum += code * code; step += code * towards[k]; } lengths[n] = Math.sqrt(sum) || 1; steps[n] = step; }
    return { space, basis: value.basis, complete: value.complete === true, scripts: value.scripts === 1, dims, count: value.count, codes, lengths, steps, keys: Uint8Array.from(keys), texts: Uint8Array.from(texts), marks: Uint8Array.from(marks), places: Uint32Array.from({ length: value.count }, (_, n) => where.readUInt32LE(n * 4)) };
  }
  const hexAt = (bytes, n) => Buffer.from(bytes.buffer, bytes.byteOffset + n * KEY_BYTES, KEY_BYTES).toString('hex');
  const rowsOf = entry => Array.from({ length: entry.count }, (_, n) => ({ key: hexAt(entry.keys, n), sha: hexAt(entry.texts, n), mark: entry.marks[n], place: entry.places[n], codes: entry.codes.slice(n * entry.dims, (n + 1) * entry.dims) }));
  // 3.1 and 3.2 kept 768 decimal numbers per passage. They took hours to compute, so they are rounded and not thrown away.
  // Without the digest of its text a passage cannot be proved later: such files of early previews start again.
  function rowsOfOldFile(value, sessionId, space) {
    if (!value || value.schema !== 3 || value.sessionId !== sessionId || value.space !== space || value.dims !== 768 || !value.entries || typeof value.entries !== 'object' || !value.texts || typeof value.texts !== 'object') return [];
    const out = [];
    for (const [key, text] of Object.entries(value.entries)) {
      const sha = value.texts[key]; if (!HEX.test(key) || !HEX.test(sha || '') || typeof text !== 'string') continue;
      const bytes = Buffer.from(text, 'base64'); if (bytes.length !== 768 * 4) continue;
      const codes = compress(Array.from({ length: DIMS }, (_, n) => bytes.readFloatLE(n * 4))); if (codes) out.push({ key, sha, mark: 0, place: 0, codes });   // mark and place are set again when the conversation is prepared
    }
    return out;
  }

  // What is in memory. read(sid) gives the file of a conversation or null. The caller asks for the newest conversations first:
  // when the space is used up, the later ones are read again for every search.
  function store({ read, setTimer, clearTimer }) {
    const kept = new Map(); let bytes = 0, generation = 0, timer = null;
    const sizeOf = entry => entry.count * (entry.dims + 2 * KEY_BYTES + 13) + 512;
    const drop = sid => { const entry = kept.get(sid); if (entry) { kept.delete(sid); bytes -= sizeOf(entry); } }, evict = sid => { generation++; drop(sid); };
    const clear = () => { generation++; kept.clear(); bytes = 0; if (timer !== null) clearTimer?.(timer); timer = null; };
    const used = () => { if (!setTimer) return; if (timer !== null) clearTimer?.(timer); timer = setTimer(() => { timer = null; clear(); }, IDLE_MS); timer?.unref?.(); };
    function put(sid, entry) { drop(sid); if (!entry || bytes + sizeOf(entry) > MEMORY_BYTES) return; kept.set(sid, entry); bytes += sizeOf(entry); if (timer === null) used(); }
    // keep false: the preparation in the background goes through the whole library and must not fill the memory with it.
    async function load(sid, space, keep = true) {
      const known = kept.get(sid); if (known && known.space === space) return known;
      const started = generation, entry = unpack(await read(sid), sid, space);
      if (keep && started === generation && entry) put(sid, entry);   // cleared or deleted meanwhile: what was read serves this once and is not kept
      return entry;
    }
    return { load, put, evict, clear, used, has: (sid, space) => kept.get(sid)?.space === space, size: () => kept.size, bytes: () => bytes };
  }

  // The nearest passages of one conversation, best first, with what the ranking of conversations goes by.
  function nearest(entry, asked, mark, wanted = 3) {
    const { codes, lengths, steps, marks, dims, count } = entry, { own, way, length } = asked; if (own.length !== dims || !count) return null;
    // A question in English alone needs no addition: the step reaches Chinese texts with English terms, too.
    const between = (mark & (ENGLISH | BOTH)) === ENGLISH ? 0 : BETWEEN;
    const best = []; let name = null;   // the name of a conversation counts for its place; to show, a passage of its text is better
    for (let n = 0, at = 0; n < count; n++, at += dims) {
      let dot = 0; for (let k = 0; k < dims; k++) dot += own[k] * codes[at + k];
      let value = dot / lengths[n];
      if ((marks[n] ^ mark) & ENGLISH) {   // the larger one counts. Without Math.max: with it the whole loop took a quarter longer
        const after = (dot + way * steps[n]) / length / lengths[n];
        if ((marks[n] | mark) & BOTH) value += between; if (after > value) value = after;
      }
      if (marks[n] & HEAD) { if (!name || value > name.value) name = { n, value }; continue; }
      if (best.length < wanted || value > best[best.length - 1].value) { best.push({ n, value }); best.sort((a, b) => b.value - a.value); if (best.length > wanted) best.pop(); }
    }
    return { best, name, value: Math.max(best[0]?.value ?? -1, name?.value ?? -1) };
  }

  // The question as numbers, or why there are none: off, loading, unavailable, timeout.
  async function ask(encoder, query, { scopeId, signal, deadline, guard }) {
    const waiting = new Set(['loading', 'warming', 'cold', 'starting', 'preparing']);
    const described = await encoder.prepare({ scopeId, signal, deadline, budgetMs: 250 }); await guard();
    const stateOf = value => value?.reason === 'disabled' ? 'off' : waiting.has(value?.state) ? 'loading' : ['timeout', 'overloaded'].includes(value?.reason) ? 'timeout' : 'unavailable';
    if (described?.available !== true) return { state: stateOf(described) };
    if (described.modelId === 'embeddinggemma-2-text-q4' && described.policyReady !== true) return { state: 'unavailable' };
    const model = described.modelFingerprint, minimumBudgetMs = Math.max(1, encoder.estimateEncodingBudget?.('query', 1, [query]) || 1);
    const options = { role: 'query', priority: 'query', scopeId, signal, deadline, budgetMs: Math.max(1, deadline - Date.now()), minimumBudgetMs, beforeEncode: guard };
    let result = await encoder.encode([query], options); await guard();
    if (!result?.ok) return { state: stateOf(result) };
    if (described.modelId === 'embeddinggemma-2-text-q4') result = SemanticRuntimeTransportProof.verify(result, { texts: [query], role: 'query', scopeId, modelFingerprint: model });
    if (result.modelFingerprint !== model || !Array.isArray(result.vectors) || result.vectors.length !== 1 || result.truncated?.[0]) return { state: 'unavailable' };
    const mark = markOf(query), vectors = question(result.vectors[0], mark);
    return vectors ? { state: 'ready', vectors, mark, model } : { state: 'unavailable' };
  }
  // The rows of the second group: near by meaning, and with some of the typed words. One of each in turn, meaning first, so
  // that neither can push the other out: a name that was typed right counts little for the model. The page does the same (public/js/session-search-state.js mixRelated).
  function mix(near, some, limit, idOf = row => row.id) {
    const out = [], seen = new Set(), lists = [near.slice(), some.slice()];
    for (let turn = 0; out.length < limit && (lists[0].length || lists[1].length); turn++) {
      const row = lists[turn % 2].shift() || null; if (!row || seen.has(idOf(row))) continue;
      seen.add(idOf(row)); out.push(row);
    }
    return out;
  }
  // A question about a code lists only conversations that hold it: { id, named, words, bare }, the newest first. Those that are named after it
  // and those that mention it take turns, so that neither can push the other out; in both the ones with more of the other words come first.
  // bare: nothing but the code is there. That says little, so such rows stay only while they are few.
  function withCode(rows, few = 10) {
    const [names, mentions] = [true, false].map(named => { const mine = rows.filter(row => row.named === named), crowd = mine.filter(row => row.bare).length > few; return mine.filter(row => !crowd || !row.bare).sort((a, b) => b.words - a.words); });
    return !mentions.length || names[0]?.words >= mentions[0].words ? mix(names, mentions, rows.length) : mix(mentions, names, rows.length);
  }

  return Object.freeze({ mix, withCode, DIMS, PASSAGES_PER_SESSION, FILE_BYTES, MEMORY_BYTES, HEAD, NO_PLACE, hash, headTexts, markOf, compress, pack, unpack, rowsOf, rowsOfOldFile, hexAt, store, nearest, ask, question, TOWARDS, FLOOR, HINT });
})(require('node:crypto'));
