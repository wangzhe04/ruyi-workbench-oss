"""The person hands the desktop over, and takes it back with one touch (utils/sharing.py, utils/hands.py). With invented windows and replaced Windows
functions: no event leaves this process, and no window of anybody is touched.

Run: python -X utf8 tests/smoke_hand_over.py [test_…]
"""

import asyncio
import os
import threading
import time
import types

from stop_key_fakes import ALT, CTRL, ESC, HANDS, LIMIT, STOP, check, downs, hands, run
from sharing_fakes import SHARE, give, go_on, sharing, together, window
from ai_computer_control.tools import batch, keyboard, mouse
from ai_computer_control.utils import front, hands_win
from ai_computer_control.server import mcp


def tool(name, **args):
    out = mcp._tool_manager.get_tool(name).fn(**args)
    return asyncio.run(out) if asyncio.iscoroutine(out) else out


def looked():
    """As after a tool that shows the screen."""
    with SHARE.step("screenshot") as done:
        done({"ok": True, "arrangement": 123456})


def during(work, person, after=0.25):
    """The person does something while a tool runs. Returns when, the answer, and when it came."""
    done = {}
    thread = threading.Thread(target=lambda: done.update(out=work(), at=time.perf_counter()))
    thread.start()
    time.sleep(after)
    at = person()
    thread.join(8)
    return at, done["out"], done["at"]


def test_only_when_asked():
    print("the rules hold only where a person can hand something over")
    fake, _ = together(on=False)
    check(keyboard.press_key("a")["ok"] and len(fake.log) == 2, "without `sharing` everything is as before")
    fake, _ = together()
    refused = [keyboard.press_key("a"), keyboard.type_text("hello"), keyboard.hotkey("ctrl+s"), keyboard.key_down("shift"), mouse.mouse_click(100, 100),
               mouse.mouse_move(200, 200), mouse.mouse_drag(100, 100, 300, 300), mouse.scroll_at(100, 100, 3), mouse.mouse_scroll(3)]
    check(all(out["ok"] is False and out.get("held_back") in ("window", "desktop") and "stopped_by_person" not in out for out in refused) and fake.log == [],
          f"nothing was handed over: no key, no click, no movement {[out.get('held_back') for out in refused]}")
    check(refused[0]["window"]["title"] == "Document1 - Word" and refused[0]["window"]["pid"] == 10 and refused[0]["window"]["born"] == 1010.0,
          f"the answer names the window as the workbench needs it {refused[0]['window']}")
    check(not HANDS.halted, "and nobody has stopped anything")
    give(desktop=True)
    check(keyboard.press_key("a")["ok"] and mouse.mouse_click(100, 100)["ok"] and len(fake.log) > 4, "the person says yes: it goes on")
    give()
    looked()
    n = len(fake.log)
    check(keyboard.press_key("a").get("held_back") == "window" and len(fake.log) == n, "and no: from the next key on")


def test_one_touch():
    print("one touch of the person ends it, and it does not come back by itself")
    for what, weights in (("a key", [hands.KEY]), ("a mouse button", [hands.BUTTON]), ("a movement", [9, 14, 11])):
        fake, _ = together()
        give(desktop=True)
        at, out, came = during(lambda: mouse.mouse_drag(10, 10, 900, 700, duration=3), lambda: fake.person(*weights))
        check(out.get("person_took_over") is True and came - at < LIMIT and not downs(fake.events()) and all(row[0] <= at + LIMIT for row in fake.log),
              f"{what} in the middle of a drag: the button is up and nothing more is sent ({(came - at) * 1000:.1f} ms)")
        n = len(fake.log)
        check(all(one.get("person_took_over") for one in (keyboard.press_key("a"), mouse.mouse_click(5, 5))) and len(fake.log) == n, "it is not taken back")
        go_on()
        looked()
        check(keyboard.press_key("a")["ok"], "told to go on, it goes on: what was handed over still is")
    fake, _ = together()
    give(desktop=True)
    keyboard.key_down("shift")
    fake.person(hands.KEY)
    time.sleep(0.15)
    check(not downs(fake.events()) and HANDS.halted, "a key that Ruyi holds between two steps is up as well")


