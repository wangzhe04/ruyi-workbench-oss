"""ui_steps (tools/ui_steps.py): a few steps in one call, each checked before the next, with an invented program. No window is opened, nothing on the
desktop is read or pressed.

Run: python -X utf8 tests/smoke_ui_steps.py [test_…]
"""

import json
import threading
import time

from stop_key_fakes import STOP, check, fresh, run
from program_fakes import Control, Program
from smoke_changes import mouse_on
from ai_computer_control.server import mcp
from ai_computer_control.tools import batch, ui_step as single, ui_steps as module
from ai_computer_control.utils import hands


def steps(pc, *rows, **how):
    how.setdefault("window", pc.window)
    t = time.perf_counter()
    out = module.ui_steps([dict(row) for row in rows], **how)
    steps.took = time.perf_counter() - t
    return out


def fill(name, text, **more):
    return {"name": name, "action": "set_value", "text": text, **more}


def form(pc, *names):
    """Fields with these names, after the ones that every invented program has."""
    fields = [Control(pc, "Edit", name, str(400 + at)) for at, name in enumerate(names)]
    pc.root.kids += fields
    return fields


def test_row():
    print("a form in one call")
    for drawn in (False, True):
        fresh()
        with Program(0, drawn) as pc:
            city, street = form(pc, "City", "Street")
            out = steps(pc, fill("City", "Paris"), fill("Street", "Rue 1"), {"name": "I agree"}, {"name": "Save", "expect": "saved 1"})
        check(out["ok"] and [row["step"] for row in out["done"]] == [0, 1, 2, 3] and "left" not in out and "stopped" not in out, f"{'draws itself' if drawn else 'plain'}: four steps, all done ({steps.took:.2f} s) {out.get('error', '')}")
        check((city.value, street.value, pc.agree.ticked, pc.save.pressed) == ("Paris", "Rue 1", 1, 1), "and each did what it should, once")
        check(out["done"][0]["confirmed"] is True and out["done"][2]["state"] == "on" and out["done"][3]["changed"] == [{"control": "Text saved 1", "was": "not saved"}], "the answer says what each has changed")
        check(len(json.dumps(out)) < 700, f"it is short ({len(json.dumps(out))} characters)")


def test_first_that_fails():
    print("it ends at the first step that did not do what it should")
    fresh()
    with Program() as pc:
        city, = form(pc, "City")
        out = steps(pc, fill("City", "Paris"), {"name": "Idle", "expect": "ready"}, {"name": "Save"}, {"name": "I agree"})
        check(out["ok"] is False and out["stopped"]["step"] == 1 and out["stopped"]["why"] == "not_seen" and out["stopped"]["acted"] is True, f"expected words that do not come {out.get('stopped')}")
        check([row["step"] for row in out["done"]] == [0] and out["left"] == ["2: invoke Save", "3: invoke I agree"], f"what is done and what is left {out['left']}")
        check(pc.idle.pressed == 1 and pc.save.pressed == 0 and pc.agree.pressed == 0, "the button was pressed once, and nothing after it")
        check("look before you do it again" in out["error"] and "1 of 4 steps" in out["error"], out["error"])
        check("Button Save" in out["there"] and "Edit City = Paris" in out["there"], "what the window shows now is there")

        out = steps(pc, {"name": "I agree"}, {"name": "Nowhere"}, {"name": "Save"})
        check(out["stopped"]["why"] == "failed" and out["stopped"]["acted"] is False and out["left"] == ["1: invoke Nowhere", "2: invoke Save"] and pc.save.pressed == 0 and "controls" in out["stopped"],
              f"a control that is not there: this step is left, too {out['left']}")
        twins = [Control(pc, "Button", "Next"), Control(pc, "Button", "Next")]
        pc.root.kids += twins
        out = steps(pc, {"name": "Next"}, {"name": "Save"})
        check(out["stopped"]["candidates"] and not any(t.pressed for t in twins) and pc.save.pressed == 0 and out["done"] == [], "two of the same name: none is pressed, both are listed")
        out = steps(pc, {"name": "Next", "nth": 1}, {"name": "Save"})
        check(twins[1].pressed == 1 and twins[0].pressed == 0 and out["stopped"]["step"] == 0 and out["stopped"]["why"] == "not_seen", "the number from that list is good, and a press without any effect ends the row")

        pc.agree.press = None
        count = pc.save.pressed
        out = steps(pc, {"name": "I agree"}, {"name": "Save"})
        check(out["ok"] is False and out["stopped"]["why"] == "not_seen" and pc.save.pressed == count, f"a box that does not move {out['stopped']}")


