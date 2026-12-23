'use strict';
// From the lines of a script to what each voice has to say.
// Every change to a text keeps its length, so a position the speech engine reports is a position in the original line.
const { problem } = require('./speech');

const LIMITS = Object.freeze({ lines: 100, lineChars: 5000, chars: 20000, speakers: 24, pauseMs: 20000 });

// ---- cleaning ----
// Pictures, invisible marks and control characters are not speech. A line break is a short pause.
const SKIP = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\uFE00-\uFE0F\u20E3]/u;
const PAUSES = /[,.;:!?，。；：！？、…—]\s*$/;
// Tags of SSML and HTML such as <break time="1s"/> or <b>. Nobody wants them read aloud. Only known names with proper
// attributes count: "x<y and y>z" is a sentence.
const NAMES = 'speak|voice|prosody|emphasis|emph|break|say-as|sub|phoneme|audio|lang|lexicon|mark|bookmark|silence|pitch|rate|volume|spell|pron|partofsp|context|p|s|b|i|u|em|strong|br|span|div|font|small|big|code|(?:mstts|amazon):[a-z-]+';
const TAG = new RegExp('<(?:/\\s*(?:' + NAMES + ')\\s*|(?:' + NAMES + ')(?:\\s+[\\w:-]+\\s*=\\s*(?:"[^"<>]*"|\'[^\'<>]*\'|[^\\s"\'<>/]+))*\\s*/?)>', 'gi');
function clean(text) {
  let out = '';
  for (const c of text.replace(TAG, tag => ' '.repeat(tag.length))) {
    if (c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029') out += PAUSES.test(out) || !out.trim() ? ' ' : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]\s*$/u.test(out) ? '，' : ',';
    else out += SKIP.test(c) ? ' '.repeat(c.length) : c;
  }
  return out;
}
// Letters or digits. A line without them, such as "……", is a silence on purpose.
const speakable = text => /[\p{L}\p{N}]/u.test(text);

// ---- languages ----
const SCRIPTS = [['han', /\p{Script=Han}/u], ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u], ['ko', /\p{Script=Hangul}/u], ['latin', /\p{Script=Latin}/u],
  ['ru', /\p{Script=Cyrillic}/u], ['el', /\p{Script=Greek}/u], ['ar', /\p{Script=Arabic}/u], ['he', /\p{Script=Hebrew}/u], ['th', /\p{Script=Thai}/u], ['hi', /\p{Script=Devanagari}/u]];
