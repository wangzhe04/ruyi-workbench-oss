"""Keys and clicks for a window that stays behind (utils/behind.py), and pictures that take the front from nobody (utils/wincap.py). Invented windows: no message
is sent to a real one, no event leaves this process.

Run: python -X utf8 tests/smoke_behind.py [test_…]
"""

import json
import os
import sys
import threading
import time

from stop_key_fakes import HANDS, check, run
from sharing_fakes import SHARE, Desk, give, together, window
from ai_computer_control.server import mcp
from ai_computer_control.tools import keyboard, mouse, window as windows
from ai_computer_control.utils import behind, front, wincap

DOWN, UP, MOVE, PRESS, RELEASE = 0x100, 0x101, 0x200, 0x201, 0x202


class Post:
    """behind.Windows: a window at `rect` has one part inside it that lies 10 right of and 20 below its corner."""

    def __init__(self, desk, parts=None, denied=()):
        self.desk, self.parts, self.denied, self.sent, self.told_twice, self.closes = desk, parts or {}, denied, [], False, None

    def doubles(self, handle):
        return self.told_twice

    def post(self, handle, message, what, value):
        if handle not in self.desk.rows and handle not in self.parts.values():
            raise OSError("Windows did not take the message for this window (error 1400)")
        if message == self.closes:
            self.desk.rows.pop(handle)
        if handle in self.denied:
            raise OSError("this window belongs to a program with more rights than Ruyi, and Windows lets nothing through to it")
        self.sent.append((handle, message, what, value, time.monotonic()))

    def scan(self, key):
        return {0x57: 0x11, 0x25: 0x4B}.get(key, 1)

    def inside(self, handle, x, y):
        left, top, _, _ = self.desk.rect(handle)
        part = self.parts.get(handle)
        return (part, x - left - 10, y - top - 20) if part else (handle, x - left, y - top)

    def typed(self, handle):
        return self.parts.get(handle, handle)


def computer(on=False, **how):
    fake, desk = together(on=on)
    game = desk.add("My Game", "Game.exe", 77, cls="GameWindow", rect=(200, 100, 640, 480))
    desk.at = desk.word      # the person's Word lies over it
    behind.WINDOWS = post = Post(desk, **how)
    wincap._stretch, there = lambda handle, box: 1.0, desk.exists
    desk.exists = lambda handle: handle in post.parts.values() or there(handle)
    wincap._enum_matches = lambda title: [(h, r["title"]) for h, r in desk.rows.items() if title.lower() in r["title"].lower() and r["title"]]
    return fake, desk, game, post


def untouched(fake, desk):
    return not fake.log and desk.at == desk.word and not desk.brought and fake.at == (100, 100)


def test_click():
    print("a click for a covered window")
    fake, desk, game, post = computer()
    out = mouse.mouse_click(300, 250, behind="my game")
    check(out["ok"] and out["behind"] and out["window"]["handle"] == game and "look" in out["note"], f"it went to that window, and the answer says that somebody has to look ({out})")
    check([row[1] for row in post.sent] == [MOVE, PRESS, RELEASE] and {row[0] for row in post.sent} == {game}, "moved there, pressed, let go")
    check({row[3] for row in post.sent} == {150 << 16 | 100} and [row[2] for row in post.sent] == [0, 1, 0], "at the place in the window that the picture showed")
    check(post.sent[2][4] - post.sent[1][4] >= 0.04, "long enough for a game that looks once for each picture")
    check(untouched(fake, desk), "neither the pointer nor the window in front was touched")
    fake, desk, game, post = computer(parts={})
    post.parts[game] = 4242
    mouse.mouse_click(300, 250, button="right", clicks=2, behind=game)
    check([row[1] for row in post.sent] == [MOVE, 0x204, 0x205] * 2 and {row[0] for row in post.sent} == {4242} and {row[3] for row in post.sent} == {130 << 16 | 90}, "the part of the window that lies there gets it, twice, with the right button")
    fake, desk, game, post = computer()
    post.told_twice = True
    mouse.mouse_click(300, 250, clicks=3, behind=game)
    check([row[1] for row in post.sent if row[1] != MOVE] == [PRESS, RELEASE, 0x203, RELEASE, PRESS, RELEASE], "a window to which Windows tells double clicks gets one")
    post.sent.clear()
    post.closes = RELEASE
    out = mouse.mouse_click(300, 250, clicks=2, behind=game)
    check(not out["ok"] and out["closed"] and out["clicks"] == 1 and len(post.sent) == 3 and out["window"]["title"] == "My Game", f"the first click has closed it: there is no second one, and the answer says so ({out})")


