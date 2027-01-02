"""Whose a window is, and what that allows (utils/sharing.py). With invented windows and replaced Windows functions: no event leaves this process, and
no window of anybody is touched.

Run: python -X utf8 tests/smoke_whose_window.py [test_…]
"""

import json
import os
import time
import types

from stop_key_fakes import ALONE, HANDS, SHARED, check, hold, run
from sharing_fakes import SHARE, Desk, Gui, choose, give, program, sharing, together, window
from program_fakes import Control
from smoke_changes import mouse_on
from ai_computer_control.server import mcp
from ai_computer_control.tools import application, dialog, keyboard, mouse, ui_step as single, ui_steps, uia, window as windows
from ai_computer_control.utils import hands, wincap


def tool(which, **args):
    return mcp._tool_manager.get_tool(which).fn(**args)


def years(desk):
    """The person has been at the computer for long enough, and only used the window in front."""
    SHARE.used.clear()
    SHARE.clock = sharing.USED_S + 1
    SHARE.glance()


def test_whose():
    print("whose a window is")
    _, desk = together()
    SHARE.refresh()
    SHARE.glance()
    check(SHARE.whose(desk.word) == "person" and SHARE.whose(desk.sheet) == "unknown", "at the start: the one in front is the person's, of the others nobody knows")
    years(desk)
    check(SHARE.whose(desk.sheet) == "free" and SHARE.whose(desk.word) == "person", "after minutes in which they did not use it, one is free")
    desk.at = desk.sheet
    SHARE.glance()
    desk.at = desk.word
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "person", "one look at it, without a click, and it is theirs for the next minutes")
    SHARE.clock += sharing.USED_S - 1
    check(SHARE.whose(desk.sheet) == "person", "just before the time is over")
    SHARE.clock += 2
    check(SHARE.whose(desk.sheet) == "free", "and after it")
    ask = desk.add("Save changes?", pid=10, owner=desk.word, cls="#32770")
    check(SHARE.whose(ask) == "person", "a dialog belongs to the window that owns it")
    menu = desk.add("", pid=10, cls="#32768", style=0x80000000)
    check(SHARE.whose(menu) == "person", "a menu to the one in front of its program")
    give(windows=[window(desk, desk.sheet)])
    SHARE.refresh()
    popup = desk.add("", "EXCEL.EXE", 40, cls="Net UI Tool Window", style=0x80000000)
    check(SHARE.whose(desk.sheet) == SHARE.whose(popup) == "given" and SHARE.whose(desk.word) == "person", "one that was handed over, with its lists, and no other")
    other = desk.add("Book2 - Excel", "EXCEL.EXE", 40)
    check(SHARE.whose(other) == "free", "another window of the same program was not handed over")
    check(SHARE.whose(desk.ruyi) == "own", "Ruyi's own")
    rows = {}
    old, windows.win32gui = windows.win32gui, Gui(desk)
    real, windows.win32process = windows.win32process, types.SimpleNamespace(GetWindowThreadProcessId=lambda h: (0, desk.process(h)))
    try:
        rows = {row["handle"]: row.get("whose") for row in windows.list_windows()["windows"]}
    finally:
        windows.win32gui, windows.win32process = old, real
    check((rows.get(desk.word), rows.get(desk.sheet), rows.get(desk.ruyi), rows.get(other)) == ("person", "given_to_you", "ruyi_chat", "free"), f"list_windows says it {rows}")


def test_watching():
    print("somebody speaks to Ruyi now and then: between two sentences nothing is refused, and it is known all the same whose the windows are")
    _, desk = together(on=False, sharing_watch=True)
    check(SHARE.refresh() is False and SHARE.watching and not SHARE.on, "the rule does not hold")
    years(desk)
    desk.at = desk.sheet
    SHARE.glance()
    desk.at = desk.word
    SHARE.glance()
    choose(sharing=True, sharing_watch=True)
    check(SHARE.refresh() is True and SHARE.whose(desk.sheet) == "person", "what they used meanwhile is theirs when it holds")
    check(SHARE.whose(desk.ruyi) == "own" and SHARE.whose(desk.mail) == "free", "and what they did not use for minutes is free: nobody has to be asked for it")
    give(windows=[window(desk, desk.sheet)])
    SHARE.refresh()
    check(SHARE.whose(desk.sheet) == "given", "handed over")
    choose(sharing=False, sharing_watch=True)
    SHARE.refresh()
    desk.at = desk.sheet
    SHARE.glance()
    time.sleep(0.05)
    desk.types()
    SHARE.glance()
    choose(sharing=True, sharing_watch=True)
    SHARE.refresh()
    check(SHARE.whose(desk.sheet) == "person", "and taken back by a key in it between two sentences")
    for what, by in (("the workbench has ended or has crashed", 999999), ("switched off", None)):
        choose(sharing=by is not None, sharing_watch=by is not None, **({"by": by, "by_since": 1} if by else {}))
        check(SHARE.refresh() is False and not SHARE.watching, f"{what}: no rule, and nobody looks any more")
    choose(sharing=False, sharing_watch=True)
    SHARE._thread, SHARE._glanced = None, sharing.ticks() - 3600      # nobody has looked for an hour
    SHARE.used.clear()
    SHARE.clock = sharing.USED_S + 1
    SHARE.refresh()
    thread = SHARE._thread
    check(thread is not None and SHARE.whose(desk.mail) == "unknown", "after a pause in which nobody looked, what was known is not believed any more")
    choose(sharing=False, sharing_watch=False)      # it ends by itself then. Running on, it would glance in the middle of the tests that follow
    thread.join(20)
    check(not thread.is_alive(), "switched off: the thread that glances ends")


