"""ui_step (tools/ui_step.py): one whole step in one call, with an invented program. No window is opened, nothing on the desktop is read or pressed.

Run: python -X utf8 tests/smoke_ui_step.py [test_…]
"""

import asyncio
import json
import threading
import time

from stop_key_fakes import HANDS, STOP, check, fresh, run
from program_fakes import Control, Program, uia_rows
from smoke_changes import Speed, mouse_on, no_way
from ai_computer_control.server import mcp
from ai_computer_control.tools import batch, uia, ui_step as module
from ai_computer_control.utils import hands


def step(pc, name=None, **how):
    how.setdefault("window", pc.window)
    t = time.perf_counter()
    out = module.ui_step(name, **how)
    step.took = time.perf_counter() - t
    return out


def small(out):
    return len(json.dumps(out, ensure_ascii=False))


def test_one_call():
    print("find, press, wait and look in one call")
    for drawn in (False, True):
        what = "draws itself" if drawn else "plain"
        for delay in (0, 0.45, 0.8, 1.2):
            fresh()
            with Program(delay, drawn) as pc:
                out = step(pc, "Save")
            check(out["ok"] and out["seen"] and out["did"] == "press" and out["changed"] == [{"control": "Text saved 1", "was": "not saved"}] and pc.save.pressed == 1,
                  f"{what}, after {delay} s: {out.get('changed')} ({step.took:.2f} s)")
            check(step.took < delay + 0.5 and pc.save.waits == [0], "right when it happened")
    check(small(out) < 170, f"the answer is short ({small(out)} characters: {json.dumps(out)})")


def test_kept_list():
    print("the list of controls is kept")
    fresh()
    with Program() as pc:
        for _ in range(3):
            out = step(pc, "Save")
        check(out["changed"] == [{"control": "Text saved 3", "was": "saved 2"}] and pc.walks == 1, f"a plain program: three steps, everything was read once ({pc.walks})")
        check(pc.looks <= 9, f"and hardly a control was asked again: the button when it is chosen and right before the press, and what has changed ({pc.looks})")
        pc.root.kids.append(Control(pc, "Button", "Print", press=pc.saved))
        out = step(pc, "Print")
        check(out["ok"] and out["seen"] and pc.walks == 2, "a control that has come since then: only that one is read")
        pc.root.kids.remove(pc.save)
        out = step(pc, "Save")
        check(out["ok"] is False and "no control matched" in out["error"] and pc.save.pressed == 3, "one that is gone is not pressed")
        pc.root.kids.append(pc.save)
        pc.idle.name = "Save as"
        out = step(pc, "Save as")
        check(out["ok"] and pc.idle.pressed == 1, "one with another name is found by it")
        walks, uia_rows.KEEP_S = pc.walks, -1.0      # below nothing: the clock of an older Python stands still for 16 ms
        try:
            step(pc, "Save")
        finally:
            uia_rows.KEEP_S = 180.0
        check(pc.walks == walks + 1, "after a few minutes everything is read again")
        pc.desk.rows[pc.window]["pid"] = 99      # Windows gives a number again
        walks = pc.walks
        step(pc, "Save")
        check(pc.walks == walks + 1, "the number of a window that belongs to another program now is another window")
    fresh()
    with Program(0, True) as pc:      # it draws its controls itself, and nobody is told what it does with them
        fields = [Control(pc, "Edit", f"Field {n}") for n in range(3)]
        pc.root.kids += fields
        good = [step(pc, f"Field {n}", action="set_value", text="x")["ok"] for n in range(3)]
        check(all(good) and [f.value for f in fields] == ["x"] * 3 and pc.walks == 4, f"a program that draws itself: three fields one after the other, everything was read at the beginning and once after each ({pc.walks})")

        def another():
            other = Control(pc, "Button", "Save", press=pc.saved)
            pc.root.kids[1:2] = [other]
            return other
        first, other = pc.save, another()
        out = step(pc, "Save")
        check(out["ok"] and other.pressed == 1 and first.pressed == 0 and pc.walks > 4, "the button is looked at before it is used: it is not there any more, so everything is read again and its successor is pressed")
        check(pc.window not in uia_rows._kept, "after a press nothing is kept")
        step(pc, "Field 1", action="set_value", text="y")
        walks, uia_rows._kept[pc.window].at = pc.walks, uia_rows._kept[pc.window].at - 3
        step(pc, "Field 2", action="set_value", text="y")
        check(pc.walks == walks + 2, "and what was read some seconds ago is read again before, too")
        pc.reading = 0.8
        uia_rows.forget(pc.window)
        step(pc, "Field 2", action="set_value", text="z")
        check(pc.window not in uia_rows._kept, "of a large window nothing is kept after any act")


