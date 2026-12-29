"""What is done goes to the control and the window that were meant, or nothing is done; and nothing is done after the answer. With an invented program
and invented windows: no window is opened, no event leaves this process. (What a dialog gets of a text that is being typed: smoke_front.py.)

Run: python -X utf8 tests/smoke_right_target.py [test_…]
"""

import asyncio
import threading
import time
import types
from unittest.mock import patch

from stop_key_fakes import CTRL, HANDS, STOP, FakeWindows, check, fresh, run
from front_fakes import POPUP, front, plug
from program_fakes import Control, Program
from smoke_changes import mouse_on, timed
from smoke_ui_step import step
from ai_computer_control.tools import act_and_verify, batch, keyboard, mouse, ocr, uia
from ai_computer_control.utils import pointer
from ai_computer_control.utils.hands import Stopped


class Limits:
    """Shorter limits, so that a window that does not answer costs no ten seconds."""

    def __init__(self, act=0.3, read=2.0):
        self.new = act, read

    def __enter__(self):
        self.old = uia._ACTION_TIMEOUT_S, uia._READ_TIMEOUT_S
        uia._ACTION_TIMEOUT_S, uia._READ_TIMEOUT_S = self.new

    def __exit__(self, *_):
        uia._ACTION_TIMEOUT_S, uia._READ_TIMEOUT_S = self.old


def error(number, words="no"):
    out = OSError(words)
    out.hresult = number
    return out


def raises(what):
    raise what


def keys(fake):
    """What was typed, in letters."""
    return "".join(chr(row[2]) if not row[1] else {0x11: "^"}.get(row[1], chr(row[1]).lower()) for row in fake.events() if row[0] == "key" and not row[3] & 2)


def pressed(fake):
    """How often a mouse button went down."""
    return sum(1 for row in fake.events() if row[0] == "mouse" and row[1] & 0x2A)


def only_keys(field):
    """A field that can only be filled with the keyboard."""
    field.GetValuePattern = field.GetLegacyIAccessiblePattern = lambda: None


# ------------------------------------------------------------------------------------------ the field
def test_right_field():
    print("a field that takes its text only from the keyboard")
    if not uia._IMPORT_ERROR == "":
        print("  (uiautomation not installed)")
        return
    for what, name in (("ui_step", "step"), ("ui_invoke", "invoke")):
        def fill(pc, text="new", field="City"):
            return step(pc, field, action="set_value", text=text) if name == "step" else timed("set_value", name=field, control_type="Edit", text=text)[0]

        def form(drawn=True):
            pc = Program(0, drawn)
            city = Control(pc, "Edit", "City", "202")
            pc.root.kids.insert(1, city)
            only_keys(city), only_keys(pc.field)
            pc.desk.at = pc.window
            return pc, city
        for drawn in (True, False):
            fake = fresh()
            pc, city = form(drawn)
            with pc:
                pc.field.SetFocus()
                city.SetFocus = lambda: False      # the program leaves the keyboard where it is
                out = fill(pc)
            check(out["ok"] is False and not fake.log and "keyboard" in out.get("error", ""), f"{what}, {'drawn' if drawn else 'plain'}: the keyboard stays in the field before it: nothing is typed {keys(fake)!r} ({out.get('error', 'ok')[:60]})")
            fake = fresh()
            pc, city = form(drawn)
            with pc:
                out = fill(pc)
            check(out["ok"] and keys(fake) == "^anew", f"{what}, {'drawn' if drawn else 'plain'}: it takes the keyboard: it is filled {keys(fake)!r} ({out.get('error', 'ok')[:60]})")

        fake = fresh()
        pc, city = form()
        with pc:
            real = fake.key

            def wander(vk, scan, flags):      # after two letters the program goes on to the next field by itself
                real(vk, scan, flags)
                if keys(fake).endswith("ne") and flags & 2:
                    pc.field.SetFocus()
            fake.key = wander
            out = fill(pc, "news")
        check(out["ok"] is False and keys(fake) == "^ane" and "part" in out.get("error", ""), f"{what}: the keyboard goes to another field in the middle: the rest does not go there {keys(fake)!r} ({out.get('error', 'ok')[:60]})")

        fake = fresh()
        pc, city = form()
        with pc:
            pc.root.NativeWindowHandle = 0
            out = fill(pc)
        check(out["ok"] is False and not fake.log, f"{what}: nobody knows in which window it stands: nothing is typed {keys(fake)!r} ({out.get('error', 'ok')[:60]})")

        fake = fresh()
        pc, city = form()
        with pc:
            uia.focused = lambda: raises(error(-2147467259))
            out = fill(pc)
        check(out["ok"] is False and not fake.log, f"{what}: nobody says where the keyboard is: nothing is typed {keys(fake)!r}")
    for drawn in (True, False):
        for kind, inner, good in (("DataItem", "Edit", False), ("DataItem", "Button", False), ("ComboBox", "Edit", True), ("ComboBox", "Button", False)):
            fake = fresh()
            with Program(0, drawn) as pc:
                pc.desk.at = pc.window
                part = Control(pc, inner, "Remove")
                box = Control(pc, kind, "Order 7", children=[part])
                pc.root.kids.append(box)
                only_keys(box)
                box.SetFocus = part.SetFocus      # noqa: B023 — what stands in it takes the keyboard
                pc.desk.typed_into = lambda handle, inside=False: handle == pc.desk.keyboard or inside and pc.desk.keyboard == part.handle and part.kind == "Edit"  # noqa: B023
                out = step(pc, "Order 7", action="set_value", text="new")
            check(out["ok"] is good and keys(fake) == ("^anew" if good else ""), f"{kind}, {'drawn' if drawn else 'plain'}: the keyboard is in its {inner}: {'filled' if good else 'nothing is typed'} {keys(fake)!r} ({out.get('error', 'ok')[:50]})")
    fake = fresh()
    with Program(0, True) as pc:      # nothing else has this name
        pc.desk.at = pc.window
        only_keys(pc.save), pc.field.SetFocus()
        pc.save.SetFocus = lambda: True
        out = step(pc, "Save", control_type="Button", action="set_value", text="new")
        check(out["ok"] is False and not fake.log and "Button" in out.get("error", ""), f"a button is no field: nothing is typed {keys(fake)!r} ({out.get('error', 'ok')[:60]})")
        written = []
        pc.save.GetLegacyIAccessiblePattern = lambda: types.SimpleNamespace(SetValue=lambda text, waitTime=0: written.append(text))
        out, _ = timed("set_value", name="Save", control_type="Button", text="new")
        check(out["ok"] is False and not written and not fake.log, "nor are its words written over")


def test_dispatch():
    print("last check before input")
    fake, desk = fresh(), plug()
    desk.rows[desk.word]["title"] = str(desk.mail)
    out = keyboard.press_key("enter", window=desk.mail)
    check(not out["ok"] and not fake.log, "a numeric handle cannot match another window's title")

    if uia._IMPORT_ERROR:      # the keys of a field go through that package
        print("  (uiautomation not installed)")
    else:
        fake = fresh()
        with Program(0, True) as pc:
            pc.desk.at = pc.window
            only_keys(pc.field)
            out = step(pc, "Name", action="set_value", text="{Enter}")
            check(out["ok"] and keys(fake) == "^a{Enter}", f"literal braces in a field {keys(fake)!r}")
            fake.log.clear()
            def focused():
                if keys(fake) == "^":
                    pc.desk.at = pc.desk.mail
                return pc.field
            uia.focused = focused
            out = step(pc, "Name", action="set_value", text="Ada")
            check(not out["ok"] and keys(fake) == "^" and not HANDS.holds(), "a window came during the focus check, before Ctrl+A")

    fake, desk = fresh(), plug()
    move = fake.move
    fake.move = lambda x, y: move(x + 100 if fake.log else x, y)
    out = mouse.mouse_click(10, 10)
    check(not out["ok"] and not pressed(fake), "the pointer moved again before button down")

    fake, desk = fresh(), plug()
    with front.row():
        front.expect(lambda: desk.mail)
        out = asyncio.run(batch._run_batch([{"tool": "key_down", "args": {"key": "enter"}}], "stop", 0))
        check(not out["success"] and not fake.log, "key_down cannot forget the target of a fill")

    fake = fresh()
    send = fake.key
    fake.key = lambda vk, *args: False if vk == 0x41 else send(vk, *args)
    out = asyncio.run(batch.batch_actions([{"tool": "type_text", "args": {"text": "abc"}}, {"tool": "press_key", "args": {"key": "enter"}}], on_error="continue"))
    check(not out["success"] and not keys(fake), "a rejected letter stops the batch before Enter")

    for tool in ("ui_step", "ui_invoke"):
        fake = fresh()
        with Program() as pc:
            args = {"action": "set_value", "name": "Missing", "text": "Ada"}
            steps = [{"tool": tool, "args": args}, {"tool": "press_key", "args": {"key": "enter"}}]
            out = asyncio.run(batch.batch_actions(steps, on_error="continue"))
            check(not out["success"] and not fake.log, f"{tool}: Enter does not go to another window after a failed fill")
            pc.desk.at = pc.window
            pc.save.GetInvokePattern = lambda: (pc.desk.rows[pc.window].update(enabled=False), Control.GetInvokePattern(pc.save))[1]
            out = step(pc, "Save") if tool == "ui_step" else timed("invoke", name="Save")[0]
            check(not out["ok"] and not pc.save.pressed, f"{tool}: the window is now disabled")

    fake = fresh()
    with Program() as pc:
        pc.status.name = "Saved a"
        pc.save.press = lambda: setattr(pc.status, "name", "Saved b")
        out = step(pc, "Save", expect="Saved")
        check(not out["seen"], "the requested word stayed in the same label")

    fake = fresh()
    entered, leave = threading.Event(), threading.Event()
    thread = threading.Thread(target=lambda: uia._run_bounded(lambda: (entered.set(), leave.wait(2)), 1))
    thread.start()
    entered.wait(2)
    HANDS.key(CTRL, 0, 0)
    leave.set()
    thread.join(2)
    check(("key", CTRL) in HANDS.holds(), "a concurrent read does not release another call's Ctrl")
    HANDS.key(CTRL, 0, 2)


