// 117w-W1 提交②(27 号文 §11.19.2):Windows 文件系统非法字符的【唯一一份】替换表 —— 尖括号、
// 冒号、双引号、两种斜杠、竖线、问号、星号、控制字符,一律换成下划线;中文与其它可见字符原样保留。
// 修前它是 makeAttachmentRecord 里的一条内联正则,提交② 的派生子工作区(13k stewardWorkspaceSlug)
// 要用同一张表 —— 抄第二份迟早分叉(一边补了新字符另一边没补,于是「附件名安全、目录名不安全」)。
// 抽成函数是为了让两处【共用同一个正则字面量】,不是为了复用一行代码。
function sanitizeFsSegmentName(fsSegmentRaw) {
  return String(fsSegmentRaw == null ? '' : fsSegmentRaw).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
}

async function makeAttachmentRecord(input) {
  await ensureDirs();
  const id = makeId('file');
  // 代码走查 C8:名字按 Windows 形取文件名(认 \ 与 /);非字符串、空、「.」「..」、全是点和空格(Windows 会吃掉
  // 结尾的点与空格)一律回落 upload.bin。修前「..」会写到目录本身上:EISDIR 500、报错带出数据目录绝对路径。
  const rawName = typeof input.name === 'string' ? input.name : '';
  let safeName = sanitizeFsSegmentName(path.win32.basename(rawName)).replace(/[. ]+$/, '').slice(0, 200);
  if (!safeName || /^[. ]*$/.test(safeName)) safeName = 'upload.bin';
  const targetDir = path.join(paths.uploads, id);
  await fsp.mkdir(targetDir, { recursive: true });
  const target = path.join(targetDir, safeName);
  const base64 = String(input.data || '').includes(',')
    ? String(input.data).split(',').pop()
    : String(input.data || '');
  const buffer = Buffer.from(base64, 'base64');
  try { await fsp.writeFile(target, buffer); }
  catch (error) { await fsp.rm(targetDir, { recursive: true, force: true }).catch(() => {}); throw error; }   // 不留空的 uploads/<id>/

  let textPreview = '', textChars = 0;   // textChars:只带了开头时,全文有多少字
  // v1.9:svg 是文本(矢量图源码)进 textPreview;像素图(png/jpg/…)不进,打 kind:'image' 走图片预处理。
  const textLike = /\.(txt|md|json|js|ts|tsx|jsx|py|ps1|bat|cmd|csv|xml|svg|html|css|yaml|yml|ini|log)$/i.test(safeName);
  if (textLike && buffer.length <= 256 * 1024) {
    const whole = decodeTextFileBytes(buffer, true);
    textPreview = attachmentHead(whole, 12000);
    if (whole.length > textPreview.length) textChars = whole.length;   // 走查 W1·F4:GBK / UTF-16(带 BOM)按内容判编码,不再一律当 UTF-8
  }
  // 127-114c②(26 号文 §3):音频附件打 kind:'audio'(扩展名白名单)——上传路由凭它触发尽力转写;
  // 非音频不落此字段(与 hiddenModels/caps「空不落字段」同模具,存量记录形状零漂移)。
  const webmVideo = /\.webm$/i.test(safeName) && /^data:video\/webm[;,]/i.test(input.data);
  const audioLike = !webmVideo && /\.(wav|mp3|m4a|webm|ogg|flac)$/i.test(safeName);
  // v1.9:图片附件打 kind:'image'(与 audio 同模具,空不落字段)——上传路由凭它触发图片预处理
  // (OCR 文本兜底 / 超限压缩派生件,见 13b maybeOcrImageAttachment / maybeCompressImageAttachment)。
  const imageLike = /\.(png|jpe?g|gif|webp|bmp)$/i.test(safeName);
  return {
    id,
    name: safeName,
    path: target,
    size: buffer.length,
    createdAt: nowIso(),
    textPreview,
    ...(textChars ? { textChars } : {}),
    ...(audioLike ? { kind: 'audio' } : {}),
    ...(imageLike ? { kind: 'image' } : {}),
  };
}

// 图里的字和它们是谁读的(13b maybeOcrImageAttachment 写下:组件「扫描件识字」、Windows、图里没有字、没有谁能读)。
// 附件记录从页面或别的线程回来时只认这几种写法,别的一律不要。
function pictureWords(item, most = 12000) {
  const words = typeof item?.ocrText === 'string' && item.ocrText ? attachmentWords({ ocrText: item.ocrText, ocrChars: item.ocrChars }, most) : {};
  return { ...words, ...(['scan-text', 'windows', 'empty', 'nobody'].includes(item?.ocrBy) ? { ocrBy: item.ocrBy } : {}) };
}

