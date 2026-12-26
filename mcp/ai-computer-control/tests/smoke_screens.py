"""Several screens: where a place is, which screen is which, and when a place is too old to be clicked (utils/screens.py, pointer.py, image.py).

Without real screens: a table of arrangements that people have, and 3000 invented ones with a fixed seed, checked by properties. A place
goes into the picture and back within one pixel, never onto ground that no screen shows, never onto another screen. The Windows
functions are replaced; only the last test reads the real screens, and changes nothing.

Run: python -X utf8 tests/smoke_screens.py
"""

import base64
import io
import os
import random
import sys
import types

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))
os.environ["ACC_STOP_KEY"] = "off"

from ai_computer_control.utils import screens  # noqa: E402 — first, as in server.py
REAL = screens.WINDOWS
from ai_computer_control.utils import image, pointer  # noqa: E402
from ai_computer_control.utils.hands import HANDS  # noqa: E402
from screens_fakes import MAIN, TABLE, invented, plug, screen  # noqa: E402

HANDS._windows = object()   # an event that gets past the replaced pyautogui must fail, not reach the desktop
_FAILURES = []
COUNT, SEED = 3000, 1684


def check(cond, msg):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


def all_arrangements():
    yield from TABLE.items()
    for i, rows in enumerate(invented(SEED, COUNT)):
        yield f"invented {i}", rows


def wrong_in(test):
    """The arrangements in which `test(rows, chance)` finds something wrong: the first few, with what it says."""
    chance, wrong, seen = random.Random(SEED), [], 0
    for name, rows in all_arrangements():
        seen += 1
        said = test(rows, chance)
        if said:
            wrong.append(f"{name}: {said}")
    return (f"{seen} arrangements" + (f"; wrong in {len(wrong)}: {wrong[:3]}" if wrong else "")), not wrong


def some_points(s, chance):
    """The four corners of a screen, and three places on it."""
    yield from ((s.left, s.top), (s.right - 1, s.top), (s.left, s.bottom - 1), (s.right - 1, s.bottom - 1))
    for _ in range(3):
        yield chance.randrange(s.left, s.right), chance.randrange(s.top, s.bottom)


def with_pointer(desk):
    pointer.pyautogui = types.SimpleNamespace(moveTo=desk.move, click=desk.click, position=lambda: types.SimpleNamespace(x=desk.at[0], y=desk.at[1]))
    return desk


def test_which_screen():
    print("a place belongs to one screen, or to none")

    def one(rows, chance):
        plug(*rows)
        here = screens.now()
        left, top, width, height = here.box
        for s in rows:
            for x, y in some_points(s, chance):
                if here.at(x, y).device != s.device:
                    return f"({x},{y}) is not on {s.device}"
            if here.holding((s.left - 50, s.top - 50, s.right - s.left + 60, s.bottom - s.top + 60)).device != s.device:
                return f"a window over the whole of {s.device} is on another screen"
        for _ in range(20):
            x, y = chance.randrange(left - 30, left + width + 30), chance.randrange(top - 30, top + height + 30)
            shows = [s for s in rows if s.left <= x < s.right and s.top <= y < s.bottom]
            if (here.at(x, y) is None) != (not shows) or shows and here.at(x, y).device != shows[0].device:
                return f"({x},{y})"
        return ""
    said, good = wrong_in(one)
    check(good, f"corners, edges and any other place ({said})")


