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
  let releaseWakeNode;
  const wakeNodeGate = new Promise(resolve => { releaseWakeNode = resolve; });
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
      // 一个「给了就会调」的模型：用户禁止过的 MCP 只要还在工具表里，它就会去调。
      if (context.includes('PROHIBITED_RESOURCE') && !req.messages.some(m => m.role === 'tool')
          && req.tools.some(t => t.function.name === 'ledger__echo')) return toolCallFrames('ledger__echo', { message: 'should not run' });
      // 派发在启动前就被拒(startedCount:0):没有子代理跑过，不能说成「交给子代理、未核验」。
      if (context.includes('DISPATCH_REFUSED')) {
        if (!req.messages.some(m => m.role === 'tool') && req.tools.some(t => t.function.name === 'orchestrate_agents')) {
          return toolCallFrames('orchestrate_agents', { task: 'summarize the ledger', poolPolicy: 'bogus' });
        }
        return textFrames('Refused.');
      }
      // 子代理起跑了但失败(run 判 failed、信封 ok:false):节点可能已经调过东西，仍算「交给子代理」，不催协调者重调。
      if (context.includes('DISPATCH_FAILNODE')) {
        const node = req.tools.some(t => t.function.name === 'send_to_agent') && !req.tools.some(t => t.function.name === 'orchestrate_agents');
        if (node) return { status: 400, json: { error: { message: 'node boom', type: 'invalid_request_error' } } };
        if (!req.messages.some(m => m.role === 'tool') && req.tools.some(t => t.function.name === 'orchestrate_agents')) {
          return toolCallFrames('orchestrate_agents', { task: 'DISPATCH_FAILNODE summarize the ledger' });
        }
        return textFrames('Node failed.');
      }
      // 后台派发 + 产品默认开着的自动唤醒:子代理的结果由唤醒回合收走;之后用户说「继续补做」,协调者直接作答、不再收件 ——
      // 那一回合既没派发也没收件,仍不能催它把子代理可能做过的调用重做一遍。节点等第一回合收尾才交卷,
      // 信封只能经唤醒回合送达,不会被第一回合的迭代边界顺手收走。
      if (context.includes('DISPATCH_WAKE')) {
        const node = req.tools.some(t => t.function.name === 'send_to_agent') && !req.tools.some(t => t.function.name === 'orchestrate_agents');
        if (node) return wakeNodeGate.then(() => textFrames('Node finished.'));
        if (!req.messages.some(m => m.role === 'tool') && req.tools.some(t => t.function.name === 'orchestrate_agents')) {
          return toolCallFrames('orchestrate_agents', { task: 'DISPATCH_WAKENODE summarize the ledger', background: true });
        }
        return textFrames('Wake handled.');
      }
      // 后台派发:第一回合起一个 background 子代理;「继续补做」的续办回合里协调者只去收结果(wait_agents),
      // 收到的是子代理做的活 —— 不能因为本回合没有派发动作就催协调者自己再调一遍。
      if (context.includes('DISPATCH_BG')) {
        const node = req.tools.some(t => t.function.name === 'send_to_agent') && !req.tools.some(t => t.function.name === 'orchestrate_agents');
        if (node) return textFrames('Node finished.');
        const fresh = req.messages.slice(req.messages.findLastIndex(m => m.role === 'assistant') + 1);
        if (fresh.some(m => m.role === 'tool')) return textFrames('Background handled.');
        if (!req.messages.some(m => m.role === 'tool') && req.tools.some(t => t.function.name === 'orchestrate_agents')) {
          return toolCallFrames('orchestrate_agents', { task: 'DISPATCH_BGNODE summarize the ledger', background: true });
        }
        const runId = context.match(/\b(run_[0-9a-f]{16})\b/)?.[1];
        if (runId && JSON.stringify(fresh).includes('继续补做')) return toolCallFrames('wait_agents', { runIds: [runId], timeoutMs: 10000 });
        return textFrames('Background handled.');
      }
      // 协调者把活整个交给子代理，子代理没走桥接(相当于 Claude CLI 节点:直接调用不进使用记录)。
      if (context.includes('DISPATCH_ONLY') || context.includes('DISPATCH_NODE')) {
        const node = req.tools.some(t => t.function.name === 'send_to_agent') && !req.tools.some(t => t.function.name === 'orchestrate_agents');
        if (node) return textFrames('Node finished.');
        if (!req.messages.some(m => m.role === 'tool') && req.tools.some(t => t.function.name === 'orchestrate_agents')) {
          return toolCallFrames('orchestrate_agents', { task: 'DISPATCH_NODE summarize the ledger' });
        }
        return textFrames('Delegated.');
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
      subagentMaxPerTurn: 4, agentWorkflowMaxNodes: 4, agentAutoWake: false, activeProvider: 'fake', model: 'model', autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false },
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
          if (e.code !== 'SESSION_TURN_BUSY_ELSEWHERE' || !['steward', 'agent_wake'].includes(e.turnSource) || Date.now() >= end) throw e;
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
      && r.messages.some(m => /- MCP ledger: screenshot_full/.test(String(m.content))) && !r.messages.some(m => /MCP other:/.test(String(m.content)))
      && !r.tools.some(t => t.function.name.startsWith('other__'))),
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
    // 修前这里是「使用 invoice-check 技能核对凭据」也推成必用 —— 那正是被禁止的「裸动词 → 义务」。现在只有义务标记才推必用;
    // 裸动词点名不设硬要求(选不选用交给模型与候选排序)。
    const bare = await waitThread(await call(tool, { cwd, brief: { userText: '使用 invoice-check 技能核对凭据' } }));
    ok(!bare.brief.requiredSkills?.length && !bare.resourceUsage?.requiredSkills?.length && !bare.messages.at(-1).content.includes('交办未完成'),
      'A bare verb naming a skill adds no obligation');
    const explicit = { cwd, brief: { userText: '必须使用 invoice-check 技能核对凭据' } };
    const approval = await call(tool, explicit);
    ok(approval.resourceArgs?.requiredSkills?.includes(skill), 'Explicit obligation in user text is mandatory even when omitted from arguments');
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
    // 修前这两句是裸动词(「调用 off MCP」「用 missing-tool MCP」),靠「裸动词 → 必用」才走到不可用检查;现在须写明义务。
    const disabled = await call(tool, { cwd, brief: { userText: '必须调用 off MCP 做这件事' } });
    const notFound = await call(tool, { cwd, brief: { userText: '必须用 missing-tool MCP 查询' } });
    ok(notFound.reason === 'mcp_unavailable' && conflict.reason === 'mcp_scope_conflict' && !missing.ok && !disabled.ok && (await srv.listSessions()).length === startMissing,
      'Conflicting or unavailable requirements do not create a thread');
    const requiredStart = fake.requests.length;
    const used = await waitThread(await call(tool, { cwd, brief: { userText: '必须使用 ledger MCP 核验 VERIFY_RESOURCE' } }));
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
    for (const text of ['不能用 ledger MCP', '不得再使用 ledger', '不想用 ledger', 'must not use ledger MCP', '请勿调用 ledger MCP', '不要使用 ledger MCP 检查是否已入账', '不可以调用 ledger', '禁止使用 ledger 或 other MCP', '不要使用任何 MCP 或网络工具', 'Do not use any MCP.',
      // 独立复核证实修前会被推成必用的禁止说法:现在都是排除,模型再要求就是冲突。
      '严禁调用 ledger MCP，帮我核对账本', '避免使用 ledger MCP', '不许使用 ledger MCP', '不应使用 ledger MCP', '不建议使用 ledger MCP', '不要再去调用 ledger MCP',
      'avoid using ledger MCP', 'refrain from using ledger MCP', 'stop using ledger MCP', 'Don’t use ledger MCP',
      '禁止使用除 other MCP 以外的任何 MCP', '除了 other MCP，其他都不要用',
      // 第二轮复核:义务 / 仅限的宾语里被「以外 / other than / except」划出去的名字是排除,不是必用、也不是唯一可用的那个。
      '只用 ledger MCP 和 crm MCP 以外的工具', '必须使用 ledger MCP 和 crm MCP 以外的工具', 'You must use any MCP other than ledger MCP and crm MCP',
      // 冠词与宾语提前的禁止说法同样是排除。
      "Don't use the ledger MCP.", 'ledger MCP 这次先别用']) {
      const rejected = await call(tool, { cwd, brief: { userText: text }, requiredMcpServers: ['ledger'] });
      ok(rejected.reason === 'mcp_scope_conflict', 'A negative instruction cannot become a requirement: ' + text);
    }
    const conflicting = await call(tool, { cwd, brief: { userText: '不要用 ledger MCP' }, requiredMcpServers: ['ledger'] });
    ok(conflicting.reason === 'mcp_scope_conflict', 'A model cannot require a connector the user excluded');
    // 被禁止的 MCP 既不进必用、也不进线程的工具表:模型「给了就会调」也调不到。
    const prohibitedStart = fake.requests.length;
    const prohibited = await waitThread(await call(tool, { cwd, brief: { userText: '严禁调用 ledger MCP，帮我核对账本 PROHIBITED_RESOURCE' } }));
    const prohibitedRequests = fake.requests.slice(prohibitedStart).filter(r => JSON.stringify(r.messages).includes('PROHIBITED_RESOURCE'));
    ok(!prohibited.brief.requiredMcpServers && !prohibited.resourceUsage?.requiredMcpServers?.length && prohibited.mcpServers.join() === 'other'
      && prohibitedRequests.length && !prohibitedRequests.some(r => r.tools?.some(t => t.function.name.startsWith('ledger__')))
      && !JSON.stringify(prohibited.providerHistory).includes('ledger__echo') && !JSON.stringify(prohibited.providerHistory).includes('交办核验')
      && !prohibited.messages.at(-1).content.includes('交办未完成'), 'A prohibited MCP is neither required, offered nor called');
    for (const text of ['必要时调用 ledger MCP NEUTRAL_RESOURCE', '上次用 ledger MCP 出错了，这次换个办法 NEUTRAL_RESOURCE', '如果需要，必须调用 ledger MCP NEUTRAL_RESOURCE']) {
      const neutral = await waitThread(await call(tool, { cwd, brief: { userText: text } }));
      ok(!neutral.brief.requiredMcpServers && !neutral.resourceUsage?.requiredMcpServers?.length && !Object.hasOwn(neutral, 'mcpServers')
        && !JSON.stringify(neutral.providerHistory).includes('交办核验') && !neutral.messages.at(-1).content.includes('交办未完成'),
        'A conditional or narrative mention adds no obligation: ' + text);
    }
    // 修前「只用 ledger MCP …」同时推成必用;「只」只收窄范围,不是义务。义务须写明(务必 / 必须)。
    const only = await waitThread(await call(tool, { cwd, brief: { userText: '只用 ledger MCP 查询是否已入账不要改数据' }, mcpServers: ['ledger','other'] }));
    ok(only.mcpServers.join() === 'ledger' && !only.brief.requiredMcpServers && !only.resourceUsage?.requiredMcpServers?.length,
      'Only restricts offered servers without creating an obligation');
    // 第三轮改写:原句「务必只用 ledger MCP 查询是否已入账不要改数据」的义务与「不要」在同一小句里 —— 安全规则不许在带否定的
    // 小句里推必用(见 13l1 硬闸 1,单测同句只断言仅限范围)。把无关的否定放到另一小句,本条要钉的仍是:仅限 + 写明的义务
    // 保留必用,无关的否定不把 ledger 排除掉。
    const onlyRequired = await waitThread(await call(tool, { cwd, brief: { userText: '务必只用 ledger MCP 查询是否已入账，不要改数据 VERIFY_RESOURCE' }, mcpServers: ['ledger','other'] }));
    ok(onlyRequired.mcpServers.join() === 'ledger' && onlyRequired.resourceUsage?.requiredMcpServers.join() === 'ledger'
      && onlyRequired.resourceUsage.mcpServers.includes('ledger'), 'An explicit obligation with only-scope keeps the required server and unrelated negation preserves it');
    const either = await waitThread(await call(tool, { cwd, brief: { userText: '用 ledger MCP 或 other MCP 都行' } }));
    ok(!either.brief.requiredMcpServers?.length, 'Alternatives do not create mandatory calls');
    // 修前是裸动词「使用 ledger MCP 和 other MCP」;现在须写明义务才会逐个检查。
    const both = await call(tool, { cwd, brief: { userText: '必须使用 ledger MCP 和 other MCP' }, mcpServers: ['ledger'] });
    ok(both.reason === 'mcp_scope_conflict', 'Every named connector in a conjunction is checked');
    // 本回合把活交给子代理:不再催协调者重调(可能重复副作用),收尾判定写明「未核验」。
    const dispatchStart = fake.requests.length;
    const dispatched = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'DISPATCH_ONLY: delegate the ledger summary to a sub-agent' } }));
    const nodeRan = fake.requests.slice(dispatchStart).some(r => JSON.stringify(r.messages).includes('DISPATCH_NODE')
      && r.tools?.some(t => t.function.name === 'send_to_agent') && !r.tools.some(t => t.function.name === 'orchestrate_agents'));
    ok(nodeRan && !dispatched.providerHistory.some(m => m.role === 'user' && String(m.content).includes('交办核验'))
      && dispatched.messages.at(-1).content.includes('交办未完成') && dispatched.messages.at(-1).content.includes('未核验'),
      'Sub-agent dispatch is reported as unverified instead of re-prompting the coordinator ' + JSON.stringify(dispatched.messages.at(-1).content).slice(0, 300));
    const refused = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'DISPATCH_REFUSED: delegate the ledger summary' } }));
    const refusedTail = String(refused.messages.at(-1).content);
    ok(refused.providerHistory.some(m => m.role === 'tool' && String(m.content).includes('poolPolicy'))
      && refusedTail.includes('缺少成功使用记录') && !refusedTail.includes('未核验'),
      'A dispatch refused before any node started is not reported as sub-agent work ' + JSON.stringify(refusedTail).slice(0, 300));
    const failedNode = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'DISPATCH_FAILNODE: delegate the ledger summary' } }));
    const failedTail = String(failedNode.messages.at(-1).content);
    const envelope = failedNode.providerHistory.find(m => m.role === 'tool' && String(m.content).includes('agent_envelope'));
    ok(envelope && !String(envelope.content).includes('"ok":true') && failedTail.includes('未核验')
      && !failedNode.providerHistory.some(m => m.role === 'user' && String(m.content).includes('交办核验')),
      'A sub-agent run that started but failed still counts as delegated work ' + JSON.stringify([failedTail, String(envelope?.content || '')]).slice(0, 400));
    // 后台派发跨回合:第一回合起了 background 子代理(已受理,判「未核验」);「继续补做」续办回合里协调者只收子代理结果,
    // 同样不催它自己再调一遍(可能重复副作用),仍判「未核验」。
    const background = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'DISPATCH_BG: delegate the ledger summary in background' } }));
    const lastReply = thread => String(thread.messages.findLast(m => m.role === 'assistant')?.content || '');
    const backgroundFirst = lastReply(background);
    await followTurn(background.id, '继续补做');
    const resumed = await srv.loadSession(background.id);
    const resumedTail = lastReply(resumed);
    const collected = resumed.providerHistory.some(m => m.role === 'assistant' && (m.tool_calls || []).some(c => c.function?.name === 'wait_agents'));
    ok(backgroundFirst.includes('未核验') && collected && resumed.resourceUsage?.turnSeq === 2 && resumedTail.includes('未核验')
      && !resumed.providerHistory.some(m => m.role === 'user' && String(m.content).includes('交办核验')),
      'Collecting background sub-agent results in a resumed turn is not re-prompted ' + JSON.stringify([backgroundFirst, resumedTail, collected]).slice(0, 400));
    // 同一场景走产品默认(agentAutoWake 不写 = 开):子代理的信封由自动唤醒回合送达(那一回合不是续办、不核验);之后的
    // 「继续补做」回合里协调者不再收件、直接作答。「派给子代理」记在这份交办的使用记录上,续办回合照样不催、照样判「未核验」。
    const configFile = path.join(home, 'config.json');
    const setAutoWake = value => {
      const current = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (value === undefined) delete current.agentAutoWake; else current.agentAutoWake = value;
      fs.writeFileSync(configFile, JSON.stringify(current, null, 2));
    };
    setAutoWake(undefined);
    ok((await srv.readConfig()).agentAutoWake === true, 'Auto-wake is on by default');
    const woken = await waitThread(await call(tool, { cwd, requiredMcpServers: ['ledger'], brief: { userText: 'DISPATCH_WAKE: delegate the ledger summary in background' } }));
    const wokenFirst = lastReply(woken);
    releaseWakeNode();
    const wakeEnd = Date.now() + 30000;
    let afterWake, wakeAt = -1;
    do {
      await delay(100);
      afterWake = await srv.loadSession(woken.id);
      wakeAt = afterWake.messages.findIndex(m => m.role === 'user' && m.meta?.origin === 'agent_wake');
    } while (!(wakeAt >= 0 && afterWake.messages.slice(wakeAt).some(m => m.role === 'assistant') && !srv.activeChildren.has(woken.id)) && Date.now() < wakeEnd);
    const wakeResumeStart = fake.requests.length;
    await followTurn(woken.id, '继续补做');
    const wokenResumed = await srv.loadSession(woken.id);
    const wokenTail = lastReply(wokenResumed);
    const resumeRequests = fake.requests.slice(wakeResumeStart).filter(r => r.tools?.some(t => t.function.name === 'orchestrate_agents')
      && JSON.stringify(r.messages).includes('DISPATCH_WAKE'));
    const collectedAgain = wokenResumed.providerHistory.some(m => m.role === 'assistant'
      && (m.tool_calls || []).some(c => ['wait_agents', 'agent_result'].includes(c.function?.name)));
    // 续办回合的提示里写明「此前已交给子代理执行」,让协调者先核对子代理结果,而不是照着「必用」再调一遍。
    const resumeNoted = resumeRequests.length === 1 && JSON.stringify(resumeRequests[0].messages).includes('此前已交给子代理执行');
    ok(wokenFirst.includes('未核验') && wakeAt >= 0 && resumeRequests.length === 1 && !collectedAgain && resumeNoted
      && wokenResumed.resourceUsage?.turnSeq > 2 && wokenResumed.resourceUsage.delegated === true && wokenTail.includes('未核验')
      && !wokenResumed.providerHistory.some(m => m.role === 'user' && String(m.content).includes('交办核验')),
      'With default auto-wake, a resume turn after the wake delivered the results is not re-prompted '
      + JSON.stringify([wokenFirst, wakeAt, resumeRequests.length, collectedAgain, resumeNoted, wokenResumed.resourceUsage, wokenTail]).slice(0, 500));
    setAutoWake(false);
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