const base = language => String(language || '').toLowerCase().split(/[-_]/)[0];
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const languageName = code => { try { return names.of(code) || code; } catch { return code; } };
const letters = text => (text.match(/\p{L}/gu) || []).length;
const wordCount = text => (text.match(/\p{Script=Latin}[\p{Script=Latin}\p{N}'’.-]*/gu) || []).length;

// How much of a text is kana. Japanese sentences have plenty, a Chinese one at most a decorative の.
const kanaShare = text => { const kana = (text.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) || []).length; return kana / Math.max(1, kana + (text.match(/\p{Script=Han}/gu) || []).length); };
// Pieces of one language each. They cover the whole line without a gap.
function split(text, latin = 'en', kana = kanaShare(text) > 0) {
  const runs = [];
  let at = 0;
  for (const c of text) {
    const script = SCRIPTS.find(([, test]) => test.test(c))?.[0];
    // "3D" is one word. The digits go with the letters that follow them.
    const digits = script === 'latin' && /[0-9][0-9.]*$/.exec(text.slice(0, at))?.[0].length || 0;
    const language = !script ? '' : script === 'han' ? kana ? 'ja' : 'zh' : script === 'latin' ? latin : script;
    const last = runs[runs.length - 1];
    if (!last) runs.push({ from: 0, to: c.length, language });
    else if (language && last.language && last.language !== language) {
      // An opening bracket, a quotation mark and such digits belong to what follows.
      const lead = /[\s(（[【「『《“‘"'<]*$/.exec(text.slice(0, at - digits))[0].length + digits;
      const from = Math.max(last.from + 1, at - lead);
      last.to = from;
      runs.push({ from, to: at + c.length, language });
    } else { last.to = at + c.length; last.language ||= language; }
    at += c.length;
  }
  return runs;
}
function join(runs) {
  const out = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    if (last && last.language === run.language) last.to = run.to; else out.push({ ...run });
  }
  return out;
}
// One or two English words inside a mainly Chinese or Japanese sentence stay with its voice. All East Asian voices of
// Windows read English, and a change of speaker in the middle of a sentence sounds worse than an accent.
const EAST = ['zh', 'ja', 'ko'];
// A letter or a word or two in a script without a voice, such as π or Привет, stays with its neighbour as well. Many voices
// know single letters, and what a voice skips is reported. One such letter must not stop a whole script.
function host(text, runs, speaks) {
  const small = run => { const part = text.slice(run.from, run.to), n = letters(part); return EAST.includes(run.language) ? n <= 4 : n <= 14 && part.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length <= 2; };
  const stays = run => run.language && speaks(run.language) && !(run.language === 'ja' && letters(text.slice(run.from, run.to)) <= 2);
  return join(runs.map((run, i) => {
    if (!run.language || stays(run) || !small(run)) return run;
    for (let d = 1; d < runs.length; d++) for (const other of [runs[i - d], runs[i + d]]) if (other && stays(other)) return { ...run, language: other.language };
    return run;
  }));
}
function settle(text, runs, latin) {
  const eastern = run => run && EAST.includes(run.language), own = runs.filter(eastern).reduce((n, run) => n + letters(text.slice(run.from, run.to)), 0);
  if (base(latin) !== 'en' || own < wordCount(text) * 2) return join(runs);
  return join(runs.map((run, i) => {
    const host = eastern(runs[i - 1]) ? runs[i - 1] : eastern(runs[i + 1]) ? runs[i + 1] : null, part = text.slice(run.from, run.to);
    return run.language === latin && host && wordCount(part) <= 2 && letters(part) <= 14 ? { ...run, language: host.language } : run;
  }));
}

// ---- voices ----
const NICK = { 慧慧: 'huihui', 康康: 'kangkang', 瑶瑶: 'yaoyao', 晓晓: 'xiaoxiao', 云希: 'yunxi', 云扬: 'yunyang', 晓伊: 'xiaoyi' };
const HOME = { zh: 'zh-CN', en: 'en-US', pt: 'pt-BR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE' };
const call = voice => voice.name.replace(/^Microsoft\s+/i, '').replace(/\s*-.*$/, '').trim() || voice.name;
// The same person is often there twice, in the newer store and as "Desktop". The first one is kept in the list.
function shelf(voices) {
  const seen = new Set();
  return [...voices].sort((a, b) => (a.route === 'winrt') - (b.route === 'winrt')).map(v => ({ ...v, call: call(v) })).filter(v => {
    const key = v.call.replace(/\s+Desktop$/i, '').toLowerCase() + '|' + v.language;
    return !seen.has(key) && seen.add(key);
  }).map(v => ({ ...v, call: v.call.replace(/\s+Desktop$/i, '') }));
}
const list = voices => voices.map(v => v.call + ' (' + [v.language, v.gender].filter(Boolean).join(', ') + ')').join(', ');
// By id, by name or by a part of the name. "male" and "female" are wishes, not names.
function find(voices, all, wanted) {
  const said = String(wanted).trim(), key = (NICK[said] || said).toLowerCase();
  const exact = all.find(v => v.id.toLowerCase() === key || v.name.toLowerCase() === key);
  if (exact) return voices.find(v => v.id === exact.id) || { ...exact, call: call(exact) };
  return voices.find(v => v.call.toLowerCase() === key) || (key.length > 2 ? voices.find(v => v.name.toLowerCase().includes(key)) : undefined);
}
const gender = wish => /^(?:male|man|男声?|男性)$/i.test(wish) ? 'male' : /^(?:female|woman|女声?|女性)$/i.test(wish) ? 'female' : '';
function candidates(voices, language) {
  const full = String(language).toLowerCase(), home = (HOME[base(language)] || '').toLowerCase();
  const rank = v => v.language.toLowerCase() === full ? 0 : v.language.toLowerCase() === home ? 1 : 2;
  return voices.filter(v => base(v.language) === base(language)).sort((a, b) => rank(a) - rank(b));
}
const reads = (voice, language) => base(voice.language) === base(language) || base(language) === 'en' && EAST.includes(base(voice.language));
const ADD = 'Windows Settings > Time & language > Speech > Manage voices > Add voices (设置 > 时间和语言 > 语音 > 管理语音 > 添加语音)';
function missing(language) {
  const name = languageName(language);
  return problem('voice_missing', 'Windows has no voice for ' + name + ' (' + language + '). Nothing was generated. The user can add one: ' + ADD + ', choose ' + name + ', then try again. It works offline afterwards.');
}

// Where a word stands in a text. "go" is not in "good", but 好 is in 你好: only alphabets put spaces between words.
function places(text, word) {
  const out = [], part = /[\p{Script=Latin}\p{N}\p{Script=Cyrillic}\p{Script=Greek}]/u;
  for (let at = -1; word && (at = text.indexOf(word, at + 1)) >= 0;) {
    const before = text.slice(0, at).slice(-1), after = text.slice(at + word.length, at + word.length + 1);
    if (!(part.test(word[0]) && part.test(before)) && !(part.test(word.slice(-1)) && part.test(after))) out.push([at, at + word.length]);
  }
  return out;
}

// ---- the plan ----
const number = (value, name, lo, hi, fallback) => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < lo || value > hi) throw problem('arguments', name + ' must be a number from ' + lo + ' to ' + hi + '.');
  return value;
};
const LINE = ['text', 'speaker', 'voice', 'rate', 'pitch', 'volume', 'pauseAfterMs', 'emphasis'], CAST = ['voice', 'gender', 'rate', 'pitch', 'volume'];
function known(value, keys, at) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw problem('arguments', at + ' must be an object.');
  const odd = Object.keys(value).filter(k => !keys.includes(k));
  if (odd.length) throw problem('arguments', at + ' has the unknown field ' + odd[0].slice(0, 40) + '. Use ' + keys.join(', ') + '.');
}
const label = (value, at) => {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[\p{Cc}<>]/u.test(value)) throw problem('arguments', at + ' must be a short name.');
  return value.trim();
};