def test_fields():
    print("fields")
    fresh()
    with Program() as pc:
        secret, note = form(pc, "Password", "Note")
        secret.secret = secret.IsPassword = True
        out = steps(pc, fill("Password", "hunter2"), {"name": "Save"})
        check(out["stopped"]["why"] == "not_confirmed" and pc.save.pressed == 0 and "hunter2" not in json.dumps(out), "one that does not say what it holds: nobody knows, so the row ends")
        note.GetValuePattern = lambda: type("Short", (), {"Value": property(lambda _: note.value), "SetValue": lambda _, text, waitTime=0: pc.write(note, text[:3])})()
        out = steps(pc, fill("Note", "a long one"), {"name": "Save"})
        check(out["ok"] is False and out["stopped"]["acted"] is True and pc.save.pressed == 0 and out["stopped"].get("actual") == "a l", f"one that takes only a part {out['stopped']}")
    for what, later, good in (("empties it", "", False), ("holds something else", "Rome", False), ("writes it in its own way", "1,000.00", True)):
        fresh()
        with Program() as pc:
            amount, city = form(pc, "Amount", "City")
            plain = city.GetValuePattern
            city.GetValuePattern = lambda later=later: (pc.write(amount, later), plain())[1]      # filling the second changes the first
            out = steps(pc, fill("Amount", "1000"), fill("City", "Paris"), {"name": "Save", "expect": "saved 1"})
        if good:
            check(out["ok"] and pc.save.pressed == 1, f"an earlier field {what}: that is no reason to stop {out.get('error', '')}")
        else:
            check(out["ok"] is False and out["stopped"] == {"step": 1, "why": "undone", "acted": True} and pc.save.pressed == 0 and "step 0 does not hold any more" in out["error"] and [r["step"] for r in out["done"]] == [0, 1],
                  f"an earlier field {what}: nothing is sent off with it ({out.get('error')})")
    fresh()
    with Program() as pc:
        name, = form(pc, "City")
        pc.save.press = lambda: (pc.saved(), pc.write(name, ""))      # ready for the next entry
        out = steps(pc, fill("City", "Paris"), {"name": "Save", "expect": "saved 1"}, fill("City", "Rome"), {"name": "Save", "expect": "saved 2"})
        check(out["ok"] and pc.count == 2, f"a press that empties the form for the next entry is no surprise {out.get('error', '')}")


