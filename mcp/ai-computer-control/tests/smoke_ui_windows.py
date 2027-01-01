"""ui_step and ui_invoke with real windows: small ones of our own (ui_window.py, and one made with WPF) that stay behind the others and never take the
keyboard. No mouse, no keyboard, no clipboard. Not part of the CI subset: it needs the package uiautomation and a desktop.

Run: python -X utf8 tests/smoke_ui_windows.py [test_…]
"""

import base64
import os
import subprocess
import sys
import tempfile
import time
import types

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))
os.environ["WCW_DATA_DIR"], os.environ["ACC_STOP_KEY"] = tempfile.mkdtemp(prefix="acc_smoke_ui_"), "off"      # no hot key and no label

import ai_computer_control.server  # noqa: E402,F401
from ai_computer_control.tools import uia  # noqa: E402
from ai_computer_control.tools.ui_step import ui_step  # noqa: E402
from ai_computer_control.utils import final, front, screens, uia_rows  # noqa: E402
from ai_computer_control.utils import hands  # noqa: E402
from ai_computer_control.utils.hands import HANDS  # noqa: E402
from ai_computer_control.utils.sharing import SHARE  # noqa: E402

if not uia._AVAILABLE or sys.platform != "win32":
    print("SKIP: uiautomation is not installed")
    raise SystemExit(0)


def _refuse(*_a, **_k):
    raise RuntimeError("no real mouse and no real keyboard in this test")


HANDS.key = HANDS.mouse = HANDS.move = _refuse
_FAILURES = []
_WPF = """
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
Add-Type 'using System; using System.Runtime.InteropServices; public static class N { [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i); [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v); [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int g, uint f); }'
Add-Type -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml 'using System; using System.Windows; using System.Windows.Controls; using System.Windows.Controls.Primitives; using System.Windows.Documents;
public static class H { public static int Count; public static TextBlock Status;
  static RoutedEventHandler Work(Exception e) { return (s, a) => { Status.Text = "done " + ++Count; throw e; }; }
  public static void On(Hyperlink one, Hyperlink two, ToggleButton box) { one.Click += Work(new InvalidOperationException()); two.Click += Work(new NotImplementedException()); box.Checked += Work(new InvalidOperationException()); } }'
$w = New-Object Windows.Window; $w.Title = 'TITLE'; $w.Width = 900; $w.Height = 400; $w.ShowActivated = $false; $w.ShowInTaskbar = $false
$panel = New-Object Windows.Controls.WrapPanel
$name = New-Object Windows.Controls.TextBox; $name.Width = 180; [Windows.Automation.AutomationProperties]::SetName($name, 'Name'); [void]$panel.Children.Add($name)
$script:n = 0; $script:status = New-Object Windows.Controls.TextBlock; $status.Text = 'not saved'; $status.Width = 200
$script:t = New-Object Windows.Threading.DispatcherTimer; $t.Interval = [TimeSpan]::FromMilliseconds(DELAY); $t.Add_Tick({ $script:t.Stop(); $script:n++; $script:status.Text = "saved $($script:n)" })
$save = New-Object Windows.Controls.Button; $save.Content = 'Save'; $save.Add_Click({ $script:t.Start() }); [void]$panel.Children.Add($save)
$add = New-Object Windows.Controls.Button; $add.Content = 'Add'; $add.Add_Click({ $b = New-Object Windows.Controls.Button; $b.Content = 'Fresh'; [void]$panel.Children.Add($b) }); [void]$panel.Children.Add($add)
[void]$panel.Children.Add($status)
$links = foreach ($words in 'Send now', 'Order now') { $t0 = New-Object Windows.Controls.TextBlock; $l = New-Object Windows.Documents.Hyperlink; $l.Inlines.Add($words); $t0.Inlines.Add($l); [void]$panel.Children.Add($t0); $l }
$box = New-Object Windows.Controls.CheckBox; $box.Content = 'Agree'; [void]$panel.Children.Add($box); [H]::Status = New-Object Windows.Controls.TextBlock; [H]::Status.Text = 'done 0'; [void]$panel.Children.Add([H]::Status)
[H]::On($links[0], $links[1], $box)
foreach ($i in 1..60) { $b = New-Object Windows.Controls.Button; $b.Content = "Item $i"; $b.Width = 100; [void]$panel.Children.Add($b) }
LIST
$w.Content = $panel
$w.Add_SourceInitialized({ $h = (New-Object Windows.Interop.WindowInteropHelper $w).Handle; [void][N]::SetWindowLong($h, -20, ([N]::GetWindowLong($h, -20) -bor 0x08000000))
  [void][N]::SetWindowPos($h, [IntPtr]1, 0, 0, 0, 0, 0x13); [Console]::Out.WriteLine([int64]$h); [Console]::Out.Flush() })
$end = New-Object Windows.Threading.DispatcherTimer; $end.Interval = [TimeSpan]::FromSeconds(120); $end.Add_Tick({ $w.Close() }); $end.Start()
[void]$w.ShowDialog()
"""
# Three lines of a list, all with the same name for the accessibility interface, each with a button that removes it.
_LIST = """
$script:list = New-Object Windows.Controls.ListBox; $list.Width = 400; $panel.Children.Insert(0, $list)
foreach ($file in 'a.txt', 'b.txt', 'c.txt') { $line = New-Object Windows.Controls.StackPanel; $line.Orientation = 'Horizontal'
  $words = New-Object Windows.Controls.TextBlock; $words.Text = $file; [void]$line.Children.Add($words)
  $b = New-Object Windows.Controls.Button; $b.Content = 'Delete'; $b.Tag = $line; $b.Add_Click({ param($from) [H]::Status.Text = "deleted $($from.Tag.Children[0].Text)"; $script:list.Items.Remove($from.Tag) }); [void]$line.Children.Add($b)
  [void]$list.Items.Add($line) }
"""


