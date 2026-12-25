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
  .map(name => functionBlock(native, name)).join('\n');
const proxyForUrl = new Function(`const NetworkEnv = { proxy: null };\n${rule}\nreturn proxyForUrl;`)();
const network = new Function('require', `const NetworkEnv = { proxy: null }, OutboundNetworkHooks = {}, logEvent = () => {}, programToStart = n => n, http = require('http');
${rule}\n${constBlock(src('11h-outbound-network.js'), 'OutboundNetwork')}\nreturn OutboundNetwork;`)(require);

test('nothing of this computer or the local network goes to a proxy', () => {
  const env = { HTTP_PROXY: 'http://proxy.corp.example:8080', HTTPS_PROXY: 'http://proxy.corp.example:8080', NO_PROXY: '' };
  for (const address of ['http://127.0.0.1:1/', 'http://127.1/', 'http://localhost/', 'http://LOCALHOST./', 'http://app.localhost/', 'http://0.0.0.0/',
    'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'https://10.1.2.3/', 'https://172.16.0.1/',
    'https://192.168.1.9/', 'https://169.254.169.254/', 'https://100.64.0.1/', 'http://nas/', 'http://printer.local/']) {
    assert.equal(proxyForUrl(address, env), null, address);
  }
  for (const address of ['https://api.example.com/', 'http://8.8.8.8/', 'http://[2001:db8::1]/']) assert.equal(proxyForUrl(address, env)?.port, 8080, address);
});

test('the Windows setting: a plain host:port that is switched on, with the plain entries of its exceptions', () => {
  const reg = (enable, server, override = '') => `\r\nHKEY_CURRENT_USER\\...\\Internet Settings\r\n    ProxyEnable    REG_DWORD    ${enable}\r\n    ProxyServer    REG_SZ    ${server}\r\n    ProxyOverride    REG_SZ    ${override}\r\n`;
  assert.deepEqual(network.windowsProxy(reg('0x1', '10.0.0.5:3128', 'localhost;10.*;*.corp.example;<local>')),
    { HTTPS_PROXY: 'http://10.0.0.5:3128', HTTP_PROXY: 'http://10.0.0.5:3128', NO_PROXY: 'localhost,*.corp.example' });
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