def test_windows():
    print("windows that come and go")

    def ask(pc, title="Overwrite?", words="The file is there already."):
        box = pc.desk.add(title, cls="#32770", owner=pc.window)
        yes = Control(pc, "Button", "Yes", press=lambda: (pc.desk.gone(box), pc.saved()))
        pc.others[box] = Control(pc, "Window", title, children=[Control(pc, "Text", words), yes, Control(pc, "Button", "No")])
        return yes
    fresh()
    with Program() as pc:
        pc.save.press = lambda: ask(pc)
        out = steps(pc, {"name": "Save"}, {"name": "I agree"})
        check(out["ok"] is False and out["stopped"] == {"step": 0, "why": "window_opened", "acted": True} and out["done"][0]["opened"][0]["title"] == "Overwrite?" and out["left"] == ["1: invoke I agree"] and pc.agree.pressed == 0,
              f"a box that nobody has spoken of: the row ends, and the box is in the answer ({out.get('error')})")
    fresh()
    with Program() as pc:
        pc.save.press = lambda: pc.desk.gone(pc.window)
        out = steps(pc, {"name": "Save"}, {"name": "I agree"})
        check(out["ok"] is False and out["stopped"]["why"] == "window_closed" and pc.agree.pressed == 0, "the window closes: the row ends")
    fresh()
    with Program() as pc:
        saved, single._windows = single._windows, lambda: [(h, pc.desk.title(h)) for h in (pc.window, *pc.others) if pc.desk.exists(h)]
        frames = pc.frames
        pc.frames = lambda window: frames(window) or ({c.handle: (True, True, c.name) for c in pc.all(pc.others[window])} if window in pc.others and pc.desk.exists(window) else {})
        try:
            pc.save.press = lambda: ask(pc, "Second copy", "There is one already. Another one?")
            out = steps(pc, {"name": "Save", "expect": "already"}, {"name": "Yes", "window": "Second copy"}, {"name": "I agree"})
        finally:
            single._windows = saved
        check(out["ok"] and pc.agree.ticked == 1, f"a box that was expected, and is named: the row goes on in it and after it {out.get('error', '')} {out.get('stopped')}")
    fresh()
    with Program() as pc:
        pc.desk.at = pc.window
        pc.agree.press = lambda: (pc.tick(), setattr(pc.desk, "at", pc.desk.mail))      # the person changes to another program meanwhile
        out = steps(pc, {"name": "I agree"}, {"name": "Save", "expect": "saved 1"}, window=None)
        check(out["ok"] and pc.save.pressed == 1 and out["window"] == "Document1 - Word", "without a window it is the one that was in front at the beginning, for all steps")


def test_final():
    print("what cannot be taken back is asked about alone")
    for name in ("Send", "Send now", "Delete", "Pay $20", "Submit", "Don't save", "发送", "确认付款", "提交订单", "不保存(&N)", "Place your order", "Post", "Delete Report.docx", "卸载微信"):
        fresh()
        with Program() as pc:
            city, = form(pc, "City")
            final = Control(pc, "Button", name, press=pc.saved)
            pc.root.kids.append(final)
            out = steps(pc, fill("City", "Paris"), {"name": name})
            check(out["ok"] is False and out["stopped"]["why"] == "ask_first" and out["stopped"]["acted"] is False and final.pressed == 0 and city.value == "Paris" and len(out["left"]) == 1, f"'{name}': everything before it is done, and it is not pressed")
    fresh()
    with Program() as pc:
        check(single.ui_step(automation_id="none", window=pc.window)["ok"] is False, "")
        final = Control(pc, "Button", "Send", "77", press=pc.saved)
        pc.root.kids.append(final)
        out = steps(pc, {"automation_id": "77"})
        check(out["stopped"]["why"] == "ask_first" and final.pressed == 0, "also when it is named only by its number")
        check(single.ui_step("Send", window=pc.window)["seen"] and final.pressed == 1, "in a call of its own it is pressed")
        harmless = [Control(pc, "Button", name, press=pc.saved) for name in ("Sender", "Postal code", "Deleted items", "Payment method", "Resend later")]
        pc.root.kids += harmless
        out = steps(pc, *({"name": one.name, "expect": f"saved {at}"} for at, one in enumerate(harmless, 2)))
        check(out["ok"] and all(one.pressed == 1 for one in harmless), f"words that only look like it {out.get('error', '')}")
        news = Control(pc, "CheckBox", "Send me news", ticked=1, press=lambda: setattr(news, "ticked", 1 - news.ticked) or pc.report(0x800A, news))
        pc.root.kids.append(news)
        check(steps(pc, {"name": "Send me news"})["ok"] and news.ticked == 0, "a box with such words is only a box")
    for words, final in (("Delete 3 files for good?", True), ("要删除这三个文件吗？", True), ("The file is there already.", False), ("Save changes to Untitled?", False)):
        fresh()
        with Program() as pc:
            yes = Control(pc, "Button", "Yes", press=pc.saved)
            pc.root.kids[:] = [Control(pc, "Text", words), yes, Control(pc, "Button", "No"), pc.status]
            out = steps(pc, {"name": "Yes", "expect": "saved 1"})
            check((out["ok"] is False and out["stopped"]["why"] == "ask_first" and yes.pressed == 0) if final else out["ok"], f"the Yes under '{words}'")


