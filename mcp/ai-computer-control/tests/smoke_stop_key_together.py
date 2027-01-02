"""The stop key when several processes of this server run at once (the workbench has one, each Claude Code thread its own), and the file by
which a stop is known and allowed again. The processes are objects in this one, with replaced Windows functions (stop_key_fakes.py).

Run: python -X utf8 tests/smoke_stop_key_together.py [test_…]
"""

import json
import os
import subprocess
import sys
import tempfile
import threading
import time

from stop_key_fakes import ALONE, LIMIT, SHARED, SHIFT, STOP, Board, FakeWindows, HANDS, Hands, check, downs, allow, fresh, hands, hold, note, press, release, run, scanner, standing, take, two_processes
from ai_computer_control.tools import keyboard, uia


def typing(who, seconds=3):
    """`who` types on a thread of its own. Returns the thread and what became of it."""
    out = {}

    def work():
        try:
            with who.call("type_text"):
                for _ in range(round(seconds / 0.01)):
                    who.key(0x41, 0, 0)
                    who.key(0x41, 0, 2)
                    who.sleep(0.01)
            out["end"] = "typed to its end"
        except hands.Stopped as e:
            out["end"] = "stopped: " + e.why
    thread = threading.Thread(target=work)
    thread.start()
    return thread, out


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
    standing(home, 5)
    allow(home)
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


def test_said_between_two_looks():
    print("the workbench writes the stop, and a control is pressed in the same moment")
    fresh()
    home, done = tempfile.mkdtemp(prefix="acc_said_"), []
    HANDS._home, old = home, HANDS._home
    look, HANDS._look = HANDS._look, lambda watcher=False: None if watcher else look()      # the watcher has no turn on a busy computer
    try:
        with HANDS.call("ui_step"):
            uia._do(lambda: done.append("before"), lambda: None)
            with open(note(home), "w", encoding="utf-8") as f:
                json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
            try:
                uia._do(lambda: done.append("after"), lambda: None)
                out = "pressed"
            except hands.Stopped as e:
                out = "stopped: " + e.why
    except hands.Stopped as e:
        out = out if done != ["before"] else "stopped: " + e.why
    finally:
        del HANDS._look
        HANDS._home = old
    check(done == ["before"] and out == "stopped: person", f"it is not pressed any more: {done} {out}")


def test_said_while_a_key_stays_down():
    for key in ("ctrl_alt_f12", "off"):
        print(f"a key was pressed down by a call that is over (key_down), and then the person says stop; the stop key: {key}")
        home = tempfile.mkdtemp(prefix="acc_down_")
        fake = fresh(home=home, **({"stop_key": "off"} if key == "off" else {}))
        with HANDS.call("key_down"):
            HANDS.key(0x10, 0, 0)
        time.sleep(0.3)
        check(("key", 0x10) in HANDS._held and not HANDS._acting, "it is down, and no call is at work")
        with open(note(home) + ".tmp", "w", encoding="utf-8") as f:
            json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
        began = time.monotonic()
        os.replace(note(home) + ".tmp", note(home))
        while HANDS._held and time.monotonic() - began < 2:
            time.sleep(0.01)
        check(not HANDS._held and HANDS._stopped == "person", f"it is let go at once ({(time.monotonic() - began) * 1000:.0f} ms) {len(fake.log)}")


def test_allowed_again_for_the_others():
    print("after the person lets it go on, in a process that did not take the key")
    first, second, home = two_processes(used_before=True)
    check(second._watcher is None and press(HANDS) is True, "one process was done, the other one acts")
    first.press(*STOP)
    time.sleep(0.3)
    time.sleep(2.2)            # the person takes a while
    standing(home, 5)
    allow(home)
    check(press(HANDS) is True, "allowed again: the one that was stopped goes on")
    check(press(second) is True, "the one that was idle during the stop goes on at once")

    first, second, home = two_processes(used_before=True)
    press(HANDS)
    first.press(*STOP)
    time.sleep(0.3)
    check(press(second) == "refused: key", "asked while the stop holds, the idle one is refused")
    standing(home, 5)
    allow(home)
    check(press(second) is True, "and goes on as soon as it is allowed")


def test_allowed_again_at_once():
    print("the person clicks right after the key")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    first.press(*STOP)
    time.sleep(0.4)
    standing(home, 5)
    allow(home)
    check(press(HANDS) is True and press(second) is True, "both were acting and the person clicks at once: both go on")

    first, second, home = two_processes()
    press(HANDS)
    first.press(*STOP)
    time.sleep(0.1)
    standing(home, 5)
    allow(home)
    check(press(second) is True, "a process that starts after the click is not stopped")

    first, second, home = two_processes(used_before=True)
    press(HANDS)
    with second.call("batch_actions"):      # queued: it began before the stop and has sent nothing yet
        first.press(*STOP)
        time.sleep(2.4)
        standing(home, 5)
        allow(home)
        check(press(second) == "refused: key", "what was queued before the stop stays dropped, also in an idle process")
    check(press(second) is True, "and the next call goes on")


