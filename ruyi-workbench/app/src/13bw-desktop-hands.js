// The stop key of the desktop component, as the workbench sees it (3.4; plan 168, step 共0).
//
// The key itself belongs to the component (mcp/ai-computer-control, utils/hands.py): that is the process which moves the mouse, so the key
// works in the browser version as well, for the components that Claude Code starts itself, and is gone when the process is gone. The two
// sides share two small files in the data folder of the component, because Claude Code's component has no other line to the workbench:
//
//   hands-stopped.json   written by the component after it has let go: { why, key, at, pid, created }. The workbench adds kept: true, and
//                        then it holds until the person allows it again (resume), whatever becomes of the process that wrote it.
//   hands.json           what the person chose in the settings: { stop_key, pause_on_person, lang }.
//
// When the key was pressed, every turn and every helper that used the desktop is stopped as with the Stop button. Which ones: `around` notes
// it for each call that Ruyi makes, `turnEvent` for the calls of a command-line engine. A turn that never touched the desktop goes on.
// why 'person' (a setting, off as shipped): the person took the mouse. The desktop is off limits in the same way, but no turn is ended: the model
// hears it as the answer of its tool.
// Nobody calls this file by name: it binds what it offers to DesktopHandsHooks, and so stays outside the ring of modules.
const DesktopHands = (() => {
  const LOOK_MS = 100, LOOK_STOPPED_MS = 1000, AFTER_MS = 30000;   // the key works 20 s after the last input (hands.py AFTER_S)
  const folder = () => String(process.env.WCW_DATA_DIR || '').trim()
    || (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ai-computer-control', 'data') : path.join(os.homedir(), '.ai-computer-control'));
  const stopFile = () => path.join(folder(), 'hands-stopped.json'), choiceFile = () => path.join(folder(), 'hands.json');
  const read = file => { try { return Object(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (error) { return error.code === 'ENOENT' ? null : {}; } };
  let stopped = null, timer = null, until = 0, keeping = Promise.resolve();

  // A stop that nobody kept ends with the program that wrote it; the component clears such a file away itself.
  function isOver(row) {
    if (row.kept || !row.pid || Date.now() - Number(row.at) * 1000 < 10000) return false;
    try { process.kill(Number(row.pid), 0); return false; } catch (error) { return error.code === 'ESRCH'; }
  }
  function look() {
    const row = read(stopFile());
    if (row && !isOver(row)) { if (!stopped || stopped.why === 'person' && row.why !== 'person') pressed(row); return stopped; }
    if (stopped) { stopped = null; tell(); }   // allowed again, perhaps from another window or another Ruyi
    return null;
  }
  const status = () => ({ stopped: look() });
  const tell = news => RUYI_EVENTS.emit('desktop.hands', { stopped, ...news });
  function pressed(row) {
    stopped = { why: row.why === 'person' ? 'person' : 'key', key: String(row.key || '').slice(0, 40), at: new Date((Number(row.at) || Date.now() / 1000) * 1000).toISOString() };
    const turns = stopped.why === 'key' ? stopAll() : {};
    if (!row.kept) keeping = atomicWriteJson(stopFile(), { ...row, kept: true }).catch(error => logEvent({ kind: 'desktop_stop_not_kept', error: String(error?.code || error).slice(0, 200) }));
    logEvent({ kind: 'desktop_stop_key', why: stopped.why, key: stopped.key, ...turns });
    tell(); watch();
  }
  function stopAll() {
    let turns = 0, crews = 0;
    for (const [sessionId, owner] of [...turnSettlers]) {
      if (!owner?.usedDesktop) continue;
      const done = requestSessionExecutionStop(sessionId, sessionExecutionSnapshot(sessionId), 'stop_key', 'you');
      if (!done.ok || !done.stopped) continue;
      turns += 1;
      if (!done.alreadyRequested && typeof StewardHooks.appendUserStop === 'function') StewardHooks.appendUserStop(sessionId, done).catch(() => { /* the record never holds up the stop */ });
    }
    for (const [runId, live] of [...activeAgentRuns]) {
      if (!live?.usedDesktop) continue;
      crews += 1;
      void EventStreamHooks.agentRunAction({ sessionId: live.run.sessionId, runId, action: 'stop', by: 'you' });
    }
    return { turns, crews };
  }
  async function resume() {
    await keeping;
    await fsp.rm(stopFile(), { force: true, maxRetries: 10, retryDelay: 50 });
    look();
    logEvent({ kind: 'desktop_stop_lifted' });
    return status();
  }

  // Looks at the file while something of ours has its hands on the desktop, and for as long after it as the key works.
  function watch() {
    until = Date.now() + AFTER_MS;
    if (timer) return;
    const again = () => {
      look();
      const busy = stopped || Date.now() < until || [...turnSettlers.values(), ...activeAgentRuns.values()].some(one => one?.usedDesktop);
      timer = busy ? setTimeout(again, stopped ? LOOK_STOPPED_MS : LOOK_MS) : null;
      timer?.unref?.();
    };
    timer = setTimeout(again, LOOK_MS);
    timer.unref?.();
  }

  // Reading the screen is not the hand on the mouse. A batch counts when one of its steps does.
  function acts(tool, input) {
    if (tool === 'batch_actions' || tool === 'macro_run') return [].concat(input?.actions || input?.steps || []).some(step => acts(step?.tool || step?.name, step?.args || step?.arguments));
    if (tool === 'ocr_find_text') return input?.click === true;
    return ACC_DESKTOP_WRITE_TOOLS.has(tool) && tool !== 'message_box' && tool !== 'show_notification';
  }
  const refusal = () => look() && { ok: false, stopped_by_person: true, ...(stopped.why === 'person' ? { person_took_over: true } : {}),
    error: (stopped.why === 'person' ? '用户自己动了鼠标或键盘,如意先停手了。' : '用户按了停止键,如意已经放开鼠标和键盘。') + '用户点「让它继续」之前不能再动桌面:不要重试,也不要改用命令或别的工具去点、去输入。用一句话告诉用户已经停下,停下之前做到了哪里。' };
  // The call of a turn or of a helper that is about to act on the desktop. Returns the refusal while the person has not allowed it again.
  function begin(sessionId, runId) {
    const no = refusal();
    if (no) return no;
    const who = activeAgentRuns.get(runId) || turnSettlers.get(sessionId);
    if (who) who.usedDesktop = true;
    // A helper that the turn waits for works for the turn: both stop.
    const turn = turnSettlers.get(sessionId);
    if (turn && who?.run && who.run.background !== true) turn.usedDesktop = true;
    watch();
    return null;
  }
  // 04k call: every call of a connector that Ruyi makes itself passes here.
  async function around(bridge, input, ctx, work) {
    if (!isDesktopComponentTool(bridge.serverId + '__' + bridge.toolName, ctx?.config) || !acts(bridge.toolName, input)) return work();
    void apply(ctx?.config);
    const no = begin(ctx?.session?.id || ctx?.sessionId, ctx?.runId);
    if (no) return no;
    const answer = await work();
    if (answer?.stopped_by_person) look();   // sooner than the next look at the file
    if (answer?.stop_key) tell({ otherKey: { key: String(answer.stop_key.key || '').slice(0, 40), insteadOf: String(answer.stop_key.instead_of || '').slice(0, 40) } });   // another program owns the chosen key
    return answer;
  }
  // 10 runSessionTurn, each event: Claude Code and Kimi Code call the component themselves.
  function turnEvent(session, event) {
    if (event?.type !== 'tool_use') return;
    const name = String(event.nativeName || event.name || '');
    if (!name.startsWith('mcp__') || stopped || !isDesktopComponentTool(name, lastGoodConfig) || !acts(name.slice(name.lastIndexOf('__') + 2), event.input)) return;
    begin(session.id);
  }

  // The choice in the settings, for all components on this computer. Without the component nothing is written.
  let applying = Promise.resolve();
  const apply = config => (applying = applying.then(async () => {
    if (!config?.desktopStopKey || !fs.existsSync(folder())) return;
    const now = read(choiceFile()), lang = { 'zh-CN': 'zh', 'en-US': 'en' }[config.locale];
    const want = { ...now, stop_key: config.desktopStopKey, pause_on_person: config.desktopPauseOnPerson === true, lang };
    if (JSON.stringify(now) !== JSON.stringify(want)) await atomicWriteJson(choiceFile(), want);
  }).catch(error => logEvent({ kind: 'desktop_stop_key_not_written', error: String(error?.code || error).slice(0, 200) })));
  RUYI_EVENTS.subscribe(name => { if (name === 'config.written') void apply(lastGoodConfig); });

  // POST /api/desktop-hands/resume: the person lets Ruyi go on. With the token only, so that no command of a model can do it.
  async function handleDesktopHandsApiRoutes(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/desktop-hands/resume') {
      try { send(res, json({ ok: true, ...await resume() })); }
      catch (error) { send(res, apiFailure('desktop.resume_failed', { code: String(error?.code || 'error') }, 'the note of the stop could not be removed', 500)); }
      return true;
    }
    return false;
  }

  return Object.assign(DesktopHandsHooks, { around, begin, turnEvent, apply, status, resume, handleApiRoutes: handleDesktopHandsApiRoutes });
})();
