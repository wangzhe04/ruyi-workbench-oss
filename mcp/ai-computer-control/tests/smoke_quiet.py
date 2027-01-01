"""A program that starts behind the other windows (utils/quiet.py). Invented windows: the front of nobody is touched, and the only program that starts has no window.

Run: python -X utf8 tests/smoke_quiet.py [test_…]
"""

import ctypes
import inspect
import os
import sys
import threading
import time
import types

import psutil

from stop_key_fakes import HANDS, check, run
from sharing_fakes import SHARE, together
from ai_computer_control.tools import window
from ai_computer_control.utils import quiet, sharing
from ai_computer_control.utils.hands import NotYours, Stopped

BIG = 7000


class Seat:
    """quiet.Windows."""

    def __init__(self, desk, agrees=lambda on: True):
        self.desk, self.agrees, self.said, self.lowered, self.started = desk, agrees, [], [], []

    def lock(self, on):
        self.said.append(on)
        return self.agrees(on)

    def lower(self, handle):
        self.lowered.append(handle)
        self.desk.over.remove(handle)
        self.desk.over.append(handle)

    def start(self, args, cwd, began):
        self.started.append((args, cwd))
        return began(BIG)


class Program:
    pid, runs = BIG, True

    def is_running(self):
        return self.runs


def computer(ago=100.0, main="", **how):
    """`ago`: when the person last did something."""
    fake, desk = together(on=how.pop("on", False), **{key: how.pop(key) for key in ("presenting",) if key in how})
    desk.types(ago)
    quiet.WINDOWS = seat = Seat(desk, **how)
    keeper = quiet.Keeper(Program(), desk.at, main)
    SHARE.keepers.add(keeper)
    return desk, seat, keeper


def opens(desk, front=False, title="Lab - Unreal Editor", rect=(300, 300, 1200, 700)):
    handle = desk.add(title, "UnrealEditor.exe", BIG, cls="UnrealWindow", rect=rect)
    if front:
        desk.at = handle
    return handle


def test_kept():
    print("nobody works: no program gets the front")
    desk, seat, keeper = computer()
    word = desk.at
    keeper.look()
    keeper.look()
    check(seat.said == [True], f"Windows is asked once to give the front to nobody ({seat.said})")
    main = opens(desk)
    keeper.look()
    keeper.look()
    check(seat.lowered == [main] and desk.at == word and not desk.brought, "its window goes under the others, once")
    desk.at = main      # Windows did not keep to it
    keeper.look()
    check(desk.at == word and desk.brought == [word] and keeper.back == 1, "it got the front all the same: the window of before gets it back")
    check(seat.said == [True, False], "for this the lock is opened, or that window would not get it either")
    keeper.look()
    check(seat.said == [True, False], "and a few seconds later: a window does not always get there at once")
    keeper._free = 0
    keeper.look()
    check(seat.said == [True, False, True], "it is closed again")
    desk.at = desk.mail
    keeper.look()
    desk.at = main
    keeper.look()
    check(desk.at == desk.mail, "it is the window that was last in front, not the one of the beginning")
    for what, gone in (("was made small", lambda: desk.small_ones.add(desk.mail)), ("has hidden itself", lambda: setattr(desk, "tops", lambda: [main]))):
        desk, seat, keeper = computer()
        desk.at = desk.mail
        keeper.look()
        main = opens(desk, front=True)
        gone()
        keeper.look()
        check(desk.at == main and not desk.brought, f"a window that {what} is not opened for it")


def test_ruyi_fetches():
    print("Ruyi itself fetches a window to the front")
    desk, seat, keeper = computer()
    keeper.look()
    main = opens(desk)
    SHARE.fetching(main)      # focus_window
    keeper.look()
    later(keeper, 3)      # a program that loads takes its time
    desk.at = main
    later(keeper, 3)
    later(keeper, 90)
    check(desk.at == main and not keeper.back and seat.said == [True, False], "the program that starts: it stays in front, and nothing is locked any more")
    desk, seat, keeper = computer()
    keeper.look()
    SHARE.popping(starts=True)      # launch_application
    keeper.look()
    check(seat.said == [True, False] and keeper._free > time.monotonic() + 50, "another program that Ruyi starts can come to the front, also when it takes long: the person only talks and touches nothing")
    source = inspect.getsource(window._activate)
    check("SHARE.fetching(hwnd)" in source and source.index("SHARE.fetching(hwnd)") < source.index("SetForegroundWindow("), "said before the front is asked for, by the one function that fetches windows")