def another_folder(first, home=None):
    """A process with another data folder, on the same board and keyboard."""
    home = home or tempfile.mkdtemp(prefix="acc_smoke_other_")
    other = Hands(FakeWindows(keyboard=first.keyboard), HANDS._board, home)
    other._me = HANDS._me + 1
    return other, home


def test_another_folder():
    print("two processes with different data folders")
    late, went_on, unknown = [], 0, 0
    for i in range(12):
        first = fresh()
        press(HANDS)
        other, home = another_folder(first)
        thread, out = typing(other, 0.6)
        time.sleep(0.1 + i * 0.009)
        t = first.press(*STOP)
        thread.join(3)
        late += [row[0] - t for row in other._windows.log if row[0] > t + LIMIT]
        went_on += out["end"] != "stopped: key"
        unknown += not (standing(home) and standing(HANDS._home))
        went_on += press(other) is True
    check(not went_on and not late, f"one press stops both, whenever it comes ({went_on} of 12 went on, {len(late)} events later than 0.1 s)")
    check(not unknown, "and it stands in the file of each folder, where each Ruyi can show it")

    allow(HANDS._home)
    check(press(HANDS) is True and press(other) == "refused: key", "allowed again in one folder: the other one still waits for its person")
    idle, _ = another_folder(first, home)      # was there at the press, but acts only now
    idle._seen = HANDS.board.stops - 1
    allow(home)
    check(press(other) is True and press(idle) is True, "allowed there too: every process of that folder goes on")

    old, hands.FRESH_S = getattr(hands, "FRESH_S", None), 0.05
    first = fresh()
    press(HANDS)
    idle, home = another_folder(first)
    press(idle)
    until = time.time() + 1
    idle._last = float("-inf")
    while idle._watcher and time.time() < until:
        time.sleep(0.01)
    first.press(*STOP)
    standing(HANDS._home)
    allow(HANDS._home)
    time.sleep(0.1)
    check(press(idle) == "refused: key" and standing(home), "one that did nothing at the press, but was there: refused, and its own person hears of it")
    allow(home)
    check(press(idle) is True, "and goes on when that one allows it")
    newer, home = another_folder(first)
    check(press(newer) is True and not os.path.exists(note(home)), "a process that starts long after the press in another folder has nothing to do with it")
    hands.FRESH_S = old


def refusing_disk(times, full=False):
    """os.replace fails so many times, and until then no file of that name can be made: somebody is in the way. `full`: nothing else can be written either. Returns what puts it right."""
    real, left = os.replace, [times]

    def replace(a, b):
        if left[0] > 0:
            left[0] -= 1
            raise PermissionError(13, "in use")
        return real(a, b)

    def write(path, mode="r", *args, **kwargs):
        if left[0] > 0 and (mode == "x" or full and mode != "r"):
            raise OSError(28, "no space left")
        return open(path, mode, *args, **kwargs)

    os.replace = replace
    hands.open = write      # stands before the built-in one
    return lambda: (left.__setitem__(0, 0), setattr(os, "replace", real), hands.__dict__.pop("open", None))


def test_file_in_use():
    print("the file is in use when the stop has to be written")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    right = refusing_disk(2)
    try:
        first.press(*STOP)
        row = standing(home)
        check(row and row["why"] == "key" and row["key"] == "Ctrl+Alt+Esc", "it is written a moment later")
        check(not [f for f in os.listdir(home) if f.endswith(".tmp")], "and nothing is left over")
        check(press(HANDS) == press(second) == "refused: key", "both wait for the person")
        allow(home)
        check(press(HANDS) is True and press(second) is True, "and both go on afterwards")
    finally:
        right()


def test_full_disk():
    print("the stop cannot be written for a long time")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    right = refusing_disk(10**6, full=True)
    try:
        first.press(*STOP)
        time.sleep(3.3)
        check(press(second) == press(HANDS) == "refused: key", "nobody goes on by itself after three seconds")
        newer = Hands(FakeWindows(keyboard=first.keyboard), HANDS._board, home)
        check(press(newer) == "refused: key", "a process that starts now does not either")
        right()
        check(standing(home, 2.5), "as soon as it can be written, it is: now the person can allow it")
        allow(home)
        check(press(HANDS) is True and press(second) is True and press(newer) is True, "and all go on")
    finally:
        right()


