'use strict';
// Live talk (4.0): what the words mean that the page itself has to understand. No page, no request, no model: held by unit/talk-words.test.js.
// The recognizer writes what it hears, so a word is taken together with the signs that sound like it. That is why "stop" counts only when it is
// the whole utterance, and the name only at the beginning.

export const bare = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// 停, and everything else with which one stops somebody whose hands are at work. Alone, or before a pause (等一下，把标题改短): 停车场, 停机时间 and 别动那个文件夹 are something else.
// Rather one stop too many than one too few: a wrong one costs a press, a missed one costs what the hands do meanwhile.
const LIKE = '听挺厅婷庭廷亭', NOT = '(?:先|快|都|你)*(?:别|不要|不许|不准|甭)(?:再|乱)?(?:(?:动|弄|点|按|碰|搞|敲)(?:手|它)?了?|(?:写|打|打字|做|干)了)', END = '(?:吧|了|啊|呀|啦|哦|please|now)?';
const STOP = '^(?:先|快|你)?(?:'      // the longer ones first: 停手把表格关掉 begins with 停手
  + '停(?:一|1)?下(?:来|子)?|[停住收]手|停[住止掉]|停一停|暂停(?:一下)?|打住|住[口嘴]|闭嘴|安静(?:一下|点)?|稍等(?:一下)?|等(?:一)?等|等(?:一)?下|慢着'
  + '|(?:别|不要|不用|甭)(?:再)?(?:念|说|讲|读)(?:了)?|够了'
  + '|(?:stop){1,4}|stopit|stoptalking|stopreading|bequiet|quiet|silence|shutup|holdon|enough|pause|freeze|dontmove|donttouch(?:it|that|anything)?|handsoff|ストップ|スト'
  + `|[${LIKE}]{0,4}停[停${LIKE}]{0,4}(?![车机电产业留顿用牌靠泊工课火]))` + END;
const STOPS = new RegExp(STOP + '$', 'u'), NOTS = new RegExp(`^${NOT}${END}$`, 'u'), STOP_FIRST = new RegExp(STOP + '\\s*', 'iu');
// What the recognizer also makes of 停 and 住手 (measured: 听 挺 婷 婷婷 平 平下 Ting Ping 停ing 平ing 助手 T; of 别动: 别懂 别董 别走 别躲). That may as well be a word, so it counts only while something of Ruyi reads aloud or works.
const MAYBE = new RegExp(`^(?:先|快|你)?(?:[${LIKE}]{1,5}|[停平${LIKE}]{0,4}(?:[tp]?ing){1,5}|[${LIKE}平](?:一|1)?下(?:来|子)?|听一[停听]|平|助手|t|别[懂董冻洞栋东冬咚走躲])${END}$`, 'u');
// atWork: something of Ruyi reads aloud or works now.
export const saysStop = (text, atWork = false) => { const said = bare(text); return STOPS.test(said) || NOTS.test(said) || atWork && MAYBE.test(said); };
const CLAUSE = /^([^，。,.!！?？;；、…—～~\n]+)[，。,.!！?？;；、…—～~\s]+/u;
// Does it begin with a stop, with a pause after it or nothing? What may as well be a word counts only alone: 听一下，看看有没有杂音 is a sentence.
export const stopsFirst = (text, atWork = false) => { const line = String(text || '').trim(), part = CLAUSE.exec(line); return saysStop(line, atWork) || Boolean(part) && saysStop(part[1]); };
// 等一下，把标题改短 -> 把标题改短. '' when there is nothing else in it, the whole text when it does not begin with a stop, and also when what follows belongs to
// the word itself: 别动，那个文件夹我自己来 without its beginning would ask for the opposite.
// known: a stop with a pause after it was heard already, so it counts without a mark, too.
export function afterStop(text, known = false, atWork = false) {
  let rest = String(text || '').trim();
  if (saysStop(rest, atWork)) return '';
  for (let part; (part = CLAUSE.exec(rest)) && saysStop(part[1], known && atWork) && !NOTS.test(bare(part[1]));) { rest = rest.slice(part[0].length).trim(); known = false; if (saysStop(rest, atWork)) return ''; }
  const head = known ? STOP_FIRST.exec(rest)?.[0] || '' : '';
  return head ? rest.slice(head.length).replace(/^[\s\p{P}]+/u, '') : rest;
}