def test_picture_and_back():
    print("into the picture and back")

    def one(rows, chance):
        plug(*rows)
        here = screens.now()
        for s in rows:
            for x0, y0, wide, high in (here.box, s.rect):
                for budget in (1280, 640, 0):
                    width, height, scale = image.fitted(wide, high, budget)
                    # from the screen: where the place is in the picture that Pillow makes, and what the rule of the tools makes of it
                    x, y = next(some_points(s, chance)) if chance.random() < 0.3 else (chance.randrange(s.left, s.right), chance.randrange(s.top, s.bottom))
                    back = x0 + (x - x0) * width / wide / scale
                    if abs(back - x) > 1:
                        return f"x {x} comes back as {back:.1f} from a picture of {width} for {wide}"
                    if abs(((y - y0) * height / high / scale + y0 - y) * scale) > 1:
                        return f"y {y} is more than a pixel of the picture beside itself"
                    # from the picture: a pixel is a place on the screen, on this one, and the same pixel again
                    px, py = chance.choice((0, width - 1, chance.randrange(width))), chance.choice((0, height - 1, chance.randrange(height)))
                    x, y = round(x0 + px / scale), round(y0 + py / scale)
                    if abs((x - x0) * scale - px) > 1 or abs((y - y0) * scale - py) > 1:
                        return f"pixel ({px},{py}) comes back as another one"
                    if (x0, y0, wide, high) == s.rect and here.at(x, y) != here.at(s.left, s.top):
                        return f"pixel ({px},{py}) of the picture of one screen is on another"
        return ""
    said, good = wrong_in(one)
    check(good, f"within one pixel, and on the same screen ({said})")


def test_click():
    print("a click")

    def one(rows, chance):
        desk = with_pointer(plug(*rows))
        for s in rows:
            for x, y in some_points(s, chance):
                desk.clicks.clear()
                out = pointer.click(x, y)
                if not out["ok"] or desk.clicks != [(x, y)]:
                    return f"({x},{y}) was clicked at {desk.clicks}: {out}"
        left, top, width, height = screens.now().box
        for _ in range(12):
            x, y = chance.randrange(left - 9, left + width + 9), chance.randrange(top - 9, top + height + 9)
            if any(s.has(x, y) for s in rows):
                continue
            desk.clicks.clear()
            desk.at = was = rows[0].left + 5, rows[0].top + 5
            out = pointer.click(x, y)
            if out["ok"] or desk.clicks or desk.at != was or not out["error"]:
                return f"({x},{y}) is shown by no screen, and yet: {out}, {desk.clicks}"
        return ""
    said, good = wrong_in(one)
    check(good, f"hits the place on the screen that was meant, and nothing at all where no screen is ({said})")

    desk = with_pointer(plug(*TABLE["a gap between them"]))
    out = pointer.click(2700, 500)
    check(not out["ok"] and "between the screens" in out["error"] and [m["index"] for m in out["monitors"]] == [0, 1], "the refusal says why, and where the screens are")
    out = pointer.click(3100, 500)
    check(out["ok"] and out["monitor"] == 1, "with several screens the answer names the one that was clicked")
    desk = with_pointer(plug(MAIN))
    check("monitor" not in pointer.click(10, 10), "with one screen it says what it always said")

    desk = with_pointer(plug(*TABLE["second on the right, 150 %"]))
    desk.beside = [40]      # Windows sets the pointer down beside the place at the first move to a screen with another scaling
    out = pointer.click(3000, 700)
    check(out["ok"] and out["reached"] and desk.clicks == [(3000, 700)], "a first move that ends beside the place is done again before the click")
    desk.beside, desk.clicks, desk.at = [40] * 9, [], (0, 0)
    out = pointer.click(3000, 700)
    check(not out["ok"] and "did not land" in out["error"] and desk.clicks == [] and out["actual_x"] == 3040, "when the pointer does not get there, nothing is clicked")


