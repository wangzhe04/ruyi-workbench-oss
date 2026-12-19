'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
const fs = require('fs');
const os = require('os');
const path = require('path');
const HOME = path.join(os.tmpdir(), `ruyi-agent-workflows-${process.pid}`);
const PROJECT = path.join(HOME, 'project');
process.env.RUYI_HOME = HOME;
const server = require('../ruyi-workbench/app/server.js');
let failures = 0;
const ok = (value, label) => { if (value) console.log('PASS ' + label); else { failures++; console.error('FAIL ' + label); } };

(async () => {
  fs.mkdirSync(PROJECT, { recursive: true });
  try {
    const initial = await server.getAgentWorkflows(PROJECT);
    const readers = Array.from({ length: 255 }, (_, i) => ({ id: 'read' + i, task: 'inspect' }));
    const merge = { id: 'merge', task: 'review', context: 'x'.repeat(5100) + 'END', dependsOn: readers.map(r => r.id) };
    const wide = { id: 'wide', title: 'Fan in', nodes: [...readers, merge] };
    await server.saveAgentWorkflow('personal', PROJECT, wide);
    const saved = (await server.getAgentWorkflows(PROJECT)).find(w => w.id === 'wide').nodes.at(-1);
    ok(saved.dependsOn.join() === merge.dependsOn.join() && saved.context === merge.context, 'saved workflow keeps all 255 input edges and the full node context');
    const oversized = Array.from({ length: 257 }, (_, i) => ({ id: 'step' + i, task: 'read' }));
    ok(!await server.saveAgentWorkflow('personal', PROJECT, { ...wide, nodes: oversized }), 'a 257-node template cannot silently replace a saved workflow with its first 256 nodes');
    await server.deleteAgentWorkflow('personal', PROJECT, wide.id);
    ok(initial.some(x => x.id === 'debate-and-judge') && initial.some(x => x.id === 'implement-review-fix-test'), 'built-in debate and implementation templates are available');
    const codeFlow = initial.find(x => x.id === 'implement-review-fix-test');
    ok(codeFlow && codeFlow.nodes.filter(n => n.role === 'coder').length === 2, 'implementation and conditional fix stages use the specialized Coder role');
    const debugFlow = initial.find(x => x.id === 'debug-root-cause');
    ok(debugFlow && debugFlow.nodes.some(n => n.id === 'fix' && n.role === 'coder'), 'root-cause workflow delegates the confirmed fix to Coder');
    const builtInJudge = initial.find(x => x.id === 'debate-and-judge').nodes.find(x => x.id === 'judge');
    ok(builtInJudge.maxIters === undefined, 'built-in workflow nodes inherit role budgets instead of pinning the old maxIters=6 default');
    const builtInNodes = initial.filter(x => x.source === 'builtin').flatMap(x => x.nodes);
    const hasEvidenceRefsSchema = n => n.outputSchema && n.outputSchema.properties && n.outputSchema.properties.findings && n.outputSchema.properties.findings.items.properties && n.outputSchema.properties.findings.items.properties.evidenceRefs;
    // C3: 只有高风险裁决门(requireEvidence)显式声明 verdict/findings/evidenceRefs 结构化契约;
    // 非门源节点(pro/con/implement/draft/research…)保持自由文本输出 —— 给它们强制 required verdict schema
    // 会让真实模型的自由分析产出 schema_failed(已实证)。
    ok(builtInNodes.filter(n => n.gate && n.gate.requireEvidence).every(hasEvidenceRefsSchema), 'every high-risk evidence gate declares findings[].evidenceRefs output contract');
    ok(builtInNodes.filter(n => !(n.gate && n.gate.requireEvidence)).every(n => !n.outputSchema), 'non-gate source nodes stay free-text without a forced verdict schema');
    // 2026-10:产出发现的 reviewer / verifier 节点显式 gate:false —— 修前 normalizeAgentGate 给它们自动补 review/verify 门,
    // 审计一发现缺陷就判 rejected、运行汇总报「质量门未通过」。
    const auditFlow = initial.find(x => x.id === 'codebase-audit');
    ok(['audit_correctness', 'audit_security', 'audit_quality'].every(id => auditFlow.nodes.find(n => n.id === id).gate === false), 'codebase-audit finding nodes carry no implicit review gate');
    ok(debugFlow.nodes.find(n => n.id === 'reproduce').gate === false, 'debug-root-cause reproduce node carries no implicit verify gate');
    ok(auditFlow.nodes.find(n => n.id === 'verify').gate && auditFlow.nodes.find(n => n.id === 'verify').gate.mode === 'cross_review', 'the downstream verify node still gates the audit');
    // 2026-10:node.context / replan / reportedDependsOn 在规范化里不再被丢(启动路径与工具 schema 都认)。
    const kept = server.normalizeAgentWorkflow({ id: 'keep-fields', title: 'K', nodes: [
      { id: 'a', task: 'A' }, { id: 'b', task: 'B', dependsOn: ['a'], context: '  只给 b 的资料  ', replan: true, reportedDependsOn: ['a', 'a', ''] }] });
    const kb = kept && kept.nodes.find(n => n.id === 'b');
    ok(kb && kb.context === '只给 b 的资料' && kb.replan === true && JSON.stringify(kb.reportedDependsOn) === '["a"]', 'context / replan / reportedDependsOn survive normalization');
    ok(kept && !('context' in kept.nodes[0]) && !('replan' in kept.nodes[0]) && !('reportedDependsOn' in kept.nodes[0]), 'nodes without them keep the old shape');
    // 2026-10:Synthesizer 跑在只做计划档,提示词不再说「需要落盘时按节点工具面执行」(那做不到)。
    const synth = (await server.getAgentRoleLibrary(PROJECT, {})).find(r => r.id === 'synthesizer');
    ok(synth && synth.permissionMode === 'plan' && !/按节点指派的工具面/.test(synth.prompt) && /不改文件/.test(synth.prompt), 'synthesizer prompt matches its plan-mode permissions');
    const highRiskIds = new Set(['judge', 'review', 'decide', 'verify', 'factcheck', 'test']);
    const highRiskNodes = builtInNodes.filter(n => n.gate && n.gate.requireEvidence);
    ok(highRiskNodes.length === 9 && highRiskNodes.every(n => highRiskIds.has(n.id) && n.dependsOn.length > 0), 'only nine upstream-dependent reviewer/verifier nodes enable the evidence-blocking gate');
    ok(codeFlow.nodes.find(n => n.id === 'review').gate.requireEvidence === true && codeFlow.nodes.find(n => n.id === 'review').outputSchema.properties.verdict, 'conditional review preserves verdict while requiring machine-verifiable evidence');
    ok(codeFlow.nodes.find(n => n.id === 'fix').condition.path === 'verdict' && codeFlow.nodes.find(n => n.id === 'fix').condition.value === 'fail', 'conditional fix still branches on review.verdict=fail');
    const personal = await server.saveAgentWorkflow('personal', PROJECT, { id: 'shared-flow', title: 'Personal flow', nodes: [{ id: 'one', task: 'personal', position: { x: 12, y: 34 } }] });
    ok(personal && personal.source === 'personal' && personal.nodes[0].position.x === 12, 'personal workflow and graph position are persisted');
    const migrated = await server.saveAgentWorkflow('personal', PROJECT, { id: 'legacy-budget-flow', title: 'Legacy budget flow', nodes: [{ id: 'review', task: 'legacy default', role: 'reviewer', maxIters: 6 }] });
    ok(migrated.nodes[0].maxIters === undefined, 'legacy saved maxIters=6 is treated as an inherited default');
    const capped = await server.saveAgentWorkflow('personal', PROJECT, { id: 'capped-budget-flow', title: 'Capped budget flow', nodes: [{ id: 'worker', task: 'explicit large budget', role: 'worker', maxIters: 350 }] });
    ok(capped.nodes[0].maxIters === 350, 'explicit workflow limit above 300 matches a direct request');
    const fixed = await server.saveAgentWorkflow('personal', PROJECT, { id: 'fixed-budget-flow', title: 'Fixed budget flow', nodes: [{ id: 'review', task: 'user limit', role: 'reviewer', maxIters: 6, fixedMaxIters: true }] });
    ok(fixed.nodes[0].maxIters === 6 && fixed.nodes[0].fixedMaxIters, 'a newly specified six-round cap survives legacy migration');
    await server.deleteAgentWorkflow('personal', PROJECT, 'legacy-budget-flow');
    await server.deleteAgentWorkflow('personal', PROJECT, 'fixed-budget-flow');
    await server.deleteAgentWorkflow('personal', PROJECT, 'capped-budget-flow');
    const project = await server.saveAgentWorkflow('project', PROJECT, { id: 'shared-flow', title: 'Project flow', nodes: [{ id: 'one', task: 'project' }, { id: 'two', task: 'conditional', dependsOn: ['one'], condition: { node: 'one', path: 'verdict', operator: 'equals', value: 'pass' }, loop: { maxIterations: 4, noProgressLimit: 2 } }] });
    const merged = await server.getAgentWorkflows(PROJECT); const shared = merged.find(x => x.id === 'shared-flow');
    ok(project && shared.source === 'project' && shared.title === 'Project flow', 'project workflow overrides a personal workflow with the same id');
    ok(shared.nodes[1].condition.operator === 'equals' && shared.nodes[1].loop.maxIterations === 4, 'conditions and loop policy survive normalization and storage');
    ok(shared.nodes.every(n => !n.outputSchema && !n.gate), 'legacy personal/project workflows remain compatible without evidence output contracts');
    ok(server.evaluateWorkflowCondition(shared.nodes[1].condition, [{ id: 'one', structuredResult: { verdict: 'pass' } }], shared.nodes[1]), 'stored condition evaluates against structured predecessor output');
    await server.deleteAgentWorkflow('project', PROJECT, 'shared-flow');
    const fallback = (await server.getAgentWorkflows(PROJECT)).find(x => x.id === 'shared-flow');
    ok(fallback && fallback.source === 'personal', 'deleting project override reveals the personal workflow');
    await server.deleteAgentWorkflow('personal', PROJECT, 'shared-flow');
    ok(!(await server.getAgentWorkflows(PROJECT)).some(x => x.id === 'shared-flow'), 'personal workflow can be deleted without affecting built-ins');
  } finally { fs.rmSync(HOME, { recursive: true, force: true }); }
  console.log('\nAGENT WORKFLOW TEMPLATES E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exitCode = failures ? 1 : 0;
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
