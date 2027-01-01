"""The stop key when several processes of this server run at once (the workbench has one, each Claude Code thread its own), and the file by
which a stop is known and allowed again. The processes are objects in this one, with replaced Windows functions (stop_key_fakes.py).

Run: python -X utf8 tests/smoke_stop_key_together.py [test_…]
"""

import json
import os
import tempfile
import threading
import time

from stop_key_fakes import LIMIT, SHIFT, STOP, Board, FakeWindows, HANDS, Hands, check, downs, fresh, hands, press, run, two_processes
from ai_computer_control.tools import keyboard, uia


def note(home):
    return os.path.join(home, "hands-stopped.json")


def standing(home, seconds=1.0):
    """The stop in the file of this folder, as soon as it is there; None when it does not come."""
    until = time.time() + seconds
    while time.time() < until:
        try:
            with open(note(home), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            time.sleep(0.005)
    return None


def allow(home):
    """What the button of the page does."""
    until = time.time() + 1
    while os.path.exists(note(home)) and time.time() < until:
        try:
            os.remove(note(home))
        except OSError:
            time.sleep(0.005)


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


def test_allowed_again_at_once():
    print("the person clicks right after the key")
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


def refusing_disk(times):
    """os.replace fails so many times: the file is in use, or the disk is full. Returns what puts it right."""
    real, left = os.replace, [times]

    def replace(a, b):
        if left[0] > 0:
            left[0] -= 1
            raise PermissionError(13, "in use")
        return real(a, b)

    os.replace = replace
    return lambda: (left.__setitem__(0, 0), setattr(os, "replace", real))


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
    right = refusing_disk(10**6)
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
        test_taker_dies, test_first_action_before_the_file, test_paste_elsewhere, test_pressed_again, test_clock, test_reading_the_file, test_no_shared_memory)