def test_refused():
    print("Windows refuses")
    answers = {True: False, False: True}
    desk, seat, keeper = computer(agrees=lambda on: answers[on])
    keeper.look()
    keeper.look()
    check(seat.said == [True, True] and not keeper.locked, "to lock: it is asked again")
    answers.update({True: True, False: False})
    keeper.look()
    desk.types()
    keeper.look()
    keeper.look()
    check(seat.said[2:] == [True, False, False] and keeper.locked, "to open it: it is asked until it agrees")
    threading.Timer(0.2, lambda: answers.update({False: True})).start()
    keeper.process.runs = False
    keeper.keep()
    check(not keeper.locked and seat.said[-1] is False, "also when the program is at rest")


def test_what_windows_is_told():
    print("the words of Windows")
    told, real = [], quiet.Windows()
    real._u = types.SimpleNamespace(LockSetForegroundWindow=lambda code: told.append(code) or 1, SetWindowPos=lambda *args: told.append(args))
    real.lock(True)
    real.lock(False)
    real.lower(77)
    check(told[:2] == [1, 2], "LSFW_LOCK and LSFW_UNLOCK")
    handle, after, *_, flags = told[2]
    check((handle, after) == (77, 1) and flags & 0x0013 == 0x0013 and not flags & 0x0044, "to the bottom; not moved, not made larger, not activated, not shown")


def test_person():
    print("the person works")
    for ago in (0, 30):
        desk, seat, keeper = computer(ago=ago)
        keeper.look()
        check(seat.said == [], f"no lock, {ago} s after they have last touched something: what they have opened comes to the front")
    main = opens(desk, front=True)
    keeper.look()
    check(desk.at == desk.word and keeper.back == 1, "somebody writes in Word and the program takes the front: Word gets it back")
    for name, keys in (("Tab", {0x09}), ("Alt", {0x12})):
        desk, seat, keeper = computer(ago=0)
        desk.down |= keys
        main = opens(desk, front=True)
        keeper.look()
        check(desk.at == desk.word and not keeper.theirs, f"{name} alone goes nowhere: Word gets the front back")
    desk, seat, keeper = computer(ago=0)
    main = opens(desk)
    desk.down = Held({0x12, 0x09})
    keeper.look()      # Alt+Tab, and Alt stays down while they choose
    desk.down.discard(0x09)
    for seconds in (5, 10, 15, 20):
        later(keeper, seconds)
    desk.at = main
    later(keeper, 21)
    check(desk.at == main and not keeper.back, "Alt+Tab, chosen slowly")
    for to, stays in (("the program that loads", True), ("their mail", False)):
        desk, seat, keeper = computer(ago=0)
        main = opens(desk)
        keeper.look()
        desk.goes(desk.bar)
        keeper.look()
        if not stays:
            desk.at = desk.mail
            later(keeper, 1)
        desk.at = main
        later(keeper, 4)
        check((desk.at == main) == stays, f"they click in the taskbar on {to}, and after 4 s it comes: " + ("it stays" if stays else "their mail gets the front back"))
    desk, seat, keeper = computer(ago=0)
    keeper.look()
    desk.goes(desk.bar)
    keeper.look()
    late = opens(desk, title="Lab - the window they wait for")
    later(keeper, 2)
    check(seat.lowered == [], "what opens while they wait for it does not go under the others at once")
    later(keeper, 20)
    check(seat.lowered == [late], "but later, when they have not gone there after all")
    for how, holds in (("a click in the taskbar", 0), ("Alt+Tab", 0), ("the Windows key, which stays down for a moment", 0.2)):
        desk, seat, keeper = computer(ago=0)
        main = opens(desk)
        keeper.look()
        if "click" in how:
            desk.goes(desk.bar)
            keeper.look()
            later(keeper, 0.05)
        else:
            desk.down = Held({0x5B} if holds else {0x12, 0x09})
        desk.at = desk.mail
        for n in range(1, 60):
            if n * 0.05 > holds:
                desk.down = set()
            later(keeper, n * 0.05)
        new = opens(desk, title="Lab - another")
        later(keeper, 3)
        desk.at = main
        later(keeper, 3.05)
        check(desk.at == desk.mail and new in seat.lowered, f"{how}, to their mail: what loads does not come after them, and its new windows go under it")
    desk, seat, keeper = computer(ago=0)
    main = opens(desk)
    keeper.look()
    desk.switches(desk.mail)
    keeper.look()
    now = quiet.ticks, sharing.ticks
    quiet.ticks = sharing.ticks = lambda: now[0]() + 0.6
    desk.goes(main)
    keeper.look()
    quiet.ticks, sharing.ticks = now
    later(keeper, 60)
    check(desk.at == main and not keeper.back, "Alt+Tab to their mail, and a moment later a click on what loads: the click counts")
    desk, seat, keeper = computer(ago=0)
    main = opens(desk)
    keeper.look()
    desk.goes(desk.bar)
    keeper.look()
    desk.at = desk.word
    later(keeper, 1.5)
    desk.at = main
    later(keeper, 3)
    check(desk.at == main and not keeper.back, "a click in the taskbar, and Word is in front once more before it comes: they have not gone elsewhere")
    desk, seat, keeper = computer()
    keeper.look()
    desk.types()
    keeper.look()
    check(seat.said == [True, False], "somebody begins to work: the lock is opened at once")
    for how in ("with a click on it", "over the taskbar", "with Alt+Tab"):
        desk, seat, keeper = computer(ago=0)
        main = opens(desk)
        keeper.look()
        if how == "over the taskbar":
            desk.goes(desk.bar)
            desk.at = main
        else:
            (desk.goes if "click" in how else desk.switches)(main)
        keeper.look()
        later(keeper, 60)
        check(desk.at == main and not keeper.back and not seat.said, f"the person goes to the program {how}: it stays in front, also when they only look at it for a while")
        desk.at = desk.word
        later(keeper, 120)
        desk.at = main
        later(keeper, 125)
        check(desk.at == desk.word, "they go back to Word: then it does not come after them")


