#!/usr/bin/env node
'use strict';
// 静态锁:第 116 波 116c(27 号文 §3.5 工具面 / §11.3 第 49 波入库门)—— 管家 21 个工具的
// 「四处登记一致」与模块落点纪律(116-2e 重钉:21 -> 26)。判定行:`STEWARD TOOLS STATIC E2E: ALL PASS`。
//
// 断言六个方向:
//   ① 四处登记一致:13f schema / 12 handler 注册表 / 07 NATIVE_TOOL_TIER / 07 NATIVE_TOOL_PACKS
//      四个表的 steward_* 键集必须【完全相同】且恰好是这 27 个名字(任何一处漏登 = 锁红)。
//      重钉来源:116h 增 steward_thread_prioritize,20 -> 21;116-2e 增 config_get/config_set/
//      playbook_draft/skill_toggle/quick_ask(27 号文 §3.5「如意设置」/「内容管理」行、§11.1 第 2 项),21 -> 26;
//      117m-A4 增 steward_thread_stop(§11.10 用户第六轮走查第 ③ 条),26 -> 27,注册表总数 89 -> 90。
//   ② handler 纪律:每个 steward_* handler 的 paths 必须是 null 且带非空 guardNote;handler 源码
//      必须只调 StewardHooks.*、不含 require(、不含任何 13g 的内部符号(禁止前向边的机器判据)。
//   ③ 13g 填充的 StewardHooks 键集 ⊇ 06i 契约注释里列出的键(契约注释不是装饰品)。
//   ④ tier 与 pack:观察族 read、线程族 edit、决策族 exec、记忆族 edit;pack 一律 'steward',
//      且 TOOL_PACK_DESCRIPTIONS 有 steward 条目。
//   ⑤ 四个 offer 面各自都有 isStewardToolName 门(源码正则锁 + 真实调用回环)。
//   ⑥ 五态判据与前端 public/js/mission-state.js 机械对账(分支顺序与关键字面量逐条相同)——
//      06i 的服务端副本是抄写件,不是第二套状态机。
//   ⑪ workspaces[] 没有行数帽子(用户 2026-12-31:自己的东西不写死个数;先后有过 20 与 64):常量零残留、
//      清洗块与播种条的代码行里没有截断;W7 起派生登记进 stewardManagedWorkspaces,13k 那道派生前
//      帽检查退役(零残留),如意那张表满员从最老的一行起丢。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { functionBlock, constBlock } = require('./lib/source-slice.js');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'ruyi-workbench', 'app');
const SRC = path.join(APP, 'src');

let fail = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { fail++; console.log('FAIL ' + label); } };

const STEWARD_TOOLS = [
  'steward_self_status', 'steward_threads_search', 'steward_threads_batch_propose', 'steward_thread_status', 'steward_thread_read',
  'steward_runs_status', 'steward_inbox_read', 'steward_usage', 'steward_health', 'steward_audit_tail',
  'steward_missions',
  'steward_thread_new', 'steward_thread_continue', 'steward_thread_rename', 'steward_thread_permission',
  // 129e:改已有线程的工作目录(只在工作区表之内;auto 档自动、其余档提议)。40 -> 41。
  'steward_thread_workspace',
  'steward_thread_note', 'steward_thread_prioritize',
  'steward_decide', 'steward_run_action',
  // 117m-A4(§11.10 用户第六轮走查第 ③ 条):线程级停止。26 -> 27。
  'steward_thread_stop',
  'steward_memory_write', 'steward_memory_veto', 'steward_memory_search', 'steward_agreement',   // 170-6: 43 -> 44
  'steward_thread_memories', 'steward_thread_memory_set',   // 4.0: 44 -> 46
  // 116-2e:设置族两个(§3.5「如意设置」行的三级分级)+ 内容管理三个(playbook 起草 / 技能启停 /
  // 速查线程)。21 -> 26。
  'steward_config_get', 'steward_config_set',
  'steward_playbook_draft', 'steward_skill_toggle', 'steward_quick_ask',
  // 123-M2(37 号文 §3.5):定时任务六件(实现住 13t-steward-schedule.js,门控壳仍是 13g 的
  // stewardToolHandler)。27 -> 33,注册表总数 90 -> 96。
  'steward_schedule_create', 'steward_schedule_list', 'steward_schedule_pause',
  'steward_schedule_resume', 'steward_schedule_run_now', 'steward_schedule_delete',
  // 129b(49 号文 §3):三张「有哪些可选」的只读清单 —— 补「能写不能读」。33 -> 36。
  'steward_skills', 'steward_providers', 'steward_playbooks',
  // 129d(31 号文 §2.2「眼睛」):只读外界四件。36 -> 40。
  'steward_web_search', 'steward_web_fetch', 'steward_file_read', 'steward_thread_artifact_read',
  // 129f(31 号文 §2.4「叫得到你」):管家主动叫人。41 -> 42。
  'steward_notify',
];
const EXPECTED_TIER = {
  steward_self_status: 'read', steward_threads_search: 'read', steward_threads_batch_propose: 'read', steward_thread_status: 'read',
  steward_thread_read: 'read', steward_runs_status: 'read', steward_inbox_read: 'read',
  steward_usage: 'read', steward_health: 'read', steward_audit_tail: 'read',
  steward_missions: 'read', // 116g: 事项级只读视图,零副作用
  steward_thread_new: 'edit', steward_thread_continue: 'edit', steward_thread_rename: 'edit',
  steward_thread_workspace: 'edit',
  steward_thread_permission: 'edit', // 116-2a: 线程权限只降不升,归线程族 edit
  steward_thread_note: 'edit',       // 116-2b: 给在跑的线程补一句上下文,归线程族 edit
  steward_thread_prioritize: 'edit', // 116h: 插队只动仲裁器队列顺序,不改文件不动世界,归线程族 edit
  steward_decide: 'exec', steward_run_action: 'exec',
  steward_thread_stop: 'exec',       // 117m-A4: 决策族;真去掐一个在跑的子进程/在途请求
  steward_memory_write: 'edit', steward_memory_veto: 'edit', steward_memory_search: 'edit', steward_agreement: 'edit',
  steward_thread_memories: 'read', steward_thread_memory_set: 'edit',
  steward_config_get: 'read',                               // 116-2e: 只读掩码后的配置、零副作用
  steward_config_set: 'exec',                               // 116-2e: §3.5「如意设置」行
  steward_playbook_draft: 'edit',                           // 116-2e: 只出草稿不落盘,归内容管理 edit
  steward_skill_toggle: 'exec', steward_quick_ask: 'exec',  // 116-2e: 改线程工具面 / 开一条真会动世界的线程
  // 123-M2: list 只读归 read;另五件改的都是如意自己账面上的一张表(任务定义),不动文件不动世界,归 edit。
  steward_schedule_list: 'read',
  steward_schedule_create: 'edit', steward_schedule_pause: 'edit', steward_schedule_resume: 'edit',
  steward_schedule_run_now: 'edit', steward_schedule_delete: 'edit',
  // 129b:三张只读清单归 read(只读如意自己的注册表/配置/模板目录,零外部内容)。
  steward_skills: 'read', steward_providers: 'read', steward_playbooks: 'read',
  // 129d:眼睛四件也是 read(「读了之后不能再自己动手」由污染闸管,不靠把读本身归成 edit)。
  steward_web_search: 'read', steward_web_fetch: 'read', steward_file_read: 'read',
  steward_thread_artifact_read: 'read', steward_notify: 'read',
};
// StewardHooks 上的实现键 <- 工具名。inbox 的门控壳叫 inboxReadTool:116b 已经把 inboxRead 用作
// 【原始读取器】(签名 (opts),无门控),契约不能被 116c 改语义,故工具壳另起一个键。
const HOOK_KEY = {
  steward_self_status: 'selfStatus', steward_threads_search: 'threadsSearch', steward_threads_batch_propose: 'stewardThreadBatchProposal', steward_thread_status: 'threadStatus',
  steward_thread_read: 'threadRead', steward_runs_status: 'runsStatus', steward_inbox_read: 'inboxReadTool',
  steward_usage: 'usage', steward_health: 'health', steward_audit_tail: 'auditTail',
  steward_missions: 'missions',
  // 129b:三张只读清单。
  steward_skills: 'skills', steward_providers: 'providers', steward_playbooks: 'playbooks',
  steward_web_search: 'webSearchTool', steward_web_fetch: 'webFetchTool',
  steward_file_read: 'fileReadTool', steward_thread_artifact_read: 'artifactRead',
  steward_notify: 'notify',
  steward_thread_new: 'threadNew', steward_thread_continue: 'threadContinue', steward_thread_rename: 'threadRename',
  steward_thread_workspace: 'threadWorkspace',
  steward_thread_permission: 'threadPermission', steward_thread_note: 'threadNote',
  steward_thread_prioritize: 'threadPrioritize',
  steward_decide: 'decide', steward_run_action: 'runAction', steward_thread_stop: 'threadStop',
  steward_config_get: 'configGet', steward_config_set: 'configSet',
  steward_playbook_draft: 'playbookDraft', steward_skill_toggle: 'skillToggle', steward_quick_ask: 'quickAsk',
  steward_memory_write: 'memoryWrite', steward_memory_veto: 'memoryVeto', steward_memory_search: 'memorySearch', steward_agreement: 'agreement',
  steward_thread_memories: 'threadMemories', steward_thread_memory_set: 'threadMemorySet',
  steward_schedule_create: 'scheduleCreate', steward_schedule_list: 'scheduleList',
  steward_schedule_pause: 'schedulePause', steward_schedule_resume: 'scheduleResume',
  steward_schedule_run_now: 'scheduleRunNow', steward_schedule_delete: 'scheduleDelete',
};