// name: as it was chosen. sounds: { signs: ['如茹…', '意义…'], latin: 'ruyi' } (13ce soundsOf). -> null | { rest }
// A sign that only sounds like the name counts when a pause follows it (the recognizer writes a mark there) or a request: 如易帮我… is one, 如一既往 is no call.
const ALWAYS = /^(?:既往|再)/u;      // 如一既往, 如一再
const GOES_ON = /^(?:的|算盘|郎君|金箍棒|棒|吉祥|鸡|门|坊|斋|宝|之|地|不如意)/u;   // 如意算盘 and the like
const LEAD = /^[\s\p{P}\p{S}]*(?:(?:嘿|喂|诶|哎|嗨|(?:hey|hi|ok)(?![a-z]))[\s\p{P}]*)?/iu;
const PAUSE = /^(?:[\s\p{P}\p{S}]+|$)/u, ASKS_ME = /^(?:帮我|帮忙|给我|把|请|打开)/u, ASKS = /^(?:帮|给我|把|请|打开|再|先|现在|今天|看|查|告诉|问|念|读|写|改|加|删|停|别|等|继续|开始|做|找|算|发给|去|来|你|我|能|可以|有|是不是|[a-z])/iu;
// within: the person called into the talk of somebody else (talk-gate.js, near): so many signs of that may stand in front, and some of it under the name, so no pause is asked for.
// → { rest, sure }. sure false: the name stands there, and what follows is neither a pause nor a request: 小木屋, 如意叔叔. Then it is looked at whom it is for.
export function calledBy(text, { name = '', sounds = {}, within = 0 } = {}) {
  const signs = [...String(text || '')];
  for (let skip = 0; skip < within; skip += 1) { if (skip && /[a-z]/i.test(signs[skip - 1]) && /[a-z]/i.test(signs[skip] || '')) continue; const got = calledAt(signs.slice(skip).join(''), { name, sounds, near: true }); if (got) return got; }
  return calledAt(text, { name, sounds });
}
function calledAt(text, { name, sounds, near = false }) {
  const line = String(text || ''), head = LEAD.exec(line)[0].length, wanted = [...String(name).trim()];
  if (!wanted.length) return null;
  let at = head, exact = true;
  for (const [i, sign] of wanted.entries()) {
    const heard = line[at];
    if (heard === undefined) { at = -1; break; }
    if (heard.toLowerCase() !== sign.toLowerCase()) {
      if (!String(sounds.signs?.[i] || '').includes(heard)) { at = -1; break; }
      exact = false;
    }
    at += 1;
  }
  if (at < 0 && sounds.latin) {   // Ruyi, ru yi
    const spelled = new RegExp(`^${[...sounds.latin].join('\\s?')}(?![\\p{L}\\p{N}])`, 'iu').exec(line.slice(head));
    if (spelled) { at = head + spelled[0].length; exact = true; }
  }
  if (at < 0) return null;
  const after = line.slice(at), latin = /[a-z0-9]$/i.test(line.slice(0, at));
  const pause = PAUSE.test(after), sure = pause || !latin && (exact ? ASKS : ASKS_ME).test(after);
  if (!pause && (latin || GOES_ON.test(after) || !exact && !near && !sure || !exact && ALWAYS.test(after))) return null;
  return { rest: after.replace(/^[\s\p{P}\p{S}]+/u, '').trim(), sure };
}

// 如隐停, 如影婷, 如it婷: the name with one sign wrong, and a stop right behind it. For the same moments as what may be a stop (atWork).
export function nearlyCalledStop(text, { name = '', sounds = {} } = {}) {
  const said = [...bare(text)], wanted = [...bare(name)], right = wanted.map((sign, i) => said[i] === sign || String(sounds.signs?.[i] || '').includes(said[i] || ' ')), rest = at => saysStop(said.slice(at).join(''), true);
  if (wanted.length < 2 || said.length <= wanted.length || /^如[何果今此同期]/u.test(bare(text))) return false;
  const signs = bare(text).replace(/[a-z]+/gu, '');
  return right.filter(Boolean).length >= wanted.length - 1 && rest(wanted.length) || right[0] && signs.length < said.length && saysStop([...signs].slice(1).join(''), true);
}
// A file name is written the way it is written, not the way it is said: report点xlsx.
export const written = text => text.replace(/([a-z0-9_)-])\s?点\s?(?=(?:xlsx?|docx?|pptx?|pdf|csv|json|txt|md|html?|css|js|ts|py|png|jpe?g|svg|zip|mp[34]|com|cn|org)(?![a-z]))/giu, '$1.');

