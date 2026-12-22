'use strict';
// Stands in for components/voice/speech.ps1 on machines without Windows voices. Same protocol: one JSON request per line
// on stdin, one JSON answer per line on stdout. The "speech" is one tone per word in a WAV file with the same EVNT chunk
// that SAPI writes, so the component reads real files and real event records.
//
//   RUYI_VOICE_HELPER=<this file>            the component starts it instead of PowerShell
//   RUYI_FAKE_SPEECH={"voices":[…],"delayMs":0,"dieAt":0,"dieOnce":"<file>","deaf":"<regex>","log":"<file>"}
//     delayMs   each request takes this long
//     dieAt     the process ends at the n-th word of work, once if dieOnce names a file that does not exist yet
//     mute      the voice reports no events at all, as some voices of other makers do
//     deaf      characters this voice leaves out without saying so (an English voice and Chinese text)
//     log       every request is appended here
//
// A word after a silence sounds from LEAD ms (at normal speed) after its event on, 60 ms per Chinese character and 40 ms per letter at normal speed.
const fs = require('node:fs');
const RATE = 16000, LEAD = 15, START = 100, TAIL = 500;
const VOICES = [
  { id: 'onecore:FAKE_zhCN_Lan', name: 'Microsoft Lan', language: 'zh-CN', gender: 'female', vendor: 'Microsoft', route: 'sapi' },
  { id: 'desktop:FAKE_zhCN_Lan', name: 'Microsoft Lan Desktop', language: 'zh-CN', gender: 'female', vendor: 'Microsoft', route: 'sapi' },
  { id: 'desktop:FAKE_enUS_Rose', name: 'Microsoft Rose Desktop', language: 'en-US', gender: 'female', vendor: 'Microsoft', route: 'sapi' },
  { id: 'winrt:FAKE_zhCN_Gang', name: 'Microsoft Gang', language: 'zh-CN', gender: 'male', vendor: '', route: 'winrt' }
];

