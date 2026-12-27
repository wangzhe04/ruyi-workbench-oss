// Who uses Claude Code here? (plan 167, 引4.) It stays for them exactly as it was; nobody else meets it. The answer is one setting,
// useClaudeCode: null = not looked yet, and until then everything is as for who uses it. It is looked for once, at a start of Ruyi, and
// the first of these that is found says "used":
//
//   chosen     it was chosen by its name, as the default or in a thread. Since 3.5 the setting is true then already (06k and 02). Before, a
//              choice left a mark: the scope of the route in the head of the thread, a model of it, a set key beside an empty default. And
//              where a service has answered in a thread, it did not begin with Claude Code: somebody has changed to it
//   settings   there is something in the settings that only who uses it sets: its path, its address, its arguments. An earlier version may
//              have written the path by itself. That cannot be told apart any more, so it counts: a line too many is better than one that is gone
//   usage      the ledger has a row of it. A row stands there for an answer only, also for one inside of a team, and it stays when the
//              thread is deleted
//   thread     a thread has an answer of it. Kimi Code wrote its answers with the same engine; the type beside it says whose it was
//
// That it is installed says nothing, nor that a thread is made for it: until 3.4 that was what everybody got who chose nothing. Where none
// is found, such threads lose that mark, for nobody chose it; they go by the settings, or wait for a model (02e). And where services are
// there while the settings name none of them, the one that answered last becomes the default (the only one, if none has answered), so that
// the steward and new tasks have one. Until 3.4 the steward stood still then.
//
// A start waits for the answer for a moment only. If it takes longer, the start goes on, and until it is known: nothing goes into the folder of
// Claude Code (claudeFolderIsOurs, 01), a new thread gets no route (02 newSessionEngineRoute), and the page asks again (13 /api/status). What
// cannot be read at the moment proves nothing: then everything is as for who uses it, and it is looked at again at the next start.
const ClaudeCodeUse = (() => {
  const START_WAITS_MS = 250;   // most have few threads and the page knows it at once
  const OWN = ['claudePath', 'modelsApiBase', 'modelsApiKey', 'claudeAuthMode', 'extraClaudeArgs', 'claudeThinkingEffort', 'thinkingBudget', 'betaInterleavedThinking', 'claudePricing', 'engineMode'];
  const SHARED = new Set(['claudeThinkingEffort', 'extraClaudeArgs']);   // until 3.3 one setting for both programs: beside Kimi Code they are his
  const SAID = /"(?:engine":\s*"claude"|source":\s*"claude-cli")/, MARK = /"agentCliType":\s*"claude"/;

  function inSettings(config) {
    if (config.activeProvider === 'claude-cli' || process.env.CLAUDE_CLI_PATH || process.env.WCW_FAKE_CLAUDE) return true;   // the last one is a test that has put a program in its place
    const base = defaultConfig(), set = new Set(config.configExplicitKeysV1), other = key => JSON.stringify(config[key] ?? null) !== JSON.stringify(base[key] ?? null);
    const last = config.lastUsedEngineRoute, kimi = Boolean(retiredTypeOf(config));
    if (isClaudeCodeRoute(last) && (last.model || !config.activeProvider && ['activeProvider', 'agentCliType'].some(key => set.has(key)))) return true;   // chosen, and an empty default said so
    return OWN.some(key => set.has(key) && !(kimi && SHARED.has(key)) && (key === 'claudePath' ? config.claudePath : other(key))) || set.has('model') && Boolean(config.model) && !agentCliRetired(config.agentCliType);
  }
  const read = name => fsp.readFile(path.join(paths.sessions, name), 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  const messagesIn = (text, which) => text.split('\n').filter(line => which.test(line)).map(line => safeJsonParse(line, null));
  const byService = message => message?.role === 'assistant' && Boolean(message.engine === 'openai' || message.providerId);
  async function inThreads(marked) {
    let found = false;
    const files = (await fsp.readdir(paths.sessions).catch(error => { if (error.code === 'ENOENT') return []; throw error; })).filter(name => /^[^_.][^.]*\.(?:json|messages\.ndjson)$/.test(name));
    await mapPool(files, 4, async name => {
      if (found) return;
      const text = await read(name), head = name.endsWith('.json') && (SAID.test(text) || MARK.test(text)) ? safeJsonParse(text, null) : null;   // of version 1, the messages stand in it
      const said = head ? head.messages || [] : SAID.test(text) ? messagesIn(text, SAID) : [], its = head && isClaudeCodeRoute(head.engineRoute);
      if (said.some(claudeCodeAnswered) || its && (head.engineRouteScope === 'thread' || head.engineRoute.model || said.some(byService))) found = true;
      if (its) marked.push(name.slice(0, -5));
    });
    for (const id of marked) if (!found && id !== STEWARD_SESSION_ID) found = messagesIn(await read(id + '.messages.ndjson'), /"engine":\s*"openai"|"providerId"/).some(byService);
    return found;
  }

  async function look() {
    const config = await readConfig({ cliPaths: 'provisional' });
    if (typeof config.useClaudeCode === 'boolean' || configDegraded || config.privacyPolicyRecoveryRequiredV1 === true) return config;
    const marked = [], services = (config.providers || []).filter(stewardChatCapableProvider).map(item => item.id); let why = inSettings(config) ? 'settings' : '', service = services.length === 1 ? services[0] : '';
    if (!why) await forEachUsageRow(0, row => { if (row.engine === 'claude') why = 'usage'; else if (row.kind === 'turn' && row.sessionId !== STEWARD_SESSION_ID && services.includes(row.provider)) service = row.provider; }, { strict: true });
    if (!why && await inThreads(marked)) why = 'thread';
    if (!why) for (const id of marked) await changeSessionHead(id, head => { if (!isClaudeCodeRoute(head.engineRoute) || head.engineRouteScope === 'thread') return false; delete head.engineRoute; delete head.engineRouteScope; });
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
  let sought = null;   // the search, as long as it runs
  return Object.freeze({
    sought: () => sought,
    // The settings as they are once it is known, or null after the short wait of a start: it goes on by itself then.
    atStart(config) {
      if (typeof config.useClaudeCode === 'boolean') return null;
      const looking = look().catch(error => { logEvent({ kind: 'claude_code_use', why: 'unread', error: String(error?.code || error?.message || error).slice(0, 200) }); return null; }).finally(() => { sought = null; });
      sought = looking; return Promise.race([looking, new Promise(resolve => { setTimeout(resolve, START_WAITS_MS, null).unref(); })]);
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

Object.assign(MigrationHooks, { whoUsesClaudeCode: config => ClaudeCodeUse.atStart(config), claudeCodeSought: ClaudeCodeUse.sought, claudeLeftBehind: ClaudeLeftBehind.find, takeClaudeLeftBehind: ClaudeLeftBehind.take });
