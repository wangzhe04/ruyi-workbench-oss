'use strict';
// Live talk (4.0): what was heard while Ruyi was reading aloud. The microphone brings a little of its own voice, too, and the recognizer writes that down in front of
// the words of the person: 合计停一下, 120等一下. Alone that would be a sentence for a thread. read: what was read aloud while it was spoken. Held by unit/talk-echo.test.js.
// A stop that is missed is the worst that can happen here, and a pause that nobody wanted is cheap: so while it reads, a stop is recognized by less than otherwise.
import { afterStop, bare, numbers, saysNo, saysStop, saysYes } from './talk-words.js';

const NUMBER = /^[\d零〇一二两三四五六七八九十百千万亿点]+$/u;      // it says 一百二十万, and that is written 120
// One syllable as it was written for 停 (measured: 平 瓶 一庭 一频 停ing 婷ing), 等一下 without its beginning, and 别念了 (别点了 别你了 别年了 别野了 点点了 接定了).
const NEARLY = /^(?:[一食]?[停庭婷廷亭挺听平瓶评屏苹凭萍频](?:ing)?|[别点接年][念年你点定野脸面]了|[停庭婷廷亭提]?[一以]下)$/u;
const short = text => saysStop(text, true) || NEARLY.test(text);

// Is this the beginning of what was heard, and is it only its own voice?
function own(head, read) {
  if (!head || read.includes(head) || NUMBER.test(head.replace(/^是/u, '')) && /[\d零一二两三四五六七八九十百千万亿]/u.test(read)) return true;
  let at = 0; for (const sign of read) if (sign === head[at]) at += 1;      // some signs of it, in their order: 是百万 of 是一百二十万
  return head.length <= 4 && at === head.length;
}
// The words behind its own voice when those are a stop, otherwise null. What stands as a whole in the text that was read is no stop: 很好听.
export function stopWhileReading(text, read) {
  const said = [...bare(text)], from = bare(read); if (!said.length || !from || from.includes(said.join('')) && said.length > 1) return null;
  for (let at = Math.max(0, said.length - 10); at < said.length; at += 1) { const end = said.slice(at).join(''); if (short(end) && own(said.slice(0, at).join(''), from)) return end; }
  return null;
}
// What was said after the stop. known: a stop was heard in it before, with a pause behind it. atWork: as for saysStop, when nothing was read aloud.
export function afterStopWhileReading(text, read, known, atWork = Boolean(read)) {
  if (stopWhileReading(text, read) !== null) return '';
  const whole = String(text || '').trim(), cut = line_ => { const left = afterStop(line_, known, atWork); return left === line_ ? null : left.replace(/^[一1]下子?[\s\p{P}]*/u, ''); };       // 停一下把标题改短
  const rest = cut(whole); if (rest !== null || !bare(read)) return rest ?? whole;      // 合计停一下，打开文件: its own voice, a stop, a sentence
  const from = bare(read), line = [...whole];
  for (let at = 1; at <= Math.min(10, line.length - 1); at += 1) { if (!own(bare(line.slice(0, at).join('')), from)) break; const left = cut(line.slice(at).join('').replace(/^[\s\p{P}]+/u, '')); if (left !== null) return left; }
  return whole.replace(/^[一1]下子?[\s\p{P}]*(?=.)/u, '');        // the 等 of 等一下 was under its own voice
}
// A scrap: a word or two, or numbers that it was just saying. Somebody said something, and what it was is lost under its own voice. It was perhaps a stop, so it stays
// silent; no thread gets 20万 as a sentence, and the words stay on the page for the person to decide.
export function scrap(text, read) { const said = bare(text), from = bare(read); return Boolean(said && from) && !saysYes(text) && !saysNo(text) && ([...said].length <= 2 || [...said].length <= 6 && own(said, from)); }
