"""The stop key and the one sender (utils/hands.py), with replaced Windows functions: no event leaves this process, no hot
key is taken and no window is shown.

Run: python -X utf8 tests/smoke_stop_key.py
"""

import asyncio
import json
import os
import queue
import sys
import tempfile
import threading
import time
import types

if sys.platform != "win32":
    print("SKIP: the stop key exists on Windows only")
    raise SystemExit(0)

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))
os.environ["WCW_DATA_DIR"] = tempfile.mkdtemp(prefix="acc_smoke_stop_")
os.environ.pop("ACC_STOP_KEY", None)

import ai_computer_control.server as server  # noqa: E402
from ai_computer_control.tools import act_and_verify, batch, desktop_extra, keyboard, mouse, sync, system, uia, vision, window  # noqa: E402
from ai_computer_control.utils import hands, hands_win  # noqa: E402
from ai_computer_control.utils.hands import HANDS, Board, Hands  # noqa: E402

pyautogui = mouse.pyautogui
WIN = pyautogui._pyautogui_win
_FAILURES: list[str] = []
CTRL, ALT, SHIFT, V, ESC, BACK = 0x11, 0x12, 0x10, 0x56, 0x1B, 0x08
LIMIT = 0.1      # from the key to the last event: the goal of the plan


def check(cond, msg):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


class FakeWindows:
    """Same methods as hands_win.Windows. `owned`: combinations of another program; `keyboard`: hot keys of all fakes."""

    def __init__(self, owned=(), keyboard=None):
        self.log, self.came, self.down, self.labels = [], queue.Queue(), set(), []
        self.owned, self.keyboard, self.mine = set(owned), {} if keyboard is None else keyboard, {}
        self.at, self.ears, self.listened = (100, 100), False, False

    def key(self, vk, scan, flags):
        self.log.append((time.perf_counter(), "key", vk, scan, flags))

    def mouse(self, flags, dx, dy, data):
        self.log.append((time.perf_counter(), "mouse", flags, dx, dy, data))

    def move(self, x, y):
        self.at = (x, y)
        self.log.append((time.perf_counter(), "move", x, y))
        return 1

    def is_down(self, vk):
        return vk in self.down

    def speaks_chinese(self):
        return True

    def register(self, number, mods, vk):
        if (mods, vk) in self.owned or (mods, vk) in self.keyboard:
            return False
        self.keyboard[(mods, vk)], self.mine[number] = self, (mods, vk)
        return True

    def unregister(self, number):
        self.keyboard.pop(self.mine.pop(number, None), None)

    def messages(self, ms):
        try:
            return [self.came.get(timeout=ms / 1000)]
        except queue.Empty:
            return []

    def watch_input(self, on):
        self.ears = on
        self.listened |= on

    def anything_down(self):
        return bool(self.down)

    def person(self, *weights):
        """The person moves the mouse so far, or presses something (1000). Heard only while somebody listens."""
        t = time.perf_counter()
        for weight in weights if self.ears else ():
            self.came.put(weight)
        return t

    def show(self, text):
        self.labels.append(text)

    def hide(self):
        self.labels.append(None)

    def press(self, mods, vk):
        """The person presses a combination. Returns when; None when nobody holds it (it goes to the program in front)."""
        holder = self.keyboard.get((mods, vk))
        if holder is None:
            return None
        t = time.perf_counter()
        holder.came.put("hotkey")
        return t

    def events(self):
        return [row[1:] for row in self.log]


STOP = (hands._CTRL_ALT, ESC)
_boards = 0


def fresh(fake=None, home=None, **settings):
    """The hands as in a new process, with replaced Windows functions and a board of its own."""
    global _boards
    if HANDS._watcher:
        HANDS._last = float("-inf")
        HANDS._held.clear()
        HANDS._busy = 0
        HANDS._since = float("-inf")
        HANDS._watcher.join(2)
    _boards += 1
    home = home or tempfile.mkdtemp(prefix="acc_smoke_hands_")
    if settings:
        with open(os.path.join(home, "hands.json"), "w", encoding="utf-8") as f:
            json.dump(settings, f)
    HANDS.__init__(fake or FakeWindows(), Board(f"Local\\RuyiHandsTest.{os.getpid()}.{_boards}"), home)
    WIN._position = lambda: HANDS.windows.at      # the real pointer stays out of it
    return HANDS.windows


