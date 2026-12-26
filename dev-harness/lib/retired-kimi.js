'use strict';
// The Kimi Code bridge (05b, 05c, 05d) is not reached any more (plan 167): its two rows (01f, 05) say "retired". Its code goes in the next
// step, together with this file. Until then some unit tests use it as the second command line engine, with a program of their own: the
// rules they check (what a stop leaves behind, words that nobody has read yet) hold for every engine. They load server.js with the two
// rows as they were:
//   loadServerInternals([...], { transform: withKimi })
// Only a test can do that, inside its own process. Nothing here is part of Ruyi, and a server that is started never sees it.
const TYPE_ROW = String.raw`  kimi: Object.freeze({
    id: 'kimi', label: 'Kimi Code', pathKey: 'kimiPath', detectedKey: 'detectedKimiPath', streaming: true, interactive: true, mcp: 'user-config', retired: false,
    installCandidates({ env, home, join }) {
      const npmDir = home && join(home, 'AppData', 'Roaming', 'npm');
      return [
        env.KIMI_CLI_PATH, 'kimi.cmd', 'kimi.exe', 'kimi',
        npmDir && join(npmDir, 'kimi.cmd'),
        home && join(home, '.local', 'bin', 'kimi.exe'),
        home && join(home, '.local', 'bin', 'kimi'),
      ].filter(Boolean);
    },
    detectPath: cliHost => cliHost.detectFromInstallCandidates('kimi'),
    prepareSpawn(cliHost, command, argv, at) {
      const entry = cliHost.resolveKimiNpmEntry(command, at);
      const nodeExe = cliHost.bundledNodeExe();
      if (entry && nodeExe) return { command: nodeExe, args: [entry, ...argv], opts: {} };
      return batchSafeSpawn(command, argv, at);
    },
    syncMcpManifest: (cliHost, config) => cliHost.syncMcpServersToKimi(config),
    holdsMcpManifest: async cliHost => (await cliHost.kimiMcpManagedIds()).size > 0,
  }),
`;
const ADAPTER_ROW = String.raw`  kimi: Object.freeze({
    id: 'kimi',
    interactive: () => false,
    slashCommandVerbatim: true,
    buildArgs: async () => [],
    resumeArgs: nativeSessionId => ['--session', nativeSessionId],
    extraArgs: () => [],
    prepareSpawn: (command, args, at) => prepareAgentCliSpawn('kimi', command, args, at),
    cmdLineBudget: () => 0,
    appendSystemPromptFlag: '',
    runPreparedTurn: context => runKimiAcpTurnPrepared(context),
    buildAgentDefinitions: async () => ({ definitions: {}, roles: [], omitted: [] }),
    buildEnv: (config, common) => ({ ...process.env, ...common }),
    async beforeSpawn(config, onEvent) {
      if (config.includeWorkbenchMcp) await syncMcpServersToKimi(config);
      await syncKimiTurnPreferences(config).catch(error => onEvent({ type: 'stderr', text: '[Kimi 设置同步] ' + ((error && error.message) || error) }));
    },
    thinkingEffortLabel: () => 'cli-managed',
    watchSideChannel: (session, onEvent) => (session.claudeSessionId
      ? watchKimiWire(session.claudeSessionId, onEvent, session.kimiContextStatus && session.kimiContextStatus.contextWindow)
      : () => {}),
    promptViaStdin: false,
    isNativeAgentTool: () => false,
    parseEvent: evt => parseKimiStreamJsonEvent(evt),
    isResumeMissingError: () => false,
    syncPostTurnUsage: (session, config, onEvent) => (session.claudeSessionId ? syncKimiSessionUsage(session, config, onEvent) : Promise.resolve(null)),
    turnUsageRows: () => [],
    nativeAskUserQuestion: true,
    modelCatalog: Object.freeze({
      offline: config => kimiModelList(config),
      async discover(config) {
        const discovered = await discoverKimiModels(config);
        return { ...discovered, engine: 'claude', agentCliType: 'kimi', proxyCount: discovered.discoveredCount || 0 };
      },
    }),
    contextStatus: Object.freeze({
      probeWindow: (config, model) => kimiContextWindow(config, model),
      read: (config, session) => kimiSessionStatus(config, session.claudeSessionId, session.claudeSessionModel),
      apply: (session, status) => applyKimiStatusToSession(session, status),
      usage: status => kimiUsageFromStatus(status),
    }),
    nativeCompact: Object.freeze({
      mode: 'kimi-native',
      run: (sessionId, config, trigger, onEvent) => runKimiCompact(sessionId, config, trigger, onEvent),
    }),
  }),
`;
function withKimi(source) {
  for (const [start, row] of [["  kimi: Object.freeze({\n    id: 'kimi', label:", TYPE_ROW], ["  kimi: Object.freeze({\n    id: 'kimi',\n", ADAPTER_ROW]]) {
    const from = source.indexOf(start), end = source.indexOf('\n  }),\n', from) + '\n  }),\n'.length;
    if (from < 0 || source.indexOf(start, from + 1) >= 0) throw new Error('withKimi: a row was not found, or twice');
    source = source.slice(0, from) + row + source.slice(end);
  }
  return source;
}
module.exports = { withKimi };