def test_other_names():
    print("a field gets another name, and Windows notes nothing for the field")
    for where in ("right before the field", "somewhere else in the window"):
        for how in ("by a step", "by the person"):
            fresh()
            with Program() as pc:
                label, field = Control(pc, "Text", "Name"), pc.field
                pc.root.kids[:0] = [label, *([] if where.startswith("right") else [Control(pc, "Button", "Help")])]

                def page_two():
                    label.name = field.name = "IBAN"
                    field.value = ""
                on = Control(pc, "Button", "Continue", press=page_two)
                pc.root.kids.append(on)
                step(pc, "Name", control_type="Edit", action="set_value", text="Ada")
                if how == "by a step":
                    step(pc, "Continue")
                else:
                    page_two()
                out = step(pc, "Name", control_type="Edit", action="set_value", text="Ada")
                check(out["ok"] is False and "no control matched" in out["error"] and "Edit IBAN" in out["controls"] and field.value == "", f"the words stand {where}, {how}: the text does not go into the field of the next page")
                page_two()
                out = step(pc, "IBAN", action="set_value", text="DE00")
                check(out["ok"] and out["control"] == "Edit IBAN" and field.value == "DE00" and label.name == "IBAN", f"and with the new name the field is found, not the words beside it ({out.get('error', 'ok')[:60]})")
    fresh()
    with Program(0, True) as pc:      # WPF: the words stand beside a field that has no name of its own
        pc.field.name = ""
        wrote = no_way(pc.field)
        pc.root.kids[:0] = [Control(pc, "Text", "City")]
        out = step(pc, "City", action="set_value", text="Paris")
        check(out["ok"] is False and "no field" in out["error"] and out["fields"] == ["0: Edit #201"] and not wrote and pc.root.kids[0].name == "City", f"only words match: nothing is written, and the fields are listed {out.get('fields')}")
        pc.field.GetValuePattern = lambda: Control.GetValuePattern(pc.field)
        out = step(pc, control_type="Edit", nth=0, action="set_value", text="Paris")
        check(out["ok"] and pc.field.value == "Paris", "with the number from that list it is filled")
        off = Control(pc, "Edit", "", "200")
        off.enabled = False
        pc.root.kids.insert(1, off)
        out = step(pc, "City", action="set_value", text="Rome")
        number = next(int(line.split(":")[0]) for line in out["fields"] if "#201" in line)
        check(step(pc, control_type="Edit", nth=number, action="set_value", text="Rome")["ok"] and pc.field.value == "Rome", f"also beside a field that is switched off: the numbers count the same {out['fields']}")