// Numbers are read aloud one way and written down another: 一百二十万, 120万.
const DIGITS = '零一二三四五六七八九', TENS = { 十: 10, 百: 100, 千: 1000 };
export const numbers = text => text.replace(/百分之/gu, '').replace(/两(?=[万亿])/gu, '二').replace(/[零〇一二两三四五六七八九十百千]+/gu, run => {
  if (!/[十百千]/u.test(run)) return [...run].map(sign => (sign === '两' ? sign : sign === '〇' ? 0 : DIGITS.indexOf(sign))).join('');        // 两个 is never written for 12个
  let all = 0, digit = 0; for (const sign of run) { if (TENS[sign]) { all += (digit || 1) * TENS[sign]; digit = 0; } else digit = sign === '两' ? 2 : Math.max(0, DIGITS.indexOf(sign)); }
  return String(all + digit);
}).replace(/(\d+)万(\d{2,4})(?!\d)/gu, (_, many, rest) => String(many * 10000 + Number(rest))).replace(/(\d+?)0{8}(?!\d)/gu, '$1亿').replace(/(\d+?)0{4}(?!\d)/gu, '$1万');
// No word at all: what this recognizer writes for keys, a fan, music (measured: . The. I. Yeah. 그. 嗯。). reads: it is reading aloud, and a 嗯 meanwhile is no sentence.
export const isNoise = (text, reads = false) => /^(?:the|i|그)?$/u.test(bare(text)) || reads && /^(?:yeah|嗯+|呃+|啊+|哦+|um+|uh+|hm+)$/u.test(bare(text));

// Is this Ruyi's own voice, heard by the microphone? read: what was read aloud a moment ago.
// 3.5万 is not 35万.
export const signs = text => bare(String(text || '').replace(/(\d)[.．](?=\d)/gu, '$1点'));
export const isEcho = (text, read) => echoes(signs(text), signs(read)) || echoes(numbers(signs(text)), numbers(signs(read)));
function echoes(said, own) {
  if (said.length < 2 || !own) return false;
  if (own.includes(said)) return true;
  if (said.length < 6) return false;
  let hit = 0;
  for (let i = 0; i < said.length - 1; i += 1) if (own.includes(said.slice(i, i + 2))) hit += 1;
  return hit / (said.length - 1) >= 0.65;
}

// While an action waits for a yes. A yes is never given by voice, it only shows the card; a plain no counts.
export const YES = /^(?:(?:好|行|可以|是(?!对)|对|嗯|允许|同意|批准|确认|确定|没问题|去吧|来吧|都?(?:删|发|付|交|提交|执行|运行|继续|做(?![好完]))(?:除|送|款)?|yes|yeah|yep|ok(?:ay)?|sure|allow|approve|goahead|goforit|doit|confirm|deleteit|sendit)(?:吧|了|啊|呀|的|掉|它|please)*)+$/u;
const NO = /^(?:不|不行|不要|不用|不可以|不允许|不同意|别|先别|先不|算了|取消|拒绝|(?:不|别|不要|先别|先不)(?:删|发|付|交|提交|执行|运行|做|动)(?:除|送|款)?|no|nope|dont|donot|cancel|deny|reject|never|leaveit)(?:吧|了|啊|呀|它|掉|please|thanks)*$/u;
// What one says to somebody who asked for a window or the mouse.
export const handsOver = text => /^(?:那就?|好的?|行|可以|都|全)*(?:交给(?:你|如意|它)|给(?:你|如意|它)用?|你(?:来|拿去)?用|拿去用|借给?你|yougoahead|goahead|takeit|handover)(?:吧|了|用|啊)*$/u.test(bare(text));
export const saysYes = text => YES.test(bare(text));   // 13p1 has the same list for what is said to the steward
export const saysNo = text => NO.test(bare(text));
// While a sentence waits to go to a thread that is not in view.
export const saysWrong = text => /^(?:不对|不是|错了|别交|不交|先别交|等等|不是给它的?|不是它|wrong|notthatone)(?:了|啊|呀|吧)*$/u.test(bare(text)) || saysNo(text);

