"""An act on a control comes back as soon as something has changed (utils/changes.py), with an invented program: no window is opened, nothing on the
desktop is read.

The library behind these tools waited half a second after each act: too long for a quick program, and too short for a slow one. When a program
answered after 0.8 seconds the next look came too early in seven of eight cases.

Run: python -X utf8 tests/smoke_changes.py [test_…]
"""

import sys
import threading
import time

from stop_key_fakes import HANDS, STOP, check, fresh, run
from front_fakes import front, plug
from program_fakes import Control, Program, changes
from ai_computer_control.tools import uia


def timed(what, **how):
    t = time.perf_counter()
    out = uia.ui_invoke(what, **how)
    return out, time.perf_counter() - t


def test_slow_programs():
    print("a program that answers late")
    for drawn in (False, True):
        for delay in (0, 0.2, 0.45, 0.8, 1.2):
            fresh()
            with Program(delay, drawn) as pc:
                out, took = timed("invoke", name="Save")
                there = pc.status.Name
            check(out["ok"] and there == "saved 1" and out.get("changed") is True and pc.save.pressed == 1,
                  f"{'draws itself' if drawn else 'plain'}, after {delay} s: the next look sees it ({there}, came back after {took:.2f} s)")
            check(took < delay + 0.45, f"and it came back right then ({(took - delay) * 1000:.0f} ms later)")
            check(pc.save.waits == [0], "without the fixed wait of the library")


def test_nothing_happens():
    print("a control that does nothing")
    for drawn in (False, True):
        fresh()
        with Program(0, drawn) as pc:
            out, took = timed("invoke", name="Idle")
        check(out["ok"] and out.get("changed") is False and "Look before you do it again" in out.get("advice", ""), "the answer says that no change was seen")
        check(pc.idle.pressed == 1 and 1.4 < took < 2.0, f"it was pressed once, and the wait has an end ({took:.2f} s)")
    fresh()
    with Program(0, True) as pc:      # nothing is reported and no words change: one line more in a list
        pc.idle.press = lambda: pc.root.kids.append(Control(pc, "ListItem", "Item 1"))
        out, _ = timed("invoke", name="Idle")
    check(out.get("changed") is True and "advice" not in out, "a new line in a program that draws itself is found before that is said")
    fresh()
    with Program() as pc:
        pc.idle.press = lambda: setattr(pc.save, "enabled", False)
        out, took = timed("invoke", name="Idle")
    check(out.get("changed") is True and took < 0.3, "a button that cannot be used any more is a change")


def test_never_twice():
    print("never a second press")
    fresh()
    with Program() as pc:
        clicked = []
        click, uia._click_center = uia._click_center, lambda *a: (clicked.append(1), {"ok": True})[1]

        def breaks_off(number):
            error = OSError("the call was broken off")
            error.hresult = number

            def press():
                raise error
            return press
        try:
            pc.save.press = breaks_off(-2146233083)      # the call took too long; it may well have been done
            out, _ = timed("invoke", name="Save")
            check(out["ok"] is False and "look before" in out["error"] and pc.save.pressed == 1 and not clicked, "a press that breaks off is not followed by a click")
            pc.save.press = breaks_off(-2147220988)      # not supported
            out, _ = timed("invoke", name="Save")
            check(out["ok"] and out["method"] == "mouse_click_fallback" and len(clicked) == 1, "a control that cannot be pressed that way is clicked, as before")
            pc.save.press = breaks_off(-2147220992)      # not enabled
            out, _ = timed("invoke", name="Save")
            check(out["ok"] is False and "Nothing was done" in out["error"] and len(clicked) == 1, "one that is switched off is not")
        finally:
            uia._click_center = click


def test_restless():
    print("a window that never rests")
    fresh()
    with Program() as pc:
        clock = Control(pc, "Text", "0")
        pc.root.kids.append(clock)
        end = time.perf_counter() + 5

        def tick():
            clock.name = str(time.perf_counter())
            if time.perf_counter() < end:
                pc.later(0.01, tick)
        tick()
        out, took = timed("invoke", name="Save")
    check(out["ok"] and took < 0.9, f"it is not waited for ({took:.2f} s)")