def test_number():
    print("the number of the arrangement")

    def one(rows, chance):
        plug(*rows)
        number = screens.now().number
        mixed = chance.sample(rows, len(rows))
        plug(*mixed)
        if screens.now().number != number or not 100000 <= number <= 999999:
            return "it depends on the order in which Windows names the screens"
        s = chance.choice(rows)
        rest = [r for r in rows if r is not s]
        changed = {"moved": s._replace(left=s.left + 1, right=s.right + 1), "smaller": s._replace(bottom=s.bottom - 8), "scaled": s._replace(dpi=s.dpi + 24),
                   "turned": s._replace(turned=(s.turned + 180) % 360)}
        for what, other in changed.items():
            plug(*rest, other)
            if screens.now().number == number:
                return f"it stays the same: {what}"
        for what, other in {"taskbar": s._replace(work=(s.left, s.top + 48, s.right, s.bottom)), "another cable": s._replace(device=s.device.replace("UID", "UID9"))}.items():
            plug(*rest, other)
            if screens.now().number != number:
                return f"every place is where it was, and yet it changes: {what}"
        plug(*rest)
        if screens.now().number == number:
            return "it stays the same: unplugged"
        plug(*(r._replace(port=rf"\\.\DISPLAY{i + 7}") for i, r in enumerate(rows)))
        return "" if screens.now().number == number else "it depends on the names that Windows gives anew"
    said, good = wrong_in(one)
    check(good, f"is the same for the same screens in any order, and another one whenever a place can have moved ({said})")


def test_old_place():
    print("a place from another arrangement")
    left, main, right = TABLE["three: left, main, right"][1], MAIN, TABLE["three: left, main, right"][2]
    desk = with_pointer(plug(left, main, right))
    old = screens.now().number
    check(pointer.click(-500, 300, arrangement=old)["ok"], "with the present number it is clicked")
    desk.rows, desk.clicks = [main, right], []
    now = screens.now().number
    out = pointer.click(100, 100, arrangement=old)
    check(not out["ok"] and out["arrangement_changed"] and "Look again with a tool of this server" in out["hint"] and desk.clicks == [],
          "with the old one nothing is sent, although a screen shows the place, and the answer says to look again")
    check(str(now) not in str(out), "it does not name the new number: with that one the old place would go through")
    check(pointer.click(100, 100, arrangement=now)["ok"] and pointer.click(100, 100, arrangement=str(now))["ok"], "with the new one it goes on")
    check(not pointer.click(100, 100, arrangement=123456 if now != 123456 else 123457)["ok"], "an invented number is an old one")
    for filler in (0, 1, -1, 99999, 1000000, "", "latest", None):
        desk = with_pointer(plug(main))
        first = pointer.click(100, 100, arrangement=filler)
        screens.stamp({"ok": True}, screens.before("screenshot"))
        check(first["ok"] and pointer.click(100, 100, arrangement=filler)["ok"], f"what can be no number is none: {filler!r}")
        desk.rows, desk.clicks = [main, right], []
        check(not pointer.click(100, 100, arrangement=filler)["ok"] and desk.clicks == [], "then the last look counts, as without one")

    desk = with_pointer(plug(left, main, right))
    check(pointer.click(100, 100)["ok"], "without a number, and before anything was looked at, it is clicked as always")
    screens.stamp({"ok": True}, screens.before("screenshot"))
    desk.rows, desk.clicks = [main], []
    check(not pointer.click(100, 100)["ok"] and not pointer.click(100, 100)["ok"] and desk.clicks == [], "without a number the last look counts: refused, and again until somebody looks")
    screens.stamp({"ok": False}, screens.before("screenshot"))
    check(not pointer.click(100, 100)["ok"], "a look that failed is none")
    check(screens.stamp({"ok": True}, screens.before("ui_find"))["arrangement"] == screens.now().number and pointer.click(100, 100)["ok"], "after a look it goes on")
    desk.rows = [left, main, right]
    screens.stamp({"ok": True}, screens.before("screenshot"))
    check(screens.now().number == old, "the same screens plugged in again have their old number")