def test_between_two_steps():
    print("between two steps, while the model thinks")
    fake, _ = together()
    give(desktop=True)
    HANDS.begin()
    time.sleep(0.05)
    check(fake.ears is False, "before the first real event nobody listens")
    keyboard.press_key("a")
    time.sleep(0.06)
    fake.person(20, 20, 20)
    time.sleep(0.06)
    check(not HANDS.halted, "a movement does not count: the person may go to Ruyi's window")
    fake.person(hands.BUTTON)
    time.sleep(0.06)
    check(HANDS.halted and keyboard.press_key("a").get("person_took_over") is True, "a click in another window does")

    old, hands.AFTER_S = hands.AFTER_S, 0.2
    try:
        fake, _ = together()
        give(desktop=True)
        keyboard.press_key("a")
        time.sleep(0.5)
        check(STOP in fake.keyboard and fake.ears, "a model may think for minutes: it is still listened to, and the stop key works")
        give()
        SHARE.refresh()
        time.sleep(0.4)
        check(not fake.keyboard and not fake.ears and HANDS._watcher is None, "when it is over nobody listens any more")
        fake, desk = together()
        give(windows=[window(desk, desk.word)])
        keyboard.press_key("a")
        time.sleep(0.5)
        check(not fake.keyboard, "for a single window it ends with the time of the stop key")
    finally:
        hands.AFTER_S = old
    fake, desk = together()
    give(windows=[window(desk, desk.word)])
    keyboard.press_key("a")
    time.sleep(0.06)
    desk.at, fake.at = desk.mail, (100, 1000)
    fake.person(hands.KEY, hands.BUTTON, hands.MODIFIER)
    time.sleep(0.06)
    SHARE.glance()
    check(not HANDS.halted and fake.ears and SHARE.whose(desk.word) == "given", "with a single window in Ruyi's hands the person types on in another one: that stops nothing")
    desk.at = desk.word
    looked()
    at, out, came = during(lambda: keyboard.type_text("x" * 60, use_clipboard=False), lambda: fake.person(hands.KEY))
    check(out.get("person_took_over") is True and came - at < LIMIT, "in the middle of a step it does, wherever it is")
    go_on()
    looked()
    keyboard.key_down("shift")
    time.sleep(0.06)
    fake.person(hands.KEY)
    time.sleep(0.1)
    check(HANDS.halted and not downs(fake.events()), "and while Ruyi holds a key down, which would change what the person types")


