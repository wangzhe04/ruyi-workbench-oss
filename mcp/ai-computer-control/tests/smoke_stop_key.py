"""The stop key and the one sender (utils/hands.py), with replaced Windows functions: no event leaves this process, no hot
key is taken and no window is shown. Several processes and the file they share: smoke_stop_key_together.py.

Run: python -X utf8 tests/smoke_stop_key.py [test_…]
"""

import asyncio
import json
import os
import re
import sys
import tempfile
import threading
import time
import types

from stop_key_fakes import (ALT, BACK, CTRL, ESC, InputMethod, LIMIT, SHIFT, STOP, V, WIN, _ROOT, Board, FakeWindows, HANDS, Hands, check, downs, fresh,
                            hands, run)
import ai_computer_control.server as server
from ai_computer_control.tools import act_and_verify, batch, desktop_extra, keyboard, mouse, sync, system, uia, vision, window
from ai_computer_control.utils import hands_win

pyautogui = mouse.pyautogui


def run_and_stop(what, tool, *args, after=0.25, events=0, inside=None, **kwargs):
    """Runs a tool as the server does, presses the stop key in the middle, and looks at what came after it."""
    fake = HANDS.windows
    done = {}

    def work():
        out = tool(*args, **kwargs)
        done["out"], done["at"] = (asyncio.run(out) if asyncio.iscoroutine(out) else out), time.perf_counter()

    HANDS.begin()      # as after a first step: a wait alone does not put the hands on
    thread = threading.Thread(target=work)
    thread.start()
    until = time.perf_counter() + 5
    time.sleep(after)
    while len(fake.log) < events and time.perf_counter() < until:
        time.sleep(0.001)
    held = downs(fake.events())
    pressed = fake.press(*STOP)
    thread.join(3)
    out = done.get("out") or {}
    late = [row for row in fake.log if pressed and row[0] > pressed + LIMIT]
    last = max([row[0] for row in fake.log if pressed and row[0] > pressed] or [pressed or 0])
    check(pressed is not None and out.get("ok") is False and out.get("stopped_by_person") is True, f"{what}: the tool answers that the person stopped it")
    check(not late, f"{what}: nothing is sent later than 0.1 s after the key ({(last - (pressed or 0)) * 1000:.1f} ms)")
    check(done.get("at", 9e9) - (pressed or 0) < 1.2, f"{what}: the answer comes at once ({(done.get('at', 9e9) - (pressed or 0)) * 1000:.0f} ms)")
    check(not downs(fake.events()), f"{what}: nothing stays held down (before the key: {len(held)})")
    return out, held, pressed


# ------------------------------------------------------------------------------------------ the sender
def test_same_calls():
    """pyautogui sends the same events in the same order as without the hands."""
    print("the sender keeps what pyautogui sends")
    real, seen = WIN.ctypes._real, []

    class Recorder:
        def __getattr__(self, name):
            return getattr(real.windll.user32, name)

        def keybd_event(self, vk, scan, flags, extra):
            seen.append(("key", vk, scan, flags))

        def mouse_event(self, flags, dx, dy, data, extra):
            seen.append(("mouse", flags, dx.value, dy.value, data))

        def SetCursorPos(self, x, y):  # noqa: N802
            at[:] = [x, y]
            seen.append(("move", x, y))

    def acts():
        pyautogui.typewrite("Az 1!\n@{", interval=0.001)
        pyautogui.press("f5")
        pyautogui.hotkey("ctrl", "shift", "s")
        pyautogui.keyDown("shift")
        pyautogui.keyUp("shift")
        for button in ("left", "right", "middle"):
            pyautogui.click(x=-500, y=300, button=button, clicks=2, interval=0.01)
        pyautogui.moveTo(10, 20)
        pyautogui.drag(300, -40, duration=0.3, button="left")
        pyautogui.scroll(-3)

    fake = fresh()
    acts()
    ours, at = fake.events(), [100, 100]
    through, position = WIN.ctypes, WIN._position
    WIN.ctypes, WIN._position = hands._Over(real, windll=hands._Over(real.windll, user32=Recorder())), lambda: tuple(at)
    try:
        acts()
    finally:
        WIN.ctypes, WIN._position = through, position
    check(len(seen) > 50 and ours == seen, f"typing, keys, clicks on a second screen, a drag and the wheel: {len(ours)} equal events")
    mouse.mouse_scroll(2, direction="horizontal")
    check(fake.events()[-2:] == [("mouse", 0x1000, 0, 0, 120)] * 2, "the horizontal wheel goes through the hands too")

    row = hands_win.mouse_input(0x0800, 1, 2, -120)
    check(hands_win.ctypes.sizeof(hands_win.Input) == (40 if sys.maxsize > 2**32 else 28)
          and row.of.mouse.extra == hands.SIGNATURE and row.of.mouse.data == 0x100000000 - 120
          and hands_win.key_input(0x41, 0, 2).of.key.extra == hands.SIGNATURE, "every event carries Ruyi's signature")

    fake.log.clear()
    t = time.perf_counter()
    pyautogui.typewrite("x" * 25, interval=0.02)
    took = time.perf_counter() - t
    check(0.6 <= took < 0.78, f"25 letters at 20 ms take as long as before ({took:.2f} s)")


