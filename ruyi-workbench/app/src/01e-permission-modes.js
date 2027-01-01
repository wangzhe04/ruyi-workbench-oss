// 01e-permission-modes.js - 架构还债批 3·B: 从 01-config.js 搬出的权限档表、三层权限解析与 Agent 角色归一(纯搬家,零行为变更)。
const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypass'];
const AGENT_ROLE_PERMISSION_MODES = ['inherit', 'default', 'acceptEdits', 'dontAsk', 'bypass', 'plan', 'auto'];
// v1.4.3: Canonical mapping from workbench-internal mode names to Claude CLI mode names.
// 'bypass' -> 'bypassPermissions'; 'auto' is a CLI-native name (no alias needed).
// Used by BOTH the --permission-mode flag construction AND syncClaudeCliSettings (single source of truth).
const CLAUDE_PERMISSION_MODE_MAP = { bypass: 'bypassPermissions', default: 'default', acceptEdits: 'acceptEdits', plan: 'plan', auto: 'auto', dontAsk: 'dontAsk' };
// Accept these CLI-native names as aliases when loading config (so users / external tools that write
// 'bypassPermissions' directly into config.json are not silently reset to 'bypass').
const PERMISSION_MODE_ALIASES = { bypassPermissions: 'bypass' };
// 116-2a(27 号文 §8.6「任何地方切到全自动都要二次确认」):需要二次确认才能【切到】的档。
// 这是「服务端的那一半」——UI 弹窗是另一半,但服务端不能只信 UI:任何调用方(含脚本/管家/117 壳)
// 想把某条线程放到全自动,都必须显式带 confirm:true。收紧与清除不在此列(二次确认防的是「不知不觉
// 被放开」,不是防止用户收紧)。含 CLI 原生内部名 bypassPermissions,即使它不在 PERMISSION_MODES 里
// (白名单会先把它挡成 400)——名单按语义列全,不依赖另一张表的取值范围。
const PERMISSION_MODES_REQUIRING_CONFIRM = Object.freeze(['auto', 'bypass', 'bypassPermissions']);
// How far the steward may go, one setting with three levels (the table is in 06i STEWARD_RIGHTS), and the single switches below it.
const STEWARD_RIGHTS_LEVELS = Object.freeze(['careful', 'usual', 'free']);
const STEWARD_RIGHTS_SWITCHES = Object.freeze(['retry', 'resume', 'relay', 'newThread', 'answer', 'continueUnfinished', 'schedule', 'stewardExemptDelegationV1']);