def test_talking_to_ruyi():
    print("to talk to Ruyi is no touch")
    fake, desk = together(talk_key=[0xA5])
    give(desktop=True)
    keyboard.press_key("a")
    time.sleep(0.05)
    desk.at = desk.ruyi
    fake.person(hands.KEY, hands.KEY, hands.KEY)
    time.sleep(0.06)
    check(not HANDS.halted, "typing in Ruyi's own window")
    desk.at, fake.at = desk.word, (1700, 300)
    fake.person(hands.BUTTON)
    time.sleep(0.06)
    check(not HANDS.halted, "a click on it, while another one is still in front")
    fake.person(hands.TALK)
    time.sleep(0.06)
    check(not HANDS.halted, "the talk key")
    fake.down = {CTRL}
    fake.person(hands.MODIFIER)
    time.sleep(0.1)
    fake.person(hands.TALK)
    time.sleep(0.5)
    check(not HANDS.halted, "the talk key together with Ctrl, which goes down first")
    fake.down = set()
    fake.person(hands.MODIFIER)
    time.sleep(0.5)
    check(not HANDS.halted, "Ctrl for a moment")
    fake.down = {CTRL}
    fake.person(hands.MODIFIER)
    time.sleep(0.5)
    check(HANDS.halted, "Ctrl held down alone is a touch")
    fake.down = set()
    go_on()
    looked()
    keyboard.press_key("a")
    time.sleep(0.05)
    fake.person(hands.MODIFIER, hands.KEY)
    time.sleep(0.08)
    check(HANDS.halted, "Ctrl and a letter in another window at once")
    go_on()
    looked()
    fake.down = {0xA5}
    seen = []
    fake.anything_down = lambda but=frozenset(): seen.append(but) or bool(fake.down - but)
    check(keyboard.press_key("a")["ok"] and seen and seen[-1] == {0xA5}, "the person holds the talk key and says «go on»: that does not stop it")

    fake, _ = together(stop_key="ctrl-alt-esc")
    give(desktop=True)
    keyboard.press_key("a")
    time.sleep(0.05)
    fake.down = {CTRL, ALT}
    fake.person(hands.MODIFIER, hands.MODIFIER)
    time.sleep(0.05)
    fake.press(*STOP)
    time.sleep(0.1)
    check(HANDS._stopped == "key", "Ctrl and Alt on the way to the stop key do not count as a touch before it")

    one = hands_win.Windows.__new__(hands_win.Windows)
    kind = lambda vk, scan=0, right=False, talk=(): setattr(one, "talk", frozenset(talk)) or one._kind(vk, scan, right)  # noqa: E731
    check((kind(0x41), kind(0x11), kind(0x5B), kind(0x10, 0x36)) == (hands.KEY, *[hands.MODIFIER] * 3), "a letter, and the four that are held for others")
    check(kind(0x12, 56, True, [0xA5]) == hands.TALK and kind(0x12, 56, False, [0xA5]) == hands.MODIFIER and kind(0x12, 56, False, [0x12]) == hands.TALK
          and kind(0x10, 0x36, False, [0xA1]) == hands.TALK and kind(0x77, talk=[0x77]) == hands.TALK, "the talk key may be the right Alt alone")
    one._u = types.SimpleNamespace(GetAsyncKeyState=lambda vk: 0x8000 if vk in down else 0)
    down = {0xA5, 0x12}
    check(not one.anything_down(frozenset({0xA5})) and one.anything_down() and one.anything_down(frozenset({0xA4})) is True, "and nothing else has to be down")


def test_a_few_then_a_look():
    print("a few steps, then a look")
    fake, _ = together()
    give(desktop=True)
    done = [keyboard.press_key("a") for _ in range(sharing.BLIND + 1)]
    check(all(out["ok"] for out in done[:-1]) and done[-1].get("held_back") == "look_first" and len(fake.log) == 2 * sharing.BLIND, f"after {sharing.BLIND} steps the next one is not sent")
    check("screenshot" in done[-1]["error"], "the answer says what to do")
    looked()
    check(keyboard.press_key("a")["ok"], "after a look it goes on")
    with SHARE.step("screenshot") as after:
        after({"ok": False, "error": "x"})
    SHARE.blind = sharing.BLIND
    check(keyboard.press_key("a").get("held_back") == "look_first", "a look that failed is none")

    looked()
    out = tool("batch_actions", actions=[{"tool": "press_key", "args": {"key": "a"}}] * (sharing.BLIND + 3), on_error="continue")
    check(out["ok"] is False and out["completed"] == sharing.BLIND and "without a look" in out["error"] and out["held_back"] == "look_first", "a batch ends there too, also with on_error=continue")

    real, batch.mcp._tool_manager.get_tool("screenshot").fn = batch.mcp._tool_manager.get_tool("screenshot").fn, _picture
    try:
        press, shot = {"tool": "press_key", "args": {"key": "a"}}, {"tool": "screenshot", "args": {}}
        SHARE.blind = 0
        tool("batch_actions", actions=[press] * 3 + [shot] + [press] * 4)
        check(SHARE.blind == 7, "a picture in the middle of a batch does not show what came after it")
        tool("batch_actions", actions=[press, shot])
        check(SHARE.blind == 0, "one at its end does")
    finally:
        batch.mcp._tool_manager.get_tool("screenshot").fn = real


def _picture():
    with SHARE.step("screenshot") as done:
        return done({"ok": True, "arrangement": 123456})