class Ime:
    """What user32 and imm32 answer: the field 7 in the window 5 has the input method 6. Microsoft Pinyin."""
    opened, mode, method, focus, stubborn, busy, slow, exists, mute, asleep, layout = 1, 0x401, 6, 7, False, 0, 0, 1, False, False, 0x08040804

    def __init__(self, **row):
        self.__dict__.update(row)
        self.told = []
        for name in ("GetForegroundWindow", "GetGUIThreadInfo", "ImmGetDefaultIMEWnd", "SendMessageTimeoutW", "IsWindow", "GetWindowThreadProcessId", "GetKeyboardLayout"):
            setattr(self, name, _Callable(getattr(self, "_" + name)))

    def _GetForegroundWindow(self): return 5  # noqa: N802,E704
    def _ImmGetDefaultIMEWnd(self, window): return self.method if window == (self.focus or 5) else 99  # noqa: N802,E704
    def _GetGUIThreadInfo(self, _, info): info._obj.focus = self.focus  # noqa: N802,E704
    def _IsWindow(self, _): return self.exists  # noqa: N802,E704
    def _GetWindowThreadProcessId(self, window, _): return window * 10  # noqa: N802,E704
    def _GetKeyboardLayout(self, thread): return self.layout if thread == 60 else 0  # noqa: N802,E704

    def _SendMessageTimeoutW(self, window, message, what, value, flags, ms, said):  # noqa: N802
        if message == 0:
            if self.asleep:
                return 0
            busy = self.busy and HANDS.sent
            if busy and ms < 1000 * self.busy:
                self.told.append(("no answer", ms))
                return 0
            self.told.append(("asked", window))
            if self.slow and HANDS.sent:      # it still reads its keys: every third answer is late
                self.slow -= 1
                time.sleep(0 if self.slow % 3 else 0.02)
            return 1
        if (window, message) != (self.method, 0x283) or self.mute:
            return 0
        if what in (2, 6) and HANDS.sent and self.busy:      # it works for a while after the keys; Windows drops what waited too long
            self.told.append(("no answer", ms))
            return 0
        if what in (2, 6):
            self.told.append((what, value, HANDS.sent, HANDS._restores))
            if not self.stubborn:
                self.__dict__["mode" if what == 2 else "opened"] = value
        said._obj.value = {5: self.opened, 1: self.mode}.get(what, 0)
        return 1


