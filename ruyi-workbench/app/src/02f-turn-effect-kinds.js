// 02f-turn-effect-kinds.js - 架构还债批 3·B: 从 02-session-store.js 搬出的回合摘要工具分类表与不可逆操作账分类(纯数据+纯函数;buildTurnSummary 仍在 02;纯搬家,零行为变更)。
const TURN_SUMMARY_FILE_TOOLS = new Set(['file_write', 'file_edit', 'file_delete']);
const TURN_SUMMARY_COMMAND_TOOLS = new Set(['powershell_run', 'script_run', 'shell_send']);

// Desktop writes require both execution permission and an exclusive lease.
const ACC_DESKTOP_WRITE_TOOLS = new Set([
  'mouse_click', 'mouse_move', 'mouse_drag', 'mouse_scroll', 'scroll_at', 'type_text', 'press_key', 'hotkey', 'key_down', 'key_up',
  'focus_window', 'resize_window', 'move_window', 'minimize_window', 'maximize_window', 'close_window', 'set_window_topmost',
  'ui_invoke', 'ui_step', 'ui_steps', 'ocr_click', 'vision_click', 'macro_run', 'batch_actions', 'act_and_verify', 'launch_application',
  'set_clipboard', 'set_clipboard_image', 'message_box', 'show_notification',
  'unreal_do',   // 只在装了虚幻的电脑上有:在编辑器里做几步,不碰键鼠;停止键、演示和独占一样管它
]);