def test_taker_dies():
    print("the process that took the key ends before it could write the file")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    HANDS._write = lambda: None      # it does not come to that any more
    created, dead = Hands._created, set()
    Hands._created = staticmethod(lambda pid: None if pid in dead else created(pid))
    try:
        first.press(*STOP)
        time.sleep(0.1)
        HANDS.board._put("<I", 32, 4)      # the number of a process that is gone
        dead.add(4)
        check(standing(home, 0.5) and press(second) == "refused: key", "another one that was stopped writes it instead, at once")
        allow(home)
        check(press(second) is True, "and goes on when the person allows it")
    finally:
        Hands._created = staticmethod(created)
        HANDS._writer = None
        del HANDS._write

    first, second, home = two_processes()
    press(HANDS)
    press(second)
    HANDS._write = lambda: None      # it lives, but does not manage
    old, hands.FILE_S = getattr(hands, "FILE_S", None), 0.3
    try:
        first.press(*STOP)
        time.sleep(0.15)
        check(not os.path.exists(note(home)) and press(second) == "refused: key", "the others leave the file to it for a while")
        check(standing(home), "but not for ever")
    finally:
        hands.FILE_S = old
        HANDS._writer = None
        del HANDS._write


def test_first_action_before_the_file():
    print("a process acts for the first time between the press and the file")
    first, second, home = two_processes()
    press(HANDS)
    with HANDS.restoring():      # the clipboard is being put back, so the file has to wait
        first.press(*STOP)
        time.sleep(0.1)
        check(HANDS.board.stops == 1 and not os.path.exists(note(home)), "the key was pressed, the file is not there yet")
        check(press(second) == "refused: key" and second._windows.log == [], "it is refused and sends nothing")
        newer = Hands(FakeWindows(keyboard=first.keyboard), HANDS._board, home)
        try:
            with newer.call("move_window"):
                moved = True
        except hands.Stopped:
            moved = False
        check(not moved, "also when it only wants to move a window")
    check(standing(home) and press(second) == "refused: key", "it stays so when the file is there")
    allow(home)
    check(press(second) is True, "and goes on when it is allowed")


def test_paste_elsewhere():
    print("one process holds the key, another one is pasting")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    back = []

    def paste():
        try:
            with second.call("type_text"), second.restoring():      # as keyboard._type_via_clipboard does it
                try:
                    for vk, flags in ((0x11, 0), (0x56, 0), (0x56, 2), (0x11, 2)):
                        second.key(vk, 0, flags)
                    second.sleep(2)
                except hands.Stopped:
                    time.sleep(0.4)
                    back.append(os.path.exists(note(home)))
                    raise
        except hands.Stopped:
            pass

    thread = threading.Thread(target=paste)
    thread.start()
    time.sleep(0.1)
    t = first.press(*STOP)
    row, took = standing(home, 2), time.perf_counter() - t
    thread.join(3)
    check(row and back == [False] and took < 0.8, f"the workbench hears of the stop only when the person's clipboard is back ({took * 1000:.0f} ms), then it may end both")
    check(press(HANDS) == press(second) == "refused: key", "both have stopped long before")
    allow(home)

    first, second, home = two_processes()
    press(HANDS)
    old, hands.CHANGED_S = getattr(hands, "CHANGED_S", None), 0.4
    gone = second.restoring()
    gone.__enter__()      # and then this process is gone
    t = first.press(*STOP)
    row, took = standing(home, 2), time.perf_counter() - t
    hands.CHANGED_S = old
    check(row and 0.2 < took < 0.8, f"a process that ended while it was pasting holds nothing up for long ({took * 1000:.0f} ms)")


def test_pressed_again():
    print("the key is pressed again before a process has seen that the first stop was allowed")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    first.press(*STOP)
    standing(home)
    time.sleep(0.05)
    check(press(second) == "refused: key", "the first stop")
    allow(home)
    check(press(HANDS) is True, "allowed again: one goes on")
    until = time.time() + 1
    while STOP not in first.keyboard and time.time() < until:
        time.sleep(0.005)
    with HANDS.restoring():
        first.press(*STOP)
        time.sleep(0.12)
        n = len(second._windows.log)
        check(press(second) == "refused: key" and len(second._windows.log) == n, "the other one does not take the second stop for the first one")
    standing(home)
    allow(home)
    check(press(second) is True and press(HANDS) is True, "until the person allows this one too")