def test_rejected_mouse():
    enter = {"tool": "press_key", "args": {"key": "enter"}}
    click = {"x": 10, "y": 10}
    with patch.object(act_and_verify, "_grab", return_value=None), patch.object(act_and_verify, "_shots_dir", return_value=None), \
            patch.object(act_and_verify, "_save_shots", return_value={}):
        for tool, args in (("mouse_click", click), ("mouse_drag", {"start_x": 10, "start_y": 10, "end_x": 20, "end_y": 20}),
                           ("act_and_verify", {"action": {"type": "click", **click}})):
            fake = fresh()
            plug()
            fake.mouse = lambda *_: False
            out = asyncio.run(batch.batch_actions([{"tool": tool, "args": args}, enter], on_error="continue", delay_ms=0))
            result = out["results"][0]["result"]
            check("did not take" in str(result) and result.get("input_rejected") is True and len(out["results"]) == 1 and not keys(fake),
                  f"{tool}: rejected mouse input stops the batch before Enter ({result}, keys={keys(fake)!r})")


def test_batch_refusals():
    enter = {"tool": "press_key", "args": {"key": "enter"}}

    positions = [10, 50]

    async def read(**_):
        return {"success": True, "words": [{"text": "Edit", "left": x, "top": 0, "width": 30, "height": 12} for x in positions]}

    with patch.object(ocr, "_AVAILABLE", True), patch.object(ocr, "ocr_screen", read):
        for run_steps in (batch.batch_actions, batch.macro_run):
            fake = fresh()
            plug()
            ocr._listed.clear()
            args = {"text": "Edit", "nth": 1}
            steps = [{"tool": "ocr_click", "args": args}, enter]
            out = asyncio.run(run_steps(steps, on_error="continue", delay_ms=0))
            refusal = out["results"][0]["result"]
            check(not refusal["ok"] and refusal.get("clicked") is False and refusal.get("count") == 2
                  and len(out["results"]) == 1 and not fake.log, "no Enter after a refused OCR number")
            fake.log.clear()
            args["return_candidates"] = True
            out = asyncio.run(run_steps(steps, on_error="continue", delay_ms=0))
            check(out["success"] and keys(fake) == "\r", "listing OCR candidates allows the next step")
        positions.clear()
        fake.log.clear()
        out = asyncio.run(batch.batch_actions(steps))
        check(out["success"] and keys(fake) == "\r", "an empty candidate lookup is still just a search")
        fake.log.clear()
        args.pop("return_candidates")
        out = asyncio.run(batch.batch_actions(steps, on_error="continue"))
        check(not out["success"] and not fake.log, "no Enter when all numbered targets disappeared")
    for tool in ("ui_step", "ui_invoke"):
        fake = fresh()
        with Program() as pc:
            pc.desk.at = pc.window
            steps = [{"tool": tool, "args": {"name": "Idle", "nth": 0}}, enter]
            out = asyncio.run(batch.batch_actions(steps, on_error="continue"))
            check(out["results"][0]["result"].get("candidates") and len(out["results"]) == 1 and not fake.log,
                  f"{tool}: no Enter after a refused control number")
    fake = fresh()
    plug()
    send = fake.key
    fake.key = lambda vk, *args: False if vk == 0x41 else send(vk, *args)
    with patch.object(act_and_verify, "_grab", return_value=None), patch.object(act_and_verify, "_foreground_rect", return_value=None), \
            patch.object(act_and_verify, "_shots_dir", return_value=None), patch.object(act_and_verify, "_save_shots", return_value={}):
        steps = [{"tool": "act_and_verify", "args": {"action": {"type": "type", "text": "abc"}}}, enter]
        out = asyncio.run(batch.batch_actions(steps, on_error="continue"))
        check(out["results"][0]["result"]["action_result"].get("characters") == 0 and len(out["results"]) == 1
              and not keys(fake), "a rejected letter during verified typing stops the batch before Enter")


def test_field_changes():
    print("a field that is used for something else while it is asked how it is filled")
    for way in ("first", "second", "keyboard"):
        fake = fresh()
        with Program(0, True) as pc:
            pc.desk.at = pc.window
            field, written = pc.field, []
            other = lambda value=None: (setattr(field, "name", "Recipient"), value)[1]  # noqa: B023,E731
            pattern = lambda: types.SimpleNamespace(Value="", SetValue=lambda text, waitTime=0: written.append(text))  # noqa: B023,E731
            field.GetValuePattern = (lambda: other(pattern())) if way == "first" else lambda: None
            field.GetLegacyIAccessiblePattern = (lambda: other(pattern())) if way == "second" else lambda: None
            if way == "keyboard":
                field.SetFocus = lambda: (Control.SetFocus(field), other(True))[1]  # noqa: B023
            out = step(pc, "Name", action="set_value", text="secret")
        check(way != "keyboard" or "nothing was typed" in out["error"], f"the {way} way: the answer does not say that nothing was done, as the keyboard is there now")
        check(out["ok"] is False and not written and not fake.log and "Recipient" in out.get("error", ""), f"the {way} way: nothing is written into the field of another name {written} {keys(fake)!r} ({out.get('error', 'ok')[:60]})")


def test_once():
    print("a field that takes the text and reports an error")
    for what, takes in (("it holds the text", True), ("it does not", False)):
        fresh()
        with Program(0, True) as pc:
            tried = []

            def first(text, waitTime=0):
                tried.append("first")
                pc.field.value = text if takes else pc.field.value
                raise error(-2146233079, "the program's own check failed")
            pc.field.GetValuePattern = lambda: type("V", (), {"Value": property(lambda _: pc.field.value), "SetValue": lambda _, *a, **k: first(*a, **k)})()
            pc.field.GetLegacyIAccessiblePattern = lambda: types.SimpleNamespace(Value="", SetValue=lambda text, waitTime=0: tried.append("second"))
            out = step(pc, "Name", action="set_value", text="Ada")
        check(tried == ["first"], f"{what}: it is written once {tried}")
        check(out["ok"] is takes and (takes or "Look before" in out.get("error", "") and "mouse_click" not in str(out)), f"{what}: and the answer says so ({str(out.get('error', out.get('note')))[:90]})")
    fresh()
    with Program(0, True) as pc:
        tried = []
        pc.field.GetValuePattern = lambda: types.SimpleNamespace(SetValue=lambda text, waitTime=0: raises(error(-2147220988)))      # "not supported"
        pc.field.GetLegacyIAccessiblePattern = lambda: types.SimpleNamespace(Value="Ada", SetValue=lambda text, waitTime=0: tried.append("second"))
        check(step(pc, "Name", action="set_value", text="Ada")["ok"] and tried == ["second"], "one that does not know this way: the next one is tried")
    fresh()
    with Program(0, True) as pc:
        pc.field.IsPassword = True
        out, _ = timed("set_value", name="Name", control_type="Edit", text="Ada")
        check(out["ok"] and "password" in out.get("note", ""), f"a password: the answer says that it is not read back ({out.get('note')})")