// v0.9-S4: keys a bridged/creation tool result may use to report a file it produced (ACC document creation,
// screenshot tools, office bridges all echo one of these). Harvested into turn_summary.artifacts alongside
// this turn's journal `create` entries. Purely a hint source — never a security boundary (the preview
// endpoint re-checks every path against the allowed roots regardless of how it entered a summary).
const ARTIFACT_OUTPUT_PATH_KEYS = ['output_path', 'outputPath', 'saved_path', 'savedPath'];
// v1.5-W1.5: ACC(官方原生 MCP)的写族文档工具返回 {success:true, path:...} —— 裸 `path` 不在
// ARTIFACT_OUTPUT_PATH_KEYS 里(读类工具 read_document/file_info 也回 path,加进去会把「读过的文件」误登记
// 为产物)。所以对 bridged 工具改用「工具名限定的 path 收割」:仅当工具名匹配写族时,才把结果里的字符串
// `path` 当产物。这是对已装 旧版 ACC(未回 output_path)的兼容层;新版 ACC 已同时回 output_path,走上面的
// 通用键即可。判定纯按名字前缀 + 结果 success:true,不做 I/O。裸名(去 serverId__ 前缀)参与匹配。
// 明确写族名(ACC 与常见 office bridge):write_document/write_excel/write_pdf/write_docx。
const ARTIFACT_BRIDGED_WRITE_NAMES = new Set(['write_docx', 'write_excel', 'write_pdf', 'write_document']);
// 前缀写族:名字以这些开头的 bridged 工具也算「产出文件」(create_*/export_*/save_*/write_*)。
const ARTIFACT_BRIDGED_WRITE_PREFIXES = ['write_', 'create_', 'export_', 'save_'];
// 去掉 bridged 工具的 serverId__ 前缀,取裸工具名(collectBridgedTools 用 `${prefix}__${toolName}` 拼接)。
function unprefixedBridgedName(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('__');
  return i >= 0 ? s.slice(i + 2) : s;
}
function isBridgedWriteTool(name) {
  const bare = unprefixedBridgedName(name);
  if (ARTIFACT_BRIDGED_WRITE_NAMES.has(bare)) return true;
  return ARTIFACT_BRIDGED_WRITE_PREFIXES.some(p => bare.startsWith(p));
}
// Workbench tools whose effect we can attribute precisely; anything the claude CLI runs OUTSIDE this set
// (native Edit/Write/Bash, which never reach toolCall) only counts as a command.
const TURN_SUMMARY_KNOWN_TOOLS = new Set([
  ...TURN_SUMMARY_FILE_TOOLS, ...TURN_SUMMARY_COMMAND_TOOLS,
  'todo_write', 'file_read', 'file_list', 'file_search', 'glob', 'project_snapshot', 'git_status',
  'git_diff', 'git_log', 'git_commit', // v1.0-S4 git 工具族
  'dependency_inventory', 'code_review_scan', 'frontend_audit', 'claude_md_audit', 'docs_search', 'codebase_symbol_search',
  'shell_start', 'shell_poll', 'shell_kill', 'shell_list', 'http_request', 'browser_open', 'office_open',
  'desktop_screenshot', 'keyboard_send_keys', 'permission_prompt',
  // v1.1-W2 (T1): 新五工具是内建可撤销工具(journal 驱动) —— 归入 KNOWN 集合,故 claude 引擎不会把它们误计为「命令」。
  // 它们产生的 journal 条目由 buildTurnSummary 的 journalEntries 叠加为 filesChanged(revertible:true)。
  'file_move', 'file_copy', 'archive_zip', 'archive_unzip', 'http_download', 'media_generate', 'motion_build', 'motion_search',
]);
// ── 第72波(EC-E 切片三):不可逆操作正向账 ─────────────────────────────────────────────────
// toolIsRevertible 是名字级承诺 + journal 缺位这个负信号;exec/desktop/network 类操作天然不在变更清单,
// 此前只有一个 commands 计数 —— 「这个任务到底干过哪些撤不掉的事」无处可查。本账在回合摘要里正向记录
// 每一条【有副作用且无 journal 快照】的工具调用:{kind, name, detail, ok}。
// 收录判据(与权限系统同一风险分级,不另立启发式):
//  - 内建:nativeToolTier(name)==='exec' 且非可撤销(journal 族已被 toolIsRevertible 覆盖)且非编排元工具;
//  - 桥接:bridgedToolTier 默认即 'exec'(未知一律最严)——只收显式已知会留副作用的族,防把未知 MCP 的
//    只读调用误记为不可逆(谎报比漏报更糟:用户会不再信任账);未命中白名单的桥接 exec 不记账(不谎称账全);
//  - claude 引擎未知名:CLI 原生工具不过 toolCall —— Bash 族/Edit/Write 直落盘无 journal(08:238 注),记账;
//    其余未知名保持原样只进 commands 计数。
// 注意:exec 命令【结果失败也记账】(ok:false)——命令已跑,副作用可能已发生;与文件工具「失败=未改动」不同。
const IRREVERSIBLE_NATIVE_KIND = {
  powershell_run: 'exec', script_run: 'exec', shell_start: 'exec', shell_send: 'exec', shell_kill: 'exec',
  motion_build: 'exec', git_commit: 'exec', mcp_configure: 'exec',
  keyboard_send_keys: 'desktop', browser_open: 'desktop', office_open: 'desktop', desktop_screenshot: 'desktop',
  http_request: 'network', media_generate: 'network',
};
// 桥接(exec 默认)里的已知副作用族 → kind;未列出的桥接 exec 工具不记账(见上「不谎称账全」)。
const IRREVERSIBLE_BRIDGED_KIND = {
  run_command: 'exec', kill_process: 'exec', launch_application: 'exec', unreal_do: 'exec',
  mouse_click: 'desktop', mouse_move: 'desktop', mouse_drag: 'desktop', mouse_scroll: 'desktop', scroll_at: 'desktop',
  type_text: 'desktop', press_key: 'desktop', hotkey: 'desktop', key_down: 'desktop', key_up: 'desktop', ui_step: 'desktop', ui_steps: 'desktop',
  ui_invoke: 'desktop', ocr_click: 'desktop', vision_click: 'desktop', act_and_verify: 'desktop', batch_actions: 'desktop', macro_run: 'desktop',
  set_clipboard: 'desktop', set_clipboard_image: 'desktop', close_window: 'desktop', move_window: 'desktop',
  resize_window: 'desktop', minimize_window: 'desktop', maximize_window: 'desktop', set_window_topmost: 'desktop',
  message_box: 'desktop', show_notification: 'desktop', beep: 'desktop', play_sound: 'desktop', notify_attention: 'desktop',
  browser_open: 'network', fetch: 'network',
};
const CLAUDE_IRREVERSIBLE_KIND = {
  Bash: 'exec', BashOutput: 'exec', KillBash: 'exec', KillShell: 'exec',
  Edit: 'exec', Write: 'exec', MultiEdit: 'exec', NotebookEdit: 'exec', // CLI 直落盘,工作台无 journal(08:238)
};
// 审计 N1:`tool_invoke_read/edit/exec {name, arguments}` 是代理入口,真正跑的是 input.name。回合摘要/不可逆账
// 一律按【真正被调用的那个工具】的名字记(unit/tool-metadata-consistency M2 的 EXEC_NOT_LEDGERED 早就这么承诺)。
// 代理目标读不出来(缺 name / 不是字符串)原样返回,按代理名字记(不谎称账全)。
function unwrapToolInvokeCall(tc) {
  if (!tc || typeof tc !== 'object' || typeof tc.name !== 'string' || !tc.name.startsWith('tool_invoke_')) return tc;
  const input = (tc.input && typeof tc.input === 'object') ? normalizeToolInvokeArgs(tc.input) : null;   // 写歪的壳按实际执行的那份记
  const target = input && typeof input.name === 'string' ? input.name.trim() : '';
  if (!target || target.startsWith('tool_invoke_')) return tc;
  const inner = (input.arguments && typeof input.arguments === 'object' && !Array.isArray(input.arguments)) ? input.arguments : {};
  return { ...tc, name: target, input: inner };
}
// 2026-10 真机复盘(4 天 86 次代理调用、17 次失败):失败几乎全在 {name, arguments} 这层壳上,目标工具自己的参数一次没错过。
// 其中两种写歪的壳可以【确定地】还原成正统形状:
//   self_wrap    {name:'tool_invoke_read', arguments:{name:'file_read', arguments:{…}}} —— 把整次函数调用当成了代理参数(3 次)
//   nested_name  {arguments:{name:'web_search', arguments:{…}}}                            —— 目标名塞进了 arguments(4 次)
// 只认内层【恰好就是一层 {name, arguments?} 壳】、且 name 长得像工具名的形状:内层还有别的键(那是目标工具自己的参数)一律不动,
// 交给原路径报错。完全没写 name({arguments:{query}})猜不出目标,不在这里补(12 回一条带正确形状示例的错误)。
// 返回 { args, repair };repair 为 null 表示没动(args 是同一个引用)。
const TOOL_INVOKE_TARGET_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
function toolInvokeInnerEnvelope(v) {
  let inner = v;
  if (typeof inner === 'string') { try { inner = JSON.parse(inner); } catch { return null; } }
  if (!inner || typeof inner !== 'object' || Array.isArray(inner)) return null;
  if (typeof inner.name !== 'string' || !TOOL_INVOKE_TARGET_NAME.test(inner.name.trim())) return null;
  if (!Object.keys(inner).every(k => k === 'name' || k === 'arguments')) return null;
  return inner.arguments === undefined ? { name: inner.name } : { name: inner.name, arguments: inner.arguments };
}
function toolInvokeEnvelopeRepair(args) {
  let out = args;
  let repair = null;
  // 最多剥两层(真机只见过一层)。上限不能再放:Claude CLI 路径上权限桥看到的是【还原前】的原始入参,06i 高风险扫描只摊平
  // 8 层(STEWARD_EXEMPT_INPUT_DEPTH);剥两层时能被执行的形状里,命令串最深在第 4 层,全在扫描范围内。剥不开的照旧被拒。
  for (let depth = 0; depth < 2; depth += 1) {
    if (!out || typeof out !== 'object' || Array.isArray(out)) break;
    const inner = toolInvokeInnerEnvelope(out.arguments);
    if (!inner) break;
    const outerName = typeof out.name === 'string' ? out.name.trim() : '';
    if (outerName.startsWith('tool_invoke_')) { out = inner; repair = repair || 'self_wrap'; continue; }
    const outerOnlyEnvelope = Object.keys(out).every(k => k === 'name' || k === 'arguments');
    if (!outerName && outerOnlyEnvelope && (out.name == null || typeof out.name === 'string')) { out = inner; repair = repair || 'nested_name'; continue; }
    break;
  }
  return { args: out, repair };
}
// tool_invoke_* 入参归一:先还原上面两种写歪的壳;name 去首尾空白(修前带空格的 ' file_read ' 报「tool not found」);arguments 给成
// JSON 字符串(模型常这么写)时解析成对象 —— 解析不出对象的原样保留,交给入参校验给出「arguments 必须是对象」。
function normalizeToolInvokeArgs(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  let out = toolInvokeEnvelopeRepair(args).args;
  if (typeof out.name === 'string' && out.name !== out.name.trim()) out = { ...out, name: out.name.trim() };
  if (typeof out.arguments === 'string') {
    try {
      const v = JSON.parse(out.arguments);
      if (v && typeof v === 'object' && !Array.isArray(v)) out = { ...out, arguments: v };
    } catch { /* 不是 JSON:保持字符串,由入参校验报错 */ }
  }
  return out;
}
const IRREVERSIBLE_LEDGER_MAX = 50;
function irreversibleToolKind(name) {
  const n = String(name || '');
  if (Object.prototype.hasOwnProperty.call(IRREVERSIBLE_NATIVE_KIND, n)) return IRREVERSIBLE_NATIVE_KIND[n];
  if (Object.prototype.hasOwnProperty.call(CLAUDE_IRREVERSIBLE_KIND, n)) return CLAUDE_IRREVERSIBLE_KIND[n];
  const bare = unprefixedBridgedName(n);
  if (bare !== n && Object.prototype.hasOwnProperty.call(IRREVERSIBLE_BRIDGED_KIND, bare)) return IRREVERSIBLE_BRIDGED_KIND[bare];
  return '';
}
// 账条 detail:从 input 里挑最有辨识度的字段(command/url/path/text),截断 120 字符;全工具调用正文
// 本就存在会话里,无新增暴露面。
function irreversibleDetail(input) {
  const o = (input && typeof input === 'object') ? input : {};
  for (const k of ['command', 'cmd', 'code', 'script', 'url', 'path', 'text', 'name', 'pid']) {
    if (typeof o[k] === 'string' && o[k].trim()) return o[k].replace(/\s+/g, ' ').trim().slice(0, 120);
    if (typeof o[k] === 'number' && Number.isFinite(o[k])) return String(o[k]);
  }
  return '';
}
// A tool of a connector says nothing about what it touches, so it reserves the folder. Only a call that is clearly a
// lookup, by its verb and without any argument that could be a path, does not: finding a customer must not wait for a test run.
const FOLDER_TOOL_WORDS = new Set(('run exec execute shell bash cmd command commands script terminal process file files dir directory folder path workspace project '
  + 'repo repository git commit branch checkout build test tests lint format compile install deploy code write save export import upload download generate render convert '
  + 'archive zip unzip patch apply edit document documents doc docx word excel sheet workbook xls xlsx csv ppt pptx pdf image picture photo video audio media screenshot').split(' '));