def test_clock():
    print("somebody sets the clock")
    first, second, home = two_processes(used_before=True)
    press(HANDS)
    first.press(*STOP)
    standing(home)
    time.sleep(0.1)
    allow(home)
    real = time.time
    class Clock:
        def __getattr__(self, name):
            return getattr(time, name)
        def time(self):
            return real() + self.shift
    clock = hands.time = Clock()
    try:
        clock.shift = -3600
        check(press(second) is True, "back by an hour after a stop that was allowed: nobody is refused")
        clock.shift = 3600
        first, second, home = two_processes()
        press(HANDS)
        clock.shift = 0
        first.press(*STOP)
        time.sleep(0.1)
        clock.shift = 7200
        check(press(second) == "refused: key", "forward by hours after a press: it still holds")
    finally:
        hands.time = time


def test_reading_the_file():
    print("the file while somebody else has it")
    first = fresh()
    press(HANDS)
    first.press(*STOP)
    standing(HANDS._home)
    time.sleep(0.05)
    allow(HANDS._home)
    refusals = [3]

    def busy(path, *args, **kwargs):
        if str(path).endswith("hands-stopped.json") and refusals[0]:
            refusals[0] -= 1
            raise PermissionError(13, "in use")
        return open(path, *args, **kwargs)

    hands.open = busy      # stands before the built-in one
    try:
        fresh()
        check(press(HANDS) is True, "a file that is just being deleted is no stop")
        first = fresh()
        press(HANDS)
        first.press(*STOP)
        standing(HANDS._home)
        refusals[0] = 10**6
        check(press(HANDS) == "refused: key" and press(Hands(FakeWindows(), HANDS._board, HANDS._home)) == "refused: key",
              "one that is there and stays unreadable is one, for a new process too")
    finally:
        del hands.open

    first = fresh()
    press(HANDS)
    first.press(*STOP)
    standing(HANDS._home)
    time.sleep(0.05)
    away = HANDS._home + "-away"
    os.rename(HANDS._home, away)
    time.sleep(0.15)
    check(press(HANDS) == "refused: key", "a folder that cannot be reached (a network drive) allows nothing")
    os.rename(away, HANDS._home)
    allow(HANDS._home)
    time.sleep(0.15)
    check(press(HANDS) is True, "when it is back, the file decides again")

    first = fresh()
    press(HANDS)
    seen, read = [], HANDS._read

    def slowly(name):      # looks into the folder just before the file is written, and says so just after
        row = read(name)
        if name == "hands-stopped.json" and row is None and HANDS._stopped and not seen:
            seen.append(1)
            HANDS._restored.set()
            until = time.time() + 1
            while not HANDS._filed and time.time() < until:
                time.sleep(0.002)
        return row

    HANDS._restored.clear()
    first.press(*STOP)
    time.sleep(0.06)
    HANDS._read = slowly
    HANDS._look()
    check(seen and HANDS._stopped == "key", "a look that began before the file was written does not take it for allowed")


# ------------------------------------------------------------------------------------------ somebody has the file in use (real handles)
SECONDS = (0.05, 0.3, 1.0, 3.0)
SOON = 0.5      # the others stop within this, whatever the disk does (LIMIT is for one crew alone; here several are tried at the same time)
_crews = iter(range(10**6))


def crew(count, memory=True):
    """So many processes of this server, apart from HANDS, so that several crews can be tried at once: one folder, one keyboard, one board. Without `memory` each has a
    board of its own, as when one of them has more rights than the others."""
    home, keys = tempfile.mkdtemp(prefix="acc_smoke_crew_"), {}
    board = Board(f"Local\\RuyiHandsCrew.{os.getpid()}.{next(_crews)}")
    every = [Hands(FakeWindows(keyboard=keys), board if memory else Board(None), home) for _ in range(count)]
    for number, one in enumerate(every):
        one._me = os.getpid() + number
    return every, home


def at_once(work, rows):
    """Tries these side by side. What one of them raises is raised here."""
    out = [None] * len(rows)

    def one(i):
        try:
            out[i] = work(*rows[i])
        except Exception as e:  # noqa: BLE001
            out[i] = e
    threads = [threading.Thread(target=one, args=(i,)) for i in range(len(rows))]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    for row, got in zip(rows, out):
        if isinstance(got, Exception):
            raise RuntimeError(f"{row}: {got!r}") from got
    return out


def eventually(what, seconds):
    """Since when it is so, None when it does not become so."""
    began = time.perf_counter()
    while time.perf_counter() - began < seconds:
        if what():
            return time.perf_counter() - began
        time.sleep(0.002)
    return None


def left_over(home):
    return [name for name in os.listdir(home) if name.startswith("hands-stopped") and name != "hands-stopped.json"]