# ------------------------------------------------------------------------------------------ afterwards
def test_watch_timeout():
    fresh()
    for begun, returned in ((False, False), (True, False), (True, True)):
        look = uia.Look()

        def expired(begun=begun, returned=returned, look=look):
            if begun:
                HANDS.act()
            look.watch.returned = returned  # the worker can finish between checking trouble and reading its completion event
            raise uia.Late
        result, error = uia._act_and_look(expired, "Save", look)
        check(result is None and error == {"error": uia._timeout_note("Save") if begun else uia._SILENT},
              f"a deadline in the watched action reports a timeout (begun={begun}, returned={returned})")
    for problem in (Stopped(), RuntimeError("failed")):
        try:
            uia._act_and_look(lambda problem=problem: raises(problem), "Save", uia.Look())
        except (Stopped, RuntimeError) as caught:
            check(caught is problem, "the original stop or error reaches the caller")
        else:
            check(False, "the watch lost a stop or error")


def test_nothing_afterwards():
    print("a window that does not answer in time, and wakes up later")
    asks = {"ui_step": lambda pc, name, action, **k: step(pc, name, action=action, **k), "ui_invoke": lambda pc, name, action, **k: timed(action, name=name, **k)[0]}
    for tool, ask in asks.items():
        fresh()
        with Program(0, True) as pc, Limits():
            done = []
            pc.field.GetValuePattern = lambda: (time.sleep(1), types.SimpleNamespace(Value="", SetValue=lambda text, waitTime=0: done.append(text)))[1]
            out = ask(pc, "Name", "set_value", text="Ada")
            time.sleep(1.2)
        check(out["ok"] is False and not done and "nothing was done" in out.get("error", ""), f"{tool}: the field says too late how it is filled: nothing is written after the answer {done} ({out.get('error', 'ok')[:60]})")
        fake = fresh()
        with Program(0, True) as pc, Limits():
            pc.desk.at = pc.window
            only_keys(pc.field)
            pc.field.SetFocus = lambda: (time.sleep(1), Control.SetFocus(pc.field))[1]
            out = ask(pc, "Name", "set_value", text="Ada")
            time.sleep(1.4)
        check(out["ok"] is False and not fake.log, f"{tool}: it takes the keyboard too late: nothing is typed after the answer {keys(fake)!r}")
        fake = fresh()
        HANDS.begin()
        with Program(0, True) as pc:
            done, got = [], {}
            pc.field.GetValuePattern = lambda: (time.sleep(1), types.SimpleNamespace(Value="", SetValue=lambda text, waitTime=0: done.append(text)))[1]
            thread = threading.Thread(target=lambda: got.update(out=ask(pc, "Name", "set_value", text="Ada")))
            thread.start()
            time.sleep(0.4)
            fake.press(*STOP)
            thread.join(3)
            HANDS._stopped = None      # the person allows it again at once
            time.sleep(1.2)
        check(got["out"].get("stopped_by_person") is True and not done, f"{tool}: the person has stopped it, and allowed it again: it is not made up for {done}")
        fresh()
        with Program(0, True) as pc, Limits():      # the first look at the window takes too long
            real, slow = pc.status.BuildUpdatedCache, threading.Event()
            pc.status.BuildUpdatedCache = lambda request: (slow.is_set() and time.sleep(1.2), real(request))[1]
            pattern = pc.save.GetPattern
            pc.save.GetPattern = lambda number: (slow.set(), pattern(number))[1]
            press = pc.save.GetInvokePattern
            pc.save.GetInvokePattern = lambda: (slow.set(), press())[1]
            out = ask(pc, "Save", "invoke")
            time.sleep(1.5)
        check(out["ok"] is False and pc.save.pressed == 0 and "nothing was done" in out.get("error", ""), f"{tool}: it is not pressed after the answer ({pc.save.pressed}, {out.get('error', 'ok')[:60]})")
    fresh()
    with Program() as pc:      # the first way is held by a dialog; when it has been answered, it fails
        closed, second = threading.Event(), []

        def hold(text, waitTime=0):
            pc.others[pc.desk.add("Really?", cls="#32770", owner=pc.window)] = "Really?"
            closed.wait(5)
            raise error(-2147220988)
        pc.field.GetValuePattern = lambda: types.SimpleNamespace(Value="", SetValue=hold)
        pc.field.GetLegacyIAccessiblePattern = lambda: types.SimpleNamespace(Value="", SetValue=lambda text, waitTime=0: second.append(text))
        step(pc, "Name", action="set_value", text="Ada")
        closed.set()
        time.sleep(0.3)
        check(not second, f"a dialog holds the call: when it is answered, no other way is tried any more {second}")
    fresh()
    with HANDS.call("ui_step"):
        late = uia.contextvars.copy_context()
    n = len(HANDS.windows.log)
    try:
        late.run(HANDS.key, 0x41, 0, 0)
    except BaseException:  # noqa: BLE001
        pass
    check(len(HANDS.windows.log) == n, "no key goes out for a call that has answered")
    fake, gate = fresh(), threading.Event()

    def first_look(vk):      # a worker that hangs in the question whether the keyboard is still in its field, and is refused when nobody waits any more
        gate.wait(5)
        raise RuntimeError("another field")

    def typing():
        with HANDS.aimed(first_look):
            HANDS.key(0x41, 0, 0)
    check(uia._run_bounded(typing, 0.2) is uia._TIMEOUT_SENTINEL, "a worker is given up while it looks where the keyboard is")
    HANDS.key(CTRL, 0, 0)
    gate.set()
    time.sleep(0.3)
    check([row[1:4] for row in fake.events()] == [(CTRL, 0, 0)] and HANDS.holds(), f"when it ends it does not release the key of a later call {fake.events()}")
    HANDS.key(CTRL, 0, 2)
    fake = fresh()
    with Limits():
        out = uia._run_bounded(lambda: (HANDS.key(0x10, 0, 0), time.sleep(1)), 0.2)
    check(out is uia._TIMEOUT_SENTINEL and [row[3] for row in fake.events()] == [0, 2] and not HANDS.holds(), "what a part that was given up holds down is released")