def test_time_away():
    print("the time counts only while somebody is there")
    _, desk = together()
    SHARE.refresh()
    desk.types()
    now, real = [sharing.ticks()], sharing.ticks
    sharing.ticks = lambda: now[0]
    try:
        SHARE._glanced = now[0]
        for _ in range(100):
            now[0] += 1
            SHARE.glance()
        check(58 < SHARE.clock < 62, f"the person went away after a key: the time stands still a minute later ({SHARE.clock:.0f} of 100 s)")
        for _ in range(100):
            now[0] += 1
            desk.touched = now[0]
            SHARE.glance()
        check(158 < SHARE.clock < 162, "they are back: it goes on")
        before = SHARE.clock
        now[0] += 3600
        desk.touched = now[0]
        SHARE.glance()
        check(SHARE.clock - before <= 2, "an hour in which the computer slept is no hour at the computer")
    finally:
        sharing.ticks = real


def test_identity():
    print("a window is known by its number, its program and when that began")
    fake, desk = together()
    give(windows=[window(desk, desk.word, born=5.0)])
    check(keyboard.press_key("a").get("held_back") == "window", "another program has the same numbers now: not handed over")
    give(windows=[window(desk, desk.word, pid=99)])
    check(keyboard.press_key("a").get("held_back") == "window", "nor one with another process")
    give(windows=[window(desk, desk.word)])
    check(keyboard.press_key("a")["ok"], "the right one")
    for broken in ("", "{", "[]", '{"desktop": true, "windows": 5}', '{"windows": [null, {"handle": "x"}, {"handle": true, "pid": 10}]}', '{"desktop": {"at": "now"}}'):
        import os
        with open(os.path.join(HANDS._home, "hands-given.json"), "w", encoding="utf-8") as f:
            f.write(broken)
        n, out = len(fake.log), keyboard.press_key("a")
        check(out.get("held_back") == ("window" if broken.startswith('{"') else "settings") and len(fake.log) == n, f"a file with {broken[:40]!r} in it hands nothing over ({out.get('held_back')})")
    fake, _ = together(on=False)
    with open(os.path.join(HANDS._home, "hands-given.json"), "w", encoding="utf-8") as f:
        f.write("{")
    check(keyboard.press_key("a").get("ok") is True, "and without the rule nobody asks for it")


def test_taken_back():
    print("the person uses a window again that was handed over")
    fake, desk = together()
    years(desk)
    gift = window(desk, desk.sheet)
    give(windows=[gift])
    SHARE.refresh()
    desk.at = desk.sheet
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "given", "it is in front: that alone takes nothing back")
    time.sleep(0.05)
    fake.at = 1300, 100
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "given", "nor the mouse over it: the person watches")
    fake.at = 1000, 300
    SHARE.glance()
    fake.at = 1006, 304
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "given", "nor a trembling of the table")
    fake.at = 100, 1000
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "given", "nor the pointer on its way elsewhere")
    time.sleep(0.05)
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "person", "a key in it does")
    give(windows=[{**gift, "at": time.time() + 0.01}])
    SHARE.refresh()
    check(SHARE.whose(desk.sheet) == "given", "handed over once more, it is Ruyi's again")
    time.sleep(0.05)
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "given", "in the first moment the hand of the person is still there: that does not count")