def rows_of(memory):
    """Every time with both ways of having a file, in crews of two and of three."""
    return [(2 + (i + j) % 2, memory, share, seconds) for i, seconds in enumerate(SECONDS) for j, share in enumerate((SHARED, ALONE))]


def test_held_while_it_is_written():
    def one(count, memory, share, seconds):
        every, home = crew(count, memory)
        for who in every:
            press(who)
        with scanner(home, share, seconds) as had:
            threads = [typing(who, 9) for who in every]
            time.sleep(0.3)
            t = every[0]._windows.press(*STOP)
            for thread, _ in threads:
                thread.join(6)
            late = [max(row[0] for row in who._windows.log) - t for who in every]
            stopped = all(out["end"] == "stopped: key" for _, out in threads)
            row = standing(home, seconds + 2)
            eventually(lambda: had, 1)
        time.sleep(seconds + 0.1)      # until then nobody can delete it either
        tidy = eventually(lambda: not left_over(home), 3) is not None
        allow(home)
        return late, stopped, bool(row) and row["why"] == "key", tidy, bool(had), eventually(lambda: all(press(who) is True for who in every), 2) is not None
    for memory in (True, False):
        print(f"a scanner takes every new file at once, for 50 ms to 3 s, readable or not; two and three processes {'with' if memory else 'without'} shared memory")
        got = at_once(one, rows_of(memory))
        check(all(row[4] for row in got), "it has had files of ours")
        check(all(row[1] for row in got) and max(row[0][0] for row in got) < SOON, f"where the key was pressed Ruyi stops at once ({max(row[0][0] for row in got) * 1000:.0f} ms at most)")
        check(max(max(row[0][1:]) for row in got) < (SOON if memory else 2 * SOON), f"and so do the others ({max(max(row[0][1:]) for row in got) * 1000:.0f} ms at most)")
        check(all(row[2] for row in got), "the stop stands in the file")
        check(all(row[3] for row in got), "nothing is left over in the folder")
        check(all(row[5] for row in got), "and all go on when it is allowed")


def test_held_takeover():
    def one(count, memory, share, seconds):
        every, home = crew(count, memory)
        for who in every:
            press(who)
        every[0]._took_over()
        first = standing(home)
        for who in every[1:]:
            press(who)
        hold(note(home), share, seconds)
        t = time.perf_counter()
        pressed = every[0]._windows.press(*STOP) is not None
        own = eventually(lambda: every[0]._stopped == "key", 2)
        others = eventually(lambda: all(who._stopped == "key" for who in every), 2) if memory else 0
        beside = None
        if seconds >= 1:      # the workbench hears of it while the file cannot be written
            beside = time.perf_counter() - t if standing(home, seconds, "key", beside=True) else None
        time.sleep(max(0, seconds - (time.perf_counter() - t)))
        after = eventually(lambda: (standing(home, 0.01) or {}).get("why") == "key", 3)
        tidy = eventually(lambda: not left_over(home), 3) is not None
        refused = all(press(who) == "refused: key" for who in every)
        allow(home)
        return bool(first) and first["why"] == "person" and pressed, own, others, beside if seconds >= 1 else 0, after, tidy, refused, all(press(who) is True for who in every)
    for memory in (True, False):
        print(f"the person took the mouse, and then presses the stop key while somebody has that file; two and three processes {'with' if memory else 'without'} shared memory")
        got = at_once(one, rows_of(memory))
        worst = lambda at: max((9 if row[at] is None else row[at]) for row in got)  # noqa: E731
        check(all(row[0] for row in got) and worst(1) < SOON and worst(2) < SOON, f"the key counts at once ({worst(1) * 1000:.0f} ms){f', in every process ({worst(2) * 1000:.0f} ms)' if memory else ''}")
        check(worst(3) < SOON, f"the workbench can read it beside the file meanwhile ({worst(3) * 1000:.0f} ms)")
        check(worst(4) < SOON, f"and in the file as soon as that is free, whatever it was held for ({worst(4) * 1000:.0f} ms later)")
        check(all(row[5] for row in got) and all(row[6] for row in got), "nothing is left over, and all of them say that it was the key")
        check(all(row[7] for row in got), "all go on when it is allowed")