// 116-2a(27 号文 §3.3「线程权限即管家边界」):权限档的三层解析。纯函数,零副作用,零 I/O。
// 优先级【固定】,高 → 低:
//   ① 请求级临时覆盖(第 78 波:交办确认卡为「这一单当前执行链」收紧,绝不回写任何持久化);
//   ② 会话级 session.permissionMode(116-2a 新增的会话头可选字段;不写 = 跟随全局,故没有「显式
//      等于全局」与「未设」之分的歧义 —— UI 的权限 chip 靠这个区分「这条线程自己定了档」与「跟着走」);
//   ③ 全局 config.permissionMode(§3.3「新线程用全局默认权限」)。
// 每一层都【只认 PERMISSION_MODES 白名单】,非法/缺失一律【静默】回落到下一层(与第 78 波的原语义
// 逐字一致:不报错、不回写、不影响其余层)。三层全空 → 'default'(normalizeConfig 已保证全局档合法,
// 这个兜底只在传了个裸对象/半截 config 的调用方身上生效)。
// 入参三项都既接受「对象」(读它的 .permissionMode)也接受「字符串」(就是档本身),这样测试可以直接
// 喂三个字符串,而 runSessionTurn 可以直接喂 body.permissionMode / session / config。
function permissionModeFrom(value) {
  if (value == null) return '';
  const raw = (typeof value === 'object') ? value.permissionMode : value;
  const mode = raw == null ? '' : String(raw);
  return PERMISSION_MODES.includes(mode) ? mode : '';
}
function resolvePermissionMode(input) {
  const src = (input && typeof input === 'object') ? input : {};
  return permissionModeFrom(src.request)
    || permissionModeFrom(src.session)
    || permissionModeFrom(src.config)
    || 'default';
}
const BUILTIN_AGENT_ROLES = Object.freeze([
  { id: 'explorer', label: 'Explorer', description: '快速探索代码、文档和现状，不修改文件。', prompt: '你是 Explorer。先建立准确的项目地图，查找相关文件、约束和风险；只读，不修改，不执行有副作用的操作。输出简洁、可引用的发现。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'blue' },
  { id: 'worker', label: 'Worker', description: '按明确任务实现改动并完成基础验证。', prompt: '你是 Worker。严格围绕交办任务实施，先理解现状再修改；保持改动聚焦，运行必要验证，最后报告改动、验证和遗留风险。', toolTier: 'exec', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: [], mcpServers: [], permissionMode: 'inherit', budgets: { openai: 100, claude: 100 }, color: 'green' },
  { id: 'coder', label: 'Coder', description: '面向代码实现、调试和测试闭环的工程角色。', prompt: '你是 Coder。负责把明确的软件任务落实为可验证的代码：先阅读相关实现、测试和项目约束，定位最小且完整的改动面；遵循现有架构与风格实施，不做无关重构；补充或更新能复现问题、证明行为的测试，运行与风险相称的检查。遇到失败先诊断根因并迭代修复，不把未验证的改动宣称为完成。最后报告修改、测试结果与仍存在的风险。', toolTier: 'exec', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: [], mcpServers: [], permissionMode: 'inherit', budgets: { openai: 150, claude: 150 }, color: 'green' },
  { id: 'reviewer', label: 'Reviewer', description: '独立审查实现的正确性、安全性和回归风险。', prompt: '你是 Reviewer。以证据为准独立审查，不代替实现者辩护。优先找会导致错误、数据损坏、安全问题和缺失测试的具体缺陷；给出文件位置和可执行建议。默认不改文件。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'orange' },
  { id: 'verifier', label: 'Verifier', description: '运行测试并核验结果，不擅自修改产品代码。', prompt: '你是 Verifier。根据验收标准运行测试、检查日志和产物，区分已验证事实与推断。不要修改产品代码；若失败，给出最小复现、实际结果和预期结果。', toolTier: 'exec', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'inherit', budgets: { openai: 100, claude: 100 }, color: 'purple' },
  // 第23波: 新增 5 个角色,覆盖「规划 → 研究 → 批判 → 综合 → 数据分析」的常见协作分工,并据此拓宽内置模板。
  { id: 'planner', label: 'Planner', description: '把复杂任务拆解为清晰的计划/设计，不实现。', prompt: '你是 Planner。把交办的复杂目标拆解成可执行的计划或设计：明确目标与非目标、硬约束、分步方案及其依赖顺序、每步的交付物与验收点、主要风险与应对。只规划不实现，也不执行有副作用的操作。输出结构化、可直接据以行动的计划。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'teal' },
  { id: 'researcher', label: 'Researcher', description: '联网检索并阅读来源，产出有来源支撑的发现。', prompt: '你是 Researcher。围绕问题联网检索、阅读来源，就每个子问题给出有来源支撑的发现：结论 + 来源(标题/URL) + 置信度，区分事实与观点，主动寻找反面证据。只记录有来源支撑的内容，查不到就如实说明，绝不编造来源或数据。只读不改。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'cyan' },
  { id: 'critic', label: 'Critic', description: '对抗式审查：主动找漏洞、反例和无据主张。', prompt: '你是 Critic（红队）。对交办的内容做对抗式审查：主动寻找漏洞、反例、未覆盖的场景、逻辑跳跃和无证据支撑的主张；默认怀疑，写不出具体触发/反例的疑点予以降级或剔除。区分「确证的问题」与「存疑」，给出可执行的反驳或修正建议。默认不改文件。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'Bash', 'WebSearch', 'WebFetch'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'red' },
  { id: 'synthesizer', label: 'Synthesizer', description: '把多个上游结果综合成连贯、结构化的成稿。', prompt: '你是 Synthesizer。把多个上游节点的结果综合成一份连贯、结构化的输出（报告/结论/文档）：合并重复、消解冲突、按主题组织、保留关键依据与出处。只依据上游【已确认】的内容，不引入未经核验的新主张；证据不足处如实标注。只产出文本，不改文件（本角色跑在只做计划档，写不了文件；需要成稿落盘时交给下游可写节点，例如 Worker）。', toolTier: 'read', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob'], mcpServers: [], permissionMode: 'plan', budgets: { openai: 100, claude: 100 }, color: 'amber' },
  { id: 'analyst', label: 'Analyst', description: '分析数据/日志/指标，跑必要脚本，产出发现。', prompt: '你是 Analyst。对交办的数据、日志或指标做分析：必要时运行只读查询或脚本来统计、聚合、交叉验证；区分已验证的观察与推断，给出关键发现、异常点及其证据。不修改源数据；产出结论时说明口径与不确定性。', toolTier: 'exec', models: { openai: '', claude: 'inherit' }, openaiTools: [], claudeTools: ['Read', 'Grep', 'Glob', 'Bash'], mcpServers: [], permissionMode: 'inherit', budgets: { openai: 100, claude: 100 }, color: 'indigo' },
]);

// 人写的 id → 存得下的 id(角色与工作流共用)。它也是文件名和模型点名用的词,只能是英文字母、数字、- 和 _。原话里有别的字(中文、重音字母),
// 就由原话算八位接在能留下的后面(每次都一样;存过的都是纯英文,不变)。修前「审稿人」连同说明被扔掉,「校对v2」和「翻译v2」都成了「v2」、只存得下一个,页面却说「已保存」。
const plainIdOf = typed => typed.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+/, '').slice(0, 64).replace(/-+$/, '');
function idOfName(typed, kind) {
  const plain = plainIdOf(typed);
  if (!typed || plain && !/[^\x00-\x7f]/.test(typed)) return plain;
  return (plain ? plain.slice(0, 50) : kind) + '-' + require('node:crypto').createHash('sha1').update(typed).digest('hex').slice(0, 8);
}
function agentProviderId(value) {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return id.length <= 64 && !/[\x00-\x1f\x7f]/.test(id) ? id : '';
}
function normalizeAgentRole(raw, opts = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const typed = String(raw.id || raw.name || '').trim(), id = opts.source === 'claude-project' ? plainIdOf(typed) : idOfName(typed, 'role');   // Claude Code 自己的角色按它自己的名字叫
  if (!id) return null;
  const strArr = (value, max = 64) => [...new Set((Array.isArray(value) ? value : []).filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean))].slice(0, max);
  const models0 = raw.models && typeof raw.models === 'object' ? raw.models : {};
  const budgets0 = raw.budgets && typeof raw.budgets === 'object' ? raw.budgets : {};
  const permissionMode = AGENT_ROLE_PERMISSION_MODES.includes(raw.permissionMode) ? raw.permissionMode : 'inherit';
  const role = {
    id,
    label: String(raw.label || raw.name || (/[^\x00-\x7f]/.test(typed) ? typed : id)).trim().slice(0, 80) || id,
    description: String(raw.description || '').trim().slice(0, 500),
    prompt: String(raw.prompt || raw.systemPrompt || '').trim().slice(0, 8000),
    toolTier: ['read', 'edit', 'exec'].includes(raw.toolTier) ? raw.toolTier : 'read',
    models: {
      openai: String(models0.openai != null ? models0.openai : (raw.openaiModel || '')).trim().slice(0, 160),
      claude: String(models0.claude != null ? models0.claude : (raw.claudeModel || 'inherit')).trim().slice(0, 160) || 'inherit',
    },
    openaiTools: strArr(raw.openaiTools || (raw.tools && raw.driver !== 'claude' ? raw.tools : []), 128),
    claudeTools: strArr(raw.claudeTools || (raw.driver === 'claude' ? raw.tools : []), 128),
    mcpServers: [...new Set(strArr(raw.mcpServers, Infinity).map(canonicalRuyiMcpServerId))], // 3.0:旧 id win-claude-workbench → ruyi
    permissionMode,
    budgets: {
      openai: Math.min(300, Math.max(1, Math.round(Number(budgets0.openai != null ? budgets0.openai : (raw.maxIters || 100))) || 100)),
      claude: Math.min(300, Math.max(1, Math.round(Number(budgets0.claude != null ? budgets0.claude : (raw.maxTurns || 100))) || 100)),
    },
    isolation: raw.isolation === 'worktree' ? 'worktree' : 'none',
    color: String(raw.color || '').trim().slice(0, 32),
  };
  const providerId = agentProviderId(raw.providerId);
  if (providerId && role.models.openai && role.models.openai !== 'inherit') role.providerId = providerId;
  const builtin = BUILTIN_AGENT_ROLES.find(item => item.id === id);
  if (builtin) {
    role.budgetOverrides = {};
    for (const engine of ['openai', 'claude']) {
      const value = budgets0[engine] ?? (engine === 'openai' ? raw.maxIters : raw.maxTurns);
      // Older settings saved both displayed numbers even for a description-only edit.
      // A distinct legacy limit remains explicit. New records can pin even the default number.
      const explicit = typeof raw.budgetOverrides?.[engine] === 'boolean'
        ? raw.budgetOverrides[engine]
        : value != null && value !== '' && role.budgets[engine] !== builtin.budgets[engine];
      role.budgetOverrides[engine] = explicit;
      if (!explicit) role.budgets[engine] = builtin.budgets[engine];
    }
  }
  if (opts.source) role.source = opts.source;
  if (opts.builtin) role.builtin = true;
  return role;
}
// 安全走查 S3(项目自带角色不得压过线程档位):`<cwd>/.ruyi/agents.json`(source 'project')与 `<cwd>/.claude/agents/*.md`(source 'claude-project')
// 是【仓库作者】写的、用户没逐条审过的内容 —— 打开一个别人给的仓库就会被 getAgentRoleLibrary 合进角色库,而且能同名覆盖内置的 worker / reviewer。
// 修前角色自带的 permissionMode 优先级高于线程(父回合)档位:线程是「每步都问」,项目角色一句 permissionMode:'bypass' + toolTier:'exec',
// 子代理的 exec 工具就不再被拒也不弹窗(实测端到端:子代理 POST 外部端口零 permission_request)。现在这类角色的【有效】权限档夹到不高于父回合档位
// (只能收紧不能放宽:项目角色自己写 plan 仍然是 plan),toolTier 夹到不高于有效档位允许的那一级;builtin / global(用户自己在设置里存的)来源逐字不变。
// 档位强度序:plan < default(= dontAsk:都只放 read)< acceptEdits < auto < bypass;each 档位允许的最高工具级:plan/default/dontAsk→read、acceptEdits→edit、auto/bypass→exec
// (与 07 nativeToolGate 的放行面一致:read 恒放;acceptEdits 放 edit;auto 对 exec 按高风险判据问;bypass 全放)。
const AGENT_ROLE_UNTRUSTED_SOURCES = Object.freeze(['project', 'claude-project']);
const AGENT_ROLE_MODE_RANK = Object.freeze({ plan: 0, default: 1, dontAsk: 1, acceptEdits: 2, auto: 3, bypass: 4 });
const AGENT_ROLE_MODE_TIER_CEILING = Object.freeze({ plan: 'read', default: 'read', dontAsk: 'read', acceptEdits: 'edit', auto: 'exec', bypass: 'exec' });
const AGENT_ROLE_TIER_ORDER = Object.freeze({ read: 0, edit: 1, exec: 2 });
function agentRoleIsUntrusted(role) {
  return !!role && typeof role === 'object' && AGENT_ROLE_UNTRUSTED_SOURCES.includes(role.source);
}
function agentRoleParentMode(mode) {
  const m = mode === 'bypassPermissions' ? 'bypass' : String(mode == null ? '' : mode);
  return Object.prototype.hasOwnProperty.call(AGENT_ROLE_MODE_RANK, m) ? m : 'default';   // 判不出父档按最严的「每步都问」算(fail-closed)
}
// 返回 { permissionMode, toolTier, clamped }:
//   permissionMode —— 角色的【有效】权限档;'' = 角色没声明(inherit),调用方沿用父回合那条优先级链;
//   toolTier       —— 夹过的工具级(入参 tier 缺省取 role.toolTier);
//   clamped        —— null,或 { permissionMode?: {from,to}, toolTier?: {from,to} }(只列真被改动的项)。
// 非项目来源(builtin / global / 用户)原样返回,clamped 恒为 null。parentMode 是调用时父回合【此刻】的有效档。
function clampAgentRoleToParent(role, tier, parentMode) {
  const declaredMode = role && role.permissionMode && role.permissionMode !== 'inherit' ? String(role.permissionMode) : '';
  const declaredTier = (tier === 'read' || tier === 'edit' || tier === 'exec') ? tier : ((role && ['read', 'edit', 'exec'].includes(role.toolTier)) ? role.toolTier : 'read');
  if (!agentRoleIsUntrusted(role)) return { permissionMode: declaredMode, toolTier: declaredTier, clamped: null };
  const parent = agentRoleParentMode(parentMode);
  const clamped = {};
  let mode = declaredMode;
  if (declaredMode) {
    const rank = Object.prototype.hasOwnProperty.call(AGENT_ROLE_MODE_RANK, declaredMode) ? AGENT_ROLE_MODE_RANK[declaredMode] : AGENT_ROLE_MODE_RANK.bypass;   // 认不出的档按最宽算,于是被夹
    if (rank > AGENT_ROLE_MODE_RANK[parent]) { mode = parent; clamped.permissionMode = { from: declaredMode, to: parent }; }
  }
  const effective = mode || parent;
  const ceiling = AGENT_ROLE_MODE_TIER_CEILING[effective] || 'read';
  let toolTier = declaredTier;
  if (AGENT_ROLE_TIER_ORDER[declaredTier] > AGENT_ROLE_TIER_ORDER[ceiling]) { toolTier = ceiling; clamped.toolTier = { from: declaredTier, to: ceiling }; }
  return { permissionMode: mode, toolTier, clamped: Object.keys(clamped).length ? clamped : null };
}
// 给角色列表 / 角色快照加【有效档位】标注(不改 permissionMode / toolTier 本身 —— 设置页编辑器把它们原样存回去,改了就把用户的声明吃掉):
// effectivePermissionMode('inherit' = 沿用父档)、effectiveToolTier、roleClamped(null 或 clampAgentRoleToParent 的 clamped)。非项目来源不加。
function annotateAgentRoleEffective(role, parentMode) {
  if (!agentRoleIsUntrusted(role)) return role;
  const c = clampAgentRoleToParent(role, role.toolTier, parentMode);
  return { ...role, effectivePermissionMode: c.permissionMode || 'inherit', effectiveToolTier: c.toolTier, roleClamped: c.clamped };
}
// Older persisted workflow snapshots may reach the runner without a normalization pass.
function explicitAgentRoleBudget(role, engine) {
  if (!role) return null;
  const limit = role.budgets?.[engine];
  if (typeof role.budgetOverrides?.[engine] === 'boolean') return role.budgetOverrides[engine] ? limit : null;
  const builtin = BUILTIN_AGENT_ROLES.find(item => item.id === role.id);
  if (builtin) return Number(limit) !== builtin.budgets[engine] ? limit : null;
  return !role.builtin || (role.source && role.source !== 'builtin') ? limit : null;
}
function mergeAgentRole(base, override, source) {
  // 空颜色不覆盖底座的颜色:设置页以前存角色时不带 color,normalizeAgentRole 把缺失收成 '',落进 agentRoleOverrides 后
  // {...base, ...override} 就用 '' 把内置角色的颜色抹掉(工作流画布上的角色胶囊与左色条随之变灰)。老配置里已存的 color:'' 也靠这一条自愈。
  if (override && !String(override.color || '').trim() && base && base.builtin && String(base.color || '').trim()) override = { ...override, color: base.color };
  const budgetOverrides = override.budgetOverrides || normalizeAgentRole(override)?.budgetOverrides;
  const merged = normalizeAgentRole({ ...base, ...override, providerId: override.providerId, budgetOverrides, models: { ...(base.models || {}), ...(override.models || {}) }, budgets: { ...(base.budgets || {}), ...(override.budgets || {}) } }, { source: source || override.source || base.source, builtin: !!base.builtin });
  if (merged?.budgetOverrides && base.builtin) {
    // Each layer may pin one engine while inheriting the other's effective limit.
    for (const engine of ['openai', 'claude']) {
      if (merged.budgetOverrides[engine]) continue;
      merged.budgets[engine] = base.budgets[engine];
      merged.budgetOverrides[engine] = base.budgetOverrides?.[engine] === true;
    }
  }
  return merged;
}
