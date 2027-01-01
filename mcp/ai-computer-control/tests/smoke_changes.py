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
            # The program's own code did its work and failed afterwards. These come back from a WPF program then (tried with a real one):
            # InvalidOperationException, NotImplementedException, NotSupportedException.
            for number in (-2146233079, -2147467263, -2146233067):
                pc.count = 0
                pc.save.press = lambda number=number: (pc.saved(), breaks_off(number)())
                out, _ = timed("invoke", name="Save")
                check(out["ok"] is False and pc.count == 1 and len(clicked) == 1 and "look before" in out["error"] and "mouse_click" not in str(out),
                      f"{number:#x}, the work was done before the program failed: no click after it, and no advice to click")
            ticks = pc.agree.pressed
            pc.agree.press = lambda: (pc.tick(), breaks_off(-2146233079)())
            out, _ = timed("toggle", name="I agree")
            check(pc.agree.pressed == ticks + 1 and pc.agree.ticked == 1 and "mouse_click" not in str(out) and out.get("state") == "on" and "look before" in out["error"],
                  f"a box that is ticked before the program fails: the answer has its state, and does not advise a click that would undo it ({out.get('error', '')[:50]})")
        finally:
            uia._click_center = click


def mouse_on(pc, moving=0.0, arrives=True):
    """The real way of a click with the mouse, up to the events, which stay in this process. Returns (the clicks, what puts everything back)."""
    from ai_computer_control.utils import pointer
    clicks, sends, went = [], HANDS.windows.mouse, pointer.go

    def mouse(flags, *rest):
        sends(flags, *rest)
        if flags & 0x0004:
            clicks.append(HANDS.windows.at)
            pc.clicked()
    HANDS.windows.mouse = mouse
    pointer.go = lambda x, y, **_: (time.sleep(moving), {"actual_x": x if arrives else 0, "actual_y": y, "reached": arrives})[1]
    pc.desk.at = pc.window
    return clicks, lambda: setattr(pointer, "go", went)


def test_clicks():
    print("a control that can only be clicked with the mouse")
    for delay in (0.0, 0.02, 0.05):
        fresh()
        with Program() as pc:
            pc.root.kids.append(Control(pc, "Image", "Map"))
            pc.clicked = lambda delay=delay: pc.later(delay, lambda: pc.others.update({pc.desk.add("Overwrite?", cls="#32770", owner=pc.window): "Overwrite?"}))
            clicks, back = mouse_on(pc)
            try:
                out, _ = timed("invoke", name="Map")
            finally:
                back()
        check(out["ok"] and len(clicks) == 1 and [w["title"] for w in out.get("opened", [])] == ["Overwrite?"] and "mouse_click" not in str(out.get("hint")),
              f"it opens a dialog after {delay} s, before the pause after the click is over: that is told, and no second click is advised ({out.get('error', 'ok')[:70]})")
    fresh()
    with Program() as pc:
        pc.root.kids.append(Control(pc, "Image", "Map"))
        clicks, back = mouse_on(pc, moving=0.3, arrives=False)
        pc.later(0.05, lambda: pc.others.update({pc.desk.add("New message", owner=pc.window): "New message"}))
        try:
            out, _ = timed("invoke", name="Map")
        finally:
            back()
    check(out["ok"] is False and not clicks and "nothing was clicked" in out["error"], "a window that comes by itself while the pointer is still on its way does not pass for the effect of a click that was never made")
    for what, more in (("a dialog that holds the window", {"cls": "#32770"}), ("a dialog that does not", {})):
        fresh()
        with Program() as pc:
            pc.root.kids.append(Control(pc, "Image", "Map"))
            pc.clicked = lambda: None
            clicks, back = mouse_on(pc)
            pc.desk.at = pc.desk.add("Find", owner=pc.window, **more)
            pc.desk.rows[pc.window]["enabled"] = "cls" not in more
            try:
                out, _ = timed("invoke", name="Map")
            finally:
                back()
        check(out["ok"] is False and not clicks and "nothing was clicked" in out["error"], f"{what} lies over it: it would get the click, so there is none")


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