def test_twins():
    print("a second control of the same name comes")
    for what, reading, after in (("a large window that draws itself", 0.8, 0.0), ("a small one, where the box comes a moment later than the first change", 0.05, 0.4)):
        fresh()
        with Program(0, True) as pc:
            pc.reading, got = reading, []
            inner = Control(pc, "Button", "Delete", press=lambda: got.append("box"))

            def ask():
                got.append("page")
                pc.status.name = "really?"
                pc.later(after, lambda: inner in pc.root.kids or pc.root.kids.extend([Control(pc, "Text", "Really delete?"), Control(pc, "Button", "Cancel"), inner]))
            pc.root.kids.append(Control(pc, "Button", "Delete", press=ask))
            step(pc, "Delete")
            time.sleep(after)
            out = step(pc, "Delete")
            check(got == ["page"] and out["ok"] is False and "2 controls match" in out["error"] and len(out["candidates"]) == 2, f"{what}: the button is not pressed a second time, both are listed {got} {out.get('error', 'ok')[:50]}")
    fresh()
    with Program() as pc:      # the lines of a list are drawn by the list; nobody tells when it is filled anew
        rows = [Control(pc, "ListItem", "invoice.pdf", painted=True)]
        pc.root.kids += rows
        step(pc, "Idle")
        pc.root.kids.append(Control(pc, "ListItem", "invoice.pdf", painted=True))
        uia_rows._kept[pc.window].at -= 10
        out = step(pc, "invoice.pdf")
        check(out["ok"] is False and "2 controls match" in out["error"] and not rows[0].pressed, "a list in a plain program: it is read again after a while")


def test_dialog_over():
    print("a dialog held the window, and has been answered")
    for what, drawn, reading in (("a large window that draws itself", True, 0.8), ("a small one", True, 0.0), ("a plain one", False, 0.0)):
        fresh()
        with Program(0, drawn) as pc:
            pc.reading = reading
            pc.root.enabled = pc.desk.rows[pc.window]["enabled"] = False
            out = step(pc, "Save")
            check("a dialog holds this window" in out.get("error", "") and pc.save.pressed == 0, f"{what}: while it is there")
            pc.root.enabled = pc.desk.rows[pc.window]["enabled"] = True
            out = step(pc, "Save")
            check(out["ok"] and pc.save.pressed == 1, f"{what}: the next step presses ({out.get('error', 'ok')[:40]})")


def test_clock():
    print("a window with a clock")
    for what, drawn in (("plain", False), ("draws itself", True)):
        fresh()
        with Program(0.4, drawn) as pc:
            pc.clock(every=0.6)
            out = step(pc, "Save")
            check(out["seen"] and out["changed"] == [{"control": "Text saved 1", "was": "not saved"}] and step.took > 0.4, f"{what}: the clock is neither waited for nor told ({step.took:.2f} s, {out.get('changed')})")
            out = step(pc, "Idle")
            check(out["seen"] is False and "by itself" in out["advice"] and out["changed"][0]["control"].startswith("Text 12:00:"), f"{what}: only the clock went on, and that is said {out.get('changed')}")
    fresh()
    with Program(0) as pc:
        pc.clock(every=0.3, painted=True)
        time.sleep(0.05)
        out = step(pc, "I agree")
        check(out["seen"] and out["state"] == "on" and {"control": "CheckBox I agree [on]"} in out.get("changed", []), f"a box beside a clock in the status line {out.get('changed')}")
    fresh()
    with Program(0, True) as pc:
        def begin(n=0):
            pc.status.name = f"recording 0:{n:02}"
            pc.later(0.02, lambda: n < 40 and begin(n + 1))
        pc.save.press = begin
        out = step(pc, "Save")
        check(out["seen"] and out.get("changed", [{}])[0].get("was") == "not saved", f"a clock that the press has started is an effect {out.get('changed')}")
    fresh()
    with Program(0.4, True) as pc:
        pc.root.kids.append(Speed(pc, "Text"))
        out = step(pc, "Save")
        check(out["seen"] and out["changed"] == [{"control": "Text saved 1", "was": "not saved"}] and step.took > 0.4, f"a number that was changing before the act ({step.took:.2f} s, {out.get('changed')})")


