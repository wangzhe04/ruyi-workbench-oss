require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E (第41波 41b): 表驱动工具注册表的「guard 声明化」行为锁 + 分发行为直测。
// 不靠 grep 源码形状 —— 直接 require server.js 内省 TOOL_HANDLERS 注册表(模块拆分/重排后依然有效,
// 这正是 V2.0「静态锁行为化」的样板):
//   L1 每个条目:handler 是函数、paths 已声明(可为 null)、paths 取值合法。
//   L2 paths === null → 必须有非空 guardNote(「忘了声明」与「录在案的豁免」从结构上分开)。
//   L3 paths 非 null → handler 源必须含 guardFileToolPath(/guardDownloadDest( 调用 —— 触路径工具没护栏 = 锁红
//      (archive_zip 漏 guard[第27波]、desktop_screenshot 越界写[第36波] 这类漏审整类收口)。
//   L4 注册表键集 === NATIVE_TOOL_PACKS 键集(分发与目录漂移 = 锁红);每个键都有 tier 声明。
//   L5 edit/exec 级工具必须在注册表(tier 表覆盖不到的 exec/edit 工具 = nativeToolGate 盲区)。
//   B1 toolCall 未知工具 → throw「Unknown tool」(与旧 switch default 同形同文)。
//   B2 真实分发:glob 走表内 handler 成功返回;out-of-bounds file_read(远端 provider)被 guard 拒 —
//      证明 handler 里的 guard 不是摆设而是接在同一 ctx 上。
//   B3 第41波首擒:project_snapshot 补读闸后,远端 provider 越界列目录被拒(与 file_list 同闸)。
const path = require('path'), fs = require('fs'), os = require('os');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const UNIT_DATA = path.join(os.tmpdir(), 'wcw-tool-dispatch-units');

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