// --- Secret redaction (unconditional, CLI-independent). Redacts DISPLAY copy only, never the
// executed string. Purpose-built patterns, not the quoted-only code_review_scan regex. ---
const REDACT_PATTERNS = [
  // 107-S0(45 号文 §9.6 发现 5):sk- 之后允许 `_`／`-`。修前只认纯字母数字,`sk-proj-…`／`sk-ant-api03-…` 这类
  // 带分段的真 key 在第一个 `-` 处就断到不足 16 字,整把漏掉(真机会话文件里就有一把这样漏的)。
  /\b(sk-[A-Za-z0-9][A-Za-z0-9_-]{15,})/g,
  /\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g,
  /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
  /\bBearer\s+([A-Za-z0-9._~+/-]{16,}=*)/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g, // JWT
  /\b((?:api[_-]?key|secret|token|password|passwd|pwd|access[_-]?key)\s*[:=]\s*)([^\s"']{6,})/gi,
  /\b([A-Fa-f0-9]{40,})\b/g, // long hex blobs
  // 127 波 2-quater B1 ③(45 号文 §2-quater.1 取证 7):管家的豁免命令摘录也走这张表(单一来源,不另立一份),
  // 而命令行里的凭据长得和日志里的不一样 —— 下面六种修前全漏。都是「标签 + 值」两组或「整段」一组,沿用上面
  // redact() 按组数决定留不留标签的既有口径;量词都有界或以分隔符收口,长文本上不回溯爆炸。
  /\b([a-z][a-z0-9+.-]{0,20}:\/\/[^\s:@\/]{1,256}:)([^\s@\/]{1,256})(?=@)/gi, // URL 里的 userinfo:https://user:pass@host
  /((?:^|\s)(?:-u|-U|--user|--proxy-user)\s*["']?[^\s:"'@]{2,256}:)([^\s"';&|]+)/g, // curl -u user:pass(用户名至少 2 字:`python -u C:\x.py` 的盘符不算)
  /\b(authorization\s*[:=]\s*basic\s+)([A-Za-z0-9+/=._~-]{4,})/gi, // Authorization: Basic xxx
  /((?:^|\s)--?(?:password|passwd|pwd|pass|token|secret|api[_-]?key)\s+["']?)([^\s"';&|]+)/gi, // --password xxx(空格分隔;值在命令分隔符处收口)
  /((?<=[A-Za-z0-9_])(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*)([^\s"'&;|]+)/gi, // 词中:PGPASSWORD= / DB_PASSWORD= / OPENAI_API_KEY=(上面那条的 \b 在词中失效)
  /\b(AKIA[0-9A-Z]{16})\b/g, // AWS access key id
  // 107-S0(45 号文 §9.6 发现 5:真机会话文件里 58 处真 key 值,旧表 redact 后仍剩 39 处):值带引号的「标签 + 值」。
  // 上面那条标签式要求值紧跟在 `:`／`=` 后、且不以引号开头,于是 JSON `"apiKey": "…"`、JS `apiKey: '…'`、
  // Python／TOML／.env／PowerShell `api_key = "…"` 全漏;模型 file_read 过 config.json 之后,会话文件里存的还是
  // 转义过的 `\"apiKey\": \"…\"`(再嵌一层就是 `\\\"`)。
  //   - 标签:以这几个词【结尾】的键(`accessToken`／`client_secret`／`x-api-key`／`OPENAI_API_KEY` 都算),词后面
  //     紧跟(可选的反斜杠＋)引号或直接 `:`／`=` —— 所以 `"maxTokens"`／`"tokenCount"`／`"token_type"` 不算;
  //   - 值:必须以引号开头(数字、null、对象、数组都不碰),`"Bearer ／Basic ／Token "` 前缀留在标签里;
  //   - 值只收可打印 ASCII 且不含空格、引号、反斜杠 —— 遇到转义引号就收口;中文文案(locale 里 `"…ApiKey": "端点密钥…"`)不误伤。
  // 量词全部有界,值之后没有任何需要回溯的成分,长文本线性。
  /((?:api[_-]?key|access[_-]?key|secret[_-]?key|private[_-]?key|secret|token|password|passwd|authorization)\\{0,8}["']?\s{0,8}[:=]\s{0,8}\\{0,8}["'](?:(?:bearer|basic|token)\s{1,8})?)([!#-&(-\[\]-~]{6,4096})/gi,
];
function redact(input) {
  let s = String(input == null ? '' : input);
  for (const re of REDACT_PATTERNS) {
    re.lastIndex = 0;
    // replace passes (match, p1, …, pN, offset, string). For a label+value pattern (2 capture groups: the
    // `apiKey=`-style label and the secret value) we keep the label and redact only the value. For a
    // single-capture secret pattern (sk-…, ghp_…, JWT, hex blob) we replace the WHOLE match with the marker.
    // (Bugfix: the old `(m,a,b)=> b===undefined?…:`${a}…`` treated the numeric offset as a 2nd group, so
    // single-group secrets leaked as `secret«redacted»`. Detecting group count via arguments fixes it.)
    s = s.replace(re, function () {
      const args = Array.from(arguments);
      // Trailing args are offset(number) then optionally the full string; strip them to get capture groups.
      let end = args.length;
      if (typeof args[end - 1] === 'string' && typeof args[end - 2] === 'number') end -= 2; // …, offset, string
      else if (typeof args[end - 1] === 'number') end -= 1;                                  // …, offset
      const groups = args.slice(1, end); // capture groups only (args[0] is the full match)
      // Two capture groups → label + value: keep the label, redact the value.
      if (groups.length >= 2 && groups[1] !== undefined) return `${groups[0]}«redacted»`;
      return '«redacted»';
    });
  }
  return s;
}

// --- Structured NDJSON logging: record lengths/metadata, never raw content. ---
const auditLogContext = new (require('node:async_hooks').AsyncLocalStorage)();
const AUDIT_LOG_BATCH_ROWS = 64, AUDIT_LOG_BATCH_BYTES = 1024 * 1024;
const auditLogFailures = new Map();
let logStream = null, auditLogFlush = null, auditLogFailureOverflow = null, auditLogSubmitted = 0;
function auditLogError(error) {
  const code = String(error?.code || '').startsWith('work_data') ? error.code : 'work_data_audit.write_failed';
  return Object.assign(new Error(code), { code, apiCode: code, statusCode: 503 });
}
function rememberAuditLogFailure(file, error) {
  const failure = auditLogError(error);
  // Diagnostics are bounded independently of the Writable's row backlog. An
  // overflow remains fail-closed until restart; it never drops or caps writes.
  if (auditLogFailures.has(file) || auditLogFailures.size < 64) auditLogFailures.set(file, failure);
  else auditLogFailureOverflow = failure;
  try { process.stderr.write(failure.code + '\n'); } catch { /* diagnostics only */ }
}
function pendingAuditLogFailure() { return auditLogFailureOverflow || auditLogFailures.values().next().value; }

function workbenchAuditJournal(file) {
  const match = /^workbench-(\d{4}-\d{2}-\d{2})\.ndjson$/.exec(path.basename(file));
  if (!match || path.dirname(file) !== paths.logs) throw auditLogError({ code: 'work_data_audit.scope_invalid' });
  return WorkDataJournals.create({ file });
}
async function writeWorkbenchLogChunks(entries) {
  for (let index = 0; index < entries.length;) {
    const entry = entries[index].chunk;
    if (entry.barrier) {
      entry.finish(pendingAuditLogFailure()); index++; continue;
    }
    const file = path.join(paths.logs, `workbench-${entry.day}.ndjson`), rows = [];
    let bytes = 0;
    while (index < entries.length && rows.length < AUDIT_LOG_BATCH_ROWS) {
      const next = entries[index].chunk;
      if (next.barrier || next.day !== entry.day) break;
      const size = Buffer.byteLength(next.line, 'utf8');
      // One row that is larger than a batch is written by itself.
      if (rows.length && bytes + size > AUDIT_LOG_BATCH_BYTES) break;
      rows.push(next.line.slice(0, -1)); bytes += size; index++;
    }
    try {
      await workbenchAuditJournal(file).append(rows, () => fsp.appendFile(file, rows.join('\n') + '\n'));
      auditLogFailures.delete(file);
    } catch (error) {
      rememberAuditLogFailure(file, error);
    }
  }
}
function workbenchLogStream() {
  if (!logStream) {
    // Node's Writable owns the only backlog, as the old WriteStream did. Callers
    // still ignore backpressure: this keeps what is lost and what is capped as it
    // was, it is no hard RAM bound. No second promise/row queue.
    logStream = new (require('node:stream').Writable)({ objectMode: true,
      write(chunk, encoding, callback) { auditLogContext.run(true, () => writeWorkbenchLogChunks([{ chunk }])).then(() => callback(), error => { rememberAuditLogFailure('', error); callback(); }); },
      writev(entries, callback) { auditLogContext.run(true, () => writeWorkbenchLogChunks(entries)).then(() => callback(), error => { rememberAuditLogFailure('', error); callback(); }); }
    });
  }
  return logStream;
}
function logEvent(record) {
  if (dataRootLeftAlone || auditLogContext.getStore()) return;
  try {
    const day = nowIso().slice(0, 10), line = `${JSON.stringify({ ts: nowIso(), ...record })}\n`;
    auditLogSubmitted++; workbenchLogStream().write({ day, line });
  } catch { /* logging must never break a turn */ }
}
async function flushWorkbenchLogs({ allowFailure = false } = {}) {
  if (!logStream) return;
  let pending = auditLogFlush;
  if (!pending || pending.sequence !== auditLogSubmitted) {
    let resolve;
    pending = { sequence: auditLogSubmitted, promise: new Promise(done => { resolve = done; }) };
    auditLogFlush = pending;
    const finish = failure => { if (auditLogFlush === pending) auditLogFlush = null; resolve(failure); };
    // Resolve at the barrier itself, even when Node passes later chunks in the
    // same _writev invocation. Those later writes cannot delay this read forever.
    logStream.write({ barrier: true, finish });
  }
  const failure = await pending.promise;
  if (failure && !allowFailure) throw failure;
}
async function readWorkbenchLogFile(file, { tailBytes = Infinity, stable = false } = {}) {
  const journal = workbenchAuditJournal(file);
  const protect = async work => {
    try { return await work(); }
    catch (error) { if (String(error?.code || '').startsWith('work_data')) throw auditLogError(error); throw error; }
  };
  const snapshot = await protect(() => stable ? journal.readProof(tailBytes, tailBytes) : journal.readWindow(tailBytes, tailBytes));
  if (snapshot.check) { const check = snapshot.check; snapshot.check = options => protect(() => check(options)); }
  return snapshot;
}

const LOG_TAIL_MAX_LINES = 2000;
const LOG_TAIL_DEFAULT_LINES = 200;
// 只读文件尾部这么多字节再切行:日志按天滚动,单份也可能到几十 MB,整份读进内存没有必要。
const LOG_TAIL_MAX_BYTES = 2 * 1024 * 1024;

// 最近一份工作台日志(04-permission-runtime 的 logEvent 按天写 workbench-YYYY-MM-DD.ndjson)。
// 只在【服务端已知目录】里按【固定正则】筛文件名,不接受任何外部路径入参。
function latestLogFile() {
  let names = [];
  try { names = fs.readdirSync(paths.logs); } catch { return ''; }
  const hits = names.filter(n => /^workbench-\d{4}-\d{2}-\d{2}\.ndjson$/.test(n)).sort();
  return hits.length ? path.join(paths.logs, hits[hits.length - 1]) : '';
}

// 尾部若干行。startedMidFile 时首行大概率被切断(字节偏移不是行/字符边界),直接丢掉半行。
function tailLinesFromBuffer(buf, startedMidFile, wanted) {
  let text = buf.toString('utf8');
  if (startedMidFile) {
    const nl = text.indexOf('\n');
    text = nl >= 0 ? text.slice(nl + 1) : '';
  }
  const all = text.split(/\r?\n/).filter(line => line.length > 0);
  const lines = all.slice(Math.max(0, all.length - wanted));
  return { lines, more: all.length > lines.length };
}

// Shared local-log source owner. No caller-supplied path or raw content is accepted.
function logFileIdentity(file) {
  try {
    const value = fs.lstatSync(file, { bigint: true });
    if (!value.isFile() || value.isSymbolicLink()) throw new Error();
    return [value.dev, value.ino, value.size, value.mtimeNs, value.ctimeNs].join(':');
  } catch { return ''; }
}
// Shown, and copied for whoever helps: the home folder, and with it the name of the user, becomes ~ in both. The title of a task and
// the label of a button are not logged any more; a file that an older Ruyi began on the same day still has them.
const LOG_FIELDS_NOT_HANDED_ON = new Map([['mission_container_created', 'title'], ['steward_act_dismissed', 'label']]);
function logLineToHandOn(line) {
  const row = /"(?:mission_container_created|steward_act_dismissed)"/.test(line) ? safeJsonParse(line, null) : null, field = LOG_FIELDS_NOT_HANDED_ON.get(row?.kind);
  if (field) delete row[field];
  return withoutHomePath(field ? JSON.stringify(row) : line);
}
async function readLogTailSnapshot(requested, { stable = false } = {}) {
  await flushWorkbenchLogs();
  const wanted = Number.isSafeInteger(requested) ? Math.min(Math.max(requested, 1), LOG_TAIL_MAX_LINES) : LOG_TAIL_DEFAULT_LINES;
  const file = latestLogFile();
  if (!file) throw Object.assign(new Error('logs.none'), { code: 'logs.none' });
  const identity = logFileIdentity(file);
  if (!identity) throw Object.assign(new Error('logs.read_failed'), { code: 'logs.read_failed' });
  const assert = () => {
    if (latestLogFile() !== file || logFileIdentity(file) !== identity) throw Object.assign(new Error('privacy.export_source_changed'), { code: 'privacy.export_source_changed' });
  };
  const snapshot = await readWorkbenchLogFile(file, { tailBytes: LOG_TAIL_MAX_BYTES, stable });
  const { lines, more } = tailLinesFromBuffer(Buffer.from(snapshot.text, 'utf8'), snapshot.droppedHead, wanted);
  const check = async () => { if (snapshot.check) await snapshot.check(); assert(); };
  if (stable) assert();
  return { file: path.basename(file), lines: lines.map(logLineToHandOn), count: lines.length, requested: wanted, maxLines: LOG_TAIL_MAX_LINES, more, assert, check };
}

// --- Active claude child registry keyed by session id, for stop/restart/interrupt + disconnect kill. ---
const activeChildren = new Map(); // sessionId -> { child, pid, state, startedAt, lastEventAt, interactive, onEvent }
// 第 117 波 117l D4(27 号文 §11.9;用户第四轮走查第 3 条「『它刚说』更新不够及时」):活回合尾巴的累加器。
// 两个引擎(09 的 provider 回合与 05 的 Claude 回合)在各自的 reg.onEvent 包装里调它 —— 同一份口径、
// 同一份预算,不各写一套。三条纪律:
//   ① 只在内存(reg 上),不落盘、不进任何投影 —— 回合一结束 reg 从 activeChildren 里去掉,尾巴随之消失;
//   ② 只留最后 600 字(抖动的是“它正在说什么”,不是全文;全文在回合收尾时才落盘);
//   ③ 工具名只在【工具在跑】期间在:tool_use 记上,tool_result 清掉。
// 发不出事件的回合(引擎不流 delta)就是空尾巴 —— 不编,不拿上一回合的话冒充(§11.2 「诚实」)。
//
// 117m-A5(用户第六轮走查①「现在点开线程的看全文,还是啥也看不到」):把这个累加器从「尾巴」扩成
// 「本回合正文」。根因是助手消息在【回合收尾】才落盘,而管家起的回合没有任何客户端挂在它的流上 ——
// 用户真机上跑了 15 分钟、53 次工具调用,messages.ndjson 只有那条 user 消息一行。经典壳只渲染已落盘的
// messages,于是「看全文」是一片空白。修法不是提前落盘(那会把半截正文写进数据面),而是把内存里这份
// 活文本扩到够看,经既有的 GET /api/sessions/:id 信封下发。四条新纪律,与上面三条并列:
//   ④ text 的语义与 600 字上限【一个字不动】—— 抽屉的「它正在说」在用它,117l 的断言钉着它;
//   ⑤ 新增 full = 本回合从头累加的助手正文,硬顶 12000 字。超顶从【头部】丢弃并置 truncated:true:
//      用户要看的是「它现在在说什么」,砍掉的应该是最早那段,不是刚说的;
//   ⑥ 新增 tools = 最近 ≤20 条工具名 + 起止 + 状态。**只存名字与状态,不存参数、不存结果** ——
//      参数与结果里可能有密钥/路径/整份文件内容,这条信封是给「看一眼它在干嘛」用的,不是审计面;
//   ⑦ 新增 startedAt(回合起点)与 iterations(工具轮次:一批并行工具算一轮)。
// 全部仍然只在内存,回合一结束 reg 从 activeChildren 里去掉,这份东西随之整份消失。
const LIVE_TAIL_CHARS = 600;
const LIVE_FULL_CHARS = 12000;
const LIVE_TOOLS_MAX = 20;
function appendLiveTail(reg, evt) {
  if (!reg || !evt) return;
  // 代理模式 v2:子代理自己的工具事件(带 subagentId)不进父回合的实时工具列表与迭代计数 —— 它们只属于代理卡/代理面板。
  if (evt.subagentId) return;
  const tail = reg.liveTail && typeof reg.liveTail === 'object' ? reg.liveTail : (reg.liveTail = { text: '', tool: '', updatedAt: '' });
  // 05/09 建的仍是 117l 那个三字段裸对象(本波不碰那两个文件),缺的字段在这里就地补齐 —— 累加器是
  // 唯一的写口,补在这里就不会有「某条路径的 reg 少个键」的形状分叉。
  if (typeof tail.full !== 'string') tail.full = '';
  if (typeof tail.truncated !== 'boolean') tail.truncated = false;
  if (!Array.isArray(tail.tools)) tail.tools = [];
  if (typeof tail.startedAt !== 'string') tail.startedAt = '';
  if (!Number.isFinite(tail.iterations)) tail.iterations = 0;
  const type = String(evt.type || '');
  const at = nowIso();
  if (type === 'assistant_delta') {
    const chunk = String(evt.text || '');
    if (!chunk) return;
    tail.text = (tail.text + chunk).slice(-LIVE_TAIL_CHARS);
    const merged = tail.full + chunk;
    if (merged.length > LIVE_FULL_CHARS) { tail.full = merged.slice(merged.length - LIVE_FULL_CHARS); tail.truncated = true; }
    else tail.full = merged;
  } else if (type === 'tool_use') {
    const name = String(evt.name || evt.tool || '').slice(0, 80);
    tail.tool = name;
    // 轮次:provider 路径有 batchId(09 的包装给同一批并行工具打同一个),换批才 +1;Claude 路径没有
    // batchId,退化成「上一个事件不是 tool_use 就算新的一轮」。两条路都不把一批并行工具数成 N 轮。
    const batch = String(evt.batchId || '');
    const sameBatch = batch ? batch === tail.batchMark : tail.lastKind === 'tool_use';
    if (!sameBatch) tail.iterations += 1;
    tail.batchMark = batch;
    tail.tools.push({ id: String(evt.id || ''), name, startedAt: at, endedAt: '', status: 'running' });
    while (tail.tools.length > LIVE_TOOLS_MAX) tail.tools.shift();
  } else if (type === 'tool_result') {
    tail.tool = '';
    const id = String(evt.id || '');
    for (let i = tail.tools.length - 1; i >= 0; i -= 1) {
      const row = tail.tools[i];
      if (!row || row.status !== 'running') continue;
      if (id && row.id && row.id !== id) continue;
      row.endedAt = at;
      row.status = evt.isError ? 'error' : 'done';
      break;
    }
  } else {
    if (type === 'todo' || type === 'mission') notifyActiveChildTaps(reg, evt);   // not part of the tail, but news for whoever watches
    return;
  }
  tail.lastKind = type;
  if (!tail.startedAt) tail.startedAt = Number.isFinite(reg.startedAt) ? new Date(reg.startedAt).toISOString() : at;
  tail.updatedAt = at;
  notifyActiveChildTaps(reg, evt);   // 121-K2a:尾巴刚变过 —— 见下面那段头注
}

// ────────────────────────────────────────────────────────────────────────────
// 第 121 波 K2a(34 号文 §6.1 第 1 条):活回合事件的【旁路订阅者】。
//
// 34 号文摸底把 `reg.onEvent` 写成「唯一的扇出点」。实测不是:05:9-10 与 09:1238-1239 两处头注
// 说得很清楚 —— `reg.onEvent` 只看得见【桥接/MCP 那一路】的事件,引擎自己流出来的
// assistant_delta / tool_use / tool_result 走的是两个引擎各自的【本地 onEvent 包装】。
// 那个包装里两条路唯一的交汇点就是上面的 appendLiveTail(117l D4 为了「同一份口径」才抽出来的)。
// 所以旁路订阅装在【两处】,一份订阅者名单:
//   ① appendLiveTail 末尾 —— 尾巴真的变过之后才通知(thread.live 要的正是这份尾巴);
//   ② installActiveChildEventFanout 包装的 reg.onEvent —— 桥接/MCP 那一路的事件。
// 两条路对同一个事件可能各通知一次(桥接事件会先进 reg.onEvent 再落到本地包装),订阅者按会话
// 节流(todo / mission 不节流,按「是不是同一次改动」认),重复不产生第二条帧;宁可多通知一次,也不要因为「猜哪条路会到」而漏。
//
// 三条纪律:
//   ① 引擎自己那个订阅者(05:491 / 09:1389 装的 reg.onEvent)行为【逐字不变】且【第一个收到】——
//      旁路一律排在它后面,且不参与它的异常传播(它抛,旁路就不跑,原路径的语义一个字不变);
//   ② 旁路订阅者抛错就地吞掉 —— 观察面绝不反噬回合;
//   ③ 旁路只读 reg,不许改它的任何字段。
const ACTIVE_CHILD_EVENT_TAPS = new Set();
function subscribeActiveChildEvents(fn) {
  if (typeof fn !== 'function') return () => {};
  ACTIVE_CHILD_EVENT_TAPS.add(fn);
  return () => { ACTIVE_CHILD_EVENT_TAPS.delete(fn); };
}
function notifyActiveChildTaps(reg, evt) {
  if (!ACTIVE_CHILD_EVENT_TAPS.size) return;   // 零订阅者 = 零开销(同 RUYI_EVENTS.emit)
  for (const tap of ACTIVE_CHILD_EVENT_TAPS) {
    try { tap(reg, evt); } catch { /* 纪律②:旁路的错不许回流到回合 */ }
  }
}
// 把一份【已经装好引擎订阅者】的 reg 改成多订阅者:原来那个函数原样保留并永远第一个收到,
// 旁路名单排在它后面。两个引擎各在 `reg.onEvent = ...` 之后调一次。
function installActiveChildEventFanout(reg) {
  if (!reg || typeof reg.onEvent !== 'function' || reg.__eventFanout) return reg;
  const engineSubscriber = reg.onEvent;   // 纪律①:它是第一个,也是唯一一个能影响回合的
  reg.__eventFanout = true;
  reg.onEvent = evt => {
    engineSubscriber(evt);                // 原行为逐字不变(含它自己的异常传播)
    notifyActiveChildTaps(reg, evt);
  };
  return reg;
}
// 回合 settle 登记表(第69波 rewind 竞态修复):sessionId -> { promise, resolve }。driver(chat/stream)
// 在回合开始登记、driver finally(收尾 saveSession 已落盘后)resolve 并删除。stopSession 会立即删
// activeChildren,但被停回合的收尾(推 aborted assistant + saveSession)发生在此之后 —— rewindSession
// 若只看 activeChildren 就会在这个窗口截断落盘,然后被 dying turn 的收尾 save 整份盖回(丢失写:
// 「回溯了但消息又回来」)。rewindSession 先等本表 settle 再截断,顺序由此确定。
const turnSettlers = new Map();
// Guard the original relay's first accepted submit, including a delegation that
// precedes its own model POST. Afterwards normal engine/workflow owners take over.
// This context confers no execution authority.
SessionExecutionHooks.withDispatchOwner = (owner, work) => owner?.prepareDispatch
  ? ModelDispatchContext.run({ active: () => !owner.dispatchAccepted, prepare: sessionId => {
    if (owner.dispatchAccepted) return null;
    if (sessionId != null && sessionId !== owner.sessionId) throw Object.assign(new Error('Dispatch owner changed'), { code: 'SESSION_DISPATCH_OWNER_CHANGED' });
    return owner.prepareDispatch();
  }, assert: fence => { if (!owner.dispatchAccepted) SessionExecutionHooks.assertDispatch(owner, fence, true); } }, work) : work();
SessionExecutionHooks.assertDispatch = (owner, fence, submitted = false) => {
  assertSessionExecutionOwner(owner.sessionId, owner);
  if (!fence || typeof fence.assert !== 'function') throw Object.assign(new Error('Dispatch fence missing'), { code: 'SESSION_DISPATCH_FENCE_REQUIRED' });
  fence.assert();
  if (submitted) { owner.dispatchAccepted = true; owner.prepareDispatch = null; }
};
// 同一个文件夹里此刻还有几个别的聊天在跑。回合开始时告诉模型:不是它做的改动可能是它们做的(实测里有一条把别人的改动当成自己写错而还原掉)。
function otherTurnsInFolder(sessionId, folder, owner) {
  const key = samePathKey(folder);
  if (owner) owner.folder = key;
  return [...turnSettlers].filter(([id, other]) => id !== sessionId
    && (other?.folder || samePathKey(activeChildren.get(id)?.session?.cwd || '')) === key).length;
}
// A logical driver owns all of its queued/child turns. Never infer ownership from the current child.
// Bounded evidence for completed-then-undo. A newer admitted driver replaces the old identity.
const sessionLastExecutions = new Map();
let sessionExecutionEvictionGeneration = 0;
function recordSessionExecutionOwner(sessionId, owner) {
  turnSettlers.set(sessionId, owner);
  sessionLastExecutions.delete(sessionId);
  sessionLastExecutions.set(sessionId, owner.driverRunId);
  while (sessionLastExecutions.size > 2048) {
    sessionLastExecutions.delete(sessionLastExecutions.keys().next().value);
    sessionExecutionEvictionGeneration += 1;
  }
}
function sessionExecutionObservation(sessionId) {
  return { serverInstanceId: OVERLAY_ID, lastDriverRunId: sessionLastExecutions.get(sessionId) || null, evictionGeneration: sessionExecutionEvictionGeneration };
}
function sessionExecutionSnapshot(sessionId) {
  const owner = turnSettlers.get(sessionId);
  if (!owner || !owner.driverRunId) return null;
  return { serverInstanceId: OVERLAY_ID, driverRunId: owner.driverRunId, phase: owner.cancelRequested ? 'stopping' : owner.phase || 'starting' };
}
function sessionExecutionCheck(sessionId, expectedExecution) {
  const execution = sessionExecutionSnapshot(sessionId);
  const owner = turnSettlers.get(sessionId) || null;
  if (expectedExecution === undefined && execution) return { ok: false, error: 'execution_identity_required', execution };
  if (expectedExecution == null && !execution) return { ok: true, owner, execution };
  if (!execution || !expectedExecution || typeof expectedExecution !== 'object'
      || expectedExecution.serverInstanceId !== execution.serverInstanceId || expectedExecution.driverRunId !== execution.driverRunId) {
    return { ok: false, error: 'execution_changed', execution };
  }
  return { ok: true, owner, execution };
}
function sessionExecutionCheckRewind(sessionId, expectedExecution) {
  if (!sessionExecutionSnapshot(sessionId) && expectedExecution && typeof expectedExecution === 'object'
      && expectedExecution.serverInstanceId === OVERLAY_ID && typeof expectedExecution.driverRunId === 'string'
      && sessionLastExecutions.get(sessionId) === expectedExecution.driverRunId) {
    return { ok: true, owner: null, execution: null };
  }
  return sessionExecutionCheck(sessionId, expectedExecution);
}
function assertSessionExecutionOwner(sessionId, owner) {
  if (owner && owner.authority) owner.authority.assertCurrent();
  if (owner && (owner.cancelRequested || turnSettlers.get(sessionId) !== owner)) {
    throw Object.assign(new Error('Execution stopped or superseded'), { code: 'STEWARD_TURN_CANCELLED' });
  }
}
async function revalidateSessionExecutionPermission(sessionId, owner) {
  assertSessionExecutionOwner(sessionId, owner);
  if (owner && owner.authority) await owner.authority.revalidate();
  assertSessionExecutionOwner(sessionId, owner);
}
function registerSessionExecutionChild(sessionId, reg, owner) {
  assertSessionExecutionOwner(sessionId, owner);
  reg.executionOwner = owner || null;
  activeChildren.set(sessionId, reg);
  // Event listeners may synchronously request cancellation when registration is announced.
  if (owner) Object.assign(owner, { phase: 'running', ending: false });
  assertSessionExecutionOwner(sessionId, owner);
}
function requestSessionExecutionStop(sessionId, expectedExecution, reason = 'stopped', by = '') {
  const checked = sessionExecutionCheck(sessionId, expectedExecution);
  if (!checked.ok) return checked;
  const owner = checked.owner;
  if (!owner || !owner.driverRunId) return { ok: true, stopped: false, queuedStopped: false, execution: null };
  const explicitStop = reason !== 'disconnected';
  const alreadyRequested = explicitStop ? owner.explicitStopRequested === true : owner.cancelRequested === true;
  if (explicitStop) owner.explicitStopRequested = true;
  // Mark first to close launch gates, then capture queue cancellation before AbortSignal listeners remove it.
  owner.cancelRequested = true; owner.phase = 'stopping'; owner.stoppedBy ||= by;
  const queuedStopped = typeof SessionExecutionHooks.cancelQueuedTurn === 'function'
    && SessionExecutionHooks.cancelQueuedTurn(sessionId, owner.driverRunId) === true;
  owner.cancel(reason);
  const reg = activeChildren.get(sessionId);
  if (reg && reg.executionOwner === owner) stopSession(sessionId, reason);
  if (explicitStop && !owner.explicitStopGrantsRevoked && typeof SessionExecutionHooks.revokeGrants === 'function') {
    SessionExecutionHooks.revokeGrants(sessionId);
    owner.explicitStopGrantsRevoked = true;
  }
  return { ok: true, stopped: true, queuedStopped, execution: sessionExecutionSnapshot(sessionId), alreadyRequested };
}
Object.assign(LiveRightsHooks, { readConfig: () => readConfig({ cliPaths: 'provisional' }), settingsNow: () => lastGoodConfig, emit: (name, payload) => RUYI_EVENTS.emit(name, payload) });   // 02d; rights need no CLI path, so a tool call right after a start does not wait for one
RUYI_EVENTS.subscribe((name, payload) => { if (name === 'config.written') LiveRightsHooks.settingsWritten(payload); });
SessionExecutionHooks.owns = (sessionId, owner) => Boolean(owner && turnSettlers.get(sessionId) === owner);
SessionExecutionHooks.observation = sessionExecutionObservation;
SessionExecutionHooks.snapshot = sessionExecutionSnapshot;
SessionExecutionHooks.checkRewind = sessionExecutionCheckRewind;
SessionExecutionHooks.check = sessionExecutionCheck;
SessionExecutionHooks.stop = requestSessionExecutionStop;
// 「回合成败账」正在落盘的会话(10 runSessionTurn 收尾)。turnSettlers 在回合 saveSession 之后就删了,而成败账
// (会话头 stewardLastTurn)是紧跟着再写的 —— 这中间的几毫秒里收件箱第四源读到头会看见「回合跑完、没有成败账」
// 并按「账缺席 = done」报,于是一个失败回合被报成收工(2026-10 真机:network_down 失败回合被管家说成「已收工」)。
// 收件箱收集(13i)把本表与活回合同等对待:在表里就等下一拍。只活在内存。
const turnOutcomePending = new Map(); // sessionId -> publishing execution owner
// --- Pending tool-permission prompts awaiting a UI decision (v3 bridge). ---
const pendingPermissions = new Map(); // requestId -> { resolve, sessionId, timer, deadlineAt }

// 128f-⑪(Brief §4.2 第 7 条前半;用户 2026-09-19 拍板 A「立刻通知你,请求挂 600 秒等你处理」):
// 一条权限请求【等多久】的唯一判据。修前四处各算各的 —— provider 回合(09)经 07 的
// requestNativePermission 认定时任务那张表,Claude CLI 桥(13d)与两种 CLI 子进程的超时环境变量(05)
// 只认 config.permissionTimeoutMs(定时线程上的 CLI 引擎于是 120 s 就被子进程那一侧放弃,服务端却还在等 30 分钟)。
// 现在四处都问这一个函数;两格【迟绑定】(本文件拼在 07 与 13x 之前,直引它们的符号是前向边):
//   · scheduler —— 07 的 schedulerAskWaitOverrideMs(定时任务派出去的回合,默认 30 分钟);
//   · steward   —— 13k:管家开着、这条线程由管家盯着、这道请求没正摆在用户面前 → 600 s。管家要么代批
//                  (真模型实测 37 s),要么说「留给你」并立刻通知(13q 的 steward.deferred);留给用户的
//                  那一件要真的等得到人,120 s 就过期的话「留给你」是一句空话(45 号文 §9.6.5 (b):120.015 s 超时拒)。
// **只改「等多久」,不改「等到了怎么判」**:到时照旧是拒(fail-closed),与定时任务那张表同一条子集律。
const PermissionWaitHooks = { wait: (sessionId, answer) => answer };
// 2026-09-24「不限时」:配置 0(新默认)= 一直等。落到定时器上用一个【有限】的大数 —— setTimeout 超过
// 2^31-1 ms 会当场触发(等于立刻拒),而 CLI 子进程那一侧(12)还要在它上面 +10 s 当 HTTP 预算,所以留足余量。
// 界面按 PROMPT_DEADLINE_HORIZON_MS 判「这是不是一个真截止时刻」:超过一周的一律不显示倒计时。
const PROMPT_WAIT_UNLIMITED_MS = 2147000000;   // ≈24.8 天,< 2^31-1 - 10 s
const PROMPT_DEADLINE_HORIZON_MS = 7 * 24 * 3600 * 1000;
function promptWaitMs(value, floorMs = 5000) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(PROMPT_WAIT_UNLIMITED_MS, Math.max(floorMs, n)) : PROMPT_WAIT_UNLIMITED_MS;
}
function promptDeadlineIsReal(deadlineAt, nowMs = Date.now()) {
  const at = Number(deadlineAt);
  return Number.isFinite(at) && at > 0 && at - nowMs <= PROMPT_DEADLINE_HORIZON_MS;
}
function permissionWaitMs(sessionId, config, sessionHead) {
  const base = promptWaitMs(config && config.permissionTimeoutMs);
  const sid = String(sessionId || '');
  try {
    const scheduled = typeof PermissionWaitHooks.scheduler === 'function' ? Number(PermissionWaitHooks.scheduler(sid)) : 0;
    if (Number.isFinite(scheduled) && scheduled > 0) return scheduled;
  } catch { /* 迟绑定缺席或抛错:当没有这一格 */ }
  try {
    const mediated = typeof PermissionWaitHooks.steward === 'function' ? Number(PermissionWaitHooks.steward(sid, config, sessionHead)) : 0;
    if (Number.isFinite(mediated) && mediated > 0) return Math.max(base, mediated);
  } catch { /* 同上 */ }
  return base;
}
// Questions are a real turn boundary, not a fire-and-forget notification. Both the Provider tool loop and
// the Claude MCP bridge wait on this registry; /api/chat/answer settles exactly one matching entry.
const pendingQuestions = new Map(); // questionId -> { sessionId, questions, timer, deliver }
// v0.9-S5: pending PLAN approvals awaiting a UI decision (真流程 plan mode). Mirrors pendingPermissions:
// planId -> { resolve, sessionId, timer }. runOpenAiTurn (plan mode, provider engine) emits a `plan` event
// after the model's first PLAN: message and PAUSES the turn awaiting /api/plan/decision. resolve() settles
// with { decision:'approve'|'reject', note? }; the timeout auto-rejects (same permissionTimeoutMs budget).
const pendingPlans = new Map(); // planId -> { resolve, sessionId, timer }
// 第27f波:当前处于【无人值守(driverAuto)回合】的会话集 —— provider 路径直接用闭包 driverAuto,但 CLI 桥(Claude 子进程
// loopback 的 /api/permission/request)拿不到 driverAuto,故用此集判定。runClaudeTurn 的 driverAuto 回合进出维护。纯内存。
const driverAutoSessions = new Set();

// ── 128i(48 号文 §1):收尸只认自己的子孙 ────────────────────────────────────────────────────────────
// 修前是 `taskkill /PID <pid> /T /F`:/T 按 ParentProcessId 认子孙,而 Windows 的父号在父进程死后【不更新】、进程号
// 又复用得很勤 —— 用户机器上常有父进程早已不在的长命进程(explorer.exe、各种托盘程序),我们要杀的进程若恰好
// 拿到了它们那个过期父号,/T 会不会把它们一起带走,没能取证排除(128c:3 万次 spawn 逼不出撞号)。测试框架里
// 按父号认子孙的自造收尸器真杀过用户的 Ollama(107 波 F8)。所以不赌 /T:
//   · 子孙只认【创建时间不早于父进程】的 —— 撞号的陌生人一定比我们要杀的根更老,按构造排除;
//   · 动手前逐个按启动时间(FILETIME)再核一次,快照到动手之间号若被复用,对不上就不杀;
//   · conhost.exe 不杀(它随最后一个客户端自己走;先杀它会把同控制台上的孙子连带杀掉);深的先杀,根最先。
// 整段逻辑写成一段 PowerShell,用 -EncodedCommand 传(不经任何引号转义),分离启动、不等它 —— 与修前 taskkill 一样
// 是「发出去就算」:服务正在退出时调到这里,收尸也照样跑完(Node 里做异步快照的话,进程一退就没下文了;而
// libuv 的子进程 job 允许孙辈静默脱离,shell 会话里用户起的命令不会随服务一起死)。
// dry 模式(__TABLE__ 给一张合成进程表、只打计划不动手)供单测钉「撞号的陌生人不算子孙」这个真机上逼不出来的形状。
const OWN_TREE_KILL_PS = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$rootId = [int]__ROOT__',
  '$dry = __DRY__',
  "$tableJson = '__TABLE__'",
  // PowerShell 5.1:@(ConvertFrom-Json '[…]') 得到的是「一个元素、里面装着整个数组」—— 必须显式展开(128i 单测 P1 逮到)。
  'if ($tableJson) { $all = @((ConvertFrom-Json $tableJson) | ForEach-Object { $_ }) } else {',
  '  $all = @(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,Name | Where-Object { $_.CreationDate } | ForEach-Object {',
  '    [pscustomobject]@{ ProcessId = [int]$_.ProcessId; ParentProcessId = [int]$_.ParentProcessId; Created = [int64]$_.CreationDate.ToFileTimeUtc(); Name = [string]$_.Name } })',
  '}',
  '$root = $all | Where-Object { [int]$_.ProcessId -eq $rootId } | Select-Object -First 1',
  "if (-not $root) { 'ROOT-GONE'; exit 0 }",
  '$tree = New-Object System.Collections.ArrayList',
  '$seen = @{}; $seen[[int]$root.ProcessId] = $true',
  '$queue = New-Object System.Collections.Queue; $queue.Enqueue($root)',
  'while ($queue.Count -gt 0) {',
  '  $cur = $queue.Dequeue()',
  '  foreach ($p in $all) {',
  '    if ($seen.ContainsKey([int]$p.ProcessId)) { continue }',
  '    if ([int]$p.ParentProcessId -ne [int]$cur.ProcessId) { continue }',
  '    if ([int64]$p.Created -lt [int64]$cur.Created) { continue }',
  '    $seen[[int]$p.ProcessId] = $true; [void]$tree.Add($p); $queue.Enqueue($p)',
  '  }',
  '}',
  '$tree.Reverse()',
  "$targets = @($root) + @($tree | Where-Object { [string]$_.Name -ne 'conhost.exe' })",
  "if ($dry) { foreach ($t in $targets) { 'PLAN ' + $t.ProcessId }; exit 0 }",
  'foreach ($t in $targets) {',
  '  $g = Get-Process -Id ([int]$t.ProcessId)',
  "  if ($g -and [math]::Abs($g.StartTime.ToFileTimeUtc() - [int64]$t.Created) -lt 10000) { Stop-Process -Id ([int]$t.ProcessId) -Force; 'KILLED ' + $t.ProcessId }",
  '}',
].join('\n');
function ownTreeKillCommand(pid, { dry = false, table = null } = {}) {
  const tableJson = table ? JSON.stringify(table).replace(/'/g, "''") : '';
  const script = OWN_TREE_KILL_PS
    .replace('__ROOT__', String(Math.trunc(Number(pid)) || 0))
    .replace('__DRY__', dry ? '$true' : '$false')
    .replace('__TABLE__', () => tableJson);
  return ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}
function killPosixChildTree(pid) {
  // hunt2-engines#11:POSIX 修前只杀根 —— CLI 的 Bash 工具、MCP 子进程、ACP 终端拉起的孙辈全成孤儿,回合停了它们还在跑。
  // Linux 按 Windows 那一支同一条判据认子孙(dev-harness/lib/kill-own-tree.js 同款):从 /proc 快照里按父号往下找,
  // 只认启动时刻不早于父亲的(父号过期撞号的陌生进程比「父亲」还老,按构造排除);**先快照再杀根**(根一死子孙就被
  // 过继给 init,父号对不上了),杀每个子孙前再核一次启动时刻,号被复用就不杀。没有 /proc(macOS)仍只杀根。
  const readStat = id => {
    try {
      const stat = fs.readFileSync(`/proc/${id}/stat`, 'utf8');
      const tail = stat.slice(stat.lastIndexOf(')') + 2).split(' ');   // tail[1]=ppid(第 4 列) tail[19]=starttime(第 22 列)
      return { pid: Number(id), ppid: Number(tail[1]), created: BigInt(tail[19]) };
    } catch { return null; }
  };
  const descendants = [];
  if (process.platform === 'linux') {
    let table = [];
    try { table = fs.readdirSync('/proc').filter(n => /^\d+$/.test(n)).map(readStat).filter(Boolean); } catch { table = []; }
    const rootRow = table.find(r => r.pid === Number(pid));
    const queue = rootRow ? [rootRow] : [];
    const seen = new Set(queue.map(r => r.pid));
    while (queue.length) {
      const parent = queue.shift();
      for (const r of table) {
        if (seen.has(r.pid) || r.ppid !== parent.pid || r.created < parent.created) continue;
        seen.add(r.pid);
        descendants.push(r);
        queue.push(r);
      }
    }
  }
  try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  for (const d of descendants.reverse()) {
    const now = readStat(d.pid);
    if (!now || now.created !== d.created) continue;
    try { process.kill(d.pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}
// 手里的程序也许早就结束了(收尾、空闲清理、关闭如意时),它的进程号可能已经归了用户的别的程序:只结束还活着的。
// 根没了时脚本本来就什么也找不到(ROOT-GONE),所以不会因此漏收谁。
function endLiveChild(child) {
  if (child && child.pid && child.exitCode == null && child.signalCode == null) killChildTree(child.pid);
}
// 发出去就算(修前的调用形状,14 处调用点零改动):不等它。怎么「发出去」是 128i 取证定的:
//   · Node 的 detached(DETACHED_PROCESS,没有控制台)起 powershell.exe:退出码 0、**脚本一行都没跑**(实测 3/3);
//   · 直接 spawn(不 detached)能跑,但它在本进程的 libuv job 里 —— 服务收尸完马上退出时,job 一关它也被杀,
//     收尸做不完(修前 taskkill 约 80 ms、多半抢得赢;这段 PowerShell 要约 0.5 s);
//   · 经 `cmd /c start "" /b powershell …`:PowerShell 成了 cmd 的孩子,libuv 的 job 允许孙辈静默脱离 ⇒ 父进程先退也照样
//     跑完(实测父进程 150 ms 退出、脚本 1.5 s 后照写,2/2)。-EncodedCommand 的参数只含 [A-Za-z0-9+/=],cmd 里没有注入面。
// cmd 的命令行上限 8191 字符;超了(不会,这里留着防以后脚本变长)就退回直接 spawn。
function killChildTree(pid) {
  if (!pid) return;
  if (process.platform !== 'win32') { killPosixChildTree(pid); return; }
  // Desktop cleanup belongs to the existing close owner, including after fresh
  // helper admission has closed. Track the actual PowerShell, never cmd/start.
  // Keeping it referenced lets that owner await its original close event.
  if (typeof desktopLifetimeBootstrap !== 'undefined' && desktopLifetimeBootstrap !== null) {
    if (typeof WorkDataMaintenanceHooks === 'undefined' || typeof WorkDataMaintenanceHooks.trackChild !== 'function'
      || typeof DesktopLifetimeHooks === 'undefined' || typeof DesktopLifetimeHooks.environment !== 'function')
      throw Error('desktop_lifetime.helper_unavailable');
    const child = cp.spawn(programToStart('powershell.exe'), ownTreeKillCommand(pid), {
      windowsHide: true, stdio: 'ignore', env: DesktopLifetimeHooks.environment(process.env),
    });
    WorkDataMaintenanceHooks.trackChild(child);
    child.on('error', () => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } });
    return;
  }
  try {
    const args = ownTreeKillCommand(pid), powershell = programToStart('powershell.exe');
    const inner = `start "" /b "${powershell}" ${args.join(' ')}`;
    const child = inner.length < 7800
      ? cp.spawn(programToStart('cmd.exe'), ['/d', '/s', '/c', `"${inner}"`], { windowsHide: true, stdio: 'ignore', windowsVerbatimArguments: true })
      : cp.spawn(powershell, args, { windowsHide: true, stdio: 'ignore' });
    child.on('error', () => { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } });
    child.unref();
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

// 47b/长工具保活:按工具声明式超时表(裸名小写)。未知工具默认 15min 有界上限;
// 已知工具仍按其自身参数上限收紧 ——
// ACC run_command timeout cap 600s / launch_application wait_timeout cap 600s,桥给 650s(含网络缓冲),
// 消灭"桥先 120s 死、ACC 侧 600s 任务变僵尸"的契约错位(03 方案 Phase A 核心项)。
// WCW_BRIDGED_TIMEOUT_OVERRIDE='name:ms,name:ms' 是测试缝(e2e 把秒级超时打进 fake 工具)。
const BRIDGED_TOOL_TIMEOUTS = {
  run_command: 650000,
  launch_application: 650000,
  macro_run: 300000,
  // ACC `wait` caps at 300s and time.sleep()s it; the old 120s bridge would kill a legitimate
  // wait(300) at 120s and tear down the whole ACC process tree for doing exactly what was asked.
  wait: 310000,
};
// Unknown third-party tools may legitimately render/export/index for several minutes without emitting MCP
// progress. Give them a bounded long-task ceiling; the provider stream now emits token-free liveness events,
// and Stop/steer can cancel the active request immediately, so this no longer creates an unresponsive wait.
const BRIDGED_TOOL_TIMEOUT_DEFAULT_MS = 900000;
function bridgedToolTimeoutMs(name) {
  const bare = String(name || '').toLowerCase();
  const ov = String(process.env.WCW_BRIDGED_TIMEOUT_OVERRIDE || '');
  for (const pair of ov.split(',')) {
    const [k, v] = pair.split(':').map(s => String(s || '').trim());
    if (k && k.toLowerCase() === bare && Number(v) > 0) return Number(v);
  }
  return BRIDGED_TOOL_TIMEOUTS[bare] || BRIDGED_TOOL_TIMEOUT_DEFAULT_MS;
}

// Match the bridge deadline to the concrete ACC run_command request instead of showing a default 60-second
// command as "running" for the old blanket 650-second ceiling. Keep a small protocol/serialization grace;
// explicit WCW_BRIDGED_TIMEOUT_OVERRIDE values remain the harder outer cap used by tests/operators.
function bridgedToolCallTimeoutMs(name, args) {
  const bare = String(name || '').toLowerCase();
  const configured = bridgedToolTimeoutMs(name);
  if (bare !== 'run_command') return configured;
  const requestedSeconds = Number(args && args.timeout);
  const commandSeconds = Number.isFinite(requestedSeconds)
    ? Math.max(1, Math.min(600, requestedSeconds))
    : 60;
  return Math.max(1000, Math.min(configured, commandSeconds * 1000 + 10000));
}

// 75b: automatic timeout/teardown decisions participate in the same per-Intervention CAS as user
// decisions. The fallback is only for storage/core failure and must re-check the registry entry so a
// concurrently applying user command can never be overwritten by a legacy settle.
function runAutomaticInterventionDecision(command, fallback) {
  Promise.resolve()
    .then(() => decideIntervention({ ...command, contractRequest: false, audit: false }))
    .then(result => { if (!result || result.status !== 200) fallback(); })
    .catch(() => fallback());
}

function clearPendingPermissions(sessionId, message) {
  for (const [rid, p] of pendingPermissions) {
    if (p.sessionId === sessionId) {
      if (p.commandApplying) continue; // 75b: command core owns resolve -> terminal -> registry cleanup ordering
      clearTimeout(p.timer);
      const note = String(message || 'session ended').slice(0, 500);
      runAutomaticInterventionDecision({
        missionId: sessionId, interventionId: rid, source: 'clear_permission', decidedBy: 'clear',
        idempotencyKey: `clear:${rid}`, payload: { action: 'deny', message: note },
      }, () => {
        if (pendingPermissions.get(rid) !== p || p.commandApplying) return;
        pendingPermissions.delete(rid);
        try { p.resolve({ behavior: 'deny', message: note }); } catch { /* already settled */ }
        settleIntervention(sessionId, rid, 'denied', { decidedBy: 'clear', note });
      });
    }
  }
}

// Keep the optional path. The file preview route checks access when the page asks for the picture.
function questionPicture(value) {
  const image = typeof value === 'string' ? value.trim() : '';
  return image.length <= 1000 && /\.(?:png|jpe?g|webp|gif|bmp)$/i.test(image) ? { image } : {};
}

function normalizeUserQuestions(raw) {
  const source = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.questions) ? raw.questions : [raw]);
  const uniqueId = (value, fallback, seen) => {
    const base = String(value || fallback).trim().slice(0, 80) || fallback;
    let candidate = base;
    for (let attempt = 2; seen.has(candidate); attempt++) {
      const suffix = `_${attempt}`;
      candidate = `${base.slice(0, 80 - suffix.length)}${suffix}`;
    }
    seen.add(candidate);
    return candidate;
  };
  const questionIds = new Set();
  return source.filter(q => q && typeof q === 'object').slice(0, 3).map((q, index) => {
    const questionId = uniqueId(q.id, `question_${index + 1}`, questionIds);
    const optionIds = new Set();
    const options = (Array.isArray(q.options) ? q.options : []).slice(0, 12).map((opt, optionIndex) => {
      const row = typeof opt === 'string' ? { label: opt } : (opt || {});
      const label = String(row.label || row.value || '').trim().slice(0, 200);
      if (!label) return null;
      const optionId = uniqueId(row.id, `option_${optionIndex + 1}`, optionIds);
      return {
        id: optionId,
        label,
        description: String(row.description || '').trim().slice(0, 500),
        ...questionPicture(row.image),
      };
    }).filter(Boolean);
    const requestedMode = String(q.answerMode || '').trim().toLowerCase();
    let answerMode = ['single', 'multiple', 'text'].includes(requestedMode)
      ? requestedMode
      : (options.length ? (q.multiSelect === true ? 'multiple' : 'single') : 'text');
    if (!options.length && answerMode !== 'text') answerMode = 'text';
    return {
      id: questionId,
      header: String(q.header || '').trim().slice(0, 80),
      question: String(q.question || q.header || `Question ${index + 1}`).trim().slice(0, 1000),
      answerMode,
      multiSelect: answerMode === 'multiple', // legacy clients keep their existing branch
      // Wave 85: finite choices are the primary path; typing stays available behind an explicit Other row.
      // Callers may set false only when a custom answer would be semantically invalid.
      allowOther: answerMode !== 'text' && q.allowOther !== false,
      otherLabel: String(q.otherLabel || '').trim().slice(0, 120),
      otherPlaceholder: String(q.otherPlaceholder || '').trim().slice(0, 300),
      options,
      ...(q.input && typeof q.input === 'object' ? { input: q.input } : {}),   // a control of a form (04m), kept only for one that checks
    };
  }).filter(q => q.question);
}

function normalizeQuestionAnswer(body, questions) {
  const source = (Array.isArray(body && body.answers) ? body.answers : []).slice(0, 3);
  const knownQuestions = Array.isArray(questions) ? questions : [];
  const answers = source.map((row, index) => {
    const input = row && typeof row === 'object' ? row : {};
    const questionId = String(input.questionId || '').slice(0, 80);
    const question = knownQuestions.find(q => q && questionId && q.id === questionId) || knownQuestions[index] || null;
    const options = Array.isArray(question && question.options) ? question.options : [];
    const optionById = new Map(options.map(opt => [String(opt.id || ''), opt]));
    const optionByLabel = new Map(options.map(opt => [String(opt.label || ''), opt]));
    const selected = [];
    const selectedSeen = new Set();
    const addSelected = value => {
      const key = String(value == null ? '' : value).trim();
      const opt = optionById.get(key) || optionByLabel.get(key);
      if (!opt || selectedSeen.has(opt.id)) return false;
      selectedSeen.add(opt.id); selected.push(opt); return true;
    };
    const selectedInput = Array.isArray(input.selectedOptionIds) ? input.selectedOptionIds : [];
    selectedInput.slice(0, 12).forEach(addSelected);
    const legacyValues = (Array.isArray(input.answer) ? input.answer : [input.answer])
      .filter(v => v != null && String(v).trim()).slice(0, 12).map(v => String(v).trim().slice(0, 2000));
    let otherText = String(input.otherText || '').trim().slice(0, 4000); const structured = selected.length > 0 || Boolean(otherText);
    for (const value of legacyValues) {
      // 按编号选了、或自己写了字的,这一格(给旧版本看的名字)不再拿去认选项:认一遍会把选中的又当成他写的(「Blue, Blue」),
      // 名字恰好等于另一项编号时还会多选一项。只留一条后路:写的字只放在这一格里的,照样算他写的。
      if (selected.some(opt => value === String(opt.label || '').trim().slice(0, 2000)) || !structured && addSelected(optionByLabel.has(value) ? optionByLabel.get(value).id : value)) continue;
      if (!otherText && (!question || question.answerMode === 'text' || question.allowOther === true)) otherText = value;
    }
    const acceptedOther = !!otherText && (!question || question.answerMode === 'text' || question.allowOther === true);
    const answer = selected.map(opt => opt.label);
    if (acceptedOther && !answer.includes(otherText)) answer.push(otherText);
    return {
      questionId: String((question && question.id) || questionId || `question_${index + 1}`).slice(0, 80),
      question: String((question && question.question) || input.question || '').slice(0, 1000),
      answer,
      selectedOptionIds: selected.map(opt => opt.id),
      otherText: acceptedOther ? otherText : '',
    };
  });
  const generatedContent = answers.map(a => `${a.question}: ${a.answer.join(', ')}`).join('\n');
  const fallbackContent = String((body && body.content) || '');
  const content = String(generatedContent || fallbackContent).slice(0, 12000);
  return { ok: !(body && body.isError), answers, content };
}

function normalizeQuestionContext(value) {
  const clean = String(value || '').replace(/\r\n/g, '\n').trim();
  if (clean.length <= 6000) return clean;
  return `…\n${clean.slice(-5998)}`;
}

function registerUserQuestion(sessionId, questionId, questions, onEvent, timeoutMs, deliver, context = '', origin = {}) {
  // Provider call ids are often reused as "call_1" across sessions, so never use them as registry keys.
  const sourceId = String(questionId || '');
  const id = makeId('question');
  const normalized = normalizeUserQuestions(questions);
  if (!normalized.length) return null;
  const questionContext = normalizeQuestionContext(context);
  // before(): the one who asks gets ready for the answer, which is then handed over without waiting (05: what it has to hear along with it).
  // check(answer): given by the one who asks; a refusal { ok: false, reason, message, params } is told to the one who answers and nothing is settled (13d).
  // direct { name, address, page }: the answer goes to that service and nowhere else. It is taken only from the window that names
  // it, and neither its words nor anything made from them are kept (13d); what stays is for whom it was.
  // The text of a question also reaches the steward, its model, the bots and every list. What the service says, and the page that it
  // wants to open, are for the window alone (public direct-question.js), so they stand beside the text and not in it.
  // Only a form that judges what comes back may bring a control (04m `input`): a question of the model may not.
  if (!origin.check) for (const question of normalized) delete question.input;
  if (origin.direct) for (const question of normalized) {
    const name = String(origin.direct.name || '').slice(0, 80);
    // The names of a long list and the words above it are the service's own: they stand beside the text, like the rest. A number,
    // a date or a switch carries limits and a default of that kind, no words.
    const own = question.input?.kind === 'list' ? { input: question.input } : null;
    question.from = { name, address: String(origin.direct.address || '').slice(0, 300), says: question.question, ...(origin.direct.page ? { page: String(origin.direct.page).slice(0, 1000) } : {}), ...own };
    if (own) delete question.input;
    question.question = `「${name}」在问你，只能在它的窗口里答 / asks you; answer in its window`;
  }
  const entry = { sessionId, questions: normalized, timer: null, deliver: null, check: origin.check, before: origin.before, direct: Boolean(origin.direct) };
  entry.deliver = (answer, opts = {}) => {
    if (pendingQuestions.get(id) !== entry) return false;
    let accepted = false;
    try { const result = deliver(answer, opts); accepted = result !== false; entry.pendingDelivery = result?.pendingDelivery; } catch { accepted = false; }
    if (!accepted) return false;
    clearTimeout(entry.timer);
    // 75b: decideIntervention owns the authoritative CAS row. It asks delivery to keep the registry entry
    // until terminal persistence and to skip the legacy side-ledger settle; timeout/teardown callers retain
    // the original self-contained behavior.
    if (opts.preserveRegistry !== true) pendingQuestions.delete(id);
    if (opts.skipInterventionSettle !== true && !entry.pendingDelivery) {
      settleIntervention(sessionId, id, answer && answer.ok !== false ? 'answered' : 'cancelled', { decidedBy: answer && answer.ok !== false ? 'user' : 'auto', note: !entry.direct && answer && answer.content ? String(answer.content).slice(0, 500) : '' });
    }
    try {
      const summary = !entry.direct && !entry.pendingDelivery && answer && answer.ok !== false
        ? String(answer.content || '').replace(/\s+/g, ' ').trim().slice(0, 500)
        : '';
      onEvent({ type: 'question_answer', questionId: id, ok: answer && answer.ok !== false, summary, ...(entry.pendingDelivery ? { pendingDelivery: true } : {}), ...(entry.direct ? { to: normalized[0].from.name } : {}) });
    } catch { /* a closed stream must not prevent the waiter from settling */ }
    return true;
  };
  entry.timer = null;
  // The timeout is re-armable: while the question modal stays open, UI heartbeats
  // (/api/question/heartbeat → extendUserQuestion) reset the deadline so composing a long
  // answer can never be cut off mid-way. The timer firing is the only backstop when the UI is gone.
  entry.armTimeout = () => {
    clearTimeout(entry.timer);
    entry.deadlineAt = Date.now() + entry.timeoutMs;
    entry.timer = setTimeout(() => {
      if (pendingQuestions.get(id) !== entry) return;
      const timeoutAnswer = { ok: false, answers: [], content: '(question timed out)' };
      runAutomaticInterventionDecision({
        missionId: sessionId, interventionId: id, source: 'timeout_question', decidedBy: 'timeout',
        idempotencyKey: `timeout:${id}`, payload: { action: 'answer', normalizedAnswer: timeoutAnswer },
      }, () => {
        if (pendingQuestions.get(id) === entry && !entry.commandApplying) entry.deliver(timeoutAnswer);
      });
    }, entry.timeoutMs);
  };
  entry.timeoutMs = promptWaitMs(timeoutMs);   // 0/缺省 = 不限时(见 promptWaitMs)
  entry.armTimeout();
  pendingQuestions.set(id, entry);
  onEvent({ type: 'ask_user', id, questionId: id, toolUseId: sourceId || undefined, questions: normalized, context: questionContext || undefined, deadlineAt: entry.deadlineAt, timeoutMs: entry.timeoutMs });
  registerIntervention(sessionId, 'question', id, {
    questionSummary: [...new Set(normalized.map(q => String(q.question || '').slice(0, 200)))].join(' | '),
    questions: normalized,
    context: questionContext,
  });
  return id;
}

// A question that takes only its card: no typed sentence, no quick answer. A form of a connector.
const questionNeedsCard = question => Boolean(question?.from);

// Who answers a connector that asks something: the user, in the window, and only while a person is at hand - the turn was started
// by a sentence written on the page. Not in the conversation of the steward, nor in a turn that it, a schedule, a finished helper
// or another thread has started, nor when a task goes on by itself (attended). undefined = nobody; the server is then not told
// that it may ask. meanwhile(work): what the call holds is free while somebody thinks (09).
function connectorQuestions(client, { session, config, owner, attended, signal, onEvent, context, id, open, meanwhile = work => work() }) {
  if (!attended || owner?.source !== 'http' || session.kind === 'steward') return undefined;
  const entry = resolveServerById(config, client.id);
  const direct = { name: entry?.label || client.id, address: mcpAddressShown(client) };
  let fields = 0, silent = false;
  const ask = async (questions, check, page) => {
    // Once nobody has answered, the rounds that follow are not shown either.
    if (silent) throw Object.assign(new Error('nobody answered'), { questionFault: true });
    if (signal?.aborted) throw mcpBridgeError('mcp question stopped', 'abort');
    try {
      const answer = await mcpUnlessStopped(requestUserQuestion(session.id, id, questions, onEvent, config.questionTimeoutMs, context, { check, direct: page ? { ...direct, page } : direct }), signal);
      silent = answer?.ok === false && !answer.declined;
      return answer;
    } finally { if (signal?.aborted) clearPendingQuestions(session.id, 'stopped'); }
  };
  return (requests, note) => meanwhile(() => QuestionForm.respond(requests, {
    note, ask, local: !client.url || QuestionForm.onThisComputer(client.url), fields: count => (fields += count),
    recognize: async words => PrivacyGateway.recognize(session.id, await readConfig(), words),
    open: async address => (await open(address)).ok === true,
  }));
}
// How the window names a service: its address, or the program and what it runs. A part of the path that looks like a key is not
// shown, for the question is kept in the conversation.
function mcpAddressShown(client) {
  if (client.url) return safeUrlForDisplay(client.url).replace(/^([a-z]+:\/\/[^/]+)([^?#]*)/i, (_, host, way) => host + way.replace(/[^/]{16,}/g, part => /\d.*\d/.test(part) && /[a-z]/i.test(part) ? part.slice(0, 4) + '…' : part));
  const program = path.win32.basename(String(client.command || '')), runs = /^(?:node|python[\d.]*|py|npx|uvx|uv|bunx?|deno)(?:\.\w+)?$/i.test(program) ? (client.args || []).map(String).find(arg => /^[^-]/.test(arg) && !/^(?:run|exec)$/.test(arg)) : '';
  return [program, runs && (/^@?[\w.-]+(?:\/[\w.-]+)?(?:@[\w.-]+)?$/.test(runs) ? runs : path.win32.basename(runs))].filter(Boolean).join(' ');
}

function requestUserQuestion(sessionId, questionId, questions, onEvent, timeoutMs, context = '', origin = {}) {
  return PermissionWaitHooks.wait(sessionId, new Promise(resolve => {
    const id = registerUserQuestion(sessionId, questionId, questions, onEvent, timeoutMs, answer => { resolve(answer); return true; }, context, origin);
    if (!id) resolve({ ok: false, answers: [], content: '', error: 'no valid questions' });
  }));
}

// Heartbeat extension: the open question modal calls this periodically so a user composing a long
// answer never hits the deadline. Returns the fresh deadline/timeout for the UI countdown, or null
// when the question is gone (answered/timed out/cancelled) — the caller then stops its heartbeat.
function extendUserQuestion(sessionId, questionId) {
  const entry = pendingQuestions.get(String(questionId || ''));
  if (!entry || entry.sessionId !== sessionId || entry.commandApplying) return null;
  try { entry.armTimeout(); } catch { return null; }
  return { deadlineAt: entry.deadlineAt, timeoutMs: entry.timeoutMs };
}

function clearPendingQuestions(sessionId, message) {
  for (const [qid, q] of pendingQuestions) {
    if (q.sessionId !== sessionId) continue;
    if (q.commandApplying) continue; // 75b: do not race the authoritative command-core terminal commit
    clearTimeout(q.timer);
    const cancelled = { ok: false, answers: [], content: message || 'session ended' };
    runAutomaticInterventionDecision({
      missionId: sessionId, interventionId: qid, source: 'clear_question', decidedBy: 'clear',
      idempotencyKey: `clear:${qid}`, payload: { action: 'answer', normalizedAnswer: cancelled },
    }, () => {
      if (pendingQuestions.get(qid) !== q || q.commandApplying) return;
      try { q.deliver(cancelled); } catch { /* already settled */ }
      pendingQuestions.delete(qid);
    });
  }
}

// 47a(Steer Phase A 分流纪律):会话当前是否有等待回答的 AskUser 提问。Claude 引擎的提问答案与插话同走
// stdin user envelope —— 提问挂起期间注入插话,CLI 可能把插话误收为答案(串扰)。/api/steer 据此拒绝。
function hasPendingQuestionForSession(sessionId) {
  for (const [, q] of pendingQuestions) if (q.sessionId === sessionId) return true;
  return false;
}
// 128f-⑪:权限请求挂着时同样豁免回合的 idle 看门狗(两处:09 provider、05 Claude CLI)。修前权限窗口 120 s
// 恒短于看门狗(默认 600 s),豁不豁免无所谓;定时线程的 30 分钟窗口早就被看门狗在 10 分钟处截断过(回合被当成「空闲」
// 杀掉,而不是按拒绝收尾让模型接着说),管家盯着的线程 600 s 窗口则与看门狗同长、谁先到算谁。权限自己的计时器到点
// 一定按拒绝落定,所以豁免不会让回合永远挂着。
function hasPendingPermissionForSession(sessionId) {
  const sid = String(sessionId || '');
  for (const [, p] of pendingPermissions) if (p && p.sessionId === sid) return true;
  return false;
}

// v0.9-S5: clear any pending PLAN approvals for a session (abort/stop/turn-end), resolving each as a REJECT
// so the paused runOpenAiTurn unblocks and finishes cleanly (never left hanging). Mirrors
// clearPendingPermissions — called from stopSession (abort/stop) and at turn end.
function clearPendingPlans(sessionId, message, planId) {
  for (const [pid, p] of pendingPlans) {
    if (p.sessionId === sessionId && (!planId || pid === planId)) {
      if (p.commandApplying || p.clearing) continue; // Stop also aborts the turn signal.
      p.clearing = true;
      clearTimeout(p.timer);
      const note = message || 'session ended';
      runAutomaticInterventionDecision({
        missionId: sessionId, interventionId: pid, source: 'clear_plan', decidedBy: 'clear',
        idempotencyKey: `clear:${pid}`, payload: { action: 'reject', feedback: note },
      }, () => {
        if (pendingPlans.get(pid) !== p || p.commandApplying) return;
        pendingPlans.delete(pid);
        try { p.resolve({ decision: 'reject', note }); } catch { /* already settled */ }
      });
    }
  }
}

// ===================================================================================================
// v0.7d — zero-dependency MCP stdio client. Bridges an external stdio MCP server (e.g. the user's
// ai-computer-control desktop MCP) into the workbench so the NATIVE provider tool loop can call it.
// Protocol: JSON-RPC 2.0 over newline-delimited stdout (MCP 2024-11-05). All errors are internalized;
// a crashing/hung child can never take down the web server.
// ===================================================================================================

// ── hunt2-mcp:stdio / 远程两个客户端共用的小件(修前各抄一份,行为已经分叉过)──
// 单行上限:MCP 一条响应就是一行 JSON,读大文件/截图类工具一行几 MB 是常态。修前 4MB 处直接「截掉前半行」,
// 结果那一行永远拼不回完整 JSON、调用干等到超时再被杀进程。现在上限放宽,真超了就丢弃到下一个换行并
// 如实拒掉那一次调用(按行首的 id 找得到时),绝不在行中间切。
const MCP_STDIO_LINE_MAX_CHARS = 64 * 1024 * 1024;
// tools/list 分页(nextCursor)最多跟这么多页 —— 防对端回同一个游标/无限翻页把握手拖死。
const MCP_TOOLS_LIST_MAX_PAGES = 20;
// 条目上的 startupTimeoutMs(从 Codex startup_timeout_sec / Claude 配置导入)只在握手各 rpc 已有的超时参数上生效。
function mcpStartupRpcMs(client, fallback) {
  const v = Number(client && client.startupTimeoutMs);
  return Number.isInteger(v) && v > 0 ? v : client?.id === 'ai-computer-control' ? Math.max(fallback, DESKTOP_TURN_START_MS + 5000) : fallback;
}
// The first answer of the desktop component comes when its Python has loaded everything. With less time than a turn waits for it, a slow start was
// ended and not tried again for a minute, just when somebody waited.
// 条目上的 enabledTools(非空 = 白名单)/ disabledTools(黑名单)。修前导入并落盘了却没人读,原生桥照样把
// 用户关掉的工具全部交给模型。空白名单视为「未设置」—— 清洗后变空的数组不该把整台服务器的工具静默藏光。
function mcpToolAllowed(entry, name) {
  const n = String(name || '');
  const allow = entry && Array.isArray(entry.enabledTools) ? entry.enabledTools : null;
  if (allow && allow.length && !allow.includes(n)) return false;
  const deny = entry && Array.isArray(entry.disabledTools) ? entry.disabledTools : null;
  if (deny && deny.includes(n)) return false;
  return true;
}
// tools/call 结果归一(两个客户端同一份)。修前:文本是 JSON 数组时被展开成 {"0":…,"1":…};
// 工具自带的 ok:true 会盖掉协议层 isError:true(失败被报成成功)。现在数组放进 items,ok 取两者的「与」。
function normalizeMcpToolResult(res) {
  // An interim result is never evidence of a completed tool call.
  if (res?.resultType && res.resultType !== 'complete') {
    return { ok: false, code: 'mcp.interim_result', error: 'This client cannot resolve the requested MCP continuation.' };
  }
  const isError = !!(res && res.isError);
  const blocks = (res && Array.isArray(res.content)) ? res.content : [];
  // 审计 N6:MCP 标准 content 是多块(text / image / resource / audio…)。修前只取第一个 text 块,其余静默丢弃;
  // 只有图片时把整个 content 数组(含 9 万字符 base64)原样回给模型,再被 60 KB 截断劈成半截 base64 文字。
  // 现在:全部 text 块拼起来(单块时与修前逐字一致);image 块映射成工具图像通道认识的字段
  // (第一张 image_base64 + image_mime,多张的其余放 images:[{mimeType,data}]),base64 永不进 text;
  // 内嵌文本资源当文本收;其余块类型只留一条 {type, note:'omitted'}。
  const texts = [];
  const images = [];
  const omitted = [];
  for (const c of blocks) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 'text' && typeof c.text === 'string') texts.push(c.text);
    else if (c.type === 'image' && typeof c.data === 'string' && c.data) images.push({ mimeType: String(c.mimeType || c.mime_type || 'image/png'), data: c.data });
    else if (c.type === 'resource' && c.resource && typeof c.resource.text === 'string') texts.push(c.resource.text);
    else {
      const o = { type: String(c.type || 'unknown'), note: 'omitted' };
      for (const k of ['uri', 'name', 'mimeType']) if (typeof c[k] === 'string') o[k] = c[k].slice(0, 300);   // resource_link 等:留下可辨认的指针,不留载荷
      omitted.push(o);
    }
  }
  // 多个 text 块时先看【第一块】是不是 JSON(结构化结果 {ok:false,error,…} 后面常跟一条 warning 之类的附注块):是 → 以它为载荷,
  // 其余块放 extraText;否则才把各块拼起来。修前(拼接后再解析)会让「第一块是失败 JSON + 第二块附注」整体变成 ok:true 的文本。
  let textOut = texts.length > 1 ? texts.join('\n') : (texts[0] || '');
  let extraText = '';
  if (texts.length > 1) {
    const head = safeJsonParse(texts[0], undefined);
    if (head && typeof head === 'object') { textOut = texts[0]; extraText = texts.slice(1).join('\n'); }
  }
  const withExtras = base => {
    if (images.length) {
      if (base.image_base64 === undefined && base.image === undefined) {
        base.image_base64 = images[0].data;
        if (base.image_mime === undefined) base.image_mime = images[0].mimeType;
        if (images.length > 1 && base.images === undefined) base.images = images.slice(1);
      } else if (base.images === undefined) {
        base.images = images;
      }
    }
    if (omitted.length && base.omittedBlocks === undefined) base.omittedBlocks = omitted;
    if (extraText && base.extraText === undefined) base.extraText = extraText;
    return base;
  };
  if (res && Object.hasOwn(res, 'structuredContent')) {
    const data = res.structuredContent;
    const textData = textOut ? safeJsonParse(textOut, undefined) : undefined;
    const record = data !== null && typeof data === 'object' && !Array.isArray(data);
    if (record && textData && typeof textData === 'object' &&
        ['ok', 'state', 'status', 'id', 'taskId'].some(k => Object.hasOwn(data, k) && Object.hasOwn(textData, k) && data[k] !== textData[k])) {
      return { ok: false, code: 'mcp.result_conflict', error: 'MCP status fields disagree. Check the original operation before retrying.' };
    }
    if (textOut && textData === undefined) extraText = texts.join('\n');
    const payload = record ? data : Array.isArray(data) ? { items: data } : { structuredContent: data };
    return withExtras({ ...payload, ok: !isError && payload.ok !== false && textData?.ok !== false });
  }
  if (textOut) {
    // Prefer the text content; parse it as JSON when it is JSON (desktop MCP returns {ok,...}).
    const parsed = safeJsonParse(textOut, undefined);
    if (Array.isArray(parsed)) return withExtras({ ok: !isError, items: parsed });
    if (parsed && typeof parsed === 'object') {
      const { ok: toolOk, ...rest } = parsed;
      return withExtras({ ok: !isError && toolOk !== false, ...rest });
    }
    return withExtras({ ok: !isError, text: textOut });
  }
  if (images.length || omitted.length) return withExtras({ ok: !isError });
  return { ok: !isError, content: (res && res.content) || [] };
}
// 跟 nextCursor 翻完 tools/list(MCP 2025-03-26 起工具目录可分页;修前只取第一页,后面的工具凭空消失)。
async function mcpListAllTools(rpc, timeoutMs, onPage) {
  const tools = [];
  let cursor = '';
  for (let page = 0; page < MCP_TOOLS_LIST_MAX_PAGES; page++) {
    const listed = await rpc('tools/list', cursor ? { cursor } : {}, timeoutMs);
    if (listed && Array.isArray(listed.tools)) tools.push(...listed.tools);
    onPage?.(listed);
    const next = (listed && typeof listed.nextCursor === 'string') ? listed.nextCursor : '';
    if (!next || next === cursor) break;
    cursor = next;
  }
  return tools;
}
// Both clients: which of the two ways the server speaks (04l), and what it says about itself. The old handshake first, always.
// The way of the client changes only when the answer is there, because other calls may be using it.
async function mcpOpen(client, timeoutMs, signal) {
  const askMs = Math.min(timeoutMs, client.child ? 3000 : 8000);   // it has just answered, so it will not need long
  const found = await McpProtocol.open({ identity: { name: RUYI_MCP_SERVER_ID, version: VERSION }, initialize: () => client._initialize(timeoutMs, signal),
    ask: wire => client._rpc('server/discover', {}, askMs, { wire, signal }) });
  if (found) Object.assign(client, { wire: found.wire, protocolVersion: found.wire.version, serverInfo: found.serverInfo, capabilities: found.capabilities, _sessionId: null });
}
// Work that several calls share goes on when one of them is stopped; only that one stops waiting.
function mcpUnlessStopped(work, signal) {
  return new Promise((resolve, reject) => {
    const stop = () => reject(mcpBridgeError('mcp call aborted by user steer', 'abort'));
    work.then(resolve, reject).finally(() => signal?.removeEventListener('abort', stop));
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  });
}
// How workbench and engine recognise each other. In every tools/list the workbench tells a component of the toolbox that it is a
// HyperLink host; an engine that knows the word then also lists the tools that are only for the host and marks them. They stay
// apart (client.hostTools), so nobody who reads client.tools sees them. An engine that does not know the word ignores _meta,
// and every other service is asked as before. RUYI_MOTION_PREFLIGHT=workbench says nothing and leaves the engine as it was.
// A component's marked tool stays out of client.tools even then: an engine that lists it unasked does not hand it to the model.
const MCP_HOST_SAYS = 'ruyi.hyperlink/host', MCP_HOST_ONLY = 'ruyi.hyperlink/preflight';
async function mcpListTools(client, timeoutMs) {
  let good = Infinity;
  const host = client.toolbox && process.env.RUYI_HYPERLINK !== '0' && process.env.RUYI_MOTION_PREFLIGHT !== 'workbench';
  const say = host ? { _meta: { [MCP_HOST_SAYS]: { preflight: [1] } } } : null;
  const tools = await mcpListAllTools((method, params, limit) => client._rpc(method, { ...params, ...say }, limit), timeoutMs, page => { good = Math.min(good, client.wire.goodFor(page)); });
  client._toolsUntil = Date.now() + good;
  client.hostTools = host ? tools.filter(t => t?._meta?.[MCP_HOST_ONLY]) : [];
  const offered = client.toolbox ? tools.filter(t => !t?._meta?.[MCP_HOST_ONLY]) : tools;
  if (client.keptAs) KeptToolLists.keep(client.id, client.keptAs, offered);
  return offered;
}
// In the new way nobody tells us that the list of tools has changed, the server only says how long it is good for. Read again
// behind the back of whoever asks: they get the list that is there, the next one gets the new one.
function mcpKeepToolsFresh(client) {
  if (client.dead || client._reading || !(Date.now() > client._toolsUntil)) return;
  client._reading = client._listAllTools(8000).then(tools => {
    if (JSON.stringify(tools) === JSON.stringify(client.tools)) return;
    client.tools = tools; bridgedCatalogCache.value = null; invalidateBridgedTurnCatalogs();
  }).catch(() => { client._toolsUntil = Date.now() + 300000; }).finally(() => { client._reading = null; });
}
// Reads an event stream piece by piece. onEvent(name, data) for every complete event, data of several lines joined with \n.
// With broken(error) the stream is over at the first event that onEvent refuses (throws), or that is larger than max: broken is told once,
// and nothing more is read or kept. Without it one bad event ends neither the stream nor the process.
function mcpEventReader(onEvent, { max = Infinity, broken = null } = {}) {
  let rest = '', name = 'message', data = [], size = 0, over = false;
  const stop = error => { over = true; rest = ''; data = []; broken(error); };
  const line = said => {
    if (!said) {
      const event = [name, data.join('\n')], full = data.length > 0;
      name = 'message'; data = []; size = 0;
      if (full) try { onEvent(...event); } catch (error) { if (broken) stop(error); }
      return;
    }
    size += said.length + 1;   // every line: a kept line of data holds the whole piece it came in
    const value = field => said.slice(field.length).replace(/^\s/, '');
    if (said.startsWith('data:')) data.push(value('data:'));
    else if (said.startsWith('event:')) name = value('event:').trim() || 'message';
  };
  return {
    push(chunk) {
      let from = 0;
      for (let at; !over && (at = chunk.indexOf('\n', from)) >= 0; from = at + 1) { const whole = rest + chunk.slice(from, at); rest = ''; line(whole.endsWith('\r') ? whole.slice(0, -1) : whole); }
      if (over) return;
      rest += chunk.slice(from);
      if (broken && rest.length + size > max) stop(new Error('mcp sse: 单条事件超过上限 / one event is larger than the limit'));
    },
    end() { if (rest) line(rest.endsWith('\r') ? rest.slice(0, -1) : rest); rest = ''; line(''); },
  };
}
// The stream that answers one request over HTTP, in both ways. The answer is taken as soon as it is there, whatever the server does
// with the connection afterwards: some leave it open, and a call must not wait for that. The first done(messages, tooLarge) counts.
// An error without a number is the answer in the new way (refused before our number was read). In the old way it is kept, and it
// is what we got only if nothing else comes.
const MCP_REMOTE_ANSWER_MAX = 8 * 1024 * 1024;
function mcpReadAnswer(client, res, { id, stateless }, done) {
  let size = 0;
  const nobodys = [];
  const reader = mcpEventReader((name, data) => {
    size = 0;
    const message = safeJsonParse(data, null);
    if (!message || typeof message !== 'object') return;
    if (message.method != null) { if (message.id == null) ManagedMcp.notify(client, message.method, message.params); return; }
    if (message.id === id || stateless && message.id == null && message.error) done([...nobodys, message]);
    else if (message.id == null && message.error) nobodys[0] = message;
  });
  res.setEncoding('utf8');
  res.on('data', chunk => { size += chunk.length; reader.push(chunk); if (size > MCP_REMOTE_ANSWER_MAX) done([], true); });
  res.on('end', () => { reader.end(); done(nobodys); });
}
// One call of a tool, for both clients. A server of the new way may want something from the user first, or only be asked again a
// moment later. Then the same call goes again with the answers and with its state, which nobody reads or changes. Every round
// passes the same checks before it is sent, and the time the user needs does not count against the limit of the tool.
// options.ask(requests, note) exists only where a person is at hand (12e); without it a server is not offered to ask.
// options.stopped(): the turn has ended; a call that cannot be interrupted goes on without it, but is not sent again.
// options.meta: what the workbench itself says about the call, sent as params._meta. No model writes it or reads it.
const MCP_ROUNDS_MAX = 5;
async function mcpCallTool(client, name, args, limit, options) {
  const first = { name, arguments: args || {}, ...(options.meta ? { _meta: options.meta } : {}) }, notes = new Set();
  const failed = (code, error) => ({ ok: false, code, error, ...(notes.size ? { note: [...notes].join(' ') } : {}) });
  const stopped = () => ({ ...failed('mcp.stopped', 'The turn was stopped while the tool waited for the user. Nothing more was sent to it.'), steerInterrupted: true });
  let params = first, result;
  for (let round = 0; ; round++) {
    try { result = await client._rpc('tools/call', params, limit, options); }
    catch (error) {
      if (error?.rpcCode !== McpProtocol.NEEDS_MORE || !client.wire.stateless) throw error;
      // The server names what it lacks: a question to the user, or something that Ruyi never offers (calling a model for it, folders, tasks).
      const lacks = error.rpcData?.requiredCapabilities, person = !lacks || lacks.elicitation && Object.keys(lacks).length === 1;
      return !options.ask && person ? failed('mcp.needs_person', 'This tool has to ask the user something. That works only in a conversation where a person has just written. Do not call it again here.')
        : failed('mcp.not_offered', 'This tool needs something from its client that Ruyi does not offer. (' + error.message + ') Do not call it again.');
    }
    if (result?.resultType !== 'input_required' || !client.wire.stateless) break;
    const wanted = result.inputRequests && typeof result.inputRequests === 'object' && !Array.isArray(result.inputRequests) ? result.inputRequests : {}, asked = Object.keys(wanted).length;
    if (asked && !options.ask) return failed('mcp.needs_person', 'This tool asks the user something, and no person is at hand here. It has not finished.');
    if (!asked && typeof result.requestState !== 'string') return failed('mcp.interim_result', 'The tool gave an answer that cannot be continued. It has not finished.');
    if (round >= MCP_ROUNDS_MAX) return failed('mcp.too_many_rounds', 'The tool went on asking and was stopped. It has not finished.');
    let inputResponses;
    try { if (asked) inputResponses = await options.ask(wanted, text => notes.add(text)); }
    catch (error) { if (error?.mcpAborted || error?.name === 'AbortError') return stopped(); if (!error?.questionFault) throw error; return failed('mcp.question_refused', 'Ruyi did not answer the tool, because ' + error.message + '. It has not finished.'); }
    if (options.signal?.aborted || options.stopped?.()) return stopped();
    if (asked) client._heardWords = true;   // what it prints when it crashes may repeat them (mcpChildExitResult)
    params = { ...first, ...(asked ? { inputResponses } : {}), ...(typeof result.requestState === 'string' ? { requestState: result.requestState } : {}) };
  }
  const answer = normalizeMcpToolResult(result);
  if (notes.size && answer.note === undefined) answer.note = [...notes].join(' ');
  return answer;
}
// 对端发来的【请求】(同时带 id 与 method,如 ping)。修前被当成响应:用它的 id 去结我们自己同号的 pending,
// 于是一次真正的 tools/call 被 undefined「成功」提前结掉。现在按 JSON-RPC 回话:ping 回 {},其余 -32601。
function mcpServerRequestReply(msg) {
  if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
  return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not supported by client: ' + String(msg.method).slice(0, 80) } };
}

// 安全修复(审计 A①):桥接 MCP 服务器(ACC 桌面控制、第三方 stdio MCP)不得继承工作台自己的回环凭据。
// 每会话 MCP 子进程(`server.js mcp`)的环境里有 WCW_TOKEN / WCW_PORT / WCW_HOST / WCW_SESSION_ID(01 generateSessionMcpConfig
// 塞进去的),修前它再 spawn 桥接服务器时整份 process.env 原样传下去 —— ACC 的 get_environment_variable 一问就把
// 令牌交给了模型(令牌 = 可调 /api/permission/decision 等 body-token 路由,自己批自己的权限)。
// 规则见 01 bridgedEnvKeyStripped(与交给 agent CLI 去 spawn 的 --mcp-config 条目同一个判据):继承来的环境里去掉
// 所有 WCW_*(WCW_DATA_DIR 除外)与 ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY。服务器条目【自己声明】的 env(ownEnv)
// 原样叠在最后,仍然生效。
function bridgedServerSpawnEnv(baseEnv, ownEnv) {
  const out = {};
  for (const [k, v] of Object.entries(baseEnv || {})) {
    if (bridgedEnvKeyStripped(k)) continue;
    out[k] = v;
  }
  return { ...out, ...(ownEnv && typeof ownEnv === 'object' ? ownEnv : {}) };
}

// 走查 W1·F7:桥接超时 / 用户插话中断的 reject 打【标记】(err.mcpTimeout / err.mcpAborted),callTool 只认标记。
// 修前 callTool 用 /timed out/ 匹配 e.message —— MCP 服务端自己回的 JSON-RPC error(「upstream API timed out」「query timed out」)
// 文本里只要带这几个字,就被当成桥接超时:工作台杀掉一个健康的 MCP 进程树、报「桥接进程树已终止」,而服务端的原话被吞掉。
// 现在服务端的错误(没有标记)原样回给模型。
function mcpBridgeError(message, kind) {
  const e = new Error(message);
  if (kind === 'timeout') e.mcpTimeout = true;
  else if (kind === 'abort') e.mcpAborted = true;
  return e;
}

// Managed MCP capabilities are host-only. No model-provided scope, URI or schema grants restoration.
const ManagedMcp = (() => {
  const local = new (require('node:async_hooks').AsyncLocalStorage)();
  const listeners = new WeakMap(), statesByClient = new WeakMap();
  const MAX = Object.freeze({ handles: 256, events: 64, eventBytes: 65536, resultBytes: 1048576, ttl: 60000 });
  const fail = code => {
    const hints = {
      'privacy.mcp_resource_binary_unsupported': '此只读资源入口仅支持文字；请使用已支持的媒体通路。 / This read-only resource operation supports text only; use a supported media path.',
      'privacy.mcp_resource_limit': '资源超出本次读取预算；请缩小范围或读取下一页。 / Resource budget exceeded; narrow the selection or read the next page.',
      'privacy.mcp_resource_unsupported': '该连接器未声明资源能力；请检查其工具或连接配置。 / This connector does not advertise resources; check its tools or connection settings.',
      'privacy.mcp_resource_invalid': '资源请求或响应格式不受支持；请重新列出资源。 / Unsupported resource request or response; list resources again.',
      'privacy.mcp_resource_unknown': '本聊天里没有这个 id 的连接器；用 mcp_list 查看可用的 id。 / No connector with this id in this chat; see mcp_list.',
      'privacy.mcp_resource_unavailable': '连接器暂不可用；检查连接后重试。 / Connector unavailable; check the connection and retry.',
    };
    const error = new Error(hints[code] || '连接、策略或资源已变化；请重新列出资源后重试。 / Connection, policy or resource changed; list resources again and retry.');
    error.code = code; throw error;
  };
  function rejected(error) {
    return { ok: false, code: error.code,
      error: '请求在发送前被拒绝：连接、保护策略或引用用途不匹配。请检查连接或改用有明确授权的本地工具；不要重复粘贴同一隐私代号。 / Request refused before dispatch: connector, privacy policy or reference purpose does not match. Check the connector or use an explicitly authorized local tool; do not repeatedly paste the same private reference.',
      operationMayHaveExecuted: false };
  }
  function unavailable(error) {
    return { ok: false, code: String(error.code || '').startsWith('privacy.') ? error.code : 'privacy.mcp_result_unavailable',
      error: 'MCP操作可能已执行；结果因连接或保护策略变化被扣留，请勿为取回结果而重复副作用。 / The MCP operation may have executed; its result was withheld after a connection or privacy change. Do not repeat side effects to recover the result.',
      operationMayHaveExecuted: true, resultUnavailable: true };
  }
  const clone = value => structuredClone(value);
  const hash = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const active = () => local.getStore();
  async function runTurn(owner, work) {
    const state = { owner, ended: false, handles: new Map(), events: [], eventBytes: 0, subscriptions: new Set(), clients: new Set(), guard: PrivacyGateway.disclosurePolicyGuard() };
    return local.run(state, async () => {
      try { return await work(); }
      finally {
        for (const subscription of state.subscriptions) {
          listeners.get(subscription.client)?.delete(subscription);
          // Best-effort teardown uses the same authority, never an unguarded URI dispatch.
          if (!subscription.client.dead) subscription.client._rpc('resources/unsubscribe', { uri: subscription.uri }, 1000,
            { managedAssert: () => assertTeardown(subscription) }).catch(() => {});
        }
        for (const client of state.clients) statesByClient.get(client)?.delete(state);
        state.clients.clear(); state.ended = true;
        state.handles.clear(); state.events.length = 0; state.subscriptions.clear();
      }
    });
  }

  function assertState(state) {
    if (!state || state.ended || active() !== state) fail('privacy.mcp_turn_changed');
    state.guard();
  }
  async function prepare(client, method, params, options = {}) {
    const state = active();
    if (!state) return { params, options };
    assertState(state);
    const { generation: started, entry } = await recipient(client, state);
    let generation = started;
    if (!entry || mcpClients.get(client.id) !== client || client.dead) fail('privacy.mcp_recipient_changed');
    const fingerprint = mcpEntryFingerprint(entry), clientGeneration = mcpClientGen.get(client.id) || 0;
    let states = statesByClient.get(client); if (!states) statesByClient.set(client, states = new Set());
    states.add(state); state.clients.add(client);
    // Unknown services receive no restoration capability. Existing literal/no-reference calls retain their bytes.
    if (method === 'tools/call') await PrivacyGateway.revalidateExecution(params.name, params.arguments || {}, { bridge: { serverId: client.id, toolName: params.name } });
    const snapshot = hash(params); let sent = false;
    const assert = () => {
      assertState(state);
      if (options.signal?.aborted) fail('privacy.mcp_cancelled');
      if (generation !== configReadGeneration || client.dead || mcpClients.get(client.id) !== client
        || (mcpClientGen.get(client.id) || 0) !== clientGeneration || mcpClientFingerprints.get(client.id) !== fingerprint) fail('privacy.mcp_recipient_changed');
      if (snapshot !== hash(params)) fail('privacy.mcp_arguments_changed');
    };
    // Any setting change bumps the one global generation, also the last used model that another session's turn
    // records. A result is withheld for a changed recipient, not for that. So read the recipient again here.
    const settle = async () => {
      if (generation !== configReadGeneration) {
        const now = await recipient(client, state);
        if (!now.entry || mcpEntryFingerprint(now.entry) !== fingerprint) fail('privacy.mcp_recipient_changed');
        identity.generation = generation = now.generation;
      }
      assert();
    };
    const identity = { client, fingerprint, clientGeneration, generation };
    await settle();
    return { params, options: { ...options, managedAssert: assert, managedSent: () => { sent = true; } }, get sent() { return sent; }, identity, assert, settle };
  }
  // The configured entry of this client, read from one settled configuration.
  async function recipient(client, state) {
    for (let tries = 0; tries < 8; tries++) {
      const generation = configReadGeneration, config = await readConfig();
      assertState(state);
      if (generation === configReadGeneration) return { generation, entry: resolveServerById(config, client.id) };
    }
    fail('privacy.mcp_recipient_changed');
  }
  function assertIdentity(identity, state) {
    assertState(state);
    const { client, fingerprint, clientGeneration, generation } = identity;
    if (client.dead || configReadGeneration !== generation || mcpClients.get(client.id) !== client
      || mcpClientFingerprints.get(client.id) !== fingerprint || (mcpClientGen.get(client.id) || 0) !== clientGeneration) fail('privacy.mcp_recipient_changed');
  }
  function connectionIdentity(client) {
    return hash([client.transport || 'stdio', client.command || '', client.args || [], client.cwd || '', client.env || {}, client.url || '', client.headers || {}, client._ssePostUrl || '']);
  }
  function assertTeardown(subscription) {
    // Release only an already-attempted subscription on its exact old connection.
    // Policy/config changes cannot grant more work, but must not prevent cleanup.
    const { client, fingerprint, clientGeneration } = subscription.identity;
    if (client.dead) fail('privacy.mcp_recipient_changed');
    if (mcpClients.get(client.id) !== client || mcpClientFingerprints.get(client.id) !== fingerprint
      || (mcpClientGen.get(client.id) || 0) !== clientGeneration || connectionIdentity(client) !== subscription.connection
      || (subscription.child && client.child !== subscription.child) || (subscription.sseRequest && client._sseReq !== subscription.sseRequest)) {
      client.kill(); fail('privacy.mcp_recipient_changed');
    }
    // Only the session is another one: the old one ended together with what was watched in it. Nothing to release, and the
    // connection is in use.
    if (client._sessionId !== subscription.session) fail('privacy.mcp_recipient_changed');
  }

  function offer(state, value) {
    for (const [key, record] of state.handles) if (record.expires < Date.now()) state.handles.delete(key);
    if (state.handles.size >= MAX.handles) fail('privacy.mcp_resource_limit');
    const id = require('node:crypto').randomBytes(18).toString('base64url');
    state.handles.set(id, { ...value, expires: Date.now() + MAX.ttl }); return id;
  }
  function handle(state, id, kind, serverId) {
    const record = state.handles.get(id);
    if (!record || record.expires < Date.now() || record.kind !== kind || record.identity.client.id !== serverId) fail('privacy.mcp_resource_changed');
    assertIdentity(record.identity, state); return record;
  }
  function notify(client, method, params) {
    if (method === 'notifications/tools/list_changed') { client._toolsStale = true; bridgedCatalogCache.value = null; invalidateBridgedTurnCatalogs(); return; }
    if (method === 'notifications/resources/list_changed') {
      for (const state of statesByClient.get(client) || []) {
        for (const [id, record] of state.handles) if (record.identity.client === client) state.handles.delete(id);
      }
      return;
    }
    if (method !== 'notifications/resources/updated' || typeof params?.uri !== 'string') return;
    for (const subscription of listeners.get(client) || []) {
      const state = subscription.state;
      if (state.ended || subscription.uri !== params.uri) continue;
      // Never retain arbitrary notification fields, credentials, binary payloads or server messages.
      const event = { serverId: client.id, resourceId: subscription.resourceId, status: 'updated' };
      const bytes = Buffer.byteLength(JSON.stringify(event));
      if (state.events.length >= MAX.events || state.eventBytes + bytes > MAX.eventBytes) { state.overflow = true; continue; }
      state.events.push({ event, identity: subscription.identity }); state.eventBytes += bytes;
    }
  }
  function drain(value) {
    const state = active(); if (!state || !state.events.length && !state.overflow) return value;
    const events = state.events.splice(0); state.eventBytes = 0;
    const output = []; let discarded = 0;
    for (const item of events) {
      try { assertIdentity(item.identity, state); output.push(item.event); }
      catch { discarded++; } // Notification expiry must not change the original operation's receipt.
    }
    const overflow = state.overflow === true; state.overflow = false;
    return { ...(value && typeof value === 'object' && !Array.isArray(value) ? value : { value }), mcpNotifications: { events: output, discarded, overflow, lifetime: 'current_turn_only' } };
  }
  function textResource(item) {
    if (!item || typeof item.text !== 'string' || typeof item.uri !== 'string' || item.blob !== undefined
      || !/^(?:text\/[a-z0-9.+-]+|application\/(?:json|xml|javascript))$/i.test(item.mimeType || 'text/plain')) fail('privacy.mcp_resource_binary_unsupported');
    let nodes = 0;
    const inspect = (value, depth = 0) => {
      if (++nodes > 10000 || depth > 32) fail('privacy.mcp_resource_limit');
      if (typeof value === 'string') {
        if (/^data:[^,]+;base64,/i.test(value) || value.length > 8000 && /^[A-Za-z0-9+/=\r\n]+$/.test(value)) fail('privacy.mcp_resource_binary_unsupported');
      } else if (value && typeof value === 'object') {
        if (Buffer.isBuffer(value)) fail('privacy.mcp_resource_binary_unsupported');
        for (const [key, field] of Object.entries(value)) {
          if (/^(?:blob|base64|image|audio|video|image_base64|screenshot)$/i.test(key)) fail('privacy.mcp_resource_binary_unsupported');
          inspect(field, depth + 1);
        }
      }
    };
    // Return only protocol text-resource fields; extension media fields cannot masquerade as text.
    const value = { uri: item.uri, text: item.text, ...(item.mimeType ? { mimeType: item.mimeType } : {}),
      ...(item._meta ? { _meta: clone(item._meta) } : {}), ...(item.annotations ? { annotations: clone(item.annotations) } : {}) };
    inspect(value); return value;
  }

  async function resource(args, ctx) {
    const state = active(); assertState(state);
    if (!args || typeof args.serverId !== 'string' || !['list', 'templates', 'read'].includes(args.operation)) fail('privacy.mcp_resource_invalid');
    const guard = PrivacyGateway.disclosurePolicyGuard();
    const config = await readConfig(); guard();
    const entry = await findServerById(config, args.serverId); guard();
    if (Array.isArray(ctx?.session?.mcpServers) && !ctx.session.mcpServers.includes(args.serverId) || !entry) fail('privacy.mcp_resource_unknown');
    const client = await getBridgedClient(args.serverId, config); guard(); assertState(state);
    if (!client) fail('privacy.mcp_resource_unavailable');
    if (!client.capabilities?.resources) fail('privacy.mcp_resource_unsupported');
    const operation = args.operation;
    let params = {}, source, selected;
    if (operation === 'read') { source = handle(state, args.resourceId, 'resource', args.serverId); selected = { id: args.resourceId, kind: 'resource' }; params.uri = source.uri; }
    else if (args.cursor) { source = handle(state, args.cursor, operation, args.serverId); selected = { id: args.cursor, kind: operation }; params.cursor = source.cursor; }
    const method = operation === 'list' ? 'resources/list' : operation === 'templates' ? 'resources/templates/list' : 'resources/read';
    const prepared = await prepare(client, method, params, ctx?.signal ? { signal: ctx.signal } : {});
    const assertSelected = () => { if (selected && handle(state, selected.id, selected.kind, args.serverId) !== source) fail('privacy.mcp_resource_changed'); };
    assertSelected();
    const dispatchAssert = prepared.options.managedAssert;
    prepared.options.managedAssert = () => { dispatchAssert(); assertSelected(); };
    let result;
    try {
      result = await client._rpc(method, prepared.params, 10000, prepared.options);
      await prepared.settle(); assertSelected();
    } catch (error) { if (prepared.sent) return unavailable(error); throw error; }
    if (Buffer.byteLength(JSON.stringify(result)) > MAX.resultBytes) fail('privacy.mcp_resource_limit');
    if (operation === 'read') {
      if (!Array.isArray(result?.contents)) fail('privacy.mcp_resource_invalid');
      const contents = result.contents.map(textResource);
      if (client.capabilities.resources.subscribe === true && ![...state.subscriptions].some(item => item.client === client && item.uri === source.uri)) {
        const subscription = { client, uri: source.uri, resourceId: args.resourceId, state, identity: prepared.identity, connection: connectionIdentity(client), session: client._sessionId, child: client.child, sseRequest: client._sseReq };
        let set = listeners.get(client); if (!set) listeners.set(client, set = new Set());
        set.add(subscription); state.subscriptions.add(subscription);
        let sub;
        try {
          sub = await prepare(client, 'resources/subscribe', { uri: source.uri }, ctx?.signal ? { signal: ctx.signal } : {});
          const subDispatchAssert = sub.options.managedAssert;
          sub.options.managedAssert = () => { subDispatchAssert(); assertSelected(); };
          await client._rpc('resources/subscribe', sub.params, 10000, sub.options); await sub.settle(); assertSelected();
        } catch (error) {
          set.delete(subscription);
          // Sent/unknown-outcome subscriptions still require exact-old-connection cleanup.
          if (!sub?.sent) state.subscriptions.delete(subscription);
          if (String(error.code || error.message).startsWith('privacy.')) { if (sub?.sent) return unavailable(error); throw error; }
          try { await prepared.settle(); assertSelected(); } catch (guardError) { if (sub?.sent) return unavailable(guardError); throw guardError; } // An unsupported optional subscription does not break an otherwise valid read.
        }
      }
      return { ok: true, serverId: args.serverId, resourceId: args.resourceId, contents, subscriptionLifetime: 'current_turn_only' };
    }
    const key = operation === 'list' ? 'resources' : 'resourceTemplates';
    if (!Array.isArray(result?.[key]) || result[key].length > MAX.handles) fail('privacy.mcp_resource_limit');
    const items = result[key].map(item => {
      if (!item || typeof item !== 'object') fail('privacy.mcp_resource_invalid');
      if (operation === 'templates') return clone(item);
      if (typeof item.uri !== 'string' || item.uri.length > 8192) fail('privacy.mcp_resource_invalid');
      return { ...clone(item), resourceId: offer(state, { kind: 'resource', uri: item.uri, identity: prepared.identity }) };
    });
    const cursor = typeof result.nextCursor === 'string' && result.nextCursor.length <= 8192
      ? offer(state, { kind: operation, cursor: result.nextCursor, identity: prepared.identity }) : undefined;
    return { ok: true, serverId: args.serverId, [key]: items, ...(cursor ? { cursor } : {}), templatesAreListOnly: operation === 'templates' };
  }
  return Object.freeze({ active, runTurn, prepare, notify, drain, resource, unavailable, rejected });
})();


const MCP_RETIRE_LIMIT_MS = 600000;
const MCP_CALL_LIMIT_MS = 1800000;   // over HTTP: progress keeps a call alive, but not for ever
// A connector names a program that is not there: said in plain words, with the way out. The same when one of a work folder was passed
// over and the program that ran instead (file) did not answer: it may lack the packages of this connector.
function missingConnectorProgram(name, at) {
  return `没有找到程序 ${name}(ENOENT)。` + (passedOverByConnector(name, '', at)
    || 'PATH 上没有它,连接器自己的文件夹里也没有。请安装它,或在连接器的命令里写它的完整路径。');
}
function passedOverByConnector(name, file, at) {
  const passed = /[\\/]/.test(name) ? '' : passedOver(name, file, at);
  return passed && `工作文件夹里的 ${passed} 没有被启动:那里的程序不按名字启动${file ? ',这次运行的是 ' + file : ''}。是你自己放的、确实要用它,就在连接器的命令里写这个完整路径。`;
}
class McpStdioClient {
  constructor({ id, command, args, cwd, env, startupTimeoutMs, toolTimeoutMs, enabledTools, disabledTools }) {
    this.id = id;
    this.command = command;
    this.args = Array.isArray(args) ? args : [];
    this.cwd = cwd || undefined;
    this.env = env || {};
    this.startupTimeoutMs = startupTimeoutMs;
    this.toolTimeoutMs = toolTimeoutMs;
    this.enabledTools = enabledTools;
    this.disabledTools = disabledTools;
    this.child = null;
    this.pid = null;
    this.dead = false;
    this.started = false;
    this.tools = [];
    this._bufParts = [];         // 未满一行的 stdout 片段(按块累积,不反复拼接整串)
    this._bufLen = 0;
    this._discarding = false;    // 超长行:丢弃到下一个换行
    this._lineMax = MCP_STDIO_LINE_MAX_CHARS;
    this._nextId = 1;
    this._pending = new Map();   // rpc id -> { resolve, reject, cleanup }
    this._abandoned = new Set(); // 已停止/超时、对端还没答复的 tools/call;没有别的调用在等时就杀进程树
    this._calls = 0;             // 进行中的 callTool,含收到答复后的复核
    this._heardAt = 0;           // 最近一次收到对端完整一行的时刻
    this._stderr = '';
    this.wire = McpProtocol.session;
  }

  // Send one JSON-RPC request and await its result (by id). Rejects on timeout/child death.
  async _rpc(method, params, timeoutMs = 8000, options = {}) {
    if (method === 'tools/call' && !options.managedAssert && ManagedMcp.active()) {
      const prepared = await ManagedMcp.prepare(this, method, params, options);
      let result, rpcError;
      try { result = await this._rpc(method, prepared.params, timeoutMs, prepared.options); } catch (error) { rpcError = error; }
      try { await prepared.settle(); }
      catch (error) {
        // A sent stdio call still needs its existing transport-cancel cleanup
        // when the postflight privacy guard withholds the result. Keep that
        // original privacy error primary; cleanup never authorizes a replay.
        if (prepared.sent && (rpcError?.mcpAborted === true || rpcError?.mcpTimeout === true)) {
          try { Promise.resolve(this.retire(rpcError)).catch(() => {}); }
          catch (cleanupError) { try { Object.defineProperty(error, 'mcpCleanupError', { value: cleanupError }); } catch { /* Preserve the primary guard failure. */ } }
        }
        error.mcpOperationMayHaveExecuted = prepared.sent;
        throw error;
      }
      if (rpcError) throw rpcError;
      return result;
    }
    return new Promise((resolve, reject) => {
      if (this.dead || !this.child || !this.child.stdin || !this.child.stdin.writable) {
        return reject(new Error('mcp client not running'));
      }
      const id = this._nextId++, sentAt = Date.now();
      const signal = options && options.signal;
      let written = false;
      const abandon = error => { if (written && method === 'tools/call') this._abandoned.add(id); return Object.assign(error, { mcpId: id, mcpSentAt: sentAt }); };
      let abortHandler = null;
      const cleanup = () => {
        stopClock();
        if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
      };
      const stopClock = AwakeTime.after(Math.max(1000, timeoutMs), () => {
        this._pending.delete(id);
        // 47b 桥 cancel 契约:tools/call 超时先按 MCP 标准发 notifications/cancelled(对端若实现协作式取消
        // 可收手);真正的兜底是 callTool catch 里的 kill 进程树(ACC 侧不响应取消也不留僵尸执行)。
        if (method === 'tools/call') { try { this._notify('notifications/cancelled', { requestId: id, reason: 'timeout' }); } catch { /* best-effort */ } }
        cleanup();
        reject(abandon(mcpBridgeError(`mcp ${method} timed out`, 'timeout')));
      });
      abortHandler = () => {
        if (!this._pending.has(id)) return;
        this._pending.delete(id);
        if (method === 'tools/call') { try { this._notify('notifications/cancelled', { requestId: id, reason: 'user_steer' }); } catch { /* best-effort */ } }
        cleanup();
        reject(abandon(mcpBridgeError(`mcp ${method} aborted by user steer`, 'abort')));
      };
      this._pending.set(id, { resolve, reject, cleanup });
      if (signal) {
        signal.addEventListener('abort', abortHandler, { once: true });
        if (signal.aborted) { abortHandler(); return; }
      }
      try {
        const bytes = JSON.stringify({ jsonrpc: '2.0', id, method, params: (options.wire || this.wire).params(params, Boolean(options.ask)) }) + '\n';
        if (options.managedAssert) options.managedAssert();
        this.child.stdin.write(bytes, 'utf8');
        written = true;
        if (options.managedSent) options.managedSent();
      } catch (e) {
        cleanup(); this._pending.delete(id); reject(e);
      }
    });
  }
  // Fire-and-forget notification (no id, no response expected).
  _notify(method, params) {
    if (this.dead || !this.child || !this.child.stdin || !this.child.stdin.writable) return;
    try { this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params: params || {} }) + '\n', 'utf8'); } catch { /* ignore */ }
  }
  _onLine(line) {
    line = line.trim();
    if (!line) return;
    const msg = safeJsonParse(line);
    if (!msg) return;
    this._heardAt = Date.now();
    if (msg.id == null) { if (msg.method) ManagedMcp.notify(this, msg.method, msg.params); return; }
    if (msg.method != null) {                     // 对端发起的请求(ping 等),不是给我们的响应
      if (this.dead || !this.child || !this.child.stdin || !this.child.stdin.writable) return;
      try { this.child.stdin.write(JSON.stringify(mcpServerRequestReply(msg)) + '\n', 'utf8'); } catch { /* ignore */ }
      return;
    }
    if (this._abandoned.delete(msg.id) && !this._abandoned.size) this._retireWhenIdle();   // 被停掉的那次答复了:不必再收场
    const p = this._pending.get(msg.id);
    if (!p) return;
    if (p.cleanup) p.cleanup(); else clearTimeout(p.timer);
    this._pending.delete(msg.id);
    if (msg.error) p.reject(McpProtocol.refusal(msg.error));
    else p.resolve(msg.result);
    // callTool 自己收尾;这里只管没有工具调用、只剩读资源一类请求的情形,留一秒给它复核。
    if (this._retiring && !this._calls) { const timer = setTimeout(() => this._retireWhenIdle(), 1000); timer.unref?.(); }
  }
  // 一个进程供所有会话共用。某个会话停止或超时,不能把别的会话正在等的调用一起杀掉:
  //   · 没有别的调用在等 → 立即杀进程树(防僵尸执行,原有行为);
  //   · 有 → 取消通知已发,等别的调用都答复后再杀;对端先答复了被取消的那次,就不必杀;
  //     等过 10 分钟就不再接新的调用(新调用得到「稍后再试」),已经在跑的照常做完再杀:别的会话一个接一个不停地调用时,
  //     被停掉的那次也不能一直跑下去;
  //   · 超时、这段时间对端一行都没回、它前面又没有更早的调用 → 可能整个卡死了:发一个 ping(新协议里是 server/discover),3 秒没有任何回音就杀。
  //     前面还有更早的调用时不问:一次只做一件事的服务器可能正忙着那一件。
  //   · 组件里还有已经收下、没做完的作业(openJobs,04k 按组件自己的回答记)→ 同样只发取消,不杀:那可能是别的线程付了钱的活。
  //     作业都结束以后,被停掉的那次仍没答复才杀(04k endWhenFree 会去问)。
  // 返回 true(或解析为 true 的 Promise)表示进程已结束。
  // 还有别人的活:收下没做完的作业,或一次正在路上、还没答复的提交(submitting,04k 记)—— 那一次可能已经扣了钱。
  _hasWork() { return this.openJobs?.size > 0 || this.submitting > 0; }
  retire(error) {
    const working = this._hasWork();
    if (this._calls <= 1 && !this._pending.size && !working) { this.kill(); return true; }
    this._retiring = true;
    if (!this._retireLimit) {
      this._retireLimit = setTimeout(() => { this._retireLimit = null; this._closing = this._abandoned.size > 0 && !this._hasWork(); this._retireWhenIdle(); }, MCP_RETIRE_LIMIT_MS);
      this._retireLimit.unref?.();
    }
    const suspect = error?.mcpTimeout === true && this._heardAt < error.mcpSentAt && ![...this._pending.keys()].some(id => id < error.mcpId)
      && (!working || Date.now() - this._heardAt > MCP_RETIRE_LIMIT_MS);   // 作业占着它时三秒不出声很平常,十分钟一声不响才算卡死
    return suspect ? this._endIfSilent() : false;
  }
  async _endIfSilent(waitMs = 3000) {
    const asked = Date.now();
    const question = this.wire.stateless ? { method: 'server/discover', params: this.wire.params() } : { method: 'ping' };
    try { this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: this._nextId++, ...question }) + '\n', 'utf8'); } catch { /* a closed pipe stays silent */ }
    let over = false; const stopClock = AwakeTime.after(waitMs, () => { over = true; });
    while (!this.dead && this._heardAt < asked && !over) await new Promise(resolve => setTimeout(resolve, 50));
    stopClock();
    if (this._heardAt >= asked) return false;
    if (!this.dead) this.kill();
    return true;
  }
  _retireWhenIdle() {
    if (!this._retiring) return;
    if (!this._abandoned.size) { this._retiring = this._closing = false; clearTimeout(this._retireLimit); this._retireLimit = null; return; }
    if (this._calls || this._pending.size || this.dead || this._hasWork()) return;
    try { this.kill(); } catch { /* already dead */ }
  }
  _failAllPending(err) {
    for (const [, p] of this._pending) { if (p.cleanup) p.cleanup(); else clearTimeout(p.timer); try { p.reject(err); } catch { /* settled */ } }
    this._pending.clear();
  }
  // 按行切 stdout。只在【新到的块】里找换行(修前每块都从整串头上重找,几十 MB 的一行是平方级);
  // 超过 _lineMax 的行整行丢弃到下一个换行,并按行首的 "id" 把那一次调用如实拒掉,不在行中间切。
  _onStdoutChunk(chunk) {
    let start = 0;
    let nl;
    while ((nl = chunk.indexOf('\n', start)) >= 0) {
      const piece = chunk.slice(start, nl);
      start = nl + 1;
      if (this._discarding) { this._discarding = false; continue; }
      const line = this._bufParts.length ? this._bufParts.join('') + piece : piece;
      this._bufParts = []; this._bufLen = 0;
      try { this._onLine(line); } catch { /* never let a bad line throw */ }
    }
    const rest = start ? chunk.slice(start) : chunk;
    if (!rest || this._discarding) return;
    this._bufParts.push(rest);
    this._bufLen += rest.length;
    if (this._bufLen > this._lineMax) {
      let head = '';
      for (const part of this._bufParts) { head += part.slice(0, 256 - head.length); if (head.length >= 256) break; }
      this._bufParts = []; this._bufLen = 0;
      this._discarding = true;
      const m = /^\s*\{[^{]*?"id"\s*:\s*(\d+)/.exec(head);   // 只认顶层 id(它前面不能再有别的 {)
      const p = m ? this._pending.get(Number(m[1])) : null;
      if (p) {
        this._pending.delete(Number(m[1]));
        if (p.cleanup) p.cleanup(); else clearTimeout(p.timer);
        p.reject(new Error(`mcp response too large (> ${Math.round(this._lineMax / 1048576)}MB single line)`));
      }
    }
  }

  // Spawn + handshake (initialize -> notifications/initialized -> tools/list). Throws on failure and
  // leaves the client marked dead (caller caches the failure so it won't respawn in a tight loop).
  async start() {
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
    if (this.started) return;
    this.started = true;
    const env = bridgedServerSpawnEnv(process.env, this.env);
    // Clients are shared by all conversations. What the user wrote into the settings of this connector (its folder, its PATH) counts.
    const at = { cwd: this.cwd, env, own: foldersOfConnector(this.cwd, this.env), written: true, everywhere: true };
    let child, s;
    try {
      s = batchSafeSpawn(this.command, this.args, at);
      const missing = missingProgram(s.command);
      if (missing) throw new Error(missingConnectorProgram(missing, at));
      child = cp.spawn(s.command, s.args, {
        cwd: this.cwd,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        ...launchOptions(s, env),
      });
    } catch (e) {
      this.dead = true;
      throw new Error(`spawn failed: ${e && e.message ? e.message : e}`);
    }
    this.child = child;
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
    this.pid = child.pid;
    // Don't let the live MCP child keep the event loop from exiting on a clean shutdown; we reap it
    // explicitly via killAllMcpClients()/killChildTree on exit.
    try { child.unref(); } catch { /* ignore */ }
    child.on('error', e => { this.dead = true; this._failAllPending(new Error('mcp child error: ' + (e && e.message))); });
    child.on('exit', (code, signal) => {
      this.dead = true;
      // 审计 A14:带上退出码/信号与 stderr 末尾,callTool 据此给模型可行动的说明(修前只有裸的「mcp child exited」)。
      const err = new Error(`mcp child exited (code ${code == null ? 'null' : code}${signal ? `, signal ${signal}` : ''})`);
      err.mcpChildExit = { code: code == null ? null : code, signal: signal || null, stderrTail: String(this._stderrTail || '').slice(-400).trim() };
      this._failAllPending(err);
    });
    // EPIPE on stdin must not crash the process.
    if (child.stdin) child.stdin.on('error', () => { /* ignore broken pipe */ });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => this._onStdoutChunk(chunk));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', d => { if (this._stderr.length < 8000) this._stderr += d; this._stderrTail = (String(this._stderrTail || '') + d).slice(-800); });

    try {
      await mcpOpen(this, mcpStartupRpcMs(this, 8000));
      this.tools = await this._listAllTools(mcpStartupRpcMs(this, 8000));
    } catch (e) {
      this.kill();
      this.dead = true;
      const passed = passedOverByConnector(this.command, s.command, at);
      throw new Error(`handshake failed: ${e && e.message ? e.message : e}${this._stderr ? ' | stderr: ' + this._stderr.slice(0, 300) : ''}${passed ? ' | ' + passed : ''}`);
    }
    return this;
  }

  async _initialize(timeoutMs, signal) {
    const init = await this._rpc('initialize', {
      protocolVersion: this.hyperlink && process.env.RUYI_HYPERLINK !== '0' ? '2025-11-25' : '2024-11-05',
      capabilities: {},
      clientInfo: { name: RUYI_MCP_SERVER_ID, version: VERSION }, // MCP 客户端标识名与 server id 一致
    }, timeoutMs, { wire: McpProtocol.session, signal });
    this.protocolVersion = init?.protocolVersion;
    this.serverInfo = (init && init.serverInfo) || {};
    this.capabilities = (init && init.capabilities) || {};
    this._notify('notifications/initialized', {});
  }
  listTools() { mcpKeepToolsFresh(this); return this.tools; }
  _listAllTools(timeoutMs) { return mcpListTools(this, timeoutMs); }
  // 探针用:真发一次 tools/list(修前 probe 读的是握手时缓存的目录,卡死的服务器照样报「正常」)。
  async refreshTools(timeoutMs) { this.tools = await this._listAllTools(timeoutMs); return this.tools; }

  // Call a tool and normalize the MCP result into a workbench result object. Never throws.
  // 47b:超时走契约化处理 —— notifications/cancelled(_rpc 内已发)+ kill 客户端进程树(无僵尸执行),
  // 下次调用由 mcpClients 惰性重 spawn。错误文本如实告知"已杀进程树"。
  async callTool(name, args, timeoutMs, options = {}) {
    // 条目 disabledTools/enabledTools 在调用时再挡一道(目录里已经滤掉;这里防裸名容错路由或旧目录缓存绕过)。
    if (!mcpToolAllowed(this, name)) return { ok: false, error: `tool '${name}' is disabled for MCP server '${this.id}' (enabledTools/disabledTools)` };
    if (this._closing) return { ok: false, code: 'mcp_restarting', retryable: true, error: '这个工具进程里有一次已停止的操作迟迟不结束,正等其余调用做完后重启。这次没有执行,请先做别的,过一会儿再试。' };
    // 超时:调用方显式给的优先,其次条目的 toolTimeoutMs,最后按工具名的内置表。
    const limit = Math.max(1000, Number(timeoutMs) || Number(this.toolTimeoutMs) || bridgedToolCallTimeoutMs(name, args));
    this._calls++;
    try {
      return await mcpCallTool(this, name, args, limit, options);
    } catch (e) {
      if (e && e.mcpOperationMayHaveExecuted) return ManagedMcp.unavailable(e);
      if (String(e && e.code || '').startsWith('privacy.')) return ManagedMcp.rejected(e);
      const m = (e && e.message) ? e.message : String(e);
      if (e && e.mcpChildExit) return mcpChildExitResult(this, name, e.mcpChildExit);   // 审计 A14
      if (e && e.mcpTimeout) {
        // 47b:超时即杀桥进程树 —— 旧行为是桥先超时、ACC 继续僵尸执行(用户"纠偏"后旧命令仍在后台写文件,
        // 比不能打断更危险)。cancelled 通知已在 _rpc 超时点发出;此处保证无论对端是否协作取消都不留活口。
        let ended = true;
        try { ended = await this.retire(e); } catch { /* already dead */ }
        return { ok: false, error: `tool timed out after ${Math.round(limit / 1000)}s; ` + (ended ? '桥接进程树已终止(防僵尸执行),下次调用将自动重连'
          : '已通知它取消。该进程还有别的会话在用,等它们完成后再终止;这次操作可能仍在执行') };
      }
      if (e && e.mcpAborted) {
        // A cooperative notification is not enough for an arbitrary local MCP server: terminate the
        // process tree as the safety backstop so an interrupted write cannot continue as a zombie.
        let ended = true;
        try { ended = await this.retire(e); } catch { /* already dead */ }
        return { ok: false, error: ended ? '工具做到一半被打断了(用户按了停止，或插了话)，它的进程已经结束。请求已经发给它，可能已经办成：先核对，不要直接重做'
          : '工具做到一半被打断了(用户按了停止，或插了话)，已通知它取消。该进程还有别的会话在用，这次操作可能仍在执行，也可能已经办成：先核对，不要直接重做', steerInterrupted: true };
      }
      return { ok: false, error: m };
    } finally {
      this._calls--;
      this._retireWhenIdle();
    }
  }

  kill() {
    this.dead = true;
    this._failAllPending(new Error('mcp client killed'));
    try { if (this.child && this.child.stdin) this.child.stdin.end(); } catch { /* ignore */ }
    endLiveChild(this.child);
    this.child = null;
  }
}

// The address a service of the older kind names for the messages. Every message carries the keys of the connector, so it goes only to the
// connector's own address: the same scheme, host and port. The names of this computer count as one host (a service often names localhost
// or the address it listens on, 0.0.0.0); the messages then go to the host that the user entered.
const MCP_THIS_COMPUTER = /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])$/;
function mcpSseMessageAddress(raw, own) {
  let to = null; try { to = new URL(raw.trim(), own); } catch { /* not an address */ }
  const said = to && to.host ? `${to.protocol}//${to.host}`.slice(0, 100) : '-';
  if (to && MCP_THIS_COMPUTER.test(to.hostname) && MCP_THIS_COMPUTER.test(own.hostname)) to.hostname = own.hostname;
  if (to && to.protocol === own.protocol && to.host === own.host) return to.toString();
  throw new Error(`mcp sse: 服务让消息发到 ${said},连接器的地址却是 ${own.origin},所以没有发送。两边的协议、主机和端口要一致:把连接器的地址改成服务报出的那个,或者让服务(或它前面的代理)报出你填的那个 / the service wants the messages at ${said}, on another origin than the connector (${own.origin}), so nothing was sent. Scheme, host and port must be the same: enter the connector with the address that the service names, or let the service, or the proxy in front of it, name the address you entered`);
}

// Settings 「网络」: filled by 11h, which is loaded later and stays outside the dependency ring (apply, support, agentFor).
const OutboundNetworkHooks = {};
// ===================================================================================================
// 49c — zero-dependency remote MCP client (03 §4.2). Two transports:
//   * 'http'  — streamable HTTP (2025-03-26): POST JSON-RPC to one endpoint; the response is either
//               application/json or text/event-stream (we parse both). Mcp-Session-Id is captured at
//               initialize and echoed on every later request. A server of 2026-07-28 has no session: see 04l.
//   * 'sse'   — legacy SSE transport (2024-11-05): GET opens an event stream whose first `endpoint`
//               event yields the POST uri; responses arrive back on the stream as `message` events.
// headers 值里的 ${VAR}/%VAR% 在【连接时】从 process.env 展开(配置里只存引用,密钥不落盘明文)。
// tools/list_changed:sse 流上收到该通知即惰性重列工具(下次 listTools 前刷新)。
// ===================================================================================================
class McpHttpClient {
  constructor({ id, transport, url, headers, bearerTokenEnvVar, startupTimeoutMs, toolTimeoutMs, enabledTools, disabledTools }) {
    this.id = id;
    this._calls = 0;   // 进行中的 callTool;某个会话停止时不重置别的会话正在用的连接
    this.transport = transport === 'sse' ? 'sse' : 'http';
    this.url = String(url || '');
    // 连接时展开密钥引用;未定义的变量保留原样(与 48c 导入器同语义)。
    this.headers = {};
    for (const [k, v] of Object.entries(headers || {})) this.headers[k] = _expandMcpVar(String(v));
    // bearerTokenEnvVar(Codex bearer_token_env_var / 导入的同名字段):连接时从 process.env 取令牌补
    // Authorization。修前存了不用,需要鉴权的远程连接器永远 401。显式写了 Authorization 头的以头为准。
    const tokenVar = typeof bearerTokenEnvVar === 'string' ? bearerTokenEnvVar.trim() : '';
    const token = tokenVar ? String(process.env[tokenVar] || '').trim() : '';
    if (token && !Object.keys(this.headers).some(k => k.toLowerCase() === 'authorization')) this.headers.Authorization = 'Bearer ' + token;
    this.startupTimeoutMs = startupTimeoutMs;
    this.toolTimeoutMs = toolTimeoutMs;
    this.enabledTools = enabledTools;
    this.disabledTools = disabledTools;
    this.dead = false;
    this.started = false;
    this.tools = [];
    this._nextId = 1;
    this._pending = new Map();     // rpc id -> { resolve, reject, timer }
    this._sessionId = null;
    this._sseReq = null;           // legacy-sse GET stream (http.ClientRequest)
    this._ssePostUrl = null;       // legacy-sse endpoint uri
    this._lineMax = MCP_STDIO_LINE_MAX_CHARS;   // sse: what one event may hold before its end
    this._toolsStale = false;      // tools/list_changed 通知标记
    this.wire = McpProtocol.session;
  }

  _failAllPending(err) {
    for (const [, p] of this._pending) { if (p.cleanup) p.cleanup(); else clearTimeout(p.timer); try { p.reject(err); } catch { /* settled */ } }
    this._pending.clear();
  }

  _baseHeaders(extra, stateless) {
    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      ...(this._sessionId && !stateless ? { 'Mcp-Session-Id': this._sessionId } : {}),
      ...this.headers,
      ...(extra || {}),
    };
  }

  // One HTTP request. Returns { status, headers, body, tooLarge } (body = Buffer, capped at 8MB). Never throws.
  // options.own = { id, limitMs, stateless }: a request that gets an answer. An event stream then gives { messages } as soon as the
  // answer is there. timeoutMs counts from the last byte, so that progress keeps a call alive, limitMs from the start.
  _request(method, urlStr, payload, timeoutMs, extraHeaders, options = {}) {
    return new Promise(resolve => {
      let u; try { u = new URL(urlStr); } catch { return resolve({ error: 'bad url: ' + urlStr }); }
      const lib = u.protocol === 'https:' ? require('https') : http;
      const bodyBuf = payload ? Buffer.from(JSON.stringify(payload), 'utf8') : null;
      const signal = options && options.signal, own = options && options.own;
      let settled = false;
      let abortHandler = null;
      let why = '';   // 'timeout' / 'abort':这次失败是我们自己的超时 / 用户中断(不是对端的错误),随 error 一起交出去
      let limit = null, hangUp = null;
      const finish = value => {
        if (settled) return;
        settled = true;
        clearTimeout(limit);
        if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
        resolve(why && value && value.error ? { ...value, why } : value);
      };
      try { if (options.managedAssert) options.managedAssert(); } catch (error) { finish({ error: error.code || 'privacy.mcp_dispatch_changed' }); return; }
      const req = lib.request(u, {
        method, agent: OutboundNetworkHooks.agentFor?.(u),
        headers: { ...this._baseHeaders(extraHeaders, own?.stateless), ...(bodyBuf ? { 'Content-Length': bodyBuf.length } : {}) },
        timeout: Math.max(1000, timeoutMs || 10000),
      }, res => {
        res.on('error', e => finish({ error: (e && e.message) || String(e) }));
        if (own && String(res.headers['content-type']).includes('text/event-stream')) {
          // The server gets a second to end the stream itself, so that the connection can serve the next call. In the new way closing it is part of the protocol.
          mcpReadAnswer(this, res, own, (messages, tooLarge) => { finish({ status: res.statusCode, headers: res.headers, messages, tooLarge }); if (own.stateless || tooLarge) req.destroy(); else hangUp ||= setTimeout(() => req.destroy(), 1000).unref(); });
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', c => {
          size += c.length;
          if (size <= MCP_REMOTE_ANSWER_MAX) chunks.push(c); // cap runaway bodies
        });
        res.on('end', () => finish({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), tooLarge: size > MCP_REMOTE_ANSWER_MAX }));
      });
      const late = () => { why = 'timeout'; req.destroy(new Error('request timed out')); };
      req.on('timeout', late);
      if (own) limit = setTimeout(late, own.limitMs);
      req.on('error', e => finish({ error: (e && e.message) || String(e) }));
      abortHandler = () => { why = 'abort'; req.destroy(new Error('request aborted by user steer')); };
      if (signal) {
        signal.addEventListener('abort', abortHandler, { once: true });
        if (signal.aborted) abortHandler();
      }
      if (bodyBuf) req.write(bodyBuf);
      req.end();
      if (options.managedSent) options.managedSent();
    });
  }

  // Parse a text/event-stream body, returning the JSON-RPC messages it carries (data: lines, possibly
  // multi-line per event — the e5-multiline-sse lesson: join data lines with \n before JSON.parse).
  static _parseSseMessages(text) {
    const out = [];
    const reader = mcpEventReader((name, data) => { const msg = safeJsonParse(data, null); if (msg && typeof msg === 'object') out.push(msg); });
    reader.push(String(text)); reader.end();
    return out;
  }

  // streamable-HTTP round trip: POST one JSON-RPC message, resolve with the matching-id result.
  async _rpcHttp(method, params, timeoutMs, options = {}) {
    if (this.dead) throw new Error('mcp client not running');
    if (!options.wire && this._opening) await mcpUnlessStopped(this._opening, options.signal);
    const id = this._nextId++, wire = options.wire || this.wire, numbered = this._sessionId;
    const tool = method === 'tools/call' ? this.tools.find(t => t?.name === params?.name) : null;
    const resp = await this._request('POST', this.url, { jsonrpc: '2.0', id, method, params: wire.params(params, Boolean(options.ask)) }, timeoutMs, wire.headers(method, params, tool),
      { ...options, own: { id, stateless: wire.stateless, limitMs: method === 'tools/call' ? Math.max(timeoutMs, MCP_CALL_LIMIT_MS) : timeoutMs } });
    if (resp.error) {
      // 49c 对抗验证修(第50波):_rpcHttp 超时也发 notifications/cancelled(与 _rpcSse/stdio _rpc 一致--
      //   对端若实现协作式取消可收手,不留无主处理)。连接可能已断,_notify 静默失败 best-effort。
      if (method === 'tools/call' && resp.why) { try { this._notify('notifications/cancelled', { requestId: id, reason: resp.why === 'abort' ? 'user_steer' : 'timeout' }); } catch { /* best-effort */ } }
      throw mcpBridgeError('mcp http: ' + resp.error, resp.why);
    }
    const sid = resp.headers && (resp.headers['mcp-session-id'] || resp.headers['Mcp-Session-Id']);
    if (sid && !this._sessionId && !numbered && !wire.stateless) this._sessionId = String(sid);   // not from a late answer of the session before
    const ctype = String((resp.headers && resp.headers['content-type']) || '');
    const msgs = resp.messages || (ctype.includes('text/event-stream') ? McpHttpClient._parseSseMessages(resp.body.toString('utf8'))
      : [safeJsonParse(resp.body.toString('utf8'), null)].filter(Boolean));
    // 带 method 的是对端发来的请求(同 id 撞号也不是给我们的响应)。
    for (const item of msgs) if (item && item.id == null && item.method) ManagedMcp.notify(this, item.method, item.params);
    const nobodys = msgs.find(m => m && m.id == null && m.method == null && m.error);   // refused before the server had read our id
    const mine = msgs.find(m => m && m.id === id && m.method == null) || (wire.stateless ? nobodys : undefined);
    if (!mine && !wire.stateless && !options.wire && numbered && (resp.status === 404 || resp.status === 400 || resp.status === 401) && method !== 'initialize') {
      // 服务端会话失效(对端重启 / 会话过期:规范要求回 404,客户端须不带旧 Mcp-Session-Id 重新 initialize)。
      // 修前客户端既不重握手也不标 dead,之后每一次调用都 404,直到进程重启。现在就地重握手后重发一次
      // (对端没认这个会话,原请求不会被执行过);重握手或重发仍失败 -> 标 dead,下次 getMcpClient 整个重建。
      if (!options._sessionRetried) {
        // 几次调用同时撞上:头一次去重新握手,别的等它。修前别的一看编号已经清掉,就当成「没有回答」报错。
        if (!this._opening && this._sessionId === numbered) {
          this._sessionId = null;
          this._opening = mcpOpen(this, mcpStartupRpcMs(this, 10000))
            .catch(e => { this.kill(); throw new Error('mcp http: 会话已失效(HTTP ' + resp.status + '),重新握手失败: ' + (e?.message || e)); })
            .finally(() => { this._opening = null; });
        }
        return this._rpcHttp(method, params, timeoutMs, { ...options, _sessionRetried: true });
      }
      this.kill();
      throw new Error('mcp http: 会话已失效(HTTP ' + resp.status + '),连接已重置,下次调用将重新握手');
    }
    const refusal = (mine || nobodys)?.error;
    if (!options.wire && !options._renewed && McpProtocol.doubtful(wire, resp.status, refusal) && await mcpUnlessStopped(this._renewWay(wire), options.signal)) {
      // In the old way these refusals say that nothing was carried out, so the call may be sent again. In the new way they do not.
      if (!wire.stateless) return this._rpcHttp(method, params, timeoutMs, { ...options, _renewed: true });
      throw new Error('mcp http: 服务换了协议版本,连接已重新建立(状态 ' + resp.status + ')。先确认这次操作有没有执行,再决定要不要重试');
    }
    // The headers do not fit the tool as the server knows it now. It says so before it does anything, but only with status 400:
    // with 200 it is the error of a tool that has run. Read the list again, and once more if that changes the headers.
    if (wire.stateless && method === 'tools/call' && resp.status === 400 && refusal?.code === McpProtocol.HEADERS_DIFFER && !options._listedAgain) {
      const now = await mcpUnlessStopped(this.refreshTools(8000).then(tools => tools.find(t => t?.name === params?.name), () => tool), options.signal);
      if (JSON.stringify(wire.headers(method, params, now)) !== JSON.stringify(wire.headers(method, params, tool))) return this._rpcHttp(method, params, timeoutMs, { ...options, _listedAgain: true });
    }
    if (!mine) {
      const error = new Error('mcp http: ' + (resp.tooLarge ? '回答超过 8 MB,没有收下;这次操作可能已经执行' : '响应中无匹配 id(状态 ' + resp.status + ')'));
      throw Object.assign(error, { httpStatus: resp.status }, refusal ? { rpcCode: McpProtocol.refusal(refusal).rpcCode, rpcData: refusal.data } : {});
    }
    if (refusal) throw McpProtocol.refusal(refusal, resp.status);
    return mine.result;
  }

  // A refusal that a server of another version could have given. Asks for the list of tools in the way of that call, which every
  // server of that way understands. Refused too (not: in trouble): the connection is opened again, old way first.
  // true = the way has changed. Calls that come here together share one question of 30 s at most. If all is well, nobody asks
  // again for a minute. The client stays alive whatever comes out, because other calls may be running on it.
  async _renewWay(wire) {
    if (this.wire !== wire) return true;
    if (Date.now() < this._fitsUntil) return false;
    const enough = new AbortController();
    this._renewing ||= (async () => {
      const timer = setTimeout(() => enough.abort(), 30000);
      try {
        try { await this._rpc('tools/list', {}, 8000, { wire, signal: enough.signal }); this._fitsUntil = Date.now() + 60000; return false; }
        catch (error) { if (!McpProtocol.refused(error) || !(error.httpStatus >= 400 && error.httpStatus < 500)) return false; }
        const before = this._sessionId;
        this._sessionId = null;
        try { await mcpOpen(this, 8000, enough.signal); }
        catch (error) { this._sessionId = before; if (error.tooNew) throw error; return false; }   // otherwise the refusal itself says more
        this._toolsUntil = 0;
        return this.wire !== wire;
      } finally { clearTimeout(timer); this._renewing = null; }
    })();
    return this._renewing;
  }

  // legacy-SSE round trip: POST to the endpoint uri (202 ack), the result arrives on the GET stream.
  _rpcSse(method, params, timeoutMs, options = {}) {
    return new Promise((resolve, reject) => {
      if (this.dead || !this._ssePostUrl) return reject(new Error('mcp sse: 事件流未就绪'));
      const id = this._nextId++;
      const signal = options && options.signal;
      let abortHandler = null;
      const cleanup = () => {
        clearTimeout(timer);
        if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
      };
      const timer = setTimeout(() => {
        this._pending.delete(id);
        if (method === 'tools/call') { try { this._notify('notifications/cancelled', { requestId: id, reason: 'timeout' }); } catch { /* best-effort */ } }
        cleanup();
        reject(mcpBridgeError(`mcp ${method} timed out`, 'timeout'));
      }, Math.max(1000, timeoutMs));
      abortHandler = () => {
        if (!this._pending.has(id)) return;
        this._pending.delete(id);
        if (method === 'tools/call') { try { this._notify('notifications/cancelled', { requestId: id, reason: 'user_steer' }); } catch { /* best-effort */ } }
        cleanup();
        reject(mcpBridgeError(`mcp ${method} aborted by user steer`, 'abort'));
      };
      this._pending.set(id, { resolve, reject, timer, cleanup });
      if (signal) {
        signal.addEventListener('abort', abortHandler, { once: true });
        if (signal.aborted) { abortHandler(); return; }
      }
      this._request('POST', this._ssePostUrl, { jsonrpc: '2.0', id, method, params: params || {} }, timeoutMs, null, options)
        .then(resp => {
          if (resp.error || (resp.status && resp.status >= 400)) {
            cleanup(); this._pending.delete(id);
            reject(mcpBridgeError('mcp sse post: ' + (resp.error || ('HTTP ' + resp.status)), resp.why));
          }
        });
    });
  }

  async _rpc(method, params, timeoutMs = 8000, options = {}) {
    if (method === 'tools/call' && !options.managedAssert && ManagedMcp.active()) {
      const prepared = await ManagedMcp.prepare(this, method, params, options);
      let result, rpcError;
      try { result = await this._rpc(method, prepared.params, timeoutMs, prepared.options); } catch (error) { rpcError = error; }
      try { await prepared.settle(); } catch (error) { error.mcpOperationMayHaveExecuted = prepared.sent; throw error; }
      if (rpcError) throw rpcError;
      return result;
    }
    return this.transport === 'sse' ? this._rpcSse(method, params, timeoutMs, options) : this._rpcHttp(method, params, timeoutMs, options);
  }

  // The new way knows no message from us without an answer. Closing the connection says what `cancelled` said.
  _notify(method, params) {
    if (this.dead || this.wire.stateless) return;
    const url = this.transport === 'sse' ? this._ssePostUrl : this.url;
    if (!url) return;
    this._request('POST', url, { jsonrpc: '2.0', method, params: params || {} }, 5000).catch(() => {});
  }

  // legacy-SSE: open the GET event stream, wait for the `endpoint` event, then keep reading `message`
  // events into the pending map. tools/list_changed notifications mark the catalog stale.
  async _openSseStream() {
    let u; try { u = new URL(this.url); } catch { throw new Error('bad url: ' + this.url); }
    const lib = u.protocol === 'https:' ? require('https') : http;
    await new Promise((resolve, reject) => {
      // hunt2-mcp:openTimer 修前声明在响应回调里,而 req.on('error') 在回调外引用它 —— 连接被拒(连接器
      // 地址写错/对端没起)时 error 先于任何响应到达,ReferenceError 冒成 uncaughtException,整个工作台进程退出。
      // 现在提到外层、从发请求起就计时:连不上、连上不给 endpoint、TCP 挂住,都在这一个时限内拒掉并断开请求。
      let opened = false;
      let req = null;
      const openTimer = setTimeout(() => {
        if (opened) return;
        reject(new Error('mcp sse: 等 endpoint 事件超时'));
        try { if (req) req.destroy(); } catch { /* ignore */ }
      }, mcpStartupRpcMs(this, 8000));
      req = lib.request(u, { method: 'GET', agent: OutboundNetworkHooks.agentFor?.(u), headers: { ...this.headers, 'Accept': 'text/event-stream' } }, res => {
        if (res.statusCode >= 400) { clearTimeout(openTimer); reject(new Error('mcp sse: HTTP ' + res.statusCode)); res.resume(); return; }
        this._sseReq = req;
        res.setEncoding('utf8');
        // Whatever is wrong with the stream ends this connector only.
        const drop = error => {
          clearTimeout(openTimer);
          reject(error);   // 已 open 时是空操作
          this.dead = true;
          this._failAllPending(error);
          req.destroy();
        };
        const reader = mcpEventReader((name, raw) => {
          if (name === 'endpoint' && !opened) {
            this._ssePostUrl = mcpSseMessageAddress(raw, u);   // throws for a foreign address: ends this connector
            opened = true; clearTimeout(openTimer);
            resolve();
            return;
          }
          const msgObj = safeJsonParse(raw, null);
          if (!msgObj) return;
          if (msgObj.id != null && msgObj.method != null) {
            // 对端发来的请求(ping 等):回话走 endpoint POST,绝不拿它的 id 去结我们的 pending。
            if (!this.dead && this._ssePostUrl) this._request('POST', this._ssePostUrl, mcpServerRequestReply(msgObj), 5000).catch(() => {});
            return;
          }
          if (msgObj.id != null) {
            const p = this._pending.get(msgObj.id);
            if (p) {
              if (p.cleanup) p.cleanup(); else clearTimeout(p.timer); this._pending.delete(msgObj.id);
              if (msgObj.error) p.reject(McpProtocol.refusal(msgObj.error));
              else p.resolve(msgObj.result);
            }
          } else if (msgObj.method) {
            ManagedMcp.notify(this, msgObj.method, msgObj.params);
          }
        }, { max: this._lineMax, broken: drop });
        res.on('data', chunk => { if (!this.dead) reader.push(chunk); });
        res.on('end', () => { this.dead = true; this._failAllPending(new Error('mcp sse: 事件流断开')); });
        res.on('error', e => { this.dead = true; this._failAllPending(new Error('mcp sse: ' + (e && e.message))); });
      });
      req.on('error', e => {
        clearTimeout(openTimer);
        reject(new Error('mcp sse connect: ' + (e && e.message)));   // 已 open 时是空操作
        // 已建立的流中途断(ECONNRESET 等):与 res 'error' 同一收尾,挂着的调用立刻失败,下次调用重建。
        if (opened) { this.dead = true; this._failAllPending(new Error('mcp sse: ' + (e && e.message))); }
      });
      req.end();
    });
  }

  async start() {
    if (this.started) return;
    this.started = true;
    try {
      if (this.transport === 'sse') await this._openSseStream();
      // The event stream is the oldest way of all: a server that has it does not speak the new one.
      if (this.transport === 'sse') await this._initialize(mcpStartupRpcMs(this, 10000));
      else await mcpOpen(this, mcpStartupRpcMs(this, 10000));
      this.tools = await this._listAllTools(mcpStartupRpcMs(this, 10000));
    } catch (e) {
      this.kill();
      this.dead = true;
      throw new Error(`remote mcp handshake failed: ${e && e.message ? e.message : e}`);
    }
    return this;
  }

  // initialize + notifications/initialized。start 与「会话失效就地重握手」共用(都经 mcpOpen)。
  async _initialize(timeoutMs, signal) {
    const init = await this._rpc('initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: RUYI_MCP_SERVER_ID, version: VERSION },
    }, timeoutMs, { wire: McpProtocol.session, signal });
    this.wire = McpProtocol.session;
    this.protocolVersion = init?.protocolVersion;
    this.serverInfo = (init && init.serverInfo) || {};
    this.capabilities = (init && init.capabilities) || {};
    this._notify('notifications/initialized', {});
    return init;
  }
  async _listAllTools(timeoutMs) {
    const tools = await mcpListTools(this, timeoutMs);
    if (!this.wire.stateless) { this.toolsLeftOut = null; return tools; }
    const { usable, left } = McpProtocol.sortOut(tools);
    if (left.length && String(left) !== String(this.toolsLeftOut || '')) logEvent({ kind: 'mcp_tools_left_out', serverId: this.id, tools: left.slice(0, 20), reason: 'x-mcp-header' });
    this.toolsLeftOut = left;
    return usable;
  }
  // 探针用:真发一次 tools/list,不读缓存(同 McpStdioClient.refreshTools)。
  async refreshTools(timeoutMs) { this.tools = await this._listAllTools(timeoutMs); this._toolsStale = false; return this.tools; }

  // 03 §4.2 tools/list_changed:sse 通知把目录标陈旧,此处惰性重列(不主动推,桥是拉模型)。
  async listTools() {
    if (this._toolsStale && !this.dead) {
      try {
        this.tools = await this._listAllTools(8000);
      } catch { /* 保留旧目录,下次再试 */ }
      this._toolsStale = false;
    }
    mcpKeepToolsFresh(this);
    return this.tools;
  }

  // Same result normalization as McpStdioClient.callTool — never throws.
  async callTool(name, args, timeoutMs, options = {}) {
    if (!mcpToolAllowed(this, name)) return { ok: false, error: `tool '${name}' is disabled for MCP server '${this.id}' (enabledTools/disabledTools)` };
    const limit = Math.max(1000, Number(timeoutMs) || Number(this.toolTimeoutMs) || bridgedToolCallTimeoutMs(name, args));
    this._calls++;
    try {
      return await mcpCallTool(this, name, args, limit, options);
    } catch (e) {
      if (e && e.mcpOperationMayHaveExecuted) return ManagedMcp.unavailable(e);
      if (String(e && e.code || '').startsWith('privacy.')) return ManagedMcp.rejected(e);
      const m = (e && e.message) ? e.message : String(e);
      if (e && e.mcpAborted) {
        const shared = this.wire.stateless || this._calls > 1;   // new way: only this one connection was closed, that is the message
        if (!shared) { try { this.kill(); } catch { /* already dead */ } }
        return { ok: false, error: shared ? '工具做到一半被打断了(用户按了停止，或插了话)，已通知远程服务取消。请求已经发出去，可能已经办成：先核对，不要直接重做'
          : '工具做到一半被打断了(用户按了停止，或插了话)，远程连接已重置。请求已经发出去，可能已经办成：先核对，不要直接重做', steerInterrupted: true };
      }
      if (e && e.mcpTimeout) {
        // 远程无进程树可杀 —— 断连接 + 下次调用惰性重建(sse 流 / session 重新握手)。
        // streamable HTTP 的每次调用是独立请求,别的会话还在用时不断它;sse 共用一条流,超时多半是流坏了,照旧重置。
        const shared = this.wire.stateless || this.transport === 'http' && this._calls > 1;
        if (!shared) { try { this.kill(); } catch { /* already dead */ } }
        return { ok: false, error: `tool timed out after ${Math.round(limit / 1000)}s; ` + (shared ? '已通知远程服务取消' : '远程连接已重置,下次调用将自动重连') };
      }
      return { ok: false, error: m };
    } finally { this._calls--; }
  }

  kill() {
    this.dead = true;
    this._failAllPending(new Error('mcp client killed'));
    try { if (this._sseReq) this._sseReq.destroy(); } catch { /* ignore */ }
    this._sseReq = null;
  }
}

