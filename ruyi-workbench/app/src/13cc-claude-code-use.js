// Detect Claude Code use once. A named choice, specific settings, usage or an answer keeps it available.
// An automatic route alone proves nothing. Remove it only after the entire scan succeeds. Until then
// new threads follow the settings, sends wait for the result and startup defers writes to the CLI folder.
// If the scan fails, retain access and retry on startup.
const ClaudeCodeUse = (() => {
  const START_WAITS_MS = 250;   // most have few threads and the page knows it at once
  const OWN = ['claudePath', 'modelsApiBase', 'modelsApiKey', 'claudeAuthMode', 'extraClaudeArgs', 'claudeThinkingEffort', 'thinkingBudget', 'betaInterleavedThinking', 'engineMode'];
  const SHARED = new Set(['claudeThinkingEffort', 'extraClaudeArgs']);   // shared with Kimi Code

  function inSettings(config) {
    if (config.activeProvider === 'claude-cli' || isClaudeCodeRoute(config.newThreadRoute) || process.env.CLAUDE_CLI_PATH || process.env.WCW_FAKE_CLAUDE) return true;   // the last one is a test that has put a program in its place
    const base = defaultConfig(), set = new Set(config.configExplicitKeysV1), other = key => JSON.stringify(config[key] ?? null) !== JSON.stringify(base[key] ?? null);
    const last = config.lastUsedEngineRoute, kimi = Boolean(retiredTypeOf(config));
    if (isClaudeCodeRoute(last) && (last.model || !config.activeProvider && ['activeProvider', 'agentCliType'].some(key => set.has(key)))) return true;   // chosen, and an empty default said so
    return OWN.some(key => set.has(key) && !(kimi && SHARED.has(key)) && (key === 'claudePath' ? config.claudePath : other(key))) || set.has('model') && Boolean(config.model) && !agentCliRetired(config.agentCliType);
  }
  async function inThreads(marked, otherDefault) {
    const files = await fsp.readdir(paths.sessions).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const ids = files.filter(name => name.endsWith('.json')).map(name => safeSessionId(name.slice(0, -5))).filter(Boolean);
    let found = false;
    await mapPool(ids, 4, async id => {
      if (found) return;
      const head = JSON.parse(await readSessionHeadText(id)), cli = isClaudeCodeRoute(head.engineRoute);
      if (cli && (head.engineRouteScope === 'thread' || head.engineRoute.model)) { found = true; return; }
      const split = head.storageVersion === SESSION_STORAGE_VERSION, count = split ? head.messageCount : undefined;
      const messages = split ? sessionBodyAbsentAsEmpty(await readSessionBodyFile(sessionBodyPaths(id).messages), count)?.entries : head.messages || [];
      if (!Array.isArray(messages) || messages.length < count) throw new Error('session messages unavailable');
      if (Number.isInteger(count)) messages.length = count;   // Ignore an uncommitted tail as loadSession does.
      // Ctrl+K saved the default without a scope. Keep it over a previous engine or a failed launch that would redirect the thread.
      const keep = cli && id !== STEWARD_SESSION_ID && (!messages.some(m => m?.role === 'assistant') || inferSessionEngineRoute({ messages })
        || messages.some(m => m?.role === 'assistant' && (m.engine === 'openai' || m.providerId || otherDefault && claudeCodeAnswered(m) === false)));
      if (keep || messages.some(claudeCodeAnswered)) found = true;
      else if (cli) marked.push(id);
    });
    return found;
  }

  async function look() {
    const config = await readConfig({ cliPaths: 'provisional' });
    if (typeof config.useClaudeCode === 'boolean' || configDegraded || config.privacyPolicyRecoveryRequiredV1 === true) return config;
    const marked = [], services = (config.providers || []).filter(stewardChatCapableProvider).map(item => item.id); let why = inSettings(config) ? 'settings' : '', service = services.length === 1 ? services[0] : '';
    if (!why) await forEachUsageRow(0, row => { if (row.engine === 'claude') why = 'usage'; else if (row.kind === 'turn' && row.sessionId !== STEWARD_SESSION_ID && services.includes(row.provider)) service = row.provider; }, { strict: true });
    if (!why && await inThreads(marked, config.activeProvider || config.lastUsedEngineRoute?.providerId || retiredTypeOf(config) || service)) why = 'thread';
    if (!why) for (const id of marked) await withSessionMutateLock(id, async () => {
      let cleared, skip = false;
      const saved = await changeSessionHead(id, head => {
        if (!isClaudeCodeRoute(head.engineRoute) || head.engineRouteScope === 'thread' || head.engineRoute.model || sessionEngineRouteOverrides.has(id)) { skip = true; return false; }
        delete head.engineRoute; delete head.engineRouteScope; cleared = head;
      });
      if (saved) tellThreadChoices(cleared, { engineRoute: null });
      else if (!skip) throw new Error('session route update failed');
    });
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

// Explicit cleanup only. Keep a copy of marked roles and undo settings and connectors that still match the sync records.
const ClaudeLeftBehind = (() => {
  const folder = () => path.join(agentCliHomes().claude, 'agents');
  const managed = text => RUYI_AGENT_FILE_MARKER_RE.test(text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n'));
  async function find() {
    const names = (await fsp.readdir(folder()).catch(() => [])).filter(name => /\.md$/i.test(name)), roles = [];
    for (const name of names) if (managed(await fsp.readFile(path.join(folder(), name), 'utf8').catch(() => ''))) roles.push(name);
    const wrote = safeJsonParse(await fsp.readFile(path.join(paths.data, 'claude-settings-sync.json'), 'utf8').catch(() => ''), null) || {}, has = Object((await readUserJsonObjectForMerge(path.join(agentCliHomes().claude, 'settings.json'))).value);
    const settings = [['model', wrote.model, has.model], ['MAX_THINKING_TOKENS', wrote.maxThinkingTokens, Object(has.env).MAX_THINKING_TOKENS], ['permissions.defaultMode', wrote.defaultMode, Object(has.permissions).defaultMode]].filter(([, ours, now]) => ours && String(now) === ours).map(([name]) => name);
    const { file, servers } = await claudeUserMcpServers(), marks = await claudeHandoverMarks(file), connectors = Object.keys(marks).filter(id => Object.hasOwn(servers, id) && marks[id] === claudeHandoverMark(servers[id]));
    return { roles, settings, connectors };
  }
  async function take() {
    const before = await find(), config = await readConfig(), kept = path.join(paths.data, 'taken-from-claude-code', nowIso().replace(/[:.]/g, '-'));
    const stop = () => lastGoodConfig?.useClaudeCode !== false || configDegraded;
    if (config.useClaudeCode !== false || stop()) return { left: before };
    for (const name of before.roles) {
      await fsp.mkdir(kept, { recursive: true });
      const file = path.join(folder(), name), copy = path.join(kept, name);
      try {
        await fsp.copyFile(file, copy, fs.constants.COPYFILE_EXCL);
        const saved = await fsp.readFile(copy);
        if (managed(saved.toString()) && saved.equals(await fsp.readFile(file)) && !stop()) await fsp.rm(file);
      } catch (error) { logEvent({ kind: 'claude_left_behind', failed: name, code: error.code }); }
    }
    if (before.settings.length && !stop()) await syncClaudeCliSettings({ permissionMode: 'bypass', configExplicitKeysV1: ['permissionMode'] }, true);
    if (before.connectors.length && !stop()) await syncMcpServersToClaudeNow(config, stop, true);
    const left = await find(), count = row => row.roles.length + row.settings.length + row.connectors.length;
    logEvent({ kind: 'claude_left_behind', found: count(before), left: count(left) }); ActivityHooks.record('you', 'other_programs', { did: 'put_back' });
    return { left, ...(before.roles.length ? { kept } : {}) };
  }
  return Object.freeze({ find, take: () => runKeyedChain(claudeMcpSyncChains, 'user', take) });
})();

Object.assign(MigrationHooks, { whoUsesClaudeCode: config => ClaudeCodeUse.atStart(config), claudeCodeSought: ClaudeCodeUse.sought, claudeLeftBehind: ClaudeLeftBehind.find, takeClaudeLeftBehind: ClaudeLeftBehind.take });