def test_pages():
    print("what comes and goes")
    fresh()
    with Program() as pc:
        def page():
            pc.root.kids[:] = [Control(pc, "Text", "Step 2"), Control(pc, "Edit", "City", "7"), Control(pc, "Button", "Back"), Control(pc, "Button", "Next")]
        pc.save.press = page
        out = step(pc, "Save")
        check(out["seen"] and out["new"] == ["Text Step 2", "Edit City", "Button Back", "Button Next"] and "Button Save" in out["gone"], f"another page: {out.get('new')}, gone {out.get('gone')}")
        check(step(pc, "Next")["did"] == "press", "and the next step finds its controls")
    fresh()
    with Program(0, True) as pc:
        pc.save.press = lambda: pc.root.kids.extend(Control(pc, "ListItem", f"Row {n}") for n in range(50))
        out = step(pc, "Save")
        check(len(out["new"]) == 30 and out["new_more"] == 20, "fifty new lines in a program that draws itself: thirty are named, and how many more there are")
    fresh()
    with Program() as pc:
        def ask():
            box = pc.desk.add("Overwrite?", cls="#32770", owner=pc.window)
            pc.others[box] = Control(pc, "Window", "Overwrite?", children=[Control(pc, "Text", "The file is there already."), Control(pc, "Button", "Yes"), Control(pc, "Button", "No")])
        pc.save.press = ask
        out = step(pc, "Save")
        check(out["seen"] and [w["title"] for w in out["opened"]] == ["Overwrite?"] and out["opened"][0]["controls"] == ["Text The file is there already.", "Button Yes", "Button No"],
              f"a dialog: with what stands in it {out.get('opened')}")
        pc.root.enabled = pc.desk.rows[pc.window]["enabled"] = False      # as Windows does it while the dialog is there
        count = pc.save.pressed
        out = step(pc, "Save")
        check(out["ok"] is False and "a dialog holds this window" in out["error"] and [w["title"] for w in out["windows"]] == ["Overwrite?"] and pc.save.pressed == count,
              "while it is there nothing is pressed behind it, and the answer names it")
    fresh()
    with Program() as pc:
        pc.save.press = lambda: pc.desk.gone(pc.window)
        out = step(pc, "Save")
        check(out["ok"] and out["seen"] and out.get("closed") is True, "the window is closed by it")


