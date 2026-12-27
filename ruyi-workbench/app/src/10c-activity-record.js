// The record of what was done, as a person reads it (GET /api/audit?view=record): who started what, what was allowed and by whom, what
// was put in, taken out or taken back. An entry is one line of kind 'act' in the daily log (04 logEvent) and is written only here. Only
// the facts named in FACTS go in, each through its own check: a caller cannot put a path, a command, a title or a key into it, not even
// by mistake. The rest of the log stays what it was ("Technical entries").
// Nobody calls this file by name: it binds what it offers to ActivityHooks, and so stays outside the ring of modules.
const ActivityRecord = (() => {
  // ── What an entry may say ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  // you: the person. earlier: the person, by a choice made before. thread: another thread. assistant: the model working in the thread.
  // nobody: the time ran out, or the turn ended first.
  const WHO = new Set(['you', 'earlier', 'steward', 'schedule', 'ruyi', 'thread', 'assistant', 'nobody']);
  const USES = ['command', 'desktop', 'connector', 'file', 'helper', 'other'];
  const id = v => typeof v === 'string' && /^[\w.:-]{1,100}$/.test(v) ? v : undefined;
  const count = v => Number.isSafeInteger(v) && v > 0 ? v : undefined;
  const flag = v => typeof v === 'boolean' ? v : undefined;
  const time = v => v && Number.isFinite(new Date(v).getTime()) ? new Date(v).toISOString() : undefined;
  const word = (...words) => Object.assign(v => words.includes(v) ? v : undefined, { words });
  // The name of a connector, a skill or one of Ruyi's tools. What could be a path, an address or a sentence is no name.
  const name = v => typeof v === 'string' && /^[\p{L}\p{N}_][\p{L}\p{N}_.@+-]{0,63}$/u.test(v) ? v : undefined;
  const mode = word(...PERMISSION_MODES, 'global');
  const uses = Object.fromEntries(USES.map(key => [key, count]));
  const SWITCHES = { allowOutsideWorkspace: 'outside', allowCommandTools: 'commands', allowDesktopTools: 'desktop', permissionBridge: 'ask', stewardEnabledV1: 'steward',
    stewardExemptDelegationV1: 'steward_allows', stewardAutoActions: 'steward_alone', schedulerEnabledV1: 'schedule', agentTaskPoolPolicy: 'crew_steps', agentRoleOverrides: 'roles',
    autoImportClaudeCodeMcp: 'take_over', enableMcpDropIn: 'drop_in', bridgeExternalToolsToProvider: 'connectors', desktopMcp: 'component', extraClaudeArgs: 'claude_args',
    modelsApiBase: 'claude_service', modelsApiKey: 'claude_service', browserAutomation: 'browser',
    privacyModeV1: 'privacy', privacyTechnicalV1: 'privacy_rules', privacyRulesV1: 'privacy_rules', privacyRuleOverridesV1: 'privacy_rules', credentialEncryptionV1: 'keys' };
  const FACTS = {
    turn_began: { run: id, mode },
    turn: { run: id, mode, began: time, how: word('done', 'incomplete', 'stopped', 'failed', 'silent', 'unsaved', 'broken', 'none'), files: count, ...uses,
      stop: word('you', 'steward', 'time', 'closed', 'away', 'next', 'right') },
    settled: { about: word('permission', 'question', 'plan', 'pool', 'replan'), use: word('look', ...USES),
      how: word('allowed', 'refused', 'answered', 'declined', 'approved', 'rejected', 'late', 'withdrawn', 'closed', 'unknown', 'too_late'), kept: flag },
    thread_mode: { mode },
    thread_desktop: { to: word('on', 'off', 'global') },
    thread_watch: { on: flag },
    thread_folder: {},
    second_folder: { did: word('added', 'read_only', 'removed') },
    thread_skills: {},
    default_mode: { mode },
    tool_always: { name, on: flag },
    tool_level: { name, to: word('read', 'edit', 'exec', 'global') },
    switch: { name: word(...new Set(Object.values(SWITCHES))), on: flag },
    folders: { added: count, removed: count, changed: count },
    keep: { days: count },
    pass: { did: word('given', 'taken'), until: time, use: word('look', ...USES), turnOnly: flag, count },
    schedule: { did: word('added', 'changed', 'on', 'off', 'removed') },
    program: { did: word('added', 'removed') },
    service: { did: word('added', 'changed', 'removed') },
    connector: { did: word('added', 'changed', 'on', 'off', 'removed', 'left_in_kimi'), name },
    component: { did: word('added', 'on', 'off'), name },
    skill: { did: word('added', 'taken_out', 'always', 'on_demand', 'removed'), name, count },
    update: { did: word('added', 'removed') },
    other_programs: { did: word('changed', 'put_back'), files: count },
    old_version: {},
    data: { did: word('backup', 'restore', 'switch', 'home', 'convert', 'remove'), how: word('done', 'failed', 'cancelled') },
    files_back: { files: count, failed: count },
    rewound: { turns: count, files: count, failed: count },
    threads_deleted: { count },
    helper_work: { did: word('merged', 'discarded') },
    crew_began: { run: id, steps: count },
    crew: { run: id, steps: count, how: word('succeeded', 'partial', 'failed', 'stopped'), stop: word('you', 'steward', 'assistant', 'ruyi') },
    steward_did: { tool: name, mode, desktop: flag, watch: flag, action: word('pause', 'resume', 'stop', 'retry_node', 'steer_node') },
  };
  // by: one of WHO, or 'you:steward' for what the person did through the steward (the button it offered, or in so many words).
  function record(by, what, facts = {}) {
    if (!Object.hasOwn(FACTS, what)) return;
    const [who, via] = String(by).split(':'), row = { kind: 'act', what, by: WHO.has(who) ? who : 'unknown', via: via === 'steward' ? via : undefined,
      sessionId: facts.sessionId === STEWARD_SESSION_ID ? undefined : id(facts.sessionId) };   // its conversation is no thread a person can open
    for (const [key, check] of Object.entries(FACTS[what])) row[key] = check(facts[key]);
    logEvent(row);   // what has no value is not written
  }

  // ── What a tool can do ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // By the names all three engines give their tools. 'look' only reads, asks or keeps the model's own notes. Whatever is not named here and
  // is not known to only read counts as 'other': a list that is behind never makes a turn look more harmless than it was.
  const NAMED = new Map(Object.entries({
    command: 'powershell_run script_run shell_start shell_send shell_kill git_commit run_command kill_process Bash PowerShell Shell KillShell KillBash Monitor',
    desktop: 'keyboard_send_keys browser_open office_open desktop_screenshot record_start record_stop',
    file: 'file_write file_edit file_delete file_move file_copy archive_zip archive_unzip http_download Edit Write MultiEdit NotebookEdit WriteFile StrReplaceFile '
      + 'write_file edit_file copy_file move_file delete_file write_document write_excel write_pdf write_pptx excel_beautify excel_chart chart_image image_resize',
    helper: 'orchestrate_agents spawn_agent Task Agent Workflow SendMessage',
    look: 'shell_poll permission_prompt BashOutput TaskOutput TaskList TaskGet TaskCreate TaskUpdate TodoRead NotebookRead EnterPlanMode ExitPlanMode ToolSearch Think ReadMediaFile GetGoal '
      + 'read_file list_directory file_info read_document excel_read pdf_read_pages image_info ocr_image macro_list '
      + 'audit_tail diagnostics safety_info version_info list_processes get_system_info wait get_environment_variable memory_read memory_list sequential_thinking ocr_available_languages',
  }).flatMap(([use, names]) => names.split(' ').map(tool => [tool, use])));
  const KIMI_KINDS = { read: 'look', search: 'look', fetch: 'look', think: 'look', edit: 'file', delete: 'file', move: 'file', execute: 'command' };
  const isDesktopTool = tool => ACC_DESKTOP_WRITE_TOOLS.has(tool) || ACC_DESKTOP_READ_TOOLS.has(tool) || tool.startsWith('browser_');
  function useOf(call) {
    const own = String(call.nativeName || call.name || ''), given = own.startsWith(RUYI_MCP_CLI_TOOL_PREFIX) ? own.slice(RUYI_MCP_CLI_TOOL_PREFIX.length) : own;
    const tool = String(unwrapToolInvokeCall({ name: given, input: call.input }).name);
    if (Object.hasOwn(NATIVE_TOOL_TIER, tool)) return nativeToolTier(tool) === 'read' ? 'look' : NAMED.get(tool) || 'other';
    const [, server, bare] = /^(?:mcp__)?([\w-]+?)__([\w.-]+)$/.exec(tool) || [];
    if (server) return sanitizeServerId(server) !== sanitizeServerId(DESKTOP_MCP_SERVER_ID) ? 'connector' : isDesktopTool(bare) ? 'desktop' : NAMED.get(bare) || 'other';
    return LOOKING_TOOLS.has(tool) ? 'look' : NAMED.get(tool) || KIMI_KINDS[call.kind] || 'other';
  }
  function usedBy(calls) {
    const used = {};
    for (const call of calls || []) { const use = useOf(call || {}); if (use !== 'look') used[use] = (used[use] || 0) + 1; }
    return used;
  }

  // ── Turns ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // 10 runSessionTurn opens one before it hands over to an engine and closes it after, whatever became of the engine. In between, the end
  // of the turn (10b) leaves what it knows on the owner of the run. A beginning without an end is a turn that Ruyi itself did not survive.
  const running = new Set(), STARTERS = { http: 'you', steward: 'steward', scheduler: 'schedule', agent_wake: 'ruyi', thread_relay: 'thread' };
  const STOPPED = { scheduler_timeout: 'time', shutdown: 'closed', disconnected: 'away', superseded: 'next', deleted: 'you', rewind: 'you', scheduler_authority_revoked: 'right' };
  function turnBegins({ session, source, body, driverAuto, owner }) {
    if (session.kind === 'steward') return { over() { /* told by what the steward does */ } };
    const by = driverAuto ? 'ruyi' : STARTERS[source];
    const facts = { sessionId: session.id, run: makeId('turn'), mode: body.permissionMode || undefined }, began = nowIso(), seq = Number(session.turnSeq) || 0;
    owner.did = null; running.add(facts.run);
    record(by, 'turn_began', facts);
    return { over() {
      const did = owner.did || { how: Number(session.turnSeq) > seq ? 'broken' : 'none' }, reason = String(owner.stopReason || '');
      const stop = /^(?:stopped|broken)$/.test(did.how) ? owner.stoppedBy || (reason.startsWith('mission_') ? 'you' : STOPPED[reason]) : undefined;
      record(by, 'turn', { ...facts, began, stop, ...did });
      running.delete(facts.run);
    } };
  }
  function turnDid(turn, summary, end) {
    if (!turn.executionOwner) return;
    const how = end.unsaved ? 'unsaved' : turn.idleMs ? 'silent' : turn.stopped ? 'stopped' : !end.ok ? 'failed' : turn.incomplete?.reason ? 'incomplete' : 'done';
    turn.executionOwner.did = { how, files: summary.filesChanged.length, ...usedBy(turn.toolCalls) };
  }

  // A crew keeps its id when it goes on or does a step again; here each of these is one of its own. What another thread passed on is run
  // the same way, but it is a turn of this thread and no crew.
  const isCrew = run => run.kind !== 'existing_thread_relay';
  function crewBegan(live, by) {
    if (!isCrew(live.run)) return;
    live.recordRun = makeId('crew');
    record(by, 'crew_began', { sessionId: live.run.sessionId, run: live.recordRun, steps: live.run.nodes.length });
  }
  function crewEnded(live, by) {
    if (isCrew(live.run)) record(by, 'crew', { sessionId: live.run.sessionId, run: live.recordRun, steps: live.run.nodes.length, how: live.run.status, stop: String(live.stopBy || '').split(':')[0] });
  }

  // ── Requests and questions ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const ENDS = { allowed: 'allowed', denied: 'refused', answered: 'answered', cancelled: 'declined', approved: 'approved', rejected: 'rejected',
    expired: 'withdrawn', cancelled_restart: 'closed', indeterminate: 'unknown' };
  const decidedIds = new Set();
  // row: the whole entry in the book of decisions (02); tooLate: allowed, but the right behind it was gone by then; kept: allowed for the
  // whole thread. who: named by the caller where decidedBy says less than is known.
  function decided(row, who) {
    if (!row || row.choose || !ENDS[row.status] || decidedIds.has(row.id)) return;   // choose: a card that asks for a model (13bw) is no question that somebody answered
    if (decidedIds.size > 500) decidedIds.clear();
    decidedIds.add(row.id);   // a request that is cleared while it is being answered can be settled twice; the first is what happened
    const person = { user: who || 'you', steward: who || 'steward' }[row.decidedBy] || 'nobody', plan = row.type === 'question' && (row.questions || []).some(one => one?.id === 'kimi_plan');
    const how = row.tooLate ? 'too_late' : person !== 'nobody' || ['cancelled_restart', 'indeterminate'].includes(row.status) ? ENDS[row.status] : row.decidedBy === 'timeout' ? 'late' : 'withdrawn';
    const use = useOf({ name: row.toolName, input: row.input });   // Kimi asks under a free title; then the kind of right it asks for says more
    record(person, 'settled', { sessionId: row.sessionId, about: plan ? 'plan' : row.type, how, kept: row.kept === true || undefined, use: row.type !== 'permission' ? undefined : use === 'other' && { read: 'look', edit: 'file' }[row.tier] || use });
  }

  // ── What is allowed, what is put in ─────────────────────────────────────────────────────────────────────────────────────────────────
  const SWITCHED_ON = { desktopMcp: v => v?.enabled !== false, agentTaskPoolPolicy: v => v === 'auto-capped', privacyModeV1: v => v !== 'off' };
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const byKey = (list, key) => new Map((Array.isArray(list) ? list : []).filter(Boolean).map(item => [String(typeof item === 'string' ? item : item[key] || ''), item]));
  // Every change of the settings passes 01 mutateConfig, whoever made it: the page, the steward, a tool, Ruyi at its start.
  function settingsChanged(before, after, by) {
    const switched = new Map();   // neither on nor off: something about it was changed
    for (const [key, name] of Object.entries(SWITCHES)) {
      const state = config => (SWITCHED_ON[key] ? SWITCHED_ON[key](config[key]) : name === 'privacy_rules' ? null : config[key]);
      if (!same(before[key], after[key])) switched.set(name, state(before) === state(after) ? undefined : state(after));
    }
    for (const [name, on] of switched) record(by, 'switch', { name, on });
    if (!same(before.permissionMode, after.permissionMode)) record(by, 'default_mode', { mode: after.permissionMode });
    if (!same(before.storagePolicy?.logsKeepDays, after.storagePolicy?.logsKeepDays)) record(by, 'keep', { days: normalizeStoragePolicy(after.storagePolicy).logsKeepDays });
    for (const name of new Set([...Object.keys(before.toolAllowRules || {}), ...Object.keys(after.toolAllowRules || {})])) {
      const on = after.toolAllowRules?.[name] === 'allow';
      if (on !== (before.toolAllowRules?.[name] === 'allow')) record(by, 'tool_always', { name, on });
    }
    for (const name of new Set([...Object.keys(before.bridgedToolTiers || {}), ...Object.keys(after.bridgedToolTiers || {})])) {
      if (!same(before.bridgedToolTiers?.[name], after.bridgedToolTiers?.[name])) record(by, 'tool_level', { name, to: after.bridgedToolTiers?.[name] || 'global' });
    }
    // Folders: how many, never which.
    const folders = { added: 0, removed: 0, changed: 0 };
    for (const [list, key] of [['workspaces', 'path'], ['additionalDirectories', 'path']]) {
      const was = byKey(before[list], key), is = byKey(after[list], key), rights = row => [row?.read, row?.write, row?.execute];
      for (const [folder, row] of is) if (!was.has(folder)) folders.added++; else if (!same(rights(was.get(folder)), rights(row))) folders.changed++;
      for (const folder of was.keys()) if (!is.has(folder)) folders.removed++;
    }
    if (folders.added || folders.removed || folders.changed) record(by, 'folders', folders);
    const was = byKey(before.externalMcpServers, 'id'), is = byKey(after.externalMcpServers, 'id'), on = row => row.enabled !== false;
    for (const [name, row] of is) {
      const old = was.get(name);
      if (!old) record(by, 'connector', { did: 'added', name });
      else if (on(old) !== on(row)) record(by, 'connector', { did: on(row) ? 'on' : 'off', name });
      else if (!same({ ...old, label: '' }, { ...row, label: '' })) record(by, 'connector', { did: 'changed', name });
    }
    for (const name of was.keys()) if (!is.has(name)) record(by, 'connector', { did: 'removed', name });
    const lists = config => [new Set(config.toolbox?.seen || []), new Set(config.toolbox?.disabled || [])], [[seenBefore, offBefore], [seenNow, offNow]] = [lists(before), lists(after)];
    for (const name of seenNow) if (!seenBefore.has(name)) record(by, 'component', { did: 'added', name });
    for (const name of new Set([...offBefore, ...offNow])) if (offBefore.has(name) !== offNow.has(name)) record(by, 'component', { did: offNow.has(name) ? 'off' : 'on', name });
    const services = config => new Map((config.providers || []).filter(row => row?.id && !String(row.id).startsWith('toolbox-')).map(row => [row.id, [row.baseUrl, row.apiKey, row.extraHeaders, row.connection]]));
    const [served, serves] = [services(before), services(after)];
    for (const [key, way] of serves) if (!served.has(key)) record(by, 'service', { did: 'added' }); else if (!same(served.get(key), way)) record(by, 'service', { did: 'changed' });
    for (const key of served.keys()) if (!serves.has(key)) record(by, 'service', { did: 'removed' });
    const always = config => new Set((config.residentSkills || []).map(row => String(row?.id || row || '')));
    const [had, has] = [always(before), always(after)];
    for (const name of has) if (!had.has(name)) record(by, 'skill', { did: 'always', name });
    for (const name of had) if (!has.has(name)) record(by, 'skill', { did: 'on_demand', name });
  }
  // The same for one thread: 02 updateSessionMeta takes this before and after it applies a change.
  const threadRights = head => ({ mode: sessionPermissionModeOf(head) || 'global', desktop: { true: 'on', false: 'off' }[sessionDesktopToolsOf(head)] || 'global', watch: stewardWatchOf(head), folder: head.cwd });
  function threadChanged(sessionId, was, head, by) {
    if (!was || String(by).startsWith('steward')) return;   // told by what the steward did
    const is = threadRights(head);
    if (was.mode !== is.mode) record(by, 'thread_mode', { sessionId, mode: is.mode });
    if (was.desktop !== is.desktop) record(by, 'thread_desktop', { sessionId, to: is.desktop });
    if (was.watch !== is.watch) record(by, 'thread_watch', { sessionId, on: is.watch === true });
    if (was.folder !== is.folder) record(by, 'thread_folder', { sessionId });
  }

  // ── The steward ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Every action it takes passes 13j stewardAppendDecision. What it decided on a request stands among the requests, a
  // turn says itself that the person stopped it, and a proposal is no action.
  const TOLD = new Set([...Object.keys(SWITCHES), 'permissionMode', 'toolAllowRules', 'bridgedToolTiers', 'residentSkills']);   // any change of these is a line
  function stewardDid(row) {
    if (row.mayAct === 'propose' || ['steward_decide', 'user_stop'].includes(row.tool) || row.args.channel === 'answer' || row.args.privacy) return;
    const { permissionMode, capabilities = {}, action, keys } = row.args, tool = String(row.tool);
    if (keys?.length && keys.every(key => TOLD.has(key))) return;   // settings that have a line of their own, by the same person
    // 'user' in the row: asked for in so many words. For the tasks it only says that they are the person's own. pressed: the button that
    // the steward offered, or ('page') one that does the same without it.
    const asked = row.mayAct === 'user' && !tool.startsWith('steward_schedule_');
    const by = row.pressed === 'page' || asked && tool.includes('_panel_') ? 'you' : asked || row.pressed === true ? 'you:steward' : 'steward';
    record(by, 'steward_did', { sessionId: row.targetSessionId, tool, action,
      ...(tool === 'steward_thread_permission' ? { mode: permissionMode, desktop: capabilities.desktop, watch: capabilities.watch } : {}) });
  }

  // ── Reading ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const DAY_FILE = /^workbench-(\d{4}-\d{2}-\d{2})\.ndjson$/, ENOUGH = 60, MOST_DAYS = 14, known = new Map();
  async function dayOf(day) {
    const file = path.join(paths.logs, `workbench-${day}.ndjson`), { mtimeMs, size } = await fsp.stat(file), stamp = mtimeMs + '|' + size;
    if (known.get(day)?.stamp === stamp) return known.get(day).rows;   // the technical entries of a day are many times as much
    const text = (await readWorkbenchLogFile(file)).text, rows = [];
    for (const line of text.split('\n')) {
      if (!line.includes('"kind":"act"')) continue;
      const row = safeJsonParse(redact(line), null);
      if (row && row.kind === 'act' && FACTS[row.what]) rows.push(row);
    }
    if (known.size > 400) known.clear();
    known.set(day, { stamp, rows: rows.reverse() });
    return rows;
  }
  // Whole days, newest first, until there is enough to look at. before: go on with the days before this one. older: where to go on, or ''.
  async function read(config, before) {
    await flushWorkbenchLogs({ allowFailure: true });
    const days = (await fsp.readdir(paths.logs).catch(() => [])).map(file => DAY_FILE.exec(file)?.[1]).filter(Boolean).sort().reverse();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(before || '') ? days.findIndex(day => day < before) : 0, rows = [], ended = new Set();
    const take = found => { for (const row of found) if (row.what === 'turn' || row.what === 'crew') ended.add(row.run); return found; };
    let next = from < 0 ? days.length : from;
    for (const last = next + MOST_DAYS; next < days.length && next < last && rows.length < ENOUGH; next++) {
      try { rows.push(...take(await dayOf(days[next]))); }
      catch { rows.push({ what: 'unreadable', day: days[next] }); }   // one line; the days around it can still be read
    }
    // A turn or a crew can have ended on a later day than it began: the days before this list are looked through as long as one is open.
    const open = () => rows.some(row => /_began$/.test(row.what) && !ended.has(row.run));
    for (let day = from - 1; day >= 0 && open(); day--) take(await dayOf(days[day]).catch(() => []));
    const live = new Set([...activeAgentRuns.values()].map(one => one.recordRun).filter(Boolean));
    const shown = rows.filter(row => row.how !== 'none' && !(/_began$/.test(row.what) && ended.has(row.run)))
      .map(({ kind, run, ...row }) => ({ ...row, ...(/_began$/.test(row.what) ? { running: running.has(run) || live.has(run) } : {}) }));
    const heads = await listSessions().then(rows => PrivacyGateway.displayLabels(rows)).catch(() => null), titles = new Map((heads || []).map(head => [head.id, sessionDisplayTitle(head)])), threads = {};
    for (const { sessionId } of shown) if (sessionId && (titles.has(sessionId) || !heads)) threads[sessionId] = titles.get(sessionId) || '';   // not known is not deleted
    return { ok: true, entries: shown, threads, older: next < days.length ? days[next - 1] : '', keepDays: normalizeStoragePolicy(config.storagePolicy).logsKeepDays };
  }

  // Those who tell something here go on with their own work whatever happens to the record of it.
  const quietly = (what, fallback) => (...args) => { try { return what(...args); } catch (error) { logEvent({ kind: 'act_not_recorded', what: what.name, error: String(error?.message || error).slice(0, 200) }); return fallback; } };
  return Object.freeze({ record: quietly(record), turnBegins: quietly(turnBegins, { over() {} }), turnDid: quietly(turnDid), decided: quietly(decided), settingsChanged: quietly(settingsChanged),
    threadRights: quietly(threadRights), threadChanged: quietly(threadChanged), stewardDid: quietly(stewardDid), crewBegan: quietly(crewBegan), crewEnded: quietly(crewEnded), useOf: quietly(useOf, 'other'), read, FACTS, WHO });
})();
Object.assign(ActivityHooks, ActivityRecord);