def downs(events):
    """What is still held at the end of these events."""
    held = {}
    for kind, *row in events:
        if kind == "key":
            vk, scan, flags = row
            held.pop((vk, scan), None) if flags & 2 else held.update({(vk, scan): 1})
        elif kind == "mouse":
            for down, up in hands._BUTTONS:
                if row[0] & up:
                    held.pop(down, None)
                elif row[0] & down:
                    held[down] = 1
    return held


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
    check(fake.events()[-1] == ("mouse", 0x1000, 0, 0, 240), "the horizontal wheel goes through the hands too")

    row = hands_win.mouse_input(0x0800, 1, 2, -120)
    check(hands_win.ctypes.sizeof(hands_win.Input) == (40 if sys.maxsize > 2**32 else 28)
          and row.of.mouse.extra == hands.SIGNATURE and row.of.mouse.data == 0x100000000 - 120
          and hands_win.key_input(0x41, 0, 2).of.key.extra == hands.SIGNATURE, "every event carries Ruyi's signature")

    fake.log.clear()
    t = time.perf_counter()
    pyautogui.typewrite("x" * 25, interval=0.02)
    took = time.perf_counter() - t
    check(0.6 <= took < 0.78, f"25 letters at 20 ms take as long as before ({took:.2f} s)")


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
        Name = ClassName = AutomationId = ""
        ControlTypeName = "ButtonControl"
        BoundingRectangle = types.SimpleNamespace(left=0, top=0, right=9, bottom=9)
        IsEnabled, IsOffscreen = True, False

        def GetInvokePattern(self):  # noqa: N802
            raise RuntimeError("none")

        def Click(self):  # noqa: N802
            auto.Click(1, 1, waitTime=2)

    old = uia._locate, uia._root
    fake = fresh()
    uia._root = lambda title: object()
    uia._locate = lambda root, **kw: ({"controls": [Ctl()], "control_types": set(), "nodes_scanned": 1, "more": False, "node_cap": False,
                                       "depth_cut": False, "skipped_offscreen": 0, "skipped_disabled": 0}, None)
    try:
        run_and_stop("ui_invoke", uia.ui_invoke, action="click", name="x", events=1)
    finally:
        uia._locate, uia._root = old


# ------------------------------------------------------------------------------------------ the stop
def test_stop_in_the_middle():
    print("the stop key in the middle of")
    fresh()
    _, held, _ = run_and_stop("a drag", mouse.mouse_drag, 10, 10, 900, 700, duration=3, after=0.6)
    check(held == {2: 1}, "a drag: the button was down when the key came")
    fresh()
    run_and_stop("typing a long text", keyboard.type_text, "a long text " * 40, use_clipboard=False)
    fresh()
    run_and_stop("moving", mouse.mouse_move, 900, 900, duration=3)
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


def test_two_processes():
    print("two processes of this server")
    keys, home = {}, tempfile.mkdtemp(prefix="acc_smoke_two_")
    first = fresh(FakeWindows(keyboard=keys), home)
    second = Hands(FakeWindows(keyboard=keys), HANDS._board, home)
    second._me = HANDS._me + 1
    HANDS.key(SHIFT, 0, 0)
    second.key(0x42, 0, 0)
    check(second._key == "ctrl-alt-esc" and second._borrowed and second._note is None, "one holds the key for both, no second choice is taken")
    got = {}

    def typing():
        try:
            while True:
                second.key(0x41, 0, 0)
                second.key(0x41, 0, 2)
                second.sleep(0.005)
        except hands.Stopped:
            got["stopped"] = time.perf_counter()

    thread = threading.Thread(target=typing)
    thread.start()
    time.sleep(0.2)
    t = first.press(*STOP)
    thread.join(2)
    check(got.get("stopped", 9e9) - t < LIMIT and all(row[0] <= t + LIMIT for row in second._windows.log), f"one press stops both ({(got.get('stopped', 9e9) - t) * 1000:.1f} ms)")
    time.sleep(0.1)
    check(not downs(first.events()) and not downs(second._windows.events()), "both let go of what they hold")
    time.sleep(0.1)
    os.remove(os.path.join(home, "hands-stopped.json"))
    check(keyboard.press_key("a").get("ok") is True, "allowed again: the first goes on")
    with second.call("press_key"):
        second.key(0x41, 0, 0)
        second.key(0x41, 0, 2)
    check(True, "and so does the second")

    old, hands.AFTER_S = hands.AFTER_S, 0.3
    HANDS._last = float("-inf")
    until = time.time() + 2
    while second._borrowed and time.time() < until:
        second.move(1, 1)
        time.sleep(0.02)
    check(HANDS._watcher is None and second._key == "ctrl-alt-esc" and not second._borrowed and keys.get(STOP) is second._windows, "when the holder is done, the other one takes the key over")
    time.sleep(0.6)
    hands.AFTER_S = old
    check(not keys and second._watcher is None, "and in the end nobody holds it")


