'use strict';
// The desktop window shows the workbench and nothing else (3.2.1). It has no address bar, so a foreign page in it looks like
// Ruyi. Links that ask for a new window always went to the browser of the user; an address that replaces the page itself (an
// area in a picture, a form, a dropped file) opened inside the window.
//   [A] which addresses may replace the page, and that one the window cannot read is stopped like a foreign one;
//   [W] the real window code with a real WebView2, never shown: a click that would leave the workbench is stopped and handed
//       over, the page stays, and its own next page still opens.
// RUYI_TEST_DESKTOP_CS points it at another RuyiDesktop.cs, to see it fail there.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), cp = require('node:child_process');

const DESKTOP = path.resolve(__dirname, '../../ruyi-workbench/desktop');
const WEBVIEW = path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/EdgeWebView/Application');
const PROBE = `using System; using System.Reflection; using System.Runtime.Serialization; using System.Threading; using System.Windows.Forms;
namespace RuyiDesktop {
  sealed class Leaving : ICoreWebView2NavigationStartingEventArgs {   // stands in for the web view: an address, or a failure to read it
    public string Address; public int Answer, Stopped;
    public int get_Uri(out string uri) { uri = Address; return Answer; }
    public int get_IsUserInitiated(out int yes) { yes = 1; return 0; }
    public int get_IsRedirected(out int yes) { yes = 0; return 0; }
    public int get_RequestHeaders(out IntPtr headers) { headers = IntPtr.Zero; return 0; }
    public int get_Cancel(out int yes) { yes = Stopped; return 0; }
    public int put_Cancel(int yes) { Stopped = yes; return 0; }
  }
  static class StaysHomeProbe {
  [STAThread] static void Main(string[] a) {
    if (a[0] == "ask") {
      var form = (ShellForm)FormatterServices.GetUninitializedObject(typeof(ShellForm)); GC.SuppressFinalize(form);
      typeof(ShellForm).GetField("serverUrl", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(form, a[1] == "none" ? null : a[1]);
      for (int i = 2; i < a.Length; i++) Console.WriteLine(form.StaysInWindow(a[i]));
      var guard = (ICoreWebView2NavigationStartingEventHandler)Activator.CreateInstance(typeof(ShellForm).GetNestedType("NavHandler", BindingFlags.NonPublic), form);
      foreach (var leaving in new[] { new Leaving { Address = a[2] }, new Leaving { Address = "https://example.invalid/" }, new Leaving { Answer = unchecked((int)0x80004005) }, new Leaving() }) {
        guard.Invoke(null, leaving); Console.WriteLine("stopped " + leaving.Stopped);
      }
      return;
    }
    ShellForm.LaunchUri = delegate(string uri) { Console.WriteLine("OPENED " + uri); return true; };
    var window = new ShellForm(new ServerHost()); IntPtr created = window.Handle;
    window.OnServerUrl(a[1]);
    new Thread((ThreadStart)delegate { Console.In.ReadToEnd(); Environment.Exit(0); }) { IsBackground = true }.Start();
    Application.Run();
  }
} }`;

function build(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-desktop-home-')));
  t.after(async () => {   // the web view lets go of its files a moment after the window is gone
    for (let tries = 0; tries < 60; tries++) { try { fs.rmSync(root, { recursive: true, force: true }); return; } catch { await new Promise(done => setTimeout(done, 250)); } }
  });
  const exe = path.join(root, 'probe.exe'), probe = path.join(root, 'Probe.cs');
  fs.writeFileSync(probe, PROBE);
  cp.execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
    '/main:RuyiDesktop.StaysHomeProbe', '/out:' + exe, '/r:System.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll',
    process.env.RUYI_TEST_DESKTOP_CS || path.join(DESKTOP, 'RuyiDesktop.cs'), path.join(DESKTOP, 'DesktopLifetimeHost.cs'), probe], { windowsHide: true, timeout: 120000, stdio: 'pipe' });
  fs.copyFileSync(path.join(DESKTOP, 'WebView2Loader.dll'), path.join(root, 'WebView2Loader.dll'));
  return { root, exe };
}

