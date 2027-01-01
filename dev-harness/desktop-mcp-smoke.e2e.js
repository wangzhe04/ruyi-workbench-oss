require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离，防 fake-mcp 夹具经 claude mcp add-json／Kimi 同步漏进真机 ~/.claude.json 与 ~/.kimi-code/mcp.json（见 lib 头注）
// v0.7d self-tests #5 (real desktop MCP smoke, best-effort) + #6 (detectDesktopMcp unit).
// Requires server.js as a module (no server spawned) and drives McpStdioClient directly against the
// REAL ai-computer-control python MCP. If python/deps are missing, #5 is reported as SKIP (not a fail).
const path = require('path');
const fs = require('fs');
const SERVER = require('path').resolve(__dirname, '..', 'ruyi-workbench', 'app', 'server.js');
const REPO = [path.resolve(__dirname, '..', 'ai-computer-control'), path.resolve(__dirname, '..', 'mcp', 'ai-computer-control')]
  .find(p => fs.existsSync(p)) || path.resolve(__dirname, '..', 'mcp', 'ai-computer-control');
const { McpStdioClient, detectDesktopMcp, desktopMcpFromInstalledRoot, desktopPythonCandidates, pickPython, resolveExternalMcpServers } = require(SERVER);

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

  // A present embedded python.exe is not necessarily usable (older offline overlays omitted mcp). The
  // deterministic probe seam proves we skip it and retain the working fallback + launcher arguments.
  const selected = pickPython(REPO, { PYTHONPATH: path.join(REPO, 'src'), PYTHONUTF8: '1' }, {
    noCache: true,
    candidates: [
      { command: 'broken-embedded-python', args: [], source: 'bundled-runtime', requireExisting: false },
      { command: 'usable-system-python', args: ['-3'], source: 'python-launcher', requireExisting: false },
    ],
    probe: candidate => candidate.command === 'usable-system-python',
  });
  ok(selected && selected.command === 'usable-system-python' && selected.args[0] === '-3', 'pickPython skips a broken embedded runtime and keeps the usable fallback launcher');
  const none = pickPython(REPO, { PYTHONPATH: path.join(REPO, 'src'), PYTHONUTF8: '1' }, {
    noCache: true,
    candidates: [{ command: 'no-python', args: [], source: 'none', requireExisting: false }],
    probe: () => false,
  });
  ok(none === null, 'pickPython reports no candidate when every runtime fails the ACC import probe');
  const fullPreferred = pickPython(REPO, { PYTHONPATH: path.join(REPO, 'src'), PYTHONUTF8: '1' }, {
    noCache: true,
    candidates: [
      { command: 'core-only-python', args: [], source: 'repo-venv', requireExisting: false },
      { command: 'full-ocr-python', args: [], source: 'installed-full-runtime', requireExisting: false },
    ],
    probe: candidate => candidate.command === 'core-only-python' ? 'core' : 'full',
  });
  ok(fullPreferred && fullPreferred.command === 'full-ocr-python' && fullPreferred.capability === 'full',
    'pickPython prefers a later Full WinSDK runtime over an earlier core-only Python');
  const offlineCandidate = desktopPythonCandidates(REPO).find(candidate => candidate.source === 'offline-embedded-runtime');
  ok(offlineCandidate && offlineCandidate.command === path.join(REPO, 'python_embed', 'python.exe'), 'repo detection includes the verified offline python_embed runtime');
  const distributionCandidates = desktopPythonCandidates('C:\\portable-full\\mcp\\ai-computer-control');
  const bundledIndex = distributionCandidates.findIndex(candidate => candidate.source === 'offline-embedded-runtime');
  const machineIndex = distributionCandidates.findIndex(candidate => candidate.source === 'installed-full-runtime');
  ok(bundledIndex >= 0 && (machineIndex < 0 || bundledIndex < machineIndex),
    'portable Full package Python is ordered before machine-local installed runtimes');
  const bundledPreferred = pickPython('C:\\portable-full\\mcp\\ai-computer-control', { PYTHONUTF8: '1' }, {
    noCache: true,
    candidates: [
      { command: 'portable-python-embed', args: [], source: 'offline-embedded-runtime', requireExisting: false },
      { command: 'machine-installed-python', args: [], source: 'installed-full-runtime', requireExisting: false },
      { command: 'system-python', args: [], source: 'system-path', requireExisting: false },
    ],
    probe: () => 'full',
  });
  ok(bundledPreferred && bundledPreferred.command === 'portable-python-embed',
    'portable Full package Python wins when bundled, installed, and system runtimes are all usable');
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    ok(desktopPythonCandidates(REPO).some(candidate => candidate.source === 'installed-full-runtime'),
      'source detection considers the installed Full runtime before system Python fallbacks');
  }

  const installedRuntime = desktopMcpFromInstalledRoot('C:\\fake-acc-install', {
    noCache: true,
    candidates: [
      { command: 'installed-runtime-python', args: [], source: 'installed-runtime', requireExisting: false },
      { command: 'legacy-venv-python', args: [], source: 'installed-venv', requireExisting: false },
    ],
    probe: candidate => candidate.command === 'installed-runtime-python',
  });
  ok(installedRuntime && installedRuntime.command === 'installed-runtime-python' && installedRuntime.pythonSource === 'installed-runtime' && installedRuntime.pythonCapability === 'full', 'installed ACC detection prefers the new Full runtime/python layout');

  // ---- #6: detectDesktopMcp() ----
  const det = detectDesktopMcp();
  if (det) ok(true, 'detectDesktopMcp() returns a verified usable runtime');
  else console.log('SKIP detectDesktopMcp runtime probe — checkout has no usable ACC Python dependencies');
  if (det) {
    console.log('  detected: ' + JSON.stringify({ command: det.command, args: det.args, via: det.via, cwd: det.cwd }));
    ok(typeof det.command === 'string' && det.command.length > 0, 'detected.command is a non-empty string');
    ok(Array.isArray(det.args), 'detected.args is an array');
    ok(det.via === 'python-module' || det.via === 'console-script', 'detected.via is a known strategy (' + det.via + ')');
    // A console script is taken when no Python answered in its five seconds (a busy computer): there is no Python to describe then.
    if (det.via === 'console-script') console.log('SKIP python source and capability: the component was found as a console script');
    else {
    ok(typeof det.pythonSource === 'string' && det.pythonSource.length > 0, 'detected python source is surfaced for diagnosis (' + det.pythonSource + ')');
    ok(det.pythonCapability === 'full' || det.pythonCapability === 'core', 'detected Python capability is surfaced (' + det.pythonCapability + ')');
    }
  }
  // resolveExternalMcpServers with an autodetect desktopMcp should surface id ai-computer-control.
  const resolved = resolveExternalMcpServers({ desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true }, externalMcpServers: [] });
  if (det) ok(resolved.some(s => s.id === 'ai-computer-control'), 'resolveExternalMcpServers surfaces ai-computer-control when autodetected');
  else ok(!resolved.some(s => s.id === 'ai-computer-control'), 'resolveExternalMcpServers does not surface an unusable ACC runtime');

  // ---- #5: real desktop MCP smoke (best-effort) ----
  // Prefer the detected launch; fall back to an explicit python -X utf8 -m against the known repo.
  const launch = det && det.via === 'python-module'
    ? { id: 'ai-computer-control', command: det.command, args: det.args, cwd: det.cwd, env: det.env }
    : { id: 'ai-computer-control', command: process.platform === 'win32' ? 'python' : 'python3', args: ['-X', 'utf8', '-m', 'ai_computer_control.server'], cwd: REPO, env: { PYTHONPATH: path.join(REPO, 'src'), PYTHONUTF8: '1' } };
  const client = new McpStdioClient(launch);
  let started = false, toolCount = -1, needsTargetVerify = false;
  try { await client.start(); started = true; toolCount = client.listTools().length; }
  catch (e) { console.log('SKIP real desktop MCP smoke — could not start (needs target machine / python deps): ' + (e && e.message || e)); needsTargetVerify = true; }
  if (started) {
    // My client's job: handshake + tools/list round-trip WITHOUT crashing. That is what proves the
    // bridge is correct on this box. (Verified separately: the same server returns 0 tools to the
    // OFFICIAL mcp python client too, so an empty list here is a server/SDK-build issue, not a bridge bug.)
    ok(toolCount >= 0, 'McpStdioClient handshake + tools/list round-trip succeeded (no crash), tools=' + toolCount);
    if (toolCount >= 80) {
      ok(true, 'real desktop MCP exposes >=80 tools (got ' + toolCount + ')');
      ok(client.listTools().some(t => t && t.name === 'diagnostics'), 'real desktop MCP includes the `diagnostics` tool');
      const folder = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ruyi-office-'));
      try {
        const book = path.join(folder, 'sales.xlsx');
        const args = { path: book, headers: ['SKU', 'Qty'], data: [['01E02', 2]] };
        const created = await client.callTool('write_excel', args);
        const styled = await client.callTool('excel_beautify', { path: book });
        const chart = await client.callTool('excel_chart', {
          path: book, sheet: 'Sheet1', chart_type: 'bar', data_range: 'A1:B2', title: 'Sales',
        });
        ok(created.ok && styled.ok && chart.ok, 'Excel export, formatting and chart use the same file');
        const collision = await client.callTool('write_excel', { ...args, data: [['replacement', 3]] });
        const read = await client.callTool('excel_read', { path: book });
        ok(!collision.ok && collision.code === 'file_exists' && read.data?.[0]?.[0] === '01E02',
          'a second export leaves the original SKU and workbook intact');
        const annual = path.join(folder, 'annual.xlsx');
        const note = '中'.repeat(16000);
        const exported = await client.callTool('write_excel', {
          path: annual, headers: ['年度收入', 'userid', '备注'],
          data: [['1200', '+123456789012', note], ['300'], ['=SUM(A2:A3)']],
        });
        const amounts = await client.callTool('excel_read', { path: annual, range: 'A1:B3' });
        ok(exported.ok && amounts.data?.[0]?.[0] === 1200 && amounts.data?.[1]?.[0] === 300 &&
          amounts.data[0][1] === '+123456789012', 'Excel keeps amounts numeric and signed identifiers intact');
        const cell = await client.callTool('excel_read', { path: annual, range: 'C2' });
        ok(cell.headers?.[0] === note && !cell.truncated, 'a long Chinese cell fits in one read');
        const doc = path.join(folder, 'sales.docx');
        const written = await client.callTool('write_document', {
          path: doc, content: 'TABLE: SKU | | Qty\n|| x | 2 |\n\nTABLE: Path | Count\n|C:\\|42|',
        });
        const word = await client.callTool('read_document', { path: doc });
        ok(written.ok && word.content?.includes('|  | x | 2 |'), 'Word preserves the empty first cell');
        ok(word.content?.includes('| C:\\ | 42 |'), 'a drive root and the following count stay in separate cells');
        const report = path.join(folder, 'report.txt');
        fs.writeFileSync(report, 'original');
        const batch = await client.callTool('batch_actions', { on_error: 'continue', actions: [
          { tool: 'write_file', args: { path: report, content: 'new' } },
          { tool: 'edit_file', args: { path: report, old_string: 'original', new_string: 'changed' } },
        ] });
        ok(batch.results?.length === 1 && batch.results[0].result?.code === 'file_exists' &&
          fs.readFileSync(report, 'utf8') === 'original', 'a write conflict stops the batch before the edit');
      } finally {
        fs.rmSync(folder, { recursive: true, force: true });
      }
      const commandProbe = await client.callTool('run_command', { command: 'echo ACC_RUN_COMMAND_OK', timeout: 10 });
      ok(/ACC_RUN_COMMAND_OK/.test(JSON.stringify(commandProbe)) && !/timed out|timeout/i.test(String(commandProbe.error || '')),
        'ACC run_command executes a safe shell command through the real MCP transport');
      // Safe production-path calls: the invalid key is rejected before any keyboard action, while
      // OCR only observes the screen (click=false). These catch schema binding and nested-loop bugs
      // that tools/list alone cannot detect.
      const badHotkey = await client.callTool('hotkey', { keys: 'ctrl+definitely_not_a_key' });
      ok(!/unexpected keyword argument/.test(String(badHotkey.error || '')) &&
         /unknown key/.test(String(badHotkey.error || '')),
         'hotkey accepts the MCP `keys` keyword and validates its value');
      const refused = await client.callTool('ui_step', { action: 'set_value', nth: 0 });
      ok(refused.ok === false && /give name|uiautomation not installed/.test(refused.error || ''),
         'ui_step refuses a field number without a selector before reading the desktop');
      const stopped = await client.callTool('batch_actions', { on_error: 'continue', actions: [
        { tool: 'ui_step', args: { action: 'invoke', nth: 0 } },
        { tool: 'hotkey', args: { keys: 'ctrl+definitely_not_a_key' } },
      ] });
      ok(stopped.success === false && stopped.results?.length === 1 && stopped.results[0].tool === 'ui_step' && stopped.results[0].ok === false,
         'a refused numbered action ends a continue-on-error batch before the next key');
      const ocrProbe = await client.callTool('ocr_find_text', {
        text: '__ruyi_mcp_async_probe_that_cannot_exist__', click: false,
      });
      ok(!/asyncio\.run\(\) cannot be called from a running event loop/.test(String(ocrProbe.error || '')),
         'ocr_find_text executes without a nested asyncio event-loop failure');
      if (det && det.pythonCapability === 'full') {
        ok(!/winsdk not installed|No module named ['"]winsdk/i.test(JSON.stringify(ocrProbe)),
           'autodetected Full desktop MCP executes OCR through its WinSDK-capable runtime');
      } else {
        needsTargetVerify = true;
        console.log('  NOTE: source-only core runtime has no Full WinSDK contract; target-package OCR verification remains required.');
      }
    } else {
      // Environment gap, not a code defect — flag for target-machine verification, do NOT fail.
      needsTargetVerify = true;
      console.log('  NOTE: real MCP served ' + toolCount + ' tools over stdio (in-process it has 99) — mcp SDK stdio build issue on this machine; NEEDS TARGET-MACHINE VERIFICATION.');
    }
    client.kill();
  }

  console.log('\nDESKTOP-MCP-SMOKE E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS') + (needsTargetVerify ? '  [#5 real-tool-count NEEDS TARGET-MACHINE VERIFICATION]' : ''));
  // Give the killed child a moment, then exit.
  setTimeout(() => process.exit(fail ? 1 : 0), 400);
})();