# ------------------------------------------------------------------------------------------ the control
def test_same_control():
    print("a control that becomes another one before it is pressed")
    def between(pc, control, what):
        """Something happens while the control is asked what it can do."""
        real, press = control.GetPattern, control.GetInvokePattern
        control.GetPattern = lambda number: (what(), setattr(control, "GetPattern", real), real(number))[2]
        control.GetInvokePattern = lambda: (what(), press())[1]
    line = lambda pc, words, name="", **k: Control(pc, "ListItem", name, children=[Control(pc, "Text", words), Control(pc, "Button", "Delete", **k)])  # noqa: E731
    for tool in ("ui_step", "ui_invoke"):
        ask = lambda pc, name: step(pc, name) if tool == "ui_step" else timed("invoke", name=name)[0]  # noqa: B023,E731
        fresh()
        with Program(0, True) as pc:
            between(pc, pc.save, lambda: setattr(pc.save, "handle", 880))
            out = ask(pc, "Save")
        check(not out["ok"] and not pc.save.pressed, f"{tool}: another control with the same label")
        fresh()
        with Program(0, True) as pc:
            one, two = line(pc, "invoice.pdf"), line(pc, "notes.txt")
            pc.root.kids += [one, two]
            two.kids.pop()
            button = one.kids[1]
            between(pc, button, lambda: two.kids.append(one.kids.pop()))
            out = ask(pc, "Delete")
        check(not out["ok"] and not button.pressed, f"{tool}: the same button moved to a different row")
        fresh()
        with Program(0, True) as pc:
            one = line(pc, "PDF", "invoice.pdf")
            pc.root.kids.append(one)
            between(pc, one.kids[1], lambda: setattr(one, "name", "notes.pdf"))
            out = ask(pc, "Delete")
        check(not out["ok"] and not one.kids[1].pressed, f"{tool}: the row changed but its first label stayed the same")
        for drawn in (True, False):
            fresh()
            with Program(0, drawn) as pc:
                between(pc, pc.save, lambda: setattr(pc.save, "name", "Delete all"))
                out = ask(pc, "Save")
            check(out["ok"] is False and pc.save.pressed == 0 and "Delete all" in out.get("error", ""), f"{tool}: 'Save' is called 'Delete all' now: not pressed ({pc.save.pressed}, {out.get('error', 'ok')[:70]})")
        fresh()
        with Program(0, True) as pc:
            pc.save.name = "Book 9:00"
            between(pc, pc.save, lambda: setattr(pc.save, "name", "Book 9:01"))
            out = ask(pc, "Book 9:00")
        check(out["ok"] is False and pc.save.pressed == 0, f"{tool}: a time in the name of a button is no clock ({pc.save.pressed})")
        for what, name in (("the lines have no name", ""), ("all have the same", "App.Item"), ("each has its own", None)):
            fresh()
            with Program(0, True) as pc:
                one = line(pc, "invoice.pdf", "invoice.pdf" if name is None else name)
                pc.root.kids += [one, Control(pc, "ListItem", "notes.txt" if name is None else name, children=[Control(pc, "Text", "notes.txt")])]

                def next_one():      # the same controls show another file
                    one.kids[0].name = "contract.pdf"
                    one.name = "contract.pdf" if name is None else name  # noqa: B023
                between(pc, one.kids[1], next_one)
                out = ask(pc, "Delete")
            check(out["ok"] is False and one.kids[1].pressed == 0 and "invoice.pdf" in out.get("error", ""), f"{tool}: the line of the button shows another file ({what}): not pressed ({one.kids[1].pressed}, {out.get('error', 'ok')[:70]})")
        fresh()
        with Program(0, True) as pc:
            one = line(pc, "film.mkv", "film.mkv 45 %")
            pc.root.kids.append(one)
            between(pc, one.kids[1], lambda: setattr(one, "name", "film.mkv 46 %"))
            out = ask(pc, "Delete")
        check(out["ok"] and one.kids[1].pressed == 1, f"{tool}: a line that counts up is still the same ({out.get('error', 'ok')[:70]})")
        for what, words, good in (("counts up", ("film.mkv 46 %", "film.mkv"), True), ("shows another file", ("song.mp3 1 %", "song.mp3"), False)):
            fresh()
            with Program(0, True) as pc:
                one = line(pc, "film.mkv", "film.mkv 45 %")
                one.GetInvokePattern = lambda one=one: one._pattern(Invoke=lambda waitTime=0: one._act(None, waitTime))  # noqa: B023
                pc.root.kids.append(one)
                between(pc, one, lambda: (setattr(one, "name", words[0]), setattr(one.kids[0], "name", words[1])))  # noqa: B023
                out = ask(pc, "film.mkv")
            check(bool(one.pressed) is good, f"{tool}: the line itself {what} ({one.pressed}, {out.get('error', 'ok')[:70]})")
        fresh()
        with Program(0, True) as pc:
            between(pc, pc.save, lambda: setattr(pc.save, "enabled", False))
            out = ask(pc, "Save")
        check(out["ok"] is False and pc.save.pressed == 0 and "switched off" in out.get("error", ""), f"{tool}: it has been switched off meanwhile ({out.get('error', 'ok')[:70]})")
        fresh()
        with Program(0, True) as pc:
            between(pc, pc.save, lambda: pc.root.kids.remove(pc.save))
            out = ask(pc, "Save")
        check(out["ok"] is False and pc.save.pressed == 0 and "not there" in out.get("error", ""), f"{tool}: it has gone ({out.get('error', 'ok')[:70]})")
        fresh()
        with Program(0, True) as pc:
            between(pc, pc.save, lambda: setattr(pc.save, "BuildUpdatedCache", lambda _: raises(error(-2147467259))))
            out = ask(pc, "Save")
        check(out["ok"] is False and pc.save.pressed == 0 and "does not say" in out.get("error", ""), f"{tool}: it does not say any more what it is ({out.get('error', 'ok')[:70]})")
    fresh()
    with Program(0, True) as pc:
        between(pc, pc.save, lambda: pc.desk.rows[pc.window].update(enabled=False))
        out = step(pc, "Save")
        check(out["ok"] is False and pc.save.pressed == 0 and "a dialog holds" in out.get("error", ""), f"a dialog has come that holds the window ({out.get('error', 'ok')[:70]})")
    fresh()
    with Program(0, True) as pc:      # a program that says little about its controls
        pc.root.kids[:] = [Control(pc, "Custom", "", press=pc.saved), pc.status]
        pc.root.kids[0].GetPattern = lambda number: pc.root.kids[0]._pattern(Invoke=lambda waitTime=0: pc.root.kids[0]._act(pc.saved, waitTime)) if number == 10000 else None
        out = step(pc, control_type="Custom")
        check(out["ok"] and pc.count == 1, f"one without a name and without a number is pressed as before ({out.get('error', 'ok')[:70]})")


def test_same_row():
    for tool in ("ui_step", "ui_invoke"):
        for ids in ("distinct", "missing", "duplicate"):
            fresh()
            with Program(0, True) as pc:
                buttons = [Control(pc, "Button", "Delete", press=pc.saved) for _ in range(2)]
                if ids == "missing":
                    for button in buttons:
                        button.GetRuntimeId = lambda: None
                elif ids == "duplicate":
                    buttons[1].GetRuntimeId = buttons[0].GetRuntimeId
                item = Control(pc, "ListItem", "report.txt", children=buttons)
                pc.root.kids.append(item)

                def choose(tool=tool, pc=pc):
                    return step(pc, "Delete", nth=0) if tool == "ui_step" else timed("invoke", name="Delete", nth=0)[0]

                check(len(choose()["candidates"]) == 2, f"{tool}: two buttons in one named row")
                item.kids.reverse()
                check(not choose()["ok"] and not pc.count, f"{tool}: reversed buttons invalidate the number ({ids} IDs)")
                out = choose()
                check(out["ok"] == (ids == "distinct") and buttons[1].pressed == int(ids == "distinct"),
                      f"{tool}: a stable number needs a distinct runtime ID within the row ({ids} IDs)")


def test_numbered_fields():
    fresh()
    with Program(0, True) as pc:
        first, second = [Control(pc, "Edit", "City", value=value) for value in ("Paris", "Rome")]
        pc.root.kids[:] = [first, second]
        edit = dict(action="set_value", text="Oslo")
        listed = step(pc, "City", **edit)
        check("Paris" in listed["candidates"][0] and "Rome" in listed["candidates"][1], "field choices show their values")
        first.value, second.value = second.value, first.value
        out = step(pc, "City", nth=0, **edit)
        check(not out["ok"] and "Rome" in out["candidates"][0] and "Paris" in out["candidates"][1] and not first.pressed,
              f"swapped field values require a new choice ({out})")
        check(step(pc, "City", nth=1, **edit)["ok"] and second.value == "Oslo", "the new number works")
        step(pc, "City", **edit)
        pattern = first.GetValuePattern()
        first.GetValuePattern = lambda: (setattr(first, "value", "Bern"), pattern)[1]
        out = step(pc, "City", nth=0, **edit)
        check(not out["ok"] and first.value == "Bern" and not first.pressed, "a value changed after the list was checked")
    with Program() as pc:
        pc.field.value, pc.field.secret = "hidden", True
        pc.root.kids.append(Control(pc, "Edit", "Name", value="visible"))
        listed = step(pc, "Name", action="focus")
        pc.field.value = "changed"
        check("hidden" not in str(listed) and step(pc, "Name", action="focus", nth=1)["ok"], "password contents do not enter the choice")