def test_every_tool():
    print("a window that was not handed over: no tool does anything to it")
    acts = {"focus_window": {}, "move_window": {"x": 1, "y": 1}, "resize_window": {"width": 5, "height": 5}, "minimize_window": {}, "maximize_window": {}, "close_window": {},
            "set_window_topmost": {"topmost": True}}
    controls = [{"action": "invoke", "name": "Save"}, {"action": "toggle", "name": "I agree"}, {"action": "set_value", "name": "Name", "text": "x"}, {"action": "focus", "name": "Name"}]
    old = windows.win32gui, windows.ctypes, windows.win32process
    try:
        for state, allowed in (("person", ()), ("unknown", ()), ("free", {"move_window", "resize_window", "minimize_window", "set_window_topmost off", "invoke", "toggle", "set_value"}),
                               ("ruyi", {"move_window", "resize_window", "minimize_window", "set_window_topmost off", "close_window", "invoke", "toggle", "set_value"}),
                               ("given", {*acts, "set_window_topmost off", "invoke", "toggle", "set_value", "focus"}), ("own", ())):
            fake, _ = together()
            with program() as pc:
                desk = pc.desk
                fake.at = 100, 1000
                if state != "unknown":
                    years(desk)
                if state == "person":
                    SHARE.used[SHARE._key(desk.word)] = SHARE.clock
                if state == "ruyi":
                    SHARE.mine[SHARE._key(desk.word)] = 0
                if state == "given":
                    give(windows=[window(desk, desk.word)])
                if state == "own":
                    desk.rows[desk.word].update(program="RuyiDesktop.exe")
                SHARE.refresh()
                check(SHARE.whose(desk.word) == state, f"── {state}")
                gui = windows.win32gui = Gui(desk)
                windows.ctypes = types.SimpleNamespace(windll=types.SimpleNamespace(user32=types.SimpleNamespace(SetWindowPos=gui.SetWindowPos)))
                windows.win32process = types.SimpleNamespace(GetWindowThreadProcessId=lambda h: (0, 10))
                did, wrong = set(), []
                for name, args in [*acts.items(), ("set_window_topmost off", {"topmost": False})]:
                    gui.done.clear()
                    desk.at = desk.mail
                    try:
                        out = tool(name.split()[0], handle=desk.word, **args)
                    except Exception as e:  # noqa: BLE001
                        out = {"ok": None, "error": repr(e)}
                    if gui.done:
                        did.add(name)
                    if name not in allowed and out.get("held_back") != ("own" if state == "own" else "window"):
                        wrong.append((name, out))
                for step in controls:
                    desk.at, before = desk.mail, (pc.save.pressed, pc.agree.pressed, pc.field.pressed, pc.focus)
                    out = single.ui_step(window=desk.word, **step)
                    if (pc.save.pressed, pc.agree.pressed, pc.field.pressed, pc.focus) != before:
                        did.add(step["action"])
                        if not out.get("ok"):
                            wrong.append((step["action"], out))
                    elif out.get("held_back") != ("own" if state == "own" else "window"):
                        wrong.append((step["action"], out))
                    pc.focus = None
                check(did == set(allowed) and not wrong, f"done: {sorted(did) or 'nothing'} {wrong or ''}")
                fake.log.clear()
                desk.at, SHARE._keep = desk.word, 0
                sent = [keyboard.press_key("a"), keyboard.type_text("ab"), mouse.mouse_click(100, 100), mouse.mouse_drag(100, 100, 200, 200), mouse.scroll_at(100, 100, 2)]
                check(all(out["ok"] for out in sent) if state == "given" else not fake.log and all(out.get("held_back") for out in sent), f"the real mouse and keyboard: {'yes' if state == 'given' else 'no'} {[out.get('held_back') for out in sent]}")
    finally:
        windows.win32gui, windows.ctypes, windows.win32process = old
    left = hands.ACTS - {*acts} - {"mouse_click", "mouse_move", "mouse_drag", "mouse_scroll", "scroll_at", "type_text", "press_key", "hotkey", "key_down", "key_up", "ui_invoke", "ui_step",
                                   "ui_steps", "ocr_click", "vision_click", "act_and_verify", "launch_application", "set_clipboard", "set_clipboard_image", "unreal_do"}      # unreal_do: smoke_unreal
    check(not left, f"no tool that acts has been forgotten here {sorted(left)}")


def test_row_and_mouse():
    print("a row of steps, and a control that only the mouse can press")
    together()
    with program() as pc:
        out = ui_steps.ui_steps([{"name": "Save"}, {"name": "I agree"}], window=pc.window)
        check(out["ok"] is False and out["held_back"] == "window" and out["stopped"]["why"] == "not_yours" and out["stopped"]["acted"] is False and len(out["left"]) == 2 and pc.save.pressed == 0,
              f"the row ends and says for whom it waits {out['stopped']} {out['left']}")
        out = tool("ui_invoke", action="invoke", name="Save")
        check(out.get("held_back") == "window" and pc.save.pressed == 0, "ui_invoke as well")
        SHARE.mine[SHARE._key(pc.window)] = 0
        pc.root.kids.append(Control(pc, "Image", "Map"))
        pc.clicked = lambda: None
        clicks, back = mouse_on(pc)
        try:
            pc.desk.at = pc.window
            out = single.ui_step(name="Map", window=pc.window)
            check(out["ok"] is False and out.get("held_back") == "window" and clicks == [] and HANDS.windows.log == [], f"in a window of Ruyi's own the real mouse still is the person's {out.get('held_back')}")
            give(windows=[window(pc.desk, pc.window)])
            out = single.ui_step(name="Map", window=pc.window)
            check(out.get("held_back") is None and len(clicks) == 1, "handed over: it is clicked")
        finally:
            back()