def test_held_while_it_is_read():
    print("a stop stands in the file, and nobody can read it for a moment")
    def one(share, seconds):
        every, home = crew(2)
        press(every[0])
        every[0]._took_over()
        standing(home)
        hold(note(home), share, seconds)
        new = Hands(FakeWindows(), Board(None), home)
        at_first = press(new)
        time.sleep(seconds + 0.1)
        later = press(new)
        allow(home)
        goes_on = press(new)
        with new.call("key_down"):
            new.key(SHIFT, 0, 0)
        with open(note(home), "w", encoding="utf-8") as f:      # the next stop, and a key is down
            json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
        return share, seconds, at_first, later, goes_on, eventually(lambda: not new.holds() and not downs(new._windows.events()), 1)
    got = at_once(one, [(share, seconds) for share in (SHARED, ALONE) for seconds in SECONDS])
    check(all(row[2].startswith("refused") for row in got if row[2] is not True) and not any(row[2] is True for row in got), "a process that begins just then does nothing")
    check(all(row[3] == "refused: person" for row in got), "and says what it was as soon as it can be read")
    check(all(row[4] is True for row in got), "allowed again, it goes on")
    check(all(row[5] is not None for row in got), "and at the next stop it lets go of what it holds")

    every, home = crew(1)
    press(every[0])
    with scanner(home, ALONE, 1.0):
        thread, out = typing(every[0], 5)
        time.sleep(0.2)
        with open(note(home) + ".part", "w", encoding="utf-8") as f:
            json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
        while True:
            try:
                os.replace(note(home) + ".part", note(home))
                break
            except OSError:
                time.sleep(0.01)
        thread.join(4)
        check(out["end"].startswith("stopped") and every[0]._guessed, "the workbench writes a stop that cannot be read yet: Ruyi stops")
        check(every[0]._windows.press(*STOP) is not None and eventually(lambda: every[0]._took, 1) is not None, "the stop key still works then")
    check(eventually(lambda: (standing(home, 0.01) or {}).get("why") == "key", 3) is not None, "and gets into the file")


def test_nobody_loses_a_stop():
    print("what stands in the file is taken away by nobody but the person")
    home = tempfile.mkdtemp(prefix="acc_smoke_keep_")
    with open(note(home), "w", encoding="utf-8") as f:
        f.write("the stop of another process")
    hands.open = lambda path, mode="r", *args, **kwargs: (_ for _ in ()).throw(PermissionError(13, "in use")) if "x" in mode else open(path, mode, *args, **kwargs)
    try:
        made = Hands._make(note(home), "mine")
    finally:
        del hands.open
    check(made is False and os.path.exists(note(home)), "a file that could not be made, because another process is writing one just then, is left alone")

    created = Hands._created
    first = fresh()
    press(HANDS)
    first.press(*STOP)
    standing(HANDS._home)
    newer = Hands(FakeWindows(), Board(None), HANDS._home)
    Hands._created = staticmethod(lambda pid: None)
    try:
        check(press(newer) == "refused: key" and os.path.exists(note(HANDS._home)), "Windows does not say when its writer began: the stop holds")
    finally:
        Hands._created = staticmethod(created)
    with open(note(HANDS._home), encoding="utf-8") as f:
        row = json.load(f)
    with open(note(HANDS._home), "w", encoding="utf-8") as f:
        json.dump({**row, "created": None}, f)
    check(press(Hands(FakeWindows(), Board(None), HANDS._home)) == "refused: key", "nor does one end whose writer did not know it himself")
    allow(HANDS._home)


def test_allowed_does_not_come_back():
    print("the workbench knew of the key from the file beside, and the person allows it before it stands in the file itself")
    first, second, home = two_processes()
    press(HANDS)
    press(second)
    HANDS._took_over()
    standing(home)
    press(second)
    handle = take(note(home), ALONE)
    first.press(*STOP)
    row = standing(home, 1, "key", beside=True)
    right = refusing_disk(10**6)
    release(handle)
    with open(os.path.join(home, "hands.json"), "w", encoding="utf-8") as f:
        json.dump({"allowed": row["at"]}, f)
    allow(home)
    right()
    time.sleep(0.6)
    check(not os.path.exists(note(home)) and press(HANDS) is True, "it does not come back by a late writer, and Ruyi goes on")

    first, second, home = two_processes()
    press(HANDS)
    press(second)
    first.press(*STOP)
    standing(home)
    second._took_over()      # a takeover that comes too late, or was held up on its way to the disk
    try:
        second._put("person", None)
    except OSError:
        pass      # a file is there: the next look finds that it says more
    check((standing(home) or {}).get("why") == "key", "a takeover never stands in the place of the key")
    allow(home)