def test_numbers():
    print("a number counts in the list of the last answer")
    fresh()
    with Program(0, True) as pc:
        pc.idle.GetRuntimeId = lambda: None
        timed("invoke", name="Idle", nth=0)
        out, _ = timed("invoke", name="Idle", nth=0)
        check(not out["ok"] and not pc.idle.pressed, "a missing runtime ID cannot confirm a number")
    def files(pc, *names):
        got = []
        pc.root.kids[:] = [Control(pc, "ListItem", name, children=[Control(pc, "Text", name), Control(pc, "Button", "Delete", press=lambda name=name: got.append(name))]) for name in names]
        return got
    for drawn in (True, False):
        fresh()
        with Program(0, drawn) as pc:
            got = files(pc, "a.txt", "b.txt", "c.txt")
            out = step(pc, "Delete")
            check(out["candidates"][1] == "1: Button Delete (in: b.txt)", f"the list says in which line each one stands {out['candidates']}")
            pc.root.kids.pop(0)
            out = step(pc, "Delete", nth=1)
            check(out["ok"] is False and not got and "last answer" in out.get("error", "") and out["candidates"][0].endswith("(in: b.txt)"), f"a line is gone: number 1 would be another file now {got} ({out.get('error', 'ok')[:70]})")
            out = step(pc, "Delete", nth=0)
            check(out["ok"] and got == ["b.txt"], f"the number from the new list is good {got}")
    fresh()
    with Program(0, True) as pc:
        got = files(pc, "a.txt", "b.txt", "c.txt")
        step(pc, "Delete")
        pc.root.kids.reverse()
        out = step(pc, "Delete", nth=0)
        check(out["ok"] is False and not got, f"the list was sorted the other way {got}")
        for kid, name in zip(pc.root.kids, ("x.txt", "y.txt", "z.txt")):      # the same controls, filled anew
            kid.name = kid.kids[0].name = name
        out = step(pc, "Delete", nth=0)
        check(out["ok"] is False and not got, f"the same controls show other files {got}")
    fresh()
    with Program(0, True) as pc:
        twins = [Control(pc, "Button", "Delete", press=pc.saved) for _ in range(3)]
        pc.root.kids += twins
        out = step(pc, "Delete", nth=1)
        check(out["ok"] is False and len(out["candidates"]) == 3 and "none before" in out.get("error", "") and pc.count == 0, f"a number without a list: the list comes, and nothing is pressed ({out.get('error', 'ok')[:70]})")
        check(step(pc, "Delete", nth=1)["ok"] and twins[1].pressed == 1, "then it is good")
        check(step(pc, "Delete", nth=1)["ok"] and twins[1].pressed == 2, "also a second time, while the list is the same")
        twins[0].enabled = False
        out = step(pc, "Delete", nth=1)
        check(out["ok"] is False and twins[2].pressed == 0, "one of them cannot be used any more, and the numbers move up")
    fresh()
    with Program(0, True) as pc:
        got = files(pc, "a.txt", "b.txt", "c.txt")
        out, _ = timed("focus", name="Delete")
        check(len(out["candidates"]) == 3, "ui_invoke lists them, too")
        pc.root.kids.pop(0)
        out, _ = timed("invoke", name="Delete", nth=1)
        check(out["ok"] is False and not got and "last answer" in out.get("error", "") and len(out["candidates"]) == 2, f"and does not take a number from an old list {got} ({out.get('error', 'ok')[:70]})")
        out, _ = timed("invoke", name="Delete", nth=1)
        check(out["ok"] and got == ["c.txt"], f"one from the new list it does {got}")
        timed("focus", name="Delete")
        for kid in pc.root.kids:      # all lines have the same name, only their words tell them apart
            kid.name = "App.Item"
        timed("focus", name="Delete")
        pc.root.kids.reverse()
        out, _ = timed("invoke", name="Delete", nth=0)
        check(out["ok"] is False and got == ["c.txt"], f"sorted the other way, and all lines have the same name {got}")
    for tool in ("ui_step", "ui_invoke"):
        ask = lambda pc, nth=None: step(pc, "Delete", nth=nth) if tool == "ui_step" else timed("invoke", name="Delete", nth=nth)[0]  # noqa: B023,E731
        for what, texts, after in (("the only line", ["invoice.pdf"], ["contract.pdf"]), ("the same first words in two lines", ["File", "File"], None)):
            fresh()
            with Program(0, True) as pc:
                files(pc, *texts)
                for kid in pc.root.kids:
                    kid.name = "App.Item"
                ask(pc, 7), [setattr(kid.kids[1], "pressed", 0) for kid in pc.root.kids]
                if after:      # the same controls, another file
                    for kid, name in zip(pc.root.kids, after):
                        kid.kids[0].name = name
                else:      # others in their place
                    files(pc, *texts)
                    for kid in pc.root.kids:
                        kid.name = "App.Item"
                out = ask(pc, 0)
                check(out["ok"] is False and not any(kid.kids[1].pressed for kid in pc.root.kids), f"{tool}: {what}: another file has the number now ({out.get('error', 'ok')[:60]})")
        fresh()
        with Program(0, True) as pc:
            pc.root.kids += [Control(pc, "Button", "Delete", press=pc.saved) for _ in range(6)]
            out = ask(pc)
            check(len(out["candidates"]) == 6, f"{tool}: all numbers that can be used are listed ({len(out['candidates'])})")
    fresh()
    with Program(0, True) as pc:
        draft = Control(pc, "Button", "Delete draft", press=pc.saved)
        pc.root.kids.append(draft)
        timed("focus", name="Delete", nth=0)
        node, reads = uia._node, []

        def between_two_reads(control, **how):
            row = node(control, **how)
            if control is draft:
                reads.append(1)
                draft.name = "Delete all"
            return row
        uia._node = between_two_reads
        try:
            out, _ = timed("invoke", name="Delete", nth=0)
        finally:
            uia._node = node
        check(out["ok"] is False and draft.pressed == 0, f"ui_invoke: it gets another name right after it was compared with the list ({draft.pressed}, {out.get('error', 'ok')[:60]})")
        pc.root.kids.append(Control(pc, "Button", "Delete two"))
        only_keys(pc.field)
        out, _ = timed("set_value", name="Delete", text="x")
        check(out["ok"] is False and "acted on" not in str(out), f"an act that was refused is not called done {out.get('note')}")
    for tool in ("ui_step", "ui_invoke"):
        fresh()
        with Program(0, True) as pc:
            ask = lambda nth: step(pc, "Idle", nth=nth) if tool == "ui_step" else timed("invoke", name="Idle", nth=nth)[0]  # noqa: B023,E731
            out = ask(0)
            check(out["ok"] is False and pc.idle.pressed == 0 and len(out["candidates"]) == 1, f"{tool}: number 0 without a list, and there is only one: it could be the last one of a list in another window ({out.get('error', 'ok')[:60]})")
            check(ask(0)["ok"] and pc.idle.pressed == 1, f"{tool}: from the list that came it is good")


# ------------------------------------------------------------------------------------------ the mouse
def test_under_the_pointer():
    print("what lies under the pointer when it has arrived")
    def click(prepare, kind="Image", tool="ui_step"):
        fresh()
        with Program() as pc:
            target = Control(pc, kind, "Map")
            target.GetPattern = target.GetInvokePattern = lambda *_: None
            pc.root.kids.append(target)
            pc.clicked = lambda: None
            clicks, back = mouse_on(pc)
            moved, went = pointer.go, prepare(pc, target)
            pointer.go = lambda x, y, **k: (went and went(), moved(x, y, **k))[1]
            try:
                return step(pc, "Map") if tool == "ui_step" else timed("click", name="Map")[0], clicks
            finally:
                pointer.go = moved
                back()
    for tool in ("ui_step", "ui_invoke"):
        out, clicks = click(lambda pc, target: None, tool=tool)
        check(out["ok"] and len(clicks) == 1, f"{tool}: nothing is in the way ({out.get('error', 'ok')[:60]})")
        out, clicks = click(lambda pc, target: lambda: setattr(pc, "hit", pc.save), tool=tool)
        check(out["ok"] is False and not clicks and "Button Save" in out.get("error", ""), f"{tool}: another control is there when the pointer arrives: no click ({len(clicks)}, {out.get('error', 'ok')[:60]})")
        out, clicks = click(lambda pc, target: lambda: setattr(pc.desk, "at", pc.desk.add("", style=POPUP, owner=pc.window)), tool=tool)
        check(out["ok"] is False and not clicks and "came under the pointer" in out.get("error", ""), f"{tool}: a menu has opened under it: no click ({len(clicks)}, {out.get('error', 'ok')[:60]})")
    out, clicks = click(lambda pc, target: setattr(pc, "hit", None))
    check(out["ok"] is False and not clicks and "does not say" in out.get("error", ""), f"the window does not say what is there: no click ({out.get('error', 'ok')[:60]})")
    out, clicks = click(lambda pc, target: (setattr(pc, "hit", pc.root), setattr(pc.root, "NativeWindowHandle", pc.desk.add("", cls="#32769"))))
    check(out["ok"] is False and not clicks, "nor when only the desktop itself is named")
    out, clicks = click(lambda pc, target: setattr(pc, "hit", pc.root))
    check(not out["ok"] and not clicks, "the window alone cannot identify the control")

    def inner(kind):
        def prepare(pc, target):
            pc.hit = Control(pc, kind, "Remove")
            target.kids.append(pc.hit)
        return prepare
    out, clicks = click(inner("Text"), "ListItem")
    check(out["ok"] and len(clicks) == 1, f"the words of a line are the line ({out.get('error', 'ok')[:60]})")
    for kind in ("ListItem", "DataItem", "TreeItem"):
        out, clicks = click(inner("Button"), kind)
        check(out["ok"] is False and not clicks and "Button Remove" in out.get("error", ""), f"a button in the middle of a {kind} is not ({out.get('error', 'ok')[:60]})")

    fresh()      # the tools that click at a place
    desk, went = plug(), pointer.go
    pointer.go = lambda x, y, **_: (setattr(desk, "at", desk.mail), {"actual_x": x, "actual_y": y, "reached": True})[1]
    try:
        out = mouse.mouse_click(10, 10)
        check(out["ok"] is False and not pressed(HANDS.windows) and out["in_front"]["title"] == "Inbox", f"mouse_click: another window came under the pointer on its way: no click ({out.get('error', 'ok')[:60]})")
        fake, desk = fresh(), plug()
        pointer.go = lambda x, y, **_: {"actual_x": x, "actual_y": y, "reached": True}
        sends = fake.mouse
        fake.mouse = lambda flags, *rest: (sends(flags, *rest), flags & 4 and setattr(desk, "at", desk.mail))[0]
        out = mouse.mouse_click(10, 10, clicks=2, interval=0.01)
        downs = [row for row in fake.events() if row[0] == "mouse" and row[1] & 2]
        check(out["ok"] is False and len(downs) == 1 and out["clicks"] == 1, f"a double click whose first click brings another window: the second does not go there ({len(downs)}, {out.get('error', 'ok')[:60]})")
        fake.mouse, desk.at = sends, desk.word
        fake.log.clear()
        HANDS.begin()
        begin, HANDS.windows.down = pressed(fake), {CTRL}      # the person's finger is on Ctrl, and meanwhile a window comes
        threading.Timer(0.3, lambda: setattr(desk, "at", desk.mail)).start()
        threading.Timer(0.5, HANDS.windows.down.clear).start()
        out = mouse.mouse_click(10, 10)
        check(out["ok"] is False and pressed(fake) == begin, f"a window that comes while the click waits for the person's fingers does not get it ({out.get('error', 'ok')[:60]})")
        desk.at = desk.word
        HANDS.windows.down = {CTRL}
        threading.Timer(0.3, lambda: setattr(desk, "at", desk.mail)).start()
        threading.Timer(0.5, HANDS.windows.down.clear).start()
        out = mouse.mouse_drag(10, 10, 50, 50, duration=0)
        check(out["ok"] is False and pressed(fake) == begin, f"nor does a drag begin in it ({out.get('error', 'ok')[:60]})")
        desk.at = desk.word
        fake.log.clear()
        out = mouse.mouse_click(10, 10, clicks=2, interval=0.01)
        times = [row[0] for row in fake.log if row[1] == "mouse" and row[2] & 2]
        check(out["ok"] and out["clicks"] == 2 and len(times) == 2 and times[1] - times[0] < 0.3, f"otherwise both, close enough for a double click ({(times[-1] - times[0]) * 1000:.0f} ms)")
    finally:
        pointer.go = went