def test_input_method():
    print("typing while an input method makes other text of the keys")
    real, none = keyboard.ctypes, keyboard._InputMethod

    def typing(text, run=lambda text: keyboard.type_text(text, interval=0), **row):
        ime, fake = Ime(**row), fresh()
        keyboard.ctypes, keyboard._InputMethod = hands._Over(real, WinDLL=lambda _: ime), InputMethod
        try:
            return ime, run(text), fake.events()
        finally:
            keyboard.ctypes, keyboard._InputMethod = real, none

    keys = [0x41, 0x41, 0x42, 0x42, 0x0D, 0x0D]
    ime, out, sent = typing("ab\n")
    check(out["ok"] and out["method"] == "typewrite" and [row[1] for row in sent] == keys, "the keys are the same as without one")
    check([row[:3] for row in ime.told if row[0] != "asked"] == [(2, 0, 0), (6, 1, 6), (2, 0x401, 6)] and (ime.opened, ime.mode) == (1, 0x401),
          f"plain letters before the first key, its own state after the last {ime.told}")
    check(ime.told[0] == ("asked", 7) and ime.told[2:10] == [("asked", 7)] * 8 and all(row[-1] == 1 for row in ime.told if row[0] != "asked"),
          "the field has read the keys before, and a stop is reported only afterwards")
    for what, row in (("switched to English", {"mode": 0}), ("closed (Japanese)", {"opened": 0, "mode": 25}), ("no input method there", {"method": 0}),
                      ("nobody answers", {"method": 8, "mute": True}), ("a window that names no field", {"focus": 0, "mode": 0})):
        ime, out, sent = typing("ab\n", **row)
        check(not [r for r in ime.told if r[0] != "asked"] and [r[1] for r in sent] == keys, f"{what}: keys, and nothing is switched")
    ime, out, sent = typing("ab\n", focus=0)
    check(ime.told[1][:2] == (2, 0) and ime.mode == 0x401, "a window that names no field: the window itself is asked")
    ime, out, sent = typing("a按\n", lambda text: keyboard.type_text(text, interval=0, use_clipboard=False), stubborn=True)
    check(out["method"] == "characters" and "warning" not in out and sent[:4] == [("key", 0, ord(c), f) for c in "a按" for f in (4, 6)] and [r[1] for r in sent[4:]] == [0x0D] * 2,
          "one that cannot be switched: characters instead of keys")
    ime, out, sent = typing("ab\n", busy=9)
    check(out["ok"] and "busy" in out["input_method"] and ("no answer", 500) in ime.told and ime.mode == 0, "Enter keeps the window busy: the answer comes, and says what is still open")
    keyboard.threading.Thread.join, join = lambda self, wait=None: None, keyboard.threading.Thread.join      # as if five seconds were over
    try:
        _, out, sent = typing("ab", busy=9)
        check(out["ok"] is False and "still busy" in out["error"] and sent == [], "typing into the same window before that is refused: the switch back would come before the new letters are read")
        check(typing("ab\n", method=60)[1]["ok"], "another window is not held up")
    finally:
        keyboard.threading.Thread.join = join
    ime.busy = 0
    keyboard._giving_back[6].join(3)
    check((ime.opened, ime.mode) == (1, 0x401), "and the input method is back as soon as the window answers")
    _, out, sent = typing("ab", asleep=True)
    check(out["ok"] is False and "does not answer" in out["error"] and sent == [], "a window that is still loading: nothing is typed, and the answer says so")
    check(typing("ab\n", asleep=True, layout=0x04090409)[1]["ok"], "with an English keyboard the keys wait for it, as before")
    ime, out, _ = typing("ab\n", exists=0)
    check(ime.mode == 0x401 and "input_method" not in out, "Enter closes the window: given back at once, and nobody is called busy")
    t = time.perf_counter()
    typing("x" * 200)
    check(time.perf_counter() - t > 1.15, "a program that reads fast is never late: it gets the time that all letters need")
    ime, out, _ = typing("ab\n", slow=30)
    check(ime.slow == 0 and ime.mode == 0x401 and "input_method" not in out, "a slow program: it is switched back only when nothing is late any more")
    ime, _, _ = typing("x" * 200, lambda text: run_and_stop("typing past the input method", keyboard.type_text, text))
    check((ime.opened, ime.mode) == (1, 0x401), "the person stops in the middle: the input method is back all the same")


class _Callable:
    """A function whose argtypes can be set."""

    def __init__(self, run):
        self.run = run

    def __call__(self, *args):
        return self.run(*args)


def test_uiautomation():
    print("clicks and keys of uiautomation")
    if not uia._AVAILABLE:
        print("  (uiautomation not installed)")
        return
    auto = sys.modules["uiautomation.uiautomation"]
    fake = fresh()
    auto.Click(50, 60, waitTime=0)
    auto.SendUnicodeChar("如")
    auto.PressKey(CTRL, waitTime=0)
    kinds = [row[0] for row in fake.events()]
    check(kinds == ["move", "mouse", "mouse", "key", "key", "key"], f"they go through the hands ({kinds})")
    check(fake.events()[3] == ("key", 0, ord("如"), 4) and fake.events()[4] == ("key", 0, ord("如"), 6), "a Chinese character arrives as it was sent")
    fake.press(*STOP)
    time.sleep(0.1)
    check(not downs(fake.events()), "a key that uiautomation holds is released")

    class Ctl:
        Name, ClassName, AutomationId = "x", "", ""
        ControlTypeName = "ButtonControl"
        BoundingRectangle = types.SimpleNamespace(left=0, top=0, right=9, bottom=9)
        IsEnabled, IsOffscreen, Element, NativeWindowHandle = True, False, None, 0

        def GetInvokePattern(self):  # noqa: N802
            raise RuntimeError("none")

        def GetParentControl(self):  # noqa: N802
            return None

    from front_fakes import Desk
    old = uia._locate, uia._root, uia._meant, uia._hit, uia._window_of, uia.front.WINDOWS
    uia.front.WINDOWS = Desk()
    uia._window_of = lambda _: uia.front.WINDOWS.front()
    uia._meant, uia._hit = lambda *_: types.SimpleNamespace(changed=lambda **_: None), lambda *_: None
    fake = fresh()
    uia._root = lambda title: object()
    uia._locate = lambda root, **kw: ({"controls": [Ctl()], "line_of": [None], "lines": [], "control_types": set(), "nodes_scanned": 1, "more": False, "node_cap": False,
                                       "depth_cut": False, "skipped_offscreen": 0, "skipped_disabled": 0}, None)
    try:
        run_and_stop("ui_invoke", uia.ui_invoke, action="click", name="x", events=1)
    finally:
        uia._locate, uia._root, uia._meant, uia._hit, uia._window_of, uia.front.WINDOWS = old