const LOOKUP_TOOL_WORDS = new Set('search find get list lookup query read describe status'.split(' '));
const CHANGE_TOOL_WORDS = new Set(('add append approve assign cancel change clear close copy create delete disable drop duplicate enable fix insert mark merge move new open post publish push put '
  + 'refresh remove rename replace reset restore send set start stop submit sync toggle update upsert').split(' '));
// Names in Chinese have no word breaks.
const LOOKUP_TOOL_NAME_ZH = /^(?:查询|查找|查看|搜索|检索|获取|读取|列出|描述)|(?:查询|查找|搜索|检索)$/;
const CHANGE_TOOL_NAME_ZH = /[删改写]|新增|增加|添加|[新创]建|保存|移动|[上下][传载]|发[送布]|更新|编辑|替换|设置|生成|导[入出]|执行|运行|提交|复制|文[件档]|目录|表格|幻灯片|图片|代码|项目/;
function bridgedCallOutsideFolder(toolName, input) {
  const words = String(toolName || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const zh = String(toolName || '').replace(/[^\p{Script=Han}]+/gu, '');
  if (words.some(word => FOLDER_TOOL_WORDS.has(word) || CHANGE_TOOL_WORDS.has(word)) || CHANGE_TOOL_NAME_ZH.test(zh)) return false;
  // customer_search is a lookup as well; set_status or mark_read are not.
  if (!LOOKUP_TOOL_WORDS.has(words[0]) && !['search', 'lookup', 'query'].includes(words.at(-1)) && !LOOKUP_TOOL_NAME_ZH.test(zh)) return false;
  let left = 200;
  const mentionsFile = (value, key, depth) => {
    if (--left < 0 || depth > 4) return true;
    if (value && typeof value === 'object') return Object.entries(value).some(([name, row]) => mentionsFile(row, Array.isArray(value) ? key : name, depth + 1));
    if (typeof value !== 'string' || !value.trim()) return false;
    if (/path|file|dir|folder|cwd|root|workspace|output|dest|target|command|script|^code$/i.test(key)) return true;
    return !/^https?:/i.test(value) && (/\\|(?:^|\s)(?:~|\.{0,2}\/)|\w\/\w*[a-z_]\w*/i.test(value) || /\.[a-z][a-z0-9]{0,4}(?:$|[\s"'),;])/i.test(value));
  };
  return !mentionsFile(input, '', 0);
}
// Worth a look at the folder afterwards (02 watchTurnFiles): not a lookup, nothing that only drives the desktop.
const bridgedToolMayLeaveFiles = (toolName, args) => !/click|mouse|scroll|hotkey|press_key|type_text|key_(?:down|up)|window|clipboard|monitor|observe|ocr|memory|beep|notif|wait|browser|get_/i.test(String(toolName || ''))
  && !LOOKUP_TOOL_WORDS.has(String(toolName || '').toLowerCase().split(/[^a-z0-9]+/)[0]) && !bridgedCallOutsideFolder(toolName, args && typeof args === 'object' ? args : {});
