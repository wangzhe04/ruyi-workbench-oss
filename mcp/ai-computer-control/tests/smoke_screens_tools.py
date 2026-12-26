"""Several screens, seen from the tools: a click is checked on the screen where it happened, an old place is not clicked, and no window comes to
the front because it is moved or a picture is taken of it.

The screens, the pointer, the pictures and the windows are invented (screens_fakes.py); the way in between is the real one: tool, pyautogui,
hands. No event reaches the desktop.

Run: python -X utf8 tests/smoke_screens_tools.py          (or with the names of single tests behind it)
"""

import asyncio
import os
import sys
import tempfile
import types

if sys.platform != "win32":
    print("SKIP: the hands exist on Windows only")
    raise SystemExit(0)

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))
_HOME = tempfile.mkdtemp(prefix="acc_smoke_screens_")
os.environ["WCW_DATA_DIR"] = _HOME
os.environ["ACC_STOP_KEY"] = "off"
os.environ["ACC_TOOLSETS"] = "desktop,uia,ocr,observe,vision,macro"   # the others have nothing to do with the screen

import ai_computer_control.server as server  # noqa: E402
from ai_computer_control.tools import act_and_verify, batch, capture, desktop_extra, mouse, observe, ocr, record, screen as shots, uia, window  # noqa: E402
from ai_computer_control.utils import screens, wincap  # noqa: E402
from ai_computer_control.utils.hands import HANDS, Board  # noqa: E402
from PIL import Image, ImageGrab  # noqa: E402
from screens_fakes import MAIN, TABLE, plug, screen  # noqa: E402

LEFT = TABLE["second on the left, lower and smaller"]       # the second one at (-1920, 360), 1920 x 1080, 125 %
WHITE, BLUE = (255, 255, 255), (20, 60, 200)
_FAILURES = []


def check(cond, msg):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


class Computer:
    """What stands on the screens, and what a click changes. `buttons`: rectangle -> what happens when it is clicked."""

    def __init__(self, *rows):
        self.desk, self.shown, self.buttons = plug(*rows), [], {}
        HANDS.__init__(self, Board(None), _HOME)
        mouse.pyautogui._pyautogui_win._position = lambda: self.desk.at
        ImageGrab.grab = self.grab

    # the hands
    def key(self, vk, scan, flags):
        pass

    def move(self, x, y):
        return self.desk.move(x, y)

    def mouse(self, flags, dx, dy, data):
        if flags & 0x0002:
            self.desk.click()
            for (x, y, w, h), happens in list(self.buttons.items()):
                if x <= self.desk.at[0] < x + w and y <= self.desk.at[1] < y + h:
                    happens()

    # the pictures, as Windows and Pillow give them: without all_screens only the main screen, and black beside it
    def grab(self, bbox=None, all_screens=False, **_):
        here = screens.now()
        main = here.main
        x0, y0, wide, high = here.box if all_screens else (main.left, main.top, main.right - main.left, main.bottom - main.top)
        picture = Image.new("RGB", (wide, high), (90, 90, 90))
        for (x, y, w, h), colour in self.shown:
            picture.paste(colour, (x - x0, y - y0, x - x0 + w, y - y0 + h))
        return picture if bbox is None else picture.crop((bbox[0] - x0, bbox[1] - y0, bbox[2] - x0, bbox[3] - y0))

    def draw(self, x, y, w, h, colour=WHITE):
        self.shown.append(((x, y, w, h), colour))


class Patch:
    def __init__(self, *triples):
        self.triples, self.saved = triples, []

    def __enter__(self):
        for thing, name, value in self.triples:
            self.saved.append((thing, name, getattr(thing, name)))
            setattr(thing, name, value)

    def __exit__(self, *_):
        for thing, name, value in reversed(self.saved):
            setattr(thing, name, value)