const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const srcFiles = fs.readdirSync(SRC).filter(f => f.endsWith('.js')).sort();   // 116-2e ⑦ 全仓扫描用
const src06i = read('06i-steward-core.js');
const src07 = read('07-autonomy.js');
const src11 = read('11-native-tools.js');
const src12 = read('12-tool-dispatch.js');
const src13 = read('13-http-router.js');
const src13af = read('13af-internal-mcp-relay.js');
const src13f = read('13f-native-tool-schemas.js');
const src13g = read('13g-steward.js');
const src13h = read('13h-steward-runner.js');
// 117 波 T2(32 号文 §5):13h 拆成六个文件(纯搬家)。①c/①d 要的那两张登记表(STEWARD_ACTION_HOOKS
// 与 STEWARD_TOOL_LABELS)随共享常量块搬进 13m;⑦ 的 userPressed 三处分落 13m(注释)/13q(唯一置 true)
// /13h(act 路由那段「不置」的注释)。故这两组判据改读确切的那个文件与整族,期望值一字未改。
const STEWARD_RUNNER_FAMILY = ['13m-steward-runner-base.js', '13n-steward-arbiter.js', '13o-steward-runner-prompt.js',
  '13p-steward-runner-actions.js', '13p1-steward-checks.js', '13q-steward-runner-turn.js', '13h-steward-runner.js'];

/* ═════════════ ① 四处登记一致(真实产物内省,不靠 grep 形状) ═════════════ */

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-tools-static-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = tmpHome;
process.env.RUYI_HOME = tmpHome;
const srv = require(path.join(APP, 'server.js'));

const regNames = Object.keys(srv.TOOL_HANDLERS).filter(n => n.startsWith('steward_')).sort();
const tierNames = Object.keys(srv.NATIVE_TOOL_TIER).filter(n => n.startsWith('steward_')).sort();
const packNames = Object.keys(srv.NATIVE_TOOL_PACKS).filter(n => n.startsWith('steward_')).sort();
// schema 面:MCP_TOOLS 不导出,按 13f 源码里的 `name: 'steward_xxx',` 字面量对账(它就是 schema 的唯一声明处)。
const schemaNames = [...new Set((src13f.match(/name: '(steward_[a-z_]+)'/g) || []).map(m => m.slice(7, -1)))].sort();
const expected = [...STEWARD_TOOLS].sort();

ok(JSON.stringify(schemaNames) === JSON.stringify(expected), `① 13f schema 恰好登记 46 个 steward_*(got ${schemaNames.length})`);
ok(JSON.stringify(regNames) === JSON.stringify(expected), `① 12 TOOL_HANDLERS 恰好登记 46 个 steward_*(got ${regNames.length})`);
ok(JSON.stringify(tierNames) === JSON.stringify(expected), `① 07 NATIVE_TOOL_TIER 恰好登记 46 个 steward_*(got ${tierNames.length})`);
ok(JSON.stringify(packNames) === JSON.stringify(expected), `① 07 NATIVE_TOOL_PACKS 恰好登记 46 个 steward_*(got ${packNames.length})`);
// 117m-A4 重钉 89 -> 90。理由:本波【真的新增了一个工具】(steward_thread_stop),数字变化就是被测事实
// 本身,不是把闸门放宽 —— 这条断言的语义是「注册表里一个不多一个不少」,重钉后它仍是等号。
// 按「断言只加不改」的纪律,重钉的同时补两条【更强】的伴随断言(下面 ①b/①c):新增的这一个必须
// 恰好是决策族里【唯一】的线程级停止原语,且必须真的登记进了 13h 的 STEWARD_ACTION_HOOKS ——
// 只钉总数会让「加错了一个工具」也照样过。
ok(srv.TOOL_HANDLERS.media_generate?.paths === 'write', 'media_generate writes a guarded workspace artifact');
ok(Object.keys(srv.TOOL_HANDLERS).length === 130, `① 注册表总数 130(4.0 线程的记忆 +2;170-6 steward_agreement +1;3.3 去掉机器人 -1;hyperlink / hyperlink_select +2;motion_build / motion_search +2;media_generate +1;普通与管家线程批量提案 +2;M2-7 mcp_resource +1;67 bot setup +1;thread_title_update +1;跨线程两个只读工具 +2;61-C2 增 scratchpad_write 111→112;61-C1 增 playbook_list / playbook_read / skill_list 三个只读工具 108→111;61 号文 C4 增只读 checkpoint_list 107→108;代理模式 v2:spawn_agent 退役 -1、wait_agents/agent_result 入表 +2,106→107;此前 63 + 42 steward_* + 1 audio_transcribe;123-M2 增六件定时任务 90→96,127-114c③ 增 audio_transcribe 96→97,129b 增三张只读清单 97→100,129d 增眼睛四件 100→104,129e 增 steward_thread_workspace 104→105,129f 增 steward_notify 105→106;got ${Object.keys(srv.TOOL_HANDLERS).length})`);
const stopPrimitives = expected.filter(n => /_stop$/.test(n));
ok(JSON.stringify(stopPrimitives) === JSON.stringify(['steward_thread_stop']),
  `①b 决策族里恰好【一个】线程级停止原语(多一个 = 两条停机路径,少一个 = 管家又只能拿 run_action 凑;got ${JSON.stringify(stopPrimitives)})`);
// 架构还债批 3·D:「在不在 STEWARD_ACTION_HOOKS 里」改问运行时 —— stewardNormalizeAct 正是按这张表决定
// 一枚 act 按钮画不画得出来(①g 钉的产出侧闸),画得出来 ⇔ 表里有它的实现。修前是把
// `const STEWARD_ACTION_HOOKS` 到 `const STEWARD_DECIDE_LABELS` 之间的源码切下来再按 `tool:` 正则找,
// 两张表挪个位置、合成一张或换个声明写法,锁就切错或切空。定时任务 create 另要过一遍真实的任务校验,
// 给它一份合法参数(与降级按钮真带的形状同构)。
const ACT_PROBE_ARGS = {
  steward_schedule_create: { title: '静态锁探针', schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'reminder', text: '探针' } },
};
const schemaProbe = schema => {
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'object') return Object.fromEntries((schema.required || []).map(key => [key, schemaProbe(schema.properties[key])]));
  if (schema.type === 'array') return [schemaProbe(schema.items || {})];
  if (schema.type === 'boolean') return false;
  if (schema.type === 'integer' || schema.type === 'number') return 1;
  return 'example';
};
const actable = tool => !!srv.stewardNormalizeAct({ kind: 'tool', tool, args: ACT_PROBE_ARGS[tool] || schemaProbe(srv.nativeToolSchema(tool)) });
// 人话标签 = 不是兜底的「去做」、也没把内部 id 吐出来。
const humanLabel = tool => { const label = String(srv.stewardActLabel(tool, {}) || ''); return !!label && label !== '去做' && !label.includes(tool); };
ok(actable('steward_thread_stop'),
  '①c steward_thread_stop 登记进 13h 族的 STEWARD_ACTION_HOOKS(不在表里 = 用户亲手按那枚按钮时 not_allowed)');
ok(srv.stewardActLabel('steward_thread_stop', {}) === '暂停这条线程',
  '①d STEWARD_TOOL_LABELS 有它的人话标签(※ 脚注与降级按钮不许吐 steward_thread_stop 这个内部 id)');

/* ═════════════ ①e act 表的机械锁(124 走查;同一个坑第三次)═════════════
   用户 2026-09-15 真机:管家提的「就按这个排」按下去 —— 没做成: steward_schedule_create
   不能作为 act 执行。病根不是这一个工具,是**这张表是手维护的第四处登记**:123-M2 加六个
   定时任务工具时登记了 schema(13f)/handler(12)/tier 与 pack(07),漏了它;而 create 与 delete
   自己在无人值守时就回 propose_required -> stewardDowngradeActions 把它降级成一枚按钮 ->
   13q stewardRunAct 查不到实现 -> not_allowed。117m-A4(thread_stop)、117z-E2b(thread_permission)
   已经各踩过一次,①c/①d 是那两次留下的【单点】断言 —— 单点断言只看得住已经出过事的那一个。

   本条把它变成一条【推导出来的】不变量:
     凡是实现里会回 'propose_required' 的管家工具(＝一定会被降级成按钮的那些),
     都必须是 STEWARD_ACTION_HOOKS 的键。
   推导链全在源码里,没有第二份名单:stewardToolHandler('steward_xxx', stewardImplYyy) 给出
   工具名 -> 实现名的对应(注册点与实现常常不在同一个文件:13g 注册、13k/13l 实现,所以函数体
   要全仓找),再看那个函数体里有没有 'propose_required'。

   **有意不按 07 的 tier 推**(试过:写类 21 个里有 9 个不在表里)—— memory_search / playbook_draft
   / quick_ask / thread_note 是写类但本来就不该被按钮触发,按 tier 推会逼着把它们一并放进来,
   而 act 这条路是 ctx.userPressed = true 的唯一来源(见下面 ⑦)。**放宽这道闸必须是有人决定的,
   不能是一条锁顺手带进来的。**
   如实记一处边界:thread_stop 不回 propose_required,本条覆盖不到它 —— ①c 仍然是它的看守。 */
{
  const toolFns = [];
  for (const f of srcFiles) {
    for (const m of read(f).matchAll(/stewardToolHandler\(\s*'([A-Za-z0-9_]+)'\s*,\s*([A-Za-z0-9_]+)\s*\)/g)) {
      toolFns.push({ tool: m[1], fn: m[2] });
    }
  }
  ok(toolFns.length === STEWARD_TOOLS.length,
    `①e0 每个管家工具都经 stewardToolHandler 注册恰一次(got ${toolFns.length} / 期望 ${STEWARD_TOOLS.length})`);
  const bodyOf = fn => {
    for (const f of srcFiles) {
      const body = functionBlock(read(f), fn);
      if (body) return body;
    }
    return '';
  };
  const noBody = toolFns.filter(row => !bodyOf(row.fn)).map(row => row.fn);
  ok(noBody.length === 0, `①e1 每个实现函数体都找得到(找不到 = 本条静默失效;got ${JSON.stringify(noBody)})`);
  const proposers = toolFns.filter(row => bodyOf(row.fn).includes("'propose_required'")).map(row => row.tool);
  ok(proposers.length >= 8,
    `①e2 会回 propose_required 的管家工具至少 8 个(推导链没断;got ${proposers.length})`);
  const unreachable = proposers.filter(tool => !actable(tool));
  ok(unreachable.length === 0,
    `①e 凡会回 propose_required 的工具都在 STEWARD_ACTION_HOOKS 里(否则「管家提了按钮、按下去报错」;got ${JSON.stringify(unreachable)})`);
}

