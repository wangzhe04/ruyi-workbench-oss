'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// R4-S3: low-noise, model-decided memory candidate gates. Pure/offline regression coverage.
const path = require('path');
const srv = require(path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'server.js'));

const {
  memoryProposalPrefilter,
  parseMemoryProposalDecision,
  memoryProposalSimilarity,
  memoryProposalIsDuplicate,
} = srv;
let failures = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { failures++; console.log('FAIL ' + label); }
};
const assistant = (content, extra = {}) => ({ role: 'assistant', content, turnSeq: 8, engine: 'openai', source: 'provider', exitCode: 0, ...extra });
const substantial = '已完成实现与验证。'.repeat(40);

const ordinary = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: '帮我解释一下这个函数' },
  assistant(substantial),
] });
ok(ordinary.eligible === false && ordinary.reason === 'no_durable_signal', 'ordinary Q&A is filtered before any model call');

const preference = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: '以后所有外部链接默认都用系统浏览器打开，不要覆盖工作台。' },
  assistant(substantial, { turnSummary: { filesChanged: [{ path: 'desktop.cs' }], commands: 1 } }),
] });
ok(preference.eligible === true && preference.durablePreference === true, 'durable preference reaches the model judge');

const convention = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: '项目规范统一使用 src 作为真源，生成文件不得手改。' },
  assistant(substantial, { turnSummary: { filesChanged: [{ path: 'build.js' }] } }),
] });
ok(convention.eligible === true && convention.convention === true, 'confirmed project convention reaches the model judge');

const conventionWithoutToolActivity = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: 'Project convention: generated files are never edited directly.' },
  assistant('This is now a confirmed project rule. '.repeat(7)),
] });
ok(conventionWithoutToolActivity.eligible === true && conventionWithoutToolActivity.score === 4, 'one strong convention plus a substantive answer now reaches the judge without requiring file or command activity');

const explicitShort = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: 'Remember this preference: keep final answers concise.' },
  assistant('I will submit that as a memory candidate for your confirmation.'),
] });
ok(explicitShort.eligible === true && explicitShort.explicit === true, 'explicit remember requests are not lost merely because the final acknowledgement is short');

const failed = memoryProposalPrefilter({ turnSeq: 8, messages: [
  { role: 'user', content: '以后默认这样做' },
  assistant(substantial, { exitCode: 1 }),
] });
ok(failed.eligible === false && failed.reason === 'failed_turn', 'failed turns never produce candidates');

ok(parseMemoryProposalDecision('{"decision":"none","reason":"temporary"}') === null, 'model none decision stays silent');
ok(parseMemoryProposalDecision('{"decision":"propose","confidence":0.7,"durability":"durable","name":"n","description":"d","type":"lesson","scope":"project","body":"b"}') === null, 'low-confidence model proposal is rejected');
ok(parseMemoryProposalDecision('{"decision":"propose","confidence":0.83,"durability":"durable","name":"n","description":"d","type":"lesson","scope":"project","body":"b"}') !== null, 'moderately high-confidence durable proposal now passes the relaxed review threshold');
const parsed = parseMemoryProposalDecision(JSON.stringify({
  decision: 'propose', confidence: 0.93, durability: 'durable',
  name: '外链使用系统浏览器', description: '桌面端渲染回答链接时适用', type: 'convention', scope: 'project',
  body: '外部链接交给系统默认浏览器，工作台只保留可返回的兜底。', reason: '这是稳定的桌面交互约定',
}));
ok(parsed && parsed.scope === 'project' && parsed.type === 'convention', 'high-confidence durable proposal is normalized');

ok(memoryProposalSimilarity('外部链接使用系统默认浏览器', '系统默认浏览器打开外部链接') >= 0.72, 'semantic term overlap catches a close paraphrase');
ok(memoryProposalIsDuplicate(parsed, [{ name: '外链使用系统浏览器', description: '桌面端渲染回答链接时适用' }], { history: [] }) === true, 'existing registry duplicate suppresses the card');
ok(memoryProposalIsDuplicate(parsed, [], { history: [{ summary: '外链使用系统浏览器 桌面端渲染回答链接时适用' }] }) === true, 'previously decided semantic duplicate suppresses repeat cards');