def test_choice():
    print("it does not guess")
    fresh()
    with Program() as pc:
        label = Control(pc, "Text", "Name")
        pc.root.kids[:0] = [label, Control(pc, "Button", "Save all")]
        check(step(pc, "Save")["control"] == "Button Save", "the whole name goes before a part of it")
        check(step(pc, "Name", action="set_value", text="Ada")["ok"] and pc.field.value == "Ada", "a field goes before the words beside it")
        twins = [Control(pc, "Button", "Delete", str(900 + n), press=pc.saved) for n in range(3)]
        pc.root.kids += twins
        out = step(pc, "Delete")
        check(out["ok"] is False and "3 controls match" in out["error"] and not any(t.pressed for t in twins), "three of the same name: none is pressed")
        check(out["candidates"] == ["0: Button Delete #900", "1: Button Delete #901", "2: Button Delete #902"], f"and they are listed {out['candidates']}")
        check(step(pc, "Delete", nth=1)["ok"] and [t.pressed for t in twins] == [0, 1, 0], "one is chosen by its number")
        check(step(pc, "Delete", automation_id="902")["ok"] and twins[2].pressed == 1, "or by its id")
        check(step(pc, "Delete", nth=5)["ok"] is False and sum(t.pressed for t in twins) == 2, "a number that is not there")
        out = step(pc, control_type="Button")
        check(out["ok"] is False and "controls match" in out["error"], "only a kind is given, and there are several")
        nameless = Control(pc, "Button", "")
        pc.root.kids.append(nameless)
        out = step(pc, control_type="Button")
        check(out["ok"] is False and "controls match" in out["error"] and not nameless.pressed, "one of them has no name: that does not make it the one that is meant")
        pc.root.kids.remove(nameless)
        count = pc.save.pressed
        check(step(pc, "Save", nth=1)["ok"] is False and pc.save.pressed == count, "also when only one is left: it need not be the one that was meant")
        twins[0].enabled = twins[1].enabled = False
        check(step(pc, "Delete")["ok"] and twins[2].pressed == 2, "those that are switched off do not count")
        twins[2].enabled = False
        out = step(pc, "Delete", automation_id="902")
        check(out["ok"] is False and "switched off" in out["error"] and twins[2].pressed == 2, "one that is switched off is not pressed")
        out = step(pc, "Nothing of that kind")
        check(out["ok"] is False and "Button Save" in out["controls"], "nothing matches: the answer says what is there")
        check(step(pc)["ok"] is False and step(pc, "Save", action="smash")["ok"] is False, "no name, or an act that does not exist")

        for name, other in (("Save", "Don't Save"), ("保存", "不保存"), ("name", "Company name")):
            pc.root.kids[:] = [Control(pc, "Button", other, press=pc.saved), pc.idle]
            count = pc.count
            out = step(pc, name)
            check(out["ok"] is False and out["candidates"] == [f"0: Button {other}"] and pc.count == count, f"'{name}' is not '{other}': it is asked back when only that one is there")
            known = name == "name"
            check(step(pc, other)["ok"] and step(pc, name, nth=0)["ok"] is known and pc.count == count + 1 + known, "the whole name is clear, and its number where the press can be taken back")
        pc.root.kids[:] = [Control(pc, "Button", "* Save and close…", press=pc.saved), pc.save, pc.idle]
        check(step(pc, "Save and")["ok"], "how a name begins is enough")
        pc.root.kids[:] = [pc.save, pc.idle]

        saved, module._windows = module._windows, lambda: [(pc.desk.word, "Letter - Word"), (pc.desk.mail, "Letters")]
        try:
            count = pc.save.pressed
            out = step(pc, "Save", window="letter")
            check(out["ok"] is False and [w["handle"] for w in out["windows"]] == [pc.desk.word, pc.desk.mail] and pc.save.pressed == count, "two windows with these words: nothing is done")
            check(step(pc, "Save", window="Letter - Word")["ok"] and step(pc, "Save", window="word")["ok"], "the whole title, or words that only one has")
            check(step(pc, "Save", window="none")["ok"] is False and step(pc, "Save", window=4711)["ok"] is False, "a window that is not there")
            check(step(pc, "Save", window=str(pc.window))["ok"], "a handle as text")
            module._windows = lambda: [(pc.desk.word, "2048")]
            check(step(pc, "Save", window="2048")["ok"], "a title made of digits")
        finally:
            module._windows = saved
        pc.desk.at = pc.window
        check(step(pc, "Save", window=None)["window"] == "Document1 - Word", "without a window: the one in front, and the answer names it")


