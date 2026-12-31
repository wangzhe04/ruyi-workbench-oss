// 01f-agent-cli-types.js - 架构还债批 4: Agent CLI 类型登记表(从 01-config.js 搬出并扩成唯一登记处)与 CLI 类型归一。
// v2.8: the historical "Claude engine" is now an Agent CLI host. Keep claudePath and the engine id for
// session/API compatibility, while selecting a protocol-specific launcher here.
//
// 加第三个 agent CLI = 在这里登记一项 + 在 05 AGENT_CLI_ADAPTERS 给一份适配器(unit/agent-cli-adapters 钉两张表键集合相同、
// 各项成员齐全)。这里放 01/02 层就要用到的「这一家是谁、装在哪、怎么起」;回合与回合外能力(模型清单、原生压缩、
// 上下文探测、环境说明……)在 05 的适配器上。
//
// 本模块零出边、不进依赖环:02e 的会话路由归一与 01 的配置归一都要问「这是不是一个登记过的 CLI」,而 02e 够不着 01
// (引用 01 会把它拽进 SCC)。所以登记项里要用 01 实现的钩子(路径探测)都经第一个参数 cliHost
// 拿(01 的 AGENT_CLI_HOST),不直接引用 01 的符号。
//
// 每项成员:
//   id / label / pathKey / detectedKey / streaming / interactive / mcp / retired   数据(经 /api/status 的 agentCliDrivers 原样下发;retired 的不下发)
//   retired   停用的一家:认得它的名字(旧对话照旧画它),但不找、不起、不推配置,也不让人新选(agentCliRetired)
//   detectPath(cliHost)                      自动探测到的启动器路径('' = 没找到)
//   prepareSpawn(cliHost, command, argv, at) 起子进程的 { command, args, opts }(.cmd 走 cmd.exe);at = { cwd, env },裸名按它找(00c)
// 函数成员在 JSON 里自然消失,所以 /api/status 下发的形状与只有数据成员时逐字节相同 —— 钩子一律是函数,
// 不用 null 表示「没有这一步」(null 会出现在下发的 JSON 里)。
const AGENT_CLI_DEFAULT_TYPE = 'claude';
const CLAUDE_THINKING_EFFORTS = Object.freeze(['', 'low', 'medium', 'high', 'xhigh', 'max']);
// 4.0: the names of the levels of thinking there are, and config.modelEfforts, the level of each role with a model of its own ('' = none chosen). What it does: 04ic.
const THINKING_LEVELS = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const cleanModelEfforts = raw => Object.fromEntries(Object.entries(Object(raw)).filter(([role, level]) => ['steward', 'strong', 'fast', 'subagent'].includes(role) && (level === '' || THINKING_LEVELS.includes(level))));
const AGENT_CLI_TYPES = Object.freeze({
  claude: Object.freeze({
    id: 'claude', label: 'Claude Code', pathKey: 'claudePath', detectedKey: 'detectedClaudePath', streaming: true, interactive: true, mcp: 'argument', retired: false,
    detectPath: cliHost => cliHost.detectClaudePath(),
    // Route the real CLI through cmd.exe when it's a .cmd/.bat (fixes "spawn EINVAL" on modern Node).
    prepareSpawn: (cliHost, command, argv, at) => batchSafeSpawn(command, argv, at),
  }),
  // Kimi Code is not started any more (plan 167). The row stays for good, so that its threads keep their name and are never taken
  // for those of another program, also after an update that skips versions. Nothing in it looks for the program or starts it.
  kimi: Object.freeze({
    id: 'kimi', label: 'Kimi Code', pathKey: 'kimiPath', detectedKey: 'detectedKimiPath', streaming: false, interactive: false, mcp: 'none', retired: true,
    detectPath: () => '',
    prepareSpawn: () => { throw agentCliRetiredError('kimi'); },
  }),
});

// 「这是不是一个登记过的 CLI 类型」—— 只认登记表自己的键(不认 toString / constructor 这类原型链上的名字)。
function isAgentCliType(value) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AGENT_CLI_TYPES, value);
}
// 全仓唯一的 CLI 类型归一:登记过的原样返回,其余(缺失、空串、野值、非字符串)一律回落 fallback(默认 claude)。
// 修前各处写的是 `x === 'kimi' ? 'kimi' : 'claude'`,第三家会被静默改写成 claude。
function normalizeAgentCliType(value, fallback = AGENT_CLI_DEFAULT_TYPE) {
  return isAgentCliType(value) ? value : fallback;
}
// Known by name, but never run: nothing may start it, offer it, or put another program in its place.
function agentCliRetired(value) { return isAgentCliType(value) && AGENT_CLI_TYPES[value].retired === true; }
// A route as it stands in the settings or in the head of a thread: is it that of Claude Code?
const isClaudeCodeRoute = route => ['agent', 'claude'].includes(route?.engine) && normalizeAgentCliType(route.agentCliType) === 'claude';
// The rows a person can choose from.
function offeredAgentClis() { return Object.values(AGENT_CLI_TYPES).filter(row => !row.retired); }
// The refusal of a request that names a retired program. The page has the sentence in both languages (api-error-i18n.js).
function agentCliRetiredError(type) {
  const { id, label } = AGENT_CLI_TYPES[type];
  return Object.assign(new Error(`如意不再启动 ${label} 了,不能选它。选一个模型就能接着聊;想继续用 Kimi 的模型,在 AI 服务里填它的密钥就行`),
    { code: 'model.engine_retired', apiCode: 'model.engine_retired', statusCode: 409, engine: id, apiParams: { engine: label } });
}
// The last look before a program is started (05): the type itself, or the refusal.
function runnableAgentCli(type) { if (agentCliRetired(type)) throw agentCliRetiredError(type); return type; }
