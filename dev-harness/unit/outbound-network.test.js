'use strict';
// Settings 「网络」 (11h), the parts no server is needed for: what counts as "this computer or the local network" (11 proxyForUrl, the
// one rule), how the Windows setting and the variables are read, and how a typed proxy address is shown and taken back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { functionBlock, constBlock } = require('../lib/source-slice');
const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const src = name => fs.readFileSync(path.join(app, 'src', name), 'utf8');
const { normalizeConfig, maskSecrets, unmaskSecrets, maskedSecretConflicts } = require(path.join(app, 'server.js'));

const native = src('11-native-tools.js');
const rule = ['isPrivateIpv4', 'embeddedIpv4FromV6', 'isPrivateAddress', 'parseProxyUrl', 'proxyIpv4ToInt', 'proxyNoProxyMatches', 'proxyForUrl']
  .map(name => functionBlock(native, name)).concat(constBlock(src('04h-provider-http.js'), 'PROVIDER_LAN_HOST_SUFFIXES')).join('\n');
const proxyForUrl = new Function(`const NetworkEnv = { proxy: null };\n${rule}\nreturn proxyForUrl;`)();
const network = new Function('require', `const NetworkEnv = { proxy: null }, OutboundNetworkHooks = {}, ProviderCheckHooks = {}, logEvent = () => {}, programToStart = n => n, http = require('http');
${rule}\n${constBlock(src('11h-outbound-network.js'), 'OutboundNetwork')}\nreturn OutboundNetwork;`)(require);

test('nothing of this computer or the local network goes to a proxy', () => {
  const env = { HTTP_PROXY: 'http://proxy.corp.example:8080', HTTPS_PROXY: 'http://proxy.corp.example:8080', NO_PROXY: '' };
  for (const address of ['http://127.0.0.1:1/', 'http://127.1/', 'http://localhost/', 'http://LOCALHOST./', 'http://app.localhost/', 'http://0.0.0.0/',
    'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'https://10.1.2.3/', 'https://172.16.0.1/',
    'https://192.168.1.9/', 'https://169.254.169.254/', 'https://100.64.0.1/', 'http://nas/', 'http://printer.local/',
    // the other endings that a service counts as the local network (04h)
    'http://ollama.lan:11434/', 'http://nas.home.arpa/', 'http://gw.internal/', 'http://gw.localdomain/']) {
    assert.equal(proxyForUrl(address, env), null, address);
  }
  for (const address of ['https://api.example.com/', 'http://8.8.8.8/', 'http://[2001:db8::1]/']) assert.equal(proxyForUrl(address, env)?.port, 8080, address);
});

test('the Windows setting: a plain host:port that is switched on, with its exceptions (wildcards too)', () => {
  const reg = (enable, server, override = '') => `\r\nHKEY_CURRENT_USER\\...\\Internet Settings\r\n    ProxyEnable    REG_DWORD    ${enable}\r\n    ProxyServer    REG_SZ    ${server}\r\n    ProxyOverride    REG_SZ    ${override}\r\n`;
  assert.deepEqual(network.windowsProxy(reg('0x1', '10.0.0.5:3128', 'localhost;10.*;*.corp.example;<local>')),
    { HTTPS_PROXY: 'http://10.0.0.5:3128', HTTP_PROXY: 'http://10.0.0.5:3128', NO_PROXY: 'localhost,10.*,*.corp.example' });
  assert.equal(network.windowsProxy(reg('0x0', '10.0.0.5:3128')), null);
  assert.equal(network.windowsProxy(reg('0x1', 'http=a:1;https=b:2')), null);
  assert.equal(network.windowsProxy(''), null);
});

test('the variables: the lower-case names and ALL_PROXY count, socks does not', () => {
  assert.deepEqual(network.environmentProxy({ https_proxy: 'p.example:8080', NO_PROXY: 'a.example' }), { HTTPS_PROXY: 'http://p.example:8080', HTTP_PROXY: '', NO_PROXY: 'a.example' });
  assert.equal(network.environmentProxy({ ALL_PROXY: 'http://u:p@q.example:1' }).HTTP_PROXY, 'http://u:p@q.example:1');
  assert.equal(network.environmentProxy({ HTTPS_PROXY: 'socks5://q.example:1080' }).HTTPS_PROXY, '');
});

