'use strict';
// Live talk (4.0): what was heard while Ruyi was reading aloud. The microphone brings a little of its own voice, too, and the recognizer writes that down in front of
// the words of the person: 合计停一下, 120等一下. Alone that would be a sentence for a thread. read: what was read aloud while it was spoken. Held by unit/talk-echo.test.js.
// A stop that is missed is the worst that can happen here, and a pause that nobody wanted is cheap: so while it reads, a stop is recognized by less than otherwise.
import { afterStop, bare, numbers, saysNo, saysStop, stopsFirst, saysYes } from './talk-words.js';

const NUMBER = /^[\d零〇一二两三四五六七八九十百千万亿点]+$/u;      // it says 一百二十万, and that is written 120
// One syllable as it was written for 停 (measured: 平 瓶 一庭 一频 停ing 婷ing), 等一下 without its beginning, and 别念了 (别点了 别你了 别年了 别野了 点点了 接定了).
const NEARLY = /^(?:[一食]?[停庭婷廷亭挺听平瓶评屏苹凭萍频](?:ing)?|[别点接年][念年你点定野脸面]了|[停庭婷廷亭提]?[一以]下)$/u;

// Is this the beginning of what was heard, and is it only its own voice?
function own(head, read) {
  if (!head || read.includes(head) || NUMBER.test(head.replace(/^是/u, '')) && /[\d零一二两三四五六七八九十百千万亿]/u.test(read)) return true;
  let at = 0; for (const sign of read) if (sign === head[at]) at += 1;      // some signs of it, in their order: 是百万 of 是一百二十万
  return head.length <= 4 && at === head.length;
}
// Is there a stop in what was said while read was being read aloud, and what comes behind it? → { stop, rest }
//   sure     停, 合计停一下, 120等一下，把标题改短
//   perhaps  it only sounds like one: 平, 两瓶, 120以下. It is a stop, and the words stay on the page as well
//   ''       none. rest: all of it
// What stands as a whole in the text that was read is no stop: 很好听. known: a stop was heard in it before, with a pause behind it.
// atWork: it reads aloud, or something of Ruyi works. Then a word that 停 was often written as (婷, 停ing, 助手) is perhaps one, when it stands alone.
export function heardStop(text, read, known = false, atWork = Boolean(read)) {
  const whole = String(text || '').trim(), from = bare(read), said = [...bare(whole)]; if (saysStop(whole)) return { stop: 'sure', rest: '' };
  if (atWork && saysStop(whole, true)) return { stop: 'perhaps', rest: '' };
  const cut = line => { const left = afterStop(line, known, atWork); return left === line ? null : left.replace(/^[一1]下子?[\s\p{P}]*/u, ''); };       // 停一下把标题改短
  let rest = cut(whole); if (rest !== null) return { stop: 'sure', rest };
  if (stopsFirst(whole)) return { stop: 'sure', rest: whole };       // 别动，那个文件夹我自己来: it is one, and nothing is cut off
  if (!from || !said.length || from.includes(said.join('')) && said.length > 1) return { stop: '', rest: whole };
  const line = [...whole];
  for (let at = 1; at <= Math.min(10, line.length - 1); at += 1) { if (!own(bare(line.slice(0, at).join('')), from)) break; rest = cut(line.slice(at).join('').replace(/^[\s\p{P}]+/u, '')); if (rest !== null) return { stop: 'sure', rest }; }
  const ends = is => { for (let at = Math.max(0, said.length - 10); at < said.length; at += 1) if (is(said.slice(at).join('')) && own(said.slice(0, at).join(''), from)) return true; return false; };
  if (ends(saysStop)) return { stop: 'sure', rest: '' };
  if (ends(end => NEARLY.test(end) || saysStop(end, true))) return { stop: 'perhaps', rest: '' };
  return { stop: '', rest: known ? whole.replace(/^[一1]下子?[\s\p{P}]*(?=.)/u, '') : whole };        // the 等 of 等一下 was under its own voice
}
// A scrap: a word or two, or numbers that it was just saying. Somebody said something, and what it was is lost under its own voice. It was perhaps a stop, so it stays
// silent; no thread gets 20万 as a sentence, and the words stay on the page for the person to decide.
export function scrap(text, read) { const said = bare(text), from = bare(read); return Boolean(said && from) && !saysYes(text) && !saysNo(text) && ([...said].length <= 2 || [...said].length <= 6 && own(said, from)); }
