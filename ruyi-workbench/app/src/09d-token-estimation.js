// 09d-token-estimation.js - 110-4b: 从 09-workflow.js 搬出的 token 估算与分桶簇(纯搬家,零行为变更)。
// Compact-ratio token formatter (server-side twin of the UI's fmtTokens; no decimals needed here —
// it only labels an estimate in the system message the compact endpoint writes).
function fmtTokensServer(n) {
  if (!Number.isFinite(n)) return '?';
  // 尾零只允许剥【小数部分】("82.0"→"82"、"1.00"→"1");整百整千的 K/M 整数尾零绝不可剥 ——
  // 旧正则 /\.?0+$/ 曾把 110000 显示成 "11K"、100000 显示成 "1K"(错报 10 倍,真机会话已现)。
  // 与前端 util.js fmtTokens 同一语义,保持两侧读数一致。
  const f = (x, d) => { let s = x.toFixed(d); if (s.indexOf('.') >= 0) s = s.replace(/\.?0+$/, ''); return s; };
  if (n >= 1e6) return f(n / 1e6, n >= 1e7 ? 0 : 2) + 'M';
  if (n >= 1e3) return f(n / 1e3, n >= 1e5 ? 0 : 1) + 'K';
  return String(Math.round(n));
}
// v0.8-S5 estimate v2 (§7.7). Tokenizer-free, offline-safe. tokens ≈ ascii_chars/3.6 + cjk_chars/1.5.
// "cjk" = code points ≥ 0x2E80 (CJK radicals onward): CJK ideographs, kana, Hangul, fullwidth forms, etc.
// Approximation trade-off: we do NOT iterate code points on the hot path — we count CJK chars with ONE
// regex .match() over the string (the char CLASS below covers the common CJK/kana/Hangul/fullwidth ranges
// as UTF-16 units; surrogate-pair ideographs beyond the BMP are rare in chat and estimated as ascii, an
// acceptable under-count) and treat every other char as ascii. So: cjk = (str.match(CJK)||[]).length,
// ascii = str.length - cjk, tokens += ascii/3.6 + cjk/1.5.
// The estimate must cover THREE content shapes (parts-aware from day one so v0.9 vision doesn't force a
// rewrite): (a) string content; (b) parts array content [{type:'text',text},{type:'image_url',…}] — text
// is char-counted, each image is a FIXED 1100 tokens; (c) assistant.tool_calls[].function.arguments (the
// exact block the old estimator dropped). Plus +40 structural overhead per message, and the systemPrompt
// when supplied (it is resent every request, so it occupies the window too).
// Ranges as \u escapes (unambiguous): U+2E80-U+9FFF (CJK radicals->unified ideographs, incl. kana
// U+3040-U+30FF), U+AC00-U+D7A3 (Hangul syllables), U+F900-U+FAFF (CJK compat ideographs), U+FE30-U+FE4F
// (CJK compat forms), U+FF00-U+FFEF (halfwidth/fullwidth forms). Covers the cjk set the spec means
// (>0x2E80) across the common BMP; astral ideographs (rare in chat) fall through and count as ascii.
// The count itself is countCjkCodeUnits below.
// 105e: 分桶开关运行时镜像 —— estimate* 是纯同步热路径(每回合多次、fitHistoryForSummary 二分内层),
// 不能 await readConfig;由持有 config 的入口(runOpenAiTurn / runSubAgentCore)调 setEstimateBucketsV1
// 刷新(maybeAutoCompact 唯一调用点在 runOpenAiTurn 回合内,已在入口覆盖)。config.json 进程级唯一,
// 镜像无多配置歧义;默认 false = 两桶逐字节不变。
let estimateBucketsV1On = false;
function setEstimateBucketsV1(on) { estimateBucketsV1On = on === true; }
// 性能批 C2:上面那组区间的计数。修前用正则 str.match,给每个汉字分配一个字符串,每回合至少估两次整段历史,400 万汉字要
// 230 ms。区间都不含代理区(D800–DFFF),所以逐码元比区间与按 UTF-16 码元匹配的正则逐个相同;那条正则现在住在
// unit/token-estimate-cjk 里当对照,在全部 65536 个码元与随机串上比对。
function countCjkCodeUnits(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x2E80) continue;
    if (c <= 0x9FFF || (c >= 0xAC00 && c <= 0xD7A3) || (c >= 0xF900 && c <= 0xFAFF) || (c >= 0xFE30 && c <= 0xFE4F) || (c >= 0xFF00 && c <= 0xFFEF)) n++;
  }
  return n;
}
// 固定长度逐块查找，覆盖工具 JSON 中部的编码串。只替换这些块的 ASCII 预算。
// 数字和字母在常见 tokenizer 中分开编码，交替时每个字符都可能独占一个 token。
// 64 字符 = 一行常见的 base64 / 一条 SHA256。普通标识符、重复填充不提价。
function countDenseText(str, state) {
  const blocks = /[A-Za-z0-9+/_.,:="{}\[\]\\\-\r\n\t ]{64}/g;
  let chars = 0, tokens = 0, end = 0;
  while (blocks.test(str)) {
    end = blocks.lastIndex;
    let digits = 0, upper = 0, lower = 0, switches = 0, prev = -1, hex = 0, spaces = 0, commas = 0, structured = false;
    for (let i = end - 64; i < end; i++) {
      const c = str.charCodeAt(i);
      const digit = c >= 48 && c <= 57 ? 1 : 0;
      if (c === 32 || c === 9) spaces++;
      if (c === 44) commas++;
      if (c === 123 || c === 125 || (c >= 91 && c <= 93)) structured = true;
      if (digit || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)) hex++;
      if (digit) digits++;
      else if (c >= 65 && c <= 90) upper++;
      else if (c >= 97 && c <= 122) lower++;
      if (prev >= 0 && prev !== digit) switches++;
      prev = digit;
    }
    // 多行工具结果经 JSON 转义后，短字段的键名和下标也会频繁切换。跨边界时要求更强的编码特征。
    const mixedCase = upper >= 8 && lower >= 8 && digits >= 2;
    if (structured && digits < 24 && !(mixedCase && upper + lower + digits >= 52)) continue;
    // 纯数字常按 2–3 位合并。CSV 中分隔符也占 token，UUID 还包含短十六进制段。
    if (digits >= 56) tokens += Math.ceil(digits / 2.75) + (64 - digits);
    else if (digits >= 28 && digits + commas + spaces >= 60) tokens += Math.ceil(digits / 3) + (64 - digits);
    else if (spaces <= 3 && (switches >= 8 || mixedCase)) {
      const mixed = hex === 64 ? 40 : hex >= 54 ? 44 : 48;
      tokens += Math.max(mixed, switches + 1);
    } else continue;
    chars += 64;
  }
  if (state) state.tail = str.slice(Math.max(end, str.length - 63));
  return chars ? { chars, tokens } : null;
}
function estimateTextTokens(str) {
  if (typeof str !== 'string' || !str) return 0;
  const cjk = countCjkCodeUnits(str);
  const dense = str.length >= 64 && countDenseText(str);
  return tokensFromTextCounts(str.length - cjk, cjk, estimateBucketsV1On ? classifyTextForEstimate(str) : null, dense);
}
// 估算公式的唯一一处:bucket 为 null = 两桶(开关关);否则按桶套因子。直算与记忆表两条路都从这里出数,
// 原料(ascii、cjk、bucket)相同则结果逐位相同 —— 记忆表只存原料,不存乘过因子/校准系数的结果。
function tokensFromTextCounts(ascii, cjk, bucket, dense) {
  if (dense) return dense.tokens + tokensFromTextCounts(ascii - dense.chars, cjk, bucket);
  if (bucket === null) return ascii / 3.6 + cjk / 1.5;
  const divisor = bucket === 'json' ? ESTIMATION_RULES.factors.json : bucket === 'code' ? ESTIMATION_RULES.factors.code : 3.6;
  return ascii / divisor + cjk / 1.5; // CJK 字符在所有桶中保持 ÷1.5
}
// 性能批(回合起点估算):按内容记忆每段文本的估算原料。
// 每个 API 迭代前都要估两遍整段历史(maybeAutoCompact 的 calibratedEstimate + lastEstBeforeCall),回合末再一遍;
// 2000 条 / 10 MB 的会话一遍 50–150 ms(bench/token-estimate.bench.js;真机 cpu-prof 里关键字正则一项就 ~120 ms/回合),几乎全花在 countCjkCodeUnits 与 classifyTextForEstimate 上,而两次估算之间
// 历史里绝大多数字符串一个字没变。会话每回合从盘上重读(loadSession 给新对象、新字符串),所以不能按消息对象
// 挂 WeakMap,只能按【内容】认:命中一律逐字比对原串(没有哈希碰撞认错的可能;长串的键见下方 tokenEstimateMemoKey)。
//   · 存原料 { cjk, bucket } 而非结果:bucket 只取决于字符串与 ESTIMATION_RULES 的阈值(进程内常量),因子在
//     tokensFromTextCounts 里现读;开关(estimateBucketsV1On)翻转不用失效 —— 关时不看 bucket,开时缺了才补分类。
//     calibratedEstimate 的 EMA 校准系数乘在 estimateHistoryTokens 的整数总和上,不经过这里,随时变都不受影响。
//   · 命中即 delete + set:既是 LRU 的「挪到最新」,也把键换成本次传入的那份字符串 —— 重读前的旧副本随之可回收,
//     表里常驻的一般就是活会话自己的字符串,不另占一份。
//   · 只给整段历史这类「下次还会原样再估」的调用用(estimateHistoryTokens / estimateToolSchemaTokens);
//     流式电量表逐次变长的前缀、二分截断的一次性切片走 estimateTextTokens / estimateContentTokens 直算,不进表。
//   · 有界:字符总数与条目数双上限,超了从最久未用的一端淘汰;短串(< MIN_CHARS)直算比查表便宜,不进表。
const TOKEN_ESTIMATE_MEMO_MIN_CHARS = 64;
const TOKEN_ESTIMATE_MEMO_MAX_CHARS = 24 * 1024 * 1024;
const TOKEN_ESTIMATE_MEMO_MAX_ENTRIES = 100000;
//   · 键:V8 只给 ≤16383 码元的字符串按内容算哈希,更长的只按长度 —— 截断到固定上限的工具输出(11 的 slice(0, 24000)、
//     12 的 slice(0, 20000))同长,整串当键会挤进同一个桶,一次查找要与所有同长键逐个比(review 实测 1000 条同长
//     2 万字符:热估 92 ms,反比直算 48 ms 还慢)。长串改用「长度 + 8 段各 64 字符的采样」当键(短、按内容哈希),
//     条目里存原串,命中还要 entry.str === str 逐字确认;采样撞了但内容不同 = 未命中,覆盖旧条目。
const TOKEN_ESTIMATE_MEMO_HASHED_CHARS = 16383;
const tokenEstimateMemo = { map: new Map(), chars: 0 };
function tokenEstimateMemoKey(str) {
  const n = str.length;
  if (n <= TOKEN_ESTIMATE_MEMO_HASHED_CHARS) return str;
  let key = n + '\u0000';
  for (let i = 0; i < 8; i++) { const at = Math.floor((n - 64) * i / 7); key += str.slice(at, at + 64); }
  return key;
}
function tokenEstimateMemoEntry(str) {
  const memo = tokenEstimateMemo;
  const key = tokenEstimateMemoKey(str);
  let entry = memo.map.get(key);
  if (entry) {
    memo.map.delete(key);
    if (entry.str === str) {
      entry.str = str; // 换成本次传入的那份,重读前的旧副本可回收
      memo.map.set(key, entry);
      return entry;
    }
    memo.chars -= entry.str.length; // 采样撞了、内容不同:丢掉旧条目,按未命中重算
  }
  entry = { str, cjk: countCjkCodeUnits(str), dense: countDenseText(str), bucket: undefined };
  if (str.length > TOKEN_ESTIMATE_MEMO_MAX_CHARS) return entry; // 单条就超总量:这次用、不进表
  memo.map.set(key, entry);
  memo.chars += str.length;
  if (memo.chars > TOKEN_ESTIMATE_MEMO_MAX_CHARS || memo.map.size > TOKEN_ESTIMATE_MEMO_MAX_ENTRIES) {
    for (const [oldKey, old] of memo.map) {
      if (oldKey === key || (memo.chars <= TOKEN_ESTIMATE_MEMO_MAX_CHARS && memo.map.size <= TOKEN_ESTIMATE_MEMO_MAX_ENTRIES)) break;
      memo.map.delete(oldKey);
      memo.chars -= old.str.length;
    }
  }
  return entry;
}
// 与 estimateTextTokens 同入同出(逐位同值),只是原料按内容记忆。
function estimateTextTokensMemo(str, breakdown) {
  if (typeof str !== 'string' || !str) return 0;
  if (str.length < TOKEN_ESTIMATE_MEMO_MIN_CHARS) return estimateTextTokens(str);
  const entry = tokenEstimateMemoEntry(str);
  if (breakdown && entry.dense) breakdown.dense += entry.dense.tokens;
  if (!estimateBucketsV1On) return tokensFromTextCounts(str.length - entry.cjk, entry.cjk, null, entry.dense);
  if (entry.bucket === undefined) entry.bucket = classifyTextForEstimate(str);
  return tokensFromTextCounts(str.length - entry.cjk, entry.cjk, entry.bucket, entry.dense);
}
// 105e 三桶分类器 —— 确定性、廉价、零 LLM。采样头+尾各 ≤sampleChars 字符:
//   trim 后 JSON.parse 成功(仅未被采样截断时)、或结构字符 {}[]":, 密度 ≥ 阈值 → json;
//   代码信号(换行+缩进、;{}()=> 密度、关键字命中)评分 ≥ 阈值 → code;否则 text。
// tool_calls arguments / Responses arguments·output 等结构化内容走同一入口,自然命中 json 桶。
// 性能批:判定与原版逐个相同(unit/token-estimate-memo 拿原版逐字抄本在随机串与真实文件切片上对拍),做法换成:
//   · 结构字符、代码标点、行数、缩进行一趟 charCodeAt 数完,不再 .match() 出成串的单字符数组、不 split 行;
//   · 缩进行 = 原 /^(\t| {2,})\S/:行首恰一个 \t 或 ≥2 个空格,紧跟一个非 \s 码元(\s 集合见 isRegexSpaceCodeUnit);
//   · 关键字只在它能左右结论时才扫(已达阈值、或加上也不够就跳过),数到 3 个即停 —— 原版只看 kw >= 3。
const ESTIMATE_KEYWORD_RE = /\b(function|const|let|var|return|import|export|class|def|async|await|public|private|static|void|if|for|while)\b|=>/g;
// JS 正则 \s 在非 u 模式下按 UTF-16 码元匹配的集合(WhiteSpace + LineTerminator);unit 测试在全部 65536 个码元上与 /\s/ 比对。
function isRegexSpaceCodeUnit(c) {
  return (c >= 0x09 && c <= 0x0D) || c === 0x20 || c === 0xA0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200A)
    || c === 0x2028 || c === 0x2029 || c === 0x202F || c === 0x205F || c === 0x3000 || c === 0xFEFF;
}
// ASCII 码元分类表:1 = 结构字符 [ ] " : ,(原 /[{}[\]":,]/)、2 = 代码标点 ; ( ) = > <(原 /[;{}()=><]/)、
// 3 = { } 两边都算、4 = \n。
const ESTIMATE_CHAR_CLASS = (() => {
  const t = new Uint8Array(128);
  for (const ch of '[]":,') t[ch.charCodeAt(0)] = 1;
  for (const ch of ';()=><') t[ch.charCodeAt(0)] = 2;
  for (const ch of '{}') t[ch.charCodeAt(0)] = 3;
  t[0x0A] = 4;
  return t;
})();
function countEstimateKeywords(sample, cap) {
  const re = ESTIMATE_KEYWORD_RE;
  re.lastIndex = 0;
  let hits = 0;
  while (hits < cap && re.test(sample)) hits++; // 各分支至少 2 个码元,不会空匹配卡住 lastIndex
  re.lastIndex = 0;
  return hits;
}
function classifyTextForEstimate(str) {
  if (typeof str !== 'string' || !str) return 'text';
  const n = ESTIMATION_RULES.sampleChars;
  const truncated = str.length > n * 2;
  if (!truncated) {
    const t = str.trim();
    if (t.startsWith('{') || t.startsWith('[')) {
      try { JSON.parse(t); return 'json'; } catch { /* 截断/近 JSON 落到密度判定 */ }
    }
  }
  // 采样 = 头 n + 尾 n。计数这一趟不真拼出来(拼接串逐个 charCodeAt 很慢),按下标映射直接读原串:
  // 采样下标 i < head 读 str[i],否则读 str[i + skip](跳过中段)。未截断时 head = 全长、skip = 0。
  // 头尾长度取自真 slice(slice 是 O(1) 视图),n 为 0/小数/负数这类退化值时与原版拼接逐码元对齐。
  const head = truncated ? str.slice(0, n).length : str.length;
  const tail = truncated ? str.slice(-n).length : 0;
  const len = head + tail;
  const skip = str.length - tail - head;
  let structHits = 0, punct = 0, lines = 1, indented = 0, lineStart = true;
  const at = i => str.charCodeAt(i < head ? i : i + skip);
  for (let seg = 0, i = 0; seg < 2; seg++) {
    const end = seg === 0 ? head : len, off = seg === 0 ? 0 : skip;
    for (; i < end; i++) {
      const c = str.charCodeAt(i + off);
      if (lineStart) {
        lineStart = false;
        if (c === 0x09) {
          if (i + 1 < len && !isRegexSpaceCodeUnit(at(i + 1))) indented++;
        } else if (c === 0x20) {
          let j = i + 1;
          while (j < len && at(j) === 0x20) j++;
          if (j - i >= 2 && j < len && !isRegexSpaceCodeUnit(at(j))) indented++;
        }
      }
      const k = c < 128 ? ESTIMATE_CHAR_CLASS[c] : 0;
      if (k !== 0) {
        if (k === 4) { lines++; lineStart = true; } // \n(= split('\n') 的段数)
        else { if (k & 1) structHits++; if (k & 2) punct++; }
      }
    }
  }
  if (structHits / len >= ESTIMATION_RULES.jsonStructDensity) return 'json';
  let score = 0;
  if (lines >= 3 && indented / lines >= 0.3) score += 2; // 换行+缩进
  if (punct / len >= 0.03) score += 2; // ;{}()=> 密度
  const threshold = ESTIMATION_RULES.codeSignalThreshold;
  if (score < threshold && score + 2 >= threshold
    && countEstimateKeywords(truncated ? str.slice(0, n) + str.slice(-n) : str, 3) >= 3) score += 2; // 关键字命中(\b 跨接缝,须在真采样上扫)
  return score >= threshold ? 'code' : 'text';
}
// The live meter receives many deltas between two readings. Count each code unit once.
// The classifier only inspects the two ends for long inputs. Keep one separator so
// it still takes its truncated-input branch, including when the ends look like JSON.
function createStreamingTextEstimate() {
  const width = ESTIMATION_RULES.sampleChars;
  let length = 0, cjk = 0, sample = '';
  const dense = { tail: '', chars: 0, tokens: 0 };
  return {
    append(delta) {
      length += delta.length;
      cjk += countCjkCodeUnits(delta);
      const block = countDenseText(dense.tail + delta, dense);
      if (block) { dense.chars += block.chars; dense.tokens += block.tokens; }
      sample += delta;
      if (sample.length > 4 * width) sample = sample.slice(0, width) + ' ' + sample.slice(-width);
    },
    tokens() {
      return tokensFromTextCounts(length - cjk, cjk, estimateBucketsV1On ? classifyTextForEstimate(sample) : null, dense.chars ? dense : null);
    },
  };
}
// Estimate the token cost of one message's `content` (string | parts array | absent).
function estimateContentTokens(content) {
  return estimateContentTokensBy(content, estimateTextTokens);
}
// textTokens:estimateTextTokens(直算)或 estimateTextTokensMemo(整段历史用,见上);两者逐位同值,求和顺序不变。
function estimateContentTokensBy(content, textTokens) {
  if (typeof content === 'string') return textTokens(content);
  if (Array.isArray(content)) {
    let t = 0;
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      if (part.type === 'text' || typeof part.text === 'string') t += textTokens(String(part.text || ''));
      else if (part.type === 'image_url' || part.image_url || part.type === 'image') t += 1100; // fixed per-image cost
    }
    return t;
  }
  return 0;
}
// history: provider-history array (or [system, ...providerHistory] — callers may prepend a {role:'system'}
// message). systemPrompt: optional extra system string to count on top (kept for direct/unit callers).
function estimateHistoryTokens(history, systemPrompt, tools, breakdown) {
  const textTokens = breakdown ? str => estimateTextTokensMemo(str, breakdown) : estimateTextTokensMemo;
  if (!Array.isArray(history)) return typeof systemPrompt === 'string' ? Math.round(textTokens(systemPrompt)) : 0;
  let t = 0;
  for (const m of history) {
    if (!m || typeof m !== 'object') continue;
    t += 40; // per-message structural overhead (role/formatting/delimiters)
    t += estimateContentTokensBy(m.content, textTokens);
    if (Array.isArray(m.meta?.folderNews)) for (const news of m.meta.folderNews) t += typeof news === 'string' ? textTokens(news) : Math.ceil(Math.min(16000, Math.max(0, Number(news?.chars) || 0)) / 2);
    // DeepSeek Responses thinking mode requires prior reasoning to be replayed after a
    // tool call. It is therefore part of the real next-request payload and budget.
    if (typeof m.reasoning_content === 'string' && m.reasoning_content) {
      t += textTokens(m.reasoning_content);
    }
    // 原样带回的签名、密文也是请求的一部分。不是给人读的字,按长度粗算。
    const sealed = [m.reasoning_details, m.extra_content, m.providerBlocks && !m.providerBlocks.retired && m.providerBlocks.items, ...(Array.isArray(m.tool_calls) ? m.tool_calls.map(tc => tc && tc.extra_content) : [])].filter(Boolean);
    if (sealed.length) t += Math.ceil(JSON.stringify(sealed).length / 4);
    // assistant tool_calls: the function arguments are real payload sent to the model — count them.
    if (Array.isArray(m.tool_calls)) {
      for (const tc of m.tool_calls) {
        const fn = tc && tc.function;
        if (fn && typeof fn.arguments === 'string') t += textTokens(fn.arguments);
        if (fn && typeof fn.name === 'string') t += textTokens(fn.name);
      }
    }
    // 对抗轮(P2-4):Responses-API input items 在 content 之外还携带 function_call.arguments 与
    // function_call_output.output(工具参数/工具结果是真实发送给模型的载荷,必须计入估算;
    // 此前 responses 分支的 promptTokensEst 低估了这些 token)。
    if (typeof m.arguments === 'string' && m.arguments) t += textTokens(m.arguments);
    if (typeof m.output === 'string' && m.output) t += textTokens(m.output);
    if (typeof m.name === 'string' && m.name && m.type === 'function_call') t += textTokens(m.name);
  }
  if (typeof systemPrompt === 'string' && systemPrompt) t += textTokens(systemPrompt);
  if (Array.isArray(tools) && tools.length) t += estimateToolSchemaTokens(tools, breakdown);
  return Math.round(t);
}