class Speed(Control):
    """Another number at each look, also shortly before the act."""

    @property
    def Name(self):  # noqa: N802
        self.pressed += 1
        return f"{self.pressed} MB/s"
    name = property(lambda self: self.Name, lambda self, value: None)


def test_clock():
    print("a window with a clock")
    for what, drawn, painted in (("plain", False, False), ("draws itself", True, False), ("a clock in the status line, which the program reports", False, True)):
        fresh()
        with Program(0.4, drawn) as pc:
            pc.clock(painted=painted)
            out, took = timed("invoke", name="Save")
            check(out.get("changed") is True and pc.status.name == "saved 1" and 0.4 < took < 0.85 and out.get("what") == ["saved 1 (was: not saved)"],
                  f"{what}: the clock is not taken for the effect, which comes after 0.4 s ({took:.2f} s, {out.get('what')})")
            out, took = timed("invoke", name="Idle")
            check(out.get("changed") is False and took > 1.4 and "by itself" in out.get("advice", "") and out.get("what", [""])[0].startswith("12:00:"),
                  f"{what}: a button without effect: only the clock went on, and that is said ({took:.2f} s, {out.get('what')})")
    fresh()
    with Program(0.4, True) as pc:
        pc.root.kids.append(Speed(pc, "Text"))
        out, took = timed("invoke", name="Save")
        check(out.get("changed") is True and pc.status.name == "saved 1" and took > 0.4 and out["what"] == ["saved 1 (was: not saved)"], f"a number that was changing before the act ({took:.2f} s, {out.get('what')})")
    for drawn in (False, True):
        fresh()
        with Program(0, drawn) as pc:      # it begins to count when it is pressed
            def begin(n=0):
                pc.status.name = f"recording 0:{n:02}"
                pc.later(0.02, lambda: n < 40 and begin(n + 1))
            pc.save.press = begin
            out, took = timed("invoke", name="Save")
            check(out.get("changed") is True and out.get("what", [""])[0].startswith("recording") and took < 0.8, f"a clock that the press has started is an effect ({took:.2f} s, {out.get('what')})")
    fresh()
    with Program(0) as pc:
        pc.status.name = "at 9:15"
        pc.save.press = lambda: setattr(pc.status, "name", "at 9:30")
        out, took = timed("invoke", name="Save")
        check(out.get("changed") is True and took < 0.3, "a time that jumps is a change")
    same = lambda was, now: changes.by_itself((was, "", None, True), (now, "", None, True))
    check(all((same("at 12:59:59", "at 13:00:01"), same("0:07.31", "0:07.95"), same("01:23 / 04:56", "01:24 / 04:56"), same("-3:21", "-3:20")))
          and not any((same("9:15", "9:30"), same("Total 1:20", "Sum 1:21"), same("saved 1", "saved 2"), same("", "9:15"), same("3 to 1", "3 to 2"))), "what is a clock, and what is not")
    fresh()
    with Program(0) as pc:
        class Flash(Control):      # other words for just one look
            left = 0

            @property
            def name(self):
                self.left -= 1
                return "saving" if self.left == 0 else "not saved"

            @name.setter
            def name(self, _):
                pass
        flash = Flash(pc, "Text")
        pc.root.kids.append(flash)
        pc.save.press = lambda: setattr(flash, "left", 1)
        out, took = timed("invoke", name="Save")
        check(out.get("changed") is True and "advice" not in out and took < 0.5, f"something that came and went again was seen, too ({took:.2f} s, {out.get('what')})")