def test_checked_where_it_happened():
    print("a click is checked on the screen where it happened")
    check_it = act_and_verify.act_and_verify
    for name, x, y in (("second on the left, lower and smaller", -1000, 900), ("second above, 200 %", 500, -900), ("second on the right, 150 %", 4000, 1900),
                       ("three wide ones", -4000, 700)):
        pc = Computer(*TABLE[name])
        pc.draw(x - 40, y - 15, 80, 30)
        pc.buttons[(x - 40, y - 15, 80, 30)] = lambda: pc.draw(x - 40, y - 15, 80, 30, BLUE)
        out = check_it({"type": "click", "x": x, "y": y}, settle_ms=100)
        there = screens.now().at(x, y).number
        check(out["ok"] and out["changed_ratio"] > 0.05 and out["changed_on"] == [there] and pc.desk.clicks == [(x, y)] and "before_path" not in out,
              f"{name}: the button changes its colour, and the answer says so (ratio {out['changed_ratio']}, on {out.get('changed_on')})")

    pc = Computer(*LEFT)
    pc.buttons[(-1000, 900, 80, 30)] = lambda: pc.draw(900, 500, 300, 200)
    out = check_it({"type": "click", "x": -960, "y": 915}, settle_ms=100, return_image="diff")
    check(out["changed_ratio"] == 0 and out["changed_ratio_full"] > 0 and out["changed_on"] == [0], "a dialog that opens on the main screen is noticed, and where")
    check(out["origin"] == {"x": 888, "y": 488} and out["diff_region"]["x"] == 888, "the picture of the change lies where the dialog is")

    pc = Computer(*LEFT)
    out = check_it({"type": "click", "x": -960, "y": 915}, settle_ms=100, return_image="after")
    with Image.open(out["after_path"]) as kept:
        check(out["changed_ratio"] == out["changed_ratio_full"] == 0 and out["shots_reason"] == "no_change" and kept.size == (960, 540),
              "when nothing changes, the picture that is kept shows the screen of the click")
    check(out["origin"] == {"x": -1920, "y": 360} and (out["width"], out["height"]) == (640, 360), "and so does the one that is returned")

    pc = Computer(*LEFT)
    pc.buttons[(-1000, 900, 80, 30)] = lambda: pc.desk.rows.pop()
    out = check_it({"type": "click", "x": -960, "y": 915}, settle_ms=100)
    check(out["ok"] and out["changed_ratio"] is None and out["changed_ratio_full"] is None and out["arrangement_changed"] and "before you repeat" in out["warning"]
          and len(pc.desk.clicks) == 1, "a screen that goes meanwhile: it does not say that nothing happened")

    pc = Computer(*LEFT)
    with Patch((act_and_verify, "_foreground_rect", lambda: (-1500, 500, 600, 400))):
        pc.key = lambda vk, scan, flags: pc.draw(-1400, 600, 100, 20, BLUE)
        out = check_it({"type": "key", "key": "a"}, settle_ms=100)
    check(out["changed_ratio"] > 0 and out["region"] == (-1500, 500, 600, 400) and out["changed_on"] == [1], "typing into a window on the second screen is checked there")

    pc = Computer(MAIN)
    pc.buttons[(100, 100, 50, 50)] = lambda: pc.draw(100, 100, 50, 50)
    out = check_it({"type": "click", "x": 120, "y": 120}, settle_ms=100)
    check(out["changed_ratio"] > 0 and "changed_on" not in out and "monitor" not in out["action_result"], "with one screen the answer is what it always was")