# ------------------------------------------------------------------------------------------ the stop
def test_stop_in_the_middle():
    print("the stop key in the middle of")
    fresh()
    _, held, _ = run_and_stop("a drag", mouse.mouse_drag, 10, 10, 900, 700, duration=3, after=0.6)
    check(held == {2: 1}, "a drag: the button was down when the key came")
    fresh()
    run_and_stop("typing a long text", keyboard.type_text, "a long text " * 40, use_clipboard=False)
    fresh()
    run_and_stop("moving", mouse.mouse_move, 900, 700, duration=3)      # inside the 1024 x 768 of a computer without a screen
    fresh()
    run_and_stop("wait", system.wait, 30)

    fresh()
    out, *_ = run_and_stop("batch_actions", batch.batch_actions,
                           [{"tool": "press_key", "args": {"key": "a"}}, {"tool": "type_text", "args": {"text": "b" * 100, "use_clipboard": False}},
                            {"tool": "press_key", "args": {"key": "c"}}, {"tool": "mouse_click", "args": {"x": 1, "y": 1}}], on_error="continue")
    check(out.get("completed") == 1 and len(out.get("results", [])) == 2, "batch_actions: the steps after it are dropped, although on_error is continue")
    fresh()
    out, *_ = run_and_stop("macro_run", batch.macro_run, [{"tool": "press_key", "args": {"key": "a"}}] * 50, delay_ms=400)
    check(1 <= len(out.get("results", [])) < 50, "macro_run: a pause between two steps ends too, and what was done is still reported")
    fresh()
    out, *_ = run_and_stop("a batch that waits", batch.batch_actions, [{"tool": "wait", "args": {"seconds": 20}}, {"tool": "press_key", "args": {"key": "a"}}])
    check(HANDS.windows.events() == [], "a batch that waits: the step after the wait does not run")


def test_stop_while_it_looks():
    print("the stop key while a tool looks or waits")
    from PIL import Image
    grab, act_and_verify._grab = act_and_verify._grab, lambda region: Image.new("RGB", region[2:] if region else (400, 400))
    pixel, pyautogui.pixel = pyautogui.pixel, lambda x, y: (0, 0, 0)
    shown, desktop_extra._enum_windows = desktop_extra._enum_windows, lambda: []
    find, vision.find_template, usable, vision._AVAILABLE = vision.find_template, lambda **kw: {"found": False}, vision._AVAILABLE, True
    try:
        fresh()
        run_and_stop("act_and_verify (acting)", act_and_verify.act_and_verify, {"type": "type", "text": "b" * 100, "use_clipboard": False})
        fresh()
        run_and_stop("act_and_verify (looking)", act_and_verify.act_and_verify, {"type": "click", "x": 50, "y": 50}, settle_ms=5000, after=0.8)
        fresh()
        run_and_stop("wait_for_pixel", sync.wait_for_pixel, 1, 1, "#ffffff", poll_ms=5000)
        fresh()
        run_and_stop("wait_for_window", desktop_extra.wait_for_window, "none", timeout=60, poll_ms=5000)
        fresh()
        run_and_stop("wait_for_image", vision.wait_for_image, template_path="x.png", timeout=60, poll_ms=5000)
    finally:
        act_and_verify._grab, pyautogui.pixel, desktop_extra._enum_windows = grab, pixel, shown
        vision.find_template, vision._AVAILABLE = find, usable


