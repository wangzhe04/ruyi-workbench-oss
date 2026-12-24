'use strict';
// 2026-10 走查修复(w1-provider · 发现 5):联网探测的锚点(06 networkAnchors)不再把【本机 / 局域网】的 provider baseUrl 算进去。
// 修前 provider 的 baseUrl 无条件是探测目标之一:Ollama / 内网网关(回环、RFC1918、*.local、单标签主机名)能应答就判「在线」,
// 真断网时能力矩阵照写 network.online:true、web_search / web_fetch 照常提供、提示词告诉模型「当前在线」。
//   [N1] 本机 / 局域网 / 内网后缀 / 单标签主机名 / 链路本地 / IPv6 本地 → 不当锚点,只剩固定的公网锚点。
//   [N2] 公网地址(域名与公网 IP)照旧当锚点,排在固定锚点之前。
//   [N3] capabilityProbeUrl 仍是唯一权威目标(纯内网部署声明在线状态的口子),与本机 provider 无关。
//   [N4] 测试后门:WCW_TEST_LOCAL_PROVIDER_ANCHOR=1 让本机 provider 照旧当锚点(离线跑的 e2e 靠本机假 provider 充当「网络在线」);
//   [N5] 只用本机 / 局域网模型、又关了联网搜索:一个地址都不访问,联网类工具照旧给。
//        WCW_TEST_NO_NET_ANCHORS=1 + 本机 provider → 没有任何目标(online:null,真未知)。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('dns');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-network-anchors-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
delete process.env.WCW_TEST_NO_NET_ANCHORS;
delete process.env.WCW_TEST_LOCAL_PROVIDER_ANCHOR;
// 走代理时 webFetch 不看联网状态：这台机器设没设代理，不能决定这里测到了什么。
for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY']) { delete process.env[name]; delete process.env[name.toLowerCase()]; }
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { loadServerInternals } = require('../lib/server-internals');
const { networkAnchors, getCapabilities, toolRequirementsMet, evalPlaybookAvailability, capabilitiesForSessionTurn, peekCapabilities, webFetch } = loadServerInternals(['networkAnchors', 'getCapabilities', 'toolRequirementsMet', 'evalPlaybookAvailability', 'capabilitiesForSessionTurn', 'peekCapabilities', 'webFetch']);

const FIXED = ['https://www.baidu.com', 'https://cn.bing.com'];
const cfg = baseUrl => ({ providers: [{ id: 'p', type: 'openai-compat', baseUrl, apiKey: 'k', model: 'm' }], activeProvider: 'p' });

test('[N1] 本机 / 局域网的 provider 不当联网锚点', () => {
  const local = [
    'http://127.0.0.1:8000', 'http://127.0.0.1:11434/v1', 'http://localhost:11434', 'http://LOCALHOST.:1234',
    'http://10.0.0.5:8000/v1', 'http://172.16.3.4', 'http://172.31.255.1', 'http://192.168.1.20:3000/v1',
    'http://169.254.10.10', 'http://100.64.0.9:8080',
    'http://llm.local/v1', 'http://gpu-box.lan:8000', 'http://gw.corp.internal', 'http://nas.home.arpa',
    'http://ollama:11434', 'http://nas/v1',
    'http://[::1]:8000', 'http://[fd12:3456::1]:8000', 'http://[fe80::1]:80', 'http://[::ffff:127.0.0.1]:8000',
    'localhost:11434/v1',   // 没写协议的也认
  ];
  for (const baseUrl of local) assert.deepEqual(networkAnchors(cfg(baseUrl)), FIXED, `${baseUrl} 只说明本机 / 内网通,不能证明公网可达`);
});

test('[N2] 公网地址照旧当锚点(排在固定锚点之前)', () => {
  assert.deepEqual(networkAnchors(cfg('https://api.deepseek.com')), ['https://api.deepseek.com/v1', ...FIXED]);
  assert.deepEqual(networkAnchors(cfg('https://api.openai.com/v1')), ['https://api.openai.com/v1', ...FIXED]);
  assert.deepEqual(networkAnchors(cfg('http://8.8.8.8:8000')), ['http://8.8.8.8:8000/v1', ...FIXED]);
  assert.deepEqual(networkAnchors(cfg('http://172.32.0.1')), ['http://172.32.0.1/v1', ...FIXED], '172.32 不在 RFC1918 的 172.16/12 里');
  assert.deepEqual(networkAnchors({ providers: [], activeProvider: '' }), FIXED, '没有 provider:只有固定锚点');
});

test('[N3] capabilityProbeUrl 是唯一权威目标', () => {
  assert.deepEqual(networkAnchors({ ...cfg('http://127.0.0.1:8000'), capabilityProbeUrl: 'http://intranet.health/ok' }), ['http://intranet.health/ok']);
  assert.deepEqual(networkAnchors({ ...cfg('https://api.deepseek.com'), capabilityProbeUrl: 'http://intranet.health/ok' }), ['http://intranet.health/ok']);
});