def test_refused():
    print("what is not sent")
    fake, desk, game, post = computer()
    desk.add("My Game - Log", "Game.exe", 77, rect=(0, 0, 100, 100))
    desk.rows[game]["title"] = "My Game 1"
    for what, args, words in (("outside the window", dict(x=900, y=250, behind=game), "does not lie"), ("two windows with that title", dict(x=300, y=250, behind="My Game"), "2 windows"),
                              ("no such window", dict(x=300, y=250, behind="Nothing"), "no window"), ("no such handle", dict(x=1, y=1, behind=99999), "no window with the handle")):
        out = mouse.mouse_click(**args)
        check(not out["ok"] and words in out["error"], f"{what}: {out['error'][:90]}")
    check(len(mouse.mouse_click(300, 250, behind="My Game").get("candidates", [])) == 2, "with several the answer names them")
    desk.small_ones.add(game)
    check("minimized" in mouse.mouse_click(300, 250, behind=game)["error"], "a minimized window has no places")
    desk.small_ones.clear()
    for clicks in (0, 10):
        check("1 to 3" in mouse.mouse_click(300, 250, clicks=clicks, behind=game)["error"], f"{clicks} clicks: not made to another number in silence")
    check("0 to 30" in keyboard.press_key("w", behind=game, seconds=31)["error"], "nor a time that is too long")
    wincap._stretch = lambda handle, box: 1.5
    check("enlarges" in mouse.mouse_click(300, 250, behind=game)["error"] and not post.sent, "a window that Windows enlarges: nobody has measured where such a click arrives")
    wincap._stretch = lambda handle, box: 1.0
    for key in ("ctrl+s", "shift", "win+r"):
        out = keyboard.press_key(key, behind=game)
        check(out["ok"] is (key == "shift") and (out["ok"] or "Nothing was sent" in out["error"]), f"{key}: {'alone it is a key like others' if out['ok'] else 'a program asks Windows whether such keys are held'}")
    check("'behind' only" in keyboard.press_key("w", seconds=1)["error"], "holding a key belongs to this way only")
    check(untouched(fake, desk) and not [row for row in post.sent if row[1] not in (DOWN, UP)], "and nothing happened elsewhere")
    post.sent.clear()
    desk.out_of_reach = lambda handle: True
    check("more rights" in keyboard.press_key("w", behind=game)["error"] and not post.sent, "a program with more rights: said before, not after")
    fake, desk, game, post = computer(denied=())
    post.denied = (game,)
    check("more rights" in keyboard.press_key("w", behind=game)["error"], "and when Windows itself refuses")


def test_key():
    print("a key for a covered window")
    fake, desk, game, post = computer()
    began = time.monotonic()
    out = keyboard.press_key("w", behind="My Game", seconds=0.3)
    took = time.monotonic() - began
    check(out["ok"] and [row[1:3] for row in post.sent] == [(DOWN, 0x57), (UP, 0x57)] and 0.28 < took < 1.5, f"down, held, up ({took:.2f} s)")
    check(post.sent[0][3] == 0x11 << 16 | 1 and post.sent[1][3] == 0x11 << 16 | 0xC0000001, "with the numbers that a real key has")
    keyboard.press_key("left", behind=game)
    check(post.sent[2][3] == 0x4B << 16 | 0x01000001, "an arrow is an arrow and not the 4 of the number pad")
    check(untouched(fake, desk), "neither the pointer nor the window in front was touched")
    post.closes = DOWN
    out = keyboard.press_key("esc", behind=game)
    check(out["ok"] and out["closed"] and "note" not in out and out["window"]["title"] == "My Game", f"the key has closed the window: it was pressed, and that is no error ({out})")


def test_stop():
    print("the stop key while a key is held")
    fake, desk, game, post = computer()
    done = []
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("press_key").fn(key="w", behind=game, seconds=20)))
    worker.start()
    end = time.monotonic() + 3
    while not post.sent and time.monotonic() < end:
        time.sleep(0.005)
    began = time.monotonic()
    HANDS.let_go("key")
    worker.join(5)
    check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 1, "it ends at once, and the answer says who ended it")
    check([row[1] for row in post.sent] == [DOWN, UP], "and the key does not stay down")
    out = mcp._tool_manager.get_tool("mouse_click").fn(x=300, y=250, behind=game)
    check(out.get("stopped_by_person") and len(post.sent) == 2, "after it nothing is sent")
    print("a stop that the workbench writes, for example because the person has said it")
    fake, desk, game, post = computer()
    done.clear()
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("press_key").fn(key="w", behind=game, seconds=20)))
    worker.start()
    end = time.monotonic() + 3
    while not post.sent and time.monotonic() < end:
        time.sleep(0.005)
    began = time.monotonic()
    path = os.path.join(HANDS._home, "hands-stopped.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
    os.replace(path + ".tmp", path)
    worker.join(5)
    check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 0.6 and [row[1] for row in post.sent] == [DOWN, UP], f"the key that is held goes up at once ({time.monotonic() - began:.2f} s)")