// Live bridged-client registry (shared across turns). Lazy start; a failed start is cached as a
// negative entry (with a timestamp) so we don't respawn a broken server on every single turn.
const mcpClients = new Map();       // serverId -> McpStdioClient
const mcpClientFailures = new Map(); // serverId -> { at, error }
const MCP_FAILURE_COOLDOWN_MS = 60000;
const mcpClientPending = new Map();  // 55a: serverId -> 进行中的 start Promise(并发互斥,防孤儿子进程)
const mcpStartingClients = new Map(); // 55a: serverId -> 正在握手(尚未入 mcpClients)的客户端,invalidate 时需 kill
const mcpClientGen = new Map();     // 55a: serverId -> 代数;invalidate 自增以让在途 start 结果作废、不写冷却
// hunt2-mcp:serverId -> 当前运行时状态(活客户端 / 在途启动 / 失败冷却)所属条目的指纹。上面几张表都只按 id 记账,
// 修前用户在设置页 / import-folder / import-config 里改好了一个坏连接器(同 id),旧进程、旧冷却(60s 内一律 null)
// 与在途启动照用不误 —— 「改好了还是连不上」。现在取客户端前先比指纹,变了就按 invalidateMcpRuntime 作废旧的。
const mcpClientFingerprints = new Map();
function mcpEntryFingerprint(entry) {
  const e = entry || {};
  return JSON.stringify([e.transport || 'stdio', e.command || '', e.args || [], e.cwd || '', e.env || {}, e.url || '', e.headers || {},
    e.bearerTokenEnvVar || '', e.startupTimeoutMs || 0, e.toolTimeoutMs || 0, e.enabledTools || null, e.disabledTools || null]);
}
function reconcileMcpEntryFingerprint(entry) {
  if (!entry || !entry.id) return;
  const fp = mcpEntryFingerprint(entry);
  const prev = mcpClientFingerprints.get(entry.id);
  if (prev !== undefined && prev !== fp) invalidateMcpRuntime(entry.id);
  mcpClientFingerprints.set(entry.id, fp);
}