// Markup keeps its length, so positions stay positions in the text that was sent.
function units(text, markup) {
  const plain = markup ? text.replace(/<[^>]*>/g, tag => ' '.repeat(tag.length)) : text, out = [];
  const pattern = /[\p{Script=Han}]{1,2}|[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}'.]*[\p{Script=Latin}\p{N}]|[\p{Script=Latin}\p{N}]|[。！？.!?]|[，,；;：:、…]/gu;
  for (const m of plain.matchAll(pattern)) out.push({ from: m.index, text: m[0], pause: /[。！？.!?]$/.test(m[0]) && !/[\p{L}\p{N}]/u.test(m[0]) ? 600 : /[，,；;：:、…]/.test(m[0]) ? 300 : 0 });
  return out;
}
// SAPI has whole steps of speed, each 3^(1/10). WinRT takes any factor.
function speak({ text, markup, rate = 0, semitones = 0, speed = 1 }, deaf, modern = false) {
  const factor = modern ? speed : 3 ** (rate / 10), words = [], mouth = [], per = RATE / 1000;
  let at = START, stressed = /<emph/.test(text) ? text.match(/<emph[^>]*>(?:<[^>]*>)*([^<]*)/)?.[1] : '';
  for (const unit of units(text, markup)) {
    if (unit.pause) { if (words.length) { mouth.push([at, unit.pause / factor, 0]); at += unit.pause / factor; } continue; }
    if (deaf && deaf.test(unit.text)) continue;
    // A long number is spoken in parts. Each part is reported with the place of the whole number, as SAPI does it.
    if (/^\d{7,}$/.test(unit.text)) {
      for (let part = 0; part < 3; part++) {
        const ms = 400 / factor;
        words.push({ at, from: unit.from, length: unit.text.length, ms, part });
        mouth.push([at, ms, 2]); at += ms;
        if (part < 2) { mouth.push([at, 250 / factor, 0]); at += 250 / factor; }
      }
      continue;
    }
    const ms = Math.round((/\p{Script=Han}/u.test(unit.text) ? 160 * unit.text.length : 60 + 45 * unit.text.length) * (stressed && stressed.includes(unit.text) ? 1.5 : 1) / factor);
    words.push({ at, from: unit.from, length: unit.text.length, ms });
    // Lips together, then open: the first third and the rest.
    mouth.push([at, ms / 3, 21], [at + ms / 3, ms * 2 / 3, 2]);
    at += ms;
  }
  // Slow speech holds the closed lips longer. "等" stands for such a word: its sound starts late.
  for (const w of words) w.lead = (text.substr(w.from, w.length).includes('等') ? 70 : LEAD) / Math.min(1, factor);
  const total = words.length ? at + TAIL : 0, samples = new Int16Array(Math.round(total * per)), tone = 200 * 2 ** (semitones / 12);
  for (const [i, w] of words.entries()) {
    const quiet = !i || w.at > words[i - 1].at + words[i - 1].ms + 1, from = Math.round((w.at + (quiet ? w.lead : 0)) * per), to = Math.round((w.at + w.ms) * per);
    for (let k = from; k < to && k < samples.length; k++) samples[k] = Math.round((stressed && stressed.includes(text.substr(w.from, w.length)) ? 9000 : 6000) * Math.sin(2 * Math.PI * (tone + 40 * (i % 3)) * k / RATE));
  }
  return { samples, words, mouth, total };
}
function wav({ samples, words, mouth }, events) {
  const rows = [];
  const row = (id, at, w, l) => { const b = Buffer.alloc(24); b.writeUInt16LE(id, 0); b.writeBigUInt64LE(BigInt(Math.round(at * RATE / 1000) * 2), 8); b.writeUInt32LE(w >>> 0, 16); b.writeUInt32LE(l >>> 0, 20); rows.push([at, b]); };
  for (const w of words) row(5, w.at, w.length, w.from);
  for (const [at, ms, shape] of mouth) row(8, at, Math.round(ms) << 16, shape);
  rows.sort((a, b) => a[0] - b[0]);
  // The first record names the voice and is followed by its text, as SAPI writes it. A reader has to step over it.
  const name = Buffer.from('FakeVoice\0', 'utf16le'), first = Buffer.alloc(24 + (name.length + 3 & ~3));
  first.writeUInt16LE(3, 0); first.writeUInt16LE(1, 2); first.writeUInt32LE(name.length, 16); first.writeUInt32LE(24, 20); name.copy(first, 24);
  const extra = events ? Buffer.concat([first, ...rows.map(r => r[1])]) : Buffer.alloc(0), data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const head = Buffer.alloc(46);
  head.write('RIFF', 0); head.writeUInt32LE(38 + data.length + (events ? 8 + extra.length : 0), 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(18, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 38); head.writeUInt32LE(data.length, 42);
  const tag = Buffer.alloc(events ? 8 : 0);
  if (events) { tag.write('EVNT', 0); tag.writeUInt32LE(extra.length, 4); }
  return Buffer.concat([head, data, tag, extra]);
}

function serve(options) {
  const voices = options.voices || VOICES;
  let count = 0, chain = Promise.resolve(), buffer = '';
  const answer = value => process.stdout.write(JSON.stringify(value) + '\n');
  const handle = async q => {
    if (options.log) fs.appendFileSync(options.log, JSON.stringify(q) + '\n');
    if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
    if (q.do === 'voices') return answer({ n: q.n, ok: true, voices, trouble: options.trouble || '' });
    if (++count === options.dieAt && !(options.dieOnce && fs.existsSync(options.dieOnce))) { if (options.dieOnce) fs.writeFileSync(options.dieOnce, ''); process.exit(3); }
    const voice = voices.find(v => v.id === q.voice);
    if (!voice) return answer({ n: q.n, ok: false, code: 'voice_missing', error: 'This voice is not installed any more.' });
    const modern = voice.route === 'winrt', made = speak(q, options.deaf ? new RegExp(options.deaf, 'u') : /en-/.test(voice.language) ? /\p{Script=Han}/u : null, modern);
    fs.writeFileSync(q.file, wav(made, !modern && !options.mute));
    answer({ n: q.n, ok: true, ...(modern && !options.mute ? { cues: made.words.map(w => [w.at, w.from, w.from + w.length - 1]) } : {}) });
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => {
    buffer += chunk;
    for (let at; (at = buffer.indexOf('\n')) >= 0;) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (line.trim()) chain = chain.then(() => handle(JSON.parse(line))); }
  });
  process.stdin.on('end', () => process.exit(0));
}
if (require.main === module) serve(JSON.parse(process.env.RUYI_FAKE_SPEECH || '{}'));
module.exports = { VOICES, RATE, LEAD, START, speak, units };