# A usual window, made with WinForms like many small programs: it can be activated, so only for a desktop that nobody sees (test_usual).
_FORMS = """
Add-Type -AssemblyName System.Windows.Forms
$w = New-Object Windows.Forms.Form; $w.Text = 'TITLE'; $w.Width = 700; $w.Height = 420
$said = New-Object Windows.Forms.Label; $said.Text = 'done 0'; $said.SetBounds(10, 340, 300, 24); $w.Controls.Add($said); $script:n = 0
$did = { $script:n++; $said.Text = "done $($script:n)" }
$button = New-Object Windows.Forms.Button; $button.Text = 'Save'; $button.SetBounds(10, 40, 90, 26); $button.Add_Click($did); $w.Controls.Add($button)
$box = New-Object Windows.Forms.CheckBox; $box.Text = 'Agree'; $box.SetBounds(110, 40, 90, 26); $box.Add_CheckedChanged($did); $w.Controls.Add($box)
$one = New-Object Windows.Forms.RadioButton; $one.Text = 'Fast'; $one.SetBounds(210, 40, 90, 26); $one.Add_CheckedChanged($did); $w.Controls.Add($one)
$field = New-Object Windows.Forms.TextBox; $field.AccessibleName = 'Name'; $field.SetBounds(10, 80, 180, 26); $field.Add_TextChanged($did); $w.Controls.Add($field)
$place = New-Object Windows.Forms.ComboBox; $place.AccessibleName = 'Place'; $place.DropDownStyle = 'DropDownList'; [void]$place.Items.AddRange(@('Oslo', 'Paris', 'Rome')); $place.SetBounds(210, 80, 120, 26)
$place.Add_SelectedIndexChanged($did); $w.Controls.Add($place)
$list = New-Object Windows.Forms.ListBox; $list.AccessibleName = 'Kinds'; [void]$list.Items.AddRange(@('Everything', 'Paper', 'Lamps')); $list.SetBounds(10, 120, 180, 80); $list.Add_SelectedIndexChanged($did); $w.Controls.Add($list)
$tabs = New-Object Windows.Forms.TabControl; $tabs.SetBounds(10, 210, 380, 110); [void]$tabs.TabPages.Add('First'); [void]$tabs.TabPages.Add('Second'); $tabs.Add_SelectedIndexChanged($did); $w.Controls.Add($tabs)
$menu = New-Object Windows.Forms.MenuStrip; $top = $menu.Items.Add('Sort'); [void]$top.DropDownItems.Add('By price', $null, $did); $w.Controls.Add($menu); $w.MainMenuStrip = $menu
$end = New-Object Windows.Forms.Timer; $end.Interval = 120000; $end.Add_Tick({ $w.Close() }); $end.Start()
$w.Add_Shown({ [Console]::Out.WriteLine([int64]$w.Handle); [Console]::Out.Flush() })
[void]$w.ShowDialog()
"""