def test_final():
    print("whoever allows the call reads the call: it says which button it presses when that cannot be taken back")
    fresh()
    with Program() as pc:
        for label, given, goes in (("Pay now", {"name": "Pa"}, False), ("Pay now", {"automation_id": "7"}, False), ("Pay now", {"name": "Pay"}, False), ("Pay now", {"name": "pay now", "automation_id": "7"}, True),
                                   ("Delete permanently", {"name": "Delete"}, False), ("清空(&E)...", {"name": "清空"}, True), ("发送并关闭", {"name": "发送"}, False), ("Delete Report.docx", {"name": "Delete"}, False), ("Delete branch", {"automation_id": "7"}, False),
                                   ("删除好友", {"automation_id": "7"}, False), ("支 付", {"automation_id": "7"}, False), ("Paste", {"name": "Pa"}, True), ("Open", {"automation_id": "7"}, True)):
            one = Control(pc, "Button", label, "7", press=pc.saved)
            pc.root.kids[:] = [one, pc.idle]
            out = step(pc, **given)
            check(out["ok"] is goes and one.pressed == goes, f"{given} for '{label}': {out.get('error', 'pressed')}")
            check(goes or out["why"] == "say_which" and out["button"] == label and step(pc, out["button"])["ok"] and one.pressed == 1, "the refusal says the name, and with that it is pressed")
        box = Control(pc, "CheckBox", "Delete for good", "7", ticked=0, press=lambda: setattr(box, "ticked", 1) or pc.report(0x800A, box))
        pc.root.kids[:] = [box, pc.idle]
        check(step(pc, automation_id="7")["ok"] and box.ticked == 1, "a box with such words is only a box")
        for words, press, about in (("确实要永久删除这 3 个项目吗?", "是(Y)", "确实要永久删除这 3 个项目吗?"), ("Permanently delete 3 items?", "Yes", "Permanently delete 3 items?"), ("Delete this file permanently?", "Yes", "Delete this file permanently?"), ("是否将更改保存到 无标题?", "否(N)", "不保存"), ("Save changes to Untitled?", "No", "don't save"),
                                    ("是否将更改保存到 无标题?", "是(Y)", ""), ("确实要永久删除这 3 个项目吗?", "否(N)", ""), ("The file is there already.", "OK", "")):
            one = Control(pc, "Button", press, press=pc.saved)
            pc.root.kids[:] = [Control(pc, "Text", words), one, pc.idle]
            out = step(pc, press)
            check(out["ok"] is not bool(about) and out.get("answers", "") == about, f"'{press}' under '{words}': {out.get('error', 'pressed')}")
            check(not about or one.pressed == 0 and step(pc, press, answers=about)["ok"] and one.pressed == 1, "it is pressed when the call says what it answers")
        for given, goes in (("Confirm payment? 30 seconds left", True), ("Confirm order? 30 seconds left", False)):
            one = Control(pc, "Button", "Yes", press=pc.saved)
            pc.root.kids[:] = [Control(pc, "Text", "Confirm payment? 29 seconds left"), one, pc.idle]
            check(step(pc, "Yes", answers=given)["ok"] is goes and one.pressed == goes, f"a clock runs in the question, and the call said '{given}'")


def test_expected():
    print("words that should appear")
    for drawn in (False, True):
        fresh()
        with Program(0.6, drawn) as pc:
            def press():      # "saving…" at once, "saved" later
                pc.status.name = "saving…"
                pc.later(0.6, pc.saved)
            pc.save.press = press
            out = step(pc, "Save", expect="Saved 1")
            check(out["seen"] and out["changed"][-1]["control"] == "Text saved 1" and step.took > 0.6, f"{'draws itself' if drawn else 'plain'}: it waits for them and not for the first change ({step.took:.2f} s)")
            out = step(pc, "Idle", expect="Saved 1")
            check(out["seen"] is False and "stood there before" in out["advice"] and 2 <= step.took < 3, f"words from before do not count ({step.took:.2f} s)")
            check(pc.idle.pressed == 1, "and nothing is done twice")
    fresh()
    with Program(0.3) as pc:
        pc.save.press = lambda: pc.later(0.3, lambda: pc.write(pc.field, "Ada Lovelace"))
        check(step(pc, "Save", expect="lovelace")["seen"], "in a field")

        def ask():
            box = pc.desk.add("Note", cls="#32770", owner=pc.window)
            pc.others[box] = Control(pc, "Window", "Note", children=[Control(pc, "Text", "All done.")])
        pc.save.press = lambda: pc.later(0.3, ask)
        check(step(pc, "Save", expect="all done")["seen"], "in a window that opens")
        closed = threading.Event()
        pc.others.clear()
        pc.save.press = lambda: (ask(), closed.wait(20))
        out = step(pc, "Save", expect="all done")
        check(out["seen"] and step.took < 1, f"in a dialog that holds the press until it is answered ({step.took:.2f} s)")
        pc.others.clear()
        out = step(pc, "Save", expect="something else")
        check(out["ok"] and out["seen"] is False and out.get("opened") and step.took < 3.5, f"other words than expected in it ({step.took:.2f} s)")
        closed.set()