def test_what():
    print("the answer says what changed")
    fresh()
    with Program() as pc:
        def page():
            secret = Control(pc, "Edit", "Password", value="hunter2")
            secret.secret = True
            pc.root.kids[:] = [Control(pc, "Text", "Step 2"), secret, Control(pc, "Button", "Back"), Control(pc, "Button", "Next"), pc.agree]
            pc.agree.enabled = False
        pc.save.press = page
        out, _ = timed("invoke", name="Save")
    check(out["changed"] and len(out["what"]) == 4 and "more" in out["what"][3] and len(str(out["what"])) < 200 and "hunter2" not in str(out), f"another page: three of them, and how many more {out.get('what')}")
    fresh()
    with Program() as pc:
        pc.idle.press = lambda: setattr(pc.save, "enabled", False)
        out, _ = timed("invoke", name="Idle")
    check(out["what"] == ["Save: cannot be used now"], f"a button that is switched off {out.get('what')}")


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
    with Program() as pc:      # the same with a box, and with a field that is checked while it is filled
        closed = threading.Event()

        def hold():
            pc.others[pc.desk.add("Really?", cls="#32770")] = "Really?"
            closed.wait(20)
        pc.agree.press = lambda: (pc.tick(), hold())
        out, took = timed("toggle", name="I agree")
        check(out["ok"] and took < 1 and out.get("state") == "on" and out.get("opened"), f"a box that asks back: nobody waits for the answer ({took:.2f} s)")
        write = pc.write
        pc.write = lambda field, text: (write(field, text), hold())
        pc.field.GetValuePattern = lambda: type("P", (), {"Value": property(lambda _: pc.field.value), "SetValue": lambda _, text, waitTime=0.5: pc.write(pc.field, text)})()
        out, took = timed("set_value", name="Name", control_type="Edit", text="Ada")
        check(out["ok"] and out.get("confirmed") is True and took < 1 and out.get("opened"), f"a field that asks back, too ({took:.2f} s)")
        closed.set()
    fresh()
    with Program() as pc:
        pc.save.press = lambda: pc.desk.gone(pc.window)
        out, took = timed("invoke", name="Save")
    check(out["ok"] and out.get("closed") is True and took < 0.4, "the window is closed by it")
    fresh()
    with Program() as pc:      # on a busy computer it is out of sight for some hundredths before it is gone, and nothing else happens in that time
        pc.save.press = lambda: (setattr(pc, "hidden", True), pc.later(0.3, lambda: pc.desk.gone(pc.window)))
        out, took = timed("invoke", name="Save")
    check(out["ok"] and out.get("closed") is True and took < 0.3, f"a window that is only hidden yet is closed for the person, too ({took:.2f} s, {out.get('closed')})")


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


def test_words_beside():
    print("the words beside a field have its name, too")
    fresh()
    with Program() as pc:
        label = Control(pc, "Text", "Name")
        written = []
        label.GetLegacyIAccessiblePattern = lambda: type("L", (), {"SetValue": lambda _, text, waitTime=0: written.append(text)})()
        pc.root.kids.insert(0, label)
        out, _ = timed("set_value", name="Name", text="Ada")
        check(out["ok"] and pc.field.value == "Ada" and not written, f"the field is filled ({out.get('error', 'ok')[:60]})")
        pc.root.kids.remove(pc.field)
        out, _ = timed("set_value", name="Name", text="Ada")
        check(out["ok"] is False and "no field" in out["error"] and not written and not HANDS.windows.log, f"only the words are there: nothing is written or typed ({out['error'][:60]}, {written})")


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
    fake = fresh()
    HANDS.begin()
    with Program() as pc:
        late, other_way = no_way(pc.field), lambda: uia.ui_invoke("set_value", name="Name", control_type="Edit", text="Ada")
        thread = threading.Thread(target=lambda: done.update(out=other_way(), at=time.perf_counter()))
        thread.start()
        time.sleep(0.3)
        at = fake.press(*STOP)
        thread.join(3)
        time.sleep(0.9)
        check(done["out"].get("stopped_by_person") is True and done["at"] - at < 0.3 and not late, f"while the first way to fill a field hangs: the next one is not tried any more ({len(late)} written after it)")


def no_way(field):
    """A field whose first way to be filled hangs for a moment and then fails. Returns when the second way was used."""
    written = []

    def slow(_, text, waitTime=0):  # noqa: N803
        time.sleep(0.8)
        raise RuntimeError("busy")
    field.GetValuePattern = lambda: type("V", (), {"Value": "", "SetValue": slow})()
    field.GetLegacyIAccessiblePattern = lambda: type("L", (), {"Value": "", "SetValue": lambda _, text, waitTime=0: written.append(time.perf_counter())})()
    return written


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
    run(test_slow_programs, test_nothing_happens, test_never_twice, test_clicks, test_restless, test_clock, test_what, test_dialogs, test_values, test_words_beside, test_stop_key, test_ears)
