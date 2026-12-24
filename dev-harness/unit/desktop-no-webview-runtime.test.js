'use strict';
// Without the WebView2 runtime the desktop program says that it goes on in the default browser — and must then do so (3.2.1).
// The fallback for a missing runtime ran while the window handle was still being created; hiding the taskbar button there
// recreates the handle, which started the web view again, until the stack overflowed. Every start ended right after the box.
// The real window code is compiled and run on a desktop of its own (nothing appears on the screen), with the loader pointed
// at an empty runtime folder. The probe presses OK in the box and reports what happened next.
// RUYI_TEST_DESKTOP_CS points it at another RuyiDesktop.cs, to see it fail there.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');

const DESKTOP = path.resolve(__dirname, '../../ruyi-workbench/desktop');
const PROBE = `using System; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;
namespace RuyiDesktop {
  static class NoRuntimeProbe {
    delegate bool EnumProc(IntPtr window, IntPtr param);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr attributes);
    [DllImport("user32.dll")] static extern bool SetThreadDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern bool EnumThreadWindows(uint thread, EnumProc each, IntPtr param);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int message, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    static void Say(string line) { Console.WriteLine(line); Console.Out.Flush(); }
    static IntPtr MessageBoxOf(uint thread) {
      IntPtr found = IntPtr.Zero;
      EnumThreadWindows(thread, delegate(IntPtr window, IntPtr param) {
        var name = new StringBuilder(32); GetClassName(window, name, name.Capacity);
        if (name.ToString() == "#32770") { found = window; return false; }
        return true;
      }, IntPtr.Zero);
      return found;
    }
    static void Run(IntPtr desktop) {
      if (!SetThreadDesktop(desktop)) { Say("NO-DESKTOP"); return; }
      ShellForm.LaunchUri = delegate(string uri) { Say("OPENED " + uri); return true; };
      ShellForm window = null;
      uint thread = GetCurrentThreadId(); int ticks = 0, after = 0; bool pressed = false;
      var timer = new System.Windows.Forms.Timer { Interval = 100 };   // started first: the box may come while the window is being built
      timer.Tick += delegate {
        IntPtr box = MessageBoxOf(thread);
        if (box != IntPtr.Zero) { if (!pressed) Say("BOX"); pressed = true; PostMessage(box, 0x0010, IntPtr.Zero, IntPtr.Zero); return; }
        if (pressed && window != null && ++after == 15) { Say("STAYS visible=" + window.Visible + " taskbar=" + window.ShowInTaskbar); Environment.Exit(0); }
        if (++ticks == 300) { Say("NOTHING"); Environment.Exit(3); }
      };
      timer.Start();
      window = new ShellForm(new ServerHost());
      window.BeginInvoke((Action)delegate { window.OnServerUrl("http://127.0.0.1:9/"); });   // as Main does once the service answers
      Application.Run(window);
      Say("ENDED");
    }
    [STAThread] static void Main(string[] a) {
      IntPtr desktop = CreateDesktop(a[0], IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
      var ui = new Thread((ThreadStart)delegate { Run(desktop); }); ui.SetApartmentState(ApartmentState.STA); ui.Start(); ui.Join();
    }
  }
}`;

test('without a WebView2 runtime the program opens the default browser and stays', { skip: process.platform !== 'win32' }, t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-desktop-noruntime-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const exe = path.join(root, 'probe.exe'), probe = path.join(root, 'Probe.cs'), empty = path.join(root, 'no-runtime');
  fs.writeFileSync(probe, PROBE);
  fs.mkdirSync(empty);
  cp.execFileSync(path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), ['/nologo', '/target:exe', '/platform:x64', '/codepage:65001',
    '/main:RuyiDesktop.NoRuntimeProbe', '/out:' + exe, '/r:System.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll',
    process.env.RUYI_TEST_DESKTOP_CS || path.join(DESKTOP, 'RuyiDesktop.cs'), path.join(DESKTOP, 'DesktopLifetimeHost.cs'), probe], { windowsHide: true, timeout: 120000, stdio: 'pipe' });
  fs.copyFileSync(path.join(DESKTOP, 'WebView2Loader.dll'), path.join(root, 'WebView2Loader.dll'));
  const env = { ...process.env, RUYI_HOME: path.join(root, 'data'), WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: empty };
  const run = cp.spawnSync(exe, ['ruyi-test-' + process.pid], { env, cwd: root, windowsHide: true, encoding: 'utf8', timeout: 60000 });
  const said = String(run.stdout || '').trim().split(/\r?\n/);
  // The address may arrive before or after OK is pressed in the box; it is opened once, and the program is still there afterwards.
  assert.deepEqual(said.slice().sort(), ['BOX', 'OPENED http://127.0.0.1:9/', 'STAYS visible=False taskbar=False'], String(run.stderr || '').slice(0, 600));
  assert.equal(said[2], 'STAYS visible=False taskbar=False');
  assert.equal(run.status, 0);
});