// The checked request. This is what a job stores and what its digest covers, so it holds no choice of voice yet.
function request(args) {
  const { lines, speakers, language } = args;
  if (!Array.isArray(lines) || !lines.length || lines.length > LIMITS.lines) throw problem('arguments', 'lines must be a list of 1 to ' + LIMITS.lines + ' entries. Split a longer script into several calls.');
  let total = 0;
  const out = { lines: lines.map((raw, i) => {
    const at = 'lines[' + i + ']', line = typeof raw === 'string' ? { text: raw } : raw;
    known(line, LINE, at);
    if (typeof line.text !== 'string') throw problem('arguments', at + '.text must be a text.');
    if (line.text.length > LIMITS.lineChars) throw problem('arguments', at + '.text is longer than ' + LIMITS.lineChars + ' characters. Split it at the end of a sentence.');
    total += line.text.length;
    const row = { text: line.text };
    const speaker = label(line.speaker, at + '.speaker'), voice = label(line.voice, at + '.voice');
    if (speaker) row.speaker = speaker;
    if (voice) row.voice = voice;
    for (const [name, lo, hi] of [['rate', 0.5, 2], ['pitch', -5, 5], ['volume', 0, 1], ['pauseAfterMs', 0, LIMITS.pauseMs]]) {
      const value = number(line[name], at + '.' + name, lo, hi);
      if (value !== undefined) row[name] = name === 'pauseAfterMs' ? Math.round(value) : value;
    }
    if (line.emphasis !== undefined && line.emphasis !== null) {
      const words = typeof line.emphasis === 'string' ? [line.emphasis] : line.emphasis;
      if (!Array.isArray(words) || words.length > 8 || words.some(w => typeof w !== 'string' || !w.trim())) throw problem('arguments', at + '.emphasis must be a list of at most 8 words from the text.');
      for (const word of words) if (!places(line.text, word.trim()).length) throw problem('arguments', at + '.emphasis: "' + word.trim().slice(0, 40) + '" does not occur as a word in this line.');
      if (words.length) row.emphasis = words.map(w => w.trim());
    }
    return row;
  }) };
  if (total > LIMITS.chars) throw problem('arguments', 'The script has ' + total + ' characters, the limit for one call is ' + LIMITS.chars + '. Split it into several calls.');
  if (!out.lines.some(line => speakable(clean(line.text)))) throw problem('arguments', 'There is nothing to say: no line has a letter or a digit.');
  if (speakers !== undefined && speakers !== null) {
    if (typeof speakers !== 'object' || Array.isArray(speakers) || Object.keys(speakers).length > LIMITS.speakers) throw problem('arguments', 'speakers must be an object with at most ' + LIMITS.speakers + ' names.');
    out.speakers = Object.fromEntries(Object.entries(speakers).map(([name, raw]) => {
      const at = 'speakers.' + name.slice(0, 60), cast = typeof raw === 'string' ? { voice: raw } : raw;
      known(cast, CAST, at);
      const row = {}, voice = label(cast.voice, at + '.voice'), wish = label(cast.gender, at + '.gender');
      if (voice) row.voice = voice;
      if (wish) { if (!gender(wish)) throw problem('arguments', at + '.gender must be male or female.'); row.gender = gender(wish); }
      for (const [field, lo, hi] of [['rate', 0.5, 2], ['pitch', -5, 5], ['volume', 0, 1]]) { const value = number(cast[field], at + '.' + field, lo, hi); if (value !== undefined) row[field] = value; }
      return [label(name, at), row];
    }));
  }
  if (language !== undefined && language !== null && language !== '') {
    if (typeof language !== 'string' || !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language)) throw problem('arguments', 'language must be a code such as en-GB, de or fr-CA.');
    out.language = language;
  }
  return out;
}

