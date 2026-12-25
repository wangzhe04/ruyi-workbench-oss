// Settings 「网络」: what holds for all of Ruyi's own requests, not for one service.
//   · company certificates: the certificates Windows already trusts are added to Node's list. Never an option to skip the check;
//   · proxy: off / the one of this computer / typed in. WHETHER a request goes through it is decided in one place, proxyForUrl
//     (11): this computer, private addresses, names without a dot and *.local always go direct. Node's NO_PROXY cannot say
//     "private ranges", so Node's proxying agent is only used for the requests that proxyForUrl sends there.
// Each switch needs a function of Node (24.14 has both); without it the page does not show the switch.
// Children that Ruyi starts are not touched: process.env stays as it was, so a typed password is in no child's environment.
const OutboundNetwork = (() => {
  const tls = require('tls'), https = require('https');
  const support = () => ({
    certificates: typeof tls.setDefaultCACertificates === 'function' && typeof tls.getCACertificates === 'function',
    proxy: typeof http.setGlobalProxyFromEnv === 'function',
  });

  // An address of a proxy as Node takes it; '' for anything else (socks, a PAC file, nonsense).
  function proxyHref(raw) {
    const text = String(raw || '').trim();
    if (!text || !parseProxyUrl(text)) return '';
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text);
    const user = u.username ? u.username + (u.password ? ':' + u.password : '') + '@' : '';
    return u.protocol + '//' + user + u.host;
  }
  function environmentProxy(env) {
    const pick = (...names) => String(names.map(name => env[name]).find(value => value && String(value).trim()) || '').trim();
    const all = pick('ALL_PROXY', 'all_proxy');
    return { HTTPS_PROXY: proxyHref(pick('HTTPS_PROXY', 'https_proxy') || all), HTTP_PROXY: proxyHref(pick('HTTP_PROXY', 'http_proxy') || all), NO_PROXY: pick('NO_PROXY', 'no_proxy') };
  }
  // The answer of `reg query` for the Internet settings of the user: only a plain host:port is taken (no "http=…;https=…", no PAC).
  function windowsProxy(text) {
    const value = name => (new RegExp('^\\s*' + name + '\\s+REG_\\w+\\s+(.*?)\\s*$', 'm').exec(String(text || '')) || [])[1] || '';
    const server = value('ProxyServer');
    if (!/^0x0*1$/i.test(value('ProxyEnable')) || !/^(?:https?:\/\/)?(?:\[[0-9a-f:.]+\]|[a-z0-9._-]+):\d{1,5}\/?$/i.test(server)) return null;
    const href = proxyHref(server);
    const bypass = value('ProxyOverride').split(';').map(item => item.trim()).filter(item => /^(?:\*\.)?[a-z0-9.-]+(?::\d+)?$/i.test(item));
    return href ? { HTTPS_PROXY: href, HTTP_PROXY: href, NO_PROXY: bypass.join(',') } : null;
  }
  let fromWindows = null, asked = false, settings = null;
  // Read once, when the settings are first applied, without anyone waiting for it.
  function readWindowsProxy() {
    if (asked || process.platform !== 'win32') return;
    asked = true;
    try {
      require('child_process').execFile(programToStart('reg'), ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        { windowsHide: true, timeout: 5000 }, (error, stdout) => {
          fromWindows = error ? null : windowsProxy(stdout);
          if (fromWindows && settings) apply(settings);
        });
    } catch { /* no answer = no proxy of Windows */ }
  }
  // The proxy of this computer: the environment first, else the Windows setting.
  function computerProxy() {
    const own = environmentProxy(process.env);
    if (own.HTTPS_PROXY || own.HTTP_PROXY || !fromWindows) return own;
    return { ...fromWindows, NO_PROXY: [own.NO_PROXY, fromWindows.NO_PROXY].filter(Boolean).join(',') };
  }
  function proxyOfSettings(config) {
    if (!support().proxy) return null;
    if (config.networkProxyMode === 'system') return computerProxy();
    if (config.networkProxyMode === 'manual') {
      const href = proxyHref(config.networkProxyUrl);
      return { HTTPS_PROXY: href, HTTP_PROXY: href, NO_PROXY: String(config.networkProxyBypass || '').replace(/;/g, ',') };
    }
    // A Node that was told by its own variable to use the proxy of the environment keeps doing so, under the same rule for what stays here.
    return process.env.NODE_USE_ENV_PROXY ? environmentProxy(process.env) : null;
  }

  // fetch takes its dispatcher from these global slots. Node builds the proxying one (and, with NO_PROXY=*, one that never proxies);
  // ours stands in the slot and asks proxyForUrl for every request, a redirect included.
  const SLOT = /^Symbol\(undici\.globalDispatcher\.\d+\)$/;
  const slots = () => Object.getOwnPropertySymbols(globalThis).filter(symbol => SLOT.test(String(symbol)));
  function nodeDispatchers(env) {
    const restore = http.setGlobalProxyFromEnv(env);
    const found = new Map(slots().map(symbol => [symbol, globalThis[symbol]]));
    restore();
    return found;
  }
  let installed = null, installedKey = '';
  function uninstall() {
    if (!installed) return;
    for (const [symbol, dispatcher] of installed.dispatchers) globalThis[symbol] = dispatcher;
    if (installed.agents) [http.globalAgent, https.globalAgent] = installed.agents;
    installed = null;
  }
  function install(env) {
    const key = env && (env.HTTP_PROXY || env.HTTPS_PROXY) ? JSON.stringify(env) : '';
    if (key === installedKey) return;
    uninstall();
    installedKey = key;
    if (!key) return;
    const any = env.HTTPS_PROXY || env.HTTP_PROXY;
    const through = nodeDispatchers({ HTTP_PROXY: env.HTTP_PROXY, HTTPS_PROXY: env.HTTPS_PROXY, NO_PROXY: '' });
    const direct = nodeDispatchers({ HTTP_PROXY: any, HTTPS_PROXY: any, NO_PROXY: '*' });
    installed = { dispatchers: new Map(slots().map(symbol => [symbol, globalThis[symbol]])), agents: null };
    for (const [symbol, proxied] of through) {
      const plain = direct.get(symbol);
      globalThis[symbol] = { dispatch: (options, handler) => (proxyForUrl(String(options.origin)) ? proxied : plain).dispatch(options, handler) };
    }
    // With NODE_USE_ENV_PROXY the global agents of http and https proxy by Node's own rule; those who proxy here say so themselves.
    if (process.env.NODE_USE_ENV_PROXY) {
      installed.agents = [http.globalAgent, https.globalAgent];
      const options = { keepAlive: true, scheduling: 'lifo', timeout: 5000 };
      [http.globalAgent, https.globalAgent] = [new http.Agent(options), new https.Agent(options)];
    }
  }
  // For a request made with http/https directly (remote connectors): the agent that takes it to the proxy, or nothing.
  function agentFor(u) {
    if (!NetworkEnv.proxy || !proxyForUrl(u)) return undefined;
    const { HTTP_PROXY, HTTPS_PROXY } = NetworkEnv.proxy;
    return new (u.protocol === 'https:' ? https : http).Agent({ proxyEnv: { HTTP_PROXY, HTTPS_PROXY, NO_PROXY: '' } });
  }

  let certificatesAdded = false;
  function addSystemCertificates() {
    if (certificatesAdded || !support().certificates) return;
    try {
      tls.setDefaultCACertificates([...new Set([...tls.getCACertificates('default'), ...tls.getCACertificates('system')])]);
      certificatesAdded = true;   // switching off takes effect at the next start
    } catch (error) { logEvent({ kind: 'network_certificates_failed', code: String(error && error.code || '') }); }
  }

  // At start and after every save of the settings.
  function apply(config) {
    settings = config;
    readWindowsProxy();
    if (config.trustSystemCertificates === true) addSystemCertificates();
    try {
      NetworkEnv.proxy = proxyOfSettings(config);
      install(NetworkEnv.proxy);
    } catch (error) { logEvent({ kind: 'network_proxy_failed', code: String(error && error.code || '') }); }   // never the message: it can quote the address
  }

  // A failed connection test (13 /api/provider/test) that this page of the settings can help with.
  const UNKNOWN_ISSUER = /SELF_SIGNED|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT|CERT_UNTRUSTED/;
  function explainTest(probe, provider, config) {
    if (!probe || probe.ok) return probe;
    if (UNKNOWN_ISSUER.test(String(probe.detail || probe.error || ''))) {
      const trusted = config.trustSystemCertificates === true, can = support().certificates;
      return { ...probe, errorClass: 'network_down', code: can && !trusted ? 'provider.test_certificate' : 'provider.test_certificate_unknown',
        error: can && !trusted ? '这个证书不在如意信任的名单里。公司内网常见:打开「信任 Windows 里已装的证书」再试。'
          : '这个证书不在如意信任的名单里:请公司的 IT 把根证书装进 Windows' + (can ? ',装好后重启如意。' : '(当前运行的 Node 需要 24.14 以上才能使用 Windows 里的证书)。'),
        ...(can && !trusted ? { setting: 'trustSystemCertificates' } : {}) };
    }
    const mode = config.networkProxyMode;
    if (probe.code === 'provider.test_unreachable' && support().proxy && mode !== 'system' && mode !== 'manual' && proxyForUrl(provider.baseUrl, computerProxy())) {
      return { ...probe, code: 'provider.test_proxy_available', setting: 'networkProxyMode', error: '连不上,而这台电脑设了代理。要走它试试吗?' };
    }
    return probe;
  }

  return { support, apply, explainTest, agentFor, environmentProxy, windowsProxy, proxyHref };
})();
Object.assign(OutboundNetworkHooks, OutboundNetwork);