def test_windows_of_ruyi():
    print("windows that come up because of Ruyi")
    for what, busy, related, expected in (("a step opens one", False, True, "ruyi"), ("while the person does something too, in a program that Ruyi has nothing to do with", True, False, "person")):
        fake, desk = together()
        years(desk)
        SHARE.mine[SHARE._key(desk.sheet)] = 0
        with SHARE.step("ui_step") as done:
            SHARE.controls(desk.sheet)
            new = desk.add("Insert", "EXCEL.EXE" if related else "chrome.exe", 40 if related else 77, cls="Window")
            if busy:
                time.sleep(0.06)
                desk.goes(new)
            out = done({"ok": True})
        SHARE.glance()
        check(SHARE.whose(new) == expected and bool(out.get("yours")) is (expected == "ruyi"), f"{what}: {expected} {out}")
    fake, desk = together()
    years(desk)
    SHARE.refresh()
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    desk.at = desk.sheet
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "ruyi", "in front, but untouched: still Ruyi's")
    time.sleep(0.05)
    desk.goes(desk.sheet)
    SHARE.glance()
    check(SHARE.whose(desk.sheet) == "person", "the person clicks in it: theirs from then on")
    SHARE.mine[SHARE._key(desk.mail)] = 0
    time.sleep(0.05)
    fake.at = 2000, 1300
    desk.at = desk.mail
    desk.types()
    SHARE.glance()
    check(SHARE.whose(desk.mail) == "person", "or fetches it to the front with the keyboard")


def test_launch():
    print("a program that Ruyi starts")
    fake, desk = together()
    years(desk)
    calls = []
    old = application.subprocess.Popen, application._resolve_executable, application._find_window_for_pid, sharing.parent
    application.subprocess.Popen = lambda *a, **k: calls.append(a) or types.SimpleNamespace(pid=700, poll=lambda: None)
    application._resolve_executable = lambda path: "C:\\x\\notepad.exe"
    application._find_window_for_pid = lambda pid, t: None
    sharing.parent = lambda pid: {701: 700}.get(pid, 0)
    try:
        out = application.launch_application("notepad")
        check(out["ok"] and len(calls) == 1, "it may be started without asking")
        late = desk.add("Untitled - Notepad", "notepad.exe", 701)      # a child of what was started, seconds later
        desk.at = late
        SHARE.glance()
        check(desk.at == desk.word and desk.brought == [desk.word] and SHARE.whose(late) == "ruyi", "its window comes to the front later on: it goes back behind, and is Ruyi's")
        desk.at = late
        SHARE.glance()
        check(desk.at == late and SHARE.whose(late) == "person", "it comes to the front a second time: the person has fetched it")

        fake, desk = together()
        years(desk)
        application.launch_application("notepad")
        late = desk.add("Untitled - Notepad", "notepad.exe", 700, rect=(900, 900, 400, 300))
        desk.goes(late)
        SHARE.glance()
        check(desk.at == late and desk.brought == [], "the person clicks on it before: it stays")
        fake, desk = together()
        years(desk)
        application.launch_application("notepad")
        desk.at = desk.mail
        desk.types()
        SHARE.glance()
        check(desk.at == desk.mail and desk.brought == [], "the person goes to another window of theirs meanwhile: that is left alone")
        give(desktop=True)
        application.launch_application("notepad")
        desk.at = desk.add("Untitled - Notepad", "notepad.exe", 700)
        SHARE.glance()
        check(desk.brought == [], "with the whole desktop in its hands Ruyi's window may be in front")
    finally:
        application.subprocess.Popen, application._resolve_executable, application._find_window_for_pid, sharing.parent = old


