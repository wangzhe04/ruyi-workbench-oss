'use strict';
// The index of the local library (3.4, L0). Not part of the product before the gate is passed; then it moves to
// resources/library-worker.cjs. One database per allowed folder: withdrawing a folder means closing it and deleting the file.
//
//   files     one row per file, with its whole text (compressed) or the reason why there is none
//   passages  where each passage of about 500 characters begins and ends in that text, and how a person would name the place
//   words     the word index: name of the file, headings above the passage, the passage. It holds no text of its own.
//
// Runs in a worker thread, so that a long search never holds up the program: every message { id, op, … } gets one answer.
const { parentPort, isMainThread } = require('node:worker_threads');
const zlib = require('node:zlib'), crypto = require('node:crypto');

const PASSAGE = 500, LONGEST = 900, PER_FILE = 3, HITS = 8, SHOWN = 5000;
// Pairs of Chinese characters and whole Latin words, the rule of 06h retrievalTerms without its pieces of three letters:
// they triple the index, and a beginning of a word is found with a star. Numbers count from the first digit on.
function terms(input) {
  const source = String(input || '').normalize('NFKC').toLowerCase(), out = [];
  for (const [word] of source.matchAll(/[a-z0-9à-öø-ÿ][a-z0-9à-öø-ÿ_.-]{0,63}/g)) {
    const whole = word.replace(/^[_.-]+|[_.-]+$/g, ''); if (whole.length < 2 && !/\d/.test(whole)) continue;
    out.push(whole); const parts = whole.split(/[_.-]+/); if (parts.length > 1) for (const part of parts) if (part.length >= 2 || /\d/.test(part)) out.push(part);
  }
  for (const [run] of source.matchAll(/[㐀-鿿]+/g)) for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2));
  return out;
}
// Words that stand in every question and say nothing about it. They would only make "all words" rarer.
const EMPTY = new Set(('a an and any are as at be been by can could did do does for from had has have how if in into is it its may much many must of on or our shall should so than that the their them then there these they this those to under up was we were what when where which who whom whose why will with would you your '
  + '什么 多少 几个 怎么 如何 哪个 哪些 哪里 是否 请问 一下 可以 我们 你们 他们 的是 是多 少天 里的 是什 么时 时候 多久 有没 没有').split(' '));