// The first sentences of an answer: what is read aloud by itself.
export function firstSentences(text, most = 3) {
  const rows = String(text || '').match(/[^。！？!?\n]+(?:[。！？!?]+["”』」）)]*|\n|$)/gu) || [];
  return rows.map(row => row.trim()).filter(row => /[\p{L}\p{N}]/u.test(row)).slice(0, most).join('\n');
}

// A question that is about something nobody takes back, or that somebody else gets to see: a voice does not answer it, it takes a hand on the card, as for a
// permission. Rather one question too many than one too few. The same list as STEWARD_VOICE_HARD_RE in src/13p1: unit/talk-words.test.js compares them.
export const HARD = /删|移除|清[空理除掉了]|抹|销毁|格式化|覆盖|替换|重置|还原|回滚|撤[销回]|丢|扔|[去拿理]掉|注销|关[机闭掉]|停[用掉]|禁用|下线|重启|终止|杀掉|付|买|下单|下架|捐|报名|预[约定]|结[账帐]|交(?:上去|上来|出去|给)|转[^，。,.]{1,6}给|(?:[转汇]|打(?![开印]))[^，。,.]{0,8}(?:[钱十百千万块元]|\d{2}|卡[上里]|账[上户号])|(?<![修装校])订|充值|续费|[扣缴交]费|[扣转汇打退缴]款|退[订货票]|转账|转给|转发|打给|打电话|归档|端口|线上|投递|投简历|拉黑|解散|提现|取消|安装|卸载|上线|发布|公开|分享|共享|上传|推送|提交|写入|执行|寄|回复|答复|通知|告诉|转告|回邮件|[发打转汇递寄交][^，。,.!?！？]{0,8}(?:给(?!我(?:看|听|讲|念|读|[，。,.!?！？\s]|$))|过去|出去|上去)|给(?!我[发打转])[^，。,.!?！？]{1,8}(?:[转汇递寄]|发(?![现票音])|打(?=$|[，。,.!?！？\s]))|发(?:给|送|往)|(?<![开研启激突])发(?:出|到|一)|(?<![开研沙头突启激]|(?<![一合])并|(?<![整处清管])理|(?<![导输])出)发(?![现生展音票型烧挥觉愁光热])|合并(?:到|进|请求|分支)|授权|权限|管理员|开通|传真|给[^，。,.!?！？]{1,8}传(?!统|说)|传(?!统|说)[^，。,.!?！？]{0,8}(?:[给到至出往]|过去|上去|[群网][里上]?)|销[户号]|抛售|卖(?![点家相])|允许|同意|密码|(?<![标书])签(?!到)|\b(?:delet|archiv|accept|run(?:ning)? (?:the|this|it|a )|call(?:ing)? (?:him|her|them|the|back)\b|eras|wip(?:e|ing)|remov|discard|reset|revert|roll(?:ing)? ?back|drop|purg|trash|clean(?:ing)? ?up|clear|get(?:ting)? rid|throw|truncat|replac|overwrit|rm |format(?:ting)? (?:the |your )?(?:drive|disk)|pay|paid|buy|purchas|order(?:ing)? (?:it|the|this|them|now|a )|(?:place|placing) (?:the|an|this) order|book(?:ing)? (?:it|the|this|them|a )|charg|check(?:ing)? ?out|renew|cancel|subscri|unsubscri|refund|transfer|donat|install|uninstall|disabl|turn(?:ing)? (?:it )?off|switch(?:ing)? (?:it )?off|clos(?:e|ing)|publish|deploy|releas|go(?:ing)? live|mak(?:e|ing) (?:it |this |them )?public|push|merg|commit|execut|send|sent|(?:e-?)?mail|ship|wir(?:e|ing)\b|hand(?:ing|ed)?(?: \w+){0,2} in\b|turn(?:ing|ed)?(?: \w+){0,2} in\b|deliver|repl(?:y|ies)|giv(?:e|ing)\b[^.?!]{0,20}(?:\d|money|dollars|euros)|forward|tweet|messag|post(?:ing)? (?:it|this|to|the|an?)|submit|upload|shar(?:e|ing)|grant|admin|sell|fax|allow|authori[sz]|permission|password|sign(?:ing)?\b|reboot|restart|shut(?:ting)? ?down|kill|terminat)\w*/i;
// A text, or a question with all its parts: what they say, not what its fields are called (allowOther).
const wordsIn = value => (value && typeof value === 'object' ? Object.values(value).map(wordsIn).join('\n') : typeof value === 'string' ? value : '');
export const isHard = what => HARD.test(wordsIn(what));