def test_dialogs():
    print("the act opens a dialog")
    fresh()
    with Program() as pc:
        closed = threading.Event()

        def ask():      # many programs come back only when the dialog has been answered
            box = pc.desk.add("Really?", cls="#32770")
            pc.others[box] = "Really?"
            closed.wait(20)
        pc.save.press = ask
        out, took = timed("invoke", name="Save")
        closed.set()
    check(out["ok"] and took < 1 and [row["title"] for row in out.get("opened", [])] == ["Really?"], f"a dialog that holds the call: the answer comes at once and names it ({took:.2f} s, it was a timeout)")
    fresh()
    with Program() as pc:
        pc.save.press = lambda: pc.desk.gone(pc.window)
        out, took = timed("invoke", name="Save")
    check(out["ok"] and out.get("closed") is True and took < 0.4, "the window is closed by it")


def test_values():
    print("what a control says about itself")
    fresh()
    with Program(0.8) as pc:
        out, took = timed("toggle", name="I agree")
        check(out["ok"] and out.get("changed") is True and out.get("state") == "on" and 0.8 < took < 1.1, f"a tick that comes late ({took:.2f} s)")
        out, took = timed("toggle", name="I agree")
        check(out.get("state") == "off", "and off again")
    fresh()
    with Program() as pc:
        pc.agree.press = None
        out, took = timed("toggle", name="I agree")
        check(out["ok"] and out.get("changed") is False and "advice" in out, "a tick that does not come is not claimed")
        out, took = timed("set_value", name="Name", control_type="Edit", text="Ada")
        check(out["ok"] and out.get("confirmed") is True and took < 0.45 and pc.field.waits == [0], f"a field that is filled is not waited for ({took * 1000:.0f} ms)")
        pc.field.GetValuePattern = lambda: type("P", (), {"Value": "", "SetValue": lambda _, text, waitTime=0.5: pc.later(0.6, lambda: setattr(pc, "written", text))})()
        out, took = timed("set_value", name="Name", control_type="Edit", text="Ada")
        check(out["ok"] is False and out.get("error") == "set_value not confirmed" and took < 1.4, "one that does not take the text is a failure, as before")


def test_stop_key():
    print("the stop key")
    fake = fresh()
    HANDS.begin()
    with Program(5) as pc:
        done = {}
        thread = threading.Thread(target=lambda: done.update(out=uia.ui_invoke("invoke", name="Save"), at=time.perf_counter()))
        thread.start()
        time.sleep(0.4)
        at = fake.press(*STOP)
        thread.join(3)
        check(at and done["out"].get("stopped_by_person") is True and done["at"] - at < 0.3, f"while it waits for the change ({(done.get('at', 9e9) - at) * 1000:.0f} ms)")
    fake = fresh()
    HANDS.begin()
    with Program() as pc:
        walk = uia._find_controls
        uia._find_controls = lambda *a, **k: (time.sleep(0.5), walk(*a, **k))[1]
        try:
            thread = threading.Thread(target=lambda: done.update(out=uia.ui_invoke("invoke", name="Save")))
            thread.start()
            time.sleep(0.2)
            fake.press(*STOP)
            thread.join(3)
        finally:
            uia._find_controls = walk
        check(done["out"].get("stopped_by_person") is True and pc.save.pressed == 0, "while it looks for the control: it is not pressed any more")


def test_ears():
    print("what Windows reports, asked with this process itself")
    if sys.platform != "win32" or not changes:
        return
    import os
    import win32api
    import win32gui
    kind = win32gui.WNDCLASS()
    kind.lpszClassName, kind.lpfnWndProc, kind.hInstance = "RuyiEarsTest", {}, win32api.GetModuleHandle(None)
    win32gui.RegisterClass(kind)
    window = win32gui.CreateWindow("RuyiEarsTest", "one", 0x00CF0000, 0, 0, 10, 10, 0, 0, kind.hInstance, None)      # never shown
    real, front.WINDOWS = changes.Windows(), front.Windows()
    try:
        with changes.Ears(os.getpid()) as ears:
            t = time.perf_counter()
            win32gui.SetWindowText(window, "two")
            rows = ears.wait(1)
            check((changes._NAME, window, 0) in rows and time.perf_counter() - t < 0.5, f"a new title is heard ({(time.perf_counter() - t) * 1000:.1f} ms)")
        before = real.frames(window)
        win32gui.EnableWindow(window, False)
        check(before == {window: (False, True, "two")} and real.frames(window) == {window: (False, False, "two")}, "and read without asking the window")
        check(window not in real.tops(window, os.getpid()), "a window that is not shown is none that has opened")
    finally:
        win32gui.DestroyWindow(window)
        plug()
    check(real.frames(window) == {}, "one that is gone has nothing")


if __name__ == "__main__":
    run(test_slow_programs, test_nothing_happens, test_never_twice, test_restless, test_dialogs, test_values, test_stop_key, test_ears)