test('a typed address is shown without its password and only the unchanged shown form means the stored one', () => {
  const stored = { networkProxyUrl: 'http://ann:p@ss/word@proxy.example:8080' };
  const shown = maskSecrets(stored).networkProxyUrl;
  assert.equal(shown, 'http://ann:••••@proxy.example:8080');
  assert.equal(maskSecrets({ networkProxyUrl: 'token123@proxy.example:1' }).networkProxyUrl, '••••@proxy.example:1');
  assert.equal(maskSecrets({ networkProxyUrl: 'proxy.example:8080' }).networkProxyUrl, 'proxy.example:8080');
  assert.equal(unmaskSecrets({ networkProxyUrl: shown }, stored).networkProxyUrl, stored.networkProxyUrl);
  assert.deepEqual(maskedSecretConflicts({ networkProxyUrl: shown }, stored), []);
  assert.equal(maskedSecretConflicts({ networkProxyUrl: 'http://ann:••••@other.example:8080' }, stored).length, 1);
  assert.equal(normalizeConfig({ networkProxyUrl: 'http://ann:••••@other.example:8080' }).config.networkProxyUrl, '', 'a mask is never written');
});

test('the settings: off as shipped, anything unknown is off', () => {
  const made = normalizeConfig({ trustSystemCertificates: 'yes', networkProxyMode: 'pac' }).config;
  assert.deepEqual([made.trustSystemCertificates, made.networkProxyMode, made.networkProxyUrl, made.networkProxyBypass], [false, 'off', '', '']);
});

test('the typed proxy field takes host:port and nothing else', async () => {
  const { catalogFields, catalogStoredValue } = await import('../../ruyi-workbench/app/public/js/settings-catalog.js');
  const field = catalogFields().find(f => f.key === 'networkProxyUrl');
  for (const good of ['', 'proxy:8080', 'http://u:p%40@proxy.example:8080', 'http://ann:••••@[fd00::1]:3128']) assert.equal(catalogStoredValue(field, good), good, good);
  for (const bad of ['socks5://p:1', 'proxy', 'http://proxy.example', 'http://proxy.example:8080/proxy.pac']) assert.equal(catalogStoredValue(field, bad), undefined, bad);
});

const reg = (enable, server, override = '') => `    ProxyEnable    REG_DWORD    ${enable}\r\n    ProxyServer    REG_SZ    ${server}\r\n    ProxyOverride    REG_SZ    ${override}\r\n`;

test('the exceptions set in Windows hold in the other usual spellings too', () => {
  const env = network.windowsProxy(reg('0x1', 'proxy.corp.example:8080', 'intranet*;19.*;*corp.example;http://wiki.example.org;*.eu.*;<local>'));
  for (const address of ['http://intranet.corp.example/', 'http://19.1.2.3/', 'https://corp.example/', 'https://a.corp.example/', 'http://wiki.example.org/', 'http://x.eu.example.net/']) assert.equal(proxyForUrl(address, env), null, address);
  for (const address of ['http://my.intranet.example.com/', 'http://119.1.2.3/', 'https://corp.example.com/', 'https://api.example.com/']) assert.equal(proxyForUrl(address, env)?.port, 8080, address);
});

test('direct addresses are taken with the commas and line breaks people type, and stored cleaned', () => {
  const made = normalizeConfig({ networkProxyBypass: ' *.corp.example，git.example.com； a.example.net;b.example.net\n c.example.net、d.example.net,' }).config;
  assert.equal(made.networkProxyBypass, '*.corp.example,git.example.com,a.example.net,b.example.net,c.example.net,d.example.net');
});

test('a proxy address that is not taken says why', async () => {
  const { catalogFields, catalogStoredValue } = await import('../../ruyi-workbench/app/public/js/settings-catalog.js');
  const said = [], saved = [];
  const save = new Function('refreshSettingsCatalog', 'toast', 't', 'saveConfigPartial', 'catalogPatch', 'state',
    `${functionBlock(fs.readFileSync(path.join(app, 'public/js/provider-settings.js'), 'utf8'), 'saveCatalogField')}\nreturn saveCatalogField;`)(
    () => {}, (text, kind) => said.push([text, kind]), key => key, async patch => saved.push(patch), () => ({}), { config: {} });
  const field = catalogFields().find(f => f.key === 'networkProxyUrl');
  assert.equal(await save(field, catalogStoredValue(field, 'socks5://127.0.0.1:1080')), false);
  assert.deepEqual(said, [['settings.catalog.networkProxyUrl.refused', 'err']]);
  assert.deepEqual(saved, []);
  for (const locale of ['zh-CN', 'en-US']) assert.ok(JSON.parse(fs.readFileSync(path.join(app, `public/locales/${locale}.json`), 'utf8'))['settings.catalog.networkProxyUrl.refused'], locale);
});