def test_old_places():
    print("a place from an arrangement that is gone")
    pc = Computer(*LEFT)
    seen = shots.screenshot(monitor="1")
    check(seen["origin"] == {"x": -1920, "y": 360} and seen["monitor"] == 1 and seen["arrangement"] == screens.now().number, "a picture carries the number")
    check(mouse.mouse_click(-1900, 400, arrangement=seen["arrangement"])["ok"], "with it the click goes")
    pc.desk.rows, pc.desk.clicks = [MAIN], []
    acts = {"mouse_click": (100, 100), "mouse_move": (100, 100), "mouse_drag": (10, 10, 100, 100), "scroll_at": (100, 100, 3)}
    out = [getattr(mouse, name)(*args, arrangement=seen["arrangement"]) for name, args in acts.items()]
    out += [mouse.mouse_scroll(3, 100, 100, arrangement=seen["arrangement"]), mouse.mouse_click(100, 100)]
    check(all(o["ok"] is False and o["arrangement_changed"] for o in out) and pc.desk.clicks == [] and pc.desk.at != (100, 100),
          "click, move, drag and wheel are refused, with the number and without it")
    out = act_and_verify.act_and_verify({"type": "click", "x": 100, "y": 100}, arrangement=seen["arrangement"])
    check(out["ok"] is False and out["arrangement_changed"] and "Look again" in out["hint"], "act_and_verify passes it on")
    steps = [{"tool": "mouse_click", "args": {"x": 100, "y": 100, "arrangement": seen["arrangement"]}}, {"tool": "mouse_click", "args": {"x": 1, "y": 1}}]
    out = asyncio.run(batch.batch_actions(steps))
    check(out["ok"] is False and out["completed"] == 0 and pc.desk.clicks == [], "a batch stops there")
    new = shots.screenshot()["arrangement"]
    check(new != seen["arrangement"] and mouse.mouse_click(100, 100)["ok"] and mouse.mouse_click(100, 100, arrangement=new)["ok"], "after a new look it goes on")

    tools = {t.name for t in server.mcp._tool_manager.list_tools()}
    check(screens.SEES <= tools, f"every tool in the list of those that see exists {screens.SEES - tools or ''}")
    pc = Computer(*LEFT)
    out = asyncio.run(batch.batch_actions([{"tool": "screenshot", "args": {"monitor": "1"}}]))
    check(out["origin"] == {"x": -1920, "y": 360} and out["arrangement"] == screens.now().number and out["monitor"] == 1, "a picture out of a batch has all it takes to click in it")

    words = [{"text": "Send", "left": 500, "top": 500, "width": 40, "height": 20, "center": [520, 510], "line": 0}]

    async def reads(region=None, lang=None):
        pc.desk.rows = [MAIN]      # unplugged while the words are read
        return {"success": True, "words": words}
    with Patch((ocr, "_AVAILABLE", True), (ocr, "ocr_screen", reads)):
        pc.desk.clicks = []
        out = asyncio.run(ocr.ocr_click("Send"))
        check(out["ok"] is False and out["arrangement_changed"] and out["clicked"] is None and pc.desk.clicks == [], "ocr_click: a screen goes while the words are read, and nothing is clicked")
        pc.desk.rows = list(LEFT)
        out = asyncio.run(ocr.ocr_find_text("Send", click=True))
        check(out["found"] and out["clicked"] is False and out["click_error"] and pc.desk.clicks == [], "ocr_find_text(click) too")
        out = asyncio.run(ocr.ocr_click("Send"))
        check(out["ok"] and pc.desk.clicks == [(520, 510)], "and when nothing changes it is clicked")

    pc = Computer(*LEFT)
    place = {"x": -300, "y": 500, "arrangement": screens.now().number}
    steps = record._events_to_steps([(0, "click", {**place, "button": "left"}), (0.1, "scroll", {**place, "amount": 2}), (0.2, "click", {"x": 1, "y": 2, "button": "left"})])
    check([s["args"].get("arrangement") for s in steps] == [place["arrangement"]] * 2 + [None], "a recorded click carries the number of its arrangement")
    check(asyncio.run(batch.macro_run(steps, delay_ms=0))["ok"], "a macro runs with the screens it was recorded with")
    pc.desk.rows, pc.desk.clicks = [MAIN, screen("DEL41A8", -1920, 0, 1920, 1080)], []
    check(asyncio.run(batch.macro_run(steps, delay_ms=0))["ok"] is False and pc.desk.clicks == [], "and stops with others")