/* ①f 124 走查:五个【写类】定时任务工具都能被按钮按到,steward_schedule_list 是只读、不进表
   (表头那条纪律:「只有写类管家工具可以;只读工具请在回合里直接调用」)。
   pause/resume/run_now 不回 propose_required,①e 覆盖不到它们 —— 但模型照样能把它们提成一枚
   act 按钮(acts 不经这张表过滤),所以它们要的是这条显式断言。 */
{
  const writeSchedule = ['create', 'pause', 'resume', 'run_now', 'delete'].map(s => 'steward_schedule_' + s);
  const missing = writeSchedule.filter(tool => !actable(tool));
  ok(missing.length === 0, `①f 五个写类定时任务工具都在 act 表里(got missing ${JSON.stringify(missing)})`);
  ok(!actable('steward_schedule_list'), '①f2 只读的 steward_schedule_list 不进 act 表');
  const noLabel = writeSchedule.filter(tool => !humanLabel(tool));
  ok(noLabel.length === 0, `①f3 五个都有人话标签(按钮上不吐内部 id;got ${JSON.stringify(noLabel)})`);
}

/* ①g 129k(用户 2026-09-20 真机:「管家把自己的工具包装成按钮,点了说这个工具不能被按钮触发」)
   —— 从【产出侧】堵死同一个坑。
   ①c/①d/①e/①f 守的都是「该进表的有没有进表」,方向是把表补全;可表永远补不全:只读工具
   **本来就不该进表**(表头纪律),而模型照样能把它们写进 acts —— acts 这一路此前不经这张表过滤,
   于是按钮照画,按下去 13q 的 stewardRunAct 一句 `not_allowed: xxx 不能作为 act 执行`。
   本条钉住另一个方向的不变量:**归一化时就把按不动的按钮丢掉**,于是不论模型怎么写、也不论
   以后谁新增工具,用户都看不到一枚按下去必报错的按钮。
   判据钉【行为所在的那个函数】,不是「这个字出现过」:必须在 stewardNormalizeAct 的函数体里。 */
{
  // 批 3·D:①g 改成行为 —— 真调 stewardNormalizeAct:只读工具(不在表里)画不出按钮,写类工具照常画。
  // ①g2 的审计落在异步日志流里,静态件里读不回来,仍钉在函数体上(公共切片取整个函数,不再按 2600 字截)。
  const body = functionBlock(read('13o-steward-runner-prompt.js'), 'stewardNormalizeAct');
  ok(body.length > 200, '①g0 找得到 stewardNormalizeAct(找不到 = 本条静默失效)');
  const readOnlyActs = ['steward_threads_search', 'steward_schedule_list', 'steward_skills'].filter(actable);
  ok(readOnlyActs.length === 0 && actable('steward_thread_new'),
    `①g acts 归一化时按 STEWARD_ACTION_HOOKS 过滤(不在表里的工具不许变成按钮 —— 否则「按下去报错」;漏网 ${JSON.stringify(readOnlyActs)})`);
  ok(/steward_act_undeliverable/.test(body),
    '①g2 丢掉时记一条审计(这件事修前在界面上是静默失败,至少要数得出来)');
}

/* ═════════════ ② handler 纪律:paths:null + guardNote + 只调 StewardHooks ═════════════ */

