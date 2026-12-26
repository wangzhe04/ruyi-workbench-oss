// Windows does not go to sleep by itself while threads work (3.4; plan 170, item 11). On as shipped, one switch in the settings.
//
// What counts as work:
//   - a turn or a crew runs. A turn that only waits for an answer of the person does not count, nor one that waits for the folder of such a turn:
//     nothing goes on until the person is there. A crew counts as long as one of its helpers goes on without the person.
//   - between two rounds: a scheduled task that asks a model is due within the hour, and a thread that the steward looks after is not finished.
//     Nothing says for sure that a thread is finished. So this is one that the steward would carry on after a restart (13p stewardRecoveryEvents),
//     or one that moved within the last two hours; not the thread of the round itself, not a stopped one, not one that waits for the person.
// When none of this is so, the computer may sleep again at once. A background command (shell_start) does not count: a web server left running
// would keep the computer awake for days.
//
// Only sleep that Windows begins by itself is held off. The person's own sleep, the closed lid and the battery stay as they are.
//
// How: Windows forgets such a wish when the program that made it ends, so a program has to live as long as the wish. Neither the browser version
// nor the program window has one that could be asked: Node cannot call Windows, and the line between the window and the server knows only the few
// messages of starting and closing, which an older window would refuse. So both use the same small helper: the PowerShell that comes with Windows,
// started when there is work for the first time. It reads "1" and "0" from its input and sleeps in between. Windows tells it when the power cable
// is pulled or put back (PowerSettingRegisterNotification). Its input ends with this program, however that one ends, and then the helper ends too.
// Nothing is asked again and again: every change of a thread, of a scheduled task or of the settings passes over RUYI_EVENTS.
//
// Nobody calls this file by name: it binds what it offers to ComputerAwakeHooks, and so stays outside the ring of modules.
const ComputerAwake = (() => {
  const HOUR = 60 * 60 * 1000, BEGIN_MS = 15000, SOON_MS = 250, LINGER_MS = 10 * 60 * 1000, STEADY_MS = 10 * 60 * 1000, LATE_MS = 5 * 60 * 1000;
  // PowerRequestSystemRequired (1) and not SetThreadExecutionState: the request belongs to the program and not to one of its threads, and it carries
  // a reason that `powercfg /requests` shows. 0x8013: a power setting changed; the value stands behind a Guid and a length (20 bytes): 0 is the cable.
  const SCRIPT = `$ErrorActionPreference = 'Stop'
Add-Type -IgnoreWarnings -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RuyiAwake {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Reason { public uint Version; public uint Flags; [MarshalAs(UnmanagedType.LPWStr)] public string Text; }
  [StructLayout(LayoutKind.Sequential)]
  struct Power { public byte Line; public byte Battery; public byte Percent; public byte Saver; public int Left; public int Full; }
  [UnmanagedFunctionPointer(CallingConvention.Winapi)]
  delegate uint PowerChanged(IntPtr context, uint type, IntPtr setting);
  [StructLayout(LayoutKind.Sequential)]
  struct Listener { public PowerChanged Call; public IntPtr Context; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr PowerCreateRequest(ref Reason reason);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool PowerSetRequest(IntPtr request, int type);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool PowerClearRequest(IntPtr request, int type);
  [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out Power power);
  [DllImport("powrprof.dll")] static extern uint PowerSettingRegisterNotification(ref Guid setting, uint flags, ref Listener listener, out IntPtr handle);
  static readonly object Gate = new object();
  static IntPtr request;
  static PowerChanged keep;
  static bool wanted, battery, held;
  static uint Changed(IntPtr context, uint type, IntPtr setting) {
    if (type == 0x8013 && setting != IntPtr.Zero) { lock (Gate) { battery = Marshal.ReadInt32(setting, 20) != 0; Apply(); } }
    return 0;
  }
  static void Apply() {
    bool on = wanted && !battery;
    if (on == held) return;
    if (on ? PowerSetRequest(request, 1) : PowerClearRequest(request, 1)) held = on;
  }
  public static void Run() {
    Reason reason = new Reason(); reason.Flags = 1; reason.Text = "Ruyi: threads are working";
    request = PowerCreateRequest(ref reason);
    if (request == IntPtr.Zero || request == new IntPtr(-1)) throw new InvalidOperationException("PowerCreateRequest " + Marshal.GetLastWin32Error());
    Power power;
    battery = GetSystemPowerStatus(out power) && power.Line == 0;
    Guid source = new Guid("5d3e9a59-e9d5-4b00-a6bd-ff34ff516548");
    keep = Changed;
    Listener listener = new Listener(); listener.Call = keep;
    IntPtr handle;
    PowerSettingRegisterNotification(ref source, 2, ref listener, out handle);
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      lock (Gate) { wanted = line.Trim() == "1"; Apply(); Console.Out.WriteLine(held ? "1" : wanted && !battery ? "refused" : "0"); Console.Out.Flush(); }
    }
  }
}
'@
[RuyiAwake]::Run()`;
  function startHelper() {
    const executable = programToStart('powershell.exe'), env = { PSModulePath: path.join(path.dirname(executable), 'Modules') };   // its own modules only, and no key of a model service
    for (const name of ['SystemRoot', 'SystemDrive', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']) if (process.env[name]) env[name] = process.env[name];
    return cp.spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env, cwd: path.dirname(executable) });
  }

  const waitsForPerson = sessionId => [pendingQuestions, pendingPermissions, pendingPlans].some(table => [...table.values()].some(row => row?.sessionId === sessionId && !row.commandApplying));
  // The question of a helper stands under the number of its thread and not of the helper. Which helpers wait is known to the run (09 onPermissionWait).
  const crewWaits = ({ run, permissionWaits }) => { const at = (run.nodes || []).filter(node => node?.status === 'running'); return at.length > 0 && at.every(node => permissionWaits?.has(node.id)); };
  const works = () => [...turnSettlers.keys()].some(sessionId => !waitsForPerson(sessionId) && !stewardArbiterWait(sessionId)?.lock?.asks)
    || [...activeAgentRuns.values()].some(live => live?.run?.status === 'running' && !crewWaits(live));
  // When the next round is due, if there is one within the hour and something for it to look after; otherwise 0.
  async function roundAhead(config) {
    if (config.stewardEnabledV1 !== true || config.schedulerEnabledV1 !== true || stewardRunnerRuntime.stopped) return 0;
    const now = schedulerClockNow();
    const due = Math.min(...schedulerRuntime.tasks.filter(task => task.state.enabled && task.payload.kind !== 'reminder').map(task => Date.parse(task.state.nextFireAt)).filter(at => at > now - LATE_MS));
    if (!(due <= now + HOUR)) return 0;
    for (const row of await stewardThreadDigestRows(config)) {
      if (!row.watched || ['stopped', 'needs_you'].includes(row.state) || !(Date.now() - Date.parse(row.updatedAt) < 2 * HOUR)) continue;
      const head = await stewardReadSessionHead(row.sessionId);
      if (head && threadOriginOf(head) !== 'schedule' && !stewardQuickThread(head)) return due;
    }
    return (await stewardRecoveryEvents(config)).length ? due : 0;
  }

  function create({ start = startHelper, beginMs = BEGIN_MS, soonMs = SOON_MS, lingerMs = LINGER_MS, steadyMs = STEADY_MS } = {}) {
    let why = '', held = false, child = null, begun = 0, failures = 0, refused = false, looking = null, again = false, over = false;
    const timers = {};
    const later = (name, ms, work) => { clearTimeout(timers[name]); timers[name] = setTimeout(() => { timers[name] = null; work(); }, ms); timers[name].unref?.(); };
    const drop = name => { clearTimeout(timers[name]); timers[name] = null; };
    function end() {
      const old = child; child = null; held = false;
      if (!old) return;
      try { old.stdin.end(); } catch { /* it is gone already */ }
      try { old.kill(); } catch { /* the same */ }
    }
    // Where PowerShell may not run, or not compile (a company's rules), the computer sleeps as before: tried twice, said once in the log.
    // One that had run for ten minutes and is then ended (the Task Manager, a virus scanner) is no such case: the count begins anew.
    function lost(one, detail) {
      if (child !== one) return;
      if (one && performance.now() - begun >= steadyMs) failures = 0;
      child = null; held = false; failures += 1;
      if (failures < 2 && why && !over) hold(true);
      else if (failures === 2) logEvent({ kind: 'computer_awake_unavailable', detail: String(detail).slice(0, 200) });
    }
    function hold(on) {
      if (on === held) return;
      if (on && !child) {
        if (failures >= 2) return;
        try { child = start(); } catch (error) { failures = 1; lost(null, error?.code || error); return; }
        const mine = child; begun = performance.now();
        mine.once('error', error => lost(mine, error?.code || error)); mine.once('exit', code => lost(mine, 'exit ' + code));
        mine.stdin.on('error', () => { /* its end is told by 'exit' */ });
        mine.stdout?.on('data', text => { if (refused || !String(text).includes('refused')) return; refused = true; logEvent({ kind: 'computer_awake_refused' }); });   // Windows said no although there is mains power
      }
      held = on;
      try { child?.stdin.write(on ? '1\n' : '0\n'); } catch { /* the same */ }
      if (on) drop('linger'); else later('linger', lingerMs, end);
    }
    // Work of a few seconds starts no helper. The end of work counts at once.
    function want(reason) {
      const before = why; why = reason;
      if (!reason) { drop('begin'); hold(false); } else if (!before) later('begin', beginMs, () => hold(true));
    }
    async function decide() {
      const config = lastGoodConfig || await readConfig();
      drop('round');
      if (config.keepComputerAwake === false) return '';
      if (works()) return 'works';
      const due = await roundAhead(config);
      if (works()) return 'works';
      if (due) later('round', Math.max(0, due - schedulerClockNow()) + LATE_MS, look);   // the round did not come: look once more
      return due ? 'round' : '';
    }
    function look() {
      again = true;
      return looking ||= (async () => { while (again && !over) { again = false; const reason = await decide(); if (!over) want(reason); } })()
        .catch(error => { want(''); logEvent({ kind: 'computer_awake_unknown', error: String(error?.code || error).slice(0, 200) }); }).finally(() => { looking = null; });
    }
    const leave = RUYI_EVENTS.subscribe(name => { if (!timers.soon && (name.startsWith('thread.') || name === 'schedule.changed' || name === 'config.written')) later('soon', soonMs, look); });
    void look();
    return { look, state: () => ({ why, held }), stop() { over = true; leave(); for (const name of Object.keys(timers)) drop(name); why = ''; end(); } };
  }

  let running = null;
  // 13 when the server listens, 13 and 13ax when it ends. A program that is no server keeps nobody awake.
  const start = () => { if (process.platform === 'win32') running ||= create(); };
  const stop = () => { running?.stop(); running = null; };
  return Object.assign(ComputerAwakeHooks, { start, stop, create, startHelper });
})();