def test_found_in_a_picture():
    print("words that were found in a picture of the screen, and what is there when they are clicked")
    from PIL import Image, ImageDraw
    from ai_computer_control.tools import ocr, vision
    from ai_computer_control.utils import image

    def screen(*words, caret=False):
        picture = Image.new("RGB", (300, 200), "white")
        for at, word in enumerate(words):
            ImageDraw.Draw(picture).text((20, 20 + 30 * at), word, fill="black")
        if caret:
            ImageDraw.Draw(picture).line((58, 20, 58, 30), fill="black")
        return picture
    shown, lines = [screen("Delete a", "Delete b")], [["Delete a", "Delete b"]]

    async def reads(region=None, lang=None):
        rows = [{"text": word, "left": 20, "top": 20 + 30 * at, "width": 45, "height": 12} for at, word in enumerate(lines[0])]
        words = [{"text": row["text"], "line": at, "rect": {key: row[key] for key in ("left", "top", "width", "height")}, **row, "center": [42, 26 + 30 * at]} for at, row in enumerate(rows)]
        return {"success": True, "ok": True, "words": words, "text": " ".join(lines[0]), "lines": [], "picture": (shown[0], (0, 0))}
    grab, went = image.grab_screen, pointer.go
    old = ocr._AVAILABLE, ocr.ocr_screen
    now = [None]
    ocr._AVAILABLE, ocr.ocr_screen = True, reads
    image.grab_screen = lambda region=None, monitor=None: (now[0].crop((region[0], region[1], region[0] + region[2], region[1] + region[3])), {})
    pointer.go = lambda x, y, **_: {"actual_x": x, "actual_y": y, "reached": True}
    try:
        for what, then, good in (("as it was", shown[0], True), ("a caret blinks there", screen("Delete a", "Delete b", caret=True), True), ("the page has moved on by a line", screen("", "Delete a", "Delete b"), False),
                                 ("other words", screen("Keep all", "Delete b"), False), ("a dark window", Image.new("RGB", (300, 200), "black"), False)):
            for tool in ("ocr_click", "ocr_find_text"):
                fake, now[0] = fresh(), then
                plug()
                out = asyncio.run(ocr.ocr_click("Delete a") if tool == "ocr_click" else ocr.ocr_find_text("Delete a", click=True))
                clicked = any(row[0] == "mouse" for row in fake.events())
                check(clicked is good and bool(out.get("clicked")) is good, f"{tool}: {what}: {'clicked' if good else 'not clicked'} ({out.get('error', out.get('click_error', 'ok'))[:60]})")
        now[0] = shown[0]
        fake, desk = fresh(), plug()
        out = asyncio.run(ocr.ocr_click("Delete", return_candidates=True))
        check(out["count"] == 2, "ocr_click lists two places")
        desk.at = desk.mail
        out = asyncio.run(ocr.ocr_click("Delete", nth=1))
        check(not out["ok"] and not fake.log, "another window at the same coordinates invalidates the number")
        lines[0] = []
        asyncio.run(ocr.ocr_click("Delete"))
        lines[0] = ["Delete a", "Delete b"]
        out = asyncio.run(ocr.ocr_click("Delete", nth=1))
        check(not out["ok"] and not fake.log, "an empty result invalidates the number")
        fake.log.clear()
        lines[0], shown[0] = ["Keep c", "Delete b"], screen("Keep c", "Delete b")
        now[0] = shown[0]
        lines[0].append("Delete d")
        out = asyncio.run(ocr.ocr_click("Delete", nth=1))
        check(out["ok"] is False and not fake.log and "last answer" in out["error"] and out["count"] == 2, f"and the list is another one when a number of it comes: no click ({out.get('error', 'ok')[:60]})")
        lines[0] = ["Keep c", "Keep b", "Delete d"]
        shown[0] = now[0] = screen(*lines[0])
        out = asyncio.run(ocr.ocr_click("Delete", nth=1))
        check(out["ok"] is False and out["count"] == 1, "only one is left: that one comes")
        lines[0] = ["Keep c", "Keep b", "Keep d", "Delete x"]
        shown[0] = now[0] = screen(*lines[0])
        out = asyncio.run(ocr.ocr_click("Delete", nth=0))
        check(out["ok"] is False and not fake.log, "and when it has moved on, its number is not good any more")
        lines[0] = ["Keep c", "Delete b", "Delete d"]
        shown[0], now[0] = screen(*lines[0]), Image.new("RGB", (300, 200), "black")
        out = asyncio.run(ocr.ocr_click("Delete"))
        check(out["ok"] is False and len(out.get("candidates", [])) == 2, "a click that is refused lists the places, too")
        out = asyncio.run(ocr.ocr_click("Delete", nth=5, nearest_to={"x": 1, "y": 1}))
        check(out["ok"] is False and not fake.log and "not both" in out["error"], "a number and a place at once: nothing is clicked")
        now[0] = shown[0]
        asyncio.run(ocr.ocr_click("Delete", return_candidates=True))
        out = asyncio.run(ocr.ocr_click("Delete", nth=1))
        check(out["ok"] is True and out["clicked"]["text"].startswith("Delete"), f"a number of the new one is good ({out.get('error', 'ok')[:60]})")
    finally:
        image.grab_screen, pointer.go = grab, went
        ocr._AVAILABLE, ocr.ocr_screen = old

    async def two():      # one reads while the other begins
        async def loaded(loader, lang, stage):
            loader()
            await asyncio.sleep(0.05)
            return {"success": True, "words": []}
        ocr._run_ocr_loader, kept = loaded, ocr._run_ocr_loader
        token = ocr._UNCAPPED.set(True)
        try:
            async def late():
                await asyncio.sleep(0.02)
                return await ocr._ocr_screen_words("20,0,10,10", None)
            return await asyncio.gather(ocr._ocr_screen_words("0,0,10,10", None), late())
        finally:
            ocr._UNCAPPED.reset(token)
            ocr._run_ocr_loader = kept
    image.grab_screen = lambda region=None, monitor=None: (Image.new("RGB", region[2:], "white"), {})
    ocr._AVAILABLE = True
    try:
        rows = asyncio.run(two())
    finally:
        image.grab_screen, ocr._AVAILABLE = grab, old[0]
    check([row["picture"][1] for row in rows] == [(0, 0), (20, 0)], f"two that read at the same time: each keeps its own picture {[row['picture'] and row['picture'][1] for row in rows]}")
    if not vision._AVAILABLE:
        print("  (opencv not installed)")
        return
    import numpy
    looks = vision._screen_gray
    small = Image.effect_noise((40, 20), 90)
    page = Image.new("L", (300, 200), 255)
    page.paste(small, (100, 80))
    vision._screen_gray, image.grab_screen, pointer.go = lambda region=None: (numpy.array(page), (0, 0)), lambda region=None, monitor=None: (Image.new("RGB", region[2:], "white"), {}), \
        lambda x, y, **_: {"actual_x": x, "actual_y": y, "reached": True}
    try:
        import base64
        import io
        data = io.BytesIO()
        small.save(data, "PNG")
        fake = fresh()
        out = vision.vision_click(template_b64=base64.b64encode(data.getvalue()).decode(), multiscale=False)
        check(out["found"] and out["clicked"] is False and not fake.log, f"vision_click: the picture is gone when it is to be clicked ({out.get('click_error', 'clicked')[:60]})")
    finally:
        vision._screen_gray, image.grab_screen, pointer.go = looks, grab, went