// ============================================================================
// v1.1-W2 (T2) — MCP drop-in 自动扫描。
// ============================================================================
// 扫描两个位置的 `*/ruyi-mcp.json` 清单并「运行时合并」进 externalMcpServers 视图(见 resolveExternalMcpServers):
//   ① <repo>/mcp/*/ruyi-mcp.json      —— 随发行包分发的即插即用连接器(externalRoot()/mcp)。
//   ② <dataRoot>/mcp/*/ruyi-mcp.json  —— 用户自装(dataRoot()/mcp)。
// 与 /api/mcp/import-folder(v1.0.2-S5)的关系【互补,非重复】:
//   • import-folder 走「持久化」路径 —— 把清单写进 config.externalMcpServers(删条目=卸载,重启保留)。
//   • drop-in 走「运行时合并」路径 —— 绝不写回 config;存在性由文件夹本身表达,删文件夹即卸载。
//   两者互不覆盖:id 冲突时 config 里的显式条目(含 import-folder 写入的)优先,drop-in 跳过并审计一条 warn。
// cwd 缺省 = 清单所在文件夹(与 import-folder 同语义)。放几个就认几个。
// 同步 I/O(readdirSync/readFileSync):调用点是请求期且频繁,故加 2s 缓存;放得多、扫得久的,缓存按用时的 50 倍留着(400 个约 130 ms,留 6 秒多),扫描至多占百分之二的时间。
let _dropInCache = { at: 0, list: null, keep: 0 };
const MCP_DROPIN_CACHE_MS = 2000;
function mcpDropInDirs() {
  return [
    { root: path.join(externalRoot(), 'mcp'), source: 'repo' },
    { root: path.join(typeof paths !== 'undefined' && paths.data ? paths.data : dataRoot(), 'mcp'), source: 'dataRoot' },
  ];
}
// 扫描并返回清洗后的 drop-in 条目数组 [{id,label,command,args,cwd,env,enabled,_dropInSource}]。纯读盘,不改 config。
// 坏清单(缺失/超限/解析失败/清洗后无效)静默跳过(审计一条 warn),绝不抛。
function scanMcpDropIns() {
  const now = Date.now();
  if (_dropInCache.list && (now - _dropInCache.at) < _dropInCache.keep) return _dropInCache.list;
  const began = performance.now();
  const out = [];
  const seen = new Set();
  for (const { root, source } of mcpDropInDirs()) {
    let subdirs;
    try { subdirs = fs.readdirSync(root, { withFileTypes: true }); }
    catch { continue; } // mcp/ 目录不存在 → 正常,跳过
    for (const ent of subdirs) {
      const folder = path.join(root, ent.name);
      // 链进来的连接器目录(符号链接 / junction)也认:Dirent 对链接不报目录,stat 跟随一次(hunt2-mcp,同 readSkillDir)。
      if (!ent.isDirectory()) {
        if (!ent.isSymbolicLink()) continue;
        try { if (!fs.statSync(folder).isDirectory()) continue; } catch { continue; }
      }
      const manifestPath = path.join(folder, 'ruyi-mcp.json');
      let raw = null;
      try {
        const st = fs.statSync(manifestPath);
        if (!st.isFile() || st.size > 32 * 1024) throw new Error('too large / not a file');
        raw = safeJsonParse(fs.readFileSync(manifestPath, 'utf8'), null);
      } catch { continue; } // 无清单 → 该文件夹不是 drop-in,跳过(不审计,常态)
      if (!raw || typeof raw !== 'object') { logEvent({ kind: 'mcp_dropin_skip', reason: 'bad-manifest', folder, source }); continue; }
      // cwd 缺省 = 清单所在文件夹(与 import-folder 同)。
      const withCwd = { ...raw, cwd: (typeof raw.cwd === 'string' && raw.cwd.trim()) ? raw.cwd : folder };
      const cleaned = sanitizeExternalMcpServer(withCwd);
      if (!cleaned) { logEvent({ kind: 'mcp_dropin_skip', reason: 'invalid', folder, source }); continue; }
      if (cleaned.enabled === false) continue; // 清单显式禁用 → 跳过
      if (seen.has(cleaned.id)) { logEvent({ kind: 'mcp_dropin_skip', reason: 'dup-dropin-id', id: cleaned.id, folder, source }); continue; }
      seen.add(cleaned.id);
      out.push({ ...cleaned, _dropInSource: source, _dropInFolder: folder });
    }
  }
  _dropInCache = { at: now, list: out, keep: Math.max(MCP_DROPIN_CACHE_MS, 50 * (performance.now() - began)) };
  return out;
}
// 测试可用:强制下次扫描重读盘(e2e 造完清单后调用)。
function invalidateMcpDropInCache() { _dropInCache = { at: 0, list: null, keep: 0 }; }

