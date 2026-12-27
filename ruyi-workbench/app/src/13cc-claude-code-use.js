// Who uses Claude Code here? (plan 167, 引4.) It stays for them exactly as it was; nobody else meets it. The answer is one setting,
// useClaudeCode: null = not looked yet, and until then everything is as for who uses it. It is looked for once, at a start of Ruyi, and
// the first of these that is found says "used":
//
//   chosen     it was chosen by its name, as the default or in a thread (the setting is true already, 06k and 02)
//   settings   there is something in the settings that only who uses it sets: its path, its address, its arguments. An earlier version may
//              have written the path by itself. That cannot be told apart any more, so it counts: a line too many is better than one that is gone
//   usage      the ledger has a row of it. A row stands there for an answer only, also for one inside of a team, and it stays when the
//              thread is deleted
//   thread     a thread has an answer of it. Kimi Code wrote its answers with the same engine; the type beside it says whose it was
//
// That it is installed says nothing, nor that a thread is made for it: until 3.4 that was what everybody got who chose nothing. Where none
// is found, such threads lose that mark, for nobody chose it; they go by the settings, or wait for a model (02e). And where services are
// there while the settings name none of them, the one that answered last becomes the default (the only one, if none has answered): until 3.4
// the steward went by the first of the list then, and he must not stand still because Claude Code no longer fills that place.
// What cannot be read at the moment proves nothing: then it is looked at again at the next start.
const ClaudeCodeUse = (() => {
  const START_WAITS_MS = 250;   // most have few threads and the page knows it at once. The others go on without waiting, as before.
  const OWN = ['claudePath', 'modelsApiBase', 'modelsApiKey', 'claudeAuthMode', 'extraClaudeArgs', 'claudeThinkingEffort', 'thinkingBudget', 'betaInterleavedThinking', 'claudePricing', 'engineMode'];
  const SAID = /"(?:engine":\s*"claude"|source":\s*"claude-cli")/, MARK = /"agentCliType":\s*"claude"/;

  function inSettings(config) {
    if (config.activeProvider === 'claude-cli' || process.env.CLAUDE_CLI_PATH || process.env.WCW_FAKE_CLAUDE) return true;   // the last one is a test that has put a program in its place
    const base = defaultConfig(), set = new Set(config.configExplicitKeysV1), other = key => JSON.stringify(config[key] ?? null) !== JSON.stringify(base[key] ?? null);
    return OWN.some(key => set.has(key) && (key === 'claudePath' ? config.claudePath : other(key))) || set.has('model') && Boolean(config.model) && !agentCliRetired(config.agentCliType);
  }
  // An answer, not the report of a start that failed: a turn that broke off (not signed in, a wrong address) proves no use.
  function answeredBy(message) {
    if (message?.role !== 'assistant' || (message.engine ? message.engine !== 'claude' : message.source !== 'claude-cli')) return false;
    if (normalizeAgentCliType(message.agentCliType) !== 'claude' || /^kimi-/.test(message.source)) return false;
    return message.source === 'aborted' ? Boolean(String(message.content || '').trim()) : !message.exitCode;
  }
  async function inThreads(marked) {
    let found = false;
    const files = (await fsp.readdir(paths.sessions).catch(error => { if (error.code === 'ENOENT') return []; throw error; })).filter(name => /^[^_.][^.]*\.(?:json|messages\.ndjson)$/.test(name));
    await mapPool(files, 4, async name => {
      if (found) return;
      const text = await fsp.readFile(path.join(paths.sessions, name), 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
      const head = name.endsWith('.json') && (SAID.test(text) || MARK.test(text)) ? safeJsonParse(text, null) : null;   // of version 1, the messages stand in it
      const said = head ? head.messages || [] : SAID.test(text) ? text.split('\n').filter(line => SAID.test(line)).map(line => safeJsonParse(line, null)) : [];
      if (said.some(answeredBy)) found = true;
      if (head && isClaudeCodeRoute(head.engineRoute)) marked.push(name.slice(0, -5));
    });
    return found;
  }

  async function look() {
    const config = await readConfig({ cliPaths: 'provisional' });
    if (typeof config.useClaudeCode === 'boolean' || configDegraded || config.privacyPolicyRecoveryRequiredV1 === true) return config;
    const marked = [], services = (config.providers || []).filter(stewardChatCapableProvider).map(item => item.id); let why = inSettings(config) ? 'settings' : '', service = services.length === 1 ? services[0] : '';
    if (!why) await forEachUsageRow(0, row => { if (row.engine === 'claude') why = 'usage'; else if (row.kind === 'turn' && row.sessionId !== STEWARD_SESSION_ID && services.includes(row.provider)) service = row.provider; }, { strict: true });
    if (!why && await inThreads(marked)) why = 'thread';
    if (!why) for (const id of marked) await changeSessionHead(id, head => { if (!isClaudeCodeRoute(head.engineRoute)) return false; delete head.engineRoute; delete head.engineRouteScope; });
    if (!why && marked.length) await invalidateSessionIndex();
    const written = await mutateConfig(current => {
      if (typeof current.useClaudeCode === 'boolean') return { abort: 'chosen' };   // by the person, in the meantime
      current.useClaudeCode = Boolean(why);
      if (!why && isClaudeCodeRoute(current.lastUsedEngineRoute)) current.lastUsedEngineRoute = null;
      if (!why && service && !current.activeProvider && !agentCliRetired(current.agentCliType) && (current.providers || []).some(item => item.id === service)) {
        current.activeProvider = service; if (!current.lastUsedEngineRoute) rememberLastUsedEngineRouteInConfig(current, sessionEngineRouteFromConfig(current));
      }
    });
    if (written.ok) logEvent({ kind: 'claude_code_use', used: Boolean(why), why: why || 'nothing', threads: why ? 0 : marked.length });
    return written.config;
  }
  return Object.freeze({
    // The settings as they are once it is known, or null after the short wait of a start: it goes on by itself then.
    atStart(config) {
      if (typeof config.useClaudeCode === 'boolean') return null;
      const looking = look().catch(error => { logEvent({ kind: 'claude_code_use', why: 'unread', error: String(error?.code || error?.message || error).slice(0, 200) }); return null; });
      return Promise.race([looking, new Promise(resolve => { setTimeout(resolve, START_WAITS_MS, null).unref(); })]);
    },
  });
})();

// Until 3.4 every start wrote into the folder of Claude Code, also for who never used it here: the roles, some values of its settings, the
// connectors. Nothing is written there any more, and what is there stays, for he may use Claude Code without Ruyi, and with these. The settings
// show what it is, and one button takes it out: only what Ruyi can prove to be its own, and nothing on its own account.
//   roles       files with the mark that every start wrote over anyway. They go into a folder of the data and are not lost
//   settings    values that are still the ones noted in claude-settings-sync.json; what stood there before comes back
//   connectors  entries that are still exactly what was handed over (01 claudeHandoverMarks). Its program takes them out, so it has to be there
const ClaudeLeftBehind = (() => {
  const folder = () => path.join(agentCliHomes().claude, 'agents');
  async function find() {
    const names = (await fsp.readdir(folder()).catch(() => [])).filter(name => /\.md$/i.test(name)), roles = [];
    for (const name of names) if (RUYI_AGENT_FILE_MARKER_RE.test((await fsp.readFile(path.join(folder(), name), 'utf8').catch(() => '')).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'))) roles.push(name);
    const wrote = safeJsonParse(await fsp.readFile(path.join(paths.data, 'claude-settings-sync.json'), 'utf8').catch(() => ''), null) || {}, has = Object((await readUserJsonObjectForMerge(path.join(agentCliHomes().claude, 'settings.json'))).value);
    const settings = [['model', wrote.model, has.model], ['MAX_THINKING_TOKENS', wrote.maxThinkingTokens, Object(has.env).MAX_THINKING_TOKENS], ['permissions.defaultMode', wrote.defaultMode, Object(has.permissions).defaultMode]].filter(([, ours, now]) => ours && String(now) === ours).map(([name]) => name);
    const { file, servers } = await claudeUserMcpServers(), marks = await claudeHandoverMarks(file), connectors = Object.keys(marks).filter(id => Object.hasOwn(servers, id) && marks[id] === claudeHandoverMark(servers[id]));
    return { roles, settings, connectors };
  }
  async function take() {
    const config = await readConfig(), before = await find(), kept = path.join(paths.data, 'taken-from-claude-code', nowIso().replace(/[:.]/g, '-'));
    if (config.useClaudeCode !== false) return { left: before };   // it is used: these are wanted
    for (const name of before.roles) {
      await fsp.mkdir(kept, { recursive: true });
      await fsp.copyFile(path.join(folder(), name), path.join(kept, name)).then(() => fsp.rm(path.join(folder(), name))).catch(error => logEvent({ kind: 'claude_left_behind', failed: name, code: error.code }));
    }
    if (before.settings.length) await syncClaudeCliSettings({ permissionMode: 'bypass', configExplicitKeysV1: ['permissionMode'] });   // with nothing of its own to write, it takes back what it wrote
    if (before.connectors.length) await runKeyedChain(claudeMcpSyncChains, 'user', () => syncMcpServersToClaudeNow({ ...config, takeAllOut: true }, () => false));
    const left = await find(), count = row => row.roles.length + row.settings.length + row.connectors.length;
    logEvent({ kind: 'claude_left_behind', found: count(before), left: count(left) }); ActivityHooks.record('you', 'other_programs', { did: 'put_back' });
    return { left, ...(before.roles.length ? { kept } : {}) };
  }
  return Object.freeze({ find, take });
})();

Object.assign(MigrationHooks, { whoUsesClaudeCode: config => ClaudeCodeUse.atStart(config), claudeLeftBehind: ClaudeLeftBehind.find, takeClaudeLeftBehind: ClaudeLeftBehind.take });