def test_held():
    print("what is held down")
    fake = fresh()
    keyboard.key_down("shift")
    keyboard.key_down("a")
    fake.down = {CTRL, ALT}      # the person holds these, to press the stop key
    before = len(fake.log)
    check(fake.press(hands._CTRL_ALT | hands.MOD_SHIFT, ESC) is not None, "the key works while Ruyi itself holds Shift")
    time.sleep(0.1)
    check(fake.events()[before:] == [("key", 0x41, 0, 2), ("key", SHIFT, 0, 2)], "both keys of Ruyi are released, the last one first; the person's Ctrl and Alt are left alone")
    n = len(fake.log)
    check(keyboard.key_up("shift").get("stopped_by_person") and len(fake.log) == n, "and nothing more is sent afterwards")


def test_fingers():
    print("the person reaches for Ctrl and Alt while Ruyi types")
    fake = fresh()
    keyboard.press_key("a")
    fake.down, n = {CTRL}, len(fake.log)
    thread = threading.Thread(target=lambda: keyboard.press_key("w"))
    thread.start()
    time.sleep(0.3)
    check(len(fake.log) == n, "no letter is sent while Ctrl is down: it would arrive as Ctrl+W")
    fake.down = set()
    thread.join(1)
    check(len(fake.log) == n + 2, "it is sent when the finger is gone")
    old, hands.FINGERS_S = hands.FINGERS_S, 0.2
    fake.down = {CTRL}
    t = time.perf_counter()
    keyboard.press_key("w")
    keyboard.press_key("w")
    check(len(fake.log) == n + 6 and time.perf_counter() - t < 0.6, "a Ctrl that stays down holds it up once, not for ever")
    hands.FINGERS_S, fake.down = old, set()


def test_clipboard():
    print("the clipboard")
    store = {"text": "the person's", "seq": 0}

    def copy(text):
        store.update(text=text, seq=store["seq"] + 1)

    old = keyboard.pyperclip, keyboard._clipboard_has_nontext, keyboard._clipboard_seq
    keyboard.pyperclip = types.SimpleNamespace(copy=copy, paste=lambda: store["text"])
    keyboard._clipboard_has_nontext, keyboard._clipboard_seq = lambda: False, lambda: store["seq"]
    try:
        fresh()
        out, _, pressed = run_and_stop("a paste", keyboard.type_text, "长" * 30000, events=4, after=0)
        check(store["text"] == "the person's", "the person's text is back in the clipboard")
        path = os.path.join(HANDS._home, "hands-stopped.json")
        until = time.time() + 2
        while not os.path.exists(path) and time.time() < until:
            time.sleep(0.005)
        check(os.path.exists(path) and store["seq"] == 2, "and it was back before the workbench hears of the stop")
        fake = fresh()
        fake.key = lambda vk, scan, flags: (FakeWindows.key(fake, vk, scan, flags), vk == CTRL and not flags and HANDS.let_go("key"))
        t = time.perf_counter()
        out = keyboard.type_text("中文")
        check(out.get("stopped_by_person") and store["text"] == "the person's" and time.perf_counter() - t < 0.3
              and V not in [row[1] for row in fake.events()], "a stop before the paste was sent: back at once, nothing is pasted")
    finally:
        keyboard.pyperclip, keyboard._clipboard_has_nontext, keyboard._clipboard_seq = old


def test_until_allowed():
    print("after the stop")
    fake = fresh()
    keyboard.press_key("a")
    fake.press(*STOP)
    time.sleep(0.15)
    path = os.path.join(HANDS._home, "hands-stopped.json")
    with open(path, encoding="utf-8") as f:
        row = json.load(f)
    check(row["why"] == "key" and row["key"] == "Ctrl+Alt+Esc" and row["pid"] == os.getpid(), "the stop stands in the file that the workbench reads")
    n = len(fake.log)
    refused = [keyboard.press_key("a"), mouse.mouse_click(1, 1), mouse.mouse_move(1, 1), window.focus_window(title="x"), window.close_window(title="x"),
               uia.ui_invoke(name="x"), keyboard.hotkey("ctrl+c"), asyncio.run(batch.batch_actions([{"tool": "press_key", "args": {"key": "a"}}] * 3, on_error="continue"))]
    check(all(r.get("stopped_by_person") and r["ok"] is False for r in refused) and len(fake.log) == n, "every further input is refused, by each tool that acts")
    check(len(refused[-1]["results"]) == 1, "a batch does not try the rest")
    check(system.wait(0.01).get("ok") is True and mouse.get_mouse_position()["ok"] is True, "looking and waiting is still possible")
    check(not fake.keyboard, "the key itself is free again")

    other = Hands(FakeWindows(), HANDS._board, HANDS._home)      # a process that starts later
    try:
        with other.call("press_key"):
            check(False, "a new process is stopped as well")
    except hands.Stopped:
        check(True, "a new process is stopped as well")

    with open(path, "w", encoding="utf-8") as f:
        json.dump({**row, "pid": 4, "created": 1, "kept": True}, f)
    check(keyboard.press_key("a").get("stopped_by_person") is True, "kept by the workbench: it outlives the process that wrote it")
    os.remove(path)
    check(keyboard.press_key("a").get("ok") is True, "the person allows it (the file is gone): it goes on")
    deadline = time.time() + 1
    while not fake.keyboard and time.time() < deadline:
        time.sleep(0.005)
    check(STOP in fake.keyboard, "and the stop key is there again")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({**row, "pid": 4, "created": 1}, f)
    check(keyboard.press_key("a").get("ok") is True and not os.path.exists(path), "without the workbench the stop ends with the process that noted it")