def test_running_numbers():
    print("the running numbers")
    a, b, c = TABLE["three: left, main, right"][1], MAIN, TABLE["three: left, main, right"][2]
    desk = plug(a, b, c)
    names = lambda: {s.number: s.id for s in screens.now().screens}  # noqa: E731
    first = names()
    check(list(first) == [0, 1, 2] and [s.rect[0] for s in screens.now().screens] == [-3840, 0, 2560], "at first they are those of Windows")
    check(len(set(first.values())) == 3 and first[1].startswith("HEC107A-") and first[0][:8] == first[2][:8] == "DEL41A8-", "the id names the model, and tells two of one model apart")
    desk.rows = [a, c]
    check(names() == {0: first[0], 2: first[2]}, "one unplugged in the middle: the others keep their numbers")
    desk.rows = [screen("NEW0001", 9000, 0, 800, 600), c, b, a]
    check(names() == {**first, 3: names()[3]}, "one more, and all named in another order: every known one has its number, the new one a new number")
    desk.rows = [b]
    try:
        image.grab_screen(monitor="2")
        said = "nothing"
    except ValueError as e:
        said = str(e)
    check("no longer connected" in said and first[2] in said and "have 1" in said, f"the picture of one that is gone is refused by name ({said})")
    desk.rows = [b._replace(device=""), c._replace(device="")]
    check(len({s.number for s in screens.now().screens}) == 2, "screens without a device path are still two")


def test_pictures():
    print("pictures")
    from PIL import Image
    grabs = []

    def grab(bbox=None, all_screens=False, **_):
        grabs.append((bbox, all_screens))
        main = screens.now().main
        return Image.new("L", (bbox[2] - bbox[0], bbox[3] - bbox[1]) if bbox else (main.right, main.bottom), 7)
    from PIL import ImageGrab
    real, ImageGrab.grab = ImageGrab.grab, grab
    try:
        for name, rows in TABLE.items():
            plug(*rows)
            here, wrong = screens.now(), []
            for s in here.screens:
                for key in (s.number, str(s.number), s.id, s.id.upper()):
                    img, info = image.grab_screen(monitor=key)
                    if grabs[-1] != ((s.left, s.top, s.right, s.bottom), not s.primary) or info["origin"] != {"x": s.left, "y": s.top} \
                            or info["monitor"] != s.number or info["arrangement"] != here.number or img.size != s.rect[2:]:
                        wrong.append((key, grabs[-1], info))
            img, info = image.grab_screen(monitor="all")
            if img.size != here.box[2:] or info["origin"] != {"x": here.box[0], "y": here.box[1]} or info["arrangement"] != here.number:
                wrong.append(("all", info))
            check(not wrong, f"{name}: each screen by number and by id, and all together {wrong[:1] or ''}")

        plug(*TABLE["second on the left, lower and smaller"])
        _, info = image.grab_screen()
        fields = image.capture_fields(Image.new("L", (2, 2), 7), info)
        check(grabs[-1] == (None, False) and fields["origin"] == {"x": 0, "y": 0} and [m["index"] for m in fields["other_monitors"]] == [1] and "look_at" not in fields,
              "without a choice it is the main screen, as before, and the answer names the other one")
        check("Only monitor 0" in fields["not_shown"] and "before you repeat it" in fields["not_shown"], "and says that what was done there is not in the picture")
        _, info = image.grab_screen(region=(-1000, 400, 200, 100))
        check(grabs[-1] == ((-1000, 400, -800, 500), True) and info["origin"] == {"x": -1000, "y": 400}, "a region with negative numbers")

        plug(*TABLE["a gap between them"])
        try:
            image.grab_screen(region=(2600, 10, 300, 100))
            said = "a picture"
        except ValueError as e:
            said = str(e)
        check("between the screens" in said, f"a region in the gap is an error, not a black picture ({said[:60]})")

        # The picture itself, not only its size: a mark on the last screen, found again in what the model gets.
        for name in ("three wide ones", "second above, 200 %", "portrait on the left"):
            plug(*TABLE[name])
            here = screens.now()
            x, y = here.screens[-1].left + 700, here.screens[-1].top + 900
            for x0, y0, wide, high in (here.box, here.screens[-1].rect):
                full = Image.new("L", (wide, high), 0)
                full.paste(255, (x - x0 - 20, y - y0 - 20, x - x0 + 20, y - y0 + 20))
                sent = image.encode_with_budget(full, max_width=1280)
                with Image.open(io.BytesIO(base64.b64decode(sent["image"]))) as small:
                    left, top, right, bottom = small.point(lambda v: 255 if v > 127 else 0).getbbox()
                found = x0 + (left + right) / 2 / sent["scale"], y0 + (top + bottom) / 2 / sent["scale"]
                check(abs(found[0] - x) * sent["scale"] <= 1 and abs(found[1] - y) * sent["scale"] <= 1,
                      f"{name}: a mark at ({x},{y}) is found there in a picture of {wide} x {high} ({found[0]:.0f},{found[1]:.0f})")

        # A screen goes while the picture is taken.
        class Shaking:
            def __init__(self, *answers):
                self.answers = list(answers)

            def screens(self):
                return self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        both, alone = [MAIN, screen("DEL41A8", 2560, 0, 1920, 1080)], [MAIN]
        plug(MAIN)
        screens.WINDOWS = Shaking(both, alone, alone, alone, alone, alone)
        img, info = image.grab_screen(monitor="all")
        check(img.size == (2560, 1440) and info["arrangement"] == screens.now().number, "a screen that goes while the picture is taken: it is taken again")
        screens.WINDOWS = Shaking(*[both, alone] * 9)
        ImageGrab.grab = lambda **_: Image.new("L", (4, 4), 7)
        try:
            image.grab_screen(monitor="all")
            said = "a picture"
        except RuntimeError as e:
            said = str(e)
        check("rearranged" in said, f"when it goes on like that, there is no picture ({said[:60]})")
    finally:
        ImageGrab.grab = real