def test_front_given_back():
    print("a step beside the person brings its window to the front")
    together()
    with program() as pc:
        desk = pc.desk
        years(desk)
        pc.save.press = lambda: (pc.saved(), setattr(desk, "at", pc.window))      # many programs do that at each press
        out = single.ui_step(name="Save", window=pc.window)
        check(out["ok"] and pc.save.pressed == 1 and desk.at == desk.mail and out.get("front_given_back") is True, f"the person's window is in front again before the answer comes {out.get('front_given_back')}")
        out = single.ui_step(name="Save", window=pc.window)
        check(pc.save.pressed == 2 and desk.at == desk.mail, "at each step anew")
        pc.save.press = lambda: (pc.saved(), setattr(desk, "at", pc.window), SHARE.glance())
        out = single.ui_step(name="Save", window=pc.window)
        check(desk.at == desk.mail and out.get("front_given_back") is True, "the answer says so too when the thread that glances was faster")
        check(SHARE.whose(pc.window) == "free", "the window itself does not become anybody's by that")
        check(HANDS.windows.log == [] and SHARE.before is None, "without a key or a click, and nothing is left to put back")


def taken(desk):
    with open(os.path.join(HANDS._home, "hands-back.json"), "w", encoding="utf-8") as f:
        json.dump({"windows": [{"handle": desk.word, "pid": 10, "at": time.time() + 1}]}, f)


def test_rules_in_use():
    print("somebody has the files of the rules just when they are read for the first time")
    def first_step(name, share, seconds, **more):
        """A process that begins: the person works in the Word window, and the rule says that it is theirs."""
        fake, desk = together()
        desk.types(ago=60)
        for what in more:
            give(**more[what])
        path = os.path.join(HANDS._home, name)
        if name == "hands-back.json":
            taken(desk)
        hold(path, share, seconds)
        began = time.monotonic()
        out = keyboard.press_key("a")
        took = time.monotonic() - began
        time.sleep(max(0, seconds - took) + 0.1)      # the other one has let go by then
        return out, took, len(fake.log), fake, desk
    for share, how in ((SHARED, "readable"), (ALONE, "not readable")):
        for seconds in (0.05, 0.3, 3.0):
            out, took, sent, fake, _ = first_step("hands.json", share, seconds)
            long = share == ALONE and seconds > hands.RULES_S
            check(out.get("held_back") == ("settings" if long else "window") and sent == 0 and took < hands.RULES_S + 0.5,
                  f"the settings, {how}, for {seconds} s: nothing is done without the rule ({out.get('held_back')}, after {took:.1f} s)")
            check(keyboard.press_key("a").get("held_back") == "window" and not fake.log, "and the rule holds from then on")
    out, _, sent, fake, desk = first_step("hands-back.json", ALONE, 0.5, given={"windows": [window(Desk(), 101)]})
    check(out.get("held_back") == "window" and sent == 0, f"what the person has taken back is waited for, and that window is theirs ({out.get('held_back')})")
    out, _, _, fake, desk = first_step("hands-given.json", ALONE, 0.5, given={"desktop": True})
    check(out.get("ok") is True, f"so is what was handed over, and then it counts ({out.get('held_back')})")

    # Later on: what is there has been read before, or there was nothing yet.
    HOLD = hands.RULES_S + 1
    for what, before, change, name, then in (
            ("the rule is switched on for the first time", lambda desk: os.remove(os.path.join(HANDS._home, "hands.json")), lambda desk: choose(sharing=True), "hands.json", "window"),
            ("the person presents from now on", lambda desk: give(desktop=True), lambda desk: choose(sharing=True, presenting=True), "hands.json", "presenting"),
            ("the person takes the desktop back", lambda desk: give(desktop=True), lambda desk: give(), "hands-given.json", "window"),
            ("another process notes that a window was taken back", lambda desk: give(windows=[window(desk, desk.word)]), lambda desk: taken(desk), "hands-back.json", "window")):
        fake, desk = together()
        desk.types(ago=60)
        before(desk)
        first = keyboard.press_key("a")
        change(desk)
        hold(os.path.join(HANDS._home, name), ALONE, HOLD)
        n, out = len(fake.log), keyboard.press_key("a")
        time.sleep(HOLD - hands.RULES_S + 0.2)
        check(first.get("ok") is True and out.get("held_back") == "settings" and len(fake.log) == n, f"{what}, and somebody has the file: nothing is done ({out.get('held_back')})")
        check(keyboard.press_key("a").get("held_back") == then and len(fake.log) == n, "and it holds as soon as it can be read")
    fake, desk = together()
    give(desktop=True)
    first = keyboard.press_key("a")
    for name in ("hands.json", "hands-given.json"):
        hold(os.path.join(HANDS._home, name), ALONE, 1.0)
    began = time.monotonic()
    check(first.get("ok") is True and keyboard.press_key("a").get("ok") is True and time.monotonic() - began < 0.5, "files that have not changed are not waited for, whoever has them")