def test_numbers_and_answers():
    print("what the tools say about the screens")
    pc = Computer(*TABLE["three: left, main, right"])
    listed, info = desktop_extra.list_monitors(), shots.get_screen_info()
    left = next(m for m in listed["monitors"] if m["left"] < 0)
    check(listed["count"] == 3 and {k: left[k] for k in ("top", "right", "bottom", "width", "height", "primary", "scale")}
          == {"top": 0, "right": 0, "bottom": 2160, "width": 3840, "height": 2160, "primary": False, "scale": 2.25}, "list_monitors keeps its fields, with negative numbers, and knows the scaling")
    check([m["index"] for m in listed["monitors"]] == [0, 1, 2] == [m["index"] for m in info["monitors"]] and info["monitors"][0]["is_primary"]
          and info["virtual"] == {"x": -3840, "y": 0, "width": 8320, "height": 2160}, "get_screen_info says the same, and the box around all")
    del pc.desk.rows[1]
    after = {m["index"]: m["screen"] for m in desktop_extra.list_monitors()["monitors"]}
    before = {m["index"]: m["screen"] for m in listed["monitors"]}
    check(len(after) == 2 and all(before[i] == name for i, name in after.items()), "when one is unplugged, the others keep their numbers")
    kept = next(i for i in after if i != 0)
    check(shots.screenshot(monitor=kept)["ok"] and shots.screenshot(monitor=after[kept])["monitor"] == kept, "a number seen before still means the same screen, and so does its id")

    pc = Computer(*LEFT)
    with Patch((observe, "_focused_window", lambda: {"present": True, "rect": {"left": -1500, "top": 500, "width": 600, "height": 400}}), (ocr, "_AVAILABLE", False)):
        out = asyncio.run(observe.observe(include_uia=False, include_ocr=False))
        check(out["screenshot"]["origin"] == {"x": 0, "y": 0} and out["look_at"]["monitor"] == 1, "observe shows the main screen as before, and says that the window in front is on the other one")
        out = asyncio.run(observe.observe(include_uia=False, include_ocr=False, monitor=1))
        check(out["screenshot"]["origin"] == {"x": -1920, "y": 360} and "look_at" not in out, "observe(monitor=1) shows that one")
    out = mouse.mouse_click(-1000, 500)
    check(out["monitor"] == 1 and shots.screenshot()["look_at"]["monitor"] == 1, "after a click there, a picture of the main screen says where to look")

    async def words(_picture, _lang):
        return {"success": True, "text": "", "lines": [], "words": []}
    with Patch((ocr, "_AVAILABLE", True), (ocr, "_recognize", words), (ocr, "_screenshot_png", lambda region=None: b"png")):
        read, missed = asyncio.run(ocr.ocr_screen()), asyncio.run(ocr.ocr_find_text("Sent"))
        there = asyncio.run(ocr.ocr_screen(region=read["look_at"]["region"]))
    check(read["look_at"]["monitor"] == missed["look_at"]["monitor"] == 1 and there["origin"] == {"x": -1920, "y": 360} and "look_at" not in there,
          "a model that only reads words hears it too, with the region to read")

    pc = Computer(*TABLE["a gap between them"])
    out = [mouse.mouse_drag(100, 100, 2700, 500), mouse.scroll_at(2700, 500, 3), mouse.mouse_move(2700, 500), mouse.mouse_click(2700, 500)]
    check(all(o["ok"] is False and "between the screens" in o["error"] for o in out) and pc.desk.clicks == [] and pc.desk.at == (0, 0), "nothing is dragged, scrolled or clicked into the gap")
    pc.desk.beside = [30] * 9
    out = [mouse.mouse_drag(3100, 500, 3200, 600), mouse.scroll_at(3100, 500, 3)]
    check(all(o["ok"] is False and o["reached"] is False for o in out) and pc.desk.clicks == [], "a drag does not begin beside its place")


def test_controls():
    print("a control on a screen with negative coordinates")

    class Control:
        Name, ClassName, AutomationId, ControlTypeName, IsEnabled, IsOffscreen = "OK", "", "", "ButtonControl", True, False
        BoundingRectangle = types.SimpleNamespace(left=-1000, top=900, right=-920, bottom=930)

        def GetInvokePattern(self):  # noqa: N802
            raise RuntimeError("none")

    found = {"controls": [Control()], "control_types": set(), "nodes_scanned": 1, "more": False, "node_cap": False, "depth_cut": False, "skipped_offscreen": 0, "skipped_disabled": 0}
    with Patch((uia, "_AVAILABLE", True), (uia, "_root", lambda title: object()), (uia, "_locate", lambda root, **_: (found, None))):
        pc = Computer(*LEFT)
        out = uia.ui_invoke("click", name="OK")
        check(out["ok"] and out["method"] == "mouse_click_fallback" and pc.desk.clicks == [(-960, 915)] and out["monitor"] == 1, f"it is clicked in the middle ({pc.desk.clicks})")
        pc = Computer(MAIN)
        out = uia.ui_invoke("click", name="OK")
        check(out["ok"] is False and pc.desk.clicks == [], "one that no screen shows is not")