const fs = require('fs');
const serverSource = fs.readFileSync(path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'src', '06d-memory-domain.js'), 'utf8');
const uiSource = fs.readFileSync(path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'js', 'chat-stream-runtime.js'), 'utf8');
const memoryUiSource = fs.readFileSync(path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'js', 'skills-memory.js'), 'utf8');
ok(/MEMORY_PROPOSAL_MIN_TURN_GAP\s*=\s*3/.test(serverSource), 'non-explicit suggestions have a three-turn cooldown');
ok(/latestAssistant\.engine\s*!==\s*'openai'/.test(serverSource) && /latestAssistant\.providerId/.test(serverSource), 'judge is pinned to the provider that produced the turn');
ok(/activeChildren\.has/.test(serverSource) && /reason: 'turn_active'/.test(serverSource), 'a new active turn suppresses stale proposal evaluation');
ok(/reason: latestSession \? 'conversation_advanced' : 'session_deleted'/.test(serverSource), 'a completed newer turn or deleted session also discards an in-flight candidate');
ok(!/turnState\.engine\s*===\s*'openai'/.test(uiSource) && /resultOk\s*===\s*true/.test(uiSource) && /suggestMemoryFromTurn/.test(uiSource), 'UI requests pending candidates after a clean turn from either engine');
ok(/proposal:null/.test(memoryUiSource) && /_isDraft:\s*true/.test(memoryUiSource), 'silent no-proposal path and edit-before-save path are both explicit');
// 58 号批 1 起「Responses 把调用方后插的 system/developer 规则折进 instructions」住在协议登记表(encodeMessages 的 foldSystem)。
// 断言运行时行为而不是变量名:记忆审稿人走的 providerRawCompletion 在 Responses 服务商上,严格审稿规则必须进 instructions。
(async () => {
  const realFetch = global.fetch;
  let sent = null;
  global.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'ok' }] }] }), { status: 200 });
  };
  const judge = [{ role: 'system', content: 'STRICT JUDGE RULE' }, { role: 'developer', content: 'DEV RULE' }, { role: 'user', content: 'q' }];
  let knownJudge = null, unknownJudge = null;
  try {
    await srv.providerRawCompletion({ id: 'resp-judge', apiStyle: 'responses', baseUrl: 'http://127.0.0.1:1', apiKey: 'k', model: 'm' }, judge);
    const firstJudge = sent;
    // 31 版:记忆审稿人(以及线程起名、起草)不再沿用主回合的推理档。用户给主回合配了 xhigh 时,修前每次审稿都深想一遍、
    // 常撞上 60 s 超时静默失败。远端端点(桩 fetch,不出网)上:已知模型取最低档 + aux 输出档,未知模型不发推理字段。
    await srv.providerRawCompletion({ id: 'ds-judge', apiStyle: 'responses', baseUrl: 'https://api.deepseek.com', apiKey: 'k', model: 'deepseek-v4-flash', reasoning: true, reasoningEffort: 'xhigh' }, judge);
    knownJudge = sent;
    await srv.providerRawCompletion({ id: 'vendor-judge', apiStyle: 'responses', baseUrl: 'https://vendor.example', apiKey: 'k', model: 'vendor-judge', reasoning: true, reasoningEffort: 'xhigh' }, judge);
    unknownJudge = sent;
    sent = firstJudge;
  } finally { global.fetch = realFetch; }
  ok(sent && typeof sent.instructions === 'string' && sent.instructions.includes('STRICT JUDGE RULE') && sent.instructions.includes('DEV RULE') && !('messages' in sent),
    'Responses auxiliary calls retain strict system/developer judge instructions');
  ok(knownJudge && knownJudge.reasoning && knownJudge.reasoning.effort === 'minimal' && knownJudge.max_output_tokens === 8192,
    'memory judge on a known model uses its lowest effort and the aux output tier, not the main-turn xhigh (got ' + JSON.stringify(knownJudge && { r: knownJudge.reasoning, m: knownJudge.max_output_tokens }) + ')');
  ok(unknownJudge && !('reasoning' in unknownJudge) && !('max_output_tokens' in unknownJudge),
    'memory judge on an unknown remote model omits the reasoning field instead of inheriting xhigh');
  console.log('\nMEMORY AUTO PROPOSAL E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exit(failures ? 1 : 0);
})();