def test_the_person_is_busy():
    print("the person has the mouse at this moment")
    old = sharing.WAIT_S
    try:
        sharing.WAIT_S = 0.4
        fake, desk = together()
        give(desktop=True)
        stop = threading.Event()

        def typing():
            while not stop.is_set():
                desk.types()
                time.sleep(0.02)
        thread = threading.Thread(target=typing)
        thread.start()
        out = keyboard.press_key("a")
        check(out.get("held_back") == "busy" and fake.log == [], "Ruyi waits, and then says so instead of pushing in")
        sharing.WAIT_S = 5
        threading.Timer(0.3, stop.set).start()
        began = time.perf_counter()
        out = keyboard.press_key("a")
        check(out["ok"] and time.perf_counter() - began > sharing.QUIET_S, "as soon as the person rests it begins")
        thread.join()
    finally:
        sharing.WAIT_S = old


def test_ruyis_own_window():
    print("Ruyi does not act in its own window")
    fake, desk = together()
    give(desktop=True)
    desk.at = desk.ruyi
    check(keyboard.press_key("enter").get("held_back") == "own" and mouse.mouse_click(1700, 300).get("held_back") == "own" and fake.log == [], "no key and no click, also with the whole desktop in its hands")
    for title, cls, program, its in (("Ruyi Workbench - Google Chrome", "Chrome_WidgetWin_1", "chrome.exe", True), ("如意 · Tower AI · 对话", "Chrome_WidgetWin_1", "msedge.exe", True),
                                     ("x", "Window", "RuyiDesktop.exe", True), ("如意工作台 说明.docx - Word", "OpusApp", "WINWORD.EXE", False),
                                     ("如意算盘 - Google Chrome", "Chrome_WidgetWin_1", "chrome.exe", False)):
        check(SHARE.own(desk.add(title, program, 70 + len(title), cls=cls)) is its, f"{title!r}: {'its own' if its else 'another one'}")


def test_released_when_refused():
    print("in the middle of a shortcut the window changes")
    fake, desk = together()
    give(windows=[window(desk, desk.word)])
    real, count = fake.key, []

    def key(vk, scan, flags):
        real(vk, scan, flags)
        count.append(vk)
        if len(count) == 1:
            desk.at = desk.mail
    fake.key = key
    out = keyboard.hotkey("ctrl+s")
    check(out["ok"] is False and not downs(fake.events()) and 0x53 not in count, f"Ctrl does not stay down, and the S is not sent {out.get('held_back') or out.get('error')}")


def test_put_back():
    print("afterwards the pointer and the window in front are where they were")
    def work():
        fake, desk = together()
        give(desktop=True)
        desk.goes(desk.mail).types(ago=5)
        before = fake.at
        mouse.mouse_click(1000, 100)
        desk.at = desk.sheet
        SHARE.glance()
        return fake, desk, before
    fake, desk, before = work()
    check(fake.at == (1000, 100) and SHARE.before, "while it lasts nothing is put back")
    give()
    SHARE.refresh()
    SHARE.glance()
    check(fake.at == before and desk.at == desk.mail, f"when it is over everything is {fake.at} {desk.at}")
    fake, desk, before = work()
    time.sleep(0.1)
    desk.types()
    give()
    SHARE.refresh()
    SHARE.glance()
    check(fake.at == (1000, 100) and desk.at == desk.sheet and SHARE.before is None, "the person has gone on already: it stays as they have it")
    fake, desk, before = work()
    fake.person(hands.KEY)
    time.sleep(0.1)
    give()
    SHARE.refresh()
    SHARE.glance()
    check(fake.at == (1000, 100), "after a stop nothing is moved any more, not even back")
    fake, desk, before = work()
    HANDS.close()
    SHARE.close()
    check(fake.at == before and desk.at == desk.mail, "the process ends: put back as well")