class Held(set):
    """Keys that stay down."""

    def __isub__(self, _):
        return self


def later(keeper, seconds):
    """What it does so many seconds from now."""
    now = quiet.ticks, sharing.ticks
    quiet.ticks = sharing.ticks = lambda: now[0]() + seconds
    try:
        keeper.look()
    finally:
        quiet.ticks, sharing.ticks = now


def test_lower_new():
    print("windows that a program opens later")
    desk, seat, _ = computer()
    old = opens(desk)
    before = desk.tops()
    new, front_one, _menu = opens(desk, title="Lab Preview"), opens(desk, title="Question"), opens(desk, title="")
    desk.at = front_one
    desk.add("Other", "other.exe", 8000)
    quiet.lower_new(BIG, before)
    check(seat.lowered == [new] and old not in seat.lowered, "the new ones of this program go under the others, but for one that is in front and for an open menu")


def test_theirs():
    print("a window of a program that they have gone to")
    desk, seat, keeper = computer(ago=0)
    main = opens(desk)
    keeper.look()
    desk.goes(main)
    keeper.look()
    later(keeper, 30)
    new = opens(desk, title="Lab - a question", front=True)
    later(keeper, 30)
    check(seat.lowered == [main] and desk.at == new and not keeper.back, "what it opens now stays where it comes up")


def test_already_there():
    print("a program that is already in front when it is first looked after")
    desk, seat, _ = computer()
    main = opens(desk, front=True)
    for ahead, back in ((0, False), (desk.word, True)):
        desk.at, desk.brought = main, []
        keeps, quiet.Keeper.keep = quiet.Keeper.keep, lambda self: None
        keeper = quiet.behind(Program(), ahead)
        quiet.Keeper.keep = keeps
        keeper.look()
        check(desk.brought == ([desk.word] if back else []) and not keeper.theirs, "the window of before gets the front back" if back else "nobody knows what was there before: its own window is not fetched, and not taken for wanted")


def test_end():
    print("until it has come to rest")
    calm, quiet.CALM_S, look, quiet.LOOK_S = quiet.CALM_S, 0.1, quiet.LOOK_S, 0.01
    try:
        desk, seat, keeper = computer()
        opens(desk)
        keeper.keep()
        check(seat.said == [True, False], "no new window for a while: the front is free again")
        check(keeper not in SHARE.keepers, "and it is out of the way")
        desk, seat, keeper = computer(main="Lab")
        opens(desk, title="Restore packages")
        later_ = threading.Timer(0.5, lambda: opens(desk, title="Lab - Unreal Editor"))
        later_.start()
        began = time.monotonic()
        keeper.keep()
        check(time.monotonic() - began > 0.55 and len(seat.lowered) == 2, "a question at the start is not its main window: that one is kept behind too, whenever somebody answers")
        desk, seat, keeper = computer()
        keeper.process.runs = False
        keeper.keep()
        check(seat.said == [], "the program has ended: nothing is kept")
        desk, seat, keeper = computer()
        keeper.look()
        desk.tops = lambda: 1 / 0
        keeper.keep()
        check(seat.said == [True, False], "something unforeseen: the front is free all the same")
        desk, seat, keeper = computer()
        main = opens(desk)
        desk.bring = lambda handle: desk.brought.append(handle)      # the window of before does not take it
        desk.at = main
        for _ in range(quiet.MOST_BACK + 20):
            keeper.look()
        check(len(desk.brought) == quiet.MOST_BACK, "a program that fights for the front gets it in the end, no endless to and fro")
    finally:
        quiet.CALM_S, quiet.LOOK_S = calm, look


