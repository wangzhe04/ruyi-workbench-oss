require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E (E2): appendSystemPrompt must flow through EXACTLY ONE channel — the --append-system-prompt CLI flag.
// The old code ALSO wrote a non-standard top-level `appendSystemPrompt` key into ~/.claude/settings.json, which
// the official Claude Code settings schema does not define (dead config at best, double injection at worst).
// This test isolates ~/.claude via USERPROFILE and asserts:
//   (a) startup sync writes settings.json WITHOUT an appendSystemPrompt key, but WITH the supported keys;
//   (b) a pre-existing stale appendSystemPrompt key is stripped while unrelated keys are preserved;
//   (c) the --append-system-prompt flag IS still passed to the (fake) Claude spawn with the configured value.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const FAKE_CLAUDE = path.join(WB, 'tools', 'fake-claude.js');
const WB_PORT = await getFreePort();
const HOME = path.join(os.tmpdir(), 'wcw-e2-append-e2e');   // doubles as isolated ~ (USERPROFILE) AND data home
const CLAUDE_DIR = path.join(HOME, '.claude');
const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const ARGV_CAP = path.join(HOME, 'argv.json');
const MARKER = 'E2_APPEND_MARKER_XYZ';

fs.rmSync(HOME, { recursive: true, force: true });
fs.mkdirSync(CLAUDE_DIR, { recursive: true });
// (b) seed a stale settings.json with the non-standard key AND an unrelated key that must survive.
// 第36波(v1.7) (d1): 再 seed 一个【用户手写】model —— 工作台 config 无 model 时,sync 绝不得删它
// (旧码 else delete settings.model 会抹掉用户配置;现由 sidecar 权属追踪保护,见下)。
fs.writeFileSync(SETTINGS, JSON.stringify({ appendSystemPrompt: 'STALE_VALUE', statusLine: { type: 'command', command: 'keep-me' }, model: 'user-hand-written-model' }, null, 2));
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
  configSchema: 4, version: '1.0.0', permissionMode: 'default', engineMode: 'print',
  activeProvider: '', appendSystemPrompt: MARKER,
}, null, 2));

