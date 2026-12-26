// What Ruyi wrote into the settings of Kimi Code is taken back (plan 167, 1.3). Until 3.3 it put its own tools and the connectors into
// ~/.kimi-code/mcp.json, and <data>/kimi-mcp-sync.json lists their names with what stood there before - not what was written. So every
// entry is compared with the one Ruyi would write now: it is ours if it starts Ruyi's own program or says the same. Then what stood
// there before comes back. Everything else stays as it is, and its name goes into the record of what was done.
//
//   Looked at at every start, by the list and not by a mark "done": who goes back to 3.3 and returns has a new list, and it is taken
//   back again. A list that is done is empty.
//   A list from somewhere else says nothing about this computer: the data was restored from a backup or moved after the list was
//   written, or it names another place. Then nothing is touched.
//   The file is not there, or cannot be read as settings: nothing is touched, and none is made. A copy of it is put beside it first.
const KimiLeftovers = (() => {
  const LIST = 'kimi-mcp-sync.json', isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const target = () => path.join(agentCliHomes().kimi, 'mcp.json');

  // As 3.3 wrote them (01 syncMcpServersToKimiNow), without Ruyi's own server: that one is known by what it starts.
  async function wouldWrite(config) {
    const entries = {};
    await ensureDesktopMcpWarm(config);
    addExternalMcpServersToMap(entries, config);
    for (const server of resolveExternalMcpServers(config)) {
      const entry = entries[server.id]; if (!entry) continue;
      for (const key of ['startupTimeoutMs', 'toolTimeoutMs', 'enabledTools', 'disabledTools']) if (server[key] !== undefined) entry[key] = server[key];
      if (server.bearerTokenEnvVar) entry.bearerTokenEnvVar = server.bearerTokenEnvVar;
      if (server.id !== DESKTOP_MCP_SERVER_ID) continue;
      entry.startupTimeoutMs = Math.max(Number(entry.startupTimeoutMs) || 0, 60000);
      entry.toolTimeoutMs = Math.max(Number(entry.toolTimeoutMs) || 0, 650000);
    }
    return entries;
  }
  // The variables that Ruyi blanks in every entry depend on the process that wrote it, the hidden tools on the switches of that day.
  function plain({ type, env, args, ...rest }) {
    const own = Object.entries(isObject(env) ? env : {}).filter(([key, value]) => !(value === '' && bridgedEnvKeyStripped(key)) && key !== 'ACC_HIDE_TOOLS');
    return { ...rest, args: args || [], env: Object.fromEntries(own) };
  }
  // Every version of Ruyi lies in a folder of its own, so an entry names the folder of the version that wrote it. Under the names that
  // are only Ruyi's (its server, the desktop component, the components it finds by itself) that folder may stand in `cwd`, and it may be
  // gone since: then the entry starts nothing any more, and it is still ours.
  const onlyOurs = id => isRuyiMcpServerId(id) || isToolboxServerId(id) || id === DESKTOP_MCP_SERVER_ID;
  function startsRuyi(id, { command, args, cwd }) {
    const places = [command, ...(Array.isArray(args) ? args : []), ...(onlyOurs(id) ? [cwd] : [])].filter(place => typeof place === 'string' && path.isAbsolute(place));
    return places.some(place => findRuyiPackageRootFor(place)) || onlyOurs(id) && places.some(place => !fs.existsSync(place));
  }
  const isOurs = (id, have, want) => isObject(have) && (startsRuyi(id, have) || isObject(want) && require('node:util').isDeepStrictEqual(plain(have), plain(want)));

  async function writtenHere(list, file) {
    if (list.place && list.place !== claudeHandoverPlace(target())) return false;
    // A restore and a move put the old files there with their old times and write this one afterwards (13bn, 13bo).
    const [moved, written] = await Promise.all([path.join(paths.data, 'data-origin-v1.json'), file].map(one => fsp.stat(one).then(stat => stat.mtimeMs, () => 0)));
    return !moved || written > moved;
  }

  async function takeBack(config) {
    const file = path.join(paths.data, LIST), done = { restored: [], kept: [] };
    if (!fs.existsSync(file) || configDegraded || config.privacyPolicyRecoveryRequiredV1 === true) return done;   // settings that could not be read say nothing about what was written
    const list = await readJsonForUpdate(file, isObject), ids = Array.isArray(list?.managedIds) ? list.managedIds.map(String) : [];
    if (!ids.length) return done;
    if (!await writtenHere(list, file)) { logEvent({ kind: 'kimi_leftovers', skipped: 'other_place' }); return done; }
    const settings = target(), before = isObject(list.previous) ? list.previous : {}, wanted = await wouldWrite(config);
    for (let attempt = 0; attempt < 3; attempt++) {
      const text = await fsp.readFile(settings, 'utf8').catch(() => null), current = text === null ? null : safeJsonParse(text, null);
      if (!isObject(current) || current.mcpServers !== undefined && !isObject(current.mcpServers)) { logEvent({ kind: 'kimi_leftovers', skipped: text === null ? 'no_file' : 'unreadable' }); return done; }
      const servers = { ...current.mcpServers }, there = ids.filter(id => Object.hasOwn(servers, id));
      done.restored = there.filter(id => isOurs(id, servers[id], wanted[id])); done.kept = there.filter(id => !done.restored.includes(id));
      for (const id of done.restored) if (Object.hasOwn(before, id) && before[id] != null) servers[id] = before[id]; else delete servers[id];
      if (done.restored.length) {
        done.copy = `${settings}.bak-ruyi-${nowIso().replace(/[:.]/g, '-')}`;
        await fsp.writeFile(done.copy, text, { flag: 'wx', mode: 0o600 });
        if (await fsp.readFile(settings, 'utf8') !== text) { await fsp.rm(done.copy, { force: true }); continue; }   // somebody wrote to it just now: look again
        await atomicWriteJson(settings, JSON.stringify({ ...current, mcpServers: servers }, null, 2));
      }
      // The place stays in it when 3.3 writes the next one: it keeps what it does not know.
      await atomicWriteJson(file, JSON.stringify({ managedIds: [], previous: {}, place: claudeHandoverPlace(settings) }, null, 2));
      logEvent({ kind: 'kimi_leftovers', ...done });
      if (done.restored.length) ActivityHooks.record('ruyi', 'other_programs', { did: 'put_back' });
      for (const name of done.kept) ActivityHooks.record('ruyi', 'connector', { did: 'left_in_kimi', name });
      return done;
    }
    return { restored: [], kept: [] };
  }
  // On the chain that the writer of 3.3 used, which a pause for maintenance waits for (13ag).
  return Object.freeze({ takeBack: config => runKeyedChain(connectorFileChains, target(), () => takeBack(config)) });
})();

MigrationHooks.takeBackFromKimi = config => KimiLeftovers.takeBack(config).catch(error => { logEvent({ kind: 'kimi_leftovers', skipped: String(error?.code || error?.message || error).slice(0, 200) }); return null; });