# ------------------------------------------------------------------------------------------ rows of steps
def test_rows():
    print("the keys after a step belong to its window")
    from PIL import Image
    steps = lambda *rows: asyncio.run(batch.batch_actions([{"tool": t, "args": a} for t, a in rows]))  # noqa: E731
    letters, enter = ("type_text", {"text": "abc", "interval": 0}), {"type": "key", "key": "enter"}
    grab, act_and_verify._grab = act_and_verify._grab, lambda region: Image.new("RGB", region[2:] if region else (400, 400))
    try:
        fake, desk = fresh(), plug()
        real = fake.key
        fake.key = lambda *event: (real(*event), len(keys(fake)) == 3 and setattr(desk, "at", desk.mail))[0]
        out = steps(letters, ("act_and_verify", {"action": enter, "settle_ms": 0}))
        check(out["success"] is False and keys(fake) == "abc", f"another window comes after the letters: act_and_verify does not press Enter there {keys(fake)!r}")
        fake, desk = fresh(), plug()
        act_and_verify._grab = lambda region: (setattr(desk, "at", desk.mail), Image.new("RGB", region[2:] if region else (400, 400)))[1]
        out = act_and_verify.act_and_verify(enter, settle_ms=0)
        check(out["ok"] is False and not fake.log, f"nor when it comes while the first picture is taken {keys(fake)!r}")
        act_and_verify._grab = lambda region: Image.new("RGB", region[2:] if region else (400, 400))
        fake, desk = fresh(), plug()
        out = act_and_verify.act_and_verify({**enter, "window": "Inbox"}, settle_ms=0)
        check(out["ok"] is False and not fake.log, "and it takes the name of a window")
    finally:
        act_and_verify._grab = grab
    for tool, args in (("ui_step", {"action": "set_value", "text": "Ada", "name": "Name"}), ("ui_invoke", {"action": "set_value", "text": "Ada", "name": "Name", "control_type": "Edit"})):
        for at_front in (False, True):
            fake = fresh()
            with Program() as pc:
                pc.desk.at = pc.window if at_front else pc.desk.mail
                out = steps((tool, {**args, **({"window": pc.window} if tool == "ui_step" else {})}), ("press_key", {"key": "enter"}))
                check(pc.field.value == "Ada" and (out["success"] and keys(fake) == "\r" if at_front else not out["success"] and not fake.log),
                      f"{tool} fills a field {'in the window in front: Enter goes there' if at_front else 'behind the window of the person: Enter does not go to the person'} {keys(fake)!r}")


    fake = fresh()
    with Program(0, True) as pc:
        window_of, uia._window_of = uia._window_of, lambda ctrl: 0
        try:
            out = steps(("ui_invoke", {"action": "set_value", "text": "Ada", "name": "Name", "control_type": "Edit"}), ("press_key", {"key": "enter"}))
            check(pc.field.value == "Ada" and not out["success"] and not fake.log, f"nobody can say in which window the field stands: Enter goes nowhere {keys(fake)!r}")
            out = steps(("ui_invoke", {"action": "set_value", "text": "Ada", "name": "Name", "control_type": "Edit"}), ("key_down", {"key": "ctrl"}), ("press_key", {"key": "v"}), ("key_up", {"key": "ctrl"}))
            check(not out["success"] and not fake.log, f"nor Ctrl and V {keys(fake)!r}")
        finally:
            uia._window_of = window_of
    fake, desk = fresh(), plug()
    real = fake.key
    fake.key = lambda *event: (real(*event), len(keys(fake)) == 4 and setattr(desk, "at", desk.mail))[0]
    out = steps(letters, ("key_down", {"key": "shift"}), ("press_key", {"key": "tab"}))
    check(out["success"] is False and [row[1] for row in fake.events() if not row[3] & 2] == [0x41, 0x42, 0x43, 0x10], "a window that comes while Shift is held for the next key: that one does not go there")


# ------------------------------------------------------------------------------------------ what the answer says
def test_state_that_hangs():
    print("a box that does not say how it stands")
    for when in ("before", "afterwards"):
        fake = fresh()
        HANDS.begin()
        with Program(0, True) as pc, Limits(act=1.0):
            asked = []

            class Toggle:
                @property
                def ToggleState(self):  # noqa: N802
                    asked.append(1)
                    if when == "before" or pc.agree.pressed:  # noqa: B023
                        time.sleep(4)
                    return pc.agree.ticked  # noqa: B023

                def Toggle(self, waitTime=0):  # noqa: N802,N803
                    pc.agree._act(pc.tick, 0)  # noqa: B023
            pc.agree.GetTogglePattern = Toggle
            got = {}
            thread = threading.Thread(target=lambda: got.update(out=uia.ui_invoke("toggle", name="I agree"), at=time.perf_counter()))
            t = time.perf_counter()
            thread.start()
            if when == "before":
                time.sleep(0.4)
                at = fake.press(*STOP)
                thread.join(8)
                check(got["out"].get("stopped_by_person") is True and got["at"] - at < 0.4, f"{when}: the stop key is heard meanwhile ({(got['at'] - at) * 1000:.0f} ms)")
            else:
                thread.join(10)
                check(got["at"] - t < 3.5 and "state" not in got["out"] and pc.agree.pressed == 1, f"{when}: the answer comes in time, and does not say how it stands ({got['at'] - t:.1f} s, {str(got['out'])[:90]})")


def test_unreadable_status():
    fresh()
    with Program(0, True) as pc:
        pc.status.name = "Saved"
        read = pc.status.BuildUpdatedCache
        reads = []

        def intermittent(request):
            reads.append(1)
            if len(reads) == 1:
                raise OSError("status unavailable")
            return read(request)
        pc.save.press = lambda: setattr(pc.status, "BuildUpdatedCache", intermittent)
        out = step(pc, "Save", expect="Saved")
        check(len(reads) > 1 and out["seen"] is False, "a failed read followed by the original Saved status cannot confirm Save")


def test_expected_time():
    for drawn in (False, True):
        fresh()
        with Program(0, drawn) as pc:
            pc.field.name, pc.field.value = "Alarm", "09:15"
            out = step(pc, "Alarm", action="set_value", text="09:16", expect="09:16")
            check(out.get("confirmed") and out["seen"] and "advice" not in out, f"the requested alarm time appeared ({out})")
    fresh()
    with Program() as pc:
        pc.status.name = "09:15"
        pc.save.press = lambda: setattr(pc.status, "name", "09:16")
        check(not step(pc, "Save", expect="09:16")["seen"], "an unrelated clock tick still does not count")
    fresh()
    with Program(0, True) as pc:
        pc.field.value = "09:16"
        other = Control(pc, "Edit", "Clock", value="09:15")
        pc.root.kids.append(other)
        write = pc.write
        pc.write = lambda field, text: (write(field, text), write(other, text))
        out = step(pc, "Name", action="set_value", text="09:16", expect="09:16")
        check(out.get("confirmed") and not out["seen"] and other.value == "09:16", "only the other field's clock ticked")


def test_expected_words():
    print("words that were expected")
    for drawn in (False, True):
        kind = "draws itself" if drawn else "plain"
        fresh()
        with Program(0, drawn) as pc:
            pc.status.name = "Saved"
            pc.save.press = lambda: setattr(pc.status, "enabled", False)
            out = step(pc, "Save", expect="saved")
            check(out["seen"] is False and "before" in out.get("advice", ""), f"{kind}: they stood there all the time, and only something else about them changed ({out.get('seen')})")
        fresh()
        with Program(0, drawn) as pc:
            pc.field.name = "Saved"
            pc.save.press = lambda: pc.write(pc.field, "2")
            out = step(pc, "Save", expect="saved")
            check(out["seen"] is False, f"{kind}: they are the name of a field, and only its content changes ({out.get('seen')})")
        fresh()
        with Program(0, drawn) as pc:
            pc.save.press = lambda: pc.desk.gone(pc.window)
            out = step(pc, "Save", expect="saved")
            check(out.get("closed") is True and out["seen"] is False and "did not show up" in out.get("advice", ""), f"{kind}: the window closes without them ({out.get('seen')})")
        fresh()
        with Program(0, drawn) as pc:
            box = Control(pc, "Window", "Note", children=[Control(pc, "Text", "please wait")])

            def ask():
                pc.others[pc.desk.add("Note", cls="#32770", owner=pc.window)] = box
                pc.later(0.6, lambda: setattr(box.kids[0], "name", "All done."))
            pc.save.press = ask
            out = step(pc, "Save", expect="all done")
            check(out["seen"] is True and "Text All done." in str(out["opened"]), f"{kind}: a dialog that says it a moment after it has opened ({out.get('seen')}, {step.took:.2f} s)")
        fresh()
        with Program(0, drawn) as pc:
            pc.status.name = "Saved"
            pc.save.press = lambda: (setattr(pc.status, "name", "saving…"), pc.later(0.4, lambda: setattr(pc.status, "name", "Saved")))
            out = step(pc, "Save", expect="saved")
            check(out["seen"] is True, f"{kind}: they were gone and came again ({out.get('seen')}, {step.took:.2f} s)")
        fresh()
        with Program(0, drawn) as pc:
            pc.status.name = "Saving"
            pc.save.press = lambda: (setattr(pc.status, "name", "Saved."), pc.later(0.1, lambda: pc.desk.gone(pc.window)))
            out = step(pc, "Save", expect="saved")
            check(out["seen"] is True, f"{kind}: they came, and then the window closed ({out.get('seen')})")


