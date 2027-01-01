'use strict';
require('./lib/self-isolate-home.js');
// The stop key of the desktop component against a real server (13by). The component is a fake with the files and answers of the real one; no
// mouse, no keyboard, no hot key. What the component does itself is pinned in mcp/ai-computer-control/tests/smoke_stop_key.py.
//   A  the chosen key is handed to the components; a wrong one falls back to the default
//   B  one press stops every turn and every helper that used the desktop: in the middle of a drag, while the model thinks after a click, a
//      scheduled task, a Claude Code thread (its component is no child of ours), a helper in the background. A turn that never used it goes on
//   C  until the person allows it nothing acts, in no thread and by no other tool; looking still works; it survives a restart of the server
//   D  only the token lifts it; then it works again
//   E  the person takes the mouse (off as shipped): the turn goes on, the model hears it, the desktop stays off limits until the person allows it
//   G  the same by a spoken "stop" (live talk)
//   F  a stop is noticed without any call that the workbench recognised; a helper on Claude Code is stopped; a scheduled task that was
//      refused the desktop waits for the person and does not count as done; one that only used another connector with a tool of the same
//      name is done; a stop file that disappears comes back
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { createRunner } = require('./lib/harness');
const { fixtureChildEnv } = require('./lib/fixture-home');
const { getFreePort } = require('./free-port.js');
const { killOwnTree } = require('./lib/kill-own-tree');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');

const t = createRunner('DESKTOP STOP KEY');
const { ok } = t;
const WB = path.resolve(__dirname, '../ruyi-workbench'), DESK = 'ai_computer_control__';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const textOf = content => (typeof content === 'string' ? content : (content || []).map(part => part.text || '').join(''));