def test_half_a_file():
    print("the disk is full in the middle of the writing")
    home = tempfile.mkdtemp(prefix="acc_smoke_half_")

    class Full:
        def __init__(self, f): self.f = f  # noqa: E704
        def __enter__(self): return self  # noqa: E704
        def __exit__(self, *_): self.f.close()  # noqa: E704
        def write(self, text):
            self.f.write(text[:5])
            raise OSError(28, "no space left")

    for why in ("person", "key"):
        who = Hands(FakeWindows(), Board(None), home)
        hands.open = lambda path, mode="r", *args, **kwargs: open(path, mode, *args, **kwargs) if mode == "r" else Full(open(path, mode, *args, **kwargs))
        try:
            who.let_go(why)
            try:
                who._put(why, None)
            except OSError:
                pass
            made = Hands._make(note(home), '{"why": "key"}')
        finally:
            del hands.open
        check(not made and not os.path.exists(note(home)), f"{why}: no half file is left, which nobody could read and nobody would take away")


def test_disk_hangs():
    print("the disk hangs: a reading of the file does not come back")
    first = fresh()
    HANDS.key(SHIFT, 0, 0)
    gate = threading.Event()
    hands.open = lambda path, *args, **kwargs: (gate.wait(5), open(path, *args, **kwargs))[1]
    stat, os.stat = os.stat, lambda *args, **kwargs: (gate.wait(5), stat(*args, **kwargs))[1]
    try:
        HANDS._acting += 1      # a tool is at work
        time.sleep(0.4)
        t = first.press(*STOP)
        took = eventually(lambda: HANDS._stopped == "key" and not downs(first.events()), 3)
        check(took is not None and took < SOON, f"the key is heard all the same, and Shift is let go ({(took or 9) * 1000:.0f} ms)")
    finally:
        HANDS._acting -= 1
        gate.set()
        os.stat = stat
        del hands.open
    check((standing(HANDS._home, 3) or {}).get("why") == "key", "and the stop is written when the disk answers again")
    allow(HANDS._home)

    first, second, home = two_processes()
    press(HANDS)
    with second.call("key_down"):
        second.key(SHIFT, 0, 0)
    gate.clear()
    exists, os.path.exists = os.path.exists, lambda path: (gate.wait(5), exists(path))[1]
    HANDS.board.file(HANDS.folder, HANDS.board.stops + 1)      # it stands in the file before the other one has looked
    try:
        first.press(*STOP)
        took = eventually(lambda: second._stopped == "key" and not downs(second._windows.events()), 3)
        check(took is not None and took < SOON, f"another process that only holds Shift lets go too ({(took or 9) * 1000:.0f} ms)")
    finally:
        gate.set()
        os.path.exists = exists
    HANDS.board.file(HANDS.folder, 0)
    HANDS._filed = False
    HANDS._write_down()
    standing(home, 3)
    allow(home)


def test_label_while_the_others_do_not_know():
    print("nothing can be written, and the other processes share no memory with us: what the label says")
    said = lambda who: [text for text in who._windows.labels if text]  # noqa: E731
    for memory in (False, True):
        every, home = crew(1, memory)
        press(every[0])
        right = refusing_disk(10**6, full=True)
        try:
            every[0]._windows.press(*STOP)
            time.sleep(3.2)
            check((said(every[0])[-1] == "如意在这里停手了，正在通知另外几个如意" and every[0]._windows.labels[-1] is not None) if not memory else
                  "如意在这里停手了，正在通知另外几个如意" not in said(every[0]), "that they are being told, as long as it lasts" if not memory else "with shared memory they have stopped, and nothing is said about them")
        finally:
            right()
        check(standing(home, 2) is not None and eventually(lambda: said(every[0])[-1] == "如意停手了，不会再动鼠标和键盘", 2) is not None, "then the stop is written, and the label says that Ruyi has stopped")


def test_settings_in_use():
    print("somebody has hands.json when the hands go on for the first time")
    def one(share, seconds):
        home, fake = tempfile.mkdtemp(prefix="acc_smoke_first_"), FakeWindows()
        with open(os.path.join(home, "hands.json"), "w", encoding="utf-8") as f:
            json.dump({"stop_key": "pause", "pause_on_person": True}, f)
        hold(os.path.join(home, "hands.json"), share, seconds)
        who, out = Hands(fake, Board(None), home), None
        try:
            with who.call("press_key"):
                who.key(0x41, 0, 0)
                who.key(0x41, 0, 2)
            out = who._key, who._pause
        except hands.NotYours as e:
            out = e.said["held_back"]
        sent = len(fake.log)
        time.sleep(seconds + 0.1)
        again = press(who)
        hold(os.path.join(home, "hands.json"), share, 0.5)      # later what it said holds
        return share, seconds, out, sent, again, who.settings()["key"], press(who)
    got = at_once(one, [(share, seconds) for share in (SHARED, ALONE) for seconds in SECONDS])
    short = [row for row in got if row[0] == SHARED or row[1] < hands.RULES_S / 2]
    check(all(row[2] == ("pause", True) for row in short), f"it is waited for, and the key that the person chose works {[row[2] for row in short]}")
    check(all(row[2] == "settings" and row[3] == 0 for row in got if row[0] == ALONE and row[1] > hands.RULES_S * 2), "held for long: nothing is sent, and the answer says why")
    check(all(row[4] is True for row in got), "and the next step goes on when it is free")
    check(all(row[5] == "pause" and row[6] is True for row in got), "once it was read, nobody has to wait for it any more")