def test_no_board():
    print("the shared memory cannot be opened (another process with more rights made it)")
    fake = fresh()
    real = Board.__init__

    def init(self, name="Local\\RuyiHands.v1"):
        if name is not None:
            raise PermissionError(13, "access denied")
        real(self, name)

    Board.__init__, HANDS._board = init, None
    try:
        out = [keyboard.press_key("a"), mouse.mouse_move(5, 5), keyboard.type_text("abc", use_clipboard=False)]
        check(all(r.get("ok") is True for r in out) and fake.log, f"mouse and keyboard work: {[r.get('error') for r in out]}")
        t = fake.press(*STOP)
        time.sleep(0.15)
        check(t is not None and keyboard.press_key("a").get("stopped_by_person") is True, "and the stop key too")
    finally:
        Board.__init__ = real


def test_window_tools():
    print("tools that move windows send no event, and still Ruyi has its hands on the desktop")
    fake = fresh()
    moved = []

    class Gui:
        def __getattr__(self, name):
            if name == "GetWindowRect":
                return lambda h: (0, 0, 10, 10)
            if name in ("GetWindowText", "GetClassName"):
                return lambda h: "x"
            if name in ("MoveWindow", "SetWindowPos", "ShowWindow", "PostMessage", "SetForegroundWindow"):
                return lambda *a: moved.append((time.perf_counter(), name))
            return lambda *a: 0

    old = window.win32gui, window._resolve
    window.win32gui, window._resolve = Gui(), lambda t, h: (1, [(1, "x")])
    try:
        for tool, args in (("move_window", {"x": 1, "y": 1}), ("resize_window", {"width": 5, "height": 5}), ("minimize_window", {}),
                           ("maximize_window", {}), ("close_window", {}), ("set_window_topmost", {"topmost": True})):
            fake = fresh()
            getattr(window, tool)(handle=1, **args)
            check(STOP in fake.keyboard and fake.labels[-1:] != [], f"{tool}: the stop key and the label are there")
        fake = fresh()
        moved.clear()
        done = {}
        steps = [{"tool": "move_window", "args": {"x": i, "y": i, "handle": 1}} for i in range(20)]
        thread = threading.Thread(target=lambda: done.update(out=asyncio.run(batch.batch_actions(steps, delay_ms=100))))
        thread.start()
        time.sleep(0.6)
        t = fake.press(*STOP)
        thread.join(5)
        check(t is not None and done.get("out", {}).get("stopped_by_person") is True and len(moved) < 20
              and all(row[0] <= t + LIMIT for row in moved), f"a batch of window moves stops ({len(moved)} of 20 done)")
    finally:
        window.win32gui, window._resolve = old