class Pile:
    """The windows, the front one first: a list of (handle, rectangle). Notes what is asked of them."""

    def __init__(self, *windows, topmost=()):
        self.windows, self.topmost, self.done = list(windows), set(topmost), []

    def names(self):
        return [handle for handle, _ in self.windows]

    def GetForegroundWindow(self):  # noqa: N802
        return self.windows[0][0]

    def GetWindow(self, handle, which):  # noqa: N802
        at = self.names().index(handle)
        return self.names()[at - 1] if at and which == 3 else None

    def ShowWindow(self, handle, how):  # noqa: N802
        self.done.append(("show", handle, how))
        self.shown()
        if how in (1, 3, 5, 9):      # these activate
            self.windows.insert(0, self.windows.pop(self.names().index(handle)))

    def SetWindowPos(self, handle, after, x, y, w, h, flags):  # noqa: N802
        self.done.append(("place", handle, after, flags))

    def GetWindowLongW(self, handle, _which):  # noqa: N802
        return 8 if handle in self.topmost else 0

    def IsWindowEnabled(self, _handle):  # noqa: N802
        return True

    def GetDpiForWindow(self, _handle):  # noqa: N802
        return self.dpi

    dpi, shown = 96, staticmethod(lambda: None)

    def WindowFromPoint(self, point):  # noqa: N802
        return next((handle for handle, (x, y, w, h) in self.windows if x <= point.x < x + w and y <= point.y < y + h), None)

    def GetAncestor(self, handle, _which):  # noqa: N802
        return handle


def test_windows_stay_where_they_are():
    print("no window comes to the front by itself")
    Computer(*LEFT)
    minimized, maximized, rects = set(), set(), {7: (-1800, 400, -1000, 1000)}
    noted = []
    gui = types.SimpleNamespace(IsZoomed=lambda h: h in maximized, IsIconic=lambda h: h in minimized, GetWindowRect=lambda h: rects[h],
                                MoveWindow=lambda h, x, y, w, height, _paint: rects.update({h: (x, y, x + w, y + height)}),
                                ShowWindow=lambda *a: noted.append(a), SetForegroundWindow=lambda *a: noted.append(a), BringWindowToTop=lambda *a: noted.append(a))
    everything = (0, 0, 2560, 1440)
    for what, mini, top, behind in (("a maximized window", False, (), 1), ("a minimized one", True, (), 5), ("one behind a window that is always on top", False, (1,), 0)):
        pile = Pile((5, everything), (1, everything), (7, everything), topmost=top)
        pile.shown = lambda: (minimized.clear(), maximized.clear())
        pile.shown()
        (minimized if mini else maximized).add(7)
        noted.clear()
        with Patch((window, "win32gui", gui), (wincap, "_pile", pile), (wincap, "_is_minimized", lambda h: h in minimized)):
            out = window.move_window(-1700, 500, handle=7)
        check(out["ok"] and out["matched"] and out["monitor"] == 1 and pile.windows[0][0] == 5 and noted == []
              and pile.done == [("show", 7, 4), ("place", 7, behind, 0x13)], f"move_window: {what} is restored behind the one it stood behind {pile.done}")
    maximized.add(7)      # and it stays so, whatever is asked of it without activating
    with Patch((window, "win32gui", gui), (wincap, "_pile", Pile((5, everything), (7, everything))), (wincap, "_is_minimized", lambda h: False)):
        window.move_window(-1700, 500, handle=7)
    check(noted == [(7, 9)], "a program that does not follow is restored as it always was")
    maximized.clear()
    with Patch((window, "win32gui", gui), (wincap, "_pile", Pile((7, everything))), (wincap, "_is_minimized", lambda h: False)):
        out = window.move_window(9000, 9000, handle=7)
        check(out["ok"] and out["monitor"] is None and "No monitor" in out["hint"], "a window that is moved to where no screen is: the answer says so")

    flags = []
    user = types.SimpleNamespace(SetWindowPos=lambda *a: flags.append(a[-1]))
    with Patch((window, "win32gui", gui), (window, "ctypes", types.SimpleNamespace(windll=types.SimpleNamespace(user32=user)))):
        window.set_window_topmost(True, handle=7)
        window.set_window_topmost(False, handle=7)
    check(len(flags) == 2 and all(f & 0x10 for f in flags), "set_window_topmost does not take the keyboard")