// Who says what. Speakers without a voice get different ones while there are any. Then the same voice speaks higher or lower.
const SHIFTS = [-2, 2, -3.5, 3.5];
function plan(asked, installed) {
  const voices = shelf(installed), latin = EAST.includes(base(asked.language)) ? 'en' : asked.language || 'en', warnings = [];
  const note = text => { if (!warnings.includes(text)) warnings.push(text); };
  const speaks = language => voices.some(v => reads(v, language)), has = language => candidates(voices, language).length > 0;
  // 東京駅の前 is Japanese in a Japanese script, 鲜の茶 is Chinese in a Chinese one.
  const japanese = base(asked.language) === 'ja' || !has('zh') || has('ja') && asked.lines.some(l => kanaShare(l.text) >= 0.3);
  const rows = asked.lines.map((line, i) => {
    const text = clean(line.text), silent = !speakable(text), share = kanaShare(text);
    if (line.text.match(TAG)) note('Line ' + (i + 1) + ': the tag ' + line.text.match(TAG)[0].slice(0, 40) + ' was left out. Use emphasis, rate, pitch or pauseAfterMs.');
    return { line, text, silent, speaker: line.speaker || '', runs: silent ? [] : settle(text, host(text, split(text, latin, share >= 0.3 || share > 0 && japanese), speaks), latin) };
  });
  const weigh = list => {
    const sum = new Map();
    // A Latin word weighs as much as two Chinese characters.
    for (const row of list) for (const run of row.runs) if (run.language) { const part = row.text.slice(run.from, run.to); sum.set(run.language, (sum.get(run.language) || 0) + (wordCount(part) * 2 || letters(part))); }
    return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  // A line of digits alone follows the other lines, then the wish of the caller, then the first installed voice.
  const usual = weigh(rows.map(row => ({ ...row, runs: row.runs.filter(run => speaks(run.language)) }))) || asked.language || base(voices[0]?.language) || 'en';
  // A line that is one or two foreign letters and nothing else.
  for (const row of rows) for (const run of row.runs) if (run.language && !EAST.includes(run.language) && !speaks(run.language) && speaks(usual) && letters(row.text) <= 2) run.language = usual;
  const need = language => {
    const found = candidates(voices, language), able = found.length ? found : voices.filter(v => reads(v, language));
    if (!able.length) throw missing(language);
    if (!found.length) accent(able[0], language);
    return able;
  };
  const accent = (voice, language) => note('No voice for ' + languageName(language) + ' is installed. ' + voice.call + ' reads it with an accent. The user can add one: ' + ADD + '.');
  const named = (wish, language, at) => {
    const kind = gender(wish);
    if (kind) {
      const found = need(language), voice = found.find(v => v.gender === kind);
      if (!voice) note('No ' + kind + ' voice for ' + languageName(language) + ' is installed. ' + found[0].call + ' was used for ' + at + '.');
      return voice || found[0];
    }
    const voice = find(voices, installed, wish);
    if (!voice) throw problem('voice_unknown', at + ': there is no voice called "' + wish + '". Installed: ' + (list(voices) || 'none') + '.');
    return voice;
  };
  const casts = new Map(), used = new Map();
  // "male" as a voice is a wish for a man, and two men are still two people.
  const wishOf = speaker => { const w = asked.speakers && Object.hasOwn(asked.speakers, speaker) ? asked.speakers[speaker] : {}, kind = gender(w.voice || ''); return kind ? { ...w, voice: undefined, gender: kind } : w; };
  // Who asks for a voice by name gets it before the others choose, then who asks for a man or a woman.
  const rank = row => { const wish = wishOf(row.speaker); return wish.voice ? 0 : wish.gender ? 1 : 2; };
  for (const row of [...rows].sort((a, b) => rank(a) - rank(b))) {
    if (row.silent || casts.has(row.speaker)) continue;
    const wish = wishOf(row.speaker), own = rows.filter(r => r.speaker === row.speaker && !r.silent), language = weigh(own) || usual, who = row.speaker ? 'speaker ' + row.speaker : 'the lines without a speaker';
    let voice, shift = 0;
    if (wish.voice) voice = named(wish.voice, language, who);
    // Every line names its own voice: nothing to cast.
    else if (own.every(r => r.line.voice && !gender(r.line.voice))) voice = named(own[0].line.voice, language, who);
    else {
      const all = need(language), kind = wish.gender && all.filter(v => v.gender === wish.gender), pool = kind?.length ? kind : all;
      if (wish.gender && !kind.length) note('No ' + wish.gender + ' voice for ' + languageName(language) + ' is installed. Another one was used for ' + who + '.');
      // Two speakers are told apart best when one is a man and one a woman.
      const unused = pool.filter(v => !used.has(v.id)), heard = new Set([...casts.values()].map(c => c.voice.gender));
      const free = unused.find(v => !heard.has(v.gender)) || unused[0];
      voice = free || pool.reduce((a, b) => used.get(b.id) < used.get(a.id) ? b : a);
      if (!free) {
        shift = SHIFTS[(used.get(voice.id) - 1) % SHIFTS.length];
        if (wish.pitch === undefined) note('There are more speakers than voices. ' + voice.call + ' also speaks for ' + who + ', ' + (shift > 0 ? 'higher' : 'lower') + '.');
      }
    }
    used.set(voice.id, (used.get(voice.id) || 0) + 1);
    casts.set(row.speaker, { voice, rate: wish.rate, pitch: wish.pitch ?? shift, volume: wish.volume, language });
  }
  for (const [name] of Object.entries(asked.speakers || {})) if (!rows.some(r => r.speaker === name)) note('No line belongs to the speaker ' + name + '.');
  const lines = rows.map((row, i) => {
    const { line } = row, cast = casts.get(row.speaker);
    const out = { text: line.text, clean: row.text, speaker: row.speaker, silent: row.silent, rate: line.rate ?? cast?.rate ?? 1, pitch: line.pitch ?? cast?.pitch ?? 0,
      volume: line.volume ?? cast?.volume ?? 1, pauseAfterMs: line.pauseAfterMs, emphasis: line.emphasis || [], runs: [] };
    if (row.silent) return out;
    const main = line.voice ? named(line.voice, weigh([row]) || cast.language, 'line ' + (i + 1)) : cast.voice;
    for (const run of row.runs) {
      const language = run.language || cast.language || usual;
      let voice = main;
      if (line.voice && !gender(line.voice) ? !reads(main, language) : base(main.language) !== base(language)) {
        const same = candidates(voices, language);
        voice = same.find(v => v.gender === main.gender) || same[0];
        if (!voice) {
          if (!reads(main, language)) throw missing(language);
          voice = main;
          accent(main, language);
        } else {
          if (line.voice) note('Line ' + (i + 1) + ': ' + main.call + ' cannot read ' + languageName(language) + '. ' + voice.call + ' reads that part.');
          else if (voice.gender !== main.gender && row.runs.length > 1) note('Line ' + (i + 1) + ' changes from ' + main.call + ' (' + main.gender + ') to ' + voice.call + ' (' + voice.gender + '). No ' + main.gender + ' voice for ' + languageName(language) + ' is installed.');
        }
      }
      const last = out.runs[out.runs.length - 1];
      // The modern route tells no mouth shapes. A voice of the other route says the same words and lends them.
      const twin = voice.route === 'winrt' ? candidates(voices, voice.language).find(v => v.route === 'sapi') : undefined;
      if (last && last.voice.id === voice.id) last.to = run.to; else out.runs.push({ from: run.from, to: run.to, language, voice, ...(twin ? { twin } : {}) });
    }
    return out;
  });
  return { lines, warnings, voices };
}

// ---- what the engine gets ----
// Plain text, or SAPI XML when pitch or stress is wanted. Entities would move every position after them, so the three
// reserved characters become their full-width twins. `where` turns a position in the markup back into one in the line.
// The modern route has its own names for the same things and takes the pitch beside the text.
function script(line, run, route = run.voice.route) {
  const text = line.clean.slice(run.from, run.to), semitones = Math.round(line.pitch * 2) / 2, stress = [];
  for (const word of line.emphasis) stress.push(...places(text, clean(word)));
  stress.sort((a, b) => a[0] - b[0]);
  const rate = Math.max(-10, Math.min(10, Math.round(10 * Math.log(line.rate) / Math.log(3)))), modern = route === 'winrt';
  if ((modern || !semitones) && !stress.length) return { text, markup: false, rate, semitones, where: at => run.from + at };
  const marks = [], [open, shut] = modern ? ['<emphasis level="strong">', '</emphasis>'] : ['<emph><pitch middle="3"><rate speed="-2">', '</rate></pitch></emph>'];
  let out = modern ? '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="' + run.voice.language + '">' : '';
  const put = (from, to) => { marks.push([out.length, from]); out += text.slice(from, to).replace(/[&<>]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)); };
  if (!modern && semitones) out += '<pitch absmiddle="' + Math.max(-10, Math.min(10, semitones * 2)) + '">';
  let at = 0;
  for (const [from, to] of stress) {
    if (from < at) continue;
    put(at, from);
    out += open;
    put(from, to);
    out += shut;
    at = to;
  }
  put(at, text.length);
  if (modern) out += '</speak>'; else if (semitones) out += '</pitch>';
  return { text: out, markup: true, rate, semitones, where: p => { let mark = marks[0]; for (const m of marks) if (m[0] <= p) mark = m; return run.from + Math.min(text.length, mark[1] + p - mark[0]); } };
}

module.exports = { ADD, LIMITS, clean, speakable, split, settle, shelf, find, candidates, request, plan, script, base, list };