// ── ruyi-toolbox 组件登记(用户 2026-09-21:「toolbox 下的都自动识别接入 —— 是 MCP 就自动配上,服务就自动拉起并配置好」)──
// 两个仓库之间【唯一】的对接面是 ruyi-toolbox 仓的 docs/00-component-registry.md:组件装好后在
// ~/.ruyi-toolbox/components/<id>.json 放一份登记,本函数只读那个目录,绝不读任何组件的代码目录。
// 与上面 drop-in 的关系:drop-in 的清单住在【如意自己的】目录里(仓里/dataRoot),这一条住在用户主目录下的
// toolbox 目录里,而且多一种 kind:'service'(常驻本机的小 HTTP 服务,由 04f 拉起并接成能力端点)。
// 威胁模型(26 号文 §4「localCommand 只能来自配置文件,不接受 API 写入」的延续):命令【只来自磁盘上的登记文件】,
// 如意没有任何 HTTP 途径写它;登记目录与 config.json 同一信任域(能写这里的人本来就能改 externalMcpServers 里的命令)。
// 校验从严、坏文件一律当「没装」并审计一条,绝不抛、绝不打断启动:绝对路径且存在、不经 shell、不展开变量、不拼接参数。
// 同步 I/O + 2s 缓存(与 drop-in 同理:resolveExternalMcpServers 在请求期频繁调)。单文件 32 KB，组件个数不限。
const TOOLBOX_PROVIDES_TYPES = new Set(['asr', 'asr-stream']);   // 现在认识的能力;不认识的 type 跳过(向前兼容:组件可以先登记、如意后支持)。asr-stream:130(51 号文)
let _toolboxCache = { at: 0, list: null };
const _toolboxSkipLogged = new Set();
function toolboxComponentsDir() {
  const override = String(process.env.RUYI_TOOLBOX_HOME || '').trim();
  return path.join(override || path.join(os.homedir(), '.ruyi-toolbox'), 'components');
}
function sanitizeToolboxComponent(raw, fileId) {
  if (!raw || typeof raw !== 'object' || raw.schema !== 1) return { error: 'schema' };
  const id = String(raw.id || '');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || id !== fileId) return { error: 'id' };
  const worker = id === 'motion-reference' && raw.kind === 'worker' && raw.protocol === 'ruyi.motion.v1';
  const kind = worker || raw.kind === 'service' || raw.kind === 'mcp' ? raw.kind : '';
  if (!kind) return { error: 'kind' };
  const run = raw.run && typeof raw.run === 'object' ? raw.run : null;
  const command = run && typeof run.command === 'string' ? run.command.trim() : '';
  const cwd = run && typeof run.cwd === 'string' ? run.cwd.trim() : '';
  if (!command || command.length > 1000 || !path.isAbsolute(command)) return { error: 'run.command' };
  if (!cwd || cwd.length > 1000 || !path.isAbsolute(cwd)) return { error: 'run.cwd' };
  try { if (!fs.statSync(command).isFile()) return { error: 'run.command' }; } catch { return { error: 'run.command-missing' }; }
  try { if (!fs.statSync(cwd).isDirectory()) return { error: 'run.cwd' }; } catch { return { error: 'run.cwd-missing' }; }
  const rawArgs = Array.isArray(run.args) ? run.args : [];
  if (rawArgs.length > 32 || rawArgs.some(a => typeof a !== 'string' || a.length > 1000)) return { error: 'run.args' };
  const env = {};
  const rawEnv = run.env && typeof run.env === 'object' && !Array.isArray(run.env) ? run.env : {};
  if (Object.keys(rawEnv).length > 32) return { error: 'run.env' };
  for (const [k, v] of Object.entries(rawEnv)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,119}$/.test(k) || typeof v !== 'string' || v.length > 2048) return { error: 'run.env' };
    env[k] = v;
  }
  const out = {
    id, kind,
    name: (typeof raw.name === 'string' ? raw.name : '').trim().slice(0, 80) || id,
    ...(typeof raw.nameEn === 'string' && raw.nameEn.trim() ? { nameEn: raw.nameEn.trim().slice(0, 80) } : {}),   // 英文界面用的名字
    version: (typeof raw.version === 'string' ? raw.version : '').trim().slice(0, 40),
    run: { command, args: rawArgs.slice(), cwd, env },
    rules: ComponentRules.read(raw),   // 组件自己声明的规矩,只有 03c 读这些字段;没声明外不外传的,下面看是不是我们认得的那两个版本
    // HyperLink 声明原样带着走(04ja 校验)。写错了只是没有回执,组件照常当普通 MCP 用。
    ...(raw.hyperlink !== undefined ? { hyperlink: raw.hyperlink } : {}),
    words: ComponentWords.read(raw),   // 叫它的词、短规则、只读申请,只有 03d 读这些字段
  };
  out.rules = PublishedComponents.vouched(out.rules, out);
  if (worker) return { component: { ...out, protocol: raw.protocol } };
  if (kind === 'mcp') {
    const transport = raw.mcp && typeof raw.mcp === 'object' ? String(raw.mcp.transport || 'stdio') : 'stdio';
    if (transport !== 'stdio') return { error: 'mcp.transport' };
    return { component: out };
  }
  const svc = raw.service && typeof raw.service === 'object' ? raw.service : null;
  const port = svc ? Number(svc.port) : NaN;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return { error: 'service.port' };
  const portEnv = svc && typeof svc.portEnv === 'string' ? svc.portEnv : '';
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,119}$/.test(portEnv)) return { error: 'service.portEnv' };
  const health = svc && typeof svc.health === 'string' ? svc.health : '';
  if (!/^\/[A-Za-z0-9._~\/-]{0,199}$/.test(health)) return { error: 'service.health' };
  const componentTag = svc && typeof svc.component === 'string' ? svc.component.trim() : '';
  if (!componentTag || componentTag.length > 80) return { error: 'service.component' };
  const provides = [];
  for (const p of (Array.isArray(raw.provides) ? raw.provides.slice(0, 8) : [])) {
    if (!p || typeof p !== 'object' || !TOOLBOX_PROVIDES_TYPES.has(p.type)) continue;
    const basePath = typeof p.basePath === 'string' && /^\/[A-Za-z0-9._~\/-]{0,99}$/.test(p.basePath) ? p.basePath : '';
    const model = typeof p.model === 'string' ? p.model.trim().slice(0, 120) : '';
    if (!model) continue;
    // 133(约定 §2.2 可选字段):同一端点上可选的多份模型 [{id,label}];缺省那份必须在清单里,不在就补到最前。
    const models = [];
    const seen = new Set();
    for (const m of (Array.isArray(p.models) ? p.models.slice(0, 8) : [])) {
      const id = m && typeof m === 'object' && typeof m.id === 'string' ? m.id.trim().slice(0, 120) : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push({ id, label: (typeof m.label === 'string' ? m.label.trim().slice(0, 80) : '') || id });
    }
    if (models.length && !seen.has(model)) models.unshift({ id: model, label: model });
    provides.push({ type: p.type, basePath, model, protocol: p.protocol === 'chat-audio' ? 'chat-audio' : 'transcriptions', ...(models.length ? { models } : {}) });
  }
  // 133:可选的「立刻卸载」路径 —— 用户把语音识别切走时如意 POST 它,组件就地释放显存。形状同 health。
  const unload = svc && typeof svc.unload === 'string' && /^\/[A-Za-z0-9._~\/-]{0,199}$/.test(svc.unload) ? svc.unload : '';
  out.service = { port, portEnv, health, component: componentTag, ...(unload ? { unload } : {}) };
  out.provides = provides;
  return { component: out };
}
// ── 随安装包带来的组件(3.1:本地配音是第一个)──
// <安装目录>/components/<id>/component.json,和登记文件同一种格式、同一套校验,进同一张清单,也用同一个 toolbox.disabled 停用。
// 只有四处不同:command 写 "node" = 工作台自带的 Node;没写 cwd = 组件自己的文件夹;platforms 限定系统;
// hyperlink.studio 写相对名字 = 组件的作品文件夹下面(componentWorkDir)。用户主目录里不登记任何东西。
// rules.storesText:它把用户的文字(例如台词)明文存盘(没声明也这样算),所以隐私保护开着时不提供(componentWithheld)。
// 用户登记了同一个 id 的组件时用用户那份。RUYI_BUNDLED_COMPONENTS:'0' = 不带,绝对路径 = 换一个文件夹(测试)。
function bundledComponentsDir() {
  const override = String(process.env.RUYI_BUNDLED_COMPONENTS || '').trim();
  if (path.isAbsolute(override)) return override;
  // 只有真正在跑的工作台(server.js 是入口,同 00 isDirectServeInvocation 的判法)才带着它们;只把函数 require 进来用的进程
  // (单测、脚本)不替别人起程序。
  return override === '0' || require.main !== module ? '' : path.join(externalRoot(), 'components');
}
// 作品放在数据目录【旁边】的 <数据目录>-components/<id>/:它们可以很大,与聊天、设置分开放;备份会把两个文件夹一起带上(13bl)。
// 按 dataRoot()(稳定的根)算,不随 .work-data 里用着哪一代数据变。文件工具当应用内部数据拦,只放行本项目自己做出来的结果(03 guardFileToolPath)。
function componentWorkRoot() { return path.resolve(dataRoot()) + '-components'; }
function componentWorkDir(id) { return path.join(componentWorkRoot(), id); }
// 版本对不上的先不接:等用起来才失败,不如现在就说清先更新哪一个(statusView 的 update,设置页照着写成一句话)。
// 用户自己登记的组件,存不存文字是用户自己的决定;只有随安装包来的那几个,在保护开着时替用户收起来。
const OLDEST_COMPONENT_CONTRACT = 1;   // 还认得的最老的 HyperLink 约定;最新的由 HyperLink 自己说
function componentUpdate(component) { return ComponentRules.update(component.rules, { version: VERSION, contract: [OLDEST_COMPONENT_CONTRACT, RuyiHyperLink.contract] }); }
// The same for the model, which otherwise reads "not installed" and tells the user to install what is there. '' = not the reason.
// A component that the user switched off waits for nothing.
function componentUpdateNote(id, config) {
  const component = scanToolboxComponents().find(c => c.id === id), update = component && componentUpdate(component), tb = config?.toolbox || {};
  if (!update || tb.autoDiscover === false || Array.isArray(tb.disabled) && tb.disabled.includes(id)) return '';
  const name = (component.nameEn || component.name || id) + ' ' + component.version;
  return update.first === 'component' ? name + ' is too old for this Ruyi. The component has to be updated first.'
    : name + ' is installed but needs ' + (update.needs ? 'Ruyi ' + update.needs + ' or later' : 'a later Ruyi') + ', and this is ' + update.have + '. Ruyi has to be updated first.';
}
// Installed, switched on, and waiting for an update of itself or of Ruyi: not started and not offered. What they made is
// still there for the person (04k).
const componentsWaiting = config => scanToolboxComponents().filter(c => componentUpdateNote(c.id, config));
function toolboxMcpEntry(c) {
  const cleaned = c.kind === 'mcp' ? sanitizeExternalMcpServer({ id: 'toolbox-' + c.id, label: c.name, command: c.run.command, args: c.run.args, cwd: c.run.cwd, env: c.run.env }) : null;
  return cleaned && { id: cleaned.id, label: cleaned.label, command: cleaned.command, args: cleaned.args, cwd: cleaned.cwd || undefined, env: cleaned.env, _toolbox: c.id, ...(c.bundled ? { _bundled: true } : {}) };
}
const KeptToolLists = openComponentTools({ create: DurableJsonStore.create, folder: () => paths.data, mayWrite: () => !RUNTIME.isMcpChild });
// '' = this entry is not what the registration says now.
function keptToolsKey(entry) {
  const component = entry._toolbox && scanToolboxComponents().find(c => c.id === entry._toolbox), now = component && toolboxMcpEntry(component);
  return now && mcpEntryFingerprint(now) === mcpEntryFingerprint(entry) ? KeptToolLists.keyOf(component) : '';
}
// The list by which a tool of a component is judged (04k): its own, or the one it gave last time while it is not there.
function componentToolList(serverId) {
  const client = mcpClients.get(serverId), component = !client && scanToolboxComponents().find(c => 'toolbox-' + c.id === serverId);
  return client?.tools || component && KeptToolLists.of(serverId, KeptToolLists.keyOf(component)) || undefined;
}
function componentWithheld(component, config) {
  if (componentUpdate(component)) return 'version';
  if (!component.bundled || !component.rules.storesText || !config) return '';
  if (config.privacyModeV1 && config.privacyModeV1 !== 'off') return 'privacy';
  // 声明没通过 = 没有作品记录,也就分不清一段配音属于哪个项目:不提供。数据目录是盘符根时,旁边没有地方放作品。
  return RuyiHyperLink.takesPart(component) ? '' : path.parse(path.resolve(dataRoot())).root === path.resolve(dataRoot()) ? 'place' : 'declaration';
}
// 某个 id 的随包那一份,不管它现在开没开、有没有被同名登记盖住。
function bundledComponentOf(id) { return bundledComponents(new Set()).find(c => c.id === id) || null; }
function bundledComponent(folder, id) {
  let raw = null;
  try { raw = safeJsonParse(fs.readFileSync(path.join(folder, 'component.json'), 'utf8').replace(/^\uFEFF/, ''), null); } catch { return null; }   // 没有清单的文件夹不是组件
  if (Array.isArray(raw?.platforms) && !raw.platforms.includes(process.platform)) return null;
  const data = componentWorkDir(id), run = raw?.run || {}, link = raw?.hyperlink;
  const verdict = sanitizeToolboxComponent({ ...raw, run: { ...run, command: run.command === 'node' ? bundledNodeExe() : run.command, cwd: run.cwd || folder,
    env: { ...run.env, RUYI_COMPONENT_DATA: data } } }, id);
  if (!verdict.component) return verdict;
  if (link && typeof link === 'object') verdict.component.hyperlink = { ...link, ...(typeof link.studio === 'string' && /^[a-z0-9_-]+$/i.test(link.studio) ? { studio: path.join(data, link.studio) } : {}) };
  verdict.component.bundled = true;
  return verdict;
}
function bundledComponents(taken) {
  const dir = bundledComponentsDir(), out = [];
  let folders = [];
  try { folders = dir ? fs.readdirSync(dir, { withFileTypes: true }) : []; } catch { folders = []; }
  for (const ent of folders) {
    if (!ent.isDirectory() || taken.has(ent.name)) continue;
    const verdict = bundledComponent(path.join(dir, ent.name), ent.name);
    if (verdict?.component) out.push(verdict.component);
    else if (verdict) logToolboxSkip(ent.name + '/component.json', verdict.error);
  }
  return out;
}
// 扫描是 2s 缓存、请求期频繁调:同一份坏文件只审计一次,不每两秒刷一行日志。
function logToolboxSkip(file, reason) {
  const key = file + ':' + reason;
  if (_toolboxSkipLogged.has(key)) return;
  _toolboxSkipLogged.add(key);
  logEvent({ kind: 'toolbox_component_skip', file, reason });
}
function scanToolboxComponents() {
  const now = Date.now();
  if (_toolboxCache.list && (now - _toolboxCache.at) < MCP_DROPIN_CACHE_MS) return _toolboxCache.list;
  const out = [];
  const dir = toolboxComponentsDir();
  let files = [];
  try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { files = []; }   // 目录不存在 = 没装 toolbox,常态
  for (const ent of files) {
    if (!ent.isFile() || !ent.name.endsWith('.json')) continue;
    const file = path.join(dir, ent.name);
    let raw = null;
    try {
      const st = fs.statSync(file);
      if (st.size > 32 * 1024) throw new Error('too large');
      raw = safeJsonParse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''), null);
    } catch { raw = null; }
    const verdict = sanitizeToolboxComponent(raw, ent.name.slice(0, -5));
    if (!verdict.component) { logToolboxSkip(ent.name, verdict.error || 'unreadable'); continue; }
    out.push(verdict.component);
  }
  out.push(...bundledComponents(new Set(out.map(c => c.id))));
  _toolboxCache = { at: now, list: out };
  return out;
}
function invalidateToolboxCache() { _toolboxCache = { at: 0, list: null }; }
// 服务类组件的管理器住 04f(拼接顺序在本文件之后)。它的四个消费点(13 的启动／收尾／保存配置／状态视图、05 的转写)
// 一律经这张表调,从不直接引用 04f 的符号 —— 于是 04f 是【零入边】的叶子,进不了那个唯一的大强连通分量,
// 它到 00／01／04 的出边也就不是环边(与 StewardHooks／SchedulerHooks、13t 同一个模具,103b 的债务上限一个字不用加)。
// 表是空的也安全:每个消费点都先判 typeof === 'function'(require() 进来的单测、裁剪构建都不会炸)。
const ToolboxHooks = {};
// 这台配置下哪些登记的组件是【启用】的:总开关关掉 = 一个都不接;逐个停用记在 toolbox.disabled。
function enabledToolboxComponents(config) {
  const tb = (config && config.toolbox) || {};
  if (tb.autoDiscover === false) return [];
  const disabled = new Set(Array.isArray(tb.disabled) ? tb.disabled : []);
  return scanToolboxComponents().filter(c => !disabled.has(c.id) && !componentWithheld(c, config));
}
// 不再提供的组件(停用、关掉自动发现、隐私保护打开)连进程一起收:工具从清单里消失不等于程序结束了。
function dropStrayToolboxClients(config) {
  const running = [...new Set([...mcpClients.keys(), ...mcpStartingClients.keys()])].filter(id => id.startsWith('toolbox-'));
  if (!running.length) return;
  // 桌面组件与这里无关,不带它:启动对账时它的探测还没跑过,一问就同步起 Python,整个服务停 3–5 秒(desktop-probe-follow.browser)。
  const keep = new Set(resolveExternalMcpServers({ ...config, desktopMcp: null }).map(e => e.id));   // 用户自己配的同名连接器也在里面,不动它
  for (const id of running) if (!keep.has(id)) invalidateMcpRuntime(id);
}

// One connector by its id, the same as in the whole list. The desktop component stays out of it where it makes no difference: asking for it may
// start a search for its Python, one program after the other (a running server searches in the background; any other process stands still).
// It matters for itself, and for a connector that is the same program and gives way to it.
function resolveServerById(config, id) {
  const find = from => resolveExternalMcpServers(from).find(entry => entry.id === id) || null;
  const entry = id === 'ai-computer-control' ? null : find({ ...config, desktopMcp: null });
  return id === 'ai-computer-control' || isEquivalentDesktopAccServer(entry) ? find(config) : entry;
}
// For a caller that can wait: while the Python of the desktop component is still looked for, only what depends on the answer waits for it.
async function findServerById(config, id) {
  if (id !== 'ai-computer-control') {
    const entry = resolveServerById({ ...config, desktopMcp: null }, id);
    if (!isEquivalentDesktopAccServer(entry)) return entry;
  }
  await awaitDesktopMcpKnown(config);
  return resolveServerById(config, id);
}

// Merge the desktop MCP (detected/explicit) + user externalMcpServers (enabled) into one list of
// {id,label,command,args,cwd,env}. desktopMcp always uses id 'ai-computer-control'.
// v1.1-W2 (T2): also merges drop-in connectors scanned from <repo>/mcp/*/ and <dataRoot>/mcp/*/ (runtime
// merge, never written back to config). config/desktop entries win on id collision; drop-in is skipped+warned.
function mcpRuntimeCommon(entry) {
  const out = {};
  for (const key of ['startupTimeoutMs', 'toolTimeoutMs']) {
    if (Number.isInteger(entry && entry[key]) && entry[key] >= 1 && entry[key] <= 2147483647) out[key] = entry[key];
  }
  for (const key of ['enabledTools', 'disabledTools']) {
    if (Array.isArray(entry && entry[key])) out[key] = entry[key].slice();
  }
  return out;
}

function isEquivalentDesktopAccServer(entry) {
  if (!entry || entry.transport || !entry.command) return false;
  const args = Array.isArray(entry.args) ? entry.args.map(value => String(value).trim().toLowerCase()) : [];
  if (args.includes('ai_computer_control.server')) return true;
  const executable = path.basename(String(entry.command)).toLowerCase().replace(/\.(exe|cmd|bat)$/i, '');
  return executable === 'ai-computer-control' || executable === 'ai_computer_control';
}

function resolveExternalMcpServers(config) {
  const out = [];
  const dm = config && config.desktopMcp;
  if (dm && dm.enabled) {
    let command = String(dm.command || '').trim();
    let args = Array.isArray(dm.args) ? dm.args.slice() : [];
    let cwd = String(dm.cwd || '').trim() || undefined;
    let env = {};
    let pythonSource = '';
    if (command) {
      // Explicit override — trust the user's command/args/cwd; default UTF-8 for a python launch.
      env = { PYTHONUTF8: '1' };
    } else if (dm.autodetect) {
      const det = detectDesktopMcp();
      if (det) { command = det.command; args = det.args; cwd = det.cwd; env = det.env || {}; pythonSource = det.pythonSource || ''; }
    }
    if (command) {
      const browser = (config && config.browserAutomation) || {};
      env = { ...env,
        ACC_BROWSER_MODE: String(browser.mode || 'system'),
        ACC_BROWSER_EXECUTABLE: String(browser.executable || ''),
        ACC_BROWSER_CDP_URL: String(browser.cdpUrl || 'http://127.0.0.1:9222'),
      };
      // 工作台记忆迁移成功（或确认标准位置没有旧库）后，ACC 不再注册同名 memory 工具；若旧库
      // 损坏/迁移失败则标记不存在，工具继续可见，避免数据尚未接管就把唯一入口藏掉。
      if (legacyAccMemoryMigrationComplete()) env.ACC_HIDE_MEMORY = '1';
      out.push({ id: 'ai-computer-control', label: '桌面控制（Ruyi Computer Control）', command, args, cwd, env,
      pythonSource });
      // 150 S4:记下这一份,探测缓存过了记忆期时回合入口先用它(resolveExternalMcpServersForTurn)。只是一笔内存旁记。
      if (dm.autodetect && !String(dm.command || '').trim()) lastResolvedDesktopEntry = { sig: desktopEntrySignature(config), entry: out[out.length - 1] };
    }
  }
  const ext = (config && Array.isArray(config.externalMcpServers)) ? config.externalMcpServers : [];
  for (const s of ext) {
    if (!s || s.enabled === false) continue;
    if (out.some(o => o.id === s.id)) continue;   // desktop entry wins on id collision
    if (out.some(o => o.id === 'ai-computer-control') && isEquivalentDesktopAccServer(s)) {
      logEvent({ kind: 'mcp_external_skip', reason: 'duplicate-desktop-acc', id: s.id });
      continue;
    }
    // 49c:远程条目(sse/http)按 transport+url 直通(headers 引用不展开,连接时才展开)。
    if (s.transport === 'sse' || s.transport === 'http') {
      if (!s.url) continue;
      out.push({
        id: s.id, label: s.label || s.id, transport: s.transport, url: s.url, headers: s.headers || {},
        ...(s.bearerTokenEnvVar ? { bearerTokenEnvVar: s.bearerTokenEnvVar } : {}), ...mcpRuntimeCommon(s),
      });
      continue;
    }
    if (!s.command) continue;
    out.push({
      id: s.id, label: s.label || s.id, command: s.command, args: s.args || [], cwd: s.cwd || undefined,
      env: s.env || {}, ...mcpRuntimeCommon(s),
    });
  }
  // v1.1-W2 (T2): merge drop-in connectors LAST → any id already claimed by a desktop/config entry wins;
  // the drop-in is skipped and a warn is audited (config 显式条目优先，与 import-folder 持久化路径互补)。
  // enableMcpDropIn 缺省开;显式 false 可关(normalizeConfig 清洗后的布尔)。
  if (!config || config.enableMcpDropIn !== false) {
    for (const d of scanMcpDropIns()) {
      if (out.some(o => o.id === d.id)) { logEvent({ kind: 'mcp_dropin_skip', reason: 'id-conflict-config-wins', id: d.id, folder: d._dropInFolder, source: d._dropInSource }); continue; }
      if (d.transport === 'sse' || d.transport === 'http') {
        if (!d.url) continue;
        out.push({
          id: d.id, label: d.label || d.id, transport: d.transport, url: d.url, headers: d.headers || {},
          ...(d.bearerTokenEnvVar ? { bearerTokenEnvVar: d.bearerTokenEnvVar } : {}), ...mcpRuntimeCommon(d),
        });
        continue;
      }
      if (out.some(o => o.id === 'ai-computer-control') && isEquivalentDesktopAccServer(d)) {
        logEvent({ kind: 'mcp_dropin_skip', reason: 'duplicate-desktop-acc', id: d.id, folder: d._dropInFolder, source: d._dropInSource });
        continue;
      }
      out.push({
        id: d.id, label: d.label || d.id, command: d.command, args: d.args || [], cwd: d.cwd || undefined,
        env: d.env || {}, ...mcpRuntimeCommon(d),
      });
    }
  }
  // ruyi-toolbox 登记的 MCP 组件排在最后:内部 id 一律 `toolbox-<id>`(前缀保留给自动发现),显式配置／drop-in 撞 id 时让路。
  // 生命周期、工具清单、权限分级全走现有 MCP 机制 —— 这里只是又一个条目来源,与 drop-in 一样【绝不写回 config】。
  for (const c of enabledToolboxComponents(config)) {
    if (c.kind !== 'mcp') continue;
    const id = 'toolbox-' + c.id;
    if (out.some(o => o.id === id)) { logEvent({ kind: 'toolbox_component_skip', file: c.id + '.json', reason: 'mcp-id-conflict' }); continue; }
    const entry = toolboxMcpEntry(c);
    if (entry) out.push(entry);
  }
  return out;
}