def test_forgotten():
    print("the workbench never says that it is over")
    fake, desk = together()
    give(desktop=True)
    keyboard.press_key("a")
    now, real = sharing.ticks, sharing.ticks
    sharing.ticks = lambda: real() + hands.HANDED_S - 5
    try:
        SHARE.glance()
        check(SHARE.desktop, "minutes later it still holds")
        sharing.ticks = lambda: real() + hands.HANDED_S + 5
        SHARE.glance()
        SHARE._rows = None, None, None
        SHARE.refresh()
        looked()
        check(not SHARE.desktop and keyboard.press_key("a").get("held_back") == "window", "ten minutes without a step, and it has ended by itself")
        path = os.path.join(HANDS._home, "hands-given.json")
        give(desktop=True, note="again")
        check(os.path.exists(path) and SHARE.refresh() and SHARE.desktop, "handed over anew, it holds again")
    finally:
        sharing.ticks = now


def test_while_ruyi_runs():
    print("the rules end with the Ruyi that has set them, and an old gift does not count")
    alive, old = {4321}, sharing.runs
    sharing.runs = lambda pid, since=None: pid in alive and since == 1000.5
    try:
        for word in ("sharing", "presenting"):
            fake, _ = together(on=word == "sharing", **({"presenting": True} if word == "presenting" else {}), by=4321, by_since=1000.5)
            check(keyboard.press_key("a").get("held_back") == ("desktop" if word == "sharing" else "presenting") or keyboard.press_key("a").get("held_back") == "window", f"{word}: while it runs")
            alive.clear()
            SHARE._runs = float("-inf"), True
            check(keyboard.press_key("a")["ok"], f"{word}: it is closed, and other programs use the component as they always did")
            alive.add(4321)
            SHARE._runs = float("-inf"), False
            check(keyboard.press_key("a").get("held_back"), f"{word}: it runs again")
    finally:
        sharing.runs = old
    check(sharing.runs(os.getpid()) and not sharing.runs(os.getpid(), 5.0) and not sharing.runs(2 ** 22 + 1), "a number that belongs to another process by now is not it")
    fake, _ = together()
    give(desktop={"at": 5.0})
    check(keyboard.press_key("a").get("held_back"), "a file from last week hands nothing over")


def test_back_to_the_person():
    print("the person was typing, and Ruyi needs the keyboard in a window that it was given")
    fake, desk = together()
    give(windows=[window(desk, desk.sheet)])
    desk.types(ago=5)

    def step():
        SHARE.bringing(desk.sheet)
        desk.at = desk.sheet
        return keyboard.press_key("a")
    check(step()["ok"], "it rests for some seconds: Ruyi takes the front and types")
    SHARE.glance()
    check(desk.at == desk.sheet, "not at once: the next step may follow")
    time.sleep(sharing.SOON_S + 0.1)
    HANDS._busy += 1
    SHARE.glance()
    check(desk.at == desk.sheet, "nor while a batch waits between two steps")
    HANDS._busy -= 1
    SHARE.glance()
    check(desk.at == desk.word, "then the person's window is in front again, before they type on")
    out = keyboard.press_key("b")
    check(out.get("held_back") == "window" and "batch_actions" in out.get("hint", ""), "a single key now would go into their window: refused, with the way to do it")
    fake, desk = together()
    give(windows=[window(desk, desk.sheet)])
    desk.types(ago=sharing.AWAY_S + 5)
    step()
    time.sleep(sharing.SOON_S + 0.1)
    SHARE.glance()
    check(desk.at == desk.sheet, "nobody was typing: it may stay until the work is over")
    fake, desk = together()
    give(desktop=True)
    desk.types(ago=5)
    mouse.mouse_click(1000, 100)
    desk.at = desk.sheet
    SHARE.before["since"] = HANDS.at = -1e9
    SHARE.glance()
    check(desk.at == desk.sheet and SHARE.before, "with the whole desktop in its hands the front stays, however long the model thinks: its next key is meant for that window")


if __name__ == "__main__":
    run(test_only_when_asked, test_one_touch, test_between_two_steps, test_talking_to_ruyi, test_a_few_then_a_look, test_the_person_is_busy, test_ruyis_own_window,
        test_released_when_refused, test_put_back, test_forgotten, test_while_ruyi_runs, test_back_to_the_person)