(async () => {
  const isolated = fixtureChildEnv({ perTest: true }), HOME = isolated.home, WORK = path.join(HOME, 'work'), ACC = path.join(HOME, 'acc');
  for (const dir of [WORK, ACC, path.join(HOME, 'cli-work')]) fs.mkdirSync(dir, { recursive: true });
  const stopFile = path.join(ACC, 'hands-stopped.json'), choice = path.join(ACC, 'hands.json');
  const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const calls = () => { try { return fs.readFileSync(path.join(ACC, 'calls.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
  const until = async (test, what, ms = 20000) => { const end = Date.now() + ms; for (;;) { const got = await test(); if (got) return got; if (Date.now() > end) throw new Error('waited in vain for: ' + what); await sleep(25); } };

  // What the model does, by the word in the sentence of the user.
  const tools = {
    DRAG: () => toolCallFrames(DESK + 'mouse_drag', { duration: 30 }, 'c1'),
    CLICK: () => toolCallFrames(DESK + 'mouse_click', { x: 1 }, 'c1'),
    MOVE: () => toolCallFrames(DESK + 'mouse_move', { x: 1 }, 'c1'),
    LOOK: () => toolCallFrames(DESK + 'screenshot', {}, 'c1'),
    KEYS: () => toolCallFrames('keyboard_send_keys', { keys: 'a' }, 'c1'),
    FILES: () => toolCallFrames(DESK + 'batch_actions', { actions: [{ tool: 'read_file', args: { path: 'x' } }] }, 'c1'),
    CREW: () => toolCallFrames('orchestrate_agents', { task: 'HELPERDRAG', agentKey: 'hand', toolTier: 'exec', background: true }, 'c1'),
    CLCREW: () => toolCallFrames('orchestrate_agents', { task: 'CLHELPER click', agentKey: 'hand', engine: 'claude', toolTier: 'exec', background: true }, 'c1'),
    HELPERDRAG: () => toolCallFrames(DESK + 'mouse_drag', { duration: 30 }, 'c1'),
  };
  const fake = await startFakeProvider({ handler(req) {
    const said = req.messages.filter(m => m.role === 'user').map(m => textOf(m.content)), last = said.reverse().find(text => /\bDO-[A-Z]+|HELPERDRAG/.test(text)) || '';
    const word = /DO-([A-Z]+)/.exec(last)?.[1] || (/HELPERDRAG/.test(last) ? 'HELPERDRAG' : '');
    const from = req.messages.map(m => m.role === 'user' && textOf(m.content) === last).lastIndexOf(true);
    if (!req.stream) return textFrames('{"title":"t","gist":"g"}');
    if (word === 'HOLD') { req.open(); req.sse(textFrames('thinking', { finish: null })[0]); return; }
    if (req.messages.slice(from + 1).some(m => m.role === 'tool')) {
      if (word === 'CLICK' && /THINK/.test(last)) { req.open(); req.sse(textFrames('thinking', { finish: null })[0]); return; }   // the click is done, the model still thinks
      return textFrames('finished');
    }
    return tools[word] ? tools[word]() : textFrames('ready');
  } });
  const toolText = word => { const rows = fake.requests.filter(r => r.stream && !textOf(r.messages[0].content).includes('我是如意') /* the steward quotes what was said in the threads */ && r.messages.some(m => m.role === 'user' && textOf(m.content).includes(word))); return rows.length ? rows[rows.length - 1].messages.filter(m => m.role === 'tool').map(m => textOf(m.content)).join('\n') : ''; };

  // Claude Code: names the click on its own component and then stays busy. With the file `web` beside it, it fills in a page through another
  // connector, whose tool has the name of one of ours, and is done.
  const CLI = path.join(HOME, 'fake-cli.js');
  fs.writeFileSync(CLI, `const emit = o => process.stdout.write(JSON.stringify(o) + '\\n'); process.stdin.on('data', () => {}); process.stdin.on('error', () => {});
emit({ type: 'system', subtype: 'init', session_id: 'cli-1', tools: [], model: 'm' });
const step = (role, block) => emit({ type: role, session_id: 'cli-1', message: { role, content: [block] } });
if (require('fs').existsSync(require('path').join(__dirname, 'web'))) {
  step('assistant', { type: 'tool_use', id: 'u1', name: 'mcp__chrome-devtools__press_key', input: { key: 'Enter' } });
  step('user', { type: 'tool_result', tool_use_id: 'u1', content: 'Successfully pressed key: Enter' });
  step('assistant', { type: 'text', text: 'The form is sent.' });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'The form is sent.', session_id: 'cli-1' });
  setTimeout(() => process.exit(0), 200);
} else {
  step('assistant', { type: 'tool_use', id: 'u1', name: 'mcp__ai-computer-control__mouse_click', input: { x: 1, y: 1 } });
  step('user', { type: 'tool_result', tool_use_id: 'u1', content: [{ type: 'text', text: JSON.stringify({ ok: true, window: { title: 'stopped_by_person true.txt' } }) }] });
  setTimeout(() => process.exit(0), 60000);
}`);

  const config = { configSchema: 14, version: '1.0.0', permissionMode: 'bypass', defaultWorkspace: WORK, toolLoadingMode: 'full', activeProvider: 'fake', locale: 'zh-CN',
    stewardEnabledV1: true, stewardThreadBriefV1: false, stewardMaxParallelThreads: 10, stewardWorkspaceParallelV1: true, schedulerEnabledV1: true, autoImportClaudeCodeMcp: false, enableMcpDropIn: false, includeWorkbenchMcp: false,
    desktopMcp: { enabled: true, command: process.execPath, args: [path.join(__dirname, 'lib/fake-desktop-component.js')], cwd: '', autodetect: false },
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'synthetic', model: 'fake-model', models: [{ id: 'fake-model', label: 'F', contextWindow: 200000 }] }] };
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(config));
  const port = await getFreePort();
  let server, token = '';
  const request = async (method, route, body, own = token) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', ...(own ? { 'x-wcw-token': own } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(60000) });
    return { status: response.status, json: await response.json().catch(() => null) };
  };
  const start = async () => {
    server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore',
      env: { ...process.env, ...isolated.env, RUYI_HOME: HOME, WIN_CLAUDE_WORKBENCH_HOME: HOME, WCW_DATA_DIR: ACC, WCW_FAKE_CLAUDE: CLI } });
    await until(async () => { const run = readJson(path.join(HOME, 'runtime.json')); if (run?.pid !== server.pid || run.port !== port || !run.token) return false; token = run.token; return (await request('GET', '/health').catch(() => ({}))).status === 200; }, 'the server', 60000);
  };
  const stopServer = async () => { killOwnTree(server); await until(() => server.exitCode !== null || server.signalCode !== null, 'the end of the server'); };
  const thread = async (title, extra, cwd = WORK) => { const id = (await request('POST', '/api/sessions', { title, cwd })).json.session.id; if (extra) await request('PATCH', '/api/sessions/' + id, extra); return id; };
  // One turn. Reads its events until it ends; `live` is there from the start.
  const turns = [];
  const turn = (sessionId, message, extra = {}) => {
    const row = { message, events: [], done: false }; turns.push(row);
    row.end = (async () => {
      const response = await fetch(`http://127.0.0.1:${port}/api/chat/stream`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': token }, body: JSON.stringify({ sessionId, message, ...extra }) });
      let text = ''; const decoder = new TextDecoder();
      try { for await (const chunk of response.body) { text += decoder.decode(chunk, { stream: true }); for (let nl; (nl = text.indexOf('\n')) >= 0;) { const line = text.slice(0, nl); text = text.slice(nl + 1); try { row.events.push(JSON.parse(line)); } catch { /* not a line of ours */ } } } } catch { /* the server went away */ }
      row.done = Date.now(); return row;
    })();
    return row;
  };
  const stoppedByKey = row => row.events.some(e => e.type === 'process' && e.state === 'stopped' && e.stoppedBy === 'key') && row.events.some(e => e.type === 'result' && e.aborted);
  const lastWords = async id => { const s = (await request('GET', '/api/sessions/' + id)).json; const list = (s.session || s).messages || []; return list.filter(m => m.role === 'assistant').pop() || {}; };
  const frames = [], stream = new AbortController();
  try {
    await start();
    // the frames of the page
    void (async () => { const r = await fetch(`http://127.0.0.1:${port}/api/events/stream?lens=classic`, { headers: { 'x-wcw-token': token }, signal: stream.signal }); let text = ''; const d = new TextDecoder();
      for await (const chunk of r.body) { text += d.decode(chunk, { stream: true }); for (let i; (i = text.indexOf('\n\n')) >= 0;) { const block = text.slice(0, i); text = text.slice(i + 2); if (block.includes('event: desktop.hands')) frames.push(JSON.parse(/data: (.*)/.exec(block)[1])); } } })().catch(() => {});

    // ── A
    ok(await until(() => readJson(choice)?.stop_key === 'ctrl-alt-esc' && readJson(choice).lang === 'zh', 'hands.json').catch(() => false), 'A1 the start hands the chosen key and the language to the components');
    await request('POST', '/api/config', { desktopStopKey: 'pause' });
    ok(await until(() => readJson(choice)?.stop_key === 'pause', 'the new key').catch(() => false), 'A2 a change in the settings reaches them without a restart');
    const wrong = await request('POST', '/api/config', { desktopStopKey: 'ctrl-alt-del' });
    ok(wrong.json.config.desktopStopKey === 'ctrl-alt-esc' && await until(() => readJson(choice)?.stop_key === 'ctrl-alt-esc', 'the default').catch(() => false), 'A3 a key that is not on the list becomes the default, never "none"');
    const moved = await thread('other key'); await turn(moved, 'DO-MOVE').end;
    ok(await until(() => frames.some(f => f.otherKey?.key === 'Ctrl+Alt+Backspace' && f.otherKey.insteadOf === 'Ctrl+Alt+Esc'), 'the frame').catch(() => false), 'A4 another program owns the key: the page hears which one works instead');
    const caps = (await request('GET', '/api/capabilities?force=1')).json;
    ok(caps.desktopMcp?.present === true && caps.desktopMcp.stopKey === true, 'A5 the capabilities say that this component has a stop key');

    // ── B
    const ids = { crew: await thread('crew'), think: await thread('think'), hold: await thread('hold'), drag: await thread('drag'), later: await thread('later'),
      claude: await thread('claude', { engineRoute: { engine: 'claude', agentCliType: 'claude', model: 'm' } }, path.join(HOME, 'cli-work')) };   // last: a new thread takes the engine of the one before; a command-line engine wants a folder to itself
    const crew = turn(ids.crew, 'DO-CREW'); await crew.end;
    const runOf = async () => (await request('GET', `/api/agent-runs?sessionId=${ids.crew}&view=digest`)).json?.runs?.[0];
    const run = await until(runOf, 'the helper');
    await until(() => calls().filter(c => c.tool === 'mouse_drag').length === 1, 'the drag of the helper');
    ok(crew.events.some(e => e.type === 'result' && !e.aborted) && (await runOf()).status === 'running', 'B0 a helper drags in the background, its thread is idle');
    // The desktop belongs to one at a time: the others have used it before, or wait for it now.
    const drag = turn(ids.drag, 'DO-DRAG'), hold = turn(ids.hold, 'DO-HOLD');
    const claude = turn(ids.claude, 'click please');
    await until(() => hold.events.some(e => e.type === 'assistant_delta'), 'the turn without the desktop');
    await until(() => claude.events.some(e => e.type === 'tool_use' && /mouse_click$/.test(e.name)), 'the click of Claude Code');
    const asked = fake.requests.length, before = calls().length;
    fs.writeFileSync(path.join(ACC, 'press'), '');
    await until(() => calls().some(c => c.stopped), 'the component to let go');
    const letGo = calls().find(c => c.stopped).at;
    await Promise.race([claude.end, sleep(10000)]);
    ok(claude.done && stoppedByKey(claude), `B1 the Claude Code thread stops, ${claude.done - letGo} ms after the component let go`);
    const stoppedRun = await until(async () => { const r = await runOf(); return r.status !== 'running' && r; }, 'the end of the helper', 10000).catch(() => null);
    ok(stoppedRun?.status === 'stopped', `B2 the helper is stopped and does not go on (${stoppedRun?.status}, ${Date.now() - letGo} ms)`);
    ok(await until(() => readJson(stopFile)?.kept === true, 'kept', 3000).catch(() => false), 'B3 the workbench keeps the stop: it does not end with the process that wrote it');
    await until(() => frames.some(f => f.stopped?.key === 'Ctrl+Alt+Esc'), 'the frame', 3000).catch(() => {});
    ok(frames.some(f => f.stopped?.key === 'Ctrl+Alt+Esc') && (await request('GET', '/api/status')).json.desktopHands?.stopped?.key === 'Ctrl+Alt+Esc', 'B4 the page hears it at once, and a page opened later reads it');
    await Promise.race([drag.end, sleep(10000)]);
    ok(drag.done && /stopped_by_person/.test(toolText('DO-DRAG')) && calls().length === before + 1, 'B5 a thread that waited for the desktop does not get it: its call is refused and never reaches the component');
    ok(!hold.done && hold.events.every(e => e.type !== 'process' || e.state !== 'stopped'), 'B6 a turn that never used the desktop goes on');
    ok(fake.requests.slice(asked).every(r => !r.messages.some(m => /HELPERDRAG/.test(textOf(m.content)))), 'B7 the helper asks the model nothing more');
    const said = await lastWords(ids.claude);
    ok(said.source === 'aborted' && said.stoppedBy === 'key', 'B8 the thread remembers that it was the stop key');

    // ── C
    const { later } = ids, n = calls().length;
    const refused = turn(later, 'DO-CLICK again'); await refused.end;
    ok(calls().length === n && /用户按了停止键/.test(toolText('DO-CLICK again')) && refused.events.some(e => e.type === 'result' && !e.aborted), 'C1 another thread is refused, is told why, and ends by itself');
    await turn(later, 'DO-KEYS').end;
    ok(/stopped_by_person/.test(toolText('DO-KEYS')), 'C2 the key presses of the workbench itself are refused as well');
    await turn(later, 'DO-LOOK').end; await turn(later, 'DO-FILES').end;
    ok(calls().slice(n).map(c => c.tool).join() === 'screenshot,batch_actions', 'C3 looking at the screen, and a batch that only reads files, still work');
    ok(!fs.readdirSync(path.join(HOME, 'logs')).some(f => /ctrl_|VK_/i.test(fs.readFileSync(path.join(HOME, 'logs', f), 'utf8'))), 'C4 no key press stands in the log');
    stream.abort(); await stopServer(); await start();
    const n2 = calls().length; await turn(later, 'DO-CLICK after the start').end;
    ok(calls().length === n2 && (await request('GET', '/api/status')).json.desktopHands?.stopped, 'C5 a new start of Ruyi does not lift the stop');

    // ── D
    const without = await request('POST', '/api/desktop-hands/resume', {}, '');
    ok(without.status === 403 && fs.existsSync(stopFile), 'D1 without the token nobody lifts the stop');
    const lifted = await request('POST', '/api/desktop-hands/resume', {});
    ok(lifted.status === 200 && lifted.json.stopped === null && !fs.existsSync(stopFile), 'D2 the button of the page does');
    const n3 = calls().length, think = turn(ids.think, 'DO-CLICK THINK');
    await until(() => think.events.filter(e => e.type === 'assistant_delta').length, 'the thinking after the click');
    ok(calls().length === n3 + 1, 'D3 then the desktop works again');
    const task = await request('POST', '/api/scheduler/tasks', { title: 'drag', schedule: { kind: 'daily', at: '03:00' }, payload: { kind: 'prompt', text: 'DO-DRAG by the clock' }, autonomy: { permissionMode: 'auto' } });
    const running = task.json?.task ? request('POST', `/api/scheduler/tasks/${task.json.task.id}/run-now`, {}).catch(() => null) : null;
    await until(() => calls().filter(c => c.tool === 'mouse_drag').length === 2, 'the drag of the schedule');
    fs.writeFileSync(path.join(ACC, 'press'), '');
    const outcome = await Promise.race([running, sleep(20000)]);
    await Promise.race([think.end, sleep(5000)]);
    ok(stoppedByKey(think), 'D4 a model that thinks after its click is stopped too: nothing more is tried');
    const clockRow = (await request('GET', `/api/scheduler/tasks/${task.json.task.id}/runs?limit=1`)).json.runs[0], clock = await lastWords(clockRow.sessionId);
    ok(clock.stoppedBy === 'key' && outcome?.json?.outcome === 'needs_you' && clockRow.error === 'desktop_stopped', `D5 the scheduled task is stopped: it waits for the person, neither done nor failed (${outcome?.json?.outcome}, ${clockRow.error})`);

    // ── E
    ok(readJson(choice).pause_on_person === false, 'E1 as shipped Ruyi does not let go when the person moves');
    await request('POST', '/api/desktop-hands/resume', {});
    await request('POST', '/api/config', { desktopPauseOnPerson: true });
    ok(await until(() => readJson(choice)?.pause_on_person === true, 'the setting').catch(() => false), 'E2 switched on, the components hear it');
    const n5 = calls().length, hand = turn(ids.drag, 'DO-DRAG until the person comes');
    await until(() => calls().length === n5 + 1, 'the drag');
    await sleep(100); fs.writeFileSync(path.join(ACC, 'press'), 'person');
    await hand.end;
    ok(/person_took_over/.test(toolText('until the person comes')) && hand.events.some(e => e.type === 'result' && !e.aborted) && !stoppedByKey(hand), 'E3 the model hears it as the answer of its tool, and the turn ends by itself');
    const state = (await request('GET', '/api/status')).json.desktopHands?.stopped;
    ok(state?.why === 'person' && readJson(stopFile)?.kept === true, 'E4 the page knows that it was the hand of the person');
    const n6 = calls().length; await turn(ids.drag, 'DO-CLICK after the person came').end;
    ok(calls().filter(c => c.tool).length === calls().slice(0, n6).filter(c => c.tool).length && /用户自己动了鼠标或键盘/.test(toolText('after the person came')), 'E5 nothing is taken back by itself');

    // ── G  somebody said "stop" (13ce): mouse and keyboard are let go, the turn goes on
    await request('POST', '/api/desktop-hands/resume', {}); await request('POST', '/api/config', { desktopPauseOnPerson: false });
    const nSaid = calls().length, spoken = turn(ids.drag, 'DO-DRAG until somebody says stop'); await until(() => calls().length === nSaid + 1, 'the drag');
    const quiet = await request('POST', '/api/talk/quiet', {}); ok(quiet.json?.letGo === true && readJson(stopFile)?.said === true, 'G1 the word stops the hands');
    await spoken.end; ok(spoken.events.some(e => e.type === 'result' && !e.aborted) && !stoppedByKey(spoken), 'G2 no turn is ended by it');
    ok((await request('GET', '/api/status')).json.desktopHands?.stopped?.said === true && (await request('POST', '/api/talk/quiet', {})).json?.letGo === false, 'G3 the page knows that it was said; a second word finds nothing to let go of');
    await turn(ids.drag, 'DO-CLICK after the word').end; ok(/用户说了「停」/.test(toolText('after the word')), 'G4 the model hears why, until the person lets it go on');
    // The page says the same word once more, when the recognizer understood it late or the thread has just taken the sentence before it. After the button it is over.
    await request('POST', '/api/desktop-hands/resume', {}); const once = await request('POST', '/api/talk/quiet', { lifts: quiet.json.lifts });
    ok(Number.isInteger(quiet.json.lifts) && once.json?.letGo === false && once.json.lifts > quiet.json.lifts && !(await request('GET', '/api/status')).json.desktopHands?.stopped, 'G5 a word from before the button is no second stop');

    // ── F
    stream.abort(); await stopServer(); fs.rmSync(stopFile, { force: true }); await start();
    const component = cp.spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
    const note = () => fs.writeFileSync(stopFile, JSON.stringify({ why: 'key', key: 'Ctrl+Alt+Esc', at: Date.now() / 1000, pid: component.pid, created: 1 }));
    try {
      note();   // by a component whose calls the workbench never saw
      ok(await until(() => readJson(stopFile)?.kept === true, 'kept', 4000).catch(() => false), 'F1 a stop is noticed and kept although the workbench recognised no desktop call');
      await request('POST', '/api/desktop-hands/resume', {});
      await request('POST', '/api/config', { desktopPauseOnPerson: false });
      const boss = await thread('claude helper');
      await turn(boss, 'DO-CLCREW').end;
      const helper = async () => (await request('GET', `/api/agent-runs?sessionId=${boss}&view=digest`)).json?.runs?.[0];
      await until(helper, 'the helper on Claude Code');
      await sleep(3000);
      ok((await helper())?.status === 'running' && !fs.existsSync(stopFile), 'F1a a window title cannot stop the helper');
      note();
      const after = await until(async () => { const r = await helper(); return r.status !== 'running' && r; }, 'the end of the helper', 10000).catch(() => null);
      ok(after?.status === 'stopped', `F2 a helper on Claude Code is stopped by the key (${after?.status})`);
    } finally { component.kill(); }

    const byClock = async text => {
      const task = await request('POST', '/api/scheduler/tasks', { title: text, schedule: { kind: 'daily', at: '03:00' }, payload: { kind: 'prompt', text }, autonomy: { permissionMode: 'auto' } });
      return { id: task.json.task.id, run: request('POST', `/api/scheduler/tasks/${task.json.task.id}/run-now`, {}) };
    };
    const recorded = async id => (await request('GET', `/api/scheduler/tasks/${id}/runs?limit=1`)).json.runs[0];
    const n7 = calls().length, held = await byClock('DO-DRAG while the stop holds'), heldOut = await held.run, heldRow = await recorded(held.id);
    ok(calls().length === n7 && heldOut.json.outcome === 'needs_you' && heldRow.error === 'desktop_stopped', `F3 a scheduled task that an old stop refuses waits for the person (${heldOut.json.outcome}, ${heldRow.error})`);
    await request('POST', '/api/desktop-hands/resume', {});
    await request('POST', '/api/config', { desktopPauseOnPerson: true });
    const n8 = calls().length, taken = await byClock('DO-DRAG and the person comes');
    await until(() => calls().length === n8 + 1, 'the drag of the schedule');
    await sleep(100); fs.writeFileSync(path.join(ACC, 'press'), 'person');
    const takenOut = await taken.run, takenRow = await recorded(taken.id);
    ok(takenOut.json.outcome === 'needs_you' && takenRow.error === 'person_took_over', `F4 the same when the person took over (${takenOut.json.outcome}, ${takenRow.error})`);

    // the stop of F4 still holds
    fs.writeFileSync(path.join(HOME, 'web'), '');
    const web = await thread('web', { engineRoute: { engine: 'claude', agentCliType: 'claude', model: 'm' } }, path.join(HOME, 'cli-work'));
    const form = await request('POST', '/api/scheduler/tasks', { title: 'form', schedule: { kind: 'daily', at: '03:00' }, payload: { kind: 'prompt', text: 'fill in the web form' }, target: { mode: 'existing-session', sessionId: web }, autonomy: { permissionMode: 'auto' } });
    const formOut = await request('POST', `/api/scheduler/tasks/${form.json.task.id}/run-now`, {}), formRow = await recorded(form.json.task.id);
    ok(readJson(stopFile)?.kept === true && formOut.json.outcome === 'succeeded', `F5 a task that did all its work in the browser is done, although its tool has the name of one of ours (${formOut.json.outcome}, ${formRow.error || 'no reason'})`);
    fs.rmSync(stopFile, { force: true });
    ok(await until(() => readJson(stopFile)?.kept === true, 'the file', 4000).catch(() => false), 'F6 a stop file that disappears without the button comes back');
    const n9 = calls().length; await turn(ids.drag, 'DO-CLICK after the file was gone').end;
    ok(calls().length === n9, 'F7 and the desktop stays off limits');
  } catch (error) { ok(false, 'the test ran to its end: ' + (error?.stack || error)); for (const row of turns) console.log('  ' + row.message, JSON.stringify(row.events.filter(e => e.type !== 'session')).slice(-400)); }
  finally {
    stream.abort();
    try { killOwnTree(server); } catch { /* gone */ }
    await fake.close(); await sleep(300);
    try { isolated.cleanup?.(); } catch { /* temp folder */ }
  }
  t.done();
})();