def test_picture_of_a_window():
    print("a picture of a window")
    pc = Computer(*LEFT)
    box = (-1800, 400, -1000, 1000)
    where = (box[0], box[1], box[2] - box[0], box[3] - box[1])
    pc.draw(*where, BLUE)
    made = []

    def prints(colour):
        return lambda hwnd, w, h: (made.append((w, h)), Image.new("RGB", (w, h), colour))[1]

    def take(pile, colour, minimized=False, tool=lambda: capture.window_screenshot("Paint", max_width=0)):
        made.clear()
        with Patch((wincap, "_pile", pile), (wincap, "_find_hwnd", lambda title: (7, "Paint")), (wincap, "_enum_matches", lambda title: [(7, "Paint")]),
                   (wincap, "_window_rect", lambda h: box), (wincap, "_frame_rect", lambda h, other: box), (wincap, "_is_minimized", lambda h: minimized),
                   (wincap, "_printwindow_bounded", prints(colour))):
            return tool()

    pile = Pile((5, (0, 0, 2560, 1440)), (7, where))
    pile.dpi = 120
    out = take(pile, WHITE)
    check(out["ok"] and out["method"] == "printwindow" and out["origin"] == {"x": -1800, "y": 400} and out["arrangement"] == screens.now().number and pile.done == [],
          "a window behind another one: the picture carries place and number, and nothing is moved")
    out = take(pile, (0, 0, 0))
    check(out["ok"] and out["method"] == "screen_crop" and out["occluded_possible"] and "covered" not in out and pile.done == [] and pile.windows[0][0] == 5,
          "one that does not draw itself but lies free is taken from the screen, and stays behind")
    pile.windows.insert(0, (6, (-1800, 400, 400, 600)))
    out = take(pile, (0, 0, 0))
    check(out["ok"] and out["covered"] == 0.5 and "focus_window(handle=7)" in out["hint"] and pile.done == [], "half covered: the answer says how much")
    pile.windows[0] = (6, where)
    out = take(pile, (0, 0, 0))
    check(out["ok"] is False and out["handle"] == 7 and "focus_window" in out["hint"] and pile.done == [], "covered completely: an error, not a picture of the other window")
    out = take(pile, (0, 0, 0), tool=lambda: shots.screenshot(window_title="Paint"))
    check(out["ok"] is False and pile.done == [] and pile.windows[0][0] == 6, "screenshot(window_title=) is the same")
    out = take(pile, WHITE, minimized=True)
    check(out["ok"] and out["restored"] and pile.windows[0][0] == 6 and pile.done == [("show", 7, 4), ("place", 7, 6, 0x13)], "a minimized one is restored behind the one in front")

    # The screen shows 125 %, the program knows nothing of it: Windows enlarges it, PrintWindow gives it small.
    pile = Pile((7, where))
    out = take(pile, WHITE)
    check(out["ok"] and out["method"] == "screen_crop" and made == [] and (out["width"], out["height"]) == (800, 600), "a window that Windows enlarges is taken from the screen")
    pile.windows.insert(0, (6, where))
    out = take(pile, WHITE)
    check(out["ok"] and out["method"] == "printwindow" and made == [(640, 480)] and (out["width"], out["height"]) == (800, 600),
          "behind another one it is drawn in its own size and enlarged, so that a pixel of the picture is one of the screen")


if __name__ == "__main__":
    tests = (test_checked_where_it_happened, test_old_places, test_numbers_and_answers, test_controls, test_windows_stay_where_they_are, test_picture_of_a_window)
    for test in tests:
        if not sys.argv[1:] or test.__name__ in sys.argv[1:]:
            test()
    HANDS.close()
    if _FAILURES:
        print(f"\nFAILED: {len(_FAILURES)} assertion(s)")
        for m in _FAILURES:
            print("  - " + m)
        raise SystemExit(1)
    print("\nOK")