def test_two_in_one_window():
    print("never two in one window")
    fake, desk = together()
    with program() as pc:
        give(windows=[window(pc.desk, pc.window)])
        pc.desk.at = pc.window
        SHARE.refresh()
        SHARE.glance()
        fake.at = 100, 1000
        pc.desk.types()
        out = single.ui_step(name="Name", window=pc.window, action="set_value", text="x")
        check(out.get("held_back") in ("busy", "window") and pc.field.value == "", f"the person types there right now: nothing is written {out.get('held_back')}")


def test_locked():
    print("a program has locked the mouse")
    calls = []
    old = application.subprocess.Popen, application._resolve_executable, application._find_window_for_pid, dialog.ctypes
    application.subprocess.Popen = lambda *a, **k: calls.append(a) or types.SimpleNamespace(pid=700, poll=lambda: None)
    application._resolve_executable = lambda path: "C:\\x\\notepad.exe"
    application._find_window_for_pid = lambda pid, t: None
    try:
        for what, state in (("shut the pointer into its window", {"box": (0, 0, 800, 600)}), ("shut it into the lower right corner", {"box": (1500, 700, 99999, 99999)}), ("taken the pointer away on a full screen", {"vanished": True})):
            fake, desk = together()
            give(desktop=True)
            game = desk.add("MyGame", "UnrealEditor.exe", 60, rect=(0, 0, 2560, 1440))
            desk.at = game
            for key, value in state.items():
                setattr(desk, key, value)
            held = [keyboard.press_key("a"), mouse.mouse_click(100, 100), mouse.mouse_move(5, 5), application.launch_application("notepad"), tool("show_notification", title="x", message="y")]
            check(all(out.get("held_back") == "locked" for out in held) and not fake.log and not calls, f"it has {what}: no mouse, no key, no program, no message {[out.get('held_back') for out in held]}")
            SHARE.controls(desk.sheet)
            check(True, "what needs none of them goes on")
            give(windows=[window(desk, game)])
            check(keyboard.press_key("w")["ok"], "the person has handed over the game itself: play it")
            give(windows=[window(desk, desk.sheet)])
            fake.log.clear()
            check(SHARE.refresh() and mouse.mouse_click(1300, 100).get("held_back") and not fake.log, "but no other window gets the mouse meanwhile")
        fake, desk = together()
        give(desktop=True)
        desk.vanished, desk.caret = True, True
        check(keyboard.press_key("a")["ok"], "a pointer that is hidden because somebody types locks nothing")
        desk.caret = False
        desk.types(ago=30)
        time.sleep(0.05)
        check(keyboard.press_key("a")["ok"], "nor one that was left hidden, in a window that does not fill the screen")
    finally:
        application.subprocess.Popen, application._resolve_executable, application._find_window_for_pid, dialog.ctypes = old


def test_hears_the_person():
    print("the person clicks or types in a window that was given, whatever the pointer did before")
    for how, moved in (("clicks", (3, 2)), ("clicks", (60, 40)), ("clicks", (400, 300)), ("goes", (400, 300))):
        fake, desk = together()
        years(desk)
        give(windows=[window(desk, desk.sheet)])
        SHARE.refresh()
        desk.at = desk.sheet
        fake.at = 1150 - moved[0], 400 - moved[1]
        SHARE.glance()
        time.sleep(0.05)
        HANDS.at = sharing.ticks() - 0.7      # Ruyi did something shortly before
        getattr(desk, how)(desk.sheet)
        SHARE.glance()
        check(SHARE.whose(desk.sheet) == "person", f"{how}, after a movement of {moved}: theirs")
        row = json.load(open(os.path.join(HANDS._home, "hands-back.json"), encoding="utf-8"))["windows"]
        check([(one["handle"], one["pid"]) for one in row] == [(desk.sheet, 40)], "and noted for the others")
    home = HANDS._home
    _, desk = together(home=home)
    give(windows=[window(desk, desk.sheet), window(desk, desk.mail)])
    SHARE.refresh()
    check(SHARE.whose(desk.sheet) in ("person", "unknown") and SHARE.whose(desk.mail) == "given", f"another process of this component knows it as well {SHARE.whose(desk.sheet)}")
    fake, desk = together()
    give(windows=[window(desk, desk.word)])
    keyboard.press_key("a")
    time.sleep(0.06)
    check(fake.ears, "the ear of the stop key listens between two steps as long as a window is given")
    fake.person(5, 5, hands.BUTTON)
    time.sleep(0.06)
    check(not HANDS.halted and keyboard.press_key("a").get("held_back") == "window", "it hears the click: no stop, but the next key does not go into that window")
    fake, desk = together()
    give(windows=[window(desk, desk.word), window(desk, desk.sheet)])
    keyboard.press_key("a")
    choose(sharing=False, sharing_watch=True)      # the sentence is done, the next one may come in a moment
    SHARE.refresh()
    time.sleep(0.15)
    check(SHARE.watching and not SHARE.on and fake.ears, "between two sentences as well")
    fake.at = 1150, 400
    desk.at = desk.sheet      # fetched to the front and used at once, before anybody has looked which one is in front
    fake.person(5, 5, hands.BUTTON)
    time.sleep(0.06)
    choose(sharing=True, sharing_watch=True)
    SHARE.refresh()
    SHARE.glance()
    check(not HANDS.halted and SHARE.whose(desk.sheet) == "person" and SHARE.whose(desk.word) == "given", f"that window is theirs again, the other is not {SHARE.whose(desk.sheet)} {SHARE.whose(desk.word)}")
    fake, desk = together()
    give(windows=[window(desk, desk.sheet)])
    SHARE.refresh()
    desk.gone(desk.sheet)
    SHARE.glance()
    check(json.load(open(os.path.join(HANDS._home, "hands-back.json"), encoding="utf-8"))["windows"][0]["handle"] == desk.sheet, "a window that is gone is noted, too")
    fake, desk = together()
    years(desk)
    give(windows=[window(desk, desk.sheet)])
    SHARE.refresh()
    give()
    SHARE.refresh()
    check(SHARE.whose(desk.sheet) == "person", "taken back in Ruyi: the person's, not free")