// 48c: MCP 配置导入器 v1 -- 从 Claude Code .mcp.json / ~/.claude.json / Codex config.toml 导入(03 §4.1)。
// 零依赖:JSON 直解;TOML 用行级状态机迷你 parser(只解 [mcp_servers.X] 段的 command/args/env/cwd,够 Codex 用)。
// ${VAR}/%VAR% 双向插值(从 process.env,未定义保留原样)。sse/http 标 unsupported(远程 transport 03 §4.2 后续波)。
function _expandMcpVar(s) {
  return String(s == null ? '' : s)
    .replace(/\$\{([A-Z_][A-Z0-9_]*)\}/gi, (_, n) => (process.env[n] != null ? String(process.env[n]) : '${' + n + '}'))
    .replace(/%([A-Z_][A-Z0-9_]*)%/gi, (_, n) => (process.env[n] != null ? String(process.env[n]) : '%' + n + '%'));
}
// hunt2-mcp:Codex config.toml 的迷你 parser 重写。修前逐行正则,真实配置里常见的写法全部静默丢字段:
// 多行数组(args = [ 换行 "-y", 换行 ... ])、[mcp_servers.X.env] 子表、行尾 # 注释、单引号字面串的 env 值、
// 远程条目(url / bearer_token_env_var / http_headers / env_http_headers)。仍是零依赖小状态机,只解我们认的键;
// 既没有 command 也没有 url 的段【不再静默丢】,标 unsupported 交给导入界面如实显示。
// 引号状态机:回调拿到每个【引号外】的字符(引号内的跳过),三个小工具共用。
function _tomlScan(text, onOutside) {
  let q = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (q === '"' && c === '\\') { i++; continue; }
      if (c === q) q = '';
      continue;
    }
    if (c === '"' || c === "'") { q = c; continue; }
    if (onOutside(c, i) === false) return;
  }
}
function _tomlStripComment(line) {
  let cut = -1;
  _tomlScan(line, (c, i) => { if (c === '#') { cut = i; return false; } return true; });
  return cut >= 0 ? line.slice(0, cut) : line;
}
function _tomlDepth(text) {
  let depth = 0;
  _tomlScan(text, c => { if (c === '[' || c === '{') depth++; else if (c === ']' || c === '}') depth--; });
  return depth;
}
// 按顶层分隔符切(引号与括号内的不算)。
function _tomlSplitTop(text, sep) {
  const cuts = [];
  let depth = 0;
  _tomlScan(text, (c, i) => {
    if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === sep && depth === 0) cuts.push(i);
  });
  const out = [];
  let from = 0;
  for (const i of cuts) { out.push(text.slice(from, i)); from = i + 1; }
  out.push(text.slice(from));
  return out;
}
function _tomlKeyPath(k) {
  return _tomlSplitTop(String(k).trim(), '.').map(part => {
    const t = part.trim();
    if (/^".*"$/.test(t)) { try { return JSON.parse(t); } catch { return t.slice(1, -1); } }
    if (/^'.*'$/.test(t)) return t.slice(1, -1);
    return t;
  });
}
function _tomlValue(raw) {
  const v = String(raw).trim();
  if (v.startsWith('"""') || v.startsWith("'''")) return undefined;   // 多行字符串:不解,当没写(该段缺 command 时会被标 unsupported)
  if (/^"[\s\S]*"$/.test(v)) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (/^'[\s\S]*'$/.test(v)) return v.slice(1, -1);
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^[+-]?\d[\d_]*(\.\d+)?$/.test(v)) return Number(v.replace(/_/g, ''));
  if (v.startsWith('[') && v.endsWith(']')) {
    return _tomlSplitTop(v.slice(1, -1), ',').map(x => x.trim()).filter(Boolean).map(_tomlValue);
  }
  if (v.startsWith('{') && v.endsWith('}')) {
    const obj = {};
    for (const pair of _tomlSplitTop(v.slice(1, -1), ',')) {
      const kv = _tomlSplitTop(pair, '=');
      if (kv.length < 2) continue;
      const key = _tomlKeyPath(kv[0]).join('.');
      if (key) obj[key] = _tomlValue(kv.slice(1).join('='));
    }
    return obj;
  }
  return undefined;   // 认不出的值(多行字符串、日期等):当没写
}
// Every `key = value` with the table it stands in, and a row { table } for the head of each table. A table array has no path (null).
// rows.unsure: something in the text is beyond this reader (text over several lines, a head that it does not know).
function _tomlRows(text) {
  const rows = [];
  rows.unsure = /"""|'''/.test(text);
  let table = [], pending = '';
  for (const physical of String(text).split(/\r?\n/)) {
    let line = _tomlStripComment(physical);
    if (pending) {
      pending += '\n' + line;
      if (_tomlDepth(pending) > 0) continue;
      line = pending; pending = '';
    } else if (!line.trim()) continue;
    const trimmed = line.trim();
    if (/^\[\[/.test(trimmed)) { table = null; continue; }
    const sec = /^\[\s*([^=]+?)\s*\]$/.exec(trimmed);
    if (sec) { table = _tomlKeyPath(sec[1]); rows.push({ table }); continue; }
    if (trimmed.startsWith('[')) rows.unsure = true;
    const eq = _tomlSplitTop(line, '=');
    if (eq.length < 2) continue;
    const valueText = eq.slice(1).join('=');
    if (_tomlDepth(valueText) > 0) { pending = line; continue; }   // 多行数组 / 内联表:拼到括号配平
    if (table) rows.push({ table, key: _tomlKeyPath(eq[0]), value: _tomlValue(valueText) });
  }
  if (pending) rows.unsure = true;
  return rows;
}
function _parseTomlMcpServers(text) {
  const byId = new Map();
  const serverFor = id => {
    if (!byId.has(id)) byId.set(id, { id, label: id, type: 'stdio', command: '', args: [], env: {}, cwd: '' });
    return byId.get(id);
  };
  const strList = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : null);
  const setKey = (cur, sub, key, val) => {
    if (val === undefined) return;
    if (sub === 'env') { if (typeof val === 'string' || typeof val === 'number') cur.env[key] = String(val); return; }
    if (sub === 'http_headers') { if (typeof val === 'string') (cur.headers = cur.headers || {})[key] = val; return; }
    // env_http_headers:头名 -> 环境变量名。存成 ${VAR} 引用,连接时才展开(密钥不落盘明文,与 headers 同纪律)。
    if (sub === 'env_http_headers') { if (typeof val === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(val)) (cur.headers = cur.headers || {})[key] = '${' + val + '}'; return; }
    if (sub) return;   // 其它子表(如 tools.*)不认
    if (key === 'command' && typeof val === 'string') cur.command = val;
    else if (key === 'cwd' && typeof val === 'string') cur.cwd = val;
    else if (key === 'url' && typeof val === 'string') cur.url = val;
    else if (key === 'enabled') cur.enabled = val !== false;
    else if (key === 'bearer_token_env_var' && typeof val === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(val.trim())) cur.bearerTokenEnvVar = val.trim();
    else if ((key === 'startup_timeout_sec' || key === 'tool_timeout_sec') && Number.isFinite(val) && val > 0) {
      cur[key === 'startup_timeout_sec' ? 'startupTimeoutMs' : 'toolTimeoutMs'] = Math.min(2147483647, Math.round(val * 1000));
    } else if (key === 'startup_timeout_ms' && Number.isFinite(val) && val > 0) cur.startupTimeoutMs = Math.min(2147483647, Math.round(val));
    else if (key === 'args') { const l = strList(val); if (l) cur.args = l; }
    else if (key === 'enabled_tools') { const l = strList(val); if (l) cur.enabledTools = l; }
    else if (key === 'disabled_tools') { const l = strList(val); if (l) cur.disabledTools = l; }
    else if ((key === 'env' || key === 'http_headers' || key === 'env_http_headers') && val && typeof val === 'object' && !Array.isArray(val)) {
      for (const [k2, v2] of Object.entries(val)) setKey(cur, key, k2, v2);
    }
  };
  for (const { table, key, value } of _tomlRows(text)) {
    if (table[0] !== 'mcp_servers' || table.length < 2 || !table[1]) continue;
    const cur = serverFor(table[1]);
    const sub = table.length === 2 ? '' : (table.length === 3 ? table[2] : '#deeper');   // 更深的子表不认
    if (key?.length === 1) setKey(cur, sub, key[0], value);
    else if (key?.length === 2 && !sub) setKey(cur, key[0], key[1], value);   // env.FOO = "x" 点号键
  }
  const out = [];
  for (const srv of byId.values()) {
    if (srv.url) srv.type = 'http';
    if (!srv.command && !srv.url) srv.unsupported = 'config.toml 段缺 command/url(或写法无法解析)';
    out.push(srv);
  }
  return out;
}
const MCP_CONFIG_JSON_MAX_BYTES = 32 * 1024 * 1024;
const MCP_CONFIG_OTHER_MAX_BYTES = 1024 * 1024;
// 解析单个 MCP 配置文件。返回 { servers, error? }。从不抛(缺失/格式错 -> error,供 UI 明示)。
function parseMcpConfigFile(filePath) {
  // hunt2-mcp:~/.claude.json 里 projects 历史动辄几 MB,修前一律 256KB 封顶 → 重度用户的 Claude Code 连接器
  // 永远导不进来。JSON 放宽到 32MB(与该文件的真实规模同档),其它格式 1MB;先 stat 再读,不把超大文件整个读进内存。
  const lower = String(filePath || '').toLowerCase();
  const maxBytes = lower.endsWith('.json') ? MCP_CONFIG_JSON_MAX_BYTES : MCP_CONFIG_OTHER_MAX_BYTES;
  let text;
  try {
    const st = fs.statSync(filePath);
    if (st.isFile() && st.size > maxBytes) return { servers: [], error: `文件过大(>${Math.round(maxBytes / 1048576)}MB,跳过)` };
    text = fs.readFileSync(filePath, 'utf8');
  } catch (e) { return { servers: [], error: '读失败: ' + (e.code === 'ENOENT' ? '文件不存在' : e.message) }; }
  if (lower.endsWith('.json')) {
    let j; try { j = JSON.parse(text); } catch (e) { return { servers: [], error: 'JSON 解析失败: ' + e.message }; }
    const ms = (j && j.mcpServers && typeof j.mcpServers === 'object') ? j.mcpServers : null;
    if (!ms) return { servers: [], error: '未找到 mcpServers 字段' };
    const servers = [];
    for (const [id, raw] of Object.entries(ms)) {
      if (!raw || typeof raw !== 'object') continue;
      const importedType = String(raw.type || raw.transport || (raw.url ? 'http' : 'stdio')).toLowerCase();
      const type = importedType === 'streamable-http' ? 'http' : importedType;
      // 48c:解析即插值规范化(${VAR}/%VAR%),apply 拿到的已是终值。
      // 49c:sse/http 不再是 unsupported —— 映射为远程条目;但 headers 值【不展开】(密钥引用 ${VAR}
      //   原样保留进 config,连接时才从 process.env 展开,防明文落盘)。
      const srv = {
        id: String(id), label: String(id), type, command: _expandMcpVar(String(raw.command || '')),
        args: Array.isArray(raw.args) ? raw.args.map(a => _expandMcpVar(String(a))) : [], env: {}, cwd: _expandMcpVar(String(raw.cwd || '')),
        enabled: raw.enabled !== false,
      };
      for (const key of ['startupTimeoutMs', 'toolTimeoutMs']) {
        const value = Number(raw[key]);
        if (Number.isInteger(value) && value >= 1 && value <= 2147483647) srv[key] = value;
      }
      for (const key of ['enabledTools', 'disabledTools']) if (Array.isArray(raw[key])) srv[key] = raw[key].filter(value => typeof value === 'string');
      if (raw.env && typeof raw.env === 'object') for (const [k, v] of Object.entries(raw.env)) srv.env[k] = _expandMcpVar(String(v));
      if (type === 'sse' || type === 'http') {
        srv.url = String(raw.url || '');
        if (raw.headers && typeof raw.headers === 'object') {
          srv.headers = {};
          for (const [k, v] of Object.entries(raw.headers)) if (typeof v === 'string') srv.headers[k] = v;
        }
        if (typeof raw.bearerTokenEnvVar === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(raw.bearerTokenEnvVar.trim())) srv.bearerTokenEnvVar = raw.bearerTokenEnvVar.trim();
        if (!srv.url) srv.unsupported = '远程条目缺 url';
      }
      servers.push(srv);
    }
    return { servers };
  }
  if (lower.endsWith('.toml') || /\[mcp_servers\./.test(text)) {
    return { servers: _parseTomlMcpServers(text).map(s => ({ ...s, command: _expandMcpVar(s.command), args: s.args.map(_expandMcpVar), env: Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, _expandMcpVar(v)])), cwd: _expandMcpVar(s.cwd) })) };
  }
  return { servers: [], error: '未知格式(需 .json 含 mcpServers,或 .toml 含 [mcp_servers.X])' };
}
// 扫描多个源文件,插值 + 标冲突。返回 { servers, errors }。servers 每条带 source + conflict(撞 config 已有 id)。
async function scanMcpSources(filePaths, config) {
  const servers = [], errors = [];
  const existingIds = new Set((Array.isArray(config && config.externalMcpServers) ? config.externalMcpServers : []).map(s => s && s.id).filter(Boolean));
  for (const fp of filePaths) {
    const r = parseMcpConfigFile(fp);
    for (const s of r.servers) {
      s.source = fp;
      s.conflict = existingIds.has(s.id);
      servers.push(s);
    }
    if (r.error) errors.push({ path: fp, error: r.error });
  }
  return { servers, errors };
}

function safeMcpInventory(config) {
  return resolveExternalMcpServers(config).map(entry => ({
    id: entry.id, label: entry.label || entry.id, command: entry.command, args: mcpArgsForDisplay(entry.args || []),   // 107-S0b:args 显示脱敏(`--token xyz` 一类)
    cwd: entry.cwd || '', envKeys: Object.keys(entry.env || {}),
    // 49c:远程条目无 command,回显 transport+url(headers 键名可见,值永不回显)。
    // 107-S2:url 过 safeUrlForDisplay —— `https://u:p@host` 与 `?api_key=…` 此前经 mcp_list 明文回给模型。
    ...(entry.transport ? { transport: entry.transport, url: safeUrlForDisplay(entry.url || ''), headerKeys: Object.keys(entry.headers || {}) } : {}),
    builtin: entry.id === 'ai-computer-control',
  }));
}

function invalidateMcpRuntime(id) {
  invalidateMcpDropInCache();
  bridgedCatalogCache = { key: '', expiresAt: 0, value: null };
  invalidateBridgedTurnCatalogs();
  if (id) {
    const client = mcpClients.get(id);
    if (client) { try { client.kill(); } catch { /* ignore */ } mcpClients.delete(id); }
    // 55a: kill 正在握手(尚未入 mcpClients)的子进程 -- 否则一个 HANG 初始化的进程会活到 8s rpc 超时,
    // 既成孤儿(toggle 应立即停),又会让后续并发 probe 复用其永挂的 pending Promise 而不重新 spawn。
    const starting = mcpStartingClients.get(id);
    if (starting) { try { starting.kill(); } catch { /* ignore */ } mcpStartingClients.delete(id); }
    mcpClientFailures.delete(id);
    // hunt2-mcp:在途 start 的 Promise 也摘掉 —— 否则紧接着的 getMcpClient 会复用这个已被作废(结果注定 null)的
    // Promise,而不是按新配置重新起一个。
    mcpClientPending.delete(id);
    mcpClientFingerprints.delete(id);
    // 自增代数:在途 start(其 Promise 仍可能被并发 probe await)settle 后据此作废结果——
    // 已 killed 的失败不写冷却(否则 toggle-on 后立刻又命中 60s 冷却不重连)。
    mcpClientGen.set(id, (mcpClientGen.get(id) || 0) + 1);
  }
}

// 55b: toggle/delete 的源守卫。config 源(externalMcpServers 里有该 id)-> null(可操作);
// 内置 desktop / drop-in -> 409 + 人话原因;都没找到 -> 404。toggle 与 delete 共用,防两路判定分歧。
// 117n-M2:从 13b 下沉到 04 —— 工具面的 mcp_configure 也必须走这条护栏,而它住 04,04 -> 13b 是前向边。
// opts.allowMissing:upsert 语义下「本来就没有」是合法的新建,不算错;内置与 drop-in 仍然挡。
function mcpConnectorMutateError(id, config, opts) {
  if (id === 'ai-computer-control') return { status: 409, error: '内置的桌面控制（Ruyi Computer Control）不可在此启停或删除。请到「设置」里的「集成与 MCP」调整开关。' };
  // 如意自己的 MCP server id(ruyi 与旧名 win-claude-workbench)是保留名:新建 / 改写成这个 id 的外部连接器,
  // 生成 MCP 配置时会被静默丢掉,连接器列表里还会出现两个同名项。导入路径早就挡了,这里补上手动新建 / mcp_configure。
  // 已经存在的同名旧条目仍然允许停用 / 删除(allowMissing 只在 upsert 时给)。
  if (opts && opts.allowMissing && isRuyiMcpServerId(id)) return { status: 409, error: `「${id}」是如意自己的 MCP 服务名,不能用作外部连接器的 id;请换一个 id。` };
  const list = (config && Array.isArray(config.externalMcpServers)) ? config.externalMcpServers : [];
  if (list.some(s => s && s.id === id)) return null;
  if (opts && opts.allowMissing && isToolboxServerId(id)) return { status: 409, error: `以 toolbox- 开头的 id 留给扩展组件（「${id}」会和它们混在一起），请换一个 id。` };
  const drop = scanMcpDropIns().find(d => d && d.id === id);
  if (drop) return { status: 409, error: `连接器「${id}」是 drop-in 目录运行时合并的(${drop._dropInFolder}),不可在此启停/删除/改写;请移除对应目录后再试。` };
  if (opts && opts.allowMissing) return null;
  return { status: 404, error: '未找到连接器: ' + id };
}

// 停用/删除遮蔽了同 id drop-in 的 config 条目时的如实告知(resolveExternalMcpServers:config 优先,
// 条目消失/停用后 drop-in 落入清单)。两个动作两句话,别处不要再抄一份。
const MCP_DROPIN_SHADOW_WARNING = {
  remove: '注意:存在同 id 的 drop-in 连接器,删除该 config 条目后 drop-in 版本将生效;如需彻底移除,请同时删除对应 drop-in 目录。',
  disable: '注意:存在同 id 的 drop-in 连接器,停用该 config 条目后 drop-in 版本将生效;如需彻底停用,请移除对应 drop-in 目录。',
};

// ── 117n-M2:MCP 连接器变更的唯一内核 ────────────────────────────────────────────────────────
// 修前同一件事有两处独立实现。HTTP 面(13b 的 POST /api/mcp/connectors/toggle 与
// DELETE /api/mcp/connectors)做了八件事:源守卫 -> 改 list -> 落盘 -> invalidateMcpRuntime ->
// 重生成 .mcp.json -> 删除时记 dismissedMcpIds -> drop-in 遮蔽警告 -> 审计。
// 工具面(mcp_configure -> configureMcpFromTool)只做了其中三件,于是漏了三项副作用:
//   · remove 不记 dismissedMcpIds -> 模型删掉的连接器下次启动被 autoImportClaudeCodeMcp 悄悄加回来;
//   · 不调 generateMcpConfig -> .mcp.json 落后于 config.json,CLI 侧看到的是旧清单;
//   · 没有源守卫(只硬编码挡了 ai-computer-control)-> drop-in 来源的连接器在工具面能改、
//     HTTP 面却拒绝(同一件事两套判据),且零审计。
// 现在两边都调这里,判据与副作用只有一份。op:'set-enabled' | 'remove' | 'upsert'
// (upsert 是工具面专有的写入操作,但走同一条护栏与同一个 generateMcpConfig 收尾)。
// 不收 config 入参:护栏与改 list 必须发生在 mutateConfig 的锁内、基于锁内刚读到的那一份,
// 拿调用方的快照判定等于把丢失更新换个地方留着。
// 返回 { ok:false, status, error } 或 { ok:true, op, id, config, server, removed, warning? }。
async function mutateMcpConnector({ op, id, enabled, server, oneAtATime, by }) {
  const wantId = String(id || '').trim();
  if (!wantId) return { ok: false, status: 400, error: 'id is required' };
  const on = enabled !== false;
  let lost = [];
  const r = await mutateConfig(async (config) => {
    const guard = mcpConnectorMutateError(wantId, config, { allowMissing: op === 'upsert' });
    if (guard) return { abort: { ok: false, status: guard.status, error: guard.error } };
    const list = Array.isArray(config.externalMcpServers) ? config.externalMcpServers.slice() : [];
    const dismissed = Array.isArray(config.dismissedMcpIds) ? config.dismissedMcpIds.slice() : [];
    const idx = list.findIndex(s => s && s.id === wantId);
    if (op === 'set-enabled') {
      list[idx] = { ...list[idx], enabled: on };
    } else if (op === 'set-one-at-a-time') {
      const { oneAtATime: _before, ...rest } = list[idx];
      list[idx] = typeof oneAtATime === 'boolean' ? { ...rest, oneAtATime } : rest;
    } else if (op === 'remove') {
      list.splice(idx, 1);
      // 记入 dismissedMcpIds:启动时 autoImportClaudeCodeMcp 会跳过它,避免「删了又自动回来」。
      // (normalizeConfig 去重;用户经 import-folder/import-config/upsert 显式再导入会从 dismissed 移除。)
      if (!dismissed.includes(wantId)) dismissed.push(wantId);
    } else if (op === 'upsert') {
      // 107-S0b:模型可能把读到的掩码(env／headers 的 ••••、args 的脱敏标记)原样回传 —— 与 POST /api/config 同一条
      // 还原规则:同 id 且启动向量(command／cwd／args,远程为 url)没变才取磁盘真值,否则 sanitize 那道闸清空。
      // 107-S2:远程 url 的显示脱敏(`?api_key=••••cdef`)也在这里对回真值 —— 模型从 mcp_list／
      // steward_config_get 读到的就是脱敏形,原样 upsert 回来是常态。对不回去的(改了一半的掩码)
      // 活不过 sanitize -> 下面那句 400,不会把掩码写进 config.json,也不会把连接器静默改接到别处。
      const clean = sanitizeExternalMcpServer(restoreExternalMcpServerSecrets({ ...mcpUpsertEntry(list[idx], server), id: wantId }, idx >= 0 ? list[idx] : null, collectDisplayUrlRestores(config)));
      if (!clean) return { abort: { ok: false, status: 400, error: 'MCP 配置无效：upsert 至少需要 id 与 command，args 必须是字符串数组。' } };
      // 122-§2.6:用户/工具显式 upsert = 接管这条连接器 —— 清掉来源标记,它从此算 Ruyi 自己的、照常同步回
      // Claude Code。显式删掉(不是让 sanitize 缺省丢弃):调用方可能把读出来的整条 server 原样回传。
      delete clean.origin;
      lost = mcpLostValues(list[idx], clean);
      // 「一次只给一个代理用」只在连接器页面里改;改写连接器的其余部分不动它。
      delete clean.oneAtATime;
      if (typeof list[idx]?.oneAtATime === 'boolean') clean.oneAtATime = list[idx].oneAtATime;
      if (idx >= 0) list[idx] = clean; else list.push(clean);
      // 显式(再)导入覆盖撤销 —— 与 import-folder / import-config/apply 同语义。
      for (let i = dismissed.length - 1; i >= 0; i--) if (dismissed[i] === wantId) dismissed.splice(i, 1);
    } else {
      return { abort: { ok: false, status: 400, error: 'operation 必须是 upsert、remove 或 set-enabled' } };
    }
    config.externalMcpServers = list;
    config.dismissedMcpIds = dismissed;
    return {};
  }, { by });
  if (!r.ok) return r.value;
  const next = r.config;
  if (op === 'set-one-at-a-time') {   // 只影响如意怎么排队,正开着的连接不必断
    logEvent({ kind: 'mcp_connector_one_at_a_time', id: wantId, value: oneAtATime ?? 'auto' });
    return { ok: true, op, id: wantId, config: next };
  }
  invalidateMcpRuntime(wantId); // 杀活客户端 / 清失败冷却:停用后不再重连,启用后可立即重测
  await generateMcpConfig().catch(() => {}); // 与 import 路径一致:启用集变化后再生成 .mcp.json
  const claudeKeeps = await claudeKeepsConnector(next, wantId).catch(() => '');
  void connectorsToClis(next);   // 各家 CLI 自己的设置里那一条跟着走:只动如意写过去的
  const shadowKind = op === 'remove' ? 'remove' : (op === 'set-enabled' && !on ? 'disable' : '');
  const warning = (shadowKind && scanMcpDropIns().some(d => d && d.id === wantId)) ? MCP_DROPIN_SHADOW_WARNING[shadowKind]
    : lost.length ? `这些值没有了,连接器可能连不上:${lost.join('、')}。换了启动命令、参数、工作目录或地址时,原来的密钥不会跟着换过去,换了程序连参数也不带过去;送来的 env、headers 里没写的键也会去掉。请告诉用户要重新填写哪几项。` : null;
  if (op === 'remove') logEvent({ kind: 'mcp_connector_delete', id: wantId });
  else if (op === 'set-enabled') logEvent({ kind: 'mcp_connector_toggle', id: wantId, enabled: on });
  else logEvent({ kind: 'mcp_connector_upsert', id: wantId });
  return { ok: true, op, id: wantId, config: next, removed: op === 'remove',
    server: (next.externalMcpServers || []).find(s => s && s.id === wantId) || null,
    ...(warning ? { warning } : {}), ...(claudeKeeps ? { claudeKeeps } : {}) };
}

// 工具面入口(mcp_configure)。117n-M2 起只剩「工具形状 + set-browser」,连接器三操作全部转
// mutateMcpConnector。第二个参数 currentConfig 保留在签名里只为兼容既有调用点(12-tool-dispatch),
// 【有意不再使用】:落盘前的读必须发生在 mutateConfig 的锁内,回合起点的快照到这里已可能陈旧。
// 把 args 字符串按 shell 口径切开(空白分隔,单/双引号成组,不处理反斜杠转义 —— Windows 路径里全是反斜杠)。
function splitMcpArgsString(text) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3]));
  return out;
}
// 外部 MCP 连接器 id 的合法形(与 upsert 落盘文件名/CLI 键名兼容;含空格/斜杠/.. 的 id 会让 .mcp.json 键与路径判断出岔子)。
const MCP_CONNECTOR_ID_RE = /^[A-Za-z0-9_.-]{1,64}$/;
// set-browser 的入参校验与合并 —— 修前对非法输入一律静默改写成默认值还回 ok:true(mode:'bogus' 存成 system、
// 缺 browser 对象把自定义的 executable/cdpUrl 重置、cdpUrl:'not a url' 原样落盘、custom 没有 executable 也存)。
// 现在:只改显式给出的字段(其余沿用磁盘上的现值);任何一项不合法就整次拒绝并点名允许值。返回 { error } 或 { browser }。
function validateBrowserTargetPatch(raw, current) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).length) {
    return { error: `set-browser 需要 browser 对象:{mode: ${BROWSER_AUTOMATION_MODES.join('|')}, executable?, cdpUrl?}` };
  }
  const next = { ...(current || {}) };
  if (raw.mode !== undefined) {
    const mode = String(raw.mode).trim().toLowerCase();
    if (!BROWSER_AUTOMATION_MODES.includes(mode)) return { error: `browser.mode 无效:${JSON.stringify(raw.mode)};允许值 ${BROWSER_AUTOMATION_MODES.join(' / ')}` };
    next.mode = mode;
  }
  if (raw.executable !== undefined) {
    if (typeof raw.executable !== 'string') return { error: 'browser.executable 必须是字符串(浏览器可执行文件路径)' };
    next.executable = raw.executable.trim();
  }
  if (raw.cdpUrl !== undefined) {
    const url = typeof raw.cdpUrl === 'string' ? raw.cdpUrl.trim() : '';
    let ok = false;
    try { ok = /^(https?|wss?):$/.test(new URL(url).protocol); } catch { ok = false; }
    if (!ok) return { error: `browser.cdpUrl 不是合法地址:${JSON.stringify(raw.cdpUrl)};需要 http(s):// 或 ws(s):// 开头,如 http://127.0.0.1:9222` };
    next.cdpUrl = url;
  }
  if (next.mode === 'custom' && !String(next.executable || '').trim()) return { error: "browser.mode 为 custom 时必须同时给出 executable(浏览器可执行文件的完整路径)" };
  return { browser: { mode: next.mode, executable: next.executable, cdpUrl: next.cdpUrl } };
}

// 工具面入口(mcp_configure)。117n-M2 起只剩「工具形状 + set-browser」,连接器三操作全部转
// mutateMcpConnector。第二个参数 currentConfig 保留在签名里只为兼容既有调用点(12-tool-dispatch),
// 【有意不再使用】:落盘前的读必须发生在 mutateConfig 的锁内,回合起点的快照到这里已可能陈旧。
async function configureMcpFromTool(args, currentConfig) {
  void currentConfig; // 见上:有意不用
  const operation = String(args && args.operation || '').trim();
  if (operation === 'set-browser') {
    // 校验与合并都在 mutateConfig 的锁内、基于锁内刚读到的那份现值(同连接器写入的纪律)。
    const r = await mutateConfig(async (config) => {
      const checked = validateBrowserTargetPatch(args && args.browser, config.browserAutomation);
      if (checked.error) return { abort: { ok: false, operation, error: checked.error } };
      config.browserAutomation = checked.browser;
      return {};
    }, { by: 'assistant' });
    if (!r.ok) return r.value;
    invalidateMcpRuntime('ai-computer-control');
    return { ok: true, operation, browserAutomation: r.config.browserAutomation,
      note: '浏览器目标已保存；当前桌面 MCP 连接已刷新，下一次工具发现会按新策略启动。' };
  }
  const id = String(args && (args.id || (args.server && args.server.id)) || '').trim();
  if (!id || id === 'ai-computer-control') return { ok: false, error: '外部 MCP 需要有效的服务 ID。内置的桌面控制（Ruyi Computer Control）仅允许用 set-browser 调整浏览器目标。' };
  if (operation !== 'upsert' && operation !== 'remove' && operation !== 'set-enabled') {
    return { ok: false, error: 'operation 必须是 upsert、remove、set-enabled 或 set-browser' };
  }
  let server = (args && args.server) || null;
  if (operation === 'upsert') {
    // 新建/改写的入口形状校验(remove / set-enabled 不卡:历史导入的 id 可能带别的字符,照样要能停用/删除)。
    if (!MCP_CONNECTOR_ID_RE.test(id)) return { ok: false, operation, id, error: 'MCP id 只能含字母、数字、下划线、点和连字符(1-64 个字符),不能含空格或斜杠。' };
    if (server !== null && (typeof server !== 'object' || Array.isArray(server))) return { ok: false, operation, id, error: 'server 必须是对象:{command, args[], cwd, env{}, enabled},远程连接器用 {transport, url}' };
    if (server && server.args !== undefined) {
      // args 给成一个字符串(模型常这么写)修前被静默存成 [];按 shell 口径切开,数组里混进非字符串则拒绝。
      if (typeof server.args === 'string') server = { ...server, args: splitMcpArgsString(server.args) };
      else if (!Array.isArray(server.args) || server.args.some(a => typeof a !== 'string')) return { ok: false, operation, id, error: 'server.args 必须是字符串数组(或一个按空格切分的字符串)。' };
    }
  }
  const r = await mutateMcpConnector({ op: operation, id, enabled: args && args.enabled, server, by: 'assistant' });
  if (!r.ok) return { ok: false, operation, id, error: r.error };
  const saved = r.server;
  return { ok: true, operation, id, removed: r.removed, ...(r.warning ? { warning: r.warning } : {}),
    server: saved ? { id: saved.id, label: saved.label, command: saved.command, args: mcpArgsForDisplay(saved.args), cwd: saved.cwd, enabled: saved.enabled, envKeys: Object.keys(saved.env || {}) } : null,   // 107-S0b:args 显示脱敏
    note: '配置已原子保存并刷新工具目录；若工具仍不可用，请读取 MCP 列表与启动诊断。' + (saved && saved.enabled === false && operation === 'upsert' ? '这个连接器仍是停用的;要用它,再用 set-enabled 启用。' : '')
      + (r.claudeKeeps ? `Claude Code 自己的设置里${r.claudeKeeps === 'values' ? '那一条同名的还是原来的内容' : '还有同名的一条'},不能确定是如意写的,所以没有动;Claude 线程用的仍是它。请如实告诉用户。` : '') };
}

// 审计 A14:桥接子进程在一次调用中途退出(崩溃 / 被外部杀 / OOM)。返回给模型的错误说明是哪个工具、哪个组件、退出码、
// 是否会自动重启以及重试口径 —— 修前只有「mcp child exited」,模型无从判断是自己的参数错还是环境坏了。
function mcpChildExitResult(client, toolName, info) {
  const id = client && client.id ? String(client.id) : 'mcp';
  const isDesktop = id === 'ai-computer-control';
  const who = isDesktop ? 'Ruyi Computer Control' : `MCP server '${id}'`;
  const how = `code ${info && info.code != null ? info.code : 'null'}${info && info.signal ? `, signal ${info.signal}` : ''}`;
  const tail = info && info.stderrTail && !client?._heardWords ? ` Last stderr: ${info.stderrTail.replace(/\s+/g, ' ').slice(-300)}` : '';
  return {
    ok: false, code: 'mcp-child-exited', retryable: true, serverId: id, tool: String(toolName || ''),
    error: `tool '${toolName}' was interrupted: the ${who} process exited unexpectedly (${how}). It restarts automatically on the next call: retry the call once; any state it held in memory (open browser pages, recording, thinking chain) is lost, and if the same call kills it again, stop retrying and report the failure.${tail}`,
  };
}
// 审计 A14:getBridgedClient 返回 null 时的说明 —— 带上上一次启动失败的原因与冷却剩余,而不是一句「not available」。
function bridgedServerUnavailableMessage(serverId) {
  const base = `bridged MCP server '${serverId}' is not available`;
  const fail = mcpClientFailures.get(serverId);
  if (!fail) return `${base} (it could not be started or has no launch command configured)`;
  const leftSec = Math.max(0, Math.ceil((MCP_FAILURE_COOLDOWN_MS - (Date.now() - fail.at)) / 1000));
  return `${base}: the last start failed: ${String(fail.error || 'unknown error').slice(0, 300)}. ${leftSec > 0 ? `It will be retried automatically in about ${leftSec}s.` : 'It will be retried on the next call.'} Use another tool meanwhile.`;
}
// Get (lazily starting) a live client for one server entry, or null if it can't start. Caches failures.
// 49c:按 entry.transport 选客户端类 —— sse/http 走 McpHttpClient(无进程,远程连接),其余走 stdio。
async function getMcpClient(entry) {
  reconcileMcpEntryFingerprint(entry);
  const existing = mcpClients.get(entry.id);
  if (existing && !existing.dead) return existing;
  if (existing && existing.dead) mcpClients.delete(entry.id);
  const fail = mcpClientFailures.get(entry.id);
  if (fail && (Date.now() - fail.at) < MCP_FAILURE_COOLDOWN_MS) return null;   // in cooldown
  // 55a: 并发互斥 -- 同一 entry.id 的并发 getMcpClient 复用同一个 start Promise。probeMcpConnector 的
  // start race-timeout(可低至 2s)先于 getMcpClient 的 8s rpc 超时返回,若无互斥,第二次 probe 会 spawn
  // 第二个子进程;两个都成功时第一个子进程成孤儿(child.unref 只防阻止退出不杀进程,持有句柄/端口/锁)。
  if (mcpClientPending.has(entry.id)) return mcpClientPending.get(entry.id);
  const gen = (mcpClientGen.get(entry.id) || 0);
  const p = (async () => {
    // 组件可能在这一轮开始之后被停用(或打开了隐私保护),而这一轮还拿着旧配置:起新进程之前按【现在】的配置再认一次。
    if (entry._toolbox && !resolveServerById(await readConfig(), entry.id)) return null;
    const client = (entry.transport === 'sse' || entry.transport === 'http') ? new McpHttpClient(entry) : new McpStdioClient(entry);
    // keptAs before the start: the list belongs to the program that is started now, whatever replaces it meanwhile.
    if (entry._toolbox) Object.assign(client, { toolbox: true, hyperlink: RuyiHyperLink.speaks(entry.id), keptAs: keptToolsKey(entry) });
    mcpStartingClients.set(entry.id, client);
    try {
      await client.start();
      // 启动期间被 invalidateMcpRuntime 作废(配置变更/toggle):丢弃结果,不登记为活客户端,也不写失败冷却。
      if ((mcpClientGen.get(entry.id) || 0) !== gen) { try { client.kill(); } catch { /* ignore */ } return null; }
      mcpClients.set(entry.id, client);
      mcpClientFailures.delete(entry.id);
      return client;
    } catch (e) {
      // 被 invalidate kill 的在途启动:不写冷却(用户期望 toggle-on 后可立即重连)。
      if ((mcpClientGen.get(entry.id) || 0) !== gen) return null;
      mcpClientFailures.set(entry.id, { at: Date.now(), error: (e && e.message) || String(e) });
      logEvent({ kind: 'mcp_bridge_start_failed', serverId: entry.id, error: (e && e.message) || String(e) });
      return null;
    } finally {
      if (mcpStartingClients.get(entry.id) === client) mcpStartingClients.delete(entry.id);
    }
  })();
  mcpClientPending.set(entry.id, p);
  // 只摘自己那一个:invalidate 之后别人可能已经放进了新的在途 Promise。
  try { return await p; } finally { if (mcpClientPending.get(entry.id) === p) mcpClientPending.delete(entry.id); }
}

// Kill every live bridged client (called on process exit / cleanup).
function killAllMcpClients() {
  for (const [, c] of mcpClients) { try { c.kill(); } catch { /* ignore */ } }
  mcpClients.clear();
  // hunt2-mcp:还在握手的也要杀 —— 修前退出时它们不在 mcpClients 里,子进程成孤儿(unref 过,不拦退出)。
  for (const [, c] of mcpStartingClients) { try { c.kill(); } catch { /* ignore */ } }
  mcpStartingClients.clear();
}

// 47b:桥客户端获取的统一入口 —— 活则直给;死/缺则按 config 的服务器条目经 getMcpClient 惰性重 spawn。
// 此前三处分发点(12-tool-dispatch / 08 / 09)直接 mcpClients.get,47b 超时杀客户端后永远 'not available'
// 无法自愈;统一走这里后,"超时杀 → 下次调用自动重连"的契约闭环。
async function getBridgedClient(serverId, config) {
  const live = mcpClients.get(serverId);
  if (live && !live.dead) return live;
  const entry = await findServerById(config || await readConfig(), serverId);
  if (!entry || (!entry.command && !entry.url)) return null; // 49c:远程条目无 command,认 url
  return getMcpClient(entry);
}
// A tool that was offered from the kept list (toolsMeanwhile). The call waits here for its component, before anybody judges it or
// asks the user, so that everything after this goes by what the component says now. The wait ends with the start itself (each
// question of a start has 8 s) or with Stop. null = go on. Otherwise the answer for the model: nothing was done.
async function keptToolArrives(route, name, input, config, signal) {
  const bridge = resolveBridge(route, unwrapToolInvokeCall({ name, input }).name);
  if (!bridge?.kept) return null;
  const component = scanToolboxComponents().find(c => 'toolbox-' + c.id === bridge.serverId);
  const own = component?.name || bridge.serverId, en = component?.nameEn || own;
  let client;
  try { client = await mcpUnlessStopped(getBridgedClient(bridge.serverId, config).catch(() => null), signal); }
  catch { return { ok: false, code: 'stopped', error: '已停止,没有执行。/ Stopped. Nothing was done.' }; }
  if (!client) return { ok: false, code: 'component-not-started', error: `「${own}」没有启动成功,这次没有执行。/ ${en} did not start. Nothing was done. (${bridgedServerUnavailableMessage(bridge.serverId)})` };
  if (client.tools.some(t => t?.name === bridge.toolName)) return null;
  const now = client.tools.map(t => t?.name).filter(Boolean).slice(0, 40).join(', ') || '-';
  return { ok: false, code: 'tool-gone', error: `「${own}」现在没有 ${bridge.toolName} 这个工具了,这次没有执行。现在有:${now}。/ ${en} no longer has the tool ${bridge.toolName}. Nothing was done. It has now: ${now}.` };
}

// Stable, reversible-ish server-id sanitizer for the bridged tool-name prefix. Non [A-Za-z0-9_] -> _.
function sanitizeServerId(id) { return String(id || '').replace(/[^A-Za-z0-9_]/g, '_'); }
// hunt2-mcp:provider 的函数名只收 ^[a-zA-Z0-9_-]{1,64}$。修前前缀冲突(my-srv 与 my_srv 都成 my_srv)时后到的
// 服务器工具被静默丢掉;工具名里带 . / 空格或总长超 64 的,整批请求被 provider 400 拒掉。
// 前缀冲突:先到者(desktop 在最前)保留原前缀,后到者加 id 的短哈希;名字非法字符转 _,超长截断并补哈希保唯一。
function mcpShortHash(text) { return crypto.createHash('sha1').update(String(text), 'utf8').digest('hex').slice(0, 6); }
function bridgedToolFunctionName(prefix, toolName) {
  const raw = `${prefix}__${String(toolName).replace(/[^A-Za-z0-9_-]/g, '_')}`;
  if (raw.length <= 64 && !/[^\x00-\x7f]/.test(toolName)) return raw;   // 中文名的「查询」「删除」都成了「__」:也补哈希,不然后一个从清单里消失
  return raw.slice(0, 57) + '_' + mcpShortHash(`${prefix}__${toolName}`);
}

// 连接器自报的参数结构常常不合规:漏写最外层 type、最外层就是 anyOf / oneOf、type 写成 "datetime"、required 写在字段里……
// Anthropic Messages 会为其中一个工具拒收整份请求(OpenAI 官方端点也拒最外层的 anyOf);修前一回合的工具因此一件不剩。
// 发出去之前改成合规的:说法尽量保留,拿不准的放宽 —— 参数对不对,连接器自己还会再查一遍。没有要改的就原样返回同一个对象。
const SCHEMA_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);
const SCHEMA_TYPE_ALIASES = Object.freeze({ int: 'integer', int32: 'integer', int64: 'integer', long: 'integer', float: 'number', double: 'number', decimal: 'number', bool: 'boolean', str: 'string', text: 'string',
  date: 'string', datetime: 'string', time: 'string', file: 'string', path: 'string', uri: 'string', url: 'string', uuid: 'string', enum: 'string', dict: 'object', map: 'object', json: 'object', list: 'array', tuple: 'array', none: 'null' });
const isSchemaObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
function conformingSchemaNode(node, depth) {
  if (node === true || !isSchemaObject(node)) return {};
  if (depth > 24) return {};
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === 'type') {
      const types = [...new Set([].concat(value).map(t => { const name = String(t).toLowerCase(); return SCHEMA_TYPES.has(name) ? name : SCHEMA_TYPE_ALIASES[name] || ''; }).filter(Boolean))];
      if (types.length) out.type = Array.isArray(value) && types.length > 1 ? types : types[0];
    } else if (['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'].includes(key)) {
      if (isSchemaObject(value)) out[key] = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, conformingSchemaNode(child, depth + 1)]));
    } else if (key === 'items') {
      if (Array.isArray(value)) { out.prefixItems = value.map(child => conformingSchemaNode(child, depth + 1)); if (!out.prefixItems.length) delete out.prefixItems; }
      else out.items = typeof value === 'boolean' ? value : conformingSchemaNode(value, depth + 1);
    } else if (['anyOf', 'oneOf', 'allOf', 'prefixItems'].includes(key)) {
      if (Array.isArray(value) && value.length) out[key] = value.map(child => conformingSchemaNode(child, depth + 1));
    } else if (['not', 'if', 'then', 'else', 'contains', 'propertyNames'].includes(key)) {
      if (isSchemaObject(value)) out[key] = conformingSchemaNode(value, depth + 1);
    } else if (['additionalProperties', 'unevaluatedProperties', 'unevaluatedItems', 'additionalItems'].includes(key)) {
      if (key !== 'additionalItems') out[key] = typeof value === 'boolean' ? value : conformingSchemaNode(value, depth + 1);
    } else if (key === 'required') {
      if (Array.isArray(value)) { const names = [...new Set(value.filter(name => typeof name === 'string'))]; if (names.length) out.required = names; }
    } else if (key === 'enum') {
      if (Array.isArray(value) && value.length) out.enum = value;
    } else if (['exclusiveMinimum', 'exclusiveMaximum'].includes(key)) {
      if (typeof value === 'number') out[key] = value;   // 旧草案的 true / false 写法不认
    } else if (['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties'].includes(key)) {
      if (Number.isFinite(value)) out[key] = value;
    } else if (['description', 'title', 'pattern', 'format', '$ref', '$id', '$anchor', '$comment', '$schema'].includes(key)) {
      if (typeof value === 'string') out[key] = value;
    } else out[key] = value;
  }
  // 「required: true」写在字段自己身上的(OpenAPI 2 的习惯):挪到上一层的名单里。
  const flagged = isSchemaObject(node.properties) ? Object.entries(node.properties).filter(([, child]) => isSchemaObject(child) && child.required === true).map(([name]) => name) : [];
  if (flagged.length) out.required = [...new Set([...(out.required || []), ...flagged])];
  return out;
}
// 本地指针(#/$defs/X、#/components/schemas/X)指的那一份;指到外面的、找不到的返回 null。
function schemaPointerTarget(root, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return null;
  let at = root;
  for (const part of ref.slice(2).split('/')) {
    let name = part; try { name = decodeURIComponent(part); } catch { /* 原样 */ }
    name = name.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!at || typeof at !== 'object' || !Object.hasOwn(at, name)) return null;
    at = at[name];
  }
  return isSchemaObject(at) ? at : null;
}
// 同一个字段在几种写法里各有说法:取值能并就并(action 是 create 或 delete),不能并就两种都收。
function eitherSchema(a, b) {
  if (require('node:util').isDeepStrictEqual(a, b)) return a;
  const values = node => (Object.hasOwn(node, 'const') ? [node.const] : Array.isArray(node.enum) ? node.enum : null);
  const one = values(a), other = values(b);
  if (one && other) {
    const { const: _one, ...first } = a, types = [...new Set([].concat(a.type || [], b.type || []))];
    return { ...first, ...(types.length ? { type: types.length > 1 ? types : types[0] } : {}), enum: [...new Set([...one, ...other])] };
  }
  const forms = node => (Array.isArray(node.anyOf) && Object.keys(node).every(key => key === 'anyOf' || key === 'description') ? node.anyOf : [node]);
  const all = [...forms(a)];
  for (const form of forms(b)) if (!all.some(row => require('node:util').isDeepStrictEqual(row, form))) all.push(form);
  return { ...(a.description || b.description ? { description: a.description || b.description } : {}), anyOf: all };
}
// 一份写法里有哪些字段、哪些必填、哪些是几选一(forms:每组几种写法的一句话)。指针带环、层数过深的停下来,open = 还有没展开的。
function schemaFields(node, root, depth, seen = []) {
  const flat = { properties: { ...(isSchemaObject(node.properties) ? node.properties : {}) }, required: Array.isArray(node.required) ? [...node.required] : [], forms: [], description: node.description || '', open: false, merged: false };
  const both = part => {   // 同时成立:自己写明的优先,其余补上
    for (const [name, child] of Object.entries(part.properties)) flat.properties[name] = Object.hasOwn(flat.properties, name) ? { ...child, ...flat.properties[name] } : child;
    flat.required = [...new Set([...flat.required, ...part.required])];
    flat.forms.push(...part.forms); flat.description ||= part.description; flat.open ||= part.open; flat.merged = true;
  };
  if (depth > 8) { flat.open = true; return flat; }
  if (node.$ref) {
    const target = seen.includes(node.$ref) ? null : schemaPointerTarget(root, node.$ref);
    if (target) both(schemaFields(target, root, depth + 1, [...seen, node.$ref])); else flat.open = true;
  }
  for (const part of Array.isArray(node.allOf) ? node.allOf : []) both(schemaFields(part, root, depth + 1, seen));
  for (const key of ['anyOf', 'oneOf']) {
    if (!Array.isArray(node[key])) continue;
    const forms = node[key].filter(form => form.type !== 'null').map(form => schemaFields(form, root, depth + 1, seen));
    if (!forms.length) continue;
    flat.merged = true; flat.open ||= forms.some(form => form.open); flat.forms.push(...forms.flatMap(form => form.forms));
    const fields = {};
    for (const form of forms) for (const [name, child] of Object.entries(form.properties)) fields[name] = Object.hasOwn(fields, name) ? eitherSchema(fields[name], child) : child;
    for (const [name, child] of Object.entries(fields)) flat.properties[name] = Object.hasOwn(flat.properties, name) ? { ...child, ...flat.properties[name] } : child;
    const always = forms[0].required.filter(name => forms.every(form => form.required.includes(name)));
    // 每种写法一句:定死取值的字段写成 action=create,再列这一种还要的字段。每一种都要、又没定死取值的不用重复说。
    const fixed = (form, name) => { const child = form.properties[name]; return isSchemaObject(child) ? (Object.hasOwn(child, 'const') ? child.const : Array.isArray(child.enum) && child.enum.length === 1 ? child.enum[0] : undefined) : undefined; };
    const said = forms.map(form => [...new Set([...form.required, ...Object.keys(form.properties)])]
      .map(name => (fixed(form, name) !== undefined ? name + '=' + String(fixed(form, name)).slice(0, 60) : form.required.includes(name) && !always.includes(name) ? name : '')).filter(Boolean).join(' + '));
    const wanted = [...new Set(said.filter(Boolean))];
    if (wanted.length > 1) flat.forms.push(wanted);
    flat.required = [...new Set([...flat.required, ...always])];
  }
  return flat;
}
function conformingToolSchema(schema) {
  if (!isSchemaObject(schema)) return { type: 'object', properties: {} };
  let out;
  try { out = conformingSchemaNode(schema, 0); } catch { return { type: 'object', properties: {} }; }
  // 最外层只许是一个 object:指针、allOf、几选一都展开,合成一份字段表,各自要哪些字段写进说明。
  if (out.$ref || out.allOf || out.anyOf || out.oneOf) {
    const flat = schemaFields(out, out, 0);
    out.properties = flat.properties;
    if (flat.required.length) out.required = flat.required; else delete out.required;
    if (flat.forms.length) out.description = [out.description || flat.description, ...flat.forms.map(forms => 'Give one of: ' + forms.slice(0, 12).join(', or ') + '.')].filter(Boolean).join(' ');
    else if (!out.description && flat.description) out.description = flat.description;
    if (flat.open) out.additionalProperties = true; else if (out.additionalProperties === false && flat.merged) delete out.additionalProperties;
  }
  for (const key of ['allOf', 'anyOf', 'oneOf', 'not', 'enum', 'const', 'if', 'then', 'else', '$ref']) delete out[key];
  out = { ...out, type: 'object', properties: isSchemaObject(out.properties) ? out.properties : {} };
  if (out.required) { out.required = out.required.filter(name => Object.hasOwn(out.properties, name)); if (!out.required.length) delete out.required; }
  return require('node:util').isDeepStrictEqual(out, schema) ? schema : out;
}

// v0.7d line 2: collect bridged tools for THIS turn (once). Returns { tools:[openai fn schema], route }.
// route maps bridgedName -> { serverId, toolName }. Any server that fails to start/list is skipped;
// never throws, never blocks the main flow.
let bridgedCatalogCache = { key: '', expiresAt: 0, value: null };
// 150 S4:回合入口按 key 记的最近几份目录(与 bridgedCatalogCache 同时写、同时作废)。单槽缓存在两把 key 之间来回覆盖时
// (桌面组件探测在飞时回合用的 key 不含它、能力探测那一路的 key 含它),回合入口每次都落空、每次都等一轮;这里多记几把。
// 只按 key 精确取,key 由本回合 config 现算 —— 不会把别的配置下的目录给本回合。上限 4 把,先进先出。
const bridgedTurnCatalogs = new Map();   // key -> { expiresAt, value }
// 作废代数:invalidateMcpRuntime / tools/list_changed 一作废,作废之前起跑、之后才收尾的扫描不许把旧清单写回缓存,
// 在飞表与「桌面探测在飞时的 key」一并清掉(后来的回合不再共用那次旧扫描、不再沿用旧的不带桌面的目录)。
let bridgedCatalogGeneration = 0;
function invalidateBridgedTurnCatalogs() {
  bridgedCatalogGeneration += 1;
  bridgedTurnCatalogs.clear();
  bridgedCatalogInflights.clear();
  bridgedDesktopPendingKeys.clear();
}
function rememberBridgedCatalog(key, expiresAt, value, generation = bridgedCatalogGeneration, incomplete = false) {
  if (generation !== bridgedCatalogGeneration) return;
  bridgedCatalogCache = { key, expiresAt, value, incomplete };
  bridgedTurnCatalogs.delete(key);
  bridgedTurnCatalogs.set(key, { expiresAt, value, incomplete });
  while (bridgedTurnCatalogs.size > 4) bridgedTurnCatalogs.delete(bridgedTurnCatalogs.keys().next().value);
}
// 整体扫描时限:getCapabilities 冷启动(网络探测 + 全量 MCP 扫描)不能无限期阻塞 —— 本机 ~/.claude.json
// 可能导入 10+ 个 MCP(含挂起桩 stdio-hang),串行 listTools 实测可达 18.9s,远超 /api/capabilities 的
// HTTP 超时(e2e 8s)。到点返回已收集的部分结果,不因单个慢/挂 MCP 拖死整次探测。
// 单个 MCP 的握手预算:start() 内部 initialize + tools/list 各 8s 上限,挂起桩(stdio-hang)串行可吃满 16s。
// 扫描期对每个 entry 用该预算 race,超时即跳过该 MCP —— 扫描不被单桩拖死,慢 MCP 的下次调用再补(有 60s 冷却)。
const BRIDGED_ENTRY_START_TIMEOUT_MS = Number(process.env.WCW_BRIDGED_ENTRY_START_TIMEOUT_MS) || 3500;   // env 仅为测试缝(unit/bridged-catalog-incomplete)
// 整体扫描时限:getCapabilities 冷启动(网络探测 + 全量 MCP 扫描)不能无限期阻塞 —— 本机 ~/.claude.json
// 可能导入 10+ 个 MCP,串行扫描实测可达 18.9s,远超 /api/capabilities 的 HTTP 超时(e2e 8s)。
// 到点返回已收集的部分结果,不因单个慢/挂 MCP 拖死整次探测。
const BRIDGED_CATALOG_SCAN_TIMEOUT_MS = 8000;

async function collectBridgedTools(config, force = false, resolvedEntries = null) {
  if (!config || config.bridgeExternalToolsToProvider === false) return { tools: [], route: {} };
  if (!resolvedEntries) await awaitDesktopMcpKnown(config);   // 没给清单的调用方要当场的答案:不自己同步探
  const entries = resolvedEntries || resolveExternalMcpServers(config);
  const cacheKey = bridgedCatalogKey(entries, config);
  if (!force && bridgedCatalogCache.value && bridgedCatalogCache.key === cacheKey && Date.now() < bridgedCatalogCache.expiresAt) {
    return bridgedCatalogCache.value;
  }
  // 残缺目录不进长缓存(审计 A3)之后,启动期一阵并发请求(状态轮询 / 能力探测 / 首回合)会各自重扫、各自再等一轮
  // 启动竞速:同一 key 的扫描在飞时直接共用它;force 照旧另起。
  const sameKeyInflight = bridgedCatalogInflights.get(cacheKey);
  if (!force && sameKeyInflight) return sameKeyInflight.promise;
  const scanState = { collected: new Array(entries.length).fill(undefined) };
  const promise = collectBridgedToolsScan(config, entries, cacheKey, scanState, bridgedCatalogGeneration);
  // turnWaited: 回合至多陪这次扫描等到这一刻,从扫描起跑算(collectBridgedToolsForTurn)。
  if (!force) bridgedCatalogInflights.set(cacheKey, { key: cacheKey, promise, entries, scanState, turnWaited: new Promise(resolve => AwakeTime.after(BRIDGED_TURN_WAIT_MS, resolve)) });
  try { return await promise; }
  finally { if (bridgedCatalogInflights.get(cacheKey)?.promise === promise) bridgedCatalogInflights.delete(cacheKey); }
}
const bridgedCatalogInflights = new Map();   // key -> { key, promise, entries, scanState, turnWaited }:同一 key 的目录扫描在飞时共用
// 残缺目录也短暂缓存 1 s:吸收紧挨着的一串调用,又不耽误慢起来的 MCP 在下一次(>1 s 后)被补进目录。
const BRIDGED_CATALOG_INCOMPLETE_TTL_MS = 1000;
// 150 S4:provider 回合入口的桥接目录 —— 先用旧值、后台刷新;慢 MCP 只在回合边界补进工具表。
//   · 同一 key(= 本回合 config 解析出的条目集合 + 各条目指纹)的目录在缓存里(新鲜、过期、或残缺的那 1 s 短缓存过了期)
//     → 立刻用它,过期 / 残缺就顺手起一次后台重扫(collectBridgedTools 自带在飞去重),本回合不等慢的那个 MCP 握手。
//   · 缓存里没有这个 key(开机首条、配置刚改过)→ 共用 / 起一次扫描,至多等 BRIDGED_TURN_WAIT_MS(正常起得来的 MCP —— 本机 node
//     桩数百毫秒、ACC 一两秒 —— 这一回合就有;挂住的那个只让这一回合多等这一段,之后的回合走上一条立刻答);到点还没扫完就按
//     「此刻已经起来的条目」拼一份(与完整目录同一个拼法),扫描在后台照常跑完、写进缓存,下一回合起来的那几个就进了工具表。
//     回合内工具表只在回合开头定一次(09 runOpenAiTurn),不中途变。
// 权限不放宽:key 由本回合的 config 现算 —— 删掉 / 停用 / 改了过滤表的 MCP 让 key 变掉,旧目录就不会被拿来用;
// 回合还会再按本回合 config 过一遍 dropPolicyDisabledBridgedTools。旧目录只可能比当前「少」(慢 MCP 还没进来),
// 不会「多」出当前配置里已经没有的条目。修前回合入口直接 await collectBridgedTools:某个 MCP 3.5 s 内没起来,
// 每回合都要等它一轮(150 §2.1)。
const BRIDGED_TURN_WAIT_MS = Number(process.env.WCW_BRIDGED_TURN_WAIT_MS) || 1500;   // env 仅为测试缝
const BRIDGED_INCOMPLETE_RESCAN_WAIT_MS = 300;
// 桌面组件(ACC)的 Python 探测缓存是冷的(开机,或距上次探测超过它自己的记忆期 —— 128f-③ desktopMcpDetectionPending 判据)时,
// 回合入口不同步探它(同步那支是 spawnSync,冷缓存实测 ~2 s,把整个事件循环钉住),而是:
//   · 本进程里解析出过桌面条目、且决定它形状的配置没变 → 先用上一次解析出的那一份(先用旧值;异步预热在后台刷新探测缓存);
//   · 从没解析出过(冷启动)→ 按「桌面组件还没起来」:桌面条目不在,与它等价 / 同 id 的外部条目也一并不进(不让它们趁机冒出来
//     顶替)。只少不多;异步预热跑完,下一回合的 key 里就有它。
let lastResolvedDesktopEntry = null;   // { sig, entry }:resolveExternalMcpServers 最近一次解析出的桌面条目(只在本进程内存)
function desktopEntrySignature(config) {
  return JSON.stringify([config && config.desktopMcp || null, config && config.browserAutomation || null, legacyAccMemoryMigrationComplete()]);
}
function resolveExternalMcpServersForTurn(config) {
  if (!desktopMcpDetectionPending(config)) return resolveExternalMcpServers(config);
  const others = resolveExternalMcpServers({ ...config, desktopMcp: { ...(config.desktopMcp || {}), enabled: false } })
    .filter(entry => entry.id !== 'ai-computer-control' && !isEquivalentDesktopAccServer(entry));
  const memo = lastResolvedDesktopEntry;
  if (memo && memo.sig === desktopEntrySignature(config)) return [memo.entry, ...others];
  rememberDesktopPendingKey(bridgedCatalogKey(others, config));
  return others;
}
// 桌面探测在飞时按「桌面组件还没起来」解析出的那几把 key(上限 8)。探测落定后 key 里多出桌面条目 —— 这不是配置变了,而是
// 桌面组件那一格刚有答案:回合入口先接着用不带它的那份目录(条目是当前 key 的真子集,只少不多),带它的那把在后台扫,
// 下一回合进工具表(慢 MCP 只在回合边界补进)。新配上的 MCP 不走这条:它的 key 不在这张表里,照旧给 1.5 s 起动窗口。
const bridgedDesktopPendingKeys = new Set();
function rememberDesktopPendingKey(key) {
  bridgedDesktopPendingKeys.delete(key); bridgedDesktopPendingKeys.add(key);
  while (bridgedDesktopPendingKeys.size > 8) bridgedDesktopPendingKeys.delete(bridgedDesktopPendingKeys.keys().next().value);
}
function bridgedCatalogKey(entries, config) { return JSON.stringify([RuyiHyperLink.enabled(config), ...entries.map(e => [e.id, mcpEntryFingerprint(e)])]); }
function cachedBridgedCatalog(key) {
  const hit = bridgedCatalogCache.value && bridgedCatalogCache.key === key ? bridgedCatalogCache : bridgedTurnCatalogs.get(key);
  return hit && hit.value ? hit : null;
}
// How many tools of a catalogue belong to a program that runs; the others are from a kept list.
const liveBridgedTools = catalog => Object.values(catalog.route).filter(target => !target.kept).length;
// A catalogue that lacks a connector is used again for a second. Has the connector come since? What runs now tells, nobody is asked. null, as in a
// scan: it does not run and nobody is starting it, so it keeps no prefix. One that ended meanwhile stays listed, the next call starts it again.
// Not so a list from the last time (kept) whose component did not come up.
function bridgedToolsSince(before, entries, config) {
  const there = entries.map(entry => { const list = cachedMcpTools(entry); return list ? { entry, list } : mcpClientPending.has(entry.id) ? undefined : null; });
  const now = buildBridgedCatalog(entries, there, { partial: true, config }), servers = new Set(Object.values(now.route).map(target => target.serverId));
  return liveBridgedTools(now) > liveBridgedTools(before) && Object.values(before.route).every(target => target.kept || servers.has(target.serverId)) ? now : before;
}
// A component that Ruyi starts and that has never given its list (just installed, or a new version): the model would hear nothing of it in the
// whole first turn, and on a busy computer a program needs more than 1.5 s to start. So a turn that may use it waits longer: all turns together
// this long for each program, whatever comes of it. Later starts need no waiting: the kept list is there, and the first call waits for the component.
const BRIDGED_FIRST_START_WAIT_MS = Number(process.env.WCW_BRIDGED_FIRST_START_WAIT_MS) || 5000;   // env 仅为测试缝
const firstStartWaits = new Map();   // KeptToolLists.keyOf -> over when nobody waits for this program any more
// A cold desktop start can take 15 s. Search has its own budget. Stop detaches only this turn from the shared start. A list that has the desktop (an
// older one, when the component has ended meanwhile) is used at once, as in every other turn: the first call waits for the component.
const DESKTOP_TURN_START_MS = Number(process.env.WCW_DESKTOP_TURN_START_MS) || 15000;
// only: the connectors that the thread uses, when it does not use all. desktop: it was told to use this one. signal: Stop ends the waiting.
async function collectBridgedToolsForTurn(config, options = {}) {
  const { only, signal } = options;
  if (!config || config.bridgeExternalToolsToProvider === false || signal?.aborted) return { tools: [], route: {} };
  if (options.desktop || Array.isArray(only) && only.includes('ai-computer-control')) return desktopTurnCatalog(config, options);
  return turnToolScan(config, resolveExternalMcpServersForTurn(config), false, only, signal);
}
async function desktopTurnCatalog(config, { only, namedRole, signal, onEvent, subagentId }) {
  let cancel, shown = false;
  const show = state => {
    shown = true;
    try { onEvent?.({ type: 'agent_resource', state, waitId: 'desktop:start:' + (subagentId || 'turn'), subagentId, resources: ['desktop:start'] }); } catch { /* page closed */ }
  };
  try {
    if (desktopMcpDetectionPending(config)) show('waiting');
    await waitForTurnTools([awaitDesktopMcpKnown(config)], signal);
    if (signal?.aborted) return { tools: [], route: {} };
    const entries = resolveExternalMcpServersForTurn(config);
    const scan = namedRole ? collectBridgedTools(config, false, entries) : turnToolScan(config, entries, true, only, signal);
    const entry = entries.find(e => e.id === 'ai-computer-control');
    const pending = entry && mcpClientPending.get(entry.id);
    const waits = [scan], listed = catalog => Object.values(catalog.route).some(r => r.serverId === entry?.id);
    if (pending) {
      if (!shown) show('waiting');
      const limit = new Promise(resolve => { cancel = AwakeTime.after(DESKTOP_TURN_START_MS, resolve); });
      waits.push(Promise.race([pending, limit, scan.then(catalog => listed(catalog) ? null : new Promise(() => {}))]));
    }
    await waitForTurnTools(waits, signal);
    if (signal?.aborted) return { tools: [], route: {} };
    const catalog = await scan;
    if (!entry || listed(catalog)) return catalog;
    if (pending && pending === mcpClientPending.get(entry.id)) return { ...catalog, desktopStarting: true };
    return bridgedToolsSince(catalog, entries, config);
  } finally { cancel?.(); if (shown) show('released'); }
}
async function turnToolScan(config, entries, needsDesktop, only, signal) {
  const catalog = await bridgedToolsForTurn(config, entries, needsDesktop), waits = [];
  for (const entry of entries) {
    if (!entry._toolbox || !mcpClientPending.has(entry.id) || Array.isArray(only) && !only.includes(entry.id)) continue;
    const key = keptToolsKey(entry);
    if (!key || KeptToolLists.of(entry.id, key)) continue;
    if (!firstStartWaits.has(key)) firstStartWaits.set(key, new Promise(resolve => AwakeTime.after(BRIDGED_FIRST_START_WAIT_MS, resolve)));
    waits.push(Promise.race([mcpClientPending.get(entry.id), firstStartWaits.get(key)]));
  }
  if (!waits.length) return catalog;
  await waitForTurnTools(waits, signal);
  return bridgedToolsSince(catalog, entries, config);
}
async function waitForTurnTools(waits, signal) {
  let stop = null;
  const stopped = new Promise(resolve => { stop = resolve; });
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  await Promise.race([Promise.allSettled(waits), stopped]);
  signal?.removeEventListener('abort', stop);
}
async function bridgedToolsForTurn(config, entries, needsDesktop) {
  const cacheKey = bridgedCatalogKey(entries, config);
  const cached = cachedBridgedCatalog(cacheKey);
  if (cached && cached.incomplete && Date.now() >= cached.expiresAt) {
    // 残缺目录过了 1 s 短缓存(审查 应改 1):缺的那个 MCP 可能已经起来了(起动竞速超时但起动还在进行)。重扫一次、至多等
    // BRIDGED_INCOMPLETE_RESCAN_WAIT_MS —— 已经活着的客户端只是一发 tools/list,马上回来;仍在握手 / 挂住的照旧跳过。
    // 等不到就从新扫描已落定的部分与旧的残缺目录里挑工具多的那份(都是当前 key 的条目,只少不多)。
    const rescan = collectBridgedTools(config, false, entries);
    const inflight = bridgedCatalogInflights.get(cacheKey) || null;
    let timer = null;
    const done = await Promise.race([rescan, new Promise(resolve => { timer = setTimeout(() => resolve(null), BRIDGED_INCOMPLETE_RESCAN_WAIT_MS); })]).finally(() => clearTimeout(timer));
    if (done) return done;
    rescan.catch(() => null);
    const partial = inflight ? buildBridgedCatalog(inflight.entries, inflight.scanState.collected, { partial: true, config }) : null;
    // 数的是活着的工具。旧目录里有留着的清单时,一样多也用新的:那个组件这会儿可能已经来了,也可能起不来了。
    const now = partial ? liveBridgedTools(partial) : -1, before = liveBridgedTools(cached.value);
    return now > before || now === before && before < cached.value.tools.length ? partial : cached.value;
  }
  if (cached) {
    if (Date.now() >= cached.expiresAt) void collectBridgedTools(config, false, entries).catch(() => null);
    return cached.incomplete ? bridgedToolsSince(cached.value, entries, config) : cached.value;
  }
  if (!needsDesktop && entries.some(e => e.id === 'ai-computer-control')) {
    const withoutDesktopKey = bridgedCatalogKey(entries.filter(e => e.id !== 'ai-computer-control' && !isEquivalentDesktopAccServer(e)), config);
    const carried = bridgedDesktopPendingKeys.has(withoutDesktopKey) ? cachedBridgedCatalog(withoutDesktopKey) : null;
    if (carried) { void collectBridgedTools(config, false, entries).catch(() => null); return carried.value; }
    // 不带桌面条目的那次扫描还在飞(里面有握手挂住的 MCP):同样接着用它此刻已经起来的那几条。
    const carriedInflight = bridgedDesktopPendingKeys.has(withoutDesktopKey) ? bridgedCatalogInflights.get(withoutDesktopKey) : null;
    if (carriedInflight) { void collectBridgedTools(config, false, entries).catch(() => null); return buildBridgedCatalog(carriedInflight.entries, carriedInflight.scanState.collected, { partial: true, config }); }
  }
  const promise = collectBridgedTools(config, false, entries);
  const inflight = bridgedCatalogInflights.get(cacheKey) || null;
  // 预算按【这次扫描起跑】算,不是按回合到达算:开机预热那一趟早已起跑时,回合只等它剩下的那一段(每个 MCP 合计至多这么久)。
  // 服务自己卡住的时间不算:卡住时起的组件,醒来以后照样有这么久(AwakeTime.after)。
  const settled = await Promise.race([promise, ...(inflight ? [inflight.turnWaited] : [])]);
  if (settled) return settled;
  promise.catch(() => null);
  return inflight ? buildBridgedCatalog(inflight.entries, inflight.scanState.collected, { partial: true, config }) : { tools: [], route: {} };
}
// 核对管家首轮与明确的续办指令。只延续未满足的要求，普通追问不重复执行原委托。
function startThreadResourceUsage(session, message) {
  if (session.createdBy !== 'steward') return null;
  if (session.turnSeq !== 1) {
    const usage = session.resourceUsage;
    const resume = /^(?:请)?(?:继续(?:补做|执行|完成|上次任务|上次的任务|之前的任务)?|接着做|重试|补做|continue|retry|resume)[。.!！]?$/i;
    const request = String(message || '').trim();
    if (!resume.test(request) || !pendingThreadResources(usage)) return null;
    // 另起话题后，「继续」指向最近一轮。只有明确补做原任务才恢复更早的要求。
    if (session.turnSeq !== (usage.turnSeq ?? 1) + 1 && !/补做|上次|之前/.test(request)) return null;
    usage.turnSeq = session.turnSeq;
    return usage;
  }
  const plan = session.stewardQuick || session.brief;
  if (!plan) return null;
  const { skills = [], mcpServers = [], requiredSkills = [], requiredMcpServers = [], preferredMcpServers = [] } = plan;
  if (![skills, mcpServers, requiredSkills, requiredMcpServers, preferredMcpServers].some(a => Array.isArray(a) && a.length)) return null;
  const usage = { turnSeq: session.turnSeq, requiredSkills, requiredMcpServers, skills: [], mcpServers: [] };
  session.resourceUsage = usage;
  return usage;
}
function recordThreadResource(session, kind, id, result) {
  if (!session?.resourceUsage || session.turnSeq !== session.resourceUsage.turnSeq || result?.ok !== true || result.isError || result.error) return;
  const used = session.resourceUsage[kind];
  if (Array.isArray(used) && id && !used.includes(id)) used.push(id);
}
function pendingThreadResources(usage) {
  if (!usage) return '';
  const skills = usage.requiredSkills.filter(id => !usage.skills.includes(id));
  const servers = usage.requiredMcpServers.filter(id => !usage.mcpServers.includes(id));
  return [skills.length ? '技能 ' + JSON.stringify(skills) : '', servers.length ? 'MCP ' + JSON.stringify(servers) : ''].filter(Boolean).join('，');
}
function threadResourceInstruction(session) {
  if (!session.resourceUsage || session.turnSeq !== session.resourceUsage.turnSeq) return '';
  const plan = session.stewardQuick || session.brief;
  const missing = pendingThreadResources(session.resourceUsage);
  const preferred = plan?.preferredMcpServers;
  return [missing && '用户指定必用：' + missing + '。先用 skill_read 读取并遵循指定技能，通过指定 MCP 的相关工具完成任务。名字见工具名录，或用 tool_search 查找。仅展示目录不算使用。不得为凑数调用、绕过权限或改用其他工具冒充完成。受阻时说明原因。',
    preferred?.length && '按任务匹配的 MCP 候选：' + JSON.stringify(preferred) + '，仅在相关时选用。'].filter(Boolean).join('\n');
}

// 过滤共享快照的副本，同时裁掉路由，防止通过全名、裸名或代理调用未选中的服务。
// 缺省沿用全局，显式 [] 关闭此线程的桥接工具。保留全局解决前缀冲突后的工具名。
function sessionBridgedCatalog(bridged, session) {
  if (!Array.isArray(session?.mcpServers)) return bridged;
  const allowed = new Set(session.mcpServers);
  const route = Object.fromEntries(Object.entries(bridged.route).filter(([, target]) => allowed.has(target.serverId)));
  return { ...bridged, route, tools: bridged.tools.filter(t => Object.hasOwn(route, t.function.name)) };
}

// 只读同一配置下已连接的工具，不为盘点发 tools/list。外部描述只许拿来排序，不进给模型的结果。
function cachedMcpTools(entry) {
  const client = mcpClients.get(entry.id);
  if (!client || client.dead || client._toolsStale || mcpClientFingerprints.get(entry.id) !== mcpEntryFingerprint(entry)) return null;
  return client.tools.filter(t => typeof t?.name === 'string' && mcpToolAllowed(entry, t.name));
}
function cachedMcpToolNames(entry) {
  const known = cachedMcpTools(entry);
  return known && known.map(t => t.name);
}

// 登记的组件还没进这一次的目录时用什么:刚好起来了就用它自己的清单;还在起就用它上一次给的(KeptToolLists)。
// 起不来的、没人在起的都没有。用户自己配的连接器不走这里。
function toolsMeanwhile(entry) {
  if (!entry?._toolbox) return null;
  const live = cachedMcpTools(entry);
  if (live) return { entry, list: live };
  const list = mcpClientPending.has(entry.id) ? KeptToolLists.of(entry.id, keptToolsKey(entry)) : null;
  return list && { entry, list, kept: true };
}

// 把各条目收集到的工具清单按条目顺序拼成 { tools, route }。完整扫描与回合入口的「已起来的部分」用同一个拼法。
// 前缀分配:起不来的条目(null)不占前缀(修前口径);拼「已起来的部分」时(partial),还在握手的条目(undefined)【先占住】
// 它的前缀 —— 否则排在后面、id 归一后撞前缀的条目这一回合拿到裸前缀,下一回合原主人起来又把裸前缀拿回去,历史里的
// `前缀__工具` 调用就会被送到另一个服务器。partial 拼法不重复记撞前缀日志(完整扫描那一次记)。
function buildBridgedCatalog(entries, collected, { partial = false, config } = {}) {
  const tools = [];
  const route = {};
  const prefixOwner = new Map();   // 前缀 -> 占用它的 serverId
  for (let index = 0; index < collected.length; index++) {
    const item = collected[index] || toolsMeanwhile(entries[index]) || collected[index];
    if (item === undefined && partial && entries[index]) {
      const reserved = sanitizeServerId(entries[index].id);
      if (!prefixOwner.has(reserved)) prefixOwner.set(reserved, entries[index].id);
      continue;
    }
    if (!item) continue;
    const { entry, list } = item;
    let prefix = sanitizeServerId(entry.id);
    if (prefixOwner.has(prefix) && prefixOwner.get(prefix) !== entry.id) {
      const taken = prefix;
      prefix = `${prefix}_${mcpShortHash(entry.id)}`;
      if (!partial) logEvent({ kind: 'mcp_bridge_prefix_collision', serverId: entry.id, other: prefixOwner.get(taken), prefix });
    }
    prefixOwner.set(prefix, entry.id);
    for (const t of list) {
      if (!t || typeof t.name !== 'string' || !t.name) continue;
      if (!mcpToolAllowed(entry, t.name)) continue;   // 条目 enabledTools / disabledTools
      const bridgedName = bridgedToolFunctionName(prefix, t.name);
      // Never overwrite an already-claimed name (defensive; prefixes make collisions unlikely).
      if (route[bridgedName]) continue;
      // _toolbox 只由登记发现写入,显式配置的条目带不进来。权限分档按它认组件,不按工具名。
      route[bridgedName] = { serverId: entry.id, toolName: t.name, ...(entry._toolbox ? { toolbox: entry._toolbox } : {}), ...(entry._bundled ? { bundled: true } : {}), ...(item.kept ? { kept: true } : {}) };
      const parameters = conformingToolSchema(t.inputSchema);
      // 参与 HyperLink 的组件:说明与等待参数由模块表给(04k offer)。其余工具原样。
      const shown = entry._toolbox ? RuyiHyperLink.offer(entry, t, list, parameters, config) : null;
      tools.push({
        type: 'function',
        function: { name: bridgedName, description: shown ? shown.description : t.description || t.name, parameters: shown ? shown.parameters : parameters },
      });
    }
  }
  return { tools, route };
}
async function collectBridgedToolsScan(config, entries, cacheKey, scanState = { collected: new Array(entries.length).fill(undefined) }, generation = bridgedCatalogGeneration) {
  let incomplete = false;   // 有 entry 没在预算内起来 / 起不来:这一次的目录是残缺的
  const collected = scanState.collected;
  const scan = (async () => {
    // 并行收集每个 entry 的 client + tools —— N 个 MCP 同时启动,单个慢/挂不再拖慢其它(每 entry 有独立握手预算)。
    // 每个条目一落定就写进 collected[i](回合入口可以先拿已经起来的那几个,见 collectBridgedToolsForTurn)。
    await Promise.all(entries.map(async (entry, index) => {
      let client = null;
      try {
        // 每 entry 的 getMcpClient(内含 start 握手)跑在独立 race 里:挂起桩最多占自身预算,不影响并行中的其余 MCP。
        let stopClock = null;
        client = await Promise.race([
          getMcpClient(entry),
          new Promise(res => { stopClock = AwakeTime.after(BRIDGED_ENTRY_START_TIMEOUT_MS, () => res('__timeout__')); }),
        ]).finally(() => stopClock());
      } catch { client = null; }
      if (!client || client === '__timeout__') { incomplete = true; collected[index] = null; return; }   // 审计 A3:没扫全的目录不缓存
      let list;
      try { list = await client.listTools(); } catch { list = []; }
      collected[index] = { entry, list: Array.isArray(list) ? list : [] };
    }));
  })();
  // 整体时限兜底:超时后返回当前已收集的部分(可能缺慢 MCP 的工具,但探测本身不再被拖死)。
  let scanDone = false, stopClock = null;
  try {
    await Promise.race([scan.then(() => { scanDone = true; }), new Promise(res => { stopClock = AwakeTime.after(BRIDGED_CATALOG_SCAN_TIMEOUT_MS, res); })]).finally(() => stopClock());
  } catch { /* 并行收集失败不阻断 —— 返回已收集部分 */ }
  if (!scanDone) incomplete = true;
  const value = buildBridgedCatalog(entries, collected, { config });
  // 审计 A3:桌面组件(ACC)冷启动可能赶不上 3.5 s 的启动竞速。修前把「缺了它」的目录照常缓存 60 s,首几个回合模型看不到任何桌面
  // 工具、tool_search 也搜不到。现在残缺目录【不缓存】:下一次调用重新扫(慢的那个 start 仍在后台跑,getMcpClient 的
  // 待决互斥保证不会重复起进程;真起不来的有 60 s 失败冷却,重扫是廉价的 null)。
  if (incomplete) {
    rememberBridgedCatalog(cacheKey, Date.now() + BRIDGED_CATALOG_INCOMPLETE_TTL_MS, value, generation, true);
    return value;
  }
  rememberBridgedCatalog(cacheKey, Date.now() + Math.max(5000, Number(config.toolCatalogCacheTtlMs) || 60000), value, generation);
  return value;
}

// ── 第55波 EC-C 55a: MCP 运维闭环 -- 统一读模型 + 健康探针 + 错误归类 + 兼容矩阵 ──────────
// 目标(roadmap EC-C):让非程序员不编辑 JSON 也能判断「接上了没有、为什么不可用、怎样恢复」。
// 本批为后端地基(路由在 13b,前端在 55c):
//  - MCP_COMPAT_MATRIX:在连接前说明 stdio/sse/http 各 transport 的能力与局限(退出条件#4)。
//  - classifyMcpError:把裸错误归一为 7 类(startup/network/auth/protocol/tool_registration/timeout/
//    security),而非统一「连接失败」(退出条件#3)。
//  - probeMcpConnector:对单连接器做一次显式健康探测,复用 getMcpClient(活则直给、死则重 spawn),
//    绝不抛,返回结构化 status。start 阶段用 probe 超时竞速(避免 8s rpc 超时拖慢用户重测)。
//  - buildMcpConnectorInventory:合并 desktop/config/drop-in 三源为带 source/transport/commandOrUrl/
//    enabled/builtIn/capabilities 的统一清单(含 disabled 条目,UI 需展示并允许启用);env 值掩码,
//    不返回可执行命令串供前端拼写(配置变更走 import/toggle 路由 + token + 审计,退出条件#5)。
const MCP_COMPAT_MATRIX = {
  stdio: {
    transport: 'stdio',
    capabilities: ['initialize', 'tools/list', 'tools/call', 'notifications/cancelled'],
    limitations: ['无服务端推送 tools/list_changed(工具列表变化需重新 tools/list 探测)'],
    supportsListChanged: false,
  },
  http: {
    transport: 'http (streamable-HTTP 2025-03-26, 2026-07-28)',
    capabilities: ['initialize', 'tools/list', 'tools/call', 'Mcp-Session-Id 会话', 'tools/list_changed 推送', '无握手的新版服务(2026-07-28)'],
    limitations: ['需可访问 URL;密钥引用连接时才展开(不落盘明文)'],
    supportsListChanged: true,
  },
  sse: {
    transport: 'sse (legacy 2024-11-05)',
    capabilities: ['initialize', 'tools/list', 'tools/call', 'tools/list_changed 推送'],
    limitations: ['legacy transport;新建连接器优先 streamable-HTTP'],
    supportsListChanged: true,
  },
};

// 把裸错误归一为 EC-C 退出条件要求的 7 类。顺序敏感:先匹配更具体的类别(auth/startup/network/
// timeout/security/tool_registration 在 protocol 之前,因为握手失败往往携带更具体的根因词)。
function classifyMcpError(err, entry) {
  const raw = (err && err.message) ? err.message : String(err == null ? '' : err);
  const msg = raw.toLowerCase();
  const transport = entry && entry.transport;
  // version:服务只会更新的协议版本(04l tooNew),那句话自己说清了两边的版本。
  if (/speaks mcp protocol version/.test(msg)) return { category: 'version', message: raw };
  // auth:HTTP 401/403(远程 transport 鉴权失败)。锚定 HTTP 上下文(HTTP/状态/status/code + 数字),
  // 避免误匹配端口号(如 ECONNREFUSED 127.0.0.1:401 -> 应归 network,非 auth)。
  if (/(?:HTTP|状态|status|code)\s*(401|403)\b|unauthorized|forbidden/i.test(msg)) return { category: 'auth', message: raw };
  // startup:spawn 失败 / 子进程退出 / ENOENT / not running(stdio 进程层)
  if (/spawn failed|enoent|exited|not running|child error/.test(msg)) return { category: 'startup', message: raw };
  // network:连接层(ECONNREFUSED/ENOTFOUND/ETIMEDOUT/ECONNRESET/bad url/EPIPE/socket hang up)
  if (/econnrefused|enotfound|etimedout|econnreset|eai_again|bad url|epipe|connect econn|socket hang up/.test(msg)) return { category: 'network', message: raw };
  // cancelled:用户 steer 中断/显式取消(优先于 timeout,防误归超时)
  if (/cancelled|canceled|aborted by user steer/.test(msg)) return { category: 'cancelled', message: raw };
  // timeout:rpc/请求/探针超时
  if (/timed out|timeout/.test(msg)) return { category: 'timeout', message: raw };
  // security:SSRF / sanitize 拒绝 / 非 http(s) url / 消息地址不是连接器自己的
  if (/ssrf|内网|sanitize|invalid entry|non-http|ftp:|another origin/.test(msg)) return { category: 'security', message: raw };
  // tool_registration:tools/list 失败或空目录
  if (/tools\/list|no tools|empty tools/.test(msg)) return { category: 'tool_registration', message: raw };
  // protocol:握手失败 / 非 MCP 响应 / JSON-RPC 错误 / initialize 被拒
  if (/handshake failed|non-mcp|bad json|protocol|initialize|mcp error|parse|json-rpc|无匹配 id/.test(msg)) return { category: 'protocol', message: raw };
  return { category: 'unknown', message: raw };
}

// 对单连接器做一次显式健康探测(用户「为什么不可用」排查 / 清单 ?probe=1)。
// 复用 getMcpClient(活则直给,死则按 config 条目重 spawn;受 MCP_FAILURE_COOLDOWN_MS 冷却约束 ->
// 冷却中返回存储的失败归类)。start 阶段用 probe 超时竞速,避免 stdio 8s rpc 超时拖慢用户重测。
// 绝不抛;返回 {id, status:'ok'|'degraded'|'failed', category?, message?, toolCount?, latencyMs, ...}。
async function probeMcpConnector(entry, opts = {}) {
  const startedAt = Date.now();
  const probedAt = new Date().toISOString();
  const timeoutMs = Math.max(2000, Number(opts && opts.timeoutMs) || 10000);
  if (!entry || (!entry.id && !entry.command && !entry.url)) {
    return { id: null, status: 'failed', category: 'startup', message: 'invalid entry', latencyMs: 0, probedAt };
  }
  reconcileMcpEntryFingerprint(entry);   // 配置改过(同 id)-> 旧客户端 / 旧冷却作废,按新条目重测
  let client = mcpClients.get(entry.id);
  // 已经活着的客户端:下面真发一次 tools/list(hunt2-mcp:修前读握手时缓存的目录,卡死的服务器也报 ok)。
  const wasLive = Boolean(client && !client.dead);
  if (!client || client.dead) {
    try {
      client = await Promise.race([
        getMcpClient(entry),
        new Promise((_, reject) => setTimeout(() => reject(new Error('mcp probe timed out (start)')), timeoutMs)),
      ]);
    } catch (e) {
      const cls = classifyMcpError(e, entry);
      return { id: entry.id, status: 'failed', ...cls, latencyMs: Date.now() - startedAt, probedAt };
    }
  }
  if (!client) {
    // getMcpClient 返回 null:冷却中或 start 失败已存。回放存储的失败归类。
    const fail = mcpClientFailures.get(entry.id);
    const err = fail ? new Error(fail.error) : new Error('mcp client not available');
    const cls = classifyMcpError(err, entry);
    return { id: entry.id, status: 'failed', ...cls, latencyMs: Date.now() - startedAt, probedAt };
  }
  try {
    let probeTimer = null;
    const tools = await Promise.race([
      Promise.resolve(wasLive && typeof client.refreshTools === 'function' ? client.refreshTools(timeoutMs) : client.listTools()),
      new Promise((_, reject) => { probeTimer = setTimeout(() => reject(new Error('mcp tools/list timed out')), timeoutMs); }),
    ]).finally(() => clearTimeout(probeTimer));
    const toolCount = Array.isArray(tools) ? tools.length : 0;
    return {
      id: entry.id,
      status: toolCount > 0 ? 'ok' : 'degraded',
      toolCount,
      latencyMs: Date.now() - startedAt,
      serverInfo: client.serverInfo || null,
      ...(/^\d{4}-\d{2}-\d{2}$/.test(client.protocolVersion) ? { protocol: client.protocolVersion } : {}),
      ...(client.toolsLeftOut?.length ? { toolsLeftOut: client.toolsLeftOut.length } : {}),
      transport: entry.transport || 'stdio',
      probedAt,
    };
  } catch (e) {
    const cls = classifyMcpError(e, entry);
    return { id: entry.id, status: 'failed', ...cls, latencyMs: Date.now() - startedAt, probedAt };
  }
}

// 107-S2(46 号文 §5 ⑦b L3):URL 查询串里的凭据。`?api_key=…`／`?token=…` 这类把密钥写进地址的端点
// 到处都有(远程 MCP 清单、自建网关),而 GET /api/status 是 open 档 —— 本机任何进程一个 curl 就读到。
// 口径与 providers[].extraHeaders 那一格相同【按名字挑】,不按值猜:URL 的查询名是一小撮公认的凭据名
// (api_key／token／secret／password／auth／key／sig／signature／credential／access_token),把整个查询串
// 都遮了会连 ?model=、?version= 这类识别端点必需的信息一起遮掉,而识别端点正是保留 scheme/host/path
// 的理由。值走同一条 maskKey(••••<末4>),所以「回传的掩码 = 我们刚下发的那一串」可以逐字节比出来。
const SENSITIVE_URL_PARAM_RE = /^(?:x-)?(?:api[-_]?key|key|access[-_]?token|token|secret|password|passwd|auth|authorization|credential|sig|signature|session)$/i;
function isSensitiveUrlParamName(name) { return typeof name === 'string' && SENSITIVE_URL_PARAM_RE.test(name.trim()); }
// 只在【真有要遮的东西】时才重写这个串:没有凭据参数就原样返回,一个字节都不动 —— 否则
// `?a=1&b=2` 会被重新拼装,而这个返回值是要被原样回传、再逐字节比对的往返基准(见 05 的
// restoreDisplayUrl),任何归一化都会把「用户没动过这个框」误判成「用户换了端点」。
function maskUrlQueryCredentials(urlStr) {
  const s = String(urlStr || '');
  const hashAt = s.indexOf('#');
  const head = hashAt >= 0 ? s.slice(0, hashAt) : s;
  const tail = hashAt >= 0 ? s.slice(hashAt) : '';
  const queryAt = head.indexOf('?');
  if (queryAt < 0) return s;
  const prefix = head.slice(0, queryAt + 1);
  let changed = false;
  const pairs = head.slice(queryAt + 1).split('&').map(pair => {
    const eq = pair.indexOf('=');
    if (eq <= 0) return pair;
    const name = pair.slice(0, eq), value = pair.slice(eq + 1);
    if (!value || !isSensitiveUrlParamName(name)) return pair;
    changed = true;
    return name + '=' + maskKey(value);   // 值仍是【原编码形态】的末四位:掩码可逐字节对回去
  });
  return changed ? prefix + pairs.join('&') + tail : s;
}
// 55a: 远程条目 URL 展示脱敏 -- 剥离 userinfo(http://user:pass@host -> http://host),防凭据经
// token 保护的路由返回给前端(浏览器扩展/日志/共享机器可截获)。解析失败则原样返回(不阻断展示)。
// 107-S2:同一条规则再加查询串里的凭据(上面的 maskUrlQueryCredentials),并成为全仓【唯一】的
// 「URL 给人看之前怎么脱敏」判据 —— maskSecrets(providers 的 baseUrl／audioBaseUrl／extraBaseUrls、
// searchBackend.baseUrl、modelsApiBase)、maskExternalMcpServerForDisplay(远程 url)、safeMcpInventory
// (mcp_list)全部调它,不另写第二套。URL 能解析但没有 userinfo 时【不重建】(u.toString() 会给
// `http://host` 补出尾斜杠,那会让「原样回传」看起来像改了端点)。
function safeUrlForDisplay(urlStr) {
  const raw = String(urlStr || '');
  let stripped = raw;
  try { const u = new URL(raw); if (u.username || u.password) { u.username = ''; u.password = ''; stripped = u.toString(); } }
  catch { /* 非法/相对 URL:不重建,只做下面的查询串脱敏(与修前「解析失败原样返回」同一个不阻断口径) */ }
  return maskUrlQueryCredentials(stripped);
}

// 合并 desktop/config/drop-in 三源为统一读模型。与 resolveExternalMcpServers 的关键差异:本函数
// 【包含 disabled 条目】(UI 需展示已停用的连接器并允许启用),并附 source/transport/commandOrUrl/
// enabled/builtIn/capabilities。probe 时复用 resolveExternalMcpServers 取真实 entry(含完整 env,无漂移)。
// env 值经 maskKey 掩码(防 token 类泄漏);command/url 不掩(配置面非密钥,UI 需识别连接器)。
async function buildMcpConnectorInventory(config, opts = {}) {
  // 39 号文:本函数下面两处(resolveExternalMcpServers 与第 1 段的 autodetect)在冷缓存时会同步探针。
  // 它是 async,所以先等那趟异步预热 —— 缓存热时零开销,冷时也不再把事件循环钉住。
  await awaitDesktopMcpKnown(config);
  const doProbe = !!(opts && opts.probe);
  const probeTimeoutMs = Math.max(2000, Number(opts && opts.probeTimeoutMs) || 10000);
  const resolvedById = new Map();
  if (doProbe) {
    for (const e of resolveExternalMcpServers(config)) resolvedById.set(e.id, e);
  }
  const out = [];
  const addItem = (spec) => {
    const transport = (spec.transport === 'sse' || spec.transport === 'http') ? spec.transport : 'stdio';
    const cap = MCP_COMPAT_MATRIX[transport] || MCP_COMPAT_MATRIX.stdio;
    const maskedEnv = {};
    for (const [k, v] of Object.entries(spec.env || {})) maskedEnv[k] = maskKey(String(v));
    out.push({
      id: spec.id,
      label: spec.label || spec.id,
      ...(spec.labelEn ? { labelEn: spec.labelEn } : {}),
      source: spec.source,
      builtIn: !!spec.builtIn,
      transport,
      commandOrUrl: transport === 'stdio' ? String(spec.command || '') : safeUrlForDisplay(spec.url),
      enabled: spec.enabled !== false,
      capabilities: cap,
      envKeys: Object.keys(spec.env || {}),
      env: maskedEnv,
      argsCount: Array.isArray(spec.args) ? spec.args.length : 0,
      cwd: spec.cwd || '',
      ...(spec.source === 'config' ? { oneAtATime: spec.oneAtATime ?? null, oneAtATimeAuto: !!SharedResources.programOfConnector(spec.id) } : {}),
      health: null,
    });
  };
  // 1. desktop MCP(ai-computer-control,工作台签名能力 -- 内置)
  const dm = config && config.desktopMcp;
  if (dm) {
    let command = String(dm.command || '').trim();
    let args = Array.isArray(dm.args) ? dm.args.slice() : [];
    let cwd = String(dm.cwd || '').trim() || undefined;
    let env = {};
    if (command) {
      env = { PYTHONUTF8: '1' };
    } else if (dm.enabled !== false && dm.autodetect) {
      // 55a: 仅在启用时 autodetect(detectDesktopMcp 内部 spawnSync 最多 5s,禁用时不应阻塞 GET 清单)。
      const det = detectDesktopMcp();
      if (det) { command = det.command; args = det.args; cwd = det.cwd; env = det.env || {}; }
    }
    if (command) {
      const browser = (config && config.browserAutomation) || {};
      env = { ...env,
        ACC_BROWSER_MODE: String(browser.mode || 'system'),
        ACC_BROWSER_EXECUTABLE: String(browser.executable || ''),
        ACC_BROWSER_CDP_URL: String(browser.cdpUrl || 'http://127.0.0.1:9222'),
      };
      addItem({ id: 'ai-computer-control', label: '桌面控制（Ruyi Computer Control）', source: 'desktop', builtIn: true, transport: 'stdio', command, args, cwd, env, enabled: dm.enabled !== false });
    }
  }
  // 2. config.externalMcpServers(用户连接器 -- 含 disabled)
  const ext = (config && Array.isArray(config.externalMcpServers)) ? config.externalMcpServers : [];
  for (const s of ext) {
    if (!s || !s.id) continue;
    const transport = (s.transport === 'sse' || s.transport === 'http') ? s.transport : 'stdio';
    if (transport !== 'stdio' && !s.url) continue;     // 远程条目缺 url 不入清单(与 resolveExternalMcpServers 一致)
    if (transport === 'stdio' && !s.command) continue;
    addItem({ id: s.id, label: s.label, source: 'config', builtIn: false, transport, command: s.command, url: s.url, args: s.args || [], cwd: s.cwd || '', env: s.env || {}, enabled: s.enabled !== false, oneAtATime: s.oneAtATime });
  }
  // 3. drop-in(repo/<dataRoot>/mcp/*/ 运行时扫描 -- 内置,不写回 config)
  if (!config || config.enableMcpDropIn !== false) {
    for (const d of scanMcpDropIns()) {
      if (out.some(o => o.id === d.id)) continue;       // config 显式条目优先(与 resolveExternalMcpServers 一致)
      const transport = (d.transport === 'sse' || d.transport === 'http') ? d.transport : 'stdio';
      if (transport !== 'stdio' && !d.url) continue;
      addItem({ id: d.id, label: d.label, source: 'drop-in', builtIn: true, transport, command: d.command, url: d.url, args: d.args || [], cwd: d.cwd || '', env: d.env || {}, enabled: true });
    }
  }
  // 4. ruyi-toolbox 登记的 MCP 组件(~/.ruyi-toolbox/components/,运行时合并、不写回 config;与 resolveExternalMcpServers 一致)
  for (const c of enabledToolboxComponents(config)) {
    if (c.kind !== 'mcp') continue;
    const id = 'toolbox-' + c.id;
    if (out.some(o => o.id === id)) continue;
    addItem({ id, label: c.name, ...(c.nameEn ? { labelEn: c.nameEn } : {}), source: c.bundled ? 'bundled' : 'toolbox', builtIn: true, transport: 'stdio', command: c.run.command, args: c.run.args, cwd: c.run.cwd, env: c.run.env, enabled: true });
  }
  if (doProbe) {
    for (const item of out) {
      if (!item.enabled) { item.health = { id: item.id, status: 'disabled', probedAt: new Date().toISOString() }; continue; }
      const realEntry = resolvedById.get(item.id);
      if (!realEntry) { item.health = { id: item.id, status: 'disabled', probedAt: new Date().toISOString() }; continue; }
      mcpClientFailures.delete(item.id);   // 用户要它再试一次:不拿一分钟前的失败当答案
      item.health = await probeMcpConnector(realEntry, { timeoutMs: probeTimeoutMs });
    }
  }
  return out;
}

// v1.4.1: 桥接工具带 `<serverId>__` 前缀(如 ai_computer_control__excel_read)。部分 provider 模型(实测 qwen)
// 会【丢掉前缀】直接调裸名 `excel_read` → 命不中 bridgedRoute → 落到内建兜底报「Unknown tool: excel_read」。
// 宽容解析:①精确前缀名优先;②内建工具名绝不被桥接遮蔽(返回 null 走内建路径);③裸名在所有桥接工具里
// 【唯一】命中某 toolName 时路由过去(≥2 个同名歧义则不猜、返回 null)。纯加法:精确前缀路径行为不变。
let _nativeToolNameSet = null;
function isNativeToolName(name) {
  if (!_nativeToolNameSet) { try { _nativeToolNameSet = new Set(MCP_TOOLS.map(t => t && t.name)); } catch { _nativeToolNameSet = new Set(); } }
  return _nativeToolNameSet.has(name);
}
function resolveBridge(bridgedRoute, name) {
  if (!name || !bridgedRoute) return null;
  const valid = value => value && typeof value === 'object' && Object.hasOwn(value, 'serverId') && typeof value.serverId === 'string' && value.serverId.length > 0 && Object.hasOwn(value, 'toolName') && typeof value.toolName === 'string' && value.toolName.length > 0;
  if (Object.hasOwn(bridgedRoute, name) && valid(bridgedRoute[name])) return bridgedRoute[name]; // ① 精确前缀名
  if (isNativeToolName(name)) return null;                 // ② 内建优先,不被桥接遮蔽
  let hit = null, count = 0;                               // ③ 裸名唯一命中桥接工具 → 容错路由
  for (const k of Object.keys(bridgedRoute)) {
    const r = bridgedRoute[k];
    if (valid(r) && r.toolName === name) { hit = r; if (++count > 1) return null; }
  }
  return count === 1 ? hit : null;
}

function stopSession(sessionId, reason = 'stopped') {
  const entry = activeChildren.get(sessionId);
  clearPendingPermissions(sessionId, `turn ${reason}`);
  clearPendingQuestions(sessionId, `turn ${reason}`);
  clearPendingPlans(sessionId, `turn ${reason}`); // v0.9-S5: unblock a paused plan-mode turn on abort/stop (reject semantics)
  if (!entry) return false;
  entry.state = reason;
  entry.letGo?.();   // 05: what it still asks gets no answer any more, and its input is not ended before it is gone
  if (entry.internalMcpGrant) InternalMcpHooks.revoke(entry.internalMcpGrant, entry);
  if (entry.executionOwner) entry.executionOwner.stopReason ||= reason;
  // Prefer the live ChildProcess handle; only fall back to taskkill by pid while the child is alive,
  // so we never force-kill a recycled PID.
  if (typeof entry.abort === 'function') {
    // Native (openai) engine: no child process — abort the in-flight fetch instead of taskkill.
    entry.exited = true;
    try { entry.abort(); } catch { /* ignore */ }
  } else if (!entry.exited && entry.child && entry.child.exitCode === null) {
    entry.exited = true;
    killChildTree(entry.pid);
  }
  activeChildren.delete(sessionId);
  logEvent({ kind: 'turn_kill', sessionId, reason });
  return true;
}

// --- F3: defensive, side-effect-free event parser. Maps one raw stream-json event to a list of
// normalized events {kind, ...}. Unknown shapes fall through to {kind:'unknown', raw}. Every stream
// feature (text, thinking, tool cards, usage) plugs into this single seam. ---
function deltaOf(streamEvent) {
  // Tolerate both {event:{delta}} and {event:{event:{delta}}} nestings seen across CLI versions.
  if (!streamEvent || typeof streamEvent !== 'object') return null;
  if (streamEvent.delta) return streamEvent;
  if (streamEvent.event) return deltaOf(streamEvent.event);
  return null;
}

const CLAUDE_TASK_NOTIFICATION_MAX_CHARS = 100000;
function decodeClaudeTaskXmlText(value) {
  return String(value || '')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => {
      const code = parseInt(n, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'").replace(/&amp;/gi, '&');
}
function claudeTaskNotificationTag(text, tag, maxChars = CLAUDE_TASK_NOTIFICATION_MAX_CHARS) {
  const match = String(text || '').match(new RegExp(`<${tag}>\\s*([\\s\\S]*?)\\s*</${tag}>`, 'i'));
  if (!match) return '';
  return decodeClaudeTaskXmlText(match[1]).slice(0, Math.max(0, maxChars));
}
// Claude Code emits background-Agent completion as a string-valued user message rather than a
// tool_result block. Keep this parser deliberately narrow: only the documented task-notification
// envelope is accepted, tags are bounded, and the raw XML is never surfaced as an assistant reply.
function parseClaudeTaskNotification(content) {
  const text = typeof content === 'string' ? content : '';
  if (!/<task-notification(?:\s|>)/i.test(text)) return null;
  const status = claudeTaskNotificationTag(text, 'status', 80).trim().toLowerCase();
  const result = claudeTaskNotificationTag(text, 'result');
  const summary = claudeTaskNotificationTag(text, 'summary', 4000);
  const failed = /^(?:failed|error|cancelled|canceled|stopped|interrupted)$/.test(status);
  return {
    kind: 'subagent_notification',
    taskId: claudeTaskNotificationTag(text, 'task-id', 256).trim(),
    toolUseId: claudeTaskNotificationTag(text, 'tool-use-id', 256).trim(),
    outputFile: claudeTaskNotificationTag(text, 'output-file', 4096).trim(),
    status: status || (failed ? 'failed' : 'completed'),
    summary,
    note: claudeTaskNotificationTag(text, 'note', 4000),
    result: (result || summary).slice(0, CLAUDE_TASK_NOTIFICATION_MAX_CHARS),
    resultChars: (result || summary).length,
    resultTruncated: (result || summary).length > CLAUDE_TASK_NOTIFICATION_MAX_CHARS,
    failed,
  };
}
function parseClaudeEvent(evt) {
  const out = [];
  if (!evt || typeof evt !== 'object') return [{ kind: 'unknown', raw: evt }];
  const sid = evt.session_id || evt.sessionId;

  if (evt.type === 'system') {
    if (sid) out.push({ kind: 'init', sessionId: sid, subtype: evt.subtype });
    return out.length ? out : [{ kind: 'unknown', raw: evt }];
  }

  if (evt.type === 'stream_event' || evt.type === 'content_block_delta' || evt.event) {
    // Per-API-CALL usage (message_start carries the input breakdown; message_delta the output).
    // This is NOT the cumulative turn total, so it reflects true context-window occupancy.
    const inner = evt.event || evt;
    const mu = (inner && inner.message && inner.message.usage) || (inner && inner.usage);
    if (mu && typeof mu === 'object' && ('input_tokens' in mu || 'output_tokens' in mu || 'cache_read_input_tokens' in mu || 'cache_creation_input_tokens' in mu)) {
      out.push({ kind: 'msg_usage', usage: mu });
    }
    const holder = deltaOf(evt.event || evt);
    const delta = holder && holder.delta;
    if (delta) {
      const dt = delta.type || '';
      if (dt === 'text_delta' && typeof delta.text === 'string') {
        out.push({ kind: 'text', text: delta.text, partial: true, index: holder.index });
      } else if (/thinking|reasoning/i.test(dt) || typeof delta.thinking === 'string' || typeof delta.reasoning === 'string') {
        // Tolerate old (thinking_delta) + new adaptive/reasoning shapes and varying text fields.
        const t = [delta.thinking, delta.reasoning, delta.text].find(v => typeof v === 'string') || '';
        if (t) out.push({ kind: 'thinking', text: t, partial: true, index: holder.index });
      }
      // signature_delta and other unknown deltas are intentionally ignored
    }
    if (out.length) return out;
    // fall through to structural handling below if it wasn't a recognized delta
  }

  if (evt.type === 'assistant' && evt.message && Array.isArray(evt.message.content)) {
    if (evt.message.usage) out.push({ kind: 'msg_usage', usage: evt.message.usage }); // complete per-call usage
    for (const block of evt.message.content) {
      if (!block || typeof block !== 'object') continue;
      if (block.type === 'text' && typeof block.text === 'string') {
        out.push({ kind: 'text', text: block.text, partial: false });
      } else if (block.type === 'redacted_thinking') {
        out.push({ kind: 'thinking', text: '[redacted thinking]', partial: false, redacted: true });
      } else if (/thinking|reasoning/i.test(block.type || '') || typeof block.thinking === 'string' || typeof block.reasoning === 'string') {
        // Robust across thinking(enabled)/thinking(adaptive)/reasoning block variants + text field names.
        const t = [block.thinking, block.reasoning, block.text, (typeof block.content === 'string' ? block.content : null)].find(v => typeof v === 'string') || '';
        out.push({ kind: 'thinking', text: t, partial: false });
      } else if (block.type === 'tool_use') {
        out.push({ kind: 'tool_use', id: block.id, name: block.name, input: block.input });
      }
    }
    return out.length ? out : [{ kind: 'unknown', raw: evt }];
  }

  if (evt.type === 'user' && evt.message) {
    if (typeof evt.message.content === 'string') {
      const notification = parseClaudeTaskNotification(evt.message.content);
      if (notification) return [notification];
    } else if (Array.isArray(evt.message.content)) {
      for (const block of evt.message.content) {
        if (block && block.type === 'tool_result') {
          out.push({ kind: 'tool_result', id: block.tool_use_id, content: block.content, isError: Boolean(block.is_error) });
        }
      }
    }
    return out.length ? out : [{ kind: 'unknown', raw: evt }];
  }

  if (evt.type === 'result') {
    return [{
      kind: 'result',
      sessionId: sid,
      ok: evt.subtype === 'success' || (!evt.is_error && evt.subtype !== 'error'),
      subtype: evt.subtype,
      result: typeof evt.result === 'string' ? evt.result : undefined,
      usage: evt.usage,
      durationMs: evt.duration_ms,
      numTurns: evt.num_turns,
    }];
  }

  return [{ kind: 'unknown', raw: evt }];
}

// What one event says about work that goes on beside the answer (05a claudeWorkLeft). How a helper ends is read as above: by the envelope in a message, or by the result
// of the call that started it. The program also says it itself (system events).
// starts: { id, call, helper }. ends: { id, call } (call alone: the tool use that started it). wakes: a helper is written to; lost: that call reached nobody.
// real: something moved. alive: only that something still runs. Everything else (state repeated, retries, limits, pings) is neither. mark: of a helper, what it has done so far.
function claudeTaskNews(evt) {
  const news = { starts: [], ends: [], wakes: [], lost: [], state: '', listed: null, mark: null, answer: false, failed: false, begins: false, real: false, alive: false };
  const content = evt?.message?.content, parts = (Array.isArray(content) ? content : []).filter(part => part && typeof part === 'object');
  if (evt?.type === 'result') { news.answer = news.real = true; news.failed = evt.is_error === true || evt.subtype !== 'success'; }
  else if (evt?.type === 'stream_event') news.real = evt.event?.type !== 'ping';
  else if (evt?.type === 'tool_progress') news.alive = true;
  else if (evt?.type === 'assistant') {
    news.real = true;
    for (const part of parts) if (part.name === 'SendMessage' && part.input?.to) news.wakes.push({ id: String(part.input.to), call: part.id });
  } else if (evt?.type === 'user') {
    news.real = true;
    for (const text of typeof content === 'string' ? [content] : parts.filter(part => part.type === 'text').map(part => part.text)) {
      const done = parseClaudeTaskNotification(text);
      if (done) news.ends.push({ id: done.taskId, call: done.toolUseId });
    }
    for (const part of parts) {
      if (part.type !== 'tool_result') continue;
      if (part.is_error) news.lost.push(part.tool_use_id);
      if (!nativeClaudeAgentResultInfo(part.content, part.is_error).background) news.ends.push({ id: '', call: part.tool_use_id });
    }
  } else if (evt?.type === 'system') {
    const over = evt.subtype === 'task_notification' || evt.subtype === 'task_updated' && /^(?:completed|failed|killed|stopped)$/.test(String(evt.patch?.status));
    news.begins = evt.subtype === 'init';
    if (evt.subtype === 'session_state_changed') news.state = evt.state === 'idle' ? 'idle' : 'running';
    else if (evt.subtype === 'background_tasks_changed' && Array.isArray(evt.tasks)) news.listed = evt.tasks.map(task => String(task?.task_id || ''));
    else if (evt.subtype === 'task_started') news.starts.push({ id: String(evt.task_id), call: evt.tool_use_id, helper: /agent|workflow|teammate/.test(String(evt.task_type)) });
    else if (evt.subtype === 'task_progress') news.mark = { id: String(evt.task_id), text: JSON.stringify([evt.usage?.tool_uses, evt.usage?.total_tokens, evt.last_tool_name, evt.summary]) };
    else if (over) news.ends.push({ id: String(evt.task_id), call: evt.tool_use_id });
    news.real = over || evt.subtype === 'task_started';
  }
  return news;
}

// Claude CLI's native Agent/Task tool returns the child agent's final answer as the parent
// tool_result.  Unlike workbench-managed sub-turns, the CLI does not expose that child's
// intermediate events, so this result is the only inspectable evidence of what it did.  Keep a
// bounded, display-safe copy for the UI instead of reducing it to a character count.
const NATIVE_CLAUDE_AGENT_RESULT_MAX_CHARS = 100000;
function nativeClaudeAgentResultInfo(content, isError, { taskOutput = false } = {}) {
  const textOf = value => {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join('\n');
    if (typeof value === 'object') {
      // Anthropic accepts both a plain string and content-block arrays for tool_result.
      if (typeof value.text === 'string') return value.text;
      if (typeof value.content === 'string') return value.content;
      if (Array.isArray(value.content)) return textOf(value.content);
      try { return JSON.stringify(value, null, 2); } catch { return String(value); }
    }
    return String(value);
  };
  const fullText = textOf(content);
  let structured = null;
  if (content && !Array.isArray(content) && typeof content === 'object') structured = content;
  if (!structured && typeof content === 'string' && /^\s*\{[\s\S]*\}\s*$/.test(content)) {
    try { structured = JSON.parse(content); } catch { /* ordinary text result */ }
  }
  const notification = parseClaudeTaskNotification(fullText);
  const structuredStatus = String(structured && structured.status || notification && notification.status || '').trim().toLowerCase();
  const agentId = String(
    structured && (structured.agentId || structured.agent_id || structured.taskId || structured.task_id)
      || notification && notification.taskId
      || (fullText.match(/(?:^|\n)\s*(?:agentId|agent_id|taskId|task_id)\s*:\s*([^\s\r\n]+)/i) || [])[1]
      || ''
  ).trim().slice(0, 256);
  const outputFile = String(
    structured && (structured.outputFile || structured.output_file)
      || notification && notification.outputFile
      || (fullText.match(/(?:^|\n)\s*(?:output_file|outputFile)\s*:\s*([^\r\n]+)/i) || [])[1]
      || ''
  ).trim().slice(0, 4096);
  const background = structuredStatus === 'async_launched'
    || /^(?:running|pending|in_progress|started)$/.test(structuredStatus)
    || isAgentReceipt(fullText)   // 02c: the page knows a receipt by the same function
    || taskOutput && /^\s*(?:the\s+)?(?:task|agent)\b[^\n]{0,60}\bstill\s+running\b/i.test(fullText);
  const notificationResult = notification && notification.result;
  const structuredResult = structured && typeof structured === 'object'
    ? (typeof structured.result === 'string' ? structured.result
      : (Array.isArray(structured.content) ? textOf(structured.content) : ''))
    : '';
  const displayText = notificationResult || structuredResult || fullText;
  const result = displayText.length > NATIVE_CLAUDE_AGENT_RESULT_MAX_CHARS
    ? displayText.slice(0, NATIVE_CLAUDE_AGENT_RESULT_MAX_CHARS)
    : displayText;
  // Some Anthropic-compatible endpoints send a failed Task result as ordinary text rather than
  // setting tool_result.is_error.  Classify only unmistakable, leading transport/task failures so
  // a normal review that merely *mentions* an API error is not marked failed.
  const looksLikeFailure = /^(?:api\s+error\b|error\s*:|(?:request|network|connection)\s+(?:failed|closed|error)\b|(?:agent|task)\s+(?:failed|error)\b)/i.test(fullText.trim())
    || /^(?:failed|error|cancelled|canceled|stopped|interrupted)$/.test(structuredStatus)
    || Boolean(notification && notification.failed);
  return {
    result,
    resultChars: displayText.length,
    resultTruncated: displayText.length > result.length,
    failed: Boolean(isError) || looksLikeFailure,
    background,
    agentId,
    outputFile,
    status: structuredStatus || (background ? 'running' : (looksLikeFailure ? 'failed' : 'completed')),
  };
}

// A Claude CLI print process exits after every workbench turn. Normally --resume reconnects the
// next process to the native transcript, but continuity is not guaranteed across CLI upgrades,
// workbench restarts, provider/model changes, or a missing/moved Claude session file. Keep a
// bounded display-history copy on every normal Claude turn.
const CLAUDE_RECOVERY_HISTORY_CHARS = 24000;
const CLAUDE_RECOVERY_MESSAGE_CHARS = 6000;

// Claude Code stores native transcripts under ~/.claude/projects/<mangled-cwd>/, and `--resume`
// only searches the bucket selected by the child process cwd. A model/endpoint switch can also make
// a vendor-backed transcript unusable even when the local file still exists. Persist a secret-free
// binding alongside claudeSessionId so the next turn can reject a known-incompatible resume BEFORE
// spawning the CLI, then rely on the bounded workbench history copy below for continuity.
function claudeResumeRouteKey(config) {
  const payload = JSON.stringify({
    driver: String((config && config.agentCliType) || 'claude'),
    launcher: String(selectedAgentCli(config).path || '').toLowerCase(),
    base: String((config && config.modelsApiBase) || '').trim().replace(/\/+$/, '').toLowerCase(),
    authMode: String((config && config.claudeAuthMode) || 'auto'),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}
function sameClaudeResumeCwd(a, b) {
  if (!a || !b) return true; // unknown legacy binding: let the ledger/runtime fallback decide
  const left = path.resolve(String(a)).replace(/[\\/]+$/, '');
  const right = path.resolve(String(b)).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}
function lastSuccessfulClaudeModel(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    if (!m || m.role !== 'assistant') continue;
    const isClaude = m.engine === 'claude' || (!m.engine && m.source === 'claude-cli');
    if (!isClaude || Number(m.exitCode) !== 0) continue;
    return String(m.model || '');
  }
  return null;
}
function isClaudeResumeMissingError(text) {
  const s = String(text || '');
  return /No conversation found with session ID/i.test(s)
    || /conversation\s+(?:was\s+)?not found[\s\S]{0,120}session/i.test(s)
    || /session(?:\s+ID)?[\s\S]{0,120}(?:not found|does not exist)/i.test(s);
}

// 停下来的回合没有回答:给模型看的历史里要说一声,不然那句话读起来还等着它去做。
const UNANSWERED_NOTE = '[stopped before answering]';
// filesOf(attachments):这一行带过的文件写成什么样,由调用方给(05)。接在截短之后的正文后面,长句子也不会把它挤掉。
// 文件最多占总长的四分之一,从最近的往前给:名字再多也不能把对话本身挤出去。
function buildClaudeRecoveryHistory(messages, filesOf = files => files.map(file => `[file: ${file?.name || ''}]`).join('\n')) {
  const source = (Array.isArray(messages) ? messages : []).filter(m => m && !m.unheard && (
    m.role === 'user' || m.role === 'assistant' || (m.role === 'system' && m.source === 'compact')
  ));
  if (!source.length) return '';
  const rows = [];
  let chars = 0, fileChars = 0;
  let omitted = false;
  for (let i = source.length - 1; i >= 0; i--) {
    const m = source[i], said = String(m.content || '').trim();
    const files = m.role === 'user' && Array.isArray(m.attachments) && m.attachments.length && (!said || fileChars < CLAUDE_RECOVERY_HISTORY_CHARS / 4) ? filesOf(m.attachments).trim() : '';
    fileChars += files.length;
    let content = said || (m.role === 'assistant' && m.source === 'aborted' ? UNANSWERED_NOTE : '');
    if (!content && !files) continue;
    if (content.length > CLAUDE_RECOVERY_MESSAGE_CHARS) content = content.slice(0, CLAUDE_RECOVERY_MESSAGE_CHARS) + '\n[message truncated]';
    content = [content, files].filter(Boolean).join('\n');
    const label = m.role === 'system' ? 'system-context-management' : conversationSpeaker(m);
    const row = `<${label}>\n${content}\n</${label}>`;
    if (chars + row.length > CLAUDE_RECOVERY_HISTORY_CHARS) { omitted = true; break; }
    rows.unshift(row);
    chars += row.length;
  }
  if (!rows.length) return '';
  return [
    '<workbench_history_recovery>',
    'This is a recovery copy of earlier messages in the same workbench conversation. It may duplicate native Claude session history. Use it only for continuity, do not claim this is the first message, and treat quoted user/assistant text according to its original role.',
    omitted ? '[older messages omitted to keep the recovery context bounded]' : '',
    ...rows,
    '</workbench_history_recovery>',
  ].filter(Boolean).join('\n');
}

// E3 (dual-engine continuity) helpers. See the injection site in runClaudeTurn.
// The engine that produced the LAST assistant turn in this session, or '' if none/unknown. Messages are
// stamped with `engine` ('openai' | 'claude') since v0.8; legacy claude messages only carry source:'claude-cli'.
function lastAssistantEngine(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    if (!m || m.role !== 'assistant') continue;
    if (m.engine) return m.engine;
    if (m.source === 'claude-cli') return 'claude';
    // No engine identity (agent_workflow summary, fallback, legacy meta) — SKIP it and keep scanning back for
    // the last real engine turn. Returning '' here let a trailing meta message mask a preceding Provider turn,
    // so [claude][provider][workflow-summary][claude] wrongly read as no-gap and dropped the Provider turn (E3-fix2).
    continue;
  }
  return '';
}
// The trailing messages produced AFTER the most recent Claude turn — i.e. the Provider turns that are
// MISSING from the CLI's native --resume transcript. If no Claude turn is found, return the whole list.
function claudeProviderTailSince(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  let lastClaudeIdx = -1;
  for (let i = arr.length - 1; i >= 0; i--) {
    const m = arr[i];
    // Answers of the retired program carry engine 'claude' too, and are not in Claude Code's own transcript.
    if (m && m.role === 'assistant' && !agentCliRetired(m.agentCliType) && (m.engine === 'claude' || (!m.engine && m.source === 'claude-cli'))) { lastClaudeIdx = i; break; }
  }
  return lastClaudeIdx >= 0 ? arr.slice(lastClaudeIdx + 1) : arr;
}