// ── places ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// The reader writes "## Page 3", "## Sheet "Offer" (xl/…)", "## ppt/slides/slide2.xml" between the parts of a document.
const PART = /^## (?:(Page \d+)$|Sheet "(.*)" (?:\(hidden\) )?\(xl\/[^)]*\)$|ppt\/slides\/slide(\d+)\.xml$|([\w./-]+\.xml)$)/;
function passagesOf(text, ext, headings = []) {
  const lines = text.split('\n'), known = new Map(headings), out = []; let at = 0, part = '', trail = [], from = -1, end = 0, firstLine = 0, size = 0;
  const close = () => { if (from >= 0 && text.slice(from, end).trim()) out.push({ start: from, end, place: part && !part.startsWith('#') ? part : trail.length ? trail.at(-1).text : ext === '.docx' ? '' : 'line ' + firstLine, heads: [part.replace(/^#/, ''), ...trail.map(row => row.text)].filter(Boolean).join(' ') }); from = -1; size = 0; };
  for (const [index, raw] of lines.entries()) {
    const start = at, line = raw.replace(/\r$/, ''); at += raw.length + 1; const named = PART.exec(line);
    if (named) { close(); trail = []; part = named[1] ? named[1].toLowerCase() : named[2] !== undefined ? 'sheet ' + named[2] : named[3] ? 'slide ' + named[3] : '#'; if (part === '#') part = ''; continue; }
    const level = known.get(index + 1) || (ext === '.md' && /^(#{1,6})\s+\S/.exec(line)?.[1].length) || 0;
    if (level) { close(); trail = trail.filter(row => row.level < level); trail.push({ level, text: line.replace(/^#+\s*/, '').trim().slice(0, 120) }); }
    if (size && size + line.length > PASSAGE) close();
    // A line longer than a passage (a paragraph of a Word file) is cut at the end of a sentence.
    for (let pos = 0; pos < line.length || pos === 0;) {
      let cut = line.length; if (cut - pos > LONGEST) { const window = line.slice(pos, pos + LONGEST), stop = Math.max(...['。', '；', '. ', '; ', '！', '？'].map(mark => window.lastIndexOf(mark))); cut = pos + (stop > PASSAGE / 2 ? stop + 1 : LONGEST); }
      if (from < 0) { from = start + pos; firstLine = index + 1; } end = start + cut; size += cut - pos; if (cut < line.length) close(); if (cut === pos) break; pos = cut;
    }
  }
  close(); return out;
}

// ── database ────────────────────────────────────────────────────────────────────────────────────────────────────────
class Library {
  constructor(file) {
    const { DatabaseSync } = require('node:sqlite'); this.db = new DatabaseSync(file);
    // A damaged file must not stay open: Windows would not let anybody delete it.
    try { this.prepare(); } catch (error) { this.db.close(); throw error; }
  }
  prepare() {
    // WAL: a search never waits for the reader that adds files, and a power cut leaves the last finished step.
    this.db.exec(`pragma journal_mode=wal; pragma synchronous=normal; pragma temp_store=memory; pragma cache_size=-24000;
      create table if not exists files(id integer primary key, path text unique not null, size integer, mtime real, changed text, hash text, state text not null, why text, notRead text, headings text, text blob);
      create table if not exists passages(id integer primary key, file integer not null, n integer not null, start integer not null, "end" integer not null, place text, heads text, hash text not null);
      create index if not exists passages_file on passages(file, n);
      create virtual table if not exists words using fts5(name, heads, body, content='', contentless_delete=1, tokenize="ascii tokenchars '_.-'");`);
    const p = sql => this.db.prepare(sql);
    this.sql = { file: p('select * from files where path=?'), byId: p('select * from files where id=?'), add: p('insert into files(path,size,mtime,changed,hash,state,why,notRead,headings,text) values(?,?,?,?,?,?,?,?,?,?)'), passage: p('insert into passages(file,n,start,"end",place,heads,hash) values(?,?,?,?,?,?,?)'),
      words: p('insert into words(rowid,name,heads,body) values(?,?,?,?)'), dropWords: p('delete from words where rowid in (select id from passages where file=?)'), dropPassages: p('delete from passages where file=?'), dropFile: p('delete from files where id=?'),
      one: p('select * from passages where id=?'), near: p('select * from passages where file=? and n between ? and ? order by n'),
      find: p('select rowid as id, bm25(words, 2.0, 1.5, 1.0) as score from words where words match ? order by score limit ?') };
  }
  // Everything about one file in one step: either all of it is in, or none.
  put(row) {
    const { path: name, size = 0, mtime = 0, changed = '', text = null, why = '', notRead = [], headings = [] } = row;
    this.db.exec('begin immediate');
    try {
      const old = this.sql.file.get(name); if (old) this.forget(old.id);
      const readable = typeof text === 'string' && /\S/.test(text), hash = readable ? crypto.createHash('sha256').update(text).digest('hex').slice(0, 24) : '';
      const { lastInsertRowid: id } = this.sql.add.run(name, size, mtime, changed, hash, readable ? 'read' : 'unread', readable ? '' : why || 'no_text', JSON.stringify(notRead), JSON.stringify(headings), readable ? zlib.deflateRawSync(text) : null);
      let count = 0;
      if (readable) {
        const ext = /\.[^./\\]+$/.exec(name)?.[0].toLowerCase() || '', title = terms(name.replace(/\.[^./\\]+$/, '')).join(' ');
        for (const [n, passage] of passagesOf(text, ext, headings).entries()) {
          const body = text.slice(passage.start, passage.end), { lastInsertRowid } = this.sql.passage.run(id, n, passage.start, passage.end, passage.place, passage.heads, crypto.createHash('sha256').update(body).digest('hex').slice(0, 16));
          this.sql.words.run(lastInsertRowid, title, terms(passage.heads).join(' '), terms(body).join(' ')); count++;
        }
      }
      this.db.exec('commit'); return { id: Number(id), passages: count };
    } catch (error) { try { this.db.exec('rollback'); } catch { /* the first error counts */ } throw error; }
  }
  forget(id) { this.sql.dropWords.run(id); this.sql.dropPassages.run(id); this.sql.dropFile.run(id); }
  remove(name) { const row = this.sql.file.get(name); if (!row) return false; this.db.exec('begin immediate'); try { this.forget(row.id); this.db.exec('commit'); } catch (error) { this.db.exec('rollback'); throw error; } return true; }
  textOf(id) { const row = this.sql.byId.get(id); return row?.text ? zlib.inflateRawSync(row.text).toString('utf8') : ''; }

  // Several wordings of one question. A passage counts with its best wording, and a little more when others find it, too.
  search({ queries = [], limit = HITS, shown = SHOWN } = {}) {
    const best = new Map(), asked = queries.map(text => String(text || '').slice(0, 300)).filter(text => text.trim()).slice(0, 5);
    const wordings = asked.map(query => { const all = [...new Set(terms(query))], real = all.filter(word => !EMPTY.has(word)); return { query, words: real.length ? real : all }; }).filter(row => row.words.length);
    // "invoice" also finds "invoices", and the other way round.
    const match = word => /^[a-zà-ÿ]{4,}$/.test(word) ? '"' + word.replace(/(?:es|s)$/, '') + '"*' : '"' + word.replace(/"/g, '') + '"';
    for (const { words } of wordings) {
      const rows = this.sql.find.all(words.map(match).join(' OR '), 200); if (!rows.length) continue; const top = -rows[0].score || 1;
      for (const row of rows) { const score = -row.score / top, kept = best.get(row.id); if (kept) { kept.score = Math.max(kept.score, score) + 0.08 * Math.min(kept.score, score); } else best.set(row.id, { id: row.id, score }); }
    }
    const files = new Map(), texts = new Map(), seen = new Map(), out = []; let room = shown;
    for (const hit of [...best.values()].sort((a, b) => b.score - a.score || a.id - b.id)) {
      if (out.length >= limit || room < 80) break;
      const passage = this.sql.one.get(hit.id), used = files.get(passage.file) || 0; if (used >= PER_FILE) continue;
      const twin = seen.get(passage.hash), file = this.sql.byId.get(passage.file); if (twin) { if (twin.alsoIn.length < 5 && twin.path !== file.path) twin.alsoIn.push(file.path); continue; }
      if (!texts.has(file.id)) texts.set(file.id, this.textOf(file.id));
      const text = texts.get(file.id).slice(passage.start, passage.end).trim().slice(0, room); files.set(passage.file, used + 1); room -= text.length;
      // Compared word by word, never by the score: does one wording stand completely in name, headings and passage? Not asked of
      // the word index: "match ? and rowid = ?" answers yes for every passage (SQLite 3.51.2), and detail=column ranks all alike.
      const there = terms(file.path + ' ' + passage.heads + ' ' + text), known = new Set(there), stem = word => /^[a-zà-ÿ]{4,}$/.test(word) ? word.replace(/(?:es|s)$/, '') : '';
      const complete = wordings.some(({ words }) => words.every(word => known.has(word) || stem(word) && there.some(other => other.startsWith(stem(word)))));
      const row = { id: hit.id, path: file.path, place: passage.place, changed: file.changed, match: complete ? 'all words' : 'some words', notRead: JSON.parse(file.notRead), alsoIn: [], text }; seen.set(passage.hash, row); out.push(row);
    }
    return { passages: out, ...this.count() };
  }
  // The text around a passage that was shown.
  around({ ref, before = 1, after = 1, shown = SHOWN }) {   // not "id": that is the number of the message
    const passage = this.sql.one.get(ref); if (!passage) return null;
    const step = value => Math.min(20, Math.max(0, Math.floor(Number(value) || 0))), file = this.sql.byId.get(passage.file), rows = this.sql.near.all(passage.file, passage.n - step(before), passage.n + step(after)), text = this.textOf(file.id);
    return { path: file.path, place: rows[0].place === rows.at(-1).place ? passage.place : [rows[0].place, rows.at(-1).place].filter(Boolean).join(' – '), changed: file.changed, notRead: JSON.parse(file.notRead), text: text.slice(rows[0].start, rows.at(-1).end).slice(0, shown), first: rows[0].n === 0, last: rows.at(-1).end >= text.trimEnd().length };
  }
  count() { const row = this.db.prepare("select count(*) as files, sum(state='unread') as unread from files").get(); return { files: row.files, unread: row.unread || 0 }; }
  stats() { return { ...this.count(), passages: this.db.prepare('select count(*) as n from passages').get().n, characters: this.db.prepare('select sum("end"-start) as n from passages').get().n || 0, reasons: this.db.prepare("select why, count(*) as n from files where state='unread' group by why").all(), sound: this.db.prepare('pragma quick_check').get().quick_check }; }
  tidy() { this.db.exec("insert into words(words) values('optimize'); pragma wal_checkpoint(truncate); vacuum;"); return true; }
  close() { this.db.close(); return true; }
}
module.exports = { Library, terms, passagesOf };

if (!isMainThread && parentPort) {
  let library = null;
  parentPort.on('message', ({ id, op, ...rest }) => {
    try {
      let value;
      if (op === 'open') { library?.close(); library = new Library(rest.file); value = library.count(); }
      else if (!library) throw Object.assign(Error('no folder is open'), { code: 'library_closed' });
      else if (op === 'put') value = rest.rows.map(row => library.put(row)); else if (op === 'remove') value = rest.paths.map(name => library.remove(name));
      else if (op === 'search') value = library.search(rest); else if (op === 'around') value = library.around(rest);
      else if (op === 'stats') value = library.stats(); else if (op === 'tidy') value = library.tidy(); else if (op === 'close') { value = library.close(); library = null; }
      else throw Object.assign(Error('unknown step ' + op), { code: 'library_op' });
      parentPort.postMessage({ id, value });
    } catch (error) { parentPort.postMessage({ id, error: { code: error?.code || 'library_failed', errcode: error?.errcode, message: String(error?.message || error).slice(0, 300) } }); }
  });
}