def two_processes(used_before=False):
    """Two processes of this server with one keyboard, one board and one data folder. `used_before`: the second one has used the
    desktop earlier and is done with it (no watching thread any more)."""
    keys, home = {}, tempfile.mkdtemp(prefix="acc_smoke_idle_")
    first = fresh(FakeWindows(keyboard=keys), home)
    second = Hands(FakeWindows(keyboard=keys), HANDS._board, home)
    second._me = HANDS._me + 1
    if used_before:
        old, hands.AFTER_S = hands.AFTER_S, 0.2
        press(second)
        until = time.time() + 2
        while second._watcher and time.time() < until:
            time.sleep(0.02)
        hands.AFTER_S = old
    return first, second, home


def press(who):
    """What a tool does: a call around two events. True, or why it was refused."""
    try:
        with who.call("press_key"):
            who.key(0x41, 0, 0)
            who.key(0x41, 0, 2)
        return True
    except hands.Stopped as e:
        return "refused: " + e.why


def test_allowed_again_for_the_others():
    print("after the person lets it go on, in a process that did not take the key")
    note = lambda home: os.path.join(home, "hands-stopped.json")

    first, second, home = two_processes(used_before=True)
    check(second._watcher is None and press(HANDS) is True, "one process was done, the other one acts")
    first.press(*STOP)
    time.sleep(0.3)
    time.sleep(2.2)            # the person takes a while
    os.remove(note(home))
    check(press(HANDS) is True, "allowed again: the one that was stopped goes on")
    check(press(second) is True, "the one that was idle during the stop goes on at once")

    first, second, home = two_processes(used_before=True)
    press(HANDS)
    first.press(*STOP)
    time.sleep(0.3)
    check(press(second) == "refused: key", "asked while the stop holds, the idle one is refused")
    os.remove(note(home))
    check(press(second) is True, "and goes on as soon as it is allowed")

    first, second, home = two_processes()
    press(HANDS)
    press(second)
    first.press(*STOP)
    time.sleep(0.4)
    os.remove(note(home))
    check(press(HANDS) is True and press(second) is True, "both were acting and the person clicks at once: both go on")

    first, second, home = two_processes()
    press(HANDS)
    first.press(*STOP)
    time.sleep(0.1)
    os.remove(note(home))
    check(press(second) is True, "a process that starts after the click is not stopped")

    first, second, home = two_processes(used_before=True)
    press(HANDS)
    with second.call("batch_actions"):      # queued: it began before the stop and has sent nothing yet
        first.press(*STOP)
        time.sleep(2.4)
        os.remove(note(home))
        check(press(second) == "refused: key", "what was queued before the stop stays dropped, also in an idle process")
    check(press(second) is True, "and the next call goes on")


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
    check(heard(moved(3, -4)) == [7] and heard(moved(0, 0, buttons=1)) == [1000] and heard(pressed(0)) == [1000], "an event without the signature is the person's")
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
            if any(word in text for word in ("keybd_event", ".mouse_event(", ".SendInput(", ".SetCursorPos(")):
                direct.append(name)
            if any(f"pyautogui.{verb}(" in text for verb in ("click", "press", "hotkey", "typewrite", "moveTo", "drag", "scroll", "keyDown")) \
                    and "adopt_pyautogui(pyautogui)" not in text:
                direct.append(name)
    check(direct == [], f"every module that acts sends through hands.py {direct}")
    check(hands.ACTS | hands._LASTING <= {t.name for t in server.mcp._tool_manager.list_tools()}, "the lists of tools name tools that exist")


for test in (test_same_calls, test_uiautomation, test_stop_in_the_middle, test_held, test_fingers, test_clipboard, test_until_allowed,
             test_two_processes, test_allowed_again_for_the_others, test_no_board, test_window_tools, test_the_key, test_takeover, test_every_sender):
    test()
fresh()

if _FAILURES:
    print(f"\nFAILED: {len(_FAILURES)} assertion(s)")
    for m in _FAILURES:
        print("  - " + m)
    raise SystemExit(1)
print("\nOK: the stop key and the sender.")