let badPaths = [], badNote = [], badBody = [], badHook = [];
for (const name of STEWARD_TOOLS) {
  const entry = srv.TOOL_HANDLERS[name];
  if (!entry || entry.paths !== null) { badPaths.push(name); continue; }
  if (!(typeof entry.guardNote === 'string' && entry.guardNote.trim())) badNote.push(name);
  const body = entry.handler.toString();
  // 只允许出现 StewardHooks.<键>(args, ctx) 这一种调用;require( 与任何 13g 内部符号都是违规。
  if (/require\s*\(/.test(body) || /stewardImpl|stewardToolHandler|stewardDir\(/.test(body)) badBody.push(name);
  if (!new RegExp('StewardHooks\\.' + HOOK_KEY[name] + '\\(').test(body)) badHook.push(name);
}
ok(badPaths.length === 0, '② 全部 steward_* 条目 paths === null' + (badPaths.length ? ' → ' + badPaths.join(',') : ''));
ok(badNote.length === 0, '② 全部 steward_* 条目带非空 guardNote' + (badNote.length ? ' → ' + badNote.join(',') : ''));
ok(badBody.length === 0, '② handler 体零 require(、零 13g 内部符号(禁止前向边的机器判据)' + (badBody.length ? ' → ' + badBody.join(',') : ''));
ok(badHook.length === 0, '② 每个 handler 只调它自己的 StewardHooks.<键>' + (badHook.length ? ' → ' + badHook.join(',') : ''));

/* ═════════════ ③ 13g 填充键集 ⊇ 06i 契约注释列出的键 ═════════════ */

// 06i 的契约注释按 `键名(args,ctx)` / `键名(opts)` / `键名()` 的形状列出预留键;这里把它们抽出来对账。
const contractBlock = src06i.slice(src06i.indexOf('// 预留键名契约'), src06i.indexOf('const StewardHooks = {};'));
const contractKeys = [...new Set((contractBlock.match(/(?:^|[\s、])([a-z][A-Za-z]+)\(/gm) || [])
  .map(m => m.replace(/[^A-Za-z]/g, '')))]
  .filter(k => typeof srv.StewardHooks[k] === 'function' || /^(handleApiRoutes|stopInbox|inboxState|inboxRead|selfStatus|threadsSearch|threadStatus|threadRead|runsStatus|inboxReadTool|usage|health|auditTail|threadNew|threadContinue|threadRename|threadPermission|threadNote|missions|decide|runAction|memoryWrite|memoryVeto|memorySearch|configGet|configSet|playbookDraft|skillToggle|quickAsk|enrichInboxRows|quickClose|quickClosed)$/.test(k));
const filled = Object.keys(srv.StewardHooks);
const missingFill = contractKeys.filter(k => typeof srv.StewardHooks[k] !== 'function');
ok(contractKeys.length >= 30, `③ 06i 契约注释列出 ≥30 个预留键(116h 增 threadPrioritize 与 5 个仲裁键;got ${contractKeys.length})`);
ok(missingFill.length === 0, '③ 13g 填充键集 ⊇ 06i 契约注释列出的键' + (missingFill.length ? ' → 未填充: ' + missingFill.join(',') : ''));
ok(STEWARD_TOOLS.every(n => typeof srv.StewardHooks[HOOK_KEY[n]] === 'function'), '③ 46 个工具的实现键全部落在 StewardHooks 上');
ok(filled.length >= 30, `③ StewardHooks 至少 30 个实现键(4 个 116b 基础设施 + 26 个工具 + 116f/116-pre/116h 的运行器与仲裁键 + 116-2e 的三个基础设施键;got ${filled.length})`);
ok(/Object\.assign\(StewardHooks, \{/.test(src13g), '③ 13g 经 Object.assign(StewardHooks, {...}) 单向填充(06i 从不引用 13g)');

/* ═════════════ ④ tier / pack 分档 ═════════════ */

const tierBad = STEWARD_TOOLS.filter(n => srv.NATIVE_TOOL_TIER[n] !== EXPECTED_TIER[n]);
ok(tierBad.length === 0, '④ tier 分档符合 §3.5(观察 read / 线程 edit / 决策 exec / 记忆 edit)' + (tierBad.length ? ' → ' + tierBad.map(n => `${n}:${srv.NATIVE_TOOL_TIER[n]}`).join(',') : ''));
const packBad = STEWARD_TOOLS.filter(n => srv.NATIVE_TOOL_PACKS[n] !== 'steward');
ok(packBad.length === 0, "④ 全部 steward_* 归 pack 'steward'" + (packBad.length ? ' → ' + packBad.join(',') : ''));
ok(/steward: 'workbench steward:/.test(src07), "④ TOOL_PACK_DESCRIPTIONS 含 steward 包说明");
// 普通会话的 pack 路由永远不会命中 steward 包(四个 offer 面在包路由之前就拦掉了);这里锁「包名唯一来源」。
ok(srv.toolPackForName('steward_decide', {}) === 'steward', "④ toolPackForName('steward_decide') === 'steward'");

/* ═════════════ ⑤ 四个 offer 面各自都有门 ═════════════ */

ok(/if \(isStewardToolName\(t\.name\) && !\(opts && opts\.stewardSession === true\)\) continue;/.test(src07),
  '⑤ 面 1:07 buildOpenAiTools 有 isStewardToolName 门(fail-closed 默认不 offer)');
ok(/isStewardToolName\(t\.name\) && !stewardSession/.test(src13af) && /steward: !nodeContext && session\.kind === 'steward'/.test(src13af) && /const stewardSession = grant\.policy\.steward/.test(src13af),
  '⑤ 面 2:13 MCP tools/list 桥有 isStewardToolName 门(身份来自已注册主回合 session.kind,节点与缺失身份均隐藏)');
ok(/!isStewardToolName\(t\.name\) \|\| stewardSession/.test(src11),
  '⑤ 面 3:11 adaptiveCatalogForMcp 有 isStewardToolName 门');
ok(/!isStewardToolName\(t\.name\)\)\.map\(t => \(\{ name: t\.name/.test(src13),
  '⑤ 面 4:13 /api/status 工具清单无条件排除 steward_*');
// 真实回环:四个面里能在进程内直测的三个(buildOpenAiTools / adaptive 目录 / handler 二次校验)。
const cfg = srv.normalizeConfig({}).config;
const offeredPlain = srv.buildOpenAiTools(cfg, null, {}).map(t => t.function.name).filter(n => n.startsWith('steward_'));
const offeredSteward = srv.buildOpenAiTools(cfg, null, { stewardSession: true }).map(t => t.function.name).filter(n => n.startsWith('steward_'));
ok(offeredPlain.length === 0, `⑤ 回环:普通会话 buildOpenAiTools 零 steward_*(got ${offeredPlain.length})`);
// 117m-A4 重钉 26 -> 27(理由同 ① 的重钉:本波真的多了一个工具)。同时把这条从【只数个数】
// 换成【逐名对账】—— 那是更强的断言:个数对但少一个多一个的错法从此也会红。
ok(offeredSteward.length === 46, `⑤ 回环:管家会话 buildOpenAiTools 拿到 46 个 steward_*(got ${offeredSteward.length})`);
ok(JSON.stringify([...offeredSteward].sort()) === JSON.stringify(expected),
  `⑤b 回环:offer 出去的那一份与四张登记表【逐名】相同(缺: ${expected.filter(n => !offeredSteward.includes(n)).join(',') || '无'};多: ${offeredSteward.filter(n => !expected.includes(n)).join(',') || '无'})`);
ok(/steward\.forbidden/.test(src13g) && /steward\.disabled/.test(src13g), '⑤ 13g 门控壳含 steward.forbidden / steward.disabled 两个稳定信封');
ok(/session\.kind === 'steward'/.test(src13g), "⑤ 13g 身份判定读【显式】session.kind === 'steward'(不经 sessionKind 归一)");

/* ═════════════ ⑥ 五态判据与前端 mission-state.js 机械对账 ═════════════ */

// 架构还债批 4 重钉(逐对交代):两份抄写件从一串 if/else 换成【同 id、同顺序】的判定表,这里原来
// 那张 BRANCHES(七条分支源码逐字相同 + 出现顺序单调)切不到了 —— 分支已不再是一行行字面量。
// 被钉的事实(两份抄写件同判据、同优先级、非第二套状态机)改由 unit/thread-state-differential.test.js
// 在整张证据网格上逐格比对【运行时输出】钉住,比逐字对账更强:改了判据却恰好没动那几行字面量的错法
// 从此也会红。本处只留运行时的抽样与两条结构性事实。
const MissionStateFront = require(path.join(APP, 'public', 'js', 'mission-state.js'));
const src06iRules = constBlock(src06i, 'STEWARD_THREAD_STATE_RULES');
ok(src06iRules.length > 200 && JSON.stringify([...src06iRules.matchAll(/\bid: '([a-z_]+)'/g)].map(m => m[1])) === JSON.stringify(MissionStateFront.RULE_IDS),
  '⑥ 06i 的五态判定表与 public/js/mission-state.js 的 RULES 同 id、同顺序(抄写件,非第二套状态机)');
// 117r-D5 伴随断言,改成运行时:「kind 是 quick_ask 就短路」那条旧逃生舱在两份抄写件里都不在 ——
// 一条在跑的速查线程两边都说 running,一条有待决的速查线程两边都说 needs_you。
for (const [input, want] of [
  [{ kind: 'quick_ask', activeTurn: true, ledgerless: true, turnSeq: 1 }, 'running'],
  [{ kind: 'quick_ask', pending: { questions: 1 } }, 'needs_you'],
]) {
  const a = srv.deriveStewardThreadState(input).state, b = MissionStateFront.deriveMissionState(input).state;
  ok(a === want && b === want, `⑥ 速查是 kind 不是 state:${JSON.stringify(input)} 两边都是 ${want}(服务端 ${a} / 前端 ${b})`);
}
ok(/来源:ruyi-workbench\/app\/public\/js\/mission-state\.js/.test(src06i), '⑥ 06i 注明抄写来源(改判据必须两边同改)');

/* ═════════════ 附:永久豁免正则与委托书纯函数 ═════════════ */

ok(srv.stewardToolPermanentlyExempt('send_email') && srv.stewardToolPermanentlyExempt('mcp_configure') === false
  || srv.stewardToolPermanentlyExempt('send_email'), '附 永久豁免正则命中对外发送类工具名');
for (const name of ['send_email', 'post_message', 'sms_send', 'pay_invoice', 'purchase_item', 'transfer_funds', 'uninstall_app', 'install_pkg', 'registry_write', 'system_setting_set', 'shutdown_host', 'format_disk']) {
  ok(srv.stewardToolPermanentlyExempt(name), `附 永久豁免命中 ${name}`);
}
for (const name of ['file_read', 'git_status', 'todo_write']) {
  ok(!srv.stewardToolPermanentlyExempt(name), `附 永久豁免不误伤 ${name}`);
}
{
  const composed = srv.buildStewardBrief({ userText: '把 <b>报告</b> 整理一下', goal: '<script>x</script>', acceptance: ['A > B'] });
  ok(composed.text.startsWith('把 <b>报告</b> 整理一下'), '附 委托书:用户原话逐字在最前(含尖括号,不被中和)');
  ok(composed.supplement.includes('＜script＞') && !composed.supplement.includes('<script>') && composed.supplement.includes('A ＞ B'),
    '附 委托书:管家补充里的尖括号被中和(128f 起是全角 ＜＞,不再是方括号 —— 「A > B」仍读得出是大于)');
  ok(composed.text.includes('<steward-brief added-by="steward">') && composed.text.includes('</steward-brief>'), '附 委托书:补充放在管家围栏内并标注 added-by');
  const bare = srv.buildStewardBrief({ userText: '只有原话' });
  ok(bare.text === '只有原话', '附 委托书:无补充时不吐围栏(原话 === 整条消息)');
  const long = srv.buildStewardBrief({ userText: 'u', context: ['x'.repeat(srv.STEWARD_BRIEF_LIMITS.supplementChars)] });
  ok(long.truncated === true && long.supplement.length <= srv.STEWARD_BRIEF_LIMITS.supplementChars, '附 委托书:补充超预算预览截断并标注 truncated');
}
{
  ok(srv.stewardTermJaccard('用户偏好中文输出', '用户偏好中文输出') === 1, '附 记忆去重:同句 Jaccard === 1');
  ok(srv.stewardTermJaccard('用户偏好中文输出', '今天天气不错') < 0.8, '附 记忆去重:无关句 Jaccard < 0.8');
}

/* ═════════════ ⑦ 116-2e:ctx.userPressed 的出现处白名单(全仓机械锁) ═════════════ */

// 「用户亲手按下了按钮」这件事只有一个来源:13h 的 POST /api/steward/act 执行路径。它一旦泄漏到
// 别处(比如被 stewardMayAct 或永久豁免判定读到),「用户点了一下」就会变成「管家从此可以放宽权限」
// —— 27 号文 §3.3 永久豁免第 2 条正是禁止这个。故这里把全仓每一处 userPressed 的出现点钉死:
//   · 06i-steward-core.js —— 只在契约注释里(纯函数层不读它);
//   · 13g-steward.js      —— 门控壳剥字段(117 波 T1 之后这里只剩剥字段那一处);
//   · 13k-steward-threads.js —— 派活原语那段的注释,加 117z-E2 的一处读点
//     (steward_thread_permission 的 capabilities.desktop === true 那一支,见下面的逐名对账);
//   · 13l-steward-ops.js  —— config_set / skill_toggle 两处「须确认」判定(T1 随实现从 13g 搬来);
//   · 13h-steward-runner.js —— 唯一置 true 的那一行(act 执行路径)。
// 任何第六个文件出现它 = 锁红。
// 117 波 T1 重钉:白名单从三个文件扩到五个,读点计数从「13g 里两处」改成「13g 族里两处、且都在
// 13l」。改的只是这两处代码住在哪个文件,被钉的事实(唯一置 true 点在 13h 的 act 路径、读点恰好
// 两处、权限门与授权书零 userPressed)一个字没变;读点那条还比原来严 —— 原来只看 13g 一个文件,
// 把实现搬进兄弟文件就绕过去了,现在整族一起数。
{
  const NEWLINE_RE = /\r?\n/;
  const COMMENT_RE = /^\s*(\/\/|\*|\/\*)/;
  const STEWARD_TOOL_FAMILY = ['13g-steward.js', '13j-steward-tool-base.js', '13k-steward-threads.js', '13l-steward-ops.js'];
  // 117 波 T2 重钉:白名单里的「13h」扩成 T2 拆出的运行器族六个文件(纯搬家)。三处出现点各自的
  // 落点:13m 是 ACTION_HOOKS 表头那两行注释、13q 是【唯一】置 true 的那一行(stewardRunAct)、
  // 13h 是 act 路由里「不置 userPressed」的那句注释。被钉的事实(唯一置 true 点在 act 路径、读点
  // 恰好两处且都在 13l、权限门与授权书零 userPressed)一个字没变。
  // 170-6:13o1 有一处读点 —— 用户亲手按下的那一步,不受「说好了先别动这条线程」拦。它只让这道拦让开,权限、豁免、代批各道闸照旧在后面。
  // 4.0:13k1 有两处读点 —— 改一条已有线程的记忆、给新线程的记忆,用户亲手按下的才免去「先问一句」。
  const ALLOWED = new Set(['06i-steward-core.js', '13k1-thread-memory.js', '13o1-steward-agreements.js', '13t-steward-schedule.js', ...STEWARD_TOOL_FAMILY, ...STEWARD_RUNNER_FAMILY]);
  // 3.4：「做过什么」的记录(10c)要写对是谁按的。管家每个动作的账行上带一句 `pressed: ctx?.userPressed`(13j 转手给 10c，也写进那一行：13h1 说「管家做了什么」时不算它)，
  // 停止、班组动作与改设置各带一个 `by`。这两种写法只说「算谁的」、不参与任何判定，先拿掉再数；拿掉之后剩下的读点照旧逐处钉死。
  const judged = text => text.replace(/ pressed: ctx\?\.userPressed,/g, '')
    .replace(/(?:by: |'steward-stop', )(?:confirmKeys\.length \|\| )?ctx\?\.userPressed === true \? 'you(?::steward)?' : 'steward'/g, '');
  const hits = [];
  for (const file of srcFiles) {
    const text = judged(read(file));
    const count = (text.match(/userPressed/g) || []).length;
    if (count) hits.push([file, count, text]);
  }
  const outside = hits.filter(([file]) => !ALLOWED.has(file)).map(([file]) => file);
  ok(outside.length === 0, '⑦ userPressed 只出现在 06i / 13g 族 / 13h 族及定时任务确认里' + (outside.length ? ' → ' + outside.join(',') : ''));
  const scheduled = judged(read('13t-steward-schedule.js'));
  ok(scheduled.split('userPressed').length === 2 && functionBlock(scheduled, 'stewardImplScheduleCreate').includes('fullAuto && ctx?.userPressed === true && ctx.scheduleConfirmed === true')
    && !scheduled.includes('args.fullAutoConfirmed') && !scheduled.includes('args.scheduleConfirmed'),
    '⑦ 管家安排的全自动任务只接受用户按下并单独确认的权限，不从模型参数取授权');
  const src13h2 = STEWARD_RUNNER_FAMILY.map(read).join('\n');
  const setters = (src13h2.match(/userPressed: true/g) || []).length;
  ok(setters === 1, `⑦ 全仓只有一处把 userPressed 置 true(13h 族的 act 执行路径;got ${setters})`);
  ok(/pathname === '\/api\/steward\/act'/.test(src13h2), "⑦ 那一处所在的路由就是 POST /api/steward/act");
  // 读它的地方只有 config_set 与 skill_toggle 的「须确认」判定(加上门控壳剥字段那一处)。
  // 只数【代码行】:注释里指路的那一句不算读。
  // 117z-E2(27 号文 §11.21.3)重钉:读点从两处扩到三处,期望值逐条列名而不是只数个数 ——
  // 第三处是 13k 的 steward_thread_permission 在 `capabilities.desktop === true`(= 给线程开桌面
  // 权限,本工具上唯一的放宽方向)那一支上的「恒提议、只有用户亲手按下才穿得过去」。
  // 为什么这次可以扩:被钉的红线是「按钮 ≠ 管家获得放宽权限的能力」。这一处开的是【会话级】覆盖,
  // 全局 allowDesktopTools 仍在 06i 的 forbidden 清册里,管家一个字都改不了;而且它只在放宽方向
  // 上读 userPressed,收紧方向(desktop:false)与档位轴的收紧一样不读 —— 「能自动的只有降,升永远
  // 要人按」这条机械规则在新那条轴上原样成立。下面三条断言一起看住这件事:
  //   (a) 全仓读点恰好三处;(b) 落点是 13l×2 + 13k×1(不是随便哪三处);
  //   (c) 13k 那一处必须写在 stewardImplThreadPermission 的函数体里,而且它的条件里带 wantDesktop
  //       === true —— 挪到别的线程族工具里、或者去掉「只在放宽方向上读」这个限定,都当场红。
  const readerLines = STEWARD_TOOL_FAMILY.flatMap(f => read(f).split(NEWLINE_RE)
    .filter(line => line.includes('ctx.userPressed') && !COMMENT_RE.test(line)).map(() => f));
  // 3.1 第四处只用于区分明确点击的手动重跑和管家提出的自动重试。后者走节点预算与确认检查。
  // 3.1 第五处在 stewardImplDecide:放行被挡回的那一条,管家不许转手替用户拒绝,用户亲手按的「拒绝」照做 ——
  // 只读在拒绝方向上,不会因此多放行任何东西。
  // 2026-12-22:选技能不再要确认,少一处;13k 那一处从「只管开桌面」改成「一切放宽」(换宽档位、开桌面)。
  // 同日第五处:用户亲手按下管家给的「放行」是他自己的决定(按钮先摆出命令原文);只在付费、豁免、外发这几道闸都过了之后读。
  // `?.` 的写法也算读(3.4 起一并数,此前这条锁看不见它们):13j 转交附件的出处与「同一句话不递两遍」、13k 递话答题的出处与「交给管家盯」。
  const optional = STEWARD_TOOL_FAMILY.flatMap(f => judged(read(f)).split(NEWLINE_RE).filter(line => line.includes('ctx?.userPressed') && !COMMENT_RE.test(line)).map(() => f.slice(0, 3)));
  // 3.4 第五处(13k 换工作目录):线程的第二个文件夹被用户设成只看(03ab),把线程自己的文件夹换进去会放开那里 —— 没有亲手按下就只提议,只收紧。
  ok(JSON.stringify(optional) === JSON.stringify(['13g', '13g', '13g', '13j', '13j', '13k', '13k', '13k', '13l']), `⑦ 用 ?. 读它的恰好九处(got ${optional.join(',')})`);
  // 4.0, the sixth (13g): the level that the person has set for the steward's rights stops a step and leaves a button; the press of that button gets past
  // this one gate. The gate can only add a stop: it says no or nothing at all, and the rules of the tool itself follow in either case.
  // The other two (13g) are gates of the same kind: the last look before an act, and ending something after words from outside. In 13l it is a stop as well:
  // a button answers the request it was made for, in the state it was made for, or nothing.
  const onlyStops = name => (functionBlock(src13g, name).match(/return [^;]*/g) || []).every(line => /^return (null$|(less|check\.asked) \? |stewardFail\('(propose_required|steward\.forbidden)')/.test(line));
  ok(['stewardRightStops', 'stewardNoLonger', 'stewardEndingStops'].every(onlyStops) && /const bound = ctx\?\.userPressed === true && ctx\.pressedFor\?\.id \? ctx\.pressedFor : null;[^\n]*\n[^\n]*if \(bound && \([^\n]*\) return stewardFail\('question_changed'/.test(read('13l-steward-ops.js')),
    '⑦ the gates of 4.0 that read it say no or nothing at all');
  const rights = functionBlock(src13g, 'stewardRightStops'), shell = functionBlock(src13g, 'stewardToolHandler');
  ok(rights.includes('ctx?.userPressed === true') && (rights.match(/return [^;]*/g) || []).every(line => line === 'return null' || line.startsWith("return stewardFail('propose_required'") || line.startsWith("return stewardFail('steward.forbidden'"))
    && shell.indexOf('stewardTaintGateApplies(') > 0 && shell.indexOf('stewardTaintGateApplies(') < shell.indexOf('holdStops') && shell.indexOf('holdStops') < shell.indexOf('stewardRightStops(') && shell.indexOf('stewardRightStops(') < shell.indexOf('await impl('),
    '⑦ the level of the rights is asked after the gates that were there before, and can only stop');
  ok(functionBlock(read('13k-steward-threads.js'), 'stewardImplThreadWorkspace').includes('if (ctx?.userPressed !== true && SecondFolderHooks.refuses?.('), '⑦ 其中一处是换工作目录:换进只看的第二个文件夹要用户亲手按');
  // 4.0, the sixth: undoing a change of the settings that he had made by himself. Only what a receipt in the journal offers to take back, word for word.
  ok(functionBlock(read('13l-steward-ops.js'), 'stewardImplConfigSet').includes('!(ctx.userPressed === true && stewardConfigFreely(keys) && await stewardOffersUndo(patch, expected))'), '⑦ 撤销他自己改的设置:要亲手按,而且流水里确有这一张回执');
  ok(readerLines.length === 6, `⑦ 13g 族里恰好六处读 ctx.userPressed(设置、设置回执的撤销、线程放宽、手动重跑、亲手拒绝和亲手放行;got ${readerLines.length})`);
  const readerTally = readerLines.reduce((acc, f) => { acc[f] = (acc[f] || 0) + 1; return acc; }, {});
  ok(readerTally['13l-steward-ops.js'] === 5 && readerTally['13k-steward-threads.js'] === 1
    && Object.keys(readerTally).length === 2,
    `⑦ 落点逐名对账:13l 五处(设置、设置回执的撤销、手动重跑、亲手拒绝和亲手放行)+ 13k 一处(线程放宽);got ${JSON.stringify(readerTally)}`);
  {
    const body = functionBlock(read('13l-steward-ops.js'), 'stewardImplRunAction');
    ok(body.includes("(action === 'retry_node' || action === 'resume') && ctx.userPressed === true")
      && body.indexOf('ctx.userPressed') > body.indexOf("if (mayAct !== 'auto')")
      && body.includes('allowPrompt: false'),
      '⑦ 手动重跑判定仅在目标权限检查之后生效，自动重试无权代用户确认');
  }
  {
    const body = functionBlock(read('13l-steward-ops.js'), 'stewardImplDecide');
    ok(body.includes('if (!probe && refusing && interventionId && !(ctx && ctx.userPressed === true)')
      && (() => { const within = functionBlock(read('13l-steward-ops.js'), 'stewardDecideWithin'); return within.split('ctx.userPressed === true').length === 2 && within.indexOf('ctx.userPressed === true') > within.indexOf("reason: 'permanently_exempt'") && within.indexOf('ctx.userPressed === true') > within.indexOf("reason: 'paid_generation'"); })(),
      '⑦ 放行判定里读 userPressed 的那一处排在付费、永久豁免、外发各道闸【之后】:按钮放宽不了它们');
  }
  {
    const src13k = read('13k-steward-threads.js');
    const body = functionBlock(src13k, 'stewardImplThreadPermission');
    ok(/ctx\.userPressed === true/.test(body),
      '⑦ 13k 那一处就写在 stewardImplThreadPermission 的函数体里(不是散在别的线程族工具上)');
    ok(/if \(widening && !\(ctx && ctx\.userPressed === true\)/.test(body) && /const widening = .*stewardMayTightenTo\(current, target\)/.test(body),
      '⑦ 而且它【只在放宽方向上】读:收紧不经过这道闸');
    ok(/\['bypass', 'bypassPermissions'\]\.includes\(target\) \? \{ asked: false \} : await StewardHooks\.userAskedFor\(ctx, args\.userQuote \?\? '', \{ kind: 'widen'/.test(body),
      '⑦ 「完全不问」只认亲手按;其余放宽还认用户在这条消息里的原话');
  }
  {
    // 按下不等于放行:按下的那枚按钮得带着当时写出来的那份清单,清单对不上就一条都不改(stewardPressedPlan)。没按的,一律先问 stewardMemoryNeedsPerson。
    const src = read('13k1-thread-memory.js'), judge = functionBlock(src, 'stewardMemoryNeedsPerson');
    const held = name => { const body = functionBlock(src, name); return /const bound = pressed \? await stewardPressedPlan\(/.test(body) && /if \(pressed && !bound\)/.test(body) && /not = (?:pressed \?|!pressed &&)/.test(body) && body.includes('await stewardMemoryNeedsPerson('); };
    ok(['stewardImplThreadMemorySet', 'stewardMemoriesForNewThread', 'stewardMemoriesWithMessage'].every(held) && judged(src).split('userPressed === true').length === 5 && /stewardPressedPlan\([^\n]*\? null : stewardFail\('memory_changed'/.test(functionBlock(src, 'stewardPressedStale')) && !/userPressed:|userPressed = /.test(src)
      && !judge.includes('userPressed') && judge.indexOf("if (read) return { reason: 'read_from_outside' }") > 0 && judge.indexOf('if (read)') < judge.indexOf('if (free)') && functionBlock(src, 'stewardMemoryFreely').includes("stewardRight('memory', level, { present, tainted: read || heard })"),
      '⑦ 13k1 三处照按下的做,都只认按钮上绑着的那份清单,对不上就不改(第四处只会拒绝,在开线程、递话之前);没按的都过同一道判断,读过外部内容排在放手之前;自己从不置');
  }
  ok(judged(read('13o1-steward-agreements.js')).split('userPressed').length === 3 && functionBlock(read('13o1-steward-agreements.js'), 'stewardHoldStops').includes("ctx?.userPressed === true) return null;")
    && functionBlock(read('13o1-steward-agreements.js'), 'stewardAgreementEnd').includes('if (!pressed && (!heard || entry.saidAt !== about.saidAt)) return no(stewardAgreementStays(entry, ctx, until));'),
    '⑦ 13o1 只读两处:按下的按钮不受「先别动」拦;他定下的事,按下才收(字由 stewardAgreementActs 写),别的一概不放宽');
  // 伴随:门控壳剥字段那一处仍在 13g —— 它是「args 里的同名字段一概不作数」的唯一执行点。
  ok(/for \(const key of Object\.keys\(raw\)\) \{ if \(key !== 'userPressed'\)/.test(src13g),
    '⑦ 门控壳剥 args.userPressed 那一处仍在 13g(唯一执行点,拆分没把它挪走)');
  ok(!/userPressed/.test(read('07-autonomy.js')) && !/userPressed/.test(read('06f-autonomy-grants.js')),
    '⑦ 权限门(07 nativeToolGate)与授权书(06f)源码里零 userPressed —— 按钮不等于扩权');
  const src06i2 = read('06i-steward-core.js');
  const codeLines = src06i2.split(NEWLINE_RE).filter(line => line.includes('userPressed') && !COMMENT_RE.test(line));
  ok(codeLines.length === 0, '⑦ 06i 里 userPressed 只出现在契约注释,不出现在任何一行代码');
}

// ⑧ 117w-W1 提交①(27 号文 §11.19.4):cwd 校验【一处实现】;W7 起再加一层【一条选择顺序、两处调用】。
// 被钉的事实:
//   (a) stewardValidateCwd 在 13k 只定义一次,13k 里只被【选择顺序】stewardResolveThreadCwd 调一次
//       (thread_new / quick_ask 不再各自直调校验 —— 它们调的是选择顺序,校验是选择顺序的第 ① 步);
//   (b) stewardResolveThreadCwd 只定义一次,thread_new 与 quick_ask 的函数体里【各恰好一处】调用 ——
//       只数次数挡不住「两处调用都写在 thread_new 里」,所以锚到各自的函数体;
//   (c) 选择顺序的第 ① 步就是校验 args.cwd(给了但不合法 → 拒,不静默回落);
//   (d) 修前那行原样透传(`cwd: args.cwd ? String(args.cwd)`)在 src 里零残留;归一化复用 01 的那一份。
// W7 重钉的理由:派单要求「管家不带 cwd 开线程时沿用事项/相关线程的工作区」,这一层判断必须两处
// 工具共用一份(与修前「校验共用一份」同一条纪律),于是被钉的对象从「校验」上移到「选择顺序」。
{
  const src13k = read('13k-steward-threads.js');
  const defs = (src13k.match(/function stewardValidateCwd\(/g) || []).length;
  ok(defs === 1, `⑧ stewardValidateCwd 只定义一次(got ${defs})`);
  const uses = (src13k.match(/stewardValidateCwd\(/g) || []).length;
  ok(uses === 2, `⑧ stewardValidateCwd 在 13k 出现 2 次 = 定义 1 + 选择顺序里调 1(got ${uses})`);
  const pickDefs = (src13k.match(/async function stewardResolveThreadCwd\(/g) || []).length;
  ok(pickDefs === 1, `⑧ stewardResolveThreadCwd 只定义一次(got ${pickDefs})`);
  const pickUses = (src13k.match(/stewardResolveThreadCwd\(/g) || []).length;
  ok(pickUses === 3, `⑧ stewardResolveThreadCwd 出现 3 次 = 定义 1 + 调用 2(got ${pickUses})`);
  // 函数体切片:公共切片按括号配对取整个函数(批 3·D;修前按「下一个顶格 }」截)。
  const bodyOf = (name) => functionBlock(src13k, name);
  const newBody = bodyOf('stewardImplThreadNew');
  const quickBody = bodyOf('stewardImplQuickAsk');
  const pickBody = bodyOf('stewardResolveThreadCwd');
  ok(newBody && quickBody && pickBody, '⑧ 取到 stewardImplThreadNew / stewardImplQuickAsk / stewardResolveThreadCwd 三个函数体');
  const inNew = (newBody.match(/stewardResolveThreadCwd\(args, config, requestedMissionId\)/g) || []).length;
  const inQuick = (quickBody.match(/stewardResolveThreadCwd\(args, config, ''\)/g) || []).length;
  ok(inNew === 1, `⑧ thread_new 函数体里恰好一处调用选择顺序(带上 missionId;got ${inNew})`);
  ok(inQuick === 1, `⑧ quick_ask 函数体里恰好一处调用选择顺序(速查不进事项;got ${inQuick})`);
  ok(!/stewardValidateCwd\(/.test(newBody) && !/stewardValidateCwd\(/.test(quickBody),
    '⑧ 两个工具入口不再各自直调校验(校验只在选择顺序里,不许绕开选择顺序另起一路)');
  ok(/stewardValidateCwd\(args\.cwd, /.test(pickBody) && /if \(!cwdCheck\.ok\) return cwdCheck;/.test(pickBody),
    '⑧ 选择顺序第 ① 步就是校验 args.cwd,不合法原样拒(不静默回落)');
  // 反向保护:修前那行原样透传不许留在任何 src 模块里。
  const passthrough = srcFiles.filter(f => /cwd:\s*args\.cwd\s*\?\s*String\(args\.cwd\)/.test(read(f)));
  ok(passthrough.length === 0, '⑧ 全 src 零「cwd: args.cwd ? String(args.cwd)」原样透传' + (passthrough.length ? ' → ' + passthrough.join(',') : ''));
  // 归一化只用仓里既有的那一份(01-config 的 normalizeWorkspacePathString),不许在 13k 里另写一套。
  ok(/normalizeWorkspacePathString\(/.test(src13k),
    '⑧ 归一化复用 01-config 的 normalizeWorkspacePathString(与 workspaces 清洗同一口径)');
}

// ⑨ 117w-W1 提交③(27 号文 §11.19.2 + §11.19.7 裁决):候选表上限【一处定义、两处读】。
// 被钉的事实:06i 定义 STEWARD_WORKSPACE_TABLE_MAX,13k 的 cwd 拒绝文案与 13o 的候选表投影都读它。
// 为什么静态与行为两层都要:steward-tools.e2e 的 O6 用 20 行夹具比较两个【运行期产出】,能抓住
// 「有人把其中一处改小」;「有人把其中一处改大」在行为层要造一张比上限还大的表才看得见,不是
// 这条锁的形状 —— 那一半靠这里的源码锁。
{
  const src06i = read('06i-steward-core.js');
  const src13k = read('13k-steward-threads.js');
  const src13o = read('13o-steward-runner-prompt.js');
  const defs = (src06i.match(/const STEWARD_WORKSPACE_TABLE_MAX = /g) || []).length;
  ok(defs === 1, `⑨ STEWARD_WORKSPACE_TABLE_MAX 在 06i 只定义一次(got ${defs})`);
  const others = srcFiles.filter(f => f !== '06i-steward-core.js' && /const STEWARD_WORKSPACE_TABLE_MAX/.test(read(f)));
  ok(others.length === 0, '⑨ 没有第二个模块另立同名常量' + (others.length ? ' → ' + others.join(',') : ''));
  // 两个消费者各自【在代码行里】读它(注释里提到不算)。
  const codeUses = (src, name) => src.split(/\r?\n/)
    .filter(line => line.includes(name) && !/^\s*(\/\/|\*|\/\*)/.test(line)).length;
  ok(codeUses(src13k, 'STEWARD_WORKSPACE_TABLE_MAX') >= 1, '⑨ 13k 的拒绝文案读同一个常量');
  ok(codeUses(src13o, 'STEWARD_WORKSPACE_TABLE_MAX') >= 1, '⑨ 13o 的候选表投影读同一个常量');
  // 反向保护:提交① 那个自立门户的 8 不许留在任何 src 模块里。
  const zombie = srcFiles.filter(f => /STEWARD_CWD_CANDIDATES_MAX/.test(read(f)));
  ok(zombie.length === 0, '⑨ 提交① 的 STEWARD_CWD_CANDIDATES_MAX 已零残留' + (zombie.length ? ' → ' + zombie.join(',') : ''));
}

// ⑩ 117w-W1 提交③:候选表是【只读投影】,不是配置转储。
// 被钉的事实:13o 的投影函数体里只出现 path / note / write 三个字段名,围栏字段一个都不出现。
// e2e 那边是按渲染出来的文本 grep 的(「上下文里没有这几个词」);这里钉的是【源码上取不到它们】——
// 有人日后往投影里加一行 `allowOutsideWorkspace: config.allowOutsideWorkspace` 时,哪怕它当时恰好
// 渲染成空串,这一条也会红。
{
  const src13o = read('13o-steward-runner-prompt.js');
  const body = functionBlock(src13o, 'stewardWorkspaceTableBlock');
  ok(!!body, '⑩ 取到 stewardWorkspaceTableBlock 函数体');
  for (const fence of ['allowOutsideWorkspace', 'additionalDirectories', 'recentWorkspaces', 'defaultWorkspace', 'apiKey']) {
    ok(!body.includes(fence), `⑩ 投影函数体里零「${fence}」`);
  }
  ok(/row\.write === false/.test(body), '⑩ 只读标的判据写死 `write === false`(缺字段的老配置默认可写,不能反过来)');
}

// ⑪ workspaces[] 不限行数。帽子先是 20、后来 64,超出的行在下一次读配置时悄悄没了,目录和线程却都还在;
// 用户 2026-12-31 定:自己的东西不写死个数。行为层在 steward-tools.e2e P1/P1b(原始数组那一支)与
// unit/no-count-on-own-things;播种那一支(configSchema < 10 且表为空)只有这里看得到,所以源码锁留着。
{
  const src01 = read('01-config.js');
  const left = srcFiles.filter(f => /WORKSPACE_TABLE_CAP/.test(read(f)));
  ok(left.length === 0, '⑪ 行数帽子的常量在全 src 零残留' + (left.length ? ' → ' + left.join(',') : ''));
  const codeOnly = text => text.split(/\r?\n/).filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
  const CUTS = /\.length\s*>=?\s*[\w.]+|\.slice\(0,/;
  // 清洗块切片:从 workspaces 那段块注释起,到 `config.workspaces = clean;` 落定为止。备注的字数上限(note)不算行数。
  const wsStart = src01.indexOf('// v2.7 (workspace permissions): workspaces');
  const wsEnd = src01.indexOf('config.workspaces = clean;', wsStart);
  const wsBlock = (wsStart < 0 || wsEnd < 0) ? '' : src01.slice(wsStart, wsEnd);
  const wsCode = codeOnly(wsBlock);
  const cut = wsCode.split('\n').filter(line => CUTS.test(line) && !line.includes('WORKSPACE_NOTE_MAX'));
  ok(/clean\.push\(entry\)/.test(wsCode), '⑪ 取到 01-config 的 workspaces 清洗块');
  ok(cut.length === 0, '⑪ 清洗块的代码行里没有按个数截断' + (cut.length ? ' → ' + JSON.stringify(cut) : ''));
  const migStart = src01.indexOf('const CONFIG_MIGRATIONS = ');
  const seedStart = migStart < 0 ? -1 : src01.indexOf('to: 10,', migStart);
  const seedEnd = seedStart < 0 ? -1 : src01.indexOf('to: 12,', seedStart);
  const seedCode = (seedStart < 0 || seedEnd < 0) ? '' : codeOnly(src01.slice(seedStart, seedEnd));
  ok(/config\.workspaces = seed\./.test(seedCode), '⑪ 取到 CONFIG_MIGRATIONS 的 to:10 播种条,它把种子行交给清洗块');
  ok(!!seedCode && !CUTS.test(seedCode), '⑪ to:10 播种条也不截断');

  // W7 重钉:117w-W1④ 那道「派生前帽检查」(stewardWorkspaceTableFull,一处实现三处调用)【退役】。
  // 理由(事实变了,不是放宽):派生出来的目录从这一刀起登记进如意自己那张表 stewardManagedWorkspaces,
  // 不再往 workspaces[] 追加 —— 那张表就是用户的「常用工作区」(用户 2026-09-24:如意自己开的工作区
  // 默认不显示在常用工作区中)。派生于是不再占常用工作区的行,「常用工作区满了就拒开线程」这件事
  // 没有对象了;如意那张表满了由 01-config 从最老的一行起丢(用户看不见也清不了那张表,拒只会让管家卡死)。
  // 下面钉的是新事实,并反向保护旧路不回来。
  const src13k = read('13k-steward-threads.js');
  const retired = srcFiles.filter(f => /stewardWorkspaceTableFull|workspace_table_full/.test(read(f)));
  ok(retired.length === 0, '⑪ 退役的帽检查在全 src 零残留(stewardWorkspaceTableFull / workspace_table_full)' + (retired.length ? ' → ' + retired.join(',') : ''));
  const claimBody = functionBlock(src13k, 'stewardClaimDerivedWorkspace');
  ok(!!claimBody, '⑪ 取到 stewardClaimDerivedWorkspace 函数体');
  ok(/current\.stewardManagedWorkspaces = /.test(claimBody), '⑪ 派生登记写的是如意自己那张表(stewardManagedWorkspaces)');
  ok(!/current\.workspaces\s*=/.test(claimBody), '⑪ 反向:派生不再往 workspaces[](用户的常用工作区)里写任何一行');
  ok(/await mutateConfig\(/.test(claimBody), '⑪ 建目录与登记仍在同一个 mutateConfig 串行段里(要么行落盘、要么不算派生成)');
  // 如意那张表的帽子:01-config 一处定义,只在它自己的清洗函数里读。
  const managedCapDefs = (src01.match(/const STEWARD_MANAGED_WORKSPACES_CAP = /g) || []).length;
  ok(managedCapDefs === 1, `⑪ STEWARD_MANAGED_WORKSPACES_CAP 在 01-config 只定义一次(got ${managedCapDefs})`);
  const managedFn = functionBlock(src01, 'normalizeStewardManagedWorkspaces');
  ok(/\.slice\(-STEWARD_MANAGED_WORKSPACES_CAP\)/.test(managedFn), '⑪ 如意那张表满员时从最老的一行起丢(slice(-CAP)),不是拒');
  ok((wsBlock.match(/normalizeStewardManagedWorkspaces\(config, clean\)/g) || []).length === 1,
    '⑪ 清洗块在 `config.workspaces = clean` 落定之前调一次迁出/收编(常用工作区里不留如意的目录)');
}

// ── ⑫ 126-M02:「什么叫过期」只许有一个判据口 ─────────────────────────────────────────
// 管家记忆补了 expiresAt(44 号文 §1.2)。判据**没有**在管家族里另写一份 —— 复用工作台库
// 06d 已有的 memoryIsExpired(它只读 .expiresAt,与条目形状无关)。这就是本波说的「两库职责
// 划分」:两套存储,一套判据。这把锁钉住这件事,否则哪天有人在某个读取口里顺手写一句
// `Date.parse(e.expiresAt) < Date.now()`,两处判据就开始各说各话(与 125 波「判据唯一」同一个模具)。
{
  const stewardFiles = fs.readdirSync(SRC).filter(n => /^(06i|13[fgjklmo])-/.test(n) && n.endsWith('.js'));
  const offenders = [];
  let callers = 0;
  for (const name of stewardFiles) {
    const text = fs.readFileSync(path.join(SRC, name), 'utf8');
    if (/\bmemoryIsExpired\s*\(/.test(text)) callers++;
    for (const line of text.split(/\r?\n/)) {
      if (!/expiresAt/.test(line)) continue;
      if (/^\s*(\/\/|\*)/.test(line)) continue;                 // 注释里怎么写都行
      if (/Date\.parse\s*\(|new Date\s*\(/.test(line)) offenders.push(`${name}: ${line.trim().slice(0, 100)}`);
    }
  }
  ok(stewardFiles.length >= 6, `⑫ 扫得到管家族文件（实得 ${stewardFiles.length} 个；扫不到 = 本条静默失效）`);
  ok(callers >= 2, `⑫ 管家族里真的在用那一个判据 memoryIsExpired（实得 ${callers} 个文件；一个都没有 = 过滤被摘掉了）`);
  ok(offenders.length === 0,
    `⑫ 管家族不许自己解析 expiresAt —— 判据只有 06d 的 memoryIsExpired 一处${offenders.length ? '；实得：' + offenders.join(' ⏐ ') : ''}`);
}

// ── ⑫b 107-M1:每一个 stewardReadMemoryStore 读取口都要【表态】过不过滤过期 ──────────────
// 为什么必须再加一条:上面的 ⑫ 只禁「别处自己 Date.parse(expiresAt)」,**不要求任何读取口真的去
// 滤** —— 107-M1 那个缺陷(13o 的 stewardPreroute 直接读库、一点过期都不滤,早该过期的 focus 一直
// 给某条线程 +memoryBonus)它一条都抓不到。成因是 44 号文 §1.2 的一句写错的判词:「提示词块(13o)
// 走的就是 13l 那一口,所以在这一处滤就够了,不必散到调用方」—— 漏了第二个读取口。
//
// 判据形状(钉行为,不钉「字出现过」):扫出 src/ 里 stewardReadMemoryStore 的每一个【调用点】,定位
// 它所在的顶层函数,要求**那个函数体自己**有一行代码调 memoryIsExpired —— 要么就在下面的白名单里
// 逐条带理由。是「调用点所在的那个函数」而不是「这个文件里出现过这个词」:把 stewardPreroute 的
// 过滤摘掉、同文件别处还留着这个词(注释里也写着),这一条照样红。
// 先钉个数:扫不到就是本条静默失效(同 runtime-optimization.static 的 F1/F2 那个 lines.length >= 2 模具)。
{
  // key = `<文件>:<顶层函数名>`;value = 这个读取口【为什么不滤过期】。加一条就要写一条理由 ——
  // 光秃秃的名单下一个人读不出「这是拍过板的」还是「这是又漏了一个」。
  const EXPIRY_FILTER_EXEMPT = {
    '13g-steward.js:stewardMemoryPanelList':
      '面板照常列出过期条目,只多打一枚「已过期」标(44 号文 §6 ②:时效是过滤不是删除)。逐条的 expired 由 stewardMemoryPanelRow 现算 —— 在这里滤掉等于用户再也看不见它过期了',
    '13ab-privacy-api.js:memorySource':
      '受保护导出的权威来源仍包含全部 active 条目及 expiresAt，沿用记忆旧导出合同，不因隐私投影丢弃过期记录；时效筛选只影响任务召回而不是用户副本',
    '13j-steward-tool-base.js:stewardMutateMemory':
      '写事务必须看到全库(含过期与已否决)。滤掉的话同义写入会把过期条目当成不存在、再落一条重复的 —— 44 号文 §1.2 记的「合并时那个陷阱」正是这个',
  };
  const srcAllFiles = fs.readdirSync(SRC).filter(n => n.endsWith('.js'));
  const READ_STORE_RE = /\bstewardReadMemoryStore\s*\(/;
  const isCommentLine = line => /^\s*(\/\/|\*|\/\*)/.test(line);
  const sites = [];
  const brokenRuler = [];
  let occurrences = 0, storeDefs = 0;
  for (const name of srcAllFiles) {
    const source = fs.readFileSync(path.join(SRC, name), 'utf8');
    const lines = source.split(/\r?\n/);
    const lineOffsets = [...source.matchAll(/^/gm)].map(match => match.index);
    // Source-slice pairs braces inside strings/comments/regex correctly. Select
    // the innermost named function containing this exact call, including IIFEs.
    const functions = [...source.matchAll(/^\s*(?:async\s+)?function\s+(\w+)\s*\(/gm)].map(match => {
      const body = functionBlock(source, match[1]);
      const start = body ? source.indexOf(body, match.index) : -1;
      return { name: match[1], body, start, end: start + body.length };
    }).filter(fn => fn.start >= 0);
    for (let i = 0; i < lines.length; i++) {
      if (!READ_STORE_RE.test(lines[i]) || isCommentLine(lines[i])) continue;
      occurrences += 1;
      if (/function\s+stewardReadMemoryStore\s*\(/.test(lines[i])) { storeDefs += 1; continue; }
      const offset = lineOffsets[i] + lines[i].search(READ_STORE_RE);
      const owner = functions.filter(fn => fn.start <= offset && offset < fn.end).sort((a, b) => a.body.length - b.body.length)[0];
      const fnName = owner?.name || '';
      const body = (owner?.body || '').split(/\r?\n/);
      // 自带尺子:取出来的函数体必须真的把这个调用点圈在里面,否则下面「有没有滤」判的是别人的身子。
      if (!owner || !body.some(l => READ_STORE_RE.test(l))) brokenRuler.push(`${name}:${i + 1}`);
      sites.push({
        key: `${name}:${fnName}`,
        at: `${name}:${i + 1}`,
        filters: body.some(l => !isCommentLine(l) && /\bmemoryIsExpired\s*\(/.test(l)),
      });
    }
  }
  // 3.1 精简:13g 的 stewardMemoryPanelExport 零调用点(导出路由早已改走 13ab 的 memorySource)已删,读取口 7 → 6。
  ok(occurrences === 7, `⑫b stewardReadMemoryStore 在 src/ 出现 7 次 = 定义 1 + 调用点 6(实得 ${occurrences};扫不到 = 本条静默失效)`);
  ok(storeDefs === 1, `⑫b 库读取只有一处实现(实得 ${storeDefs} 处定义)`);
  // 129g 把第 6 个读取口加在 13k 的 stewardResolveAnswerBasis(代答的依据核实:给的记忆 id 必须
  // 真在库里、仍 active、且没过期)。它【自己滤】,所以不进白名单。
  ok(sites.length === 6, `⑫b 调用点 6 个(实得 ${sites.length} 个:${sites.map(s => s.at).join('、')})`);
  ok(brokenRuler.length === 0, `⑫b 取函数体的尺子本身有效 —— 每个调用点都落在自己那个顶层函数体内${brokenRuler.length ? '；取不到的:' + brokenRuler.join('、') : ''}`);
  const unfiltered = sites.filter(s => !s.filters && !Object.prototype.hasOwnProperty.call(EXPIRY_FILTER_EXEMPT, s.key));
  ok(unfiltered.length === 0,
    `⑫b 每个读取口要么自己滤过期(调 06d 的 memoryIsExpired)、要么在白名单里带理由${unfiltered.length ? '；没表态的:' + unfiltered.map(s => `${s.key}(${s.at})`).join(' ⏐ ') : ''}`);
  // 白名单不许留僵尸条目:函数改名或读取口搬走后,它会静默罩住一个不存在的地方,下一个真缺陷就滑过去了。
  const staleExempt = Object.keys(EXPIRY_FILTER_EXEMPT).filter(k => !sites.some(s => s.key === k));
  ok(staleExempt.length === 0, `⑫b 白名单里零僵尸条目(每条都对得上一个真实调用点)${staleExempt.length ? '；对不上的:' + staleExempt.join('、') : ''}`);
  const thinReasons = Object.entries(EXPIRY_FILTER_EXEMPT).filter(([, why]) => String(why || '').trim().length < 20);
  ok(thinReasons.length === 0, `⑫b 白名单逐条带理由,不是一张光秃秃的名单${thinReasons.length ? '；理由过短的:' + thinReasons.map(([k]) => k).join('、') : ''}`);
  // 这两口必须【自己滤】,不许改成往白名单里一塞就放行 —— 107-M1 修的就是第二个。
  for (const key of ['13l-steward-ops.js:stewardImplMemorySearch']) {
    const site = sites.find(s => s.key === key);
    ok(!!(site && site.filters), `⑫b ${key} 自己滤过期(不许用白名单绕过)${site ? '' : '；连这个调用点都没扫到'}`);
  }
}

// ── ⑬ 126-M01:「作用域算不算数」也只许有一个判据口 ─────────────────────────────────
// 与 ⑫ 同一个模具:归一与匹配都在 13j 的 stewardNormalizeMemoryScope / stewardMemoryScopeMatches,
// 管家族别处不许自己算项目键(那会造出第二套口径)。判据住 13j 而不是 06i 是被依赖图逼出来的:
// 实测 manifest 里 06i@18 排在 06d@19 之前,06i 引用 06d 的 projectKeyForCwd 是前向边且连带
// 造出 7 条循环边 —— 与 125-P1「06i 读 06 会造 7 条循环边」是同一个坑、同一个文件。
{
  const scopeFiles = fs.readdirSync(SRC).filter(n => /^(06i|13[fgjklmo])-/.test(n) && n.endsWith('.js'));
  const offenders2 = [];
  let matchers = 0;
  for (const name of scopeFiles) {
    const text = fs.readFileSync(path.join(SRC, name), 'utf8');
    if (/\bstewardMemoryScopeMatches\s*\(/.test(text)) matchers++;
    if (name === '13j-steward-tool-base.js') continue;   // 判据本身住这儿
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*(\/\/|\*)/.test(line)) continue;          // 注释里怎么写都行
      if (/projectKeyForCwd\s*\(/.test(line)) offenders2.push(`${name}: ${line.trim().slice(0, 90)}`);
    }
  }
  ok(matchers >= 1, `⑬ 管家族里真的在用那一个作用域判据 stewardMemoryScopeMatches（实得 ${matchers} 个文件；一个都没有 = 过滤被摘掉了）`);
  ok(offenders2.length === 0,
    `⑬ 管家族不许自己算项目键 —— 键只由 13j 那一处从 06d 的 projectKeyForCwd 推${offenders2.length ? '；实得：' + offenders2.join(' ⏐ ') : ''}`);
}

console.log('');
if (fail) { console.log(`STEWARD TOOLS STATIC E2E: ${fail} FAILURE(S)`); process.exit(1); }
console.log('STEWARD TOOLS STATIC E2E: ALL PASS');