def test_nothing_touched():
    print("what was refused has changed nothing")
    fake, desk = together()
    clip, old = ["a picture of the person"], (keyboard.pyperclip.copy, keyboard.pyperclip.paste, keyboard._InputMethod)
    asked = []
    keyboard.pyperclip.copy, keyboard.pyperclip.paste = clip.append, lambda: clip[-1]
    keyboard._InputMethod = lambda: asked.append(1)
    try:
        outs = [tool("type_text", text="你好"), tool("type_text", text="abc")]
        check(all(out.get("held_back") == "window" for out in outs) and clip == ["a picture of the person"] and not asked, f"neither the clipboard nor the input method {clip}")
    finally:
        keyboard.pyperclip.copy, keyboard.pyperclip.paste, keyboard._InputMethod = old
    ended = []

    class Process:
        pid = 10

        def __init__(self, pid):
            pass

        def name(self):
            return "WINWORD.EXE"

        def kill(self):
            ended.append(1)
    old = application.psutil.Process, application._request_close
    application.psutil.Process, application._request_close = Process, lambda proc: ended.append(2)
    try:
        for more in ({}, {"force": True}):
            check(tool("kill_process", pid=10, **more).get("held_back") == "window" and not ended, f"the person's Word is not ended {more}")
        SHARE.mine[SHARE._key(desk.word)] = 0
        SHARE.used.clear()
        desk.at = desk.mail
        tool("kill_process", pid=10, force=True)
        check(ended == [1], "a program of Ruyi's is")
    finally:
        application.psutil.Process, application._request_close = old
    for name in ("hands-given.json", "hands.json", "HANDS-back.json"):
        path = os.path.join(HANDS._home, name)
        outs = [tool("write_file", path=path, content="{}", allow_protected=True, append=True), tool("delete_file", path=path, allow_protected=True), tool("copy_file", source=__file__, destination=path, allow_protected=True)]
        check(all(out["ok"] is False and "only the person" in out["error"] for out in outs), f"{name}: no tool writes what the person allows {[out.get('error') for out in outs]}")
    check(tool("write_file", path=os.path.join(HANDS._home, "notes.txt"), content="x")["ok"], "other files there it does")
    out = tool("act_and_verify", action={"type": "key", "key": "a"}, settle_ms=0)
    check(out.get("held_back") == "window" and out.get("window", {}).get("handle") == desk.at, f"a refusal inside another answer is told at the top {out.get('held_back')}")


def test_not_by_itself():
    print("windows that come up beside Ruyi's work")
    fake, desk = together()
    years(desk)
    desk.at = desk.mail
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    with SHARE.step("ui_step") as done:
        SHARE.controls(desk.sheet)
        chat, ask = desk.add("Somebody", "chat.exe", 88), desk.add("Save changes?", "WINWORD.EXE", 10, owner=desk.word)
        done({"ok": True})
    check([SHARE.whose(one) for one in (chat, ask)] == ["free", "person"] or SHARE.whose(chat) != "ruyi" and SHARE.whose(ask) != "ruyi", f"a chat window and a question of the person's program are not Ruyi's {[SHARE.whose(one) for one in (chat, ask)]}")
    fake, desk = together()
    years(desk)
    with SHARE.step("launch_application") as done:
        SHARE.popping(starts=True)
        SHARE.started()
        done({"ok": True})
    book = desk.add("Report - Excel", "EXCEL.EXE", 40)
    desk.at = book
    SHARE.glance()
    check(SHARE.whose(book) == "ruyi" and desk.at == desk.word, "a document that Ruyi has opened in a program that ran already is, and it goes behind")
    fake, desk = together()
    years(desk)
    with SHARE.step("launch_application") as done:
        SHARE.popping(starts=True)
        SHARE.started(700)
        done({"ok": True})
    HANDS._created = lambda pid: 9999.0
    late = desk.add("Something else", "other.exe", 700)
    desk.at = late
    SHARE.glance()
    check(SHARE.whose(late) != "ruyi", "another program that has got the same number later is not")