test('[N4] 测试后门', () => {
  process.env.WCW_TEST_LOCAL_PROVIDER_ANCHOR = '1';
  try {
    assert.deepEqual(networkAnchors(cfg('http://127.0.0.1:8000')), ['http://127.0.0.1:8000/v1', ...FIXED], '后门开:本机 provider 照旧当锚点');
    process.env.WCW_TEST_NO_NET_ANCHORS = '1';
    assert.deepEqual(networkAnchors(cfg('http://127.0.0.1:8000')), ['http://127.0.0.1:8000/v1'], '后门开 + 去掉固定锚点:只剩本机 provider(旧件的离线模拟口径)');
  } finally { delete process.env.WCW_TEST_LOCAL_PROVIDER_ANCHOR; }
  assert.deepEqual(networkAnchors(cfg('http://127.0.0.1:8000')), [], '后门关 + 没有固定锚点 + 本机 provider → 没有任何目标(online:null,真未知)');
  delete process.env.WCW_TEST_NO_NET_ANCHORS;
});

test('[N5] 只用本机 / 局域网模型、又关了联网搜索:一个地址都不访问', async () => {
  const off = { searchBackend: { type: 'none' } }, local = { ...cfg('http://127.0.0.1:11434/v1'), ...off }, cloud = { id: 'c', type: 'openai-compat', baseUrl: 'https://api.deepseek.com', apiKey: 'k', model: 'm' };
  assert.deepEqual(networkAnchors(local), []);
  assert.deepEqual(networkAnchors({ ...local, providers: [...local.providers, { ...cloud, id: 'lan', baseUrl: 'http://192.168.1.20:8000' }, { id: 'empty', type: 'openai-compat', baseUrl: '' }] }), [], '几个本机、局域网的服务商');
  // 有一样要上网的就照旧
  assert.deepEqual(networkAnchors({ ...local, searchBackend: { type: 'builtin' } }), FIXED, '联网搜索开着');
  assert.deepEqual(networkAnchors({ ...local, providers: [...local.providers, cloud] }), FIXED, '还配着一家云端的服务商');
  assert.deepEqual(networkAnchors({ ...local, activeProvider: '' }), FIXED, '用的是命令行引擎(云端)');
  assert.deepEqual(networkAnchors({ ...local, capabilityProbeUrl: 'http://intranet.health/ok' }), ['http://intranet.health/ok'], '填了探测地址就访问那一个');
  // 真的一个请求都没有,而用得上网的工具没有因此少掉
  const real = globalThis.fetch, asked = []; globalThis.fetch = async url => { asked.push(String(url)); return new Response(''); };
  // 有的机器上代理程序会替不存在的域名答一个地址:这里一律解析不出来。
  const { lookup } = dns, resolve = dns.promises.lookup, unknown = host => Object.assign(new Error('getaddrinfo ENOTFOUND ' + host), { code: 'ENOTFOUND' });
  dns.lookup = (host, options, done) => (typeof options === 'function' ? options : done)(unknown(host)); dns.promises.lookup = async host => { throw unknown(host); };
  try {
    const caps = await getCapabilities({ ...local, externalMcpServers: [], bridgeExternalToolsToProvider: false }, true);
    assert.deepEqual(asked.filter(url => !/127\.0\.0\.1|localhost/.test(url)), []);
    assert.deepEqual([caps.network.online, caps.network.unasked], [null, true]);
    for (const name of ['web_fetch', 'http_download']) assert.equal(toolRequirementsMet(name, caps, local).met, true, name);
    assert.equal(toolRequirementsMet('web_search', caps, local).met, false, '搜索关着');
    assert.equal(evalPlaybookAvailability({ requires: ['network'] }, caps).status, 'available', '要联网的一键任务不会永远停在「还没检测过」');
    // 一次抓取失败时也不去问别人,「没问过」不记成「在线」。盘上的配置带着迁移标记:没有它,「搜索关着」会被当成老配置改成开着(01-config)。
    const save = config => fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ ...config, searchBackendMigrated: true }));
    save(local);
    const failed = await webFetch({ url: 'http://no-such-host.invalid/' }, { config: local });
    assert.deepEqual([failed.ok, failed.failClass], [false, 'dns'], '真的走到了「解析不出来」那一步'); assert.equal(peekCapabilities().network.online, null);
    assert.deepEqual(asked.filter(url => /baidu|bing/.test(url)), []);
    // 打开联网搜索:下一个回合就重探,不拿着「没检查」等一分钟
    const quiet = { ...local, externalMcpServers: [], bridgeExternalToolsToProvider: false }, on = { ...quiet, searchBackend: { type: 'builtin' } };
    await capabilitiesForSessionTurn('s', quiet);   // 这条线程手上有一份「没检查」
    globalThis.fetch = async url => { asked.push(String(url)); await new Promise(resolve => setTimeout(resolve, 400)); return new Response(''); };
    const first = await capabilitiesForSessionTurn('s', on);
    for (const name of ['web_search', 'web_fetch', 'http_download']) assert.equal(toolRequirementsMet(name, first, on).met, true, name + ' 这一回合就有,不等探测');
    await new Promise(resolve => setTimeout(resolve, 900));
    assert.ok(asked.some(url => /baidu|bing/.test(url)), '后台重探了');
    assert.equal((await capabilitiesForSessionTurn('s', on)).network.online, true, '下一回合就是真值');
    // 对照:搜索开着时,同样的一次失败会去问(上面那次没有问,不是因为走不到这里)
    asked.length = 0; save(on);
    assert.equal((await webFetch({ url: 'http://no-such-host.invalid/' }, { config: on })).failClass, 'dns'); assert.ok(asked.some(url => /baidu|bing/.test(url)));
  } finally { globalThis.fetch = real; dns.lookup = lookup; dns.promises.lookup = resolve; }
});