const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function postStream(port, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
      let buf = ''; const events = [];
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } });
      res.on('end', () => { if (buf.trim()) { try { events.push(JSON.parse(buf)); } catch { /* ignore */ } } resolve(events); });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
  // USERPROFILE + HOME redirect os.homedir() so ~/.claude resolves INSIDE our temp dir (never touch the real ~).
  const env = { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME, USERPROFILE: HOME, HOME, WCW_FAKE_CLAUDE: FAKE_CLAUDE, WCW_FAKE_ARGV_CAPTURE: ARGV_CAP };
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env, windowsHide: true });
  wb.stdout.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb] ' + l.trim())));
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'workbench listening on :' + WB_PORT);

    // (a) + (b): startup ran syncClaudeCliSettings against the on-disk config.
    const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    ok(!Object.prototype.hasOwnProperty.call(settings, 'appendSystemPrompt'), 'settings.json has NO appendSystemPrompt key (stale key stripped) — keys: ' + JSON.stringify(Object.keys(settings)));
    ok(settings.permissions && settings.permissions.defaultMode === 'default', 'settings.json still carries permissions.defaultMode (supported key written) — got ' + JSON.stringify(settings.permissions));
    ok(settings.statusLine && settings.statusLine.command === 'keep-me', 'unrelated pre-existing settings key preserved (we only stripped appendSystemPrompt)');

    // (d1) 第36波: 用户手写的 settings.model 必须存活(工作台 config 无 model;旧码会无条件 delete)。
    ok(settings.model === 'user-hand-written-model', '(d1) hand-written settings.model survives sync when workbench has no model (got ' + JSON.stringify(settings.model) + ')');
    // sidecar 权属记录已落盘(dataRoot=HOME/claude-settings-sync.json,model:null = 工作台无 model 可声明)。
    let sidecar = null;
    try { sidecar = JSON.parse(fs.readFileSync(path.join(HOME, 'claude-settings-sync.json'), 'utf8')); } catch { /* absent */ }
    ok(sidecar && sidecar.model === null, '(d1) ownership sidecar written with model:null (got ' + JSON.stringify(sidecar) + ')');

    // (c): run a Claude turn; the fake captures the exact argv the workbench spawned it with.
    await postStream(WB_PORT, { message: 'hello claude', cwd: HOME, agentTeam: true });
    let argv = [];
    for (let i = 0; i < 20 && !fs.existsSync(ARGV_CAP); i++) await sleep(100);
    try { argv = JSON.parse(fs.readFileSync(ARGV_CAP, 'utf8')); } catch { /* left empty */ }
    const flagIdx = argv.indexOf('--append-system-prompt');
    ok(flagIdx >= 0, '--append-system-prompt flag passed to the Claude spawn (argv len ' + argv.length + ')');
    // 第26波b 修存量过期断言: --append-system-prompt 现在会在用户 append 之后【追加】编排提示(第22/23波)与
    // 账本 digest(第26波b),故断言从「精确等于」改为「以配置值开头」(用户 append 段是最高优先级、恒在最前)。
    const flagVal = flagIdx >= 0 ? String(argv[flagIdx + 1] || '') : '';
    ok(flagVal.startsWith(MARKER), 'the flag carries the configured value (' + MARKER + ') as its leading segment — got ' + JSON.stringify(flagVal.slice(0, 40)));
    ok(flagVal.includes('<agent-team-mode>') && flagVal.includes('MUST call orchestrate_agents at least once'), 'Agent team request injects the aggressive orchestration policy into Claude CLI');
    ok(flagVal.includes('<response-language-policy>') && flagVal.endsWith('</response-language-policy>'), 'the final Claude append segment carries the response-language policy');

    // The re-read settings.json (after the turn) still has no appendSystemPrompt key.
    const settings2 = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
    ok(!Object.prototype.hasOwnProperty.call(settings2, 'appendSystemPrompt'), 'settings.json STILL has no appendSystemPrompt key after a turn');
    ok(settings2.model === 'user-hand-written-model', '(d1) hand-written settings.model STILL survives after a turn');
  } catch (e) { console.log('ERROR ' + (e && e.stack || e.message || e)); fail++; }
  finally {
    if (wb && wb.pid) { try { killOwnTree(wb); } catch { /* ignore */ } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
  }

  // ── (d3) 2026-10:全新安装(没有 config.json)的出厂档是智能自动,但那不是用户选的 —— 不许把用户自己的
  // ~/.claude/settings.json 改成 defaultMode:auto(单独用 claude 的人会被悄悄放宽)。用户选过档位(显式键)才同步。
  {
    const HOME3 = path.join(os.tmpdir(), 'wcw-e2-append-e2e-d3');
    const SETTINGS3 = path.join(HOME3, '.claude', 'settings.json');
    fs.rmSync(HOME3, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(SETTINGS3), { recursive: true });
    fs.writeFileSync(SETTINGS3, JSON.stringify({ permissions: { defaultMode: 'default' } }, null, 2));
    const env3 = { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME3, USERPROFILE: HOME3, HOME: HOME3, WCW_FAKE_CLAUDE: FAKE_CLAUDE };
    const wb3 = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: env3, windowsHide: true });
    try {
      let h3 = null; for (let i = 0; i < 200 && !h3; i++) { await sleep(150); h3 = await health(WB_PORT); }
      ok(!!h3, '(d3) fresh-install workbench listening');
      await sleep(500);
      const s3 = JSON.parse(fs.readFileSync(SETTINGS3, 'utf8'));
      ok(s3.permissions && s3.permissions.defaultMode === 'default', '(d3) fresh install leaves the user\'s own Claude Code defaultMode alone (got ' + JSON.stringify(s3.permissions) + ')');
    } catch (e) { console.log('ERROR(d3) ' + (e && e.stack || e.message || e)); fail++; }
    finally {
      if (wb3 && wb3.pid) { try { killOwnTree(wb3); } catch { /* ignore */ } }
      await sleep(300);
      fs.rmSync(HOME3, { recursive: true, force: true });
    }
  }

  // ── (d2) 第36波: 权属可证时删除照常工作 —— sidecar 记录的上一版同步值仍原样躺在 settings.model 里,
  // 说明那是【我们写的】(非用户手写),工作台无 model 时应予清除(陈旧覆盖不留存)。
  {
    const HOME2 = path.join(os.tmpdir(), 'wcw-e2-append-e2e-d2');
    const CLAUDE_DIR2 = path.join(HOME2, '.claude');
    const SETTINGS2 = path.join(CLAUDE_DIR2, 'settings.json');
    fs.rmSync(HOME2, { recursive: true, force: true });
    fs.mkdirSync(CLAUDE_DIR2, { recursive: true });
    fs.writeFileSync(SETTINGS2, JSON.stringify({ model: 'our-previously-synced-model', statusLine: { type: 'command', command: 'keep-me-2' } }, null, 2));
    // sidecar 证明 'our-previously-synced-model' 是工作台上一版写入的。
    fs.writeFileSync(path.join(HOME2, 'claude-settings-sync.json'), JSON.stringify({ model: 'our-previously-synced-model' }));
    fs.writeFileSync(path.join(HOME2, 'config.json'), JSON.stringify({
      configSchema: 4, version: '1.0.0', permissionMode: 'default', engineMode: 'print', activeProvider: '',
    }, null, 2));
    const env2 = { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME2, USERPROFILE: HOME2, HOME: HOME2, WCW_FAKE_CLAUDE: FAKE_CLAUDE };
    const wb2 = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: env2, windowsHide: true });
    wb2.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb2!] ' + l.trim())));
    try {
      let h2 = null; for (let i = 0; i < 200 && !h2; i++) { await sleep(150); h2 = await health(WB_PORT); }
      ok(!!h2, '(d2) workbench listening (ownership-delete phase)');
      const s2 = JSON.parse(fs.readFileSync(SETTINGS2, 'utf8'));
      ok(!Object.prototype.hasOwnProperty.call(s2, 'model'), '(d2) sidecar-proven stale model deleted (keys: ' + JSON.stringify(Object.keys(s2)) + ')');
      ok(s2.statusLine && s2.statusLine.command === 'keep-me-2', '(d2) unrelated keys still preserved on the delete path');
      const sc2 = JSON.parse(fs.readFileSync(path.join(HOME2, 'claude-settings-sync.json'), 'utf8'));
      ok(sc2 && sc2.model === null, '(d2) sidecar updated to model:null after cleanup');
    } catch (e) { console.log('ERROR(d2) ' + (e && e.stack || e.message || e)); fail++; }
    finally {
      if (wb2 && wb2.pid) { try { killOwnTree(wb2); } catch { /* ignore */ } }
      await sleep(300);
      fs.rmSync(HOME2, { recursive: true, force: true });
      console.log('\nE2-APPEND-SYSTEM-PROMPT E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
      process.exitCode = fail ? 1 : 0;
    }
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