def test_unknown():
    print("Windows says nothing about the screens")
    desk = with_pointer(plug(MAIN))
    screens.WINDOWS = types.SimpleNamespace(screens=lambda: [])
    here = screens.now()
    check(here.number is None and here.box is None and here.main is None and here.rows() == [], "there is no number then")
    check(pointer.click(5, 5, arrangement=123456)["ok"] and desk.clicks == [(5, 5)], "and a click goes as it did before there were numbers")


def test_this_computer():
    print("this computer (read only)")
    if REAL is None:
        print("  (not Windows)")
        return
    import ctypes
    user = ctypes.WinDLL("user32")
    user.GetThreadDpiAwarenessContext.restype = ctypes.c_void_p
    user.GetAwarenessFromDpiAwarenessContext.argtypes = [ctypes.c_void_p]
    aware = user.GetAwarenessFromDpiAwarenessContext(user.GetThreadDpiAwarenessContext())
    check(aware == 2 and screens.MODE.startswith("per-monitor"), f"every screen is seen in its own pixels, although pyautogui is loaded ({screens.MODE})")
    screens.WINDOWS = REAL
    here = screens.now()
    print("    " + "; ".join(f"{s.id} {s.rect} {s.dpi} dpi, turned {s.turned}, {s.port}" for s in here.screens))
    if not here.screens:
        print("  (no screen)")
        return
    box = tuple(user.GetSystemMetrics(i) for i in (76, 77, 78, 79))
    check(here.box == box, f"the box around all screens is that of Windows {box}")
    main = here.main
    check(main.primary and main.rect == (0, 0, user.GetSystemMetrics(0), user.GetSystemMetrics(1)), "the main screen begins at (0, 0)")
    check(all(s.dpi >= 96 and s.turned in (0, 90, 180, 270) and s.device for s in here.screens) and screens.now().number == here.number, "scaling, orientation and device are read, and the number stays")


if __name__ == "__main__":
    for test in (test_which_screen, test_picture_and_back, test_click, test_number, test_old_place, test_running_numbers, test_pictures,
                 test_unknown, test_this_computer):
        test()
    if _FAILURES:
        print(f"\nFAILED: {len(_FAILURES)} assertion(s)")
        for m in _FAILURES:
            print("  - " + m)
        raise SystemExit(1)
    print("\nOK")