// ============================================================================
// v0.8-S5 — Context management: two-level auto-compaction + shared summary kernel (§7.7).
// ============================================================================
const CONTEXT_WINDOW_FALLBACK = 1000000; // runtime default when provider.contextWindow is unset（用户 2026-09-22 拍板：未知模型默认按 1M 窗算，宁晚压缩不误压缩；窗口超限学习只降不升兜住高估）
const EVAPORATED_PREFIX = '[已省略:';   // marker prefixing an evaporated tool result (idempotency guard)

// The person's message is too long to stand beside the summary, and it is the one that waits for an answer: its beginning and its end stay,
// the question is mostly in one of the two. A helper has its task beside the summary already; under protection a cut could halve a masked word.
function openQuestionShortened(history, options, tailTokens) {
  const last = history.at(-1), text = last?.role === 'user' && typeof last.content === 'string' ? last.content : '';
  if (!text || !options.pendingInput || options.scope === 'subagent' || PrivacyGateway.enabled(options.config || {})) return [];
  const chars = Math.max(600, Math.min(9000, Math.floor(tailTokens * 0.6))), head = Math.floor(chars / 3);
  return [{ ...last, content: text.length <= chars ? text : text.slice(0, head) + '\n\n[… 中间部分太长，要点见上方摘要 …]\n\n' + text.slice(-(chars - head)) }];
}
