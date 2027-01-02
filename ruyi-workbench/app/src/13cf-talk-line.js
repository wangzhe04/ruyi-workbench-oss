// Live talk (4.0; docs/architecture/live-talk.md), the fifth part: a service that answers at once, while Ruyi works. Off until a service is chosen in Settings.
//
//   POST /api/talk/line          opens the line; its answer is a stream, one JSON per line, until the line is shut
//   POST /api/talk/line/sound    a piece of what was said, 16 kHz, 16 bit. The page sends it only while somebody speaks to Ruyi
//   POST /api/talk/line/act      begin | finish | drop | cancel | result | shut
//
// It is a mouth and an ear, no hand. It has five tools, and none of them does the work:
//   start_work, add_request   the page hands the WORDS OF THE PERSON on, on the way that any spoken sentence goes (13ce aim, three seconds and all)
//   ask_progress              answered here, from the record of the threads
//   stop                      mouse and keyboard are let go, it is silent. No work ends
//   ask_confirm               the card is shown. There is no way to say yes: the answer of the tool says that a hand is needed
// It may not say that something is done unless the record it was just given says so, nor that it was handed over when it used no tool: such an answer is cut off
// (unfounded), and the page hands the sentence on without it. Every sentence has a number (turn): what comes for an older one is not passed on.
// The key stays on this side. Sound and words are kept nowhere. With protection before sending on there is no line.
(() => {
  const IDLE_MS = 90000, LONGEST_MS = 110 * 60000, REPLY_MS = 20000, OPEN_MS = 10000, RESULT_MS = 20000, SOUND_MAX = 2 * 1024 * 1024, QUEUE_MAX = 4 * 1024 * 1024, WORDS_MAX = 4000, SKIP_MS = 8000;
  const HANDED = new Set(['start_work', 'add_request', 'stop', 'ask_confirm']);
  const TOOLS = Object.freeze({
    zh: [{ name: 'start_work', description: '用户要做一件新的事。如意会把他的原话交给干活的那一层。', properties: { what: { type: 'string', description: '一句话:要做什么' } } },
      { name: 'add_request', description: '用户对正在做的活补充要求、纠正或继续。如意会把他的原话交过去。', properties: { what: { type: 'string', description: '一句话:要求是什么' } } },
      { name: 'ask_progress', description: '读一遍各件活现在的记录:在做、做完了、在等用户、没做成。说进展之前必须先调它。' },
      { name: 'stop', description: '用户叫停:闭嘴,并放开鼠标和键盘。活不会停。' },
      { name: 'ask_confirm', description: '有一步要用户点头(删除、发送、付款、提交)。它只把那张卡片摆出来,用户要自己点。', properties: { what: { type: 'string', description: '一句话:要确认什么' } } }],
    en: [{ name: 'start_work', description: 'The user wants something new done. Ruyi hands their own words to the part that works.', properties: { what: { type: 'string', description: 'one sentence: what is to be done' } } },
      { name: 'add_request', description: 'The user adds to, corrects or goes on with work that is there. Ruyi hands their own words over.', properties: { what: { type: 'string', description: 'one sentence: what is asked for' } } },
      { name: 'ask_progress', description: 'Read the record of the work: running, done, waiting for the user, not worked out. Call it before you say anything about progress.' },
      { name: 'stop', description: 'The user says stop: be silent, and let go of mouse and keyboard. The work goes on.' },
      { name: 'ask_confirm', description: 'A step needs the user\'s yes (delete, send, pay, submit). It only shows the card; the user has to press it.', properties: { what: { type: 'string', description: 'one sentence: what has to be confirmed' } } }],
  });
  const RULES = Object.freeze({
    zh: name => `你是${name}的声音,在电脑上陪用户说话。答得短,一到两句,像当面说话,不列清单、不念网址。
真正的活由${name}里的另一层去做,你自己什么也做不了。要做事就用工具,并只说「交过去了」这类话。
没有从 ask_progress 读到「做完了」,就不许说做完了、改好了、发出去了。
你不能替用户同意任何事。他说「可以」「删吧」也不算,用 ask_confirm 让他自己点。
听不清就问一句。不是跟你说的话,只答一个「嗯」。`,
    en: name => `You are the voice of ${name} and talk with the user at the computer. Answer in one or two short sentences, as one speaks; no lists, no addresses.
The work itself is done by another part of ${name}. You can do nothing on your own: use the tools, and only say that you have passed it on.
Never say that something is done, changed or sent unless ask_progress has just told you so.
You cannot agree to anything for the user. "Yes" or "delete it" does not count: call ask_confirm, so that they press the button.
If you did not understand, ask. If it was not said to you, just say "mm".`,
  });
  // What became of the words, as the page says it (public/js/talk.js).
  const BECAME = Object.freeze({
    zh: { given: '交过去了,已经开始,还没有做完。', named: '说出了交给谁,三秒后交,用户可以拦。', press: '这一步要用户自己点一下,说了不算。卡片已经摆出来。', quiet: '停下了,鼠标和键盘放开了。活没有停。', unsure: '没看出是给谁的,原话留在输入框里,请用户选。', none: '没有要确认的东西。', refused: '没有交成,原话留在输入框里。' },
    en: { given: 'Handed over. It has begun, it is not done.', named: 'The receiver was named. It goes there in three seconds unless the user objects.', press: 'The user has to press a button for this; saying it does not count. The card is shown.', quiet: 'Silent; mouse and keyboard are free. The work goes on.', unsure: 'It is not clear who it is for. The words are in the box, the user has to choose.', none: 'Nothing waits for a yes.', refused: 'It could not be handed over. The words are in the box.' },
  });
  const STATES = Object.freeze({ zh: { running: '在做', dispatching: '刚开始', done: '做完了', needs_you: '在等用户', stopped: '停下了' }, en: { running: 'running', dispatching: 'just begun', done: 'done', needs_you: 'waiting for the user', stopped: 'stopped' } });
  // What nobody may say on their own: that something is done, or that it was handed over. Looked at clause by clause, for the text comes in pieces and the end of
  // a clause can still turn it round (做完了吗, 改完了会告诉你). Rather one honest clause cut off than one wrong "done" left standing: what was said then goes the usual way.
  const VERBS = '做|弄|搞|办|干|改|写|加|减|删|移|挪|发(?!现|生|烧|愁)|寄|存|处理|整理|合并|翻译|译|提交|完成|修|填|建|画|剪|换|转|生成|更新|复制|拷|下载|上传|安装|装|卸|清|排|订|买|付|退|取消|缩|调|配|查|核对|打印|导|归档|保存|通知|告诉|回复|约|设|打开|关|关闭|停用|启用|拆|跑完|测完|找|选|贴|插|录|替|标|移除|撤';
  const DONE = new RegExp(`(?:${VERBS})[^了啦]{0,8}[了啦]|已经?(?:[^，。]{0,8}?)(?:${VERBS})|(?:完毕|完成|搞定|办妥|大功告成)|^(?:都|全部|全都)?好[了啦]$`);
  // English: what I, we or nobody named did, and what others did by the verbs of such work. "Bell invented it", "two hundred words" say nothing of work.
  const WORK_EN = 'sent|made|cut|set up|built|wrote|written|rewrote|rewritten|paid|bought|put|did|reset|(?:updat|chang|fix|creat|delet|remov|add|sav|merg|translat|renam|replac|install|uninstall|cancell?|book|order|submitt|upload|download|publish|deploy|archiv|clean|clear|edit|correct|adjust|shorten|lengthen|convert|export|import|formatt|sort|fill|insert|copi|print|schedul|e-?mail|post|repli|forward|notifi|shar|sign|clos|open|switch|enabl|disabl|restor|review|check|test|summari[sz]|draft|prepar|generat|organi[sz]|mov|past|attach|appli|push|committ|resolv|handl|process|solv|trimm|cropp|resiz|compress|splitt|join|combin|collect|record|repair|refund|transferr|wip|eras|mark|label|tagg|highlight|bold|underlin|align|group|filter|calculat|comput|count|complet|finish|turn|shut|roll|plac|dropp|empti|swapp|launch|arrang|recover|extract|reduc|rotat|increas|decreas|polish|tidi|migrat|activat|paus|block|pinn)ed';
  const ANY_EN = `(?:${WORK_EN}|(?!ask|pass|hand|start|notic|need|want|interest|worri|pleas|suppos|tir|excit|confus|call|nam|bas|relat|mention|miss|tri|wonder|assum|guess|explain|answer|hear|happen|seem|hundr|lik|lov|enjoy|look|talk|listen|learn|believ|liv|us|found|marri|design|inspir|influenc|elect|rais|locat|surpris|reliev|scar|bored|involv|allow|requir|releas|invent)[a-z]{2,}ed)`;
  const SO = "(?: (?:just|now|already|been|all|also|both|(?:gone|went) ahead and|[a-z]+ly))*", GONE = '(?: has| have)?(?: just| already)? (?:went|gone) (?:out|through)';
  const DONE_EN = new RegExp(`\\b(?:done|finished|completed?|all set|taken care of|sorted out|(?:i|we)(?:'ve| have)${SO} ${ANY_EN}|(?:i|we|ruyi)${SO} (?:${WORK_EN})|\\w+(?:'s been| has been| have been)${SO} ${ANY_EN}|(?!(?:he|she|who|you|people)\\b)\\w+(?:(?:'ve|'s|'re| have| has| is| are| was| were)${SO} (?:${WORK_EN})| (?:${WORK_EN}) (?:it|them|that))|(?<!\\bi am )(?<!\\bi'm )(?:(?<=\\w)'s|(?<=\\w)'re|is|are)${SO} ready|(?:it|they|(?:e-?mail|message|mail|order|letter|invoice|invitation|payment|post|repl(?:y|ie))s?)${GONE}|(?:went|gone) live)\\b|^(?!(?:well|nicely|he|she|they|you|who|people)\\b)(?:[a-z]+ ){1,3}(?:${WORK_EN})$`, 'i');
  // Of the world, not of work: the tower was built by Eiffel, tofu is made from beans. What I did, or what has been done, is work: I have sent it by email.
  // It has to show that it is of the world: a year, a century, whoever made a work, what a thing consists of, when a house is closed. Was paid by card, was made in full: work.
  const WORLD = [/\b(?:was|were)\b.*(?:\b(?:in|around|since|from) 1\d{3}\b|\bcentury\b)/i, /\b(?:was|were|is|are) (?:written|painted|drawn|built|made|created|composed|printed|published) by (?:the )?[A-Z]/, /\b(?:is|are|was|were) (?:made|built) (?:of|from)\b/i,
    /\b(?:is|are) closed (?:on (?:[A-Z]|weekends|holidays)|at (?:\d|noon|night|midnight)|until\b)/, /\b(?:nicely|well) (?:done|put)\b/i];
  const lore = part => WORLD.some(re => re.test(part)) && !/\bruyi\b/i.test(part);
  // Left out before a clause is read: having looked at the record is no work (我查了一下), and what the user wanted, or had no use for, is no wish of ours (你要的表做好了, 不用的文件都删了).
  const LOOKED = /我(?:刚刚?|先|再|去)*(?:查|看|找|问|核对)了(?:一下|一遍|一眼|看|下)?|\bi(?:'ve| have)?(?: just)? (?:checked|looked)\b/gi, WANTED = /(?:[你您我他她]们?)?(?:刚刚?|刚才)?想?要[^，。了]{0,4}?的|(?<=^|[了把掉]|[这那]些|所有|全部)(?:还没|没有?|不|未)(?!确定|知道|清楚|记得|保证|敢|会|能)[^，。了把将给的]{1,6}(?<![你您我他她它们])的/g;
  const NOT = new RegExp(`还没|没有?(?!问题)|(?<!除)未(?!来)|不(?!动产|锈钢|干胶)|吗|么$|[?？]|是否|如果|要是|一旦|直到|等(?!级|于)|(?<![议开机社])会(?!议|场|员|计|话)|就(?!绪|业|职|诊)|(?<![纪摘概重主提紧])要(?!点|求|素|闻)|(?<![功性智技可])能|(?<![刚人天])才(?!艺|能|华)|预计|马上|开始(?!菜单|页|时间|日期)|可以|希望|打算|准备(?!材料|工作)|算了|(?:正?在)(?=${VERBS})|收到|听到|知道|明白|(?:告诉|通知|提醒|叫)你|跟[你您]说|说一声|交过去|交给|转给`);
  const NOT_EN = /\b(?:not|never|no|will|would|can|could|should|may|might|if|when|once|until|till|before|after|as soon as|want|going to|to be|let me|begun|started|starting|do you|did you|have you|is it|are you)\b|n't|'ll|\?/i;
  const NEXT = /^\s*(?:我|它|他|如意)?(?:会|就|再|马上|第一时间)+来?(?:告诉|通知|提醒|叫|喊|跟)(?:你|您|一声)/;       // 改完了，我会告诉你. Not 改完了，你再看看
  const PERHAPS = /^\s*(?:我|它|他|如意)?(?:会|就|再|马上|第一时间)[^，。！？；,.!?;]*$/u;      // and the rest of that has not come yet
  const OVER = /(?:交|转|传|递|转告)[^，。,.!！?？]{0,14}?[了啦]|马上|这就|我来(?!说|想)|我让|我叫|我去|我帮你|安排(?!在)|稍等|\b(?:passed|handed|sent|given|told)\b[^.!?]{0,24}\b(?:on|over|along|them|it)\b|\b(?:i'll|i will|on it|right away|let me|get(?:ting)? (?:it|that|right) )/i;
  const HANDED_ON = /[了啦]|\b(?:passed|handed|sent|given|told)\b/i, ASKS_YOU = /^\s*(?:(?:这样)?(?:可以|好|对|行|是|要)(?:吗|么|不[可对好行是])|怎么样|(?:is (?:that|it) |is (?:that|it) all |all )?(?:right|ok(?:ay)?|correct|yes|shall i)\?)/i;      // 我帮你发给老王，对吗？ is an offer; 已经交给它了，可以吗？ says that it was done
  // Does it say so? Clause by clause, for what follows turns nothing round (好的，马上改，还有别的要改的吗？); an offer does (我帮你改标题，还是改正文？).
  const passedOn = text => String(text).split(/(?<=[。！？!?\n]|\.(?=\s|$))/u).some(sentence => !/(?:还是|\bor\b).*[?？吗]/iu.test(sentence)
    && sentence.split(/(?<=[，；,;])/u).some((clause, at, all) => OVER.test(clause) && !/没(?!问题)|不|[?？吗]|\bnot\b|n't\b/iu.test(clause) && (HANDED_ON.test(clause) || !ASKS_YOU.test(all[at + 1] || ''))));
  const ENDS = /[。！？!?.\n]\s*$/u;
  // -> '' | 'wait' | { clause, sentence, after }: who says so. en or zh, whichever it speaks: both are looked at.
  // proven(claim): the record says it. Every claim is looked at, not only the first one.
  function claims(text, ended, proven = () => false) {
    const parts = String(text).split(/(?<=[，。！？；：!?;\n]|[,.:](?=\s|$))/u);
    let sentence = '';
    for (const [at, part] of parts.entries()) {
      const clause = part.replace(/[，。！；：!;,.:\s]+$/u, '').replace(LOOKED, '').trim(), closed = /[，。！？；：!?;,.:\n]\s*$/u.test(part), last = at === parts.length - 1, next = parts[at + 1] || '';
      sentence += part;
      const plain = clause.replace(WANTED, ''), says = clause && (DONE.test(plain) && !NOT.test(plain) || DONE_EN.test(clause) && !NOT_EN.test(part) && !lore(part));
      if (says) {
        if (!ended && (!closed && last || /[，,：:]\s*$/u.test(part) && (next.trim().length < 4 || next.trim().length < 12 && PERHAPS.test(next)))) return 'wait';
        // A number of things (一件做完了，是…): which ones, the rest of the sentence may still say.
        let after = ''; for (let i = at + 1; i < parts.length && !ENDS.test(sentence + after); i += 1) after += parts[i];
        if (!ended && countOf(clause) && !ENDS.test(sentence + after)) return 'wait';
        const claim = { clause, sentence: sentence.trim(), after };
        if ((!/[，,]\s*$/u.test(part) || !NEXT.test(next)) && !proven(claim)) return claim;
      }
      if (ENDS.test(part)) sentence = '';
    }
    return '';
  }
  // Does the record that was just read say it? The clause speaks of a thread that is done rather than of one that is not, by its name or by what it said last;
  // or it is only "done" (都做完了), and then so is the one its sentence or the question names, or every one of them.
  const pairs = text => { const plain = String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), all = new Set(); for (let at = 0; at < plain.length - 1; at += 1) all.add(plain.slice(at, at + 2)); return all; };
  const share = (part, whole) => { let hits = 0; for (const pair of part) if (whole.has(pair)) hits += 1; return part.size ? hits / part.size : 0; };
  const BARE_DONE = /^(?:都|全部|全都|已经|已|刚|现在|它们?|这|那|几|两|件|个|所有的?|活|事情?|也|是)*(?:做|弄|搞|办|处理|完成|干)?(?:完|好|定|成|完毕|妥)?[了啦]?$|^(?:it|that|this|they|everything|all|both|all of (?:it|them))?(?:'s|'re| is| are| has| have)?(?: (?:all|been|now|already))* ?(?:done|finished|completed?)$/i;
  const ALL = /都|全|所有|\b(?:all|both|everything)\b/i, ASKED = new RegExp(`(?:[了完成妥]|(?:${VERBS})[^，。]{0,3}好)(?:吗|么|没|[?？])|[^，。,.\\s]怎么?样|进[度展]|到哪|\\b(?:how|done|finished|ready|completed?|status|progress)\\b`, 'i');
  // How many are done (两件做完了, two are done): so many at least.
  const MANY = { 一: 1, 两: 2, 俩: 2, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, one: 1, both: 2, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const COUNTED = [/^(?:已经|已|现在|目前|到现在|今天|刚|其中|里面|一?共|有|是|这|那|前)*([一两俩二三四五六七八]|\d+)(?:件|个|项|样)?(?:事情?|活|线程|对话|任务)?(?:都|也|已经|已|刚)*(?:做|弄|搞|办|干|处理|改|写|发|合并|翻译|整理|更新)?(?:完成|完毕|完|好|妥)[了啦]?$/, /^(?:已经|已|现在|目前|到现在|今天|刚|一?共)*(?:做|弄|搞|办|干|处理)?(?:完成|完|好)[了啦]([一两俩二三四五六七八]|\d+)(?:件|个|项|样)(?:事情?|活|线程|对话|任务)?$/,
    /^(?:now |so far |already )?(both|one|two|three|four|five|six|seven|eight|\d+)(?: of (?:them|these|those))?(?: (?:things?|threads?|tasks?|jobs?))?(?: is| are| has| have)?(?: (?:been|now|already))* (?:done|finished|completed?)$/i];
  const countOf = clause => { const found = COUNTED.map(re => re.exec(clause)?.[1]).find(Boolean); return found ? MANY[found.toLowerCase()] || Number(found) || 0 : 0; };
  // Is it said of a name that stands beside them that it is done, too? It is when nothing more is said of it (分别是周报、产品页翻译; 产品页翻译也是): any other words after it are
  // what it is doing (产品页翻译还在跑), and a word before it can take it out (剩下产品页翻译).
  const ALSO = /^[\s、]*(?:也是|也在里面|也一样|也算|too|as well|also)(?:一样|这样|如此)?[的了啊呢\s\p{P}]*$/iu, FILL = /任务|线程|对话|工作|项目|活儿|也是|也在里面|也一样|也算|以及|还有|[那这](?:[一两几]?[件个项份条])?|[一两][件个项份条]|[和跟与及的活事了呢啊呀吧哦嘛、]|\b(?:too|as well|also|and|or|the|one|threads?|tasks?)\b|[^\p{L}\p{N}]+/giu;
  const LAST_VERB = new RegExp(`(?:都|也|已经|已|全|刚)*(?:${VERBS})(?:(?!${VERBS})[^了啦]){0,3}[了啦]?$`);
  const LEFT_OUT = /剩|没|除了|除开|还在|正在|不包括|不算|\b(?:except|but not|not|still|remaining|left|other than|without)\b/i;
  // A name is no word of its own: 还款提醒 says nothing of 还.
  const unnamed = (text, names) => names.reduce((rest, name) => {
    for (const word of String(name).match(/[a-z0-9]{3,}/gi) || []) rest = rest.replace(new RegExp(`\\b${word}\\b`, 'gi'), ' ');
    for (const run of String(name).match(/[^\x00-\x7f]{2,}/g) || []) for (let size = run.length; size > 1; size -= 1) for (let at = 0; at + size <= run.length; at += 1) rest = rest.split(run.slice(at, at + size)).join(' ');
    return rest;
  }, String(text));
  // What stands before a name, or the part of it that was said, and after it.
  function around(text, name) {
    const lower = String(text).toLowerCase(), called = String(name).toLowerCase(), bits = [...(called.match(/[a-z0-9]{3,}/g) || []), ...(called.match(/[^\x00-\x7f]{2,}/g) || []).flatMap(run => [...run].slice(1).map((_, at) => run.slice(at, at + 2)))];
    const from = bits.map(bit => lower.indexOf(bit)).filter(at => at >= 0), to = bits.map(bit => { const at = lower.lastIndexOf(bit); return at < 0 ? -1 : at + bit.length; });
    return from.length ? { head: lower.slice(0, Math.min(...from)), tail: lower.slice(Math.max(...to)) } : { head: lower, tail: '' };
  }
  function founded({ clause, sentence, after = '' }, record, question = '') {
    if (!record?.length) return false;
    if (/^\s*(?:已经|现在|也|都|又|刚)*(?:暂?停|卡|中?断|失败|出错|报错)(?:住|下来?)?了?\s*$/u.test(unnamed(clause, record.map(row => row.name)))) return true;      // 产品页翻译停下了: the 翻译 in it is its name
    const most = (done, of) => Math.max(0, ...record.filter(row => row.done === done).map(of)), named = text => { const said = pairs(text), of = row => share(pairs(row.name), said); return most(true, of) >= 0.3 && most(true, of) > most(false, of); };
    // Does a part of the sentence count one among them that is still being done? 周报和产品页翻译 does, however many of them are done. counted: no more than its name is enough for that.
    const done = record.filter(row => row.done), parts = (sentence + after).split(/[，,：:；;。.]/u);
    // own: the last verb says what was done (周报整理好了), and is no part of a name (整理发票).
    const among = (part, counted, own = false) => {
      const rest = done.reduce((text, row) => text.split(row.name.toLowerCase()).join(' '), (own ? part.replace(LAST_VERB, '') : part).toLowerCase()), said = pairs(rest), of = row => share(pairs(row.name), said);
      if (most(false, of) < 0.3 || most(false, of) <= most(true, of)) return false;
      const { head, tail } = around(rest, record.filter(row => !row.done).sort((a, b) => of(b) - of(a))[0].name);
      return ALSO.test(tail) || (own || counted && !tail.replace(FILL, '').trim()) && !LEFT_OUT.test(head);
    };
    // own: the clause that says done names it itself (周报和产品页都做完了).
    if (among(clause, true, true) || parts.some(part => among(part, countOf(clause) > 0 || BARE_DONE.test(clause)))) return false;
    if (countOf(clause)) return done.length >= countOf(clause);
    // What the question names counts only if it asked how that is (周报发给老王，好吗 asks for work), and not for "all of them".
    if (BARE_DONE.test(clause)) return record.every(row => row.done) || named(sentence) || !ALL.test(clause) && ASKED.test(question) && named(question);
    const said = pairs(clause), of = row => share(said, pairs(row.name + ' ' + (row.said || '')));
    return named(clause) || most(true, of) >= 0.5 && most(true, of) > most(false, of);
  }

  let line = null, count = 0;
  const languageOf = config => (stewardSpeaksEnglish(config) ? 'en' : 'zh');
  // The service that was chosen, or null: nothing chosen, taken away meanwhile, or nothing may go out as it is.
  function chosen(config) {
    const row = config?.liveTalk === true ? TalkWire.of(config.liveTalkService) : null, hostOf = one => { try { return new URL(one?.baseUrl).hostname; } catch { return ''; } };
    const all = (config?.providers || []).filter(one => String(one?.apiKey || '').trim()), provider = row && (config.liveTalkProviderId ? all.find(one => one.id === config.liveTalkProviderId) : all.find(one => row.mine(hostOf(one))));
    return provider && !LiveTalkHooks.protects(config) ? { row, provider, model: config.liveTalkModel || row.model(hostOf(provider)), voice: config.liveTalkVoice || row.voice } : null;
  }

  // The record, for one glance: what runs or waits first.
  async function progress(language) {
    const index = await getPretenderProjectionIndex(), words = STATES[language], first = ['needs_you', 'running', 'dispatching', 'stopped', 'done'];
    const rows = index.sessions.filter(row => row.card && row.sessionId !== STEWARD_SESSION_ID).map(row => ({ card: row.card, state: stewardThreadStateFromCard(row.card).state }))
      .filter(row => words[row.state]).sort((a, b) => String(b.card.updatedAt).localeCompare(String(a.card.updatedAt))).slice(0, 8).sort((a, b) => first.indexOf(a.state) - first.indexOf(b.state));
    const short = (value, most) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, most);
    return { record: rows.map(row => ({ name: short(row.card.displayTitle || row.card.title, 60), done: row.state === 'done', said: short(row.card.lastSay, 160) })), text: JSON.stringify(rows.map(row => ({ name: short(row.card.displayTitle || row.card.title, 60), state: words[row.state], ...(row.state === 'done' || row.state === 'needs_you' ? { said: short(row.card.lastSay, 160) } : {}) }))) };
  }

  function openLine(config, picked, history, tell) {
    const { row, provider, model, voice } = picked, language = languageOf(config), id = `line-${count += 1}-${crypto.randomBytes(6).toString('hex')}`;
    const mine = { id, began: Date.now(), heard: Date.now(), ready: false, speaking: false, over: false, calls: new Map(), waiting: [], bytes: 0, picked,
      saying: '', held: [], record: null, asked: 0,      // what it says now, its sound while that may still be a false "done", the record it has read, how many tools it used for this sentence
      said: 0, understood: 0, question: '',              // sentences that were sent, those whose words have come back, and the words of the last one
      cancels: [],                                       // until when a cancel may still be refused
      turn: 0, due: [] };                                // the sentence it answers (the number is the page's), and the answers that have not begun yet, in order: 0, or until when one is skipped that nobody wants any more
    let socket = null, pace = null;
    const secret = text => providerScrubSecrets(String(text || ''), provider).slice(0, 300);
    const out = message => { if (socket?.readyState === 1) socket.send(JSON.stringify(message)); };
    // Before the service has understood who it is, and while sound goes out no faster than it was spoken, messages wait in order.
    function pump() {
      if (!mine.ready || mine.over || pace) return;
      while (mine.waiting.length) {
        const next = mine.waiting.shift(); out(next.message); mine.bytes -= next.bytes;
        if (row.paced && next.bytes) { pace = setTimeout(() => { pace = null; pump(); }, row.packetMs - 2); return; }
      }
    }
    const put = (messages, bytes = 0) => { for (const message of messages) { mine.waiting.push({ message, bytes }); mine.bytes += bytes; } pump(); };
    function shut(why, code = '', message = '') {
      if (mine.over) return;
      mine.over = true; clearInterval(watch); clearTimeout(patience); clearTimeout(pace); for (const call of mine.calls.values()) clearTimeout(call.timer);
      if (line === mine) line = null;
      try { if (socket?.readyState === 1) { for (const last of row.close()) socket.send(JSON.stringify(last)); } socket?.close(); } catch { /* it has gone already */ }
      logEvent({ kind: 'talk_line', why, code: String(code || '').slice(0, 80), service: config.liveTalkService, model, durationMs: Date.now() - mine.began });
      tell({ type: 'shut', why, ...(code ? { code: String(code).slice(0, 80) } : {}), ...(message ? { message: secret(message) } : {}) }, true);
    }
    const watch = setInterval(() => {
      const now = Date.now();
      if (now - mine.began >= LONGEST_MS) shut('long');
      else if (mine.speaking && now - mine.progress >= REPLY_MS) shut('stalled');
      else if (!mine.speaking && now - mine.heard >= IDLE_MS) shut('idle');
    }, 1000);
    const patience = setTimeout(() => shut('failed', 'timeout', 'the service did not answer'), OPEN_MS);
    watch.unref?.();

    function answered(callId, output) {
      const call = mine.calls.get(callId); if (!call || call.output !== undefined) return false;
      clearTimeout(call.timer); call.output = String(output || '').slice(0, WORDS_MAX);
      settle(); return true;
    }
    // All the results go back together, once the answer that asked for them has ended.
    function settle() {
      if (mine.speaking) return;
      for (const now of [false, true]) {                        // what an older sentence asked for is told, and not spoken about; this one does not wait for it
        const all = [...mine.calls.entries()].filter(([, call]) => (call.turn === mine.turn) === now);
        if (!all.length || all.some(([, call]) => call.output === undefined)) continue;
        for (const [callId] of all) mine.calls.delete(callId);
        if (now) mine.due.push(0); else if (row.speaksOn) unwanted();
        put(row.results(all.map(([callId, call]) => ({ id: callId, output: call.output })), now));
      }
    }
    function called({ id: callId, name, args }) {
      if (!callId || mine.calls.has(callId)) return;
      if (mine.muzzled) { undone([callId]); return; }           // an answer that was taken back asks for nothing
      mine.asked += 1;
      const call = { turn: mine.turn, output: undefined, timer: setTimeout(() => answered(callId, language === 'en' ? 'No answer yet. Do not say that it is done.' : '还没有回音。不要说做完了。'), RESULT_MS) };
      call.timer.unref?.(); mine.calls.set(callId, call);
      if (name === 'ask_progress') { void LiveTalkHooks.lineProgress(language).then(found => { if (call.turn === mine.turn) mine.record = found.record; answered(callId, found.text); }, () => answered(callId, language === 'en' ? 'The record cannot be read now.' : '记录现在读不到。')); return; }
      if (!HANDED.has(name)) { answered(callId, language === 'en' ? 'There is no such tool.' : '没有这个工具。'); return; }
      let what = ''; try { what = String(JSON.parse(args || '{}')?.what || ''); } catch { /* the words of the person count, not these */ }
      tell({ type: 'call', turn: mine.turn, id: callId, name, what: what.slice(0, 400) });
    }
    // They are not done, and it is told so. Doubao speaks on after every result (04ig): nobody wants to hear that.
    function undone(ids) { if (!ids.length) return; if (row.speaksOn) unwanted(); put(row.results(ids.map(callId => ({ id: callId, output: language === 'en' ? 'Not done: the user went on speaking.' : '没有做:用户接着说话了。' })), false)); }
    const unwanted = () => { mine.due.push(Date.now() + SKIP_MS); }, mute = () => { mine.due = mine.due.map(until => until || Date.now() + SKIP_MS); };
    // A cancel that comes when nothing is being said may be refused, a request for an answer seldom is: as long as a cancel has had no echo, the refusal is its.
    // Only a request that came while another answer was under way is the last one that was sent.
    const silence = () => { mine.cancels.push(Date.now() + SKIP_MS); put(row.cancel()); };
    function refused({ code, message }) {
      if (!mine.ready) return shut('failed', code, message);
      mine.cancels = mine.cancels.filter(until => until > Date.now());
      const busy = /\balready\b|already_has/i.test(code + ' ' + message);
      const ignored = Boolean(busy ? mine.due.pop() : mine.cancels.shift() || mine.due.shift());
      logEvent({ kind: 'talk_line_error', code: code.slice(0, 80) });
      tell({ type: 'wrong', code: code.slice(0, 80), message: secret(message), ignored });
      if (!ignored && mine.speaking) shut('failed', code);
    }
    // read: it has looked at the record for this sentence, so the thread need not be asked.
    function cut(why) { mine.muzzled = true; mine.held = []; if (mine.speaking) silence(); tell({ type: 'unfounded', why, ...(mine.record ? { read: true } : {}) }); }
    // May it say what it has said so far? → false: it was cut off.
    const claimed = ended => claims(mine.saying, ended, one => founded(one, mine.record, mine.question));
    function honest(ended) {
      const claim = claimed(ended);
      if (claim === 'wait') return true;
      if (claim) { cut('done'); return false; }
      if (ended && !mine.asked && passedOn(mine.saying)) { cut('handed'); return false; }
      for (const audio of mine.held.splice(0)) tell({ type: 'sound', audio });
      return true;
    }
    function came(event) {
      if (event.type === 'ready') { if (mine.ready) return; mine.ready = true; clearTimeout(patience); tell({ type: 'ready' }); pump(); return; }
      if (event.type === 'answer') {
        mine.speaking = true; mine.progress = Date.now(); mine.saying = ''; mine.held = [];
        mine.due = mine.due.filter(until => !until || until > Date.now()); mine.muzzled = Boolean(mine.due.shift());
        if (mine.muzzled) silence(); else tell({ type: 'answer', turn: mine.turn });
        return;
      }
      if (event.type === 'words' && event.text || event.type === 'sound' && event.audio || event.type === 'call' && event.id) mine.progress = Date.now();
      if (event.type === 'sound') { if (mine.muzzled || !event.audio) return; if (claimed(false) === 'wait') mine.held.push(event.audio); else tell({ type: 'sound', audio: event.audio }); return; }
      if (event.type === 'words') { if (mine.muzzled) return; mine.saying = (mine.saying + event.text).slice(-WORDS_MAX); if (honest(false)) tell({ type: 'words', text: event.text }); return; }
      if (event.type === 'call') { called(event); return; }
      if (event.type === 'over') {
        const was = mine.muzzled; mine.speaking = false; mine.heard = Date.now(); if (event.cancelled) mine.cancels.shift();
        if (event.usage) appendAsrFixUsage({ provider, model }, { ok: true, usage: event.usage }, 0, 'talk-live');
        if (!was && (event.cancelled || honest(true))) tell({ type: 'over', cancelled: event.cancelled, more: !event.cancelled && [...mine.calls.values()].some(call => call.turn === mine.turn) });
        settle(); return;
      }
      if (event.type === 'heard') { mine.understood += 1; if (mine.understood === mine.said) mine.question = event.text.slice(0, WORDS_MAX); tell({ type: 'heard', text: event.text.slice(0, WORDS_MAX) }); return; }
      if (event.type === 'wrong') refused(event);
    }

    const before = history.length ? (language === 'en' ? '\nWhat was said a moment ago:\n' : '\n刚才说过的:\n') + history.map(one => (one.who === 'you' ? (language === 'en' ? 'User: ' : '用户:') : (language === 'en' ? 'You: ' : '你:')) + one.text).join('\n') : '';
    try {
      // The bundled WebSocket goes through the proxy and the certificates of Settings, like every other request (11h).
      socket = new WebSocket(ProviderConnection.joinQuery(provider, row.address(provider.baseUrl, model)), { headers: ProviderConnection.headers(provider, { auto: row.keyHeader }) });
      socket.onopen = () => { for (const message of row.open({ instructions: RULES[language](config.liveTalkName || '如意') + before, tools: TOOLS[language], voice, model })) out(message); };
      socket.onmessage = event => { if (mine.over || typeof event.data !== 'string') return; let message; try { message = JSON.parse(event.data); } catch { return; } for (const one of TalkWire.read(row, message)) came(one); };
      socket.onerror = event => { if (!mine.ready) shut('failed', 'connect', event?.error?.message || event?.message || ''); };
      socket.onclose = event => shut(mine.ready ? 'lost' : 'failed', 'closed ' + (event?.code || ''), event?.reason || '');
    } catch (error) { queueMicrotask(() => shut('failed', 'address', error?.message || '')); }

    const packet = row.packetMs * 32;   // 16 kHz, 16 bit
    let rest = Buffer.alloc(0);
    const flush = () => { if (rest.length) put([row.sound(rest.toString('base64'))], rest.length); rest = Buffer.alloc(0); };
    return Object.assign(mine, { shut, answered,
      begin() { mine.heard = Date.now(); rest = Buffer.alloc(0); put(row.begin()); },
      sound(bytes) {
        mine.heard = Date.now(); if (mine.bytes > QUEUE_MAX) return;
        rest = Buffer.concat([rest, bytes]);
        for (; rest.length >= packet; rest = rest.subarray(packet)) put([row.sound(rest.subarray(0, packet).toString('base64'))], packet);
      },
      finish(turn) {
        mine.heard = Date.now(); flush(); if (mine.speaking && !mine.muzzled) { mine.muzzled = true; silence(); }
        mute(); Object.assign(mine, { turn, record: null, asked: 0, question: '' }); mine.said += 1; mine.due.push(0); put(row.finish());       // mute: whatever is still to come belongs to the last sentence
      },
      drop() { rest = Buffer.alloc(0); put(row.drop()); },
      // The person goes on speaking, or said "stop": what was asked for in that answer is not done, and it is told so. An answer that has not begun yet is cut off when it does.
      cancel() {
        if (mine.speaking && !mine.muzzled) silence();
        mine.muzzled = true; mine.turn = -1; mute();
        const open = [...mine.calls.entries()]; mine.calls.clear(); for (const [, call] of open) clearTimeout(call.timer);
        undone(open.map(([callId]) => callId));
      } });
  }

  // Is it still what Settings say? Protection was switched on, another service was chosen, or none: not one more piece of sound goes out.
  function still(mine, config) {
    if (mine.over) return false;
    const now = chosen(config), was = mine.picked;
    if (now && now.row === was.row && now.provider.id === was.provider.id && now.provider.apiKey === was.provider.apiKey && now.model === was.model) return true;
    mine.shut('changed'); return false;
  }
  const refuse = (res, code, message, status = 409) => { send(res, apiFailure(code, {}, message, status)); return true; };
  async function handleTalkLineRoutes(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/talk/line') {
      const body = await readJsonBody(req), config = await readConfig();
      if (config.liveTalk !== true) return refuse(res, 'talk.off', 'live talk is off');
      const picked = chosen(config);
      if (!picked) return refuse(res, 'talk.no_line', 'no talking service can be used');
      if (typeof WebSocket !== 'function') return refuse(res, 'talk.no_line', 'this Node has no WebSocket');
      const history = (Array.isArray(body?.history) ? body.history : []).slice(-12).filter(one => one && typeof one.text === 'string').map(one => ({ who: one.who === 'you' ? 'you' : 'ruyi', text: one.text.replace(/\s+/g, ' ').slice(0, 400) }));
      line?.shut('replaced');
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.on?.('error', () => {});
      const tell = (event, last = false) => { if (res.writableEnded || res.destroyed) return; res.write(JSON.stringify(event) + '\n'); if (last) res.end(); };
      const mine = line = openLine(config, picked, history, tell);
      tell({ type: 'line', id: mine.id, service: picked.row.label[languageOf(config)] });
      res.on?.('close', () => mine.shut('left'));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/talk/line/sound') {
      const mine = line && line.id === new URL(req.url, 'http://127.0.0.1').searchParams.get('line') ? line : null;
      let bytes; try { bytes = await readAudioBody(req, SOUND_MAX); } catch (error) { if (error?.statusCode !== 413) throw error; return refuse(res, 'talk.too_long', 'too much sound at once', 413); }
      if (!mine || !still(mine, await readConfig())) return refuse(res, 'talk.line_gone', 'the line is shut', 410);
      mine.sound(bytes); send(res, json({ ok: true })); return true;
    }
    if (req.method === 'POST' && pathname === '/api/talk/line/act') {
      const body = await readJsonBody(req), config = await readConfig(), mine = line && line.id === body?.line ? line : null, act = String(body?.act || '');
      if (!mine || act !== 'shut' && !still(mine, config)) return refuse(res, 'talk.line_gone', 'the line is shut', 410);
      if (act === 'result') { const became = BECAME[languageOf(config)]; send(res, json({ ok: mine.answered(String(body.id || ''), became[Object.hasOwn(became, body.became) ? body.became : 'refused']) })); return true; }
      if (act === 'shut') mine.shut('left'); else if (['begin', 'finish', 'drop', 'cancel'].includes(act)) mine[act](Math.max(0, Math.floor(Number(body.turn) || 0))); else return refuse(res, 'invalid_request', 'unknown act', 400);
      send(res, json({ ok: true })); return true;
    }
    return false;
  }
  Object.assign(LiveTalkHooks, { handleLineRoutes: handleTalkLineRoutes, chosenLine: chosen, lineProgress: progress, lineClaims: claims, lineFounded: founded });
})();