test('[A] only the workbench itself and the waiting page may fill the window', { skip: process.platform !== 'win32' }, t => {
  const { exe } = build(t);
  let stopped = [];
  const ask = (own, ...list) => {
    const said = cp.execFileSync(exe, ['ask', own, ...list], { windowsHide: true, encoding: 'utf8', timeout: 30000 }).trim().split(/\r?\n/);
    stopped = said.slice(list.length).map(line => line.replace('stopped ', ''));
    return said.slice(0, list.length);
  };
  const home = 'http://127.0.0.1:8765/';
  const stays = [home, home + '?token=x#y', 'blob:http://127.0.0.1:8765/9a', 'data:text/html;charset=utf-8;base64,PGh0bWw+'];
  const leaves = ['https://example.invalid/', 'http://127.0.0.1:8766/', 'http://localhost:8765/', 'https://127.0.0.1:8765/', 'http://127.0.0.1:8765@example.invalid/',
    'http://127.0.0.1.example.invalid:8765/', 'blob:https://example.invalid/9a', 'file:///C:/x.html', 'mailto:a@example.invalid', 'about:blank', 'ms-settings:'];
  assert.deepEqual(ask(home, ...stays), stays.map(() => 'True'));
  assert.deepEqual(stopped, ['0', '1', '1', '1'], 'its own page opens; a foreign one, one whose address cannot be read and one without an address do not');
  assert.deepEqual(ask(home, ...leaves), leaves.map(() => 'False'));
  assert.deepEqual(ask('none', home, 'data:text/html,x'), ['False', 'True'], 'before the service has an address only the waiting page is shown');
});

test('[W] a click that would leave the workbench goes to the browser of the user and the page stays', { skip: process.platform !== 'win32' || !fs.existsSync(WEBVIEW) }, async t => {
  const { root, exe } = build(t);
  const seen = [], foreign = [];
  const listen = async handler => { const server = http.createServer(handler); await new Promise(done => server.listen(0, '127.0.0.1', done)); t.after(() => { server.closeAllConnections(); server.close(); }); return `http://127.0.0.1:${server.address().port}/`; };
  // The web view may send the first request before it hears that it must stop. What counts is that the foreign page never runs.
  const away = await listen((req, res) => { foreign.push(req.url); res.setHeader('content-type', 'text/html'); res.end(`<script>fetch('/shown')</script>`); });
  const home = await listen((req, res) => {
    seen.push(req.url); res.setHeader('content-type', 'text/html');
    res.end(req.url === '/' ? `<map name="m"><area id="a" shape="default" href="${away}away"></map><img usemap="#m" width="40" height="40">
      <script>setTimeout(() => { document.getElementById('a').click(); setTimeout(() => { fetch('/still-here').then(() => { location.href = '/next'; }); }, 1500); }, 200);</script>` : 'ok');
  });
  const env = { ...process.env, RUYI_HOME: path.join(root, 'data') };
  const child = cp.spawn(exe, ['run', home], { env, cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
  const gone = new Promise(done => child.on('exit', done));
  let said = ''; child.stdout.on('data', chunk => { said += chunk; });
  try {
    for (const end = Date.now() + 60000; Date.now() < end && !foreign.includes('/shown') && !seen.includes('/next');) await new Promise(done => setTimeout(done, 100));
  } finally { child.stdin.end(); await gone; }
  assert.ok(!foreign.includes('/shown'), 'the foreign page was not shown in the window');
  assert.deepEqual(said.trim().split(/\r?\n/), ['OPENED ' + away + 'away'], 'it was handed over once');
  assert.ok(seen.includes('/still-here') && seen.includes('/next'), 'the page stayed and its own next page opened: ' + seen.join(' '));
});