def test_nothing():
    print("nothing happens")
    for drawn in (False, True):
        fresh()
        with Program(0, drawn) as pc:
            out = step(pc, "Idle")
            check(out["ok"] and out["seen"] is False and "Look before" in out["advice"] and "changed" not in out and pc.idle.pressed == 1 and step.took < 2.2, f"that is what it says ({step.took:.2f} s)")


def test_values():
    print("fields and boxes")
    fresh()
    with Program() as pc:
        out = step(pc, "Name", action="set_value", text="Ada")
        check(out["ok"] and out["confirmed"] is True and out["seen"] and "changed" not in out and step.took < 0.5, f"a field: it holds the text now ({step.took * 1000:.0f} ms)")
        out = step(pc, "I agree")
        check(out["did"] == "toggle" and out["state"] == "on" and out["seen"] and out["changed"] == [{"control": "CheckBox I agree [on]"}], f"pressing a box ticks it {out.get('changed')}")
        pc.idle.press = lambda: pc.write(pc.field, "")
        out = step(pc, "Idle")
        check(out["seen"] and out["changed"] == [{"control": "Edit Name", "was": "Ada"}] and pc.walks == 1, f"a button that empties a field: only the field is asked {out.get('changed')}")
        pc.idle.press = None
        secret = Control(pc, "Edit", "Password", "9")
        secret.secret = True
        pc.root.kids.append(secret)
        out = step(pc, "Password", action="set_value", text="hunter2")
        check(out["ok"] and secret.value == "hunter2" and "hunter2" not in json.dumps(out), "what is written into a password field is in no answer")
        check("hunter2" not in json.dumps(step(pc, "nowhere")), "nor in the list of what is there")
        tab = Control(pc, "TabItem", "Second")
        tab.press = lambda: setattr(tab, "chosen", True)
        pc.root.kids.append(tab)
        out = step(pc, "Second")
        check(out["did"] == "select" and out["state"] == "selected", "a tab is chosen")


def test_mouse():
    print("a control that can only be clicked")
    fresh()
    with Program() as pc:
        picture = Control(pc, "Image", "Map", press=pc.saved)
        pc.root.kids.append(picture)
        clicks = []
        from ai_computer_control.utils import pointer
        click, pointer.click = pointer.click, lambda x, y, **_: (clicks.append((x, y)), pc.saved(), {"ok": True})[2]
        try:
            out = step(pc, "Map")
            check(out["ok"] is False and "another window lies over" in out["error"] and out["in_front"]["title"] == "Inbox" and not clicks, "the window of the person lies over it: that one is not clicked")
            pc.desk.at = pc.window
            out = step(pc, "Map")
            check(out["ok"] and out["did"] == "click" and clicks == [(5, 5)] and out["seen"], "nothing lies over it: it is clicked")
        finally:
            pointer.click = click


    for delay in (0.0, 0.02):      # the whole way of a click, up to the events: it pauses for 0.1 s after them
        fresh()
        with Program() as pc:
            pc.root.kids.append(Control(pc, "Image", "Map"))
            pc.clicked = lambda delay=delay: pc.later(delay, lambda: pc.others.update({pc.desk.add("Overwrite?", cls="#32770", owner=pc.window):
                                                                                      Control(pc, "Window", "Overwrite?", children=[Control(pc, "Button", "Yes")])}))
            clicks, back = mouse_on(pc)
            try:
                out = step(pc, "Map")
            finally:
                back()
        check(out["ok"] and out["did"] == "click" and len(clicks) == 1 and out["opened"][0]["controls"] == ["Button Yes"], f"a click that opens a dialog after {delay} s ({out.get('error', 'ok')[:60]})")


