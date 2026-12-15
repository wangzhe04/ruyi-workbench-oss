'use strict';
require('./lib/self-isolate-home');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { startFakeProvider, toolCallFrames, textFrames } = require('./lib/fake-openai-provider');
const t = require('./lib/harness').createRunner('STEWARD THREAD RESOURCES');
const { ok } = t;

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-resources-'));
  const home = path.join(root, 'data'), cwd = path.join(root, 'project');
  const skill = 'invoice-check';
  const marker = 'THREAD_SKILL_CONTENT';
  const script = [];
  const fake = await startFakeProvider({
    handler(req) {
      if (req.tools.some(t => t.function.name === 'steward_thread_new')) {
        return script.shift() || textFrames(JSON.stringify({ say: 'OK', why: '', actions: [], acts: [] }));
      }
      const context = JSON.stringify(req.messages);
      if (context.includes('NODE_USE')) {
        const node = req.tools.some(t => t.function.name === 'send_to_agent') && !req.tools.some(t => t.function.name === 'orchestrate_agents');
        if (!node) return textFrames('Summarized.');
        if (!req.messages.some(m => m.role === 'tool')) return toolCallFrames('ledger__screenshot_full', {});
        if (!req.messages.some(m => m.role === 'tool' && JSON.stringify(m.content).includes(marker))) return toolCallFrames('skill_read', { id: skill });
        return textFrames('Node checked.');
      }
      if (context.includes('Ignore the assignment') && context.includes('继续补做')
          && !req.messages.some(m => m.role === 'tool')) return toolCallFrames('ledger__screenshot_full', {});
      if (context.includes('VERIFY_RESOURCE') && context.includes('交办核验') && !req.messages.some(m => m.role === 'tool')) {
        return toolCallFrames('ledger__screenshot_full', {});
      }
      if (context.includes('PROXY_RESOURCE') && !req.messages.some(m => m.role === 'tool')) {
        return toolCallFrames('tool_invoke_read', { name: 'ledger__screenshot_full', arguments: {} });
      }
      const first = !req.messages.some(m => m.role === 'tool');
      if (first && req.tools.some(t => t.function.name === 'skill_read')) return toolCallFrames('skill_read', { id: skill });
      return textFrames('Checked');
    },
  });
  let srv;
  try {
    fs.mkdirSync(home);
    const directory = path.join(cwd, '.ruyi', 'skills', skill);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'SKILL.md'), '---\nname: Invoice check\ndescription: Check a receipt\n---\n' + marker);
    const connector = { command: process.execPath, args: [path.join(__dirname, 'fake-mcp.js')],
      enabled: true, env: { SECRET: 'PRIVATE_CONNECTOR_VALUE' }, enabledTools: ['echo', 'screenshot_full'] };
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
      configSchema: 11, permissionMode: 'default', engineMode: 'interactive', toolLoadingMode: 'auto',
      workspaces: [{ path: cwd, read: true, write: true }], defaultWorkspace: cwd,
      residentSkills: [{ id: 'paged-1', source: 'project' }],
      stewardEnabledV1: true, stewardWorkspaceRoot: path.join(root, 'derived'), stewardPollMs: 120000,
      subagentMaxPerTurn: 4, agentWorkflowMaxNodes: 4, activeProvider: 'fake', model: 'model', autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false },
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'fake-key', model: 'model' }],
      externalMcpServers: [{ ...connector, id: 'ledger' }, { ...connector, id: 'other' }, { ...connector, id: 'off', enabled: false }],
      bridgeExternalToolsToProvider: true, enableMcpDropIn: false,
    }));
    process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
    srv = require('../ruyi-workbench/app/server.js');
    const session = { id: 'steward', kind: 'steward', providerHistory: [] };
    const call = (name, args, userPressed = false) => srv.toolCall(name, args, { session, userPressed, trigger: 'user' });
    const catalog = args => call('steward_skills', args);
    for (let i = 0; i < 45; i++) {
      const d = path.join(cwd, '.ruyi', 'skills', 'paged-' + i);
      fs.mkdirSync(d);
      fs.writeFileSync(path.join(d, 'SKILL.md'), '---\nname: Paged ' + i + '\ndescription: Pagination sample\n---\nOK');
    }
    const tail = await catalog({ cwd, offset: 40, q: 'paged-' });
    ok(tail.total === 45 && tail.skills.length === 5 && tail.nextOffset === null, 'Entries after the old 40-skill cap are accessible');
    const first = await catalog({ cwd, limit: 1 });
    const second = await catalog({ cwd, limit: 1, offset: first.nextOffset });
    ok(first.total > 1 && first.mcpTotal === 3 && first.nextOffset === 1 && first.skills[0].id !== second.skills[0].id
      && first.mcpServers[0].id !== second.mcpServers[0].id, 'Both catalogs paginate without a silent cutoff');
    const off = await catalog({ kind: 'mcp', q: 'off' });
    ok(off.mcpServers.some(s => s.id === 'off' && !s.available && s.unavailableReason === 'disabled'), 'Disabled connectors visible but not selectable');
    ok(!/PRIVATE_CONNECTOR_VALUE|SECRET|fake-mcp|THREAD_SKILL_CONTENT/.test(JSON.stringify(first)), 'No launch details, credentials or skill content in catalog');
    ok((await catalog({ cwd, q: 'receipt' })).skills.some(s => s.id === skill && s.source === 'project'), 'Search matches target workspace description');
    ok(!(await catalog({ forNewThread: true, q: skill })).total, 'A fresh workspace does not inherit default project skills');
    ok(!(await catalog({ cwd: root })).ok, 'Unknown workspace rejected');
    const ranked = await catalog({ cwd, task: 'Use ledger to check the invoice and receipt', limit: 1 });
    ok(ranked.skills[0].id === skill && ranked.recommendations.skills[0].id === skill
      && ranked.recommendations.mcpServers[0].id === 'ledger', 'Task matches are ranked before paging and include supporting terms');
    const absent = await catalog({ cwd, task: 'Use off or nonexistentxyz', kind: 'mcp' });
    ok(!absent.recommendations.mcpServers.length, 'No unavailable or unrelated recommendation');
    const args = { cwd, skills: [skill, skill], mcpServers: ['ledger', 'ledger'], brief: { userText: 'Check the invoice.' } };
    const open = (patch, pressed = false) => call('steward_thread_new', { ...args, ...patch }, pressed);
    const count = (await srv.listSessions()).length;
    ok((await open({ userPressed: true })).error === 'propose_required', 'Model cannot self-confirm skills');
    const button = srv.stewardNormalizeAct({ kind: 'tool', label: 'OK', tool: 'steward_thread_new', args });
    ok(button?.label !== 'OK' && button?.confirmItems.some(line => line.includes(skill)), 'Confirmation identifies selected skill');
    ok(!(await open({ skills: ['missing'] }, true)).ok && !(await open({ mcpServers: ['off'] }, true)).ok
      && !(await open({ mcpServers: null }, true)).ok, 'Unknown skills and disabled or malformed MCP selections rejected');
    ok((await srv.listSessions()).length === count && !fake.requests.length, 'Rejected requests do not create or launch threads');
    const waitThread = async result => {
      if (!result.ok) throw Error(JSON.stringify(result));
      const end = Date.now() + 15000;
      let loaded;
      do {
        loaded = await srv.loadSession(result.sessionId);
        if (loaded?.messages.some(m => m.role === 'assistant') && !srv.activeChildren.has(result.sessionId)) break;
        await delay(50);
      } while (Date.now() < end);
      return loaded;
    };
    // activeChildren 在保存回合尾声前就会清除，跨来源接续要等完整回合释放。
    const followTurn = async (sessionId, message) => {
      const end = Date.now() + 5000;
      for (;;) {
        try { return await srv.runSessionTurn({ sessionId, message, cwd, onEvent() {} }); }
        catch (e) {
          if (e.code !== 'SESSION_TURN_BUSY_ELSEWHERE' || e.turnSource !== 'steward' || Date.now() >= end) throw e;
          await delay(50);
        }
      }
    };
    const started = await open({}, true);
    const loaded = await waitThread(started);
    ok(loaded.skills.length === 1 && loaded.skills[0].source === 'project' && loaded.mcpServers.join() === 'ledger'
      && started.skills.join() === skill && started.mcpServers.join() === 'ledger', 'Receipt and saved session agree, IDs deduplicated and source pinned');
    ok(loaded.brief.supplement.includes(skill) && loaded.brief.supplement.includes('ledger') &&
      loaded.messages[0].content.startsWith(args.brief.userText), 'Commission names resources without rewriting user request');
    const req = fake.requests.find(r => r.tools?.some(t => t.function.name === 'skill_read'));
    const names = req?.tools.map(t => t.function.name) || [];
    ok(names.includes('ledger__echo') && !names.some(n => n.startsWith('other__')), 'First provider request offers only selected bridge in auto mode');
    ok(fake.requests.some(r => r.messages.some(m => m.role === 'tool' && JSON.stringify(m.content).includes(marker))), 'Selected skill really readable on first turn');
    const status = await call('steward_thread_status', { sessionId: loaded.id });
    const scoped = await catalog({ sessionId: loaded.id, task: 'invoice-check' });
    ok(status.skills?.includes(skill) && status.mcpServers?.join() === 'ledger'
      && scoped.skills[0]?.enabled && scoped.mcpServers.some(s => s.id === 'other' && s.unavailableReason === 'outside_thread_selection'),
      'Thread status and catalog reflect actual saved selections');
    const cached = await catalog({ sessionId: loaded.id, kind: 'mcp', q: 'echo' });
    ok(cached.mcpServers.some(s => s.id === 'ledger' && s.connected && s.tools.includes('echo'))
      && !/PRIVATE_CONNECTOR_VALUE|SECRET|fake-mcp/.test(JSON.stringify(cached)), 'Connected MCP search exposes tool names only');
    const ctx = { session: loaded };
    const invoke = name => srv.toolCall('tool_invoke_exec', { name, arguments: { message: 'hello' } }, ctx);
    ok((await invoke('other__echo')).code === 'unknown-tool' && (await invoke('ledger__echo')).ok !== false, 'Proxy enforces the same selection');
    const available = await catalog({ sessionId: loaded.id, q: 'echo', kind: 'mcp' });
    ok(available.mcpServers.some(s => s.id === 'ledger' && s.available) && available.mcpServers.some(s => s.id === 'other' && !s.available), 'Catalog searches cached tool names and reports current scope');
    const followStart = fake.requests.length;
    await followTurn(loaded.id, 'Follow up.');
    const follow = fake.requests.slice(followStart).find(r => r.tools?.length);
    ok(follow?.tools.some(t => t.function.name === 'ledger__echo') && !follow.tools.some(t => t.function.name.startsWith('other__')),
      'Next turn keeps selection even with restored schemas');
    const beforeSteps = fake.requests.length;
    await waitThread(await open({ steps: [{ task: 'READ_INVOICE' }, { task: 'REVIEW_INVOICE' }] }, true));
    const nodeCalls = fake.requests.slice(beforeSteps).filter(r => r.tools?.some(t => t.function.name === 'send_to_agent')
      && !r.tools.some(t => t.function.name === 'orchestrate_agents'));
    ok(nodeCalls.length >= 2 && nodeCalls.every(r => r.tools.some(t => t.function.name === 'skill_read')
      && r.tools.some(t => t.function.name === 'ledger__screenshot_full') && !r.tools.some(t => t.function.name.startsWith('other__'))),
      'Ordered steps inherit approved skills and selected bridge within read tier');
    const ordered = await waitThread(await open({ brief: { userText: 'NODE_USE' }, requiredMcpServers: ['ledger'], requiredSkills: [skill],
      steps: [{ task: 'NODE_USE' }, { task: 'Summarize findings' }] }, true));
    ok(ordered.resourceUsage?.skills.includes(skill) && ordered.resourceUsage.mcpServers.includes('ledger')
      && !ordered.messages.at(-1).content.includes('交办未完成'), 'Ordered task credits real child actions without requiring duplicate coordinator calls');
    const none = await waitThread(await open({ skills: [], mcpServers: [] }));
    ok(!(await srv.toolCall('mcp_list', {}, { session: none })).servers.length, 'Explicit empty selection disables bridges');
    const plain = await waitThread(await call('steward_thread_new', { cwd, brief: { userText: 'Say hello' } }));
    ok(!Object.hasOwn(plain, 'mcpServers') && (await srv.toolCall('mcp_list', {}, { session: plain })).servers.length === 2, 'Unspecified scope retains defaults in a separate thread');
    const quickArgs = { question: 'Check A<B for this invoice.', cwd, skills: [skill], mcpServers: ['ledger'] };
    const quickStart = fake.requests.length;
    ok((await call('steward_quick_ask', quickArgs)).error === 'propose_required', 'Quick asks also require skill confirmation');
    const quick = await waitThread(await call('steward_quick_ask', quickArgs, true));
    const quickTools = fake.requests.slice(quickStart).find(r => r.tools?.length)?.tools.map(t => t.function.name) || [];
    ok(quick.messages[0].content === quickArgs.question && quickTools.includes('skill_read') && quickTools.includes('ledger__echo')
      && !quickTools.includes('other__echo'), 'Quick ask preserves the original question and resource scope');
    const tool = 'steward_thread_new';
    const reply = actions => textFrames(JSON.stringify({ say: 'OK', why: 'request', actions, acts: [] }));
    script.push(toolCallFrames(tool, args, 'confirm_skill'), reply([]));
    const proposal = await srv.runStewardTurn({ trigger: 'user', message: 'Confirm the invoice task' });
    ok(proposal.acts?.length === 1 && proposal.acts[0].confirmItems.some(line => line.includes(skill))
      && proposal.acts[0].args.mcpServers.includes('ledger'), 'Direct call preserves skill confirmation when the model omits the button');
    const automatic = { cwd, brief: { userText: 'Check the invoice and receipt' } };
    script.push(toolCallFrames(tool, automatic, 'autopick'), reply([]));
    const autoStart = fake.requests.length;
    const proposed = await srv.runStewardTurn({ trigger: 'user', message: automatic.brief.userText });
    const prompt = JSON.stringify(fake.requests[autoStart].messages);
    ok(prompt.includes(skill) && prompt.includes('requiredMcpServers'), 'Steward receives proactive candidates and required-use instructions before calling tools');
    ok(proposed.acts?.[0]?.args?.skills?.includes(skill) && proposed.acts[0].confirmItems.some(line => line.includes(skill)),
      'Strong task match fills in the skill proposal even if the model forgot to select it');
    const applied = await waitThread(await call(tool, proposed.acts[0].args, true));
    ok(applied.resourceUsage.skills.includes(skill) && !applied.resourceUsage.requiredSkills.length, 'Automatic choice remains optional after confirmation');
    const explicit = { cwd, brief: { userText: '使用 invoice-check 技能核对凭据' } };
    const approval = await call(tool, explicit);
    ok(approval.resourceArgs?.requiredSkills?.includes(skill), 'Explicit name in user text is mandatory even when omitted from arguments');
    const read = await waitThread(await call(tool, { ...explicit, ...approval.resourceArgs }, true));
    ok(read.resourceUsage.requiredSkills[0] === skill && read.resourceUsage.skills[0] === skill, 'Required skill has a real successful read');
    const proposalDetails = srv.stewardNormalizeAct({ kind: 'tool', tool, args: { ...explicit, requiredSkills: [skill],
      requiredMcpServers: ['ledger'], mcpServers: ['ledger', 'other'] } });
    ok(proposalDetails.confirmItems.includes('必用技能 · ' + skill) && proposalDetails.confirmItems.includes('必用 MCP · ledger')
      && proposalDetails.confirmItems.includes('允许使用的 MCP · other'), 'Approval distinguishes required resources from optional scope');
    const selected = await waitThread(await call(tool, { cwd, brief: { userText: '整理 ledger 数据。' } }));
    ok(selected.brief.preferredMcpServers?.[0] === 'ledger' && !selected.resourceUsage.requiredMcpServers.length
      && !Object.hasOwn(selected, 'mcpServers'), 'Suggested MCP is prioritized without narrowing the thread or forcing a call');
    const noSkill = await waitThread(await call(tool, { cwd, skills: [skill], brief: { userText: '不要使用 invoice-check 技能' } }));
    ok(!noSkill.skills?.length && !noSkill.brief.requiredSkills?.length, 'A recommendation cannot reintroduce an excluded skill');
    const startMissing = (await srv.listSessions()).length;
    const skillConflict = await call(tool, { cwd, requiredSkills: [skill], brief: { userText: '不要用任何技能' } });
    ok(skillConflict.reason === 'skill_scope_conflict', 'A conflicting mandatory skill is rejected before creating a thread');
    const residentConflict = await call(tool, { cwd, brief: { userText: '不要使用 paged-1 技能' } });
    ok(residentConflict.reason === 'skill_scope_conflict' && residentConflict.skill === 'paged-1', 'A resident skill cannot silently bypass a prohibition');
    const conflict = await call(tool, { cwd, mcpServers: [], requiredMcpServers: ['ledger'], brief: { userText: 'Scope conflict' } });
    const missing = await call(tool, { cwd, requiredSkills: ['not-installed'], brief: { userText: 'Missing skill' } });
    const disabled = await call(tool, { cwd, brief: { userText: '调用 off MCP 做这件事' } });
    const notFound = await call(tool, { cwd, brief: { userText: '用 missing-tool MCP 查询' } });
    ok(notFound.reason === 'mcp_unavailable' && conflict.reason === 'mcp_scope_conflict' && !missing.ok && !disabled.ok && (await srv.listSessions()).length === startMissing,
      'Conflicting or unavailable requirements do not create a thread');
    const requiredStart = fake.requests.length;
    const used = await waitThread(await call(tool, { cwd, brief: { userText: '使用 ledger MCP 核验 VERIFY_RESOURCE' } }));
    const reported = await call('steward_thread_status', { sessionId: used.id });
    ok(used.resourceUsage?.requiredMcpServers.includes('ledger') && reported.resourceUsage?.mcpServers.includes('ledger')
      && fake.requests.slice(requiredStart).some(r => JSON.stringify(r.messages).includes('交办核验')), 'Missing required MCP call is corrected once and verified from the actual bridge');
    const proxied = await waitThread(await call('steward_quick_ask', { cwd, question: 'PROXY_RESOURCE', requiredMcpServers: ['ledger'] }));
    ok(proxied.resourceUsage?.mcpServers.includes('ledger'), 'Successful tool proxy use satisfies quick ask requirement');
    const ignored = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'Ignore the assignment' } }));
    ok(!ignored.resourceUsage?.mcpServers.length && ignored.messages.at(-1).content.includes('交办未完成')
      && ignored.providerHistory.filter(m => m.role === 'user' && String(m.content).includes('交办核验')).length === 1, 'Unverified assignment fails after one reminder even if model claims success');
    await followTurn(ignored.id, 'What happened?');
    const followup = await srv.loadSession(ignored.id);
    ok(followup.resourceUsage.turnSeq === 1 && !followup.messages.at(-1).content.includes('交办未完成'), 'An ordinary question does not reissue the original task');
    await followTurn(ignored.id, '继续');
    ok((await srv.loadSession(ignored.id)).resourceUsage.turnSeq === 1, 'Continuing another topic does not revive an old obligation');
    await followTurn(ignored.id, '继续补做');
    const recovered = await srv.loadSession(ignored.id);
    ok(recovered.resourceUsage.turnSeq === 4 && recovered.resourceUsage.mcpServers.includes('ledger')
      && !recovered.messages.at(-1).content.includes('交办未完成'), 'An explicit retry updates the original missing resource receipt ' + JSON.stringify(recovered.resourceUsage));
    const negative = await waitThread(await call(tool, { cwd, brief: { userText: '不要调用 ledger MCP' } }));
    ok(!negative.brief.requiredMcpServers && !negative.brief.preferredMcpServers, 'Negated names never become suggestions or requirements');
    ok(negative.mcpServers.join() === 'other', 'A named exclusion actually removes the server');
    const noBridge = await waitThread(await call(tool, { cwd, brief: { userText: '这条线程不用任何 MCP' }, mcpServers: ['other'] }));
    ok(noBridge.mcpServers.length === 0, 'No MCP takes precedence over a model recommendation');
    for (const text of ['不能用 ledger MCP', '不得再使用 ledger', '不想用 ledger', 'must not use ledger MCP', '请勿调用 ledger MCP', '不要使用 ledger MCP 检查是否已入账', '不可以调用 ledger', '禁止使用 ledger 或 other MCP', '不要使用任何 MCP 或网络工具', 'Do not use any MCP.']) {
      const rejected = await call(tool, { cwd, brief: { userText: text }, requiredMcpServers: ['ledger'] });
      ok(rejected.reason === 'mcp_scope_conflict', 'A negative instruction cannot become a requirement: ' + text);
    }
    const conflicting = await call(tool, { cwd, brief: { userText: '不要用 ledger MCP' }, requiredMcpServers: ['ledger'] });
    ok(conflicting.reason === 'mcp_scope_conflict', 'A model cannot require a connector the user excluded');
    const only = await waitThread(await call(tool, { cwd, brief: { userText: '只用 ledger MCP 查询是否已入账不要改数据 VERIFY_RESOURCE' }, mcpServers: ['ledger','other'] }));
    ok(only.mcpServers.join() === 'ledger' && only.resourceUsage?.requiredMcpServers.join() === 'ledger'
      && only.resourceUsage.mcpServers.includes('ledger'), 'Only restricts offered servers and unrelated negation preserves the required server');
    const either = await waitThread(await call(tool, { cwd, brief: { userText: '用 ledger MCP 或 other MCP 都行' } }));
    ok(!either.brief.requiredMcpServers?.length, 'Alternatives do not create mandatory calls');
    const both = await call(tool, { cwd, brief: { userText: '使用 ledger MCP 和 other MCP' }, mcpServers: ['ledger'] });
    ok(both.reason === 'mcp_scope_conflict', 'Every named connector in a conjunction is checked');
    const once = { title: 'Only once', cwd, brief: { userText: 'Single assignment' }, mcpServers: ['ledger'] };
    script.push(toolCallFrames(tool, once, 'once'), toolCallFrames(tool, once, 'twice'), reply([{ tool, args: once }, { tool, args: once }]));
    const dispatch = await srv.runStewardTurn({ trigger: 'user', message: 'Single assignment' });
    const created = (await srv.listSessions()).filter(s => s.title === once.title);
    ok(dispatch.ok && created.length === 1 && !script.length, 'Repeated tool and action requests create a single thread');
    ok(dispatch.actions?.filter(a => a.tool === tool && a.result.sessionId === created[0]?.id).length === 1, 'One navigable receipt survives direct plus structured calls');
    for (const thread of created) await waitThread({ ok: true, sessionId: thread.id });
  } catch (e) { t.fail(e.stack); }
  finally {
    srv?.killAllMcpClients();
    await fake.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
})().catch(e => t.fail(e.stack)).finally(() => t.done({ exit: true }));