def check(cond, msg):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


class Window:
    def __init__(self, extra=90, delay=0, wpf=False, lines=False, fields=False, forms=False, usual=False):
        self.title, self.wpf = f"Ruyi smoke {os.getpid()} {time.time_ns() % 100000}", wpf or forms
        if wpf or forms:
            script = (_FORMS if forms else _WPF).replace("TITLE", self.title).replace("DELAY", str(max(1, delay))).replace("LIST\n", _LIST if lines else "\n")
            cmd = ["powershell", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-EncodedCommand", base64.b64encode(script.encode("utf-16-le")).decode()]
        else:
            cmd = [sys.executable, "-X", "utf8", os.path.join(_ROOT, "tests", "ui_window.py"), self.title, str(extra), str(delay), *(["fields"] if fields else []), *(["usual"] if usual else [])]
        self.process = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8")
        self.handle = int(self.process.stdout.readline())
        time.sleep(1.5 if wpf else 0.3)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        check(front.WINDOWS.front() != self.handle, "the window has never come to the front")
        if self.wpf:
            self.process.kill()
        else:
            self.process.stdin.close()
            try:
                self.process.wait(5)
            except subprocess.TimeoutExpired:
                self.process.kill()


def step(shown, name=None, **how):
    t = time.perf_counter()
    out = ui_step(name, window=how.pop("window", shown.handle), **how)
    step.took = (time.perf_counter() - t) * 1000
    return out


def test_plain():
    print("a plain program")
    with Window() as w:
        first = step(w, "Save"), step.took
        out = step(w, "Save", window=w.title)
        check(first[0].get("changed") == [{"control": "Text saved 1", "was": "not saved"}] and out.get("changed") == [{"control": "Text saved 2", "was": "saved 1"}],
              f"press and see: {first[1]:.0f} ms with reading the list, then {step.took:.0f} ms {out}")
        out = step(w, "Name", action="set_value", text="Ada")
        check(out["ok"] and out.get("confirmed") is True and out["did"] == "set_value", f"fill ({step.took:.0f} ms)")
        out = step(w, "Agree")
        check(out["ok"] and out.get("state") == "on" and out["changed"] == [{"control": "CheckBox Agree [on]"}], f"tick ({step.took:.0f} ms) {out.get('changed')}")
        out = step(w, "Next page")
        check(set(out.get("new", [])) == {"Text City", "Edit City", "Button Back"} and "CheckBox Agree [on]" in out.get("gone", []) and "Button Next page" in out["gone"],
              f"another page ({step.took:.0f} ms): new {out.get('new')}, gone {out.get('gone')}")
        out = step(w, "City", action="set_value", text="Paris")
        check(out["ok"] and out.get("confirmed") is True, "and its field is filled")
        out = step(w, "Ask")
        box = (out.get("opened") or [{}])[0]
        check(box.get("title") == w.title + " two" and box.get("controls") == ["Text The file is there already.", "Button Yes"], f"a window opens ({step.took:.0f} ms) {box}")
        out = step(w, "Yes", window=box["handle"])
        check(out["ok"] and out.get("closed") is True, "and is closed by its button")
        out = step(w, "Lock")
        check("Button Save [cannot be used]" in [row["control"] for row in out.get("changed", [])], f"a button is switched off by another {out.get('changed')}")
        check(step(w, "Save")["ok"] is False, "and cannot be pressed any more")
        out = step(w, "Item 9")
        check(out["ok"] and out["seen"] is False and step.took < 3000, f"a button without effect ({step.took:.0f} ms)")
        kept = uia_rows._kept[w.handle]
        names = sorted((row.kind, row.name, row.state) for row in kept.rows.values())
        fresh = uia._run_bounded(lambda: uia_rows.Sheet(w.handle), 15)
        check(names == sorted((row.kind, row.name, row.state) for row in fresh.rows.values()), "after all this the kept list is the same as a new one")
        old, uia_rows._BROWSERS = uia_rows._BROWSERS, ("RuyiSmokeWindow",)
        try:
            some = uia._run_bounded(lambda: uia_rows.Sheet(w.handle), 15)
        finally:
            uia_rows._BROWSERS = old
        check(some.cut or len(some.rows) == len(fresh.rows), f"read level by level it is the same, too ({len(some.rows)} controls)")


def test_unfocused():
    print("an act wants neither the keyboard nor its window in front")
    own = sys.modules["uiautomation.uiautomation"]._AutomationClient.instance()
    try:
        left = own.IUIAutomation.QueryInterface(own.UIAutomationCore.IUIAutomation2).AutoSetFocus
    except Exception as e:  # noqa: BLE001
        left = e
    # The windows of this test can never take the keyboard, so they do not show it. A usual one (WinForms) in the background: 2.0 s for each act with it, 0.003 s without.
    check(left == 0 and uia_rows.client().IUIAutomation is own.IUIAutomation, f"Windows does not give the focus by itself ({left!r})")


def test_usual():
    print("windows that could come to the front, on a desktop that nobody sees")
    import msvcrt
    import win32con
    import win32event
    import win32job
    import win32process
    import win32service
    name = f"RuyiSmoke{os.getpid()}"
    desk = win32service.CreateDesktop(name, 0, 0x10000000, None)      # what is started there stays there: nobody's front window, keyboard or pointer can be taken
    with tempfile.TemporaryFile() as out:
        how = win32process.STARTUPINFO()
        how.lpDesktop, how.dwFlags, how.hStdOutput, how.hStdError = name, win32con.STARTF_USESTDHANDLES, msvcrt.get_osfhandle(out.fileno()), msvcrt.get_osfhandle(out.fileno())
        os.set_handle_inheritable(how.hStdOutput, True)
        run, thread, _, _ = win32process.CreateProcess(None, subprocess.list2cmdline([sys.executable, "-X", "utf8", os.path.abspath(__file__), "there"]), None, None, True, win32con.CREATE_NO_WINDOW | win32con.CREATE_SUSPENDED, None, None, how)
        job = win32job.CreateJobObject(None, "")      # with this test ends what it has started there, also when it is broken off: nobody could see it and close it
        limits = win32job.QueryInformationJobObject(job, win32job.JobObjectExtendedLimitInformation)
        limits["BasicLimitInformation"]["LimitFlags"] = win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        win32job.SetInformationJobObject(job, win32job.JobObjectExtendedLimitInformation, limits)
        win32job.AssignProcessToJobObject(job, run)
        win32process.ResumeThread(thread)
        thread.Close()
        if win32event.WaitForSingleObject(run, 150000):
            win32process.TerminateProcess(run, 9)
        code = win32process.GetExitCodeProcess(run)
        out.seek(0)
        said = out.read().decode("utf-8", "replace")
    rows = [line for line in said.splitlines() if line.startswith("  [")]
    desk.CloseDesktop()
    print("\n".join(rows))
    check(code == 0 and len(rows) > 15, f"all of it has been done there ({len(rows)}, {code}) {said[-600:] if code else ''}")


def there():
    """Runs on that desktop. Windows gives no window the front there, but a program that was made active has an active window and a focus."""
    import win32api
    import win32service
    where = win32service.GetUserObjectInformation(win32service.GetThreadDesktop(win32api.GetCurrentThreadId()), win32service.UOI_NAME)
    if not where.startswith("RuyiSmoke"):
        raise SystemExit(f"not on {where}: these windows could take the front from whoever works there")
    import ctypes
    from ctypes import wintypes as w_
    user = ctypes.windll.user32

    class Info(ctypes.Structure):
        _fields_ = [("size", w_.DWORD), ("flags", w_.DWORD), *[(name, w_.HWND) for name in ("active", "focus", "capture", "menu", "moved", "caret")], ("rect", w_.RECT)]

    def active(window):
        row = Info(ctypes.sizeof(Info))
        user.GetGUIThreadInfo(user.GetWindowThreadProcessId(w_.HWND(window), None), ctypes.byref(row))
        return row.active or 0, row.focus or 0
    do, took = uia._do, []

    def timed(how, sure):
        def call():
            began = time.perf_counter()
            try:
                return how()
            finally:
                took.append((time.perf_counter() - began) * 1000)
        return do(call, sure)
    uia._do = timed
    plain = [("Save", {}), ("Agree", {}), ("Name", dict(action="set_value", text="Ada")), ("Notes", dict(action="set_value", text="Ada", control_type="Edit")),
             ("Place", dict(action="set_value", text="Rome", control_type="ComboBox")), ("Lamps", dict(control_type="ListItem"))]
    forms = [("Save", {}), ("Agree", {}), ("Fast", {}), ("Name", dict(action="set_value", text="Ada")), ("Place", dict(action="set_value", text="Rome", control_type="ComboBox")),
             ("Lamps", dict(control_type="ListItem")), ("Second", dict(control_type="TabItem")), ("Sort", dict(control_type="MenuItem"))]
    for kind, acts, how in (("plain", plain, dict(extra=0, fields=True, usual=True)), ("WinForms", forms, dict(forms=True))):
        with Window(**how) as w:
            said = lambda w=w: next((m["name"] for m in uia.ui_find(name="done ", window_title=w.title).get("matches", [])), "")
            for name, more in acts:
                took[:], was, count = [], active(w.handle), said()
                out = step(w, name, **more)
                now = active(w.handle)
                # The call itself takes some milliseconds. Two seconds are the time for which Windows tries to fetch a window to the front.
                check(out.get("ok") and out.get("seen") and took and max(took) < 1000, f"{kind}: {out.get('control', name)} {more.get('action', '')} ({step.took:.0f} ms, the call {sum(took):.0f}), {'another focus within it' if now != was else 'its focus stays'}{'' if out.get('seen') else ' ' + str(out)[:300]}")
                if kind == "WinForms" and name != "Sort":      # the program says itself whether it has heard of it; a page that only looks chosen is none
                    check(said() != count, f"{kind}: and the program has heard of it ({name}: {count} -> {said()})")


def test_told():
    print("fields that say nothing when they are filled from outside: the program is told, as when a person does it")
    with Window(extra=0, fields=True) as w:
        told = lambda: [m["name"] for m in uia.ui_find(name="heard ", window_title=w.title).get("matches", [])]
        out = step(w, "Notes", control_type="Edit", action="set_value", text="tomorrow at three")
        held = [m.get("value") for m in uia.ui_find(name="Notes", control_type="Edit", window_title=w.title)["matches"]] + ["value" in m for m in uia.ui_find(name="Save", window_title=w.title)["matches"]]
        check(held[:1] == ["tomorrow at three"] and not any(held[1:]), f"and what stands in it can be read, to change a part {held}")
        check(out["ok"] and out.get("confirmed") is True and "401:300" in str(told()), f"a field of several lines {out.get('error', '')} {told()}")
        out = step(w, "Place", control_type="ComboBox", action="set_value", text="Rome")
        check(out["ok"] and out.get("confirmed") is True and "402:9 402:1" in str(told()), f"a list that folds out {out.get('error', '')} {told()}")
        out = step(w, "Lamps", control_type="ListItem")
        check(out["ok"] and "403:1" in str(told()), f"a line of a list {out.get('error', '')} {told()}")
        out = step(w, "Place", control_type="ComboBox", action="set_value", text="Nowhere")
        check(out["ok"] is False and str(told()).count("402:1") == 1, f"what is not in the list is refused, and the program hears nothing {out.get('error', '')} {told()}")
        field, given = uia.auto.EditControl, []
        for what, handle, shared, want in (("in front: Enter and more words are meant for it", w.handle, False, 1), ("behind another one", 0, False, 0), ("in front, and the person types there", w.handle, True, 0)):
            given.clear()
            field.SetFocus, front.WINDOWS.front = lambda self, *a: given.append(1), lambda handle=handle: handle
            SHARE.refresh = lambda shared=shared: setattr(SHARE, "on", shared)
            try:
                out = step(w, "Name", control_type="Edit", action="set_value", text=f"Ada {want}{handle}{shared}")
            finally:
                del field.SetFocus, front.WINDOWS.front, SHARE.refresh
                SHARE.on = False
            check(out["ok"] and len(given) == want, f"a field is filled in a window {what}: {'it gets the keyboard' if want else 'the keyboard stays where it is'} {given} {out.get('error', '')}")
        tell, sent, done = front.WINDOWS.tell, [], uia._do

        def stopped(how, sure):      # "stop" is said when the text stands there
            if getattr(how, "func", None) is front.WINDOWS.tell:
                raise hands.Stopped("person")
            return done(how, sure)
        uia._do, front.WINDOWS.tell = stopped, lambda *a: sent.append(a)
        try:
            step(w, "Notes", control_type="Edit", action="set_value", text="after the stop")
        except hands.Stopped:
            pass
        finally:
            uia._do, front.WINDOWS.tell = done, tell
        check(not sent, f"after a stop the program is told nothing more {sent}")


def test_looked_at_right_before():
    print("a Yes is a Yes to something, and a page of tabs is counted right before it is turned")
    with Window(extra=0) as w:
        real, asked = (final.answers, final.unsaid_answer), []
        final.answers, final.unsaid_answer = lambda label: True, lambda row, sheet, given: (asked.append((row.name, len(sheet.rows) > 2, given)), {"why": "say_which", "answers": "永久删除", "error": ""})[1]
        try:
            out = uia.ui_invoke(name="Save", window_title=w.title)
        finally:
            final.answers, final.unsaid_answer = real
        check(out["ok"] is False and out.get("answers") == "永久删除" and "ui_step" in out["error"] and asked == [("Save", True, "")], f"ui_invoke asks what the question is, too {out.get('error')} {asked}")
    Page = lambda name: types.SimpleNamespace(Name=name, BoundingRectangle=name, ControlTypeName="TabItemControl")
    pages, sent, real = [Page("One"), Page("Two")], [], {name: getattr(front.WINDOWS, name) for name in ("base", "styles", "pages", "turn")}
    tab = Page("Two")
    tab.GetParentControl = lambda: types.SimpleNamespace(NativeWindowHandle=5, GetChildren=lambda: pages)
    front.WINDOWS.base, front.WINDOWS.styles, front.WINDOWS.pages, front.WINDOWS.turn = lambda h: 15, lambda h: (0, 0), lambda h: len(pages), lambda h, at: sent.append(at) or answers
    try:
        answers, turn = True, uia._turned(tab)
        pages.insert(0, Page("Zero"))
        turn()
        check(sent == [2], f"a page that came meanwhile is counted {sent}")
        pages.pop()
        for what in ("gone", "no answer"):
            try:
                turn()
                wrong = True
            except (RuntimeError, TimeoutError):
                wrong = False
            check(not wrong and sent == [2] + [2] * (what == "no answer"), f"{what}: that is said {sent}")
            pages.append(Page("Two"))
            answers = False
    finally:
        for name in real:
            delattr(front.WINDOWS, name)


def test_labels():
    print("a plain program that gives a field another name")
    stands = lambda w: uia._run_bounded(lambda: uia._read_back_value(uia._find_controls(uia._root(w.title), control_type="Edit")["controls"][0])[0], 10)
    for how in ("ui_step", "somebody else"):
        with Window(extra=10) as w:
            step(w, "Name", control_type="Edit", action="set_value", text="Ada")
            if how == "ui_step":
                step(w, "Continue")
            else:
                uia.ui_invoke("invoke", name="Continue", control_type="Button", window_title=w.title)
            out = step(w, "Name", control_type="Edit", action="set_value", text="Bob")
            check(out["ok"] is False and "Edit IBAN = Ada" in out.get("controls", []) and stands(w) == "Ada", f"{how} has pressed 'Continue': the name goes into no other field {out.get('error')} {stands(w)!r}")
            out = step(w, "IBAN", action="set_value", text="DE00")
            check(out["ok"] and out["control"] == "Edit IBAN" and stands(w) == "DE00", f"the field is found by its new name ({step.took:.0f} ms) {out.get('error', '')}")


def test_drawn():
    print("a program that draws its controls itself (WPF)")
    with Window(wpf=True) as w:
        first = step(w, "Save"), step.took
        out = step(w, "Save")
        check(first[0].get("changed") == [{"control": "Text saved 1", "was": "not saved"}] and out.get("changed") == [{"control": "Text saved 2", "was": "saved 1"}],
              f"press and see: {first[1]:.0f} ms, then {step.took:.0f} ms")
        out = step(w, "Add")
        check(out["seen"] and out.get("new") == ["Button Fresh"], f"a new button, of which nobody is told ({step.took:.0f} ms) {out.get('new')}")
        out = step(w, "Name", action="set_value", text="Ada")
        check(out["ok"] and out.get("confirmed") is True, f"fill ({step.took:.0f} ms)")
        out = uia.ui_invoke("invoke", name="Add", control_type="Button", window_title=w.title)
        check(out["ok"] and out.get("changed") is True, "ui_invoke sees it as well")


def test_lines():
    print("a list (WPF) in which every line has a button of the same name")
    with Window(wpf=True, lines=True) as w:
        out = step(w, "Delete")
        check(out["ok"] is False and out.get("candidates") == [f"{n}: Button Delete (in: {file})" for n, file in enumerate(("a.txt", "b.txt", "c.txt"))], f"they are listed with their lines {out.get('candidates')}")
        out = step(w, "Delete", nth=1)
        check(out["ok"] and any("deleted b.txt" in str(row) for row in out.get("changed", [])), f"number 1 is b.txt ({step.took:.0f} ms) {out.get('changed')}")
        out = step(w, "Delete", nth=1)
        check(out["ok"] is False and "last answer" in out["error"] and len(out["candidates"]) == 2, f"now it would be c.txt: nothing is done, the new list comes {out.get('candidates')}")
        ask = lambda: uia.ui_invoke("invoke", name="Delete", control_type="Button", window_title=w.title, nth=1)  # noqa: E731
        out = ask()
        check(out["ok"] is False and len(out["candidates"]) == 2, f"ui_invoke: a number without a list of its own: the list comes {out['error'][:60]}")
        out = ask()
        check(out["ok"] and "deleted c.txt" in str(out.get("what")), f"then number 1 is c.txt {out.get('what')}")


def test_place():
    print("where a control stands, and who has the keyboard, asked of real programs (their windows are put outside of every screen)")
    import ctypes
    place = ctypes.windll.user32.SetWindowPos
    place.argtypes = [ctypes.c_void_p, ctypes.c_void_p, *[ctypes.c_int] * 4, ctypes.c_uint]
    for wpf in (False, True):
        with Window(wpf=wpf, extra=10) as w:
            place(w.handle, None, -30000, -30000, 0, 0, 0x0015)      # NOSIZE | NOZORDER | NOACTIVATE
            time.sleep(0.5)

            def ask():
                save, field = (uia._find_controls(uia._root(w.title), control_type=kind, name=name)["controls"][0] for kind, name in (("Button", "Save"), ("Edit", None)))  # noqa: B023
                box = save.BoundingRectangle
                at = (box.left + box.right) // 2, (box.top + box.bottom) // 2
                return at, front.WINDOWS.under(*at) == w.handle, uia._window_of(save) == w.handle, uia.has_keyboard(field, "Edit"), uia._hit(save, *at)  # noqa: B023
            at, under, window, keyboard, hit = uia._run_bounded(ask, 20)
            check(under and window, f"{'WPF' if wpf else 'plain'}: the window under its place, and the one around it, are this one")
            check(not keyboard, "its field does not have the keyboard, as the window is not in front")
            # Windows 11 up to 2026 names only the desktop outside of the screens, and that is no answer; build 26300 names the control that is there.
            check(hit in (None, "the window does not say what is at this place"), f"outside of the screens it is this control or no answer, never another one ({hit})")
            check(screens.now().at(*at) is None, "and the mouse has no screen there to go to")


def test_failing():
    print("a program (WPF) whose own code does its work and fails afterwards")
    from ai_computer_control.utils import pointer
    clicks, click, under = [], pointer.click, front.WINDOWS.under
    with Window(wpf=True) as w:
        pointer.click, front.WINDOWS.under = lambda x, y, **_: (clicks.append((x, y)), {"ok": True})[1], lambda x, y: w.handle      # a click would be noted, not sent
        try:
            def done():
                for _ in range(20):      # a computer with much to do may not find it in time
                    found = uia.ui_find(name="done ", window_title=w.title)
                    if "matches" in found:
                        return [m["name"] for m in found["matches"]]
                    time.sleep(0.5)
                return [str(found)]
            for number, (tool, name) in enumerate((("ui_invoke", "Send now"), ("ui_step", "Order now")), 1):
                out = step(w, name, control_type="Hyperlink") if tool == "ui_step" else uia.ui_invoke("invoke", name=name, control_type="Hyperlink", window_title=w.title)
                check(out["ok"] is False and "look before" in out["error"] and "mouse_click" not in str(out) and not clicks and done() == [f"done {number}"], f"{tool}: done once, no click after it {done()} {out['error'][:80]}")
            out = uia.ui_invoke("toggle", name="Agree", control_type="CheckBox", window_title=w.title)
            check(out["ok"] is False and out.get("state") == "on" and "mouse_click" not in str(out) and not clicks and done() == ["done 3"], f"a box: it is ticked, and that is said {out.get('state')} {done()}")
        finally:
            pointer.click, front.WINDOWS.under = click, under


def test_slow():
    print("programs that answer after 0.8 seconds")
    for wpf in (False, True):
        with Window(delay=800, wpf=wpf) as w:
            good = [step(w, "Save").get("changed") == [{"control": f"Text saved {n}", "was": f"saved {n - 1}" if n > 1 else "not saved"}] for n in range(1, 4)]
            good.append(uia.ui_invoke("invoke", name="Save", control_type="Button", window_title=w.title).get("changed") is True
                        and uia.ui_find(name="saved 4", window_title=w.title)["count"] >= 1)
            check(all(good), f"{'WPF' if wpf else 'plain'}: seen each time {good}")


if __name__ == "__main__":
    tests = {test.__name__: test for test in (test_plain, test_unfocused, test_usual, test_told, test_looked_at_right_before, test_labels, test_drawn, test_lines, test_place, test_failing, test_slow)}
    for name in [] if sys.argv[1:] == ["there"] and not there() else sys.argv[1:] or tests:
        tests[name]()
    print("\nOK" if not _FAILURES else f"\nFAILED: {len(_FAILURES)} assertion(s)\n" + "\n".join("  - " + m for m in _FAILURES))
    raise SystemExit(1 if _FAILURES else 0)