def test_other_act():
    print("another act than the one that was asked for")
    fresh()
    with Program() as pc:
        split = Control(pc, "Button", "Send", press=pc.saved)      # pressing sends, its arrow opens a menu
        pc.root.kids.append(split)
        real, old = split.GetPattern, uia._READ_TIMEOUT_S
        split.GetPattern = lambda number: (time.sleep(0.6), real(number) if number == 10000 else None)[1]
        uia._READ_TIMEOUT_S = 0.3
        try:
            out = step(pc, "Send", action="expand")
        finally:
            uia._READ_TIMEOUT_S = old
        time.sleep(0.5)
        check(out["ok"] is False and "nothing was done" in out["error"] and split.pressed == 0 and pc.count == 0, f"the program does not say in time what the control can do: it is not pressed instead ({out.get('did')})")
        split.GetPattern = real
        out = step(pc, "Send", action="expand")
        check(out["ok"] is False and "does not support" in out["error"] and "center" not in str(out) and split.pressed == 0, "one that cannot be opened: no advice that needs what is not in the answer")


def test_rights():
    print("the stop key, and rows of steps")
    check("ui_step" in hands.ACTS and "ui_step" in hands._HANDS_FIRST, "it counts as acting")
    fake = fresh()
    with Program() as pc:
        pc.reading, done = 1.5, {}
        thread = threading.Thread(target=lambda: done.update(out=step(pc, "Save"), at=time.perf_counter()))
        thread.start()
        time.sleep(0.25)
        at = fake.press(*STOP)
        thread.join(3)
        check(at and done["out"].get("stopped_by_person") is True and done["at"] - at < 0.4, f"the key comes while it reads the controls: the answer comes at once ({(done['at'] - at) * 1000:.0f} ms)")
        time.sleep(1.6)
        check(pc.save.pressed == 0, "and nothing is pressed any more, also when the reading is done")
        check(step(pc, "Save").get("stopped_by_person") is True and pc.save.pressed == 0, "and after that it does nothing until the person allows it")
    fake = fresh()
    with Program(5) as pc:
        thread = threading.Thread(target=lambda: done.update(out=step(pc, "Save"), at=time.perf_counter()))
        thread.start()
        time.sleep(0.4)
        at = fake.press(*STOP)
        thread.join(3)
        check(done["out"].get("stopped_by_person") is True and done["at"] - at < 0.3, f"while it waits: the answer comes at once ({(done['at'] - at) * 1000:.0f} ms)")
    fake = fresh()
    HANDS.begin()
    with Program() as pc:
        late = no_way(pc.field)
        thread = threading.Thread(target=lambda: done.update(out=step(pc, "Name", action="set_value", text="Ada"), at=time.perf_counter()))
        thread.start()
        time.sleep(0.3)
        at = fake.press(*STOP)
        thread.join(3)
        time.sleep(0.9)
        check(done["out"].get("stopped_by_person") is True and done["at"] - at < 0.3 and not late, "while a field does not take the text: nothing is written any more")
    fresh()
    with Program() as pc:
        pc.root.kids += [Control(pc, "Button", "Delete"), Control(pc, "Button", "Delete")]
        rows = [{"tool": "ui_step", "args": {"name": name, "window": pc.window}} for name in ("Save", "Delete", "Idle")]
        out = asyncio.run(batch.batch_actions(rows))
        check(out["completed"] == 1 and len(out["results"]) == 2 and pc.idle.pressed == 0, "a batch ends at a step that is not clear")


def test_size():
    print("what the description costs")
    tool = mcp._tool_manager.get_tool("ui_step")
    schema = json.dumps(tool.parameters, separators=(",", ":"), ensure_ascii=False)
    check(len(tool.description) < 1000 and len(schema) < 560, f"description {len(tool.description)} characters, parameters {len(schema)}")


if __name__ == "__main__":
    run(test_one_call, test_kept_list, test_other_names, test_twins, test_final, test_dialog_over, test_clock, test_pages, test_choice, test_expected, test_nothing, test_values,
        test_mouse, test_other_act, test_rights, test_size)