// ── the Windows setting while Ruyi runs: `reg` and the clock are stand-ins, the proxy itself is the real one of this Node ──
function world(t) {
  const state = { answer: reg('0x0', ''), asked: 0, silent: false, ticks: [] };
  const childProcess = { execFile: (file, args, options, done) => { state.asked += 1; if (!state.silent) setImmediate(done, null, state.answer); } };
  const env = { NetworkEnv: { proxy: null } };
  const made = new Function('require', 'process', 'setInterval', 'clearInterval', 'env',
    `const NetworkEnv = env.NetworkEnv, OutboundNetworkHooks = {}, ProviderCheckHooks = {}, logEvent = () => {}, programToStart = n => n, http = require('http');
${rule}\n${constBlock(src('11h-outbound-network.js'), 'OutboundNetwork')}\nreturn OutboundNetwork;`)(
    name => (name === 'child_process' ? childProcess : require(name)), { platform: 'win32', env: {} },
    (run, ms) => { const timer = { run, ms, unref() {} }; state.ticks.push(timer); return timer; }, timer => { state.ticks.splice(state.ticks.indexOf(timer), 1); }, env);
  t.after(() => made.apply({ networkProxyMode: 'off' }));
  return { state, network: made, proxy: () => env.NetworkEnv.proxy?.HTTPS_PROXY || '' };
}
const later = () => new Promise(resolve => setTimeout(resolve, 20));

test('the Windows setting is read again on every save and while it is chosen', async t => {
  const { state, network: made, proxy } = world(t);
  await made.apply({ networkProxyMode: 'system' });
  assert.equal(proxy(), '', 'the first answer is waited for');
  state.answer = reg('0x1', '10.0.0.5:3128');
  await made.apply({ networkProxyMode: 'system' });
  assert.equal(proxy(), 'http://10.0.0.5:3128', 'switched on in Windows, saved again');
  assert.equal(state.ticks.length, 1);
  assert.ok(state.ticks[0].ms >= 30000 && state.ticks[0].ms <= 60000);
  state.answer = reg('0x0', '10.0.0.5:3128');
  state.ticks[0].run(); await later();
  assert.equal(proxy(), '', 'the proxy program was closed: nothing goes to the dead address');
  await made.apply({ networkProxyMode: 'off' });
  assert.equal(state.ticks.length, 0, 'nobody is asked while it is not chosen');
});

test('a connection that fails through the proxy of Windows makes it read the setting again', async t => {
  const { state, network: made, proxy } = world(t);
  if (!made.support().proxy) return t.skip('this Node has no proxy');
  state.answer = reg('0x1', '127.0.0.1:9');
  await made.apply({ networkProxyMode: 'system' });
  assert.equal(proxy(), 'http://127.0.0.1:9');
  state.answer = reg('0x0', '127.0.0.1:9');
  await assert.rejects(fetch('http://gone.example.com/', { signal: AbortSignal.timeout(10000) }));
  await later();
  assert.equal(proxy(), '');
});

test('a Windows that does not answer holds the start back only shortly', async t => {
  const { state, network: made, proxy } = world(t);
  state.silent = true;
  const began = Date.now();
  await made.apply({ networkProxyMode: 'system' });
  assert.ok(state.asked === 1 && Date.now() - began < 4000);
  assert.equal(proxy(), '');
});

test('each language file says every key once, and each code of a failed test has its sentence', () => {
  const page = fs.readFileSync(path.join(app, 'public/js/provider-settings.js'), 'utf8');
  const codes = constBlock(page, 'PROVIDER_TEST_ERROR_KEYS');
  for (const locale of ['zh-CN', 'en-US']) {
    const text = fs.readFileSync(path.join(app, `public/locales/${locale}.json`), 'utf8');
    const keys = [...text.matchAll(/^\s*,?\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map(m => m[1]);
    assert.deepEqual(keys.filter((key, i) => keys.indexOf(key) !== i), [], locale);
    for (const [, name] of codes.matchAll(/'provider\.test_\w+': '(\w+)'/g)) assert.ok(keys.includes('provider.testError.' + name), locale + ' ' + name);
  }
});

test('the card of a service puts the button of the settings beside the other next steps', () => {
  const page = fs.readFileSync(path.join(app, 'public/js/provider-settings.js'), 'utf8');
  const steps = new Function('$', 'state', 'connections', 'failureActions', 'networkSettingButtons', 'switchSettingsTab', 'testProvider', 'markProvidersDirty',
    `${functionBlock(page, 'nextSteps')}\nreturn nextSteps;`)(() => ({ children: [{ dataset: { providerId: 'corp' } }] }), { providersDraft: [] }, new WeakMap(),
    () => ['copy for IT'], payload => (payload.setting ? ['button ' + payload.setting] : []), () => {}, () => {}, () => {});
  assert.deepEqual(steps({ id: 'corp' }, { setting: 'networkProxyMode' }, ''), ['button networkProxyMode', 'copy for IT']);
});