def test_the_key():
    print("the key")
    fake = fresh()
    check(fake.press(*STOP) is None and not fake.keyboard and fake.labels == [], "before the first event nobody holds the key: it goes to the program in front")
    old, hands.AFTER_S = hands.AFTER_S, 1.0
    keyboard.press_key("a")
    check(STOP in fake.keyboard, "it is there from the first event on")
    check(fake.labels[-1] == "如意在用鼠标和键盘 · 按 Ctrl+Alt+Esc 停下", f"the label says who has the hands and what stops it: {fake.labels[-1:]}")
    time.sleep(0.4)
    check(STOP in fake.keyboard, "and still a short time after the last event")
    time.sleep(1.2)
    check(not fake.keyboard and fake.labels[-1] is None and HANDS._watcher is None, "then the key, the label and the thread are gone")
    keyboard.key_down("shift")
    time.sleep(1.4)
    check(STOP in fake.keyboard, "as long as Ruyi holds a key down, the stop key stays")
    keyboard.key_up("shift")
    hands.AFTER_S = old

    fake = fresh(FakeWindows(owned={STOP}))
    out = keyboard.press_key("a")
    check(out["ok"] and out.get("stop_key") == {"key": "Ctrl+Alt+Backspace", "instead_of": "Ctrl+Alt+Esc"}, f"another program owns it: the second one works, and the answer says so {out.get('stop_key')}")
    check("stop_key" not in keyboard.press_key("a") and "Ctrl+Alt+Backspace" in fake.labels[-1], "said once; the label names the key that works")
    fake.press(hands._CTRL_ALT, BACK)
    time.sleep(0.1)
    check(keyboard.press_key("a").get("stopped_by_person") is True, "the second one stops as well")
    fake = fresh(FakeWindows(owned={STOP, (hands._CTRL_ALT, BACK)}))
    out = keyboard.press_key("a")
    check(out["ok"] and out["stop_key"] == {"key": None, "instead_of": "Ctrl+Alt+Esc"} and "占用" in fake.labels[-1], "both taken: said as it is")

    fake = fresh(stop_key="pause", lang="en")
    keyboard.press_key("a")
    check((0, 0x13) in fake.keyboard and fake.labels[-1] == "Ruyi is using the mouse and keyboard · Pause stops it", "another key can be chosen in the settings")
    fake = fresh(stop_key="off")
    check(keyboard.press_key("a")["ok"] and not fake.keyboard and fake.labels == [] and HANDS._watcher is None, "switched off: no key, no label, no thread")

    fake = fresh()
    out = keyboard.hotkey("ctrl+alt+esc")
    check(out["ok"] is False and "stops Ruyi" in out["error"] and not downs(fake.events()) and ESC not in [r[1] for r in fake.events()], "Ruyi does not press the stop key itself")
    check(keyboard.press_key("escape")["ok"] is True, "Esc alone is an ordinary key")