def test_person_fetches():
    print("Ruyi's program is behind, and the person goes to another window of the same program")
    fake, desk = together()
    years(desk)
    theirs = desk.add("Mine - Excel", "EXCEL.EXE", 40, rect=(900, 0, 500, 800))
    desk.at = desk.word
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    for _ in range(3):
        with SHARE.step("ui_step") as done:
            SHARE.controls(desk.sheet)
            done({"ok": True})
        SHARE.glance()
        time.sleep(0.05)
        HANDS.at = float("-inf")
        desk.switches(theirs)
        SHARE.glance()
        check(desk.at == theirs and desk.brought == [], "Alt+Tab: it stays in front, after each step")
        desk.at = desk.word
        SHARE.glance()
    for what in ("stopped", "locked"):
        fake, desk = together()
        years(desk)
        SHARE.mine[SHARE._key(desk.sheet)] = 0
        with SHARE.step("ui_step") as done:
            SHARE.controls(desk.sheet)
            done({"ok": True})
        desk.at = desk.sheet
        if what == "stopped":
            HANDS._stopped = "key"
        else:
            desk.box = (900, 0, 1400, 800)
        SHARE.glance()
        check(desk.brought == [], f"{what}: Ruyi changes nothing about what is in front")
        HANDS._stopped = None


def test_small_ones_stay():
    print("a picture of a window that stands in the taskbar")
    opened, old = [], (wincap._find_hwnd, wincap._is_minimized, wincap._restore, wincap._window_rect)
    fake, desk = together()
    wincap._find_hwnd, wincap._is_minimized, wincap._restore, wincap._window_rect = lambda title: (desk.sheet, "Book1"), lambda h: True, lambda h: opened.append(h) or True, lambda h: (0, 0, 0, 0)
    try:
        out = tool("window_screenshot", title_substring="Book1")
        check("minimized" in out.get("error", "") and "hand it over" in out.get("hint", "") and not opened, f"the person's is not opened for it {out.get('error')}")
        SHARE.mine[SHARE._key(desk.sheet)] = 0
        desk.small_ones.add(desk.sheet)
        tool("window_screenshot", title_substring="Book1")
        check(opened == [desk.sheet] and SHARE.before, "Ruyi's own is, and it goes back there")
        for settings, expected in (({"on": True, "presenting": True}, []), ({"on": False}, [desk.sheet])):
            opened.clear()
            together(**settings)
            tool("window_screenshot", title_substring="Book1")
            check(opened == expected, f"{settings}: {'opened as before' if expected else 'not opened'}")
    finally:
        wincap._find_hwnd, wincap._is_minimized, wincap._restore, wincap._window_rect = old


def test_small_windows():
    print("a window that stood in the taskbar goes back there")
    fake, desk = together()
    give(windows=[window(desk, desk.sheet)])
    desk.small_ones.add(desk.sheet)
    SHARE.bringing(desk.sheet)
    desk.small_ones.discard(desk.sheet)
    desk.at = desk.sheet
    SHARE.before["since"] -= sharing.BACK_S + 1
    HANDS.at = float("-inf")
    SHARE.glance()
    check(desk.sheet in desk.small_ones and desk.at == desk.word and SHARE.before is None, "after a while without a further step")
    old = sharing.WAIT_S, sharing.FRONT_QUIET_S
    try:
        sharing.WAIT_S = 0.3
        fake, desk = together()
        give(windows=[window(desk, desk.sheet)])
        desk.types()
        try:
            SHARE.bringing(desk.sheet)
            said = None
        except hands.NotYours as e:
            said = e.said["held_back"]
        check(said == "busy", "the person types elsewhere: their window is not taken from the front")
    finally:
        sharing.WAIT_S, sharing.FRONT_QUIET_S = old


if __name__ == "__main__":
    run(test_whose, test_watching, test_time_away, test_identity, test_taken_back, test_every_tool, test_row_and_mouse, test_windows_of_ruyi, test_launch, test_front_given_back, test_rules_in_use,
        test_two_in_one_window, test_locked, test_hears_the_person, test_nothing_touched, test_not_by_itself, test_person_fetches, test_small_ones_stay, test_small_windows)
