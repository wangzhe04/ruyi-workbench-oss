"""ui_step (tools/ui_step.py): one whole step in one call, with an invented program. No window is opened, nothing on the desktop is read or pressed.

Run: python -X utf8 tests/smoke_ui_step.py [test_…]
"""

import asyncio
import json
import threading
import time

from stop_key_fakes import HANDS, STOP, check, fresh, run
from program_fakes import Control, Program, uia_rows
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
        check(pc.looks <= 4, f"and hardly a control was asked again ({pc.looks})")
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
        walks, uia_rows.KEEP_S = pc.walks, 0.0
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
    with Program(0, True) as pc:
        step(pc, "Save")
        uia_rows._kept[pc.window].at -= 10
        pc.root.kids.remove(pc.save)
        other = Control(pc, "Button", "Save", press=pc.saved)
        pc.root.kids.insert(1, other)
        out = step(pc, "Save")
        check(out["ok"] and other.pressed == 1 and pc.save.pressed == 1, "a program that draws itself: the new page is read, and its button is pressed, not the old one")
        uia_rows._kept[pc.window].took = 5      # so large that it is not read each time
        pc.root.kids.remove(other)
        pc.root.kids.insert(1, Control(pc, "Button", "Save", press=pc.saved))
        out = step(pc, "Save")
        check(out["ok"] and other.pressed == 1 and pc.root.kids[1].pressed == 1, "a large one: the button is looked at before it is used, and then everything is read again")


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
        check(step(pc, automation_id="902")["ok"] and twins[2].pressed == 1, "or by its id")
        check(step(pc, "Delete", nth=5)["ok"] is False and sum(t.pressed for t in twins) == 2, "a number that is not there")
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
    run(test_one_call, test_kept_list, test_pages, test_choice, test_expected, test_nothing, test_values, test_mouse, test_rights, test_size)