fs.rmSync(UNIT_DATA, { recursive: true, force: true }); fs.mkdirSync(UNIT_DATA, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = UNIT_DATA;
const S = require(SERVER);

const REG = S.TOOL_HANDLERS, TIER = S.NATIVE_TOOL_TIER, PACKS = S.NATIVE_TOOL_PACKS;
const names = Object.keys(REG);

// ── L1/L2/L3: 逐条目声明纪律 ──
const PATHS_VALUES = new Set(['read', 'write', 'both', 'conditional']);
let l1Bad = [], l2Bad = [], l3Bad = [];
for (const n of names) {
  const e = REG[n];
  if (!e || typeof e.handler !== 'function' || !Object.prototype.hasOwnProperty.call(e, 'paths')
    || !(e.paths === null || PATHS_VALUES.has(e.paths))) l1Bad.push(n);
  if (e && e.paths === null && !(typeof e.guardNote === 'string' && e.guardNote.trim())) l2Bad.push(n);
  if (e && e.paths !== null) {
    const src = e.handler.toString();
    if (!/guardFileToolPath\(|guardDownloadDest\(|openReadRoot\(/.test(src)) l3Bad.push(n);
  }
}
ok(names.length === 130, `L1 注册表 130 个工具(170-6 加了「说好的事」;3.3 去掉机器人那一个;新增两个 HyperLink、两个动作工具、媒体生成和管家的两个线程记忆工具，实得 ${names.length})`);
ok(['threads_search', 'thread_read'].every(name => names.includes(name) && TIER[name] === 'read' && REG[name].paths === null),
  'L1c 两个新增跨线程工具真实入册且只读,沿用无文件路径的声明');
const mediaDeclarations = [
  ['hyperlink', 'read', null], ['hyperlink_select', 'edit', null],
  ['motion_search', 'read', 'read'], ['motion_build', 'exec', 'both'], ['media_generate', 'exec', 'write'],
];
ok(mediaDeclarations.every(([name, tier, paths]) => names.includes(name) && TIER[name] === tier && REG[name].paths === paths),
  'L1d HyperLink、动作工具和媒体生成的权限级别与路径声明一致');
// 117m-A4 伴随断言(重钉一个数就补一条更强的):这个数必须与 facts.json 里现算的那一份【同源】,
// 免得下一波只改一处数字就把三处锁哄过去(facts.json 由 facts-generate 从 TOOL_HANDLERS 重算)。
ok(names.length === require(path.join(__dirname, '..', 'facts.json')).nativeTools,
  `L1b 注册表工具数与 facts.json 同源(${names.length} vs ${require(path.join(__dirname, '..', 'facts.json')).nativeTools})`);
ok(l1Bad.length === 0, 'L1 每条目 handler/paths 声明齐整' + (l1Bad.length ? ' → ' + l1Bad.join(',') : ''));
ok(l2Bad.length === 0, 'L2 paths:null 条目全部带 guardNote(录在案豁免)' + (l2Bad.length ? ' → ' + l2Bad.join(',') : ''));
ok(l3Bad.length === 0, 'L3 paths 非 null 条目 handler 内全部含 guard 调用' + (l3Bad.length ? ' → ' + l3Bad.join(',') : ''));
// openReadRoot 是十个遍历类工具共用的开头:它自己得过读闸,上面那一格才算数。
ok(/guardFileToolPath\(/.test(require('./lib/source-slice').functionBlock(fs.readFileSync(SERVER, 'utf8'), 'openReadRoot')), 'L3b openReadRoot 过 guardFileToolPath 读闸');

// ── L4/L5: 表间一致性 ──
const packNames = Object.keys(PACKS);
const onlyReg = names.filter(n => !packNames.includes(n));
// tool_open / tool_call are turned into the target call before dispatch (06y resolveDirectoryCall, tool loading state in 07).
const closurePacks = new Set(['send_to_agent', 'tool_open', 'tool_call']);
const onlyPack = packNames.filter(n => !names.includes(n) && !closurePacks.has(n)); // provider/node closure dispatch, not a global handler
ok(onlyReg.length === 0 && onlyPack.length === 0, 'L4 注册表键集 === NATIVE_TOOL_PACKS 键集(send_to_agent 在回合闭包分发)' + ((onlyReg.length || onlyPack.length) ? ` → reg-only:${onlyReg} pack-only:${onlyPack}` : ''));
ok(PACKS.send_to_agent === 'agents', 'L4b 定向协作消息归agents包');
const mailConfig = { ...S.defaultConfig(), toolLoadingMode: 'auto' };
const skillTools = S.buildOpenAiTools(mailConfig, null, { skillsEnabled: true });
ok(!REG.skill_step && !TIER.skill_step && !PACKS.skill_step && !skillTools.some(t => t.function.name === 'skill_step')
  && skillTools.some(t => t.function.name === 'skill_read'), 'L4f 技能按需读取，无步骤回执工具');
const mainMailTools = S.buildOpenAiTools(mailConfig, null, { sendToAgentEnabled: true });
const mainMailLoading = S.createToolLoadingState(mailConfig, '你好', null, mainMailTools, null, null);
ok(!mainMailLoading.current().some(t => t.function.name === 'send_to_agent'), 'L4c 普通闲聊起手不自动装载消息schema');
const loadedMail = mainMailLoading.load({ packs: ['agents'] });
ok(loadedMail.loaded.includes('send_to_agent') && mainMailLoading.current().some(t => t.function.name === 'send_to_agent'), 'L4d 主回合tool_load agents取得send_to_agent');
const peerMailTools = S.buildOpenAiTools(mailConfig, null, { noAgentTools: true, sendToAgentEnabled: true, tierFilter: 'read' });
ok(peerMailTools.some(t => t.function.name === 'send_to_agent') && !peerMailTools.some(t => t.function.name === 'orchestrate_agents'), 'L4e 子节点仍可通信且不能嵌套编排');
const noTier = names.filter(n => !Object.prototype.hasOwnProperty.call(TIER, n));
ok(noTier.length === 0, 'L4 每个注册工具都有 NATIVE_TOOL_TIER 声明' + (noTier.length ? ' → ' + noTier.join(',') : ''));
const tierOrphan = Object.keys(TIER).filter(n => !names.includes(n) && n !== 'propose_task' && !closurePacks.has(n));
ok(tierOrphan.length === 0, 'L5 tier 表无注册表外孤儿(propose_task/send_to_agent 走闭包特例,有意豁免)' + (tierOrphan.length ? ' → ' + tierOrphan.join(',') : ''));
const dangerous = names.filter(n => TIER[n] === 'edit' || TIER[n] === 'exec');
ok(dangerous.length > 0 && dangerous.every(n => REG[n]), 'L5 edit/exec 级工具全部在注册表(' + dangerous.length + ' 个)');

// ── B1: 未知工具 —— 与旧 switch default 同形同文 ──
let threw = '';
try { await S.toolCall('__no_such_tool__', {}); } catch (e) { threw = String((e && e.message) || e); }
ok(threw === 'Unknown tool: __no_such_tool__', 'B1 未知工具 throw「Unknown tool: __no_such_tool__」');

// ── B2/B3: 真实分发 + guard 接线 ──
const P = (base) => ({ providers: [{ id: 'p', type: 'openai-compat', baseUrl: base, apiKey: 'k', model: 'm' }], activeProvider: 'p' });
const WS = path.join(UNIT_DATA, 'ws'); fs.mkdirSync(WS, { recursive: true });
fs.writeFileSync(path.join(WS, 'a.js'), '// x');
const ctxRemote = { config: { ...P('https://api.deepseek.com'), defaultWorkspace: WS }, session: { cwd: WS } };
const OUTSIDE = path.join(os.tmpdir(), 'wcw-tool-dispatch-OUTSIDE');
fs.rmSync(OUTSIDE, { recursive: true, force: true }); fs.mkdirSync(OUTSIDE, { recursive: true });
fs.writeFileSync(path.join(OUTSIDE, 'secret.txt'), 'secret');

const g1 = await S.toolCall('glob', { root: WS, pattern: '*.js' }, ctxRemote);
ok(g1 && g1.ok === true && Array.isArray(g1.files) && g1.files.length === 1, 'B2 glob 经表驱动分发正常工作区内列举');
const g2 = await S.toolCall('file_read', { path: path.join(OUTSIDE, 'secret.txt') }, ctxRemote);
ok(g2 && g2.ok === false && g2.code === 'not-allowed', 'B2 远端 provider 越界 file_read 被 guard 拒(guard 接在同一 ctx)');
const g3 = await S.toolCall('project_snapshot', { root: OUTSIDE }, ctxRemote);
ok(g3 && g3.ok === false && g3.code === 'not-allowed', 'B3 第41波首擒:project_snapshot 越界列目录(远端)与 file_list 同闸拒');
const g4 = await S.toolCall('project_snapshot', { root: WS }, ctxRemote);
ok(g4 && g4.ok === true && Array.isArray(g4.files), 'B3 project_snapshot 工作区内照常可用');

// B3b: EOL contract — reads disclose the source format, line-mode display is LF, and edits/writes preserve
// a uniform target file's style instead of creating CRLF/LF mixtures.
const EOL = path.join(WS, 'line-endings'); fs.mkdirSync(EOL, { recursive: true });
const crlfFile = path.join(EOL, 'crlf.txt'); fs.writeFileSync(crlfFile, 'alpha\r\nbeta\r\n', 'utf8');
const crlfRead = await S.toolCall('file_read', { path: crlfFile }, ctxRemote);
ok(crlfRead && crlfRead.sourceLineEnding === 'crlf' && crlfRead.contentLineEnding === 'crlf', 'B3b file_read 字符模式披露 CRLF 源/内容换行');
const crlfLines = await S.toolCall('file_read', { path: crlfFile, lineOffset: 1, lineLimit: 2 }, ctxRemote);
ok(crlfLines && crlfLines.sourceLineEnding === 'crlf' && crlfLines.contentLineEnding === 'lf', 'B3b file_read 行模式披露 CRLF 源与 LF 展示内容');
const crlfEdit = await S.toolCall('file_edit', { path: crlfFile, oldText: 'alpha\nbeta', newText: 'ALPHA\nBETA' }, ctxRemote);
const crlfAfterEdit = fs.readFileSync(crlfFile, 'utf8');
ok(crlfEdit && crlfEdit.ok === true && crlfEdit.normalizedOldText === true && /^ALPHA\r\nBETA\r\n$/.test(crlfAfterEdit), 'B3b LF anchor edits CRLF file and preserves full CRLF');
const crlfWrite = await S.toolCall('file_write', { path: crlfFile, content: 'fresh\ncontent\n' }, ctxRemote);
ok(crlfWrite && crlfWrite.ok === true && crlfWrite.writtenLineEnding === 'crlf' && fs.readFileSync(crlfFile, 'utf8') === 'fresh\r\ncontent\r\n', 'B3b file_write preserves existing CRLF style');
const lfNew = path.join(EOL, 'new.js');
const lfWrite = await S.toolCall('file_write', { path: lfNew, content: 'const a = 1;\nconst b = 2;\n' }, ctxRemote);
ok(lfWrite && lfWrite.ok === true && lfWrite.writtenLineEnding === 'lf' && fs.readFileSync(lfNew, 'utf8').includes('\n') && !fs.readFileSync(lfNew, 'utf8').includes('\r'), 'B3b new source file defaults to LF');
const cmdNew = path.join(EOL, 'run.cmd');
const cmdWrite = await S.toolCall('file_write', { path: cmdNew, content: '@echo off\necho ok\n' }, ctxRemote);
ok(cmdWrite && cmdWrite.ok === true && cmdWrite.writtenLineEnding === 'crlf' && fs.readFileSync(cmdNew, 'utf8') === '@echo off\r\necho ok\r\n', 'B3b new Windows launcher defaults to CRLF');
const mixedFile = path.join(EOL, 'mixed.txt'); fs.writeFileSync(mixedFile, 'one\r\ntwo\nthree\r\n', 'utf8');
const mixedEdit = await S.toolCall('file_edit', { path: mixedFile, oldText: 'one\ntwo', newText: 'ONE\nTWO' }, ctxRemote);
ok(mixedEdit && mixedEdit.ok === false && mixedEdit.sourceLineEnding === 'mixed' && Array.isArray(mixedEdit.hints) && mixedEdit.hints.some(h => h.includes('混用')), 'B3b mixed EOL file refuses implicit anchor conversion');

// B4 (M5 对抗验证 HIGH 收口): code 工具族越界读(远端 provider)与 file 族同闸拒 —— 此前 paths:null 漏接 guardFileToolPath,
// 远端模型可越界读任意代码文件内容外传。逐一断言 6 个工具(含本轮新增 codebase_symbol_search)同闸拒绝。
for (const tn of ['codebase_symbol_search', 'dependency_inventory', 'code_review_scan', 'frontend_audit', 'claude_md_audit', 'docs_search', 'data_profile']) {
  const body = tn === 'docs_search' ? { root: OUTSIDE, query: 'x' }
    : (tn === 'codebase_symbol_search' ? { root: OUTSIDE, symbol: 'secret' }
      : (tn === 'data_profile' ? { path: OUTSIDE + '/x.csv' } : { root: OUTSIDE }));
  const r = await S.toolCall(tn, body, ctxRemote);
  ok(r && r.ok === false && r.code === 'not-allowed', 'B4 ' + tn + ' 越界读(远端 provider)被 guard 拒');
}

// ── B5 127-114c③: audio_transcribe 真实分发(进程内迷你 ASR 桩) ──
// 判据(45号文§4⑤):读本地音频(guardFileToolPath 同闸)→ 114b 同一支出站体 → 返回值标 untrusted:true。
// 反向闸形状也在此:未配置/非音频扩展名/越界,三条都必须是规整的 ok:false,不抛。
{
  // 107-A1:同一个桩认两种协议 —— /audio/transcriptions 回 Whisper 形({text}),/chat/completions 回
  // 对话形(choices[0].message.content + prompt_tokens/completion_tokens),并把收到的 data URI mime
  // 回显出来(B5c 靠它证明工具通道送的是用户原文件、没被转码)。
  const asrSrv = require('http').createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      if (String(req.url || '').includes('/chat/completions')) {
        let mime = '';
        try {
          const body = JSON.parse(raw.toString('utf8'));
          const part = body.messages[0].content.find(c => c && c.type === 'input_audio');
          mime = (String(part.input_audio.data).match(/^data:([^;,]*);base64,/) || [])[1] || '';
        } catch { mime = '(unparsed)'; }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{ index: 0, message: { role: 'assistant', content: '[b5-asr-chat] mime=' + mime + ' bytes=' + raw.length } }],
          usage: { prompt_tokens: 42, completion_tokens: 5 },
        }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ text: '[b5-asr] bytes=' + raw.length }));
    });
  });
  await new Promise(r => asrSrv.listen(0, '127.0.0.1', r));
  const asrPort = asrSrv.address().port;
  const cfgFile = path.join(UNIT_DATA, 'config.json');
  const writeAsrCfg = (withAsr, asrProtocol) => fs.writeFileSync(cfgFile, JSON.stringify({
    providers: [{ id: 'p', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + asrPort, apiKey: 'k', model: 'm', ...(asrProtocol ? { asrProtocol } : {}) }],
    activeProvider: 'p', defaultWorkspace: WS,
    ...(withAsr ? { asrProviderId: 'p', asrModel: 'fake-asr-v1' } : {}),
  }));
  const audioFile = path.join(WS, 'meeting.webm');
  fs.writeFileSync(audioFile, Buffer.from('1a45dfa39f4286810123456789abcdef', 'hex'));
  writeAsrCfg(false);
  const t0 = await S.toolCall('audio_transcribe', { path: audioFile }, ctxRemote);
  ok(t0 && t0.ok === false && t0.code === 'asr.not_configured', 'B5 未配置 → asr.not_configured(规整失败不抛)');
  writeAsrCfg(true);
  const t1 = await S.toolCall('audio_transcribe', { path: audioFile }, ctxRemote);
  ok(t1 && t1.ok === true && typeof t1.text === 'string' && t1.text.includes('[b5-asr]'), 'B5 audio_transcribe 成功返回转写文本 — got ' + JSON.stringify(t1 && t1.text));
  ok(t1 && t1.untrusted === true, 'B5 返回值标 untrusted:true(26 号文 §4 判据原文)');
  ok(t1 && t1.model === 'fake-asr-v1' && t1.estimated === true, 'B5 回执带 model 与 estimated:true 估算标记');
  await new Promise(r => setTimeout(r, 300));
  let b5Ledger = '';
  try { for (const fn of fs.readdirSync(path.join(UNIT_DATA, 'usage'))) { if (fn.endsWith('.jsonl')) b5Ledger += fs.readFileSync(path.join(UNIT_DATA, 'usage', fn), 'utf8'); } } catch { /* ignore */ }
  ok(b5Ledger.includes('"note":"asr"') && b5Ledger.includes('"kind":"aux"'), 'B5 工具路径转写也记账 kind:aux note:asr');
  const t2 = await S.toolCall('audio_transcribe', { path: path.join(WS, 'a.js') }, ctxRemote);
  ok(t2 && t2.ok === false && /扩展名/.test(String(t2 && t2.error || '')), 'B5 非音频扩展名被白名单规整拒');
  fs.writeFileSync(path.join(OUTSIDE, 'secret.webm'), 'x');
  const t3 = await S.toolCall('audio_transcribe', { path: path.join(OUTSIDE, 'secret.webm') }, ctxRemote);
  ok(t3 && t3.ok === false && t3.code === 'not-allowed', 'B5 越界 audio_transcribe 被 guard 拒(与 file_read 同闸)');
  // 107-A1:同一把工具、同一份文件,provider 上挂 asrProtocol:'chat-audio' 后改打 /chat/completions。
  //   B5b 协议真的分叉了(回执文本来自 chat 分支的桩,Whisper 分支的桩给不出这句话);
  //   B5c 附件/工具通道【不转码】—— data URI 的 mime 就是用户原文件的 audio/webm;
  //   B5d chat 回体的 usage(prompt_tokens/completion_tokens)映射对了 → estimated 从 true 变 false。
  writeAsrCfg(true, 'chat-audio');
  const t4 = await S.toolCall('audio_transcribe', { path: audioFile }, ctxRemote);
  ok(t4 && t4.ok === true && String(t4.text || '').includes('[b5-asr-chat]'), 'B5b chat-audio 协议改打 /chat/completions — got ' + JSON.stringify(t4 && t4.text));
  ok(t4 && String(t4.text || '').includes('mime=audio/webm'), 'B5c 工具/附件通道送用户原文件(data URI mime=audio/webm,不转码)');
  ok(t4 && t4.estimated === false, 'B5d chat 回体 usage(prompt_tokens/completion_tokens)映射对 → 不落估算');
  // B5b 那一趟又落了一条 usage 账 —— appendUsageLedger 是链式异步落盘,不等它就 process.exit(),
  // Windows 上 libuv 会在 `src\win\async.c:76` 的 `!(handle->flags & UV_HANDLE_CLOSING)` 上硬断
  // (退出码 0xC0000409),断言全绿但整件判红。与 B5 上面那一处 300ms 是同一个理由,不是凑巧。
  await new Promise(r => setTimeout(r, 300));
  await new Promise(r => asrSrv.close(r));
}

console.log(fail ? `\nTOOL-DISPATCH E2E: ${fail} FAIL` : '\nTOOL-DISPATCH E2E: ALL PASS');
process.exit(fail ? 1 : 0);
})();
