'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内 + 假 Claude Code 进程):回合跑着时改权限档、关开关,正在跑的 CLI 进程也要跟上(05a)。
//  它们的档位与关掉的工具是启动参数,修前一直管到回合结束,自动续跑的后面几回合也还是旧的。
//  C1 Claude:改严 → set_permission_mode;关命令 → apply_flag_settings 拒 Bash;C2 它不认时说清楚;C3 自动续跑的下一个进程按新的参数起;
//  C4 起时不带问话工具的,改严后说清「这一回合会拒」;C5 它来问的那一步按此刻的档与开关答;C6 工作流里的 Claude 助手;
//  C8 中途改成「改文件不问」,写到工作文件夹外面照样问;C9 没接住的那一档不因为后来接住了一个开关就算接住,下一次改动再告诉它一遍;
//  C10 已经停着问人的那一条:开关关了、改成只看不动,之后点「允许」也不放行。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startEngines } = require('./lib/turn-end-fixture');
const t = createRunner('CLI RIGHTS WHILE RUNNING'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
const CLAUDE = String.raw`'use strict'; const fs = require('fs'), path = require('path'), gate = process.env.TURN_END_GATE;
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n');
const log = row => fs.appendFileSync(path.join(gate, 'seen'), JSON.stringify(row) + '\n');
log({ argv: process.argv.slice(2) });
require('readline').createInterface({ input: process.stdin }).on('line', async line => {
  const msg = JSON.parse(line);
  if (msg.type === 'control_request') {
    log({ control: msg.request });
    const deaf = fs.existsSync(path.join(gate, 'deaf')) || msg.request.subtype === 'set_permission_mode' && fs.existsSync(path.join(gate, 'deaf-mode'));
    return emit({ type: 'control_response', response: { subtype: deaf ? 'error' : 'success', request_id: msg.request_id, ...(deaf ? { error: 'unknown request' } : {}) } });
  }
  emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  fs.writeFileSync(path.join(gate, 'waiting'), '');
  while (!fs.existsSync(path.join(gate, 'go'))) await new Promise(r => setTimeout(r, 15));
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', duration_ms: 5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 7 } });
  process.stdout.write('', () => process.exit(0));
});
`;
(async () => {
  const engines = await startEngines(['cliPermissionService', 'pendingPermissions', 'mutateConfig', 'readConfig', 'runClaudeSubAgentOnce', 'claudeSwitchedOffTools', 'cliBehindThread', 'cliEngineMode'], { config: { engineMode: 'interactive', permissionMode: 'default', permissionBridge: true, includeWorkbenchMcp: true, mcpCommandMode: 'node' } });
  const { app, gate = path.join(engines.root, 'gate') } = engines, at = name => path.join(gate, name);
  fs.writeFileSync(path.join(engines.root, 'bin', 'claude.cjs'), CLAUDE);
  const seen = () => { try { return fs.readFileSync(at('seen'), 'utf8').trim().split('\n').map(JSON.parse); } catch { return []; } };
  const controls = () => seen().filter(row => row.control).map(row => row.control), mode = id => m => app.updateSessionMeta(id, { permissionMode: m });
  const until = async test => { for (let i = 0; i < 400 && !test(); i++) await sleep(25); return Boolean(test()); };
  const thread = async (engine, own, mission) => {
    for (const name of ['seen', 'deaf', 'deaf-mode']) fs.rmSync(at(name), { force: true });
    const x = await engines.thread(engine, mission ? s => { s.mission = app.normalizeMission({ goal: '做完', autoMode: 'until-done', milestones: [{ id: 'one', desc: '一' }], budget: { maxAutoTurns: 1 } }, null); } : undefined);
    await mode(x.id)(own); return app.loadSession(x.id);
  };
  const denied = argv => { const i = argv.indexOf('--disallowedTools'); return i < 0 ? '' : argv[i + 1]; };
  const said = (turn, state) => turn.events.filter(e => e.type === 'cli_rights' && (!state || e.state === state));
  const settings = patch => app.mutateConfig(cfg => Object.assign(cfg, patch));
  try {
    const silent = await thread('claude', 'default'), realpath = fs.promises.realpath;
    try {
      fs.promises.realpath = async (dir, ...args) => {
        if (dir === engines.work) throw Object.assign(Error('offline'), { code: 'UNKNOWN' });
        return realpath(dir, ...args);
      };
      const blocked = await engines.run('claude', { session: silent });
      // Saving the rejected message advances turnSeq even when the CLI never starts.
      ok(!blocked.result.ok && blocked.result.result === null && blocked.session.messages.at(-1)?.source === 'fallback' && !seen().length, 'An unverified working folder blocks CLI startup');
    } finally { fs.promises.realpath = realpath; }
    const recovered = await engines.run('claude', { session: silent });
    ok(recovered.result.ok && seen().some(row => row.argv), 'The CLI can start once the same folder answers');

    // ── C1 / C3 ──
    let turn = await engines.run('claude', { session: await thread('claude', 'acceptEdits', true), script: { file: false }, atGate: async id => {
      await mode(id)('default');
      ok(await until(() => controls().some(c => c.subtype === 'set_permission_mode' && c.mode === 'default')), 'C1 Claude Code 跑着时改严:当场告诉它 ' + JSON.stringify(controls()));
      await settings({ allowCommandTools: false });
      ok(await until(() => controls().some(c => c.subtype === 'apply_flag_settings' && c.settings.permissions.deny.includes('Bash'))), 'C1b 关掉「允许执行命令」:它自己的 Bash 当场拒');
    } });
    const starts = seen().filter(row => row.argv).map(row => row.argv);
    ok(starts.length === 2 && starts[0][starts[0].indexOf('--permission-mode') + 1] === 'acceptEdits' && !denied(starts[0]).includes('Bash'), 'C3 前提:第一回合按「改文件不问」起 ' + starts.length);
    ok(starts[1] && starts[1][starts[1].indexOf('--permission-mode') + 1] === 'default' && denied(starts[1]).includes('Bash'), 'C3b 自动续跑的下一个进程按改过的起');
    ok(said(turn).map(e => e.state + ':' + e.level).join() === 'asked:true,follows:true', 'C1c 它认了、也问得了人:页面只知道「刚告诉它」和「跟上了」,线程里不多说一句 ' + JSON.stringify(said(turn).map(e => e.state)));
    // ── C2 ──
    turn = await engines.run('claude', { session: await thread('claude', 'acceptEdits'), script: { file: false }, atGate: async id => { fs.writeFileSync(at('deaf'), ''); await mode(id)('default'); await until(() => controls().length); await sleep(150); } });
    ok(said(turn, 'kept').length === 1 && said(turn, 'kept')[0].level === true, 'C2 它不认:页面收到一句「这一回合照旧」,并且知道照旧的是档位(3.5:输入框下面那一句据此说「下一轮起」)');
    // ── C4 ──
    turn = await engines.run('claude', { session: await thread('claude', 'auto'), script: { file: false }, atGate: async id => { await mode(id)('default'); await until(() => controls().length); await sleep(150); } });
    ok(said(turn, 'refuses').length === 1 && !said(turn, 'kept').length, 'C4 智能自动起的进程问不了人:说清楚这一回合会拒');
    turn = await engines.run('claude', { session: await thread('claude', 'auto'), script: { file: false }, atGate: async id => { await mode(id)('default'); await until(() => controls().length === 1); await sleep(150); await mode(id)('auto'); await until(() => controls().length === 2); await sleep(150); } });
    ok(said(turn).map(e => e.state + ':' + e.level).join() === 'asked:true,refuses:true,asked:true,follows:true', 'C4b 改回去、它也接住了:那一句就不作数了 ' + JSON.stringify(said(turn)));
    turn = await engines.run('claude', { session: await thread('claude', 'auto'), script: { file: false }, atGate: async id => {
      await mode(id)('default'); await until(() => controls().length === 1); await sleep(150); fs.writeFileSync(at('deaf-mode'), ''); await mode(id)('acceptEdits'); await until(() => controls().length === 2); await sleep(150);
      fs.rmSync(at('deaf-mode')); await mode(id)('default'); await until(() => controls().length === 3); await sleep(150); } });
    ok(said(turn).at(-1).state === 'refuses', 'C4c 改到它接住过的那一档:它仍然问不了人,这句话留着 ' + JSON.stringify(said(turn).map(e => e.state)));
    // ── C5 ──
    const ask = (id, toolName, input, answer, meanwhile = () => {}) => {
      const events = [], reg = app.activeChildren.get(id), onEvent = reg.onEvent;
      reg.onEvent = e => { onEvent(e); if (e.type === 'permission_request') { events.push(e); const p = app.pendingPermissions.get(e.requestId); setTimeout(async () => { await meanwhile(); const q = app.pendingPermissions.get(e.requestId) || p; app.pendingPermissions.delete(e.requestId); clearTimeout(q.timer); q.resolve({ behavior: answer || 'deny', message: 'no' }); }, 20); } };
      return app.cliPermissionService({ sessionId: id, toolName, input }).then(r => ({ ...JSON.parse(r.body), asked: events.length })).finally(() => { reg.onEvent = onEvent; });
    };
    const file = { file_path: path.join(engines.work, 'x.txt'), content: 'x' };
    await engines.run('claude', { session: await thread('claude', 'default'), script: { file: false }, atGate: async id => {
      ok((await ask(id, 'Write', file)).asked === 1, 'C5 前提:每步都问');
      await mode(id)('bypass');
      const wide = await ask(id, 'Write', file); ok(wide.behavior === 'allow' && !wide.asked, 'C5b 改宽了:它再来问,当场放行 ' + JSON.stringify(wide));
      await mode(id)('default'); ok((await ask(id, 'Write', file)).asked === 1, 'C5c 改回来又问');
      const far = { file_path: path.join(engines.root, 'elsewhere', 'x.txt'), content: 'x' };
      await mode(id)('acceptEdits'); const inside = await ask(id, 'Write', file), beyond = await ask(id, 'Write', far), look = await ask(id, 'Read', { file_path: far.file_path });
      ok(inside.behavior === 'allow' && !inside.asked && beyond.behavior === 'deny' && beyond.asked === 1 && look.asked === 1, 'C5e 改成「改文件不问」:工作文件夹里的当场放行,写到外面、读到外面仍由人来答 ' + JSON.stringify([inside.asked, beyond.asked, look.asked]));
      await mode(id)('bypass'); const all = [await ask(id, 'Write', far), await ask(id, 'Read', { file_path: far.file_path })]; ok(all.every(x => x.behavior === 'allow' && !x.asked), 'C5f 改成全部放行:外面的也不问 ' + JSON.stringify(all.map(x => x.asked)));
      await mode(id)('default');
      await settings({ allowCommandTools: false });
      const off = await ask(id, 'Bash', { command: 'dir' }, 'allow'); ok(off.behavior === 'deny' && !off.asked, 'C5d 关掉命令之后它来问:拒,不拿去问人 ' + JSON.stringify(off));
    } });
    await engines.run('claude', { session: await thread('claude', 'plan'), script: { file: false }, atGate: async id => {
      await mode(id)('default'); ok((await ask(id, 'Read', { file_path: path.join(engines.root, 'elsewhere', 'x.txt') })).asked === 1, 'C5g 从只看不动改成每步都问:它来问的读取照样问人');
    } });
    // ── C8 ──
    const outside = { file_path: path.join(engines.root, 'sister', 'x.txt'), content: 'x' }; fs.mkdirSync(path.dirname(outside.file_path), { recursive: true });
    await engines.run('claude', { session: await thread('claude', 'default'), script: { file: false }, atGate: async id => {
      await mode(id)('acceptEdits');
      const inside = await ask(id, 'Write', file), out = await ask(id, 'Write', outside);
      ok(inside.behavior === 'allow' && !inside.asked, 'C8 前提:中途改成「改文件不问」,工作文件夹里面的不再问 ' + JSON.stringify(inside));
      ok(out.behavior === 'deny' && out.asked === 1, 'C8b 写到工作文件夹外面的照样问 ' + JSON.stringify(out));
      await mode(id)('bypass'); const free = await ask(id, 'Write', outside); ok(free.behavior === 'allow' && !free.asked, 'C8c 改成全自动就都不问 ' + JSON.stringify(free));
    } });
    // ── C9 ──
    await settings({ allowCommandTools: true });
    await engines.run('claude', { session: await thread('claude', 'auto'), script: { file: false }, atGate: async id => {
      const reg = app.activeChildren.get(id), modes = () => controls().filter(c => c.subtype === 'set_permission_mode').length;
      fs.writeFileSync(at('deaf-mode'), ''); await mode(id)('default'); await until(() => modes() === 1); await sleep(150);
      await settings({ allowCommandTools: false }); await until(() => controls().some(c => c.subtype === 'apply_flag_settings')); await sleep(150);
      ok(app.cliBehindThread(reg) && app.cliEngineMode(reg) === 'auto', 'C9 档位没接住,后来接住了开关:仍然认得出它按宽的走 ' + JSON.stringify([app.cliEngineMode(reg), controls()]));
      fs.rmSync(at('deaf-mode')); await settings({ allowDesktopTools: false }); await until(() => !app.cliBehindThread(reg));
      ok(modes() >= 2 && !app.cliBehindThread(reg) && app.cliEngineMode(reg) === 'default', 'C9b 下一次改动时把没接住的那一档再告诉它 ' + JSON.stringify(controls()));
    } });
    await settings({ allowCommandTools: true, allowDesktopTools: true });
    // ── C10 ──
    await engines.run('claude', { session: await thread('claude', 'default'), script: { file: false }, atGate: async id => {
      const off = await ask(id, 'Bash', { command: 'dir' }, 'allow', () => settings({ allowCommandTools: false }));
      ok(off.asked === 1 && off.behavior === 'deny' && /allowCommandTools/.test(off.message), 'C10 停着问人时关掉了「允许执行命令」,再点允许:不跑 ' + JSON.stringify(off));
      await settings({ allowCommandTools: true });
      const plan = await ask(id, 'Bash', { command: 'dir' }, 'allow', () => mode(id)('plan'));
      ok(plan.asked === 1 && plan.behavior === 'deny' && /plan/.test(plan.message), 'C10b 停着问人时改成了只看不动,再点允许:不跑 ' + JSON.stringify(plan));
      const leave = await ask(id, 'ExitPlanMode', { plan: 'x' }, 'allow'); ok(leave.asked === 1 && leave.behavior === 'allow', 'C10c 只看不动时才问的那一条,点了允许就算数 ' + JSON.stringify(leave));
      await mode(id)('default'); const yes = await ask(id, 'Bash', { command: 'dir' }, 'allow'); ok(yes.behavior === 'allow', 'C10d 什么都没改:照样放行');
    } });
    // ── C7 ──:它没接住,而调用经如意走:如意自己问,不当作「它问过了」。
    await engines.run('claude', { session: await thread('claude', 'auto'), script: { file: false }, atGate: async id => {
      fs.writeFileSync(at('deaf'), ''); const reg = app.activeChildren.get(id), at0 = app.cliBehindThread(reg);
      await mode(id)('default'); await until(() => controls().length); await sleep(150);
      ok(!at0 && app.cliBehindThread(reg) && app.cliEngineMode(reg) === 'auto' && reg.permissionMode === 'default', 'C7 没接住改严的进程认得出来');
      fs.rmSync(at('deaf')); await mode(id)('acceptEdits'); await until(() => reg.permissionModeTaken === 'acceptEdits');
      ok(!app.cliBehindThread(reg) && app.cliEngineMode(reg) === 'acceptEdits', 'C7b 后来接住了,就以它确认的为准');
    } });
    // ── C6 ──
    const x = await thread('claude', 'bypass'), config = await app.readConfig(), events = []; fs.rmSync(at('go'), { force: true }); fs.rmSync(at('waiting'), { force: true });
    const helper = app.runClaudeSubAgentOnce({ config, parentSession: x, task: 'HELPER', toolTier: 'edit', onEvent: e => events.push(e), subagentId: 'sub_1', permModeOverride: 'bypass', cwd: engines.work });
    await until(() => fs.existsSync(at('waiting'))); await mode(x.id)('default');
    ok(await until(() => controls().some(c => c.mode === 'dontAsk')) && await until(() => controls().some(c => c.settings?.permissions.deny.includes('Write'))), 'C6 正在干活的 Claude 助手:改严之后写文件也拒 ' + JSON.stringify(controls()));
    fs.writeFileSync(at('go'), '{}'); await helper;
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await engines.close().catch(() => {});
  t.done({ exit: true });
})();