def test_whose():
    print("when windows have to be handed over first")
    fake, desk, game, post = computer(on=True)
    tool = mcp._tool_manager.get_tool("press_key").fn
    desk.goes(game).goes(desk.word).types(ago=5)
    out = tool(key="w", behind=game)
    check(out.get("held_back") == "window" and out["window"]["handle"] == game and not post.sent, f"the person's game is asked for ({out.get('held_back')})")
    give(windows=[window(desk, game)])
    desk.types()      # the person types into Word at this very moment
    out = tool(key="w", behind=game)
    check(out["ok"] and len(post.sent) == 2, "handed over, it gets its key also while the person types elsewhere")
    time.sleep(0.2)      # as close to an input of Ruyi's it would count as that
    desk.goes(game)
    out = tool(key="w", behind=game)
    check(not out["ok"] and len(post.sent) == 2, f"but not while they type into it themselves ({out})")
    out = tool(key="w", behind=desk.ruyi)
    check(out.get("held_back") == "own" and len(post.sent) == 2, "and never Ruyi's own window")


class Pile:
    """What wincap asks Windows about the pile of windows. `comes`: the program fetches its window to the front when it is opened."""

    def __init__(self, front_, comes):
        self.front, self.before, self.comes, self.small, self.shown = front_, front_, comes, True, []

    def GetForegroundWindow(self):  # noqa: N802
        return self.front

    def GetWindowLongW(self, *_):  # noqa: N802
        return 0

    def SetWindowPos(self, *_):  # noqa: N802
        pass

    def ShowWindow(self, handle, how):  # noqa: N802
        self.shown.append(how)
        self.small = how == 6
        if how == 4 and self.comes:
            self.front = handle
        if how == 6:
            self.front = self.before


def test_opened_for_a_picture():
    print("a minimized window that is opened for a picture")
    _, desk = together(on=False)
    desk.rows[7] = dict(desk.rows[desk.word], title="Lab")
    old = wincap._pile, wincap._is_minimized, wincap._class_name
    try:
        for name, kind, comes, want, shown in (("an ordinary program", "Notepad", False, True, [4]), ("one that fetches itself to the front", "Odd", True, False, [4, 6]), ("an Unreal Editor", "UnrealWindow", True, False, [])):
            wincap._pile = pile = Pile(1, comes)
            wincap._is_minimized, wincap._class_name = lambda h: pile.small, lambda h: kind  # noqa: B023
            check(wincap._restore(7) is want and pile.shown == shown and pile.front == 1, f"{name}: {'opened behind' if want else 'not left open'}, and the person's window is in front ({pile.shown})")
        wincap._find_hwnd, find = lambda title: (7, "Lab - Unreal Editor"), wincap._find_hwnd
        wincap._pile = pile = Pile(1, True)
        out = wincap.capture_window("Lab")
        check(not out["ok"] and out["minimized"] and "Ask the person" in out["hint"] and "unreal_look" not in out["hint"] and not pile.shown, "the answer says what helps, and no word of a tool that is not there")
        sys.modules["ai_computer_control.unreal.tools"] = None
        try:
            check("unreal_look" in wincap.capture_window("Lab")["hint"], "with the tools for Unreal it names the way that needs no window")
        finally:
            del sys.modules["ai_computer_control.unreal.tools"]
        gui = type("Gui", (), {"IsWindowVisible": staticmethod(lambda h: True), "IsIconic": staticmethod(lambda h: pile.small), "GetWindowPlacement": staticmethod(lambda h: (0, 2 if pile.small else 3)),
                               "ShowWindow": staticmethod(lambda *a: pile.shown.append(a)), "GetWindowRect": staticmethod(lambda h: (0, 0, 9, 9)), "MoveWindow": staticmethod(lambda *a: pile.shown.append("moved"))})
        real, windows.win32gui, windows._resolve, resolve = windows.win32gui, gui, lambda title, handle: (7, []), windows._resolve
        try:
            out = windows.resize_window(5, 5, handle=7)
            check(not out["ok"] and "nothing was changed" in out["error"] and not pile.shown, f"nor is it opened to be moved ({out})")
            pile.small, wincap._class_name = False, lambda h: "Odd"
            pile.GetWindow = lambda *_: 0
            out = windows.resize_window(5, 5, handle=7)
            check(not out["ok"] and pile.shown == [4, 6] and "so it was minimized" in out["error"] and pile.front == 1, "one that was maximized behind others and came to the front: it is small now, and the answer says that")
        finally:
            windows.win32gui, windows._resolve = real, resolve
        wincap._find_hwnd = find
    finally:
        wincap._pile, wincap._is_minimized, wincap._class_name = old


if __name__ == "__main__":
    run(test_click, test_refused, test_key, test_stop, test_whose, test_opened_for_a_picture)
