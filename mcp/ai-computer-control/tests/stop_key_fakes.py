"""What the tests of the stop key share (smoke_stop_key.py, smoke_stop_key_together.py): replaced Windows functions, so that no event
leaves this process, no hot key is taken and no window is shown; and the runner. Not a test itself."""

import contextlib
import ctypes
import json
import os
import queue
import sys
import tempfile
import threading
import time
from ctypes import wintypes

if sys.platform != "win32":
    print("SKIP: the stop key exists on Windows only")
    raise SystemExit(0)

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))
os.environ["WCW_DATA_DIR"] = tempfile.mkdtemp(prefix="acc_smoke_stop_")
os.environ.pop("ACC_STOP_KEY", None)

import ai_computer_control.server  # noqa: E402,F401 — loads the tools, which hand pyautogui to the hands
from ai_computer_control.tools import keyboard, mouse  # noqa: E402
from ai_computer_control.utils import hands  # noqa: E402
from ai_computer_control.utils.hands import HANDS, Board, Hands  # noqa: E402
from screens_fakes import MAIN, plug  # noqa: E402

plug(MAIN)
WIN = mouse.pyautogui._pyautogui_win
InputMethod = keyboard._InputMethod      # the real one: it would ask, and switch, the input method of the window that is in front just now
keyboard._InputMethod = type("NoInputMethod", (), {"window": 0, "awake": lambda self: True, "writes": lambda self: False})
_FAILURES: list[str] = []
CTRL, ALT, SHIFT, V, ESC, BACK = 0x11, 0x12, 0x10, 0x56, 0x1B, 0x08
LIMIT = 0.1      # from the key to the last event: the goal of the plan


def check(cond, msg):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


def run(*tests):
    """All tests, or those that the command line names, so that a part can be run alone."""
    wanted = sys.argv[1:]
    unknown = set(wanted) - {test.__name__ for test in tests}
    if unknown:
        raise SystemExit(f"no such test: {', '.join(sorted(unknown))}")
    for test in tests:
        if not wanted or test.__name__ in wanted:
            test()
    fresh()
    if _FAILURES:
        print(f"\nFAILED: {len(_FAILURES)} assertion(s)")
        for m in _FAILURES:
            print("  - " + m)
        raise SystemExit(1)
    print("\nOK")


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

    def anything_down(self, but=frozenset()):
        return bool(self.down - but)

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


# ── Somebody has a file in use: a real handle, as a virus scanner, an indexer or a program that reads has one ──
_K32 = ctypes.WinDLL("kernel32", use_last_error=True)
_K32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
_K32.CreateFileW.restype, _K32.CloseHandle.argtypes = wintypes.HANDLE, [wintypes.HANDLE]
SHARED, ALONE = 1, 0      # others may read it meanwhile, or nobody may; either way Windows lets nobody replace or delete it


def take(path, share):
    """Returns the handle, None when it cannot be had."""
    handle = _K32.CreateFileW(path, 0x80000000, share, None, 3, 0x80, None)
    return None if handle in (None, wintypes.HANDLE(-1).value) else handle


def release(handle):
    _K32.CloseHandle(handle)


def hold(path, share, seconds):
    """Has this file in use for so long. Returns when that has begun."""
    until = time.perf_counter() + 2
    while (handle := take(path, share)) is None:
        if time.perf_counter() > until:
            raise OSError(f"cannot hold {path}: {ctypes.get_last_error()}")
        time.sleep(0.001)
    threading.Timer(seconds, _K32.CloseHandle, [handle]).start()


@contextlib.contextmanager
def scanner(folder, share, seconds, names="hands-stopped"):
    """Takes every new file in this folder as soon as it sees it, and keeps each one for so long. Yields the list of those it had."""
    seen, had, over = set(os.listdir(folder)), [], threading.Event()

    def look():
        while not over.is_set():
            for name in set(os.listdir(folder)) - seen:
                if name.startswith(names) and (handle := take(os.path.join(folder, name), share)):
                    seen.add(name)
                    had.append(name)
                    threading.Timer(seconds, _K32.CloseHandle, [handle]).start()
            time.sleep(0.0005)
    thread = threading.Thread(target=look, daemon=True)
    thread.start()
    try:
        yield had
    finally:
        over.set()
        thread.join()


STOP = (hands._CTRL_ALT, ESC)
_boards = 0


def fresh(fake=None, home=None, **settings):
    """The hands as in a new process, with replaced Windows functions and a board of its own."""
    global _boards
    if HANDS._watcher:
        HANDS._last = float("-inf")
        HANDS._held.clear()
        HANDS._stuck.clear()
        HANDS._busy = 0
        HANDS._since = float("-inf")
        HANDS._watcher.join(2)
    until = time.time() + 2
    while getattr(HANDS, "_writer", None) and time.time() < until:      # it writes into the folder of the test before
        time.sleep(0.01)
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


def note(home):
    return os.path.join(home, "hands-stopped.json")


def standing(home, seconds=1.0, why=None, beside=False):
    """The stop in the file of this folder, as soon as it is there (and says `why`); None when it does not come. A scanner of this computer can have the file for a moment.
    `beside`: what stands beside it meanwhile counts too, as for the workbench."""
    until = time.time() + seconds
    while True:
        for path in (note(home), os.path.join(home, "hands-stopped-key.json"))[:1 + beside]:
            try:
                with open(path, encoding="utf-8") as f:
                    row = json.load(f)
                if why in (None, row["why"]):
                    return row
            except (OSError, ValueError):
                pass
        if time.time() > until:
            return None
        time.sleep(0.005)


def allow(home):
    """What the button of the page does."""
    until = time.time() + 3
    while os.path.exists(note(home)) and time.time() < until:
        try:
            os.remove(note(home))
        except OSError:
            time.sleep(0.005)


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
