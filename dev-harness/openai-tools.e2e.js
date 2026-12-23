require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E: native agent TOOL LOOP. fake-openai asks the workbench to file_read a real temp file; the
// workbench executes it in-process and feeds the result back; the model echoes the content. Offline.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const WB = require('path').resolve(__dirname, '..', 'ruyi-workbench');
const { getFreePort } = require('./free-port.js');

const HERE = __dirname;
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();
const HOME = path.join(os.tmpdir(), 'wcw-tools-e2e');
const TOOLFILE = path.join(HOME, 'read-me.txt');
const MARKER = 'HELLO_FROM_TOOL_LOOP_42';
fs.rmSync(HOME, { recursive: true, force: true });
fs.mkdirSync(HOME, { recursive: true });
fs.mkdirSync(path.join(HOME, 'capture'), { recursive: true });
fs.writeFileSync(TOOLFILE, MARKER + ' (workbench native tool loop works)');
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
  // 116-5a:本件隔离回合/工具/台账,不测线程自动摘要(它有自己的 thread-brief.e2e.js)
  stewardThreadBriefV1: false,
  configSchema: 4, version: '1.0.0', permissionMode: 'bypass',
  providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], reasoning: true }],
  activeProvider: 'fake',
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
  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FAKE_PORT), FAKE_TOOL_PATH: TOOLFILE, FAKE_CAPTURE_DIR: path.join(HOME, 'capture') }, windowsHide: true });
  fake.stdout.on('data', d => String(d).trim() && console.log('[fake] ' + String(d).trim()));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stdout.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb] ' + l.trim())));
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'workbench listening on :' + WB_PORT);
    ok(h && h.version === require(require('path').resolve(__dirname,'..','ruyi-workbench','package.json')).version, 'version === package.json (got ' + (h && h.version) + ')'); // 第23波: 动态读
    const events = await postStream(WB_PORT, { message: '请读取工作目录里的文件并告诉我内容' });
    const toolUse = events.find(e => e.type === 'tool_use' && e.name === 'file_read');
    const toolResult = events.find(e => e.type === 'tool_result');
    const text = events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('');
    const result = events.find(e => e.type === 'result');
    ok(!!toolUse, 'tool_use file_read emitted (input.path=' + (toolUse && toolUse.input && toolUse.input.path ? 'set' : 'MISSING') + ')');
    ok(toolResult && toolResult.isError !== true, 'tool_result ok (not error)');
    ok(text.includes(MARKER), 'final answer echoes real file content: ' + JSON.stringify(text.slice(0, 70)));
    ok(result && result.ok === true, 'result ok=true');
    // O1 (hb360): auto 模式下桥接工具 schema 不自动注入，仅原生工具按包注入（防 100-280 个桥接 schema 膨胀 input）
    const capDir = path.join(HOME, 'capture');
    const reqs = fs.existsSync(capDir) ? fs.readdirSync(capDir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(capDir, f), 'utf8'))) : [];
    if (reqs.length) {
      const firstTools = (reqs[0].tools || []).map(t => t && t.function && t.function.name).filter(Boolean);
      const bridged = firstTools.filter(n => String(n).startsWith('mcp__'));
      ok(bridged.length === 0, 'O1: bridged schemas not auto-injected in auto mode (bridged=' + bridged.length + (bridged.length ? ' e.g. ' + bridged.slice(0, 2).join(',') : '') + ')');
      ok(firstTools.includes('file_read'), 'O1: native file_read still injected by pack');
    } else {
      ok(false, 'O1: capture dir empty - fake-openai did not record requests');
    }
  } catch (e) { console.log('ERROR ' + e.message); fail++; }
  finally {
    for (const c of [wb, fake]) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nOPENAI-TOOLS E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exitCode = fail ? 1 : 0;
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