def test_other_document():
    print("another window of the same program opens while the act is still running")
    fresh()
    with Program() as pc:
        other = pc.desk.add("Other", owner=pc.desk.mail, cls="#32770")
        pc.save.press = lambda: pc.others.update({other: Control(pc, "Window", "Done")})
        out = step(pc, "Save", expect="Done")
        check(not out["seen"], "a dialog of another document cannot confirm the action")
    fresh()
    with Program() as pc, Limits(act=1.5):
        gate = threading.Event()
        other = pc.desk.add("Document2 - Word")
        pc.desk.rows[other]["thread"] = 77
        pc.save.press = lambda: (pc.later(0.1, lambda: pc.others.update({other: "Document2"})), gate.wait(5))
        out, took = timed("invoke", name="Save")
        gate.set()
    check(out["ok"] is False and "did not return" in out.get("error", "") and took > 1.4, f"it has nothing to do with this: the act is not called done ({took:.2f} s, {out.get('error', 'ok')[:60]})")
    fresh()
    with Program() as pc, Limits(act=1.0):
        gate = threading.Event()
        other = pc.desk.add("Document2 - Word")      # shown by the same thread
        pc.save.press = lambda: (pc.others.update({other: "Document2"}), gate.wait(5))
        out, took = timed("invoke", name="Save")
        gate.set()
    check(out["ok"] is False and "did not return" in out.get("error", ""), f"also when the same thread shows it ({took:.2f} s, {out.get('error', 'ok')[:60]})")
    fresh()
    with Program() as pc:
        class Slow(uia.changes.Watch):
            """The press fails while a look at the window is under way, some time after something has changed there."""
            def look(self, reports=()):
                new = super().look(reports)
                if self.moved and time.perf_counter() - self.latest > 0.04:
                    looking.set()
                    time.sleep(0.05)
                return new

        class Late(uia.changes.Watch):
            def look(self, reports=()):
                new = super().look(reports)
                looking.set()
                time.sleep(0.05)
                return new
        looking, real = threading.Event(), uia.changes.Watch

        def fails():
            pc.saved()
            looking.wait(2)
            raise ValueError("no")
        pc.save.press, uia.changes.Watch = fails, Slow
        try:
            out, _ = timed("invoke", name="Save")
        finally:
            uia.changes.Watch = real
        check(out["ok"] is False and "broke off" in out.get("error", ""), f"an error that comes during a look is not lost ({out.get('error', 'ok')[:60]})")
        failed = []

        class Box:      # it fails, and does not say any more how it stands
            @property
            def ToggleState(self):  # noqa: N802
                if failed:
                    time.sleep(3)
                return pc.agree.ticked

            def Toggle(self, waitTime=0):  # noqa: N802,N803
                looking.wait(2)
                failed.append(1)
                raise ValueError("no")
        looking.clear()
        pc.agree.GetTogglePattern, uia.changes.Watch = Box, Late
        try:
            with Limits(act=0.5):
                out, _ = timed("toggle", name="I agree")
        finally:
            uia.changes.Watch = real
        check(out["ok"] is False and "broke off" in out.get("error", ""), f"nor when the next question to the program hangs ({out.get('error', 'ok')[:60]})")
    fresh()
    with Program() as pc, Limits(act=1.5):
        gate = threading.Event()
        box = pc.desk.add("Really?", owner=pc.window)
        pc.desk.rows[box]["thread"] = 77
        pc.save.press = lambda: (pc.others.update({box: "Really?"}), gate.wait(5))
        out, took = timed("invoke", name="Save")
        gate.set()
    check(out["ok"] and took < 1 and out["opened"][0]["title"] == "Really?", f"its own dialog has, whatever thread shows it ({took:.2f} s)")


def test_not_taken():
    print("Windows does not take what is sent")
    class Shut(FakeWindows):
        """The first three events arrive, then no more."""
        left = 3

        def key(self, *event):
            self.left -= 1
            return super().key(*event) if self.left >= 0 else False

        def mouse(self, *event):
            return False
    plug()
    fake = fresh(Shut())
    out = keyboard.type_text("abcdef", interval=0)
    check(out["ok"] is False and "did not take" in out.get("error", "") and len(fake.log) == 3 and out.get("characters") == 1, f"it stops there and does not say that the text arrived ({out.get('error', 'ok')[:60]})")
    for left, what in ((1, "Ctrl is released when the key after it was not taken"), (1.5, "when that is not taken either, it is tried again before the next key")):
        fake = fresh(Shut())
        fake.left = 1
        if left == 1:
            sends = fake.key
            fake.key = lambda *event: FakeWindows.key(fake, *event) if event[2] & 2 else sends(*event)  # noqa: B023
        out = keyboard.hotkey("ctrl+a")
        if left != 1:
            fake.left = 9
        first = [row[1:4] for row in fake.events()]
        good = keyboard.press_key("b")["ok"] if left != 1 else True
        check(out["ok"] is False and good and [row[3] for row in fake.events() if row[1] == CTRL] == [0, 2], f"{what} {first} {[row[1:4] for row in fake.events()]}")
    fake = fresh()
    keyboard.key_down("ctrl")
    sends, fake.key = fake.key, lambda *event: False
    up = keyboard.key_up("ctrl")
    fake.key = sends
    out = keyboard.press_key("a")
    check(up["ok"] is False and out["ok"] and [row[1:4:2] for row in fake.events()][:3] == [(CTRL, 0), (CTRL, 2), (0x41, 0)], f"a key-up that is not taken: Ctrl is up before the next key {fake.events()}")
    fake, gate = fresh(stop_key="off"), threading.Event()
    sends = fake.key

    def holding():
        HANDS.key(CTRL, 0, 0)
        gate.wait(5)
        HANDS.key(0x41, 0, 0)
    fake.key = lambda vk, scan, flags: False if flags & 2 else sends(vk, scan, flags)
    uia._run_bounded(holding, 0.2)
    fake.key = sends
    n = len(fake.log)
    HANDS._stuck, stuck = {}, dict(HANDS._stuck)
    HANDS.key(CTRL, 0, 0)      # a later call holds the same key
    HANDS._stuck = stuck
    gate.set()
    time.sleep(0.3)
    HANDS._release_stuck()
    check(stuck and [row[1:4] for row in fake.events()[n:]] == [(CTRL, 0, 0)], f"a worker that was given up does not release it for a later call {fake.events()[n:]}")
    went, pointer.go = pointer.go, lambda x, y, **_: {"actual_x": x, "actual_y": y, "reached": True}
    try:
        fresh(Shut())
        out = mouse.mouse_click(10, 10)
        check(out["ok"] is False and "did not take" in out.get("error", ""), f"nor a click ({out.get('error', 'ok')[:60]})")
        fake, desk = fresh(), plug()
        desk.rows[desk.word]["administrator"] = True
        out = keyboard.type_text("abc", interval=0)
        check(out["ok"] is False and not fake.log and out.get("characters") == 0 and "more rights" in out.get("error", ""), f"a program that runs as administrator: nothing is typed, and the answer says why ({out.get('error', 'ok')[:80]})")
        check(keyboard.press_key("enter")["ok"] is False and mouse.mouse_click(10, 10)["ok"] is False and not keys(fake) and not pressed(fake), "nor pressed or clicked")
        check(keyboard.hotkey("alt+tab")["ok"], "a shortcut of Windows itself still goes out")
    finally:
        pointer.go = went
    if front:
        import os
        real = front.Windows()
        check(real.rights(os.getpid()) >= 0x1000 and not real.out_of_reach(real.front()) in (None,), f"asked of Windows itself: {real.rights(os.getpid()):#x}")


if __name__ == "__main__":
    run(test_dispatch, test_right_field, test_field_changes, test_once, test_nothing_afterwards, test_same_control, test_numbers, test_under_the_pointer, test_found_in_a_picture, test_rows, test_state_that_hangs, test_expected_words,
        test_other_document, test_not_taken, test_batch_refusals, test_watch_timeout, test_same_row, test_unreadable_status,
        test_rejected_mouse, test_numbered_fields, test_expected_time)