def test_start():
    print("the start")
    calm, quiet.CALM_S = quiet.CALM_S, 0.0
    try:
        desk, seat, _ = computer(on=True)
        quiet.psutil = types.SimpleNamespace(Process=lambda pid: Program())
        keeps, quiet.Keeper.keep = quiet.Keeper.keep, lambda self: kept.append(self)
        kept = []
        process, keeper = quiet.start(["a.exe", "b"], "C:\\x", "Lab")
        quiet.Keeper.keep, quiet.psutil = keeps, psutil
        time.sleep(0.05)
        check(kept == [keeper] and keeper in SHARE.keepers and keeper.main == "Lab" and keeper.ahead == desk.word, "one keeps it behind, and hears when Ruyi fetches a window")
        check(process.pid == BIG and seat.started == [(["a.exe", "b"], "C:\\x")] and BIG in SHARE._started, "it is started, and counts as started by Ruyi")
        desk, seat, _ = computer(on=True, presenting=True)
        try:
            quiet.start(["a.exe"])
            check(False, "not while the person presents")
        except NotYours:
            check(not seat.started, "not while the person presents")
    finally:
        quiet.CALM_S = calm


def test_windows_starts_it():
    print("a real program without a window, started by Windows")
    os.environ["RUYI_OWN"] = "1"
    still = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
    still = still if os.path.isfile(still) else sys.executable
    there = quiet.Windows().start([still, "-c", "import time; time.sleep(20)", "a \"b\" 好 c"], os.path.dirname(still), psutil.Process)
    try:
        ours = psutil.Process().children(recursive=True)
        check(there.is_running() and there not in ours and there.ppid() != os.getpid(), "it is not one of our children: who closes Ruyi with all that it has started does not close it")
        check(there.cmdline()[-1] == "a \"b\" 好 c", "with its arguments as they were")
        check("RUYI_OWN" not in there.environ() and there.username() == psutil.Process().username(), "it runs for the same person, with their environment and not with ours")
    finally:
        there.kill()
        os.environ.pop("RUYI_OWN")
    try:
        quiet.Windows().start(["C:\\no such\\program.exe"], "C:\\", psutil.Process)
        check(False, "what cannot be started is told")
    except OSError as e:
        check("did not start" in str(e), f"what cannot be started is told ({e})")
    kinds = []

    def many():      # like the thread of the server, which has to stay as it is (server.py)
        ole = ctypes.WinDLL("ole32")
        ole.CoInitializeEx(None, 0)
        kind, more = ctypes.c_int(), ctypes.c_int()
        for _ in range(5):
            try:
                quiet.Windows().start(["C:\\no such\\program.exe"], "C:\\", psutil.Process)
            except OSError:
                pass
            kinds.append((ole.CoGetApartmentType(ctypes.byref(kind), ctypes.byref(more)), kind.value))
        ole.CoUninitialize()
    worker = threading.Thread(target=many)
    worker.start()
    worker.join(60)
    check(kinds == [(0, 1)] * 5, f"COM of the thread that asks stays as it was, however often ({kinds})")      # S_OK, APTTYPE_MTA


def test_windows_hangs():
    print("Windows does not answer")
    together(on=False)
    real, old = quiet.Windows(), quiet.STARTS_S
    over = threading.Event()
    real._create = lambda args, cwd: (over.wait(20), (0, BIG))[1]
    came = []
    quiet.STARTS_S = 0.2
    try:
        real.start(["a.exe"], "C:\\", came.append)
        check(False, "not for ever")
    except quiet.MayStart as e:
        check(not came, f"not for ever ({e})")
    quiet.STARTS_S = 20
    threading.Timer(0.2, lambda: HANDS.let_go("key")).start()
    began = time.monotonic()
    try:
        real.start(["a.exe"], "C:\\", came.append)
        check(False, "the person can stop it")
    except Stopped:
        check(time.monotonic() - began < 2, "the person can stop it")
    quiet.STARTS_S = old
    over.set()
    time.sleep(0.2)
    check(came == [BIG, BIG], "the program that comes after all is kept behind like any other")


if __name__ == "__main__":
    run(test_kept, test_ruyi_fetches, test_refused, test_what_windows_is_told, test_person, test_lower_new, test_theirs, test_already_there, test_end, test_start, test_windows_starts_it, test_windows_hangs)
