// Static/unit regression: one-shot Agent team UI + dual-engine policy injection + adaptive budgets.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const server = require(path.join(WB, 'app', 'server.js'));
const read = p => fs.readFileSync(path.join(WB, p), 'utf8');

const ordinary = server.resolveToolIterationBudget(100, '请读取这个文件并告诉我标题');
const policy = server.TOOL_ITERATION_BUDGETS;
assert.deepStrictEqual([policy.standard, policy.long, policy.extension], [100, 200, 50]);
assert.equal(ordinary.extension, policy.extension);
for (const language of ['zh-CN', 'en-US']) {
  const hint = JSON.parse(read('app/public/locales/' + language + '.json'))['settings.advanced.maxToolIterations.hint'];
  for (const value of [policy.standard, policy.long, policy.extension]) assert.ok(hint.includes(String(value)), language + ' settings must reflect the exported iteration policy');
  assert.ok(!hint.includes('300'), language + ' settings must not promise a fixed 300-round ceiling');
}
assert.deepStrictEqual(
  { initial: ordinary.initial, hardLimit: ordinary.hardLimit, mode: ordinary.mode, longTask: ordinary.longTask },
  { initial: 100, hardLimit: Number.MAX_SAFE_INTEGER, mode: 'standard', longTask: false },
);

const longSingle = server.resolveToolIterationBudget(100, '请全面实现这次迁移，然后测试、打包、重启并提交推送');
assert.strictEqual(longSingle.initial, 200);
assert.strictEqual(longSingle.mode, 'long');
assert.strictEqual(longSingle.agentTeam, false, 'long task must not require Agent team mode');

const teamSimple = server.resolveToolIterationBudget(100, '比较这两个实现', { agentTeam: true });
assert.strictEqual(teamSimple.initial, 200);
assert.strictEqual(teamSimple.mode, 'agent-team');
assert.strictEqual(teamSimple.longTask, false, 'Agent team must remain independent from long-task classification');
assert.strictEqual(server.resolveToolIterationBudget(999, 'hello').base, 200, 'configured base clamps at 200');
assert.strictEqual(server.resolveToolIterationBudget(20, 'continue', { driverAuto: true }).initial, 200, 'mission driver starts long');

assert.strictEqual(server.shouldExtendToolIterationBudget({ currentLimit: 100, hardLimit: 300, iter: 100, lastProgressIter: 99, progressEvents: 4, progressAtLastExtension: 0 }), true);
assert.strictEqual(server.shouldExtendToolIterationBudget({ currentLimit: 100, hardLimit: 300, iter: 100, lastProgressIter: 80, progressEvents: 4, progressAtLastExtension: 0 }), false, 'stale progress must not extend');
assert.strictEqual(server.shouldExtendToolIterationBudget({ currentLimit: 150, hardLimit: 300, iter: 150, lastProgressIter: 149, progressEvents: 6, progressAtLastExtension: 4 }), false, 'less than three new progress events must not extend');
assert.strictEqual(server.shouldExtendToolIterationBudget({ currentLimit: 300, hardLimit: 300, iter: 300, lastProgressIter: 299, progressEvents: 99, progressAtLastExtension: 0 }), false, 'hard cap never extends');

const hint = server.buildAgentTeamHint();
assert.match(hint, /MUST call orchestrate_agents at least once/);
assert.match(hint, /not the single-agent shorthand/); // 代理模式 v2:spawn_agent 已并入 orchestrate_agents
assert.match(hint, /matching preset workflowId/);
assert.match(hint, /at least two execution nodes/);
assert.match(hint, /parallel with separate file: resources/);
assert.match(hint, /dependsOn.*re-read and preserve peer changes/);
assert.match(hint, /partial\/failed/);
assert.match(hint, /pinned by a preset workflow node or configured Agent role/);
assert.match(hint, /never use that concern to skip the required orchestrate_agents call/);
assert.ok(server.appendTurnPolicies('base', server.defaultConfig(), true).includes('<agent-team-mode>'));
assert.ok(!server.appendTurnPolicies('base', server.defaultConfig(), false).includes('<agent-team-mode>'));
assert.ok(server.appendTurnPolicies('base', server.defaultConfig(), false, 0, true).includes('<ruyi-claude-native-agent-lifecycle>'));
assert.ok(!server.appendTurnPolicies('base', server.defaultConfig(), false).includes('<ruyi-claude-native-agent-lifecycle>'), 'provider policy must not inherit Claude CLI lifecycle instructions');

const html = read('app/public/index.html');
const css = require('./read-frontend-css.js').readFrontendCss();
const app = [
  read('app/public/app.js'),
  read('app/public/js/chat-stream-runtime.js'),
].join('\n');
const source = read('app/server.js');
assert.ok(html.includes('id="agentTeamBtn"'));
assert.ok(css.includes('.agent-team-btn[aria-pressed="true"]'));
assert.ok(app.includes('let agentTeamTurnEnabled = false'));
assert.ok(app.includes('const composerDraft = overrideText == null ?'), 'ordinary composer sends retain their draft provenance');
assert.ok(app.includes('const agentTeam = composerDraft != null && agentTeamTurnEnabled && agentTeamAvailable()'), 'only ordinary composer sends consume the team preference, including steer fallback');
assert.ok(app.includes('agentTeamTurnEnabled = false;'), 'sending consumes one-shot preference');
assert.match(app, /attachments:\s*sentAttachments,\s*agentTeam,/);
assert.ok(source.includes('appendTurnPolicies(appendSys, config, agentTeam, appendLimit, true, promptTaskContext)'), 'Claude CLI receives Agent team + native lifecycle + task-routed policy (cmd8191: limit 由整行预算动态给出, ≤8000)');
assert.ok(source.includes('appendTurnPolicies(volatileExtras, promptConfig(), agentTeam, 0, false, promptTaskContext)'), 'OpenAI-compatible engine places Agent team and task-routed policy in the volatile user prefix');
assert.strictEqual((source.match(/reg\.onEvent = evt => \{ reg\.lastEventAt = Date\.now\(\); onEvent\(evt\); \};/g) || []).length, 2, 'Claude and OpenAI active-turn registries both count external workflow events as activity');
assert.ok(source.includes("type: 'tool_budget', state: 'extended'"));

const cfg = server.normalizeConfig({ ...server.defaultConfig(), openaiMaxToolIterations: 999 }).config;
assert.strictEqual(cfg.openaiMaxToolIterations, 200);
const role = server.normalizeAgentRole({ id: 'budget-test', label: 'Budget test', budgets: { openai: 999, claude: 999 } });
assert.strictEqual(role.budgets.openai, 300);
assert.strictEqual(role.budgets.claude, 300);
assert.ok(server.BUILTIN_AGENT_ROLES.some(r => r.id === 'coder' && r.toolTier === 'exec'), 'Coder is available as a built-in dual-engine role');

console.log('PASS Agent team one-shot UI, aggressive dual-engine policy, and adaptive 100/200/300 budgets');
