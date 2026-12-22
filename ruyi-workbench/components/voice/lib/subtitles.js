'use strict';
// SRT and WebVTT from the word times. A long line becomes several captions, broken at its own punctuation where possible.
const pad = (n, size = 2) => String(n).padStart(size, '0');
const stamp = (ms, mark) => pad(Math.floor(ms / 3600000)) + ':' + pad(Math.floor(ms / 60000) % 60) + ':' + pad(Math.floor(ms / 1000) % 60) + mark + pad(ms % 1000, 3);
// East Asian characters take about two columns.
const width = text => [...text].reduce((n, c) => n + (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(c) ? 2 : 1), 0);
const WIDE = 42;

function captions(lines) {
  const out = [];
  for (const line of lines) {
    if (!line.words.length) continue;
    const text = line.text.replace(/\s/g, ' ');
    let first = 0;
    const put = (last, to) => {
      const from = first ? line.words[first].from : 0, part = text.slice(from, to).replace(/\s+/g, ' ').trim();
      // An opening bracket or quotation mark before the word stays with it.
      const lead = first ? /[（(【「『《“‘"']*$/.exec(text.slice(0, from))[0] : '';
      if (part) out.push({ startMs: first ? line.words[first].startMs : line.startMs, endMs: line.words[last].endMs, text: lead + part, speaker: line.speaker || '' });
    };
    for (let i = 0, soft = -1; i < line.words.length; i++) {
      const next = line.words[i + 1], from = first ? line.words[first].from : 0;
      if (!next) { put(i, text.length); break; }
      const after = text.slice(line.words[i].to, next.from), strong = /[.!?。！？；;…]/.test(after), size = width(text.slice(from, next.from));
      if (/[,，、:：]/.test(after)) soft = i;
      const full = width(text.slice(from, next.to)) > WIDE;
      if (strong && size > WIDE / 3 || full) {
        const at = full && !strong && soft >= first ? soft : i, stop = line.words[at + 1];
        put(at, stop.from - /[（(【「『《“‘"']*$/.exec(text.slice(0, stop.from))[0].length);
        first = at + 1; i = at; soft = -1;
      }
    }
  }
  for (const [i, cue] of out.entries()) { const next = out[i + 1]; if (next && cue.endMs > next.startMs) cue.endMs = next.startMs; cue.endMs = Math.max(cue.endMs, cue.startMs + 1); }
  return out;
}
const srt = cues => cues.map((c, i) => (i + 1) + '\r\n' + stamp(c.startMs, ',') + ' --> ' + stamp(c.endMs, ',') + '\r\n' + c.text + '\r\n').join('\r\n');
const safe = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const vtt = cues => 'WEBVTT\n\n' + cues.map(c => stamp(c.startMs, '.') + ' --> ' + stamp(c.endMs, '.') + '\n' + (c.speaker ? '<v ' + safe(c.speaker) + '>' : '') + safe(c.text) + '\n').join('\n');
module.exports = { captions, srt, vtt };
