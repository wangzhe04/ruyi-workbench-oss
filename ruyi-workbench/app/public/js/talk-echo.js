'use strict';
// Live talk (4.0): what was heard while Ruyi was reading aloud. The microphone brings a little of its own voice, too, and the recognizer writes that down in front of
// the words of the person: 合计停一下, 120等一下. Alone that would be a sentence for a thread. read: what was read aloud while it was spoken. Held by unit/talk-echo.test.js.
// A stop that is missed is the worst that can happen here, and a pause that nobody wanted is cheap: so while it reads, a stop is recognized by less than otherwise.
import { afterStop, bare, nearlyCalledStop, numbers, saysNo, saysStop, saysYes, signs, stopsFirst } from './talk-words.js';

const NUMBER = /^[\d零〇一二两三四五六七八九十百千万亿点]+$/u;      // it says 一百二十万, and that is written 120
// One syllable as it was written for 停 (measured: 平 瓶 一庭 一频 停ing 婷ing), 等一下 without its beginning or as 等以下, 停一下 as 提议一下, and 别念了 (别点了 别你了 别年了 别野了 点点了 接定了 给定了 给点了 别撵了 别练了 别演了).
const NEARLY = /^(?:[一食]?[停庭婷廷亭挺听平瓶评屏苹凭萍频](?:ing)?|[别点接年给][念年你点定野脸面撵练演]了|(?:[停庭婷廷亭提等]|提议)?[一以]下)$/u;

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
  const whole = String(text || '').trim(), from = bare(read), said = [...bare(whole)];
  const COUNT = /\d[\d点万亿]*/gu, count = numbers(signs(read)), rest_ = count.replace(COUNT, '');
  const itself = head => { if (own(bare(head), from)) return true; const mine = numbers(signs(head)), all = mine.match(COUNT); return Boolean(all) && all.every(one => count.includes(one)) && own(mine.replace(COUNT, ''), rest_); };        // 合计120万 of 合计是一百二十万
  if (saysStop(whole)) return { stop: 'sure', rest: '' };
  if (atWork && !known && saysStop(whole, true)) return { stop: 'perhaps', rest: '' };
  const cut = line => { const left = afterStop(line, known, atWork); return left === line ? null : /停ing\W*$/u.test(line) ? '' : left.replace(/^[一1]下子?[\s\p{P}]*/u, ''); };       // 停一下把标题改短, 停ing
  let rest = cut(whole); if (rest !== null) return { stop: 'sure', rest };
  if (stopsFirst(whole)) return { stop: 'sure', rest: whole };       // 别动，那个文件夹我自己来: it is one, and nothing is cut off
  if (!from || !said.length || from.includes(said.join('')) && said.length > 1) return { stop: '', rest: whole };
  if (said.length > 4 && count.includes(numbers(signs(whole)))) return { stop: '', rest: whole };        // 合计是120万，很好听: in one piece it was read like this
  const line = [...whole];
  for (let at = 1; at <= Math.min(40, line.length - 1); at += 1) { if (!itself(line.slice(0, at).join(''))) continue; rest = cut(line.slice(at).join('').replace(/^[\s\p{P}]+/u, '')); if (rest !== null) return { stop: 'sure', rest }; }
  const ends = is => { for (let at = Math.max(0, said.length - 10); at < said.length; at += 1) if (is(said.slice(at).join('')) && itself(said.slice(0, at).join(''))) return true; return false; };
  if (ends(saysStop)) return { stop: 'sure', rest: '' };
  if (ends(end => NEARLY.test(end) || saysStop(end, true))) return { stop: 'perhaps', rest: '' };
  return { stop: '', rest: known ? whole.replace(/^[一1]下子?[\s\p{P}]*(?=.)/u, '') : whole };        // the 等 of 等一下 was under its own voice
}
// The same for one sentence. call: how the name was called in it, names: how it is called (talk-words.js), busy: something of Ruyi reads aloud or works.
// A stop counts before the name: somebody called it 婷. In words that are only perhaps one, they stay on the page as well.
export function whichStop(text, words, { call, names, read, known, busy }) {
  if (saysStop(text)) return { stop: 'sure', rest: '' };
  if (busy && (call ? call.rest && saysStop(call.rest, true) : nearlyCalledStop(text, names))) return { stop: saysStop(call?.rest || '') ? 'sure' : 'perhaps', rest: '' };       // 如意庭, 如影婷
  return heardStop(words, read, known, busy);
}
// Cut off in the middle, its own voice is written down wrong: 既要整 of 纪要整理, 各大区 of 两个大区. Half of the signs are still those that were read.
export function resembles(text, read) { const said = [...bare(text)], from = bare(read) + numbers(signs(read)); return said.length > 0 && said.filter(sign => from.includes(sign)).length * 2 >= said.length; }
// A scrap: a word or two, numbers that it was just saying, or up to five signs that resemble what it was saying. Somebody said something, and what it was is lost under its own
// voice. It was perhaps a stop, so it stays silent; no thread gets 20万 as a sentence, and the words stay on the page for the person to decide.
// above: so many times as loud as its own voice is here, when it was also about as loud as the person is. From three on it hardly was that voice. 0: not known, then three signs are few, too.
export function scrap(text, read, above = 0) {
  const said = bare(text), from = bare(read), many = [...said].length; if (!said || !from || saysYes(text) || saysNo(text)) return false;
  return many <= (above ? 2 : 3) || many <= 6 && own(said, from) || many <= 5 && above < 3 && resembles(text, read);
}