CHILD = r"""
import json, sys, threading, time
sys.path.insert(0, sys.argv[1])
import stop_key_fakes as fakes
from stop_key_fakes import Board, FakeWindows, Hands, STOP, hands
home, board = sys.argv[2], sys.argv[3]
who = Hands(FakeWindows(), Board(board or None), home)
say = lambda **row: print(json.dumps(row), flush=True)
def typing():
    try:
        with who.call("type_text"):
            while True:
                who.key(0x41, 0, 0); who.key(0x41, 0, 2); who.sleep(0.01)
    except hands.Stopped as e:
        say(stopped=e.why, last=hands.ticks())
    while fakes.press(who) is not True:
        time.sleep(0.05)
    say(goes_on=True)
worker = threading.Thread(target=typing); worker.start(); time.sleep(0.3); say(ready=True)
for line in sys.stdin:
    if line.strip() == "stop":
        say(pressed=hands.ticks() if who._windows.press(*STOP) else None)
worker.join()
"""


def test_real_processes():
    for count, memory in ((2, True), (3, True), (3, False)):
        print(f"{count} real processes {'with' if memory else 'without'} shared memory, and a scanner that keeps every new file for a second")
        home = tempfile.mkdtemp(prefix="acc_smoke_real_")
        name = f"Local\\RuyiHandsReal.{os.getpid()}.{next(_crews)}" if memory else ""
        every = [subprocess.Popen([sys.executable, "-X", "utf8", "-c", CHILD, os.path.dirname(os.path.abspath(__file__)), home, name], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=subprocess.DEVNULL, text=True, encoding="utf-8") for _ in range(count)]
        said = [{} for _ in every]
        readers = [threading.Thread(target=lambda one=one, row=row: [row.update(json.loads(line)) for line in one.stdout], daemon=True) for one, row in zip(every, said)]
        for reader in readers:
            reader.start()
        try:
            check(eventually(lambda: all("ready" in row for row in said), 60) is not None, "they type")
            with scanner(home, ALONE, 1.0) as had:
                every[0].stdin.write("stop\n")
                every[0].stdin.flush()
                done = eventually(lambda: all("stopped" in row for row in said), 5)
                took = [(row["last"] - said[0]["pressed"]) * 1000 for row in said] if done is not None else None
                check(took and max(took) < 1000 * (SOON if memory else 2 * SOON), f"all have stopped {[round(ms) for ms in took or []]} ms after the press")
                check((standing(home, 3) or {}).get("why") == "key" and eventually(lambda: had, 3) is not None, "and it stands in the file, which the scanner had")
            allow(home)
            check(eventually(lambda: all("goes_on" in row for row in said), 5) is not None, "allowed again, all go on")
        finally:
            for one in every:
                one.kill()
                one.wait()


def test_no_shared_memory():
    print("two processes that cannot share memory: the file carries the stop")
    keys, home = {}, tempfile.mkdtemp(prefix="acc_smoke_apart_")
    first = fresh(FakeWindows(keyboard=keys), home)
    second = Hands(FakeWindows(keyboard=keys), Board(None), home)
    press(HANDS)
    thread, out = typing(second, 1.5)
    time.sleep(0.2)
    first.press(*STOP)
    thread.join(3)
    check(out["end"] == "stopped: key" and press(second) == "refused: key", "the other one stops as well")
    allow(home)
    check(press(second) is True and press(HANDS) is True, "and goes on when it is allowed")


if __name__ == "__main__":
    run(test_two_processes, test_said_between_two_looks, test_said_while_a_key_stays_down, test_allowed_again_for_the_others, test_allowed_again_at_once, test_another_folder, test_file_in_use, test_full_disk,
        test_taker_dies, test_first_action_before_the_file, test_paste_elsewhere, test_pressed_again, test_clock, test_reading_the_file, test_no_shared_memory,
        test_held_while_it_is_written, test_held_takeover, test_held_while_it_is_read, test_nobody_loses_a_stop, test_allowed_does_not_come_back, test_half_a_file, test_disk_hangs, test_label_while_the_others_do_not_know, test_settings_in_use, test_real_processes)