def test_real_input():
    print("the real mouse and keyboard stay out of it")
    fake = fresh()
    with Program() as pc:
        pc.desk.at = pc.window
        pc.root.kids.append(Control(pc, "Image", "Map", press=pc.saved))
        pc.clicked = pc.saved
        clicks, back = mouse_on(pc)
        try:
            out = steps(pc, {"name": "Map"}, {"name": "Save"})
            check(out["ok"] is False and out["stopped"]["why"] == "needs_real_input" and out["stopped"]["needs"] == "the real mouse" and out["stopped"]["acted"] is False and not clicks and pc.save.pressed == 0, f"a control that can only be clicked ({out['error']})")
            alone = single.ui_step("Map", window=pc.window)
            check(alone["ok"] and "the real mouse" in alone.get("used", "") and len(clicks) == 1, f"in a call of its own it is clicked, and the answer says with what ({alone.get('used')} {alone.get('error', '')})")
        finally:
            back()
        pc.field.GetValuePattern = pc.field.GetLegacyIAccessiblePattern = lambda: None
        out = steps(pc, fill("Name", "Ada"), {"name": "Save"})
        check(out["ok"] is False and out["stopped"].get("needs") == "the real keyboard" and pc.save.pressed == 0 and not [e for e in fake.events() if e[0] == "key"], f"a field that only takes keys ({out['error']})")


def test_the_call():
    print("a slip in the call is found before the first step")
    fresh()
    with Program() as pc:
        for what, rows in (("no steps", []), ("too many", [{"name": "I agree"}] * 11), ("no name", [{"name": "I agree"}, {"action": "invoke"}]), ("no such act", [{"name": "I agree"}, {"name": "Save", "action": "smash"}]),
                           ("a key that nobody knows", [{"name": "I agree"}, {"name": "Save", "expects": "saved"}]), ("no text", [{"name": "I agree"}, {"name": "Name", "action": "set_value"}])):
            out = steps(pc, *rows)
            check(out["ok"] is False and "Nothing was done" in out["error"] and pc.agree.pressed == 0, f"{what}: {out['error']}")
        check(steps(pc, {"name": "Save"}, window=4711)["ok"] is False, "a window that is not there")
        check(steps(pc, fill("Name", ""), {"name": "Save"})["ok"] and pc.field.value == "", "an empty text empties the field")
    check("ui_steps" in batch._NON_BATCHABLE, "not inside of a batch: the look between the rows would be left out")


def test_stop():
    print("the person stops it in the middle")
    check("ui_steps" in hands.ACTS and "ui_steps" in hands._HANDS_FIRST, "it counts as acting")
    fake, done = fresh(), {}
    with Program() as pc:
        slow = Control(pc, "Button", "Slow", press=lambda: pc.later(5, pc.saved))
        pc.root.kids.append(slow)
        thread = threading.Thread(target=lambda: done.update(out=steps(pc, {"name": "I agree"}, {"name": "Slow", "expect": "saved"}, {"name": "Save"}), at=time.perf_counter()))
        thread.start()
        time.sleep(0.8)
        at = fake.press(*STOP)
        thread.join(3)
        out = done["out"]
        check(out.get("stopped_by_person") is True and done["at"] - at < 0.3, f"the answer comes at once ({(done['at'] - at) * 1000:.0f} ms)")
        check([row["step"] for row in out["done"]] == [0] and out["stopped"] == {"step": 1, "why": "stopped", "acted": True} and out["left"] == ["2: invoke Save"] and "may have arrived" in out["note"], f"with what was done, and what is left {out['left']}")
        time.sleep(0.3)
        check(pc.save.pressed == 0, "and nothing is pressed any more")


def test_size():
    print("what the description costs")
    tool = mcp._tool_manager.get_tool("ui_steps")
    schema = json.dumps(tool.parameters, separators=(",", ":"), ensure_ascii=False)
    check(len(tool.description) < 1050 and len(schema) < 260, f"description {len(tool.description)} characters, parameters {len(schema)}")


if __name__ == "__main__":
    run(test_row, test_first_that_fails, test_fields, test_windows, test_final, test_real_input, test_the_call, test_stop, test_size)