def test_takeover():
    print("the person takes the mouse or the keyboard (a setting, off as shipped)")
    fake = fresh()
    done = {}
    thread = threading.Thread(target=lambda: done.update(out=keyboard.type_text("x" * 20, use_clipboard=False)))
    thread.start()
    time.sleep(0.15)
    fake.came.put(1000)
    thread.join(3)
    check(done["out"].get("ok") is True and not fake.listened, "as shipped nobody listens, and Ruyi goes on")

    def acting(tool, *args, person, after=0.3, **kwargs):
        done.clear()
        thread = threading.Thread(target=lambda: done.update(out=asyncio.run(tool(*args, **kwargs)) if asyncio.iscoroutinefunction(tool) else tool(*args, **kwargs), at=time.perf_counter()))
        thread.start()
        time.sleep(after)
        t = person()
        thread.join(6)
        return t, done["out"], done["at"]

    fake = fresh(pause_on_person=True)
    _, out, _ = acting(mouse.mouse_drag, 10, 10, 500, 500, duration=0.8, person=lambda: fake.person(3, 2, 4, 1))
    check(out.get("ok") is True and fake.listened, "a trembling of the table is not the person")
    t, out, at = acting(mouse.mouse_drag, 10, 10, 900, 700, duration=3, person=lambda: fake.person(9, 14, 11))
    check(out.get("person_took_over") is True and out.get("stopped_by_person") is True and at - t < LIMIT, f"a real movement in the middle of a drag: Ruyi lets go ({(at - t) * 1000:.1f} ms)")
    check(not downs(fake.events()) and all(row[0] <= t + LIMIT for row in fake.log), "the button is released and nothing more is sent")
    path = os.path.join(HANDS._home, "hands-stopped.json")
    time.sleep(0.1)
    with open(path, encoding="utf-8") as f:
        check(json.load(f)["why"] == "person", "the workbench reads that it was the person's hand and not the stop key")
    check(fake.labels[-1] == "你动了鼠标或键盘，如意先停手了", "the label says so")
    n = len(fake.log)
    check(keyboard.press_key("a").get("person_took_over") is True and len(fake.log) == n, "Ruyi does not take it back by itself")
    check(fake.press(*STOP) is not None, "the stop key still works for a moment")
    time.sleep(0.15)
    with open(path, encoding="utf-8") as f:
        check(json.load(f)["why"] == "key" and keyboard.press_key("a").get("person_took_over") is None, "and says more than the hand: now everything is stopped")

    fake = fresh(pause_on_person=True)
    t, out, at = acting(batch.batch_actions, [{"tool": "type_text", "args": {"text": "b" * 60, "use_clipboard": False}}, {"tool": "press_key", "args": {"key": "c"}}],
                        on_error="continue", person=lambda: fake.person(1000))
    check(out.get("person_took_over") is True and len(out["results"]) == 1 and at - t < LIMIT, "a key of the person in the middle of a batch: the rest is dropped")
    os.remove(os.path.join(HANDS._home, "hands-stopped.json")) if os.path.exists(os.path.join(HANDS._home, "hands-stopped.json")) else time.sleep(0.1)

    fake = fresh(pause_on_person=True)
    keyboard.press_key("a")
    fake.came.put(1000)
    time.sleep(0.1)
    check(keyboard.press_key("a").get("ok") is True, "what the person does between two actions of Ruyi is no takeover")
    fake.down, n = {0x41}, len(fake.log)
    out = keyboard.press_key("b")
    check(out.get("person_took_over") is True and len(fake.log) == n, "the person holds a key when Ruyi wants to begin: nothing is sent")
    fake.down = set()
    time.sleep(0.2)
    os.remove(os.path.join(HANDS._home, "hands-stopped.json"))
    check(keyboard.press_key("b").get("ok") is True, "allowed again, it goes on")

    fake = fresh(pause_on_person=True, stop_key="off")
    keyboard.press_key("a")
    time.sleep(0.05)
    check(not fake.keyboard and fake.labels[-1] == "如意在用鼠标和键盘 · 你一动它就停手", "it works without a stop key too, and the label says what stops it")

    def heard(raw):
        one = hands_win.Windows.__new__(hands_win.Windows)
        one._found, one._raw = [], hands_win.ctypes.create_string_buffer(256)
        one._u = types.SimpleNamespace(GetRawInputData=lambda handle, what, into, size, head: hands_win.ctypes.memmove(into, raw, len(raw)) and len(raw))
        one._heard(1)
        return one._found

    head = lambda kind: hands_win.struct.pack("<II", kind, 0) + bytes(hands_win._RAW_HEAD - 8)
    moved = lambda dx, dy, extra=0, buttons=0, flags=0: head(0) + hands_win.struct.pack("<HHHHIiiI", flags, 0, buttons, 0, 0, dx, dy, extra)
    pressed = lambda up, extra=0: head(1) + hands_win.struct.pack("<HHHHII", 30, up, 0, 0x41, 0x100, extra)
    check(heard(moved(3, -4)) == [7] and heard(moved(0, 0, buttons=1)) == [hands.BUTTON] and heard(pressed(0)) == [hands.KEY], "an event without the signature is the person's")
    check(heard(moved(300, 4, hands.SIGNATURE)) == heard(pressed(0, hands.SIGNATURE)) == [], "an event with the signature is Ruyi's")
    check(heard(moved(0, 0)) == heard(pressed(1)) == [], "a key that goes up, and a movement by nothing, say nothing")


def test_every_sender():
    """Each place that uses pyautogui to act has to hand it to the hands."""
    print("no other way out")
    src = os.path.join(_ROOT, "src", "ai_computer_control")
    direct = []
    for folder, _, names in os.walk(src):
        for name in names:
            if not name.endswith(".py") or name in ("hands.py", "hands_win.py"):
                continue
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                text = f.read()
            text = re.sub(r"^_REACHES = .*\n(?: +r\".*\n)*", "", text, flags=re.MULTILINE)      # the list of what a script may not use
            if any(word in text for word in ("keybd_event", ".mouse_event(", ".SendInput(", ".SetCursorPos(")):
                direct.append(name)
            if any(f"pyautogui.{verb}(" in text for verb in ("click", "press", "hotkey", "typewrite", "moveTo", "drag", "scroll", "keyDown")) \
                    and "adopt_pyautogui(pyautogui)" not in text:
                direct.append(name)
    check(direct == [], f"every module that acts sends through hands.py {direct}")
    check((hands.ACTS | hands._LASTING) - {"unreal_do"} <= {t.name for t in server.mcp._tool_manager.list_tools()}, "the lists of tools name tools that exist (unreal_do only on a computer with Unreal: smoke_unreal)")


if __name__ == "__main__":
    run(test_same_calls, test_input_method, test_uiautomation, test_stop_in_the_middle, test_stop_while_it_looks, test_held, test_fingers, test_clipboard,
        test_until_allowed, test_no_board, test_window_tools, test_the_key, test_takeover, test_every_sender)
