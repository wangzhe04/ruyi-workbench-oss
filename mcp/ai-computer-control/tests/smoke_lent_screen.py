"""A screen that the person lends to Ruyi, and "I am presenting" (utils/sharing.py), on thousands of invented arrangements of screens. No screen is
read, no event leaves this process, and no window of anybody is touched.

Run: python -X utf8 tests/smoke_lent_screen.py [test_…]
"""

import asyncio
import random
import threading
import time
import types

from PIL import Image, ImageGrab

from stop_key_fakes import HANDS, check, downs, hands, run
from sharing_fakes import SHARE, Desk, choose, give, program, sharing, together, window
from screens_fakes import MAIN, TABLE, invented, plug
import front_fakes
from ai_computer_control.server import mcp
from ai_computer_control.tools import audio, browser, keyboard, mouse, ocr, screen, ui_step as single
from ai_computer_control.utils import screens
from ai_computer_control.utils.image import grab_screen

LEFT = TABLE["second on the left, lower and smaller"]      # the second one at (-1920, 360), 1920 x 1080, 125 %


def tool(which, **args):
    out = mcp._tool_manager.get_tool(which).fn(**args)
    return asyncio.run(out) if asyncio.iscoroutine(out) else out


def refused(work, *args, **kwargs):
    """Why sharing.py refuses this, or None."""
    try:
        work(*args, **kwargs)
        return None
    except hands.NotYours as e:
        return e.said["held_back"]


def lend(number=1, **more):
    """The person lends this screen as the screens are now."""
    here = screens.now()
    give(screen={"id": next(s for s in here.screens if s.number == number).id, "arrangement": here.number}, **more)
    SHARE.refresh()
    return next(s for s in here.screens if s.number == number)


def test_fitted():
    print("a window goes completely onto the screen")
    chance, bad, moved = random.Random(7), [], 0
    for _ in range(20000):
        work = chance.randrange(-8000, 8000), chance.randrange(-4000, 4000)
        work = *work, work[0] + chance.randrange(800, 5200), work[1] + chance.randrange(600, 2600)
        rect = chance.randrange(-9000, 9000), chance.randrange(-5000, 5000), chance.randrange(100, 6000), chance.randrange(50, 3000)
        x, y, width, height = there = sharing.fitted(rect, work)
        inside = work[0] <= x and work[1] <= y and x + width <= work[2] and y + height <= work[3]
        size = (width == rect[2] or rect[2] > work[2] - work[0] == width) and (height == rect[3] or rect[3] > work[3] - work[1] == height)
        near = (x == rect[0] or x == work[0] or x + width == work[2]) and (y == rect[1] or y == work[1] or y + height == work[3])
        moved += there != rect
        if not (inside and size and near and sharing.fitted(there, work) == there):
            bad.append((rect, work, there))
    check(not bad and moved > 1000, f"20000 windows: inside, as large as before where there is room, moved no further than needed, and only once {bad[:2]}")


def test_any_arrangement():
    print("thousands of arrangements: the real mouse only where it may go, and nothing after a change")
    chance, count, wrong = random.Random(11), dict.fromkeys(("arrangements", "points", "allowed", "windows", "changes", "pictures"), 0), []
    _, desk = together()
    # What is read again at each step costs more than all the rest; here it is as the file says it.
    row = {}
    SHARE.refresh()
    SHARE.refresh = lambda: SHARE.on
    SHARE.glance = lambda: None
    old, sharing.LOCK_S = sharing.LOCK_S, 1000      # nobody locks the mouse here
    SHARE._locked = sharing.ticks(), 0
    try:
        for rows in invented(4, 5200):
            plug(*rows)
            here = screens.now()
            if len(here.screens) < 2:
                continue
            count["arrangements"] += 1
            lent = chance.choice([s for s in here.screens if not s.primary])
            desk.over.clear()
            desk.rows.clear()

            def put(title, pid, on=None):
                s = on or chance.choice(here.screens)
                width, height = chance.randrange(200, 1200), chance.randrange(150, 900)
                return desk.add(title, f"{title}.exe", pid, rect=(chance.randrange(s.left - 100, s.right - 100), chance.randrange(s.top - 50, s.bottom - 100), width, height))
            theirs, given, ours, there = put("theirs", 10), put("given", 20), put("ours", 30), put("ours too", 40, lent)
            chance.shuffle(desk.over)
            desk._at = theirs
            SHARE.mine = {(ours, 30): 0, (there, 40): 0}
            SHARE.used, SHARE.clock = {(theirs, 10): 0.0}, 0.0
            row = {"screen": {"id": lent.id, "arrangement": here.number}, "windows": [{"handle": given, "pid": 20, "at": 1}]}
            SHARE._row = row
            SHARE._understand(None)
            for _ in range(12):
                s = chance.choice(here.screens)
                point = chance.randrange(s.left, s.right), chance.randrange(s.top, s.bottom)
                under = desk.under(*point)
                rect = desk.rows[under]["rect"] if under else (0, 0, 1, 1)
                may = under == given or under in (ours, there) and lent.has(*point) and lent.shared(rect) >= 0.9 * rect[2] * rect[3]
                said = refused(SHARE.real, under, point)
                count["points"] += 1
                count["allowed"] += said is None
                if (said is None) != may:
                    wrong.append(("point", point, under, said))
            # a window that a program of Ruyi's opens, anywhere
            new = put("new", 30)
            SHARE._settled.clear()
            SHARE.mine[new, 30] = 0
            SHARE._settle(new)
            x, y, width, height = desk.rows[new]["rect"]
            left, top, right, bottom = lent.work
            count["windows"] += 1
            if not (left <= x and top <= y and x + width <= right and y + height <= bottom) or refused(SHARE.real, new, (x + width // 2, y + height // 2)):
                wrong.append(("window", desk.rows[new]["rect"], lent.work))
            # pictures
            s = chance.choice(here.screens)
            width, height = chance.randrange(1, s.right - s.left), chance.randrange(1, s.bottom - s.top)
            piece = chance.randrange(s.left, s.right - width), chance.randrange(s.top, s.bottom - height), width, height
            if chance.random() < 0.5:      # one that reaches over an edge of the lent screen, or just does not
                piece = lent.left + chance.randrange(-40, 40), lent.top + chance.randrange(-40, 40), lent.right - lent.left - chance.randrange(80), lent.bottom - lent.top - chance.randrange(80)
                width, height = piece[2:]
            x, y, w, h = desk.rows[given]["rect"]
            may = lent.left <= piece[0] and lent.top <= piece[1] and piece[0] + width <= lent.right and piece[1] + height <= lent.bottom or x <= piece[0] and y <= piece[1] and piece[0] + width <= x + w and piece[1] + height <= y + h
            count["pictures"] += 1
            if (refused(SHARE.sees, piece, here) is None) != may:
                wrong.append(("picture", piece, lent.rect))
            # one is unplugged, moved, turned or scaled
            change = chance.choice(("gone", "another gone", "moved", "scaled", "work"))
            changed = list(rows)
            at = next(i for i, one in enumerate(rows) if one.device == lent.device)
            other = next(i for i, one in enumerate(rows) if one.device != lent.device)
            if change == "gone":
                del changed[at]
            elif change == "another gone":
                del changed[other]
            elif change == "moved":
                changed[at] = rows[at]._replace(top=rows[at].top + 1, bottom=rows[at].bottom + 1)
            elif change == "scaled":
                changed[at] = rows[at]._replace(dpi=rows[at].dpi + 24)
            else:      # the taskbar goes to another side: no place on the screen has changed
                changed[at] = rows[at]._replace(work=(rows[at].left, rows[at].top + 40, rows[at].right, rows[at].bottom))
            plug(*changed, again=False)
            count["changes"] += 1
            middle = (desk.rows[there]["rect"][0] + 1, desk.rows[there]["rect"][1] + 1)
            said = refused(SHARE.real, there, middle), refused(SHARE.controls, there), refused(SHARE.pointer), refused(SHARE.controls, given)
            if change == "work":
                if said[1] is not None or said[2] is not None:
                    wrong.append((change, said))
            elif said != ("screen", "screen", None, None):      # the pointer may still go to the window that was given
                wrong.append((change, said))
            SHARE.gifts.clear()
            if change != "work" and refused(SHARE.pointer) != "screen":
                wrong.append((change, "pointer"))
            if len(wrong) > 5:
                break
    finally:
        sharing.LOCK_S = old
        del SHARE.refresh, SHARE.glance
    check(count["arrangements"] >= 3000 and not wrong, f"{count} {wrong[:3]}")
    check(count["allowed"] > 2000 and count["points"] - count["allowed"] > 2000, "both answers came often enough to mean something")


def test_the_same_screen():
    print("the screen is known by its device")
    fake, desk = together()
    plug(*LEFT)
    lent = lend()
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    desk.rows[desk.sheet]["rect"] = (-1500, 500, 800, 600)
    desk.over = [desk.sheet, *desk.over]
    check(mouse.mouse_click(-1200, 700)["ok"] and fake.at == (-1200, 700), "on the lent screen the mouse goes into Ruyi's window without asking for it")
    plug(*[row._replace(port=rf"\\.\DISPLAY{9 - at}") for at, row in enumerate(reversed(LEFT))], again=False)
    check(SHARE.lent() and SHARE.lent().device == lent.device, "Windows numbers the screens anew: it still is this one")
    other = LEFT[1]._replace(device=LEFT[1].device.replace("CMN1652", "XYZ0001"))
    plug(LEFT[0], other, again=False)
    fake.log.clear()
    check(SHARE.lent() is None and mouse.mouse_click(-1200, 700).get("held_back") == "screen" and not fake.log, "another screen in the same place was not lent")
    plug(*LEFT, again=False)
    check(SHARE.lent() is not None, "the old one again, as it was: it goes on")
    out = keyboard.press_key("a")
    check(out.get("held_back") == "window", "the keyboard goes to the window in front, and that one is the person's")
    fake.at = -1200, 700
    desk.rows[desk.sheet]["rect"] = (-300, 500, 800, 600)
    check(mouse.mouse_click(-100, 700).get("held_back") == "window", "a window of Ruyi's that lies on both screens is not on the lent one")


def test_unplugged_while_it_acts():
    print("the screen is unplugged in the middle of a drag")
    fake, desk = together()
    plug(*LEFT)
    lend()
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    desk.rows[desk.sheet]["rect"] = (-1900, 400, 1800, 900)
    done = {}
    thread = threading.Thread(target=lambda: done.update(out=mouse.mouse_drag(-1800, 500, -200, 1200, duration=1.5)))
    thread.start()
    time.sleep(0.4)
    held = downs(fake.events())
    plug(MAIN, again=False)
    at = time.perf_counter()
    thread.join(4)
    out = done["out"]
    check(held and out["ok"] is False and out.get("held_back") == "screen" and not downs(fake.events()) and time.perf_counter() - at < 0.5, f"the button is up at once, and nothing goes on on the other screen {out.get('held_back')} {out.get('error', '')[:60]}")
    check(not HANDS.halted, "that is no stop: when the screen is there again, or was lent anew, it may go on")


def test_pictures():
    print("pictures show the lent screen, and only that")
    _, desk = together()
    plug(*LEFT)
    taken, old = [], ImageGrab.grab

    def grab(bbox=None, all_screens=False, **_):
        taken.append(bbox or (0, 0, 2560, 1440))
        left, top, right, bottom = taken[-1]
        return Image.new("RGB", (right - left, bottom - top), (90, 120, 150))
    ImageGrab.grab = grab
    reads = ocr._AVAILABLE, ocr._run_ocr_loader

    async def read(load, *_):      # Windows has no words to say about a picture without any
        load()
        return {"success": True, "text": "", "words": [], "lines": []}
    ocr._AVAILABLE, ocr._run_ocr_loader = True, read
    try:
        lent = lend(windows=[window(desk, desk.sheet)])
        box = (lent.left, lent.top, lent.right, lent.bottom)
        for name, args in (("screenshot", {}), ("screenshot", {"monitor": "all"}), ("screenshot", {"monitor": "1"}), ("observe", {"include_uia": False, "include_ocr": False}), ("ocr_screen", {}),
                           ("act_and_verify", {"action": {"type": "wait"}, "settle_ms": 0})):
            taken.clear()
            try:
                out = tool(name, **args)
            except TypeError as e:
                out = {"error": str(e)}
            check(taken != [] and all(one == box for one in taken) or name == "act_and_verify" and all(one == box for one in taken), f"{name} {args}: {set(taken) or 'none'} {out.get('error', '')[:80]}")
        shot = tool("screenshot")
        check(shot["origin"] == {"x": -1920, "y": 360} and shot["monitor"] == lent.number and "person's" in shot["not_shown"] and "other_monitors" not in shot, f"the answer says which one it is {shot['origin']}")
        taken.clear()
        check(tool("screenshot", monitor="0").get("held_back") == "not_lent" and tool("screenshot_region", x=0, y=0, width=100, height=100).get("held_back") == "not_lent" and not taken, "the person's screen is not looked at")
        check(tool("screenshot_region", x=950, y=100, width=100, height=100)["ok"], "a piece of a window that was given is")
        SHARE.used[SHARE._key(desk.mail)] = SHARE.clock
        check(refused(SHARE.shows, desk.mail) == "not_lent" and refused(SHARE.shows, desk.sheet) is None, "and pictures of single windows go by the same rule")
        read = []
        old_reads = screen.pyautogui.locateOnScreen, screen.pyautogui.pixel
        screen.pyautogui.locateOnScreen = lambda *a, **k: read.append(a)
        screen.pyautogui.pixel = lambda *a: read.append(a) or (1, 2, 3)
        try:
            outs = [tool("find_on_screen", template_path="x.png"), tool("get_pixel_color", x=5, y=5), tool("wait_for_pixel", x=5, y=5, color_hex="#010203", timeout_ms=50)]
            check([out.get("held_back") for out in outs] == ["not_lent"] * 3 and not read, f"no tool that looks past the pictures reads the person's screen {outs} {read}")
            check(tool("get_pixel_color", x=-1000, y=700)["hex"] == "#010203", "a point of the lent one it does")
        finally:
            screen.pyautogui.locateOnScreen, screen.pyautogui.pixel = old_reads
        give(desktop=True, screen={"id": lent.id, "arrangement": screens.now().number})
        check(tool("screenshot", monitor="0")["ok"], "with the whole desktop in its hands it may look everywhere")
        plug(MAIN, again=False)
        give(screen={"id": lent.id, "arrangement": 1})
        taken.clear()
        check(tool("screenshot").get("held_back") == "screen" and tool("ocr_screen").get("held_back") == "screen" and not taken, "the lent screen is gone: the person's is not looked at instead")
        give()
        check(tool("screenshot")["ok"], "taken back: a look is a look as before")
    finally:
        ImageGrab.grab, (ocr._AVAILABLE, ocr._run_ocr_loader) = old, reads


def test_windows_go_there():
    print("what Ruyi opens goes to its screen")
    _, desk = together()
    plug(*LEFT)
    lent = lend()
    SHARE.mine[SHARE._key(desk.sheet)] = 0
    with SHARE.step("ui_step") as done:
        new = desk.add("Insert", "EXCEL.EXE", 40, rect=(600, 300, 700, 500))
        done({"ok": True})
    x, y, width, height = desk.rows[new]["rect"]
    check(lent.work[0] <= x and x + width <= lent.work[2] and lent.work[1] <= y and y + height <= lent.work[3] and (width, height) == (700, 500) and desk.at == desk.word, f"a new window comes up on the person's screen: it lies on the lent one now {desk.rows[new]['rect']}")
    desk.rows[new]["rect"] = (100, 100, 700, 500)
    with SHARE.step("ui_step") as done:
        done({"ok": True})
    SHARE._settle(new)
    check(desk.rows[new]["rect"] == (100, 100, 700, 500), "the person has moved it back: it stays there")
    with SHARE.step("ui_step") as done:
        big, person = desk.add("Whole", "EXCEL.EXE", 40, rect=(0, 0, 2560, 1400)), desk.add("Chat", "chat.exe", 90, rect=(600, 300, 700, 500))
        desk.large_ones.add(big)
        time.sleep(0.06)
        desk.types()
        done({"ok": True})
    check(big not in desk.put_there and person not in desk.put_there, "one that fills the screen, and one of the person's, are not moved")


def test_ask_once():
    print("there is a second screen: said once for each arrangement")
    _, desk = together()
    plug(MAIN)
    look = lambda: tool("get_screen_info") and _looked()  # noqa: E731
    check("screens_to_lend" not in look(), "one screen: nothing to lend")
    plug(*LEFT, again=False)
    first, second = look(), look()
    check([s["index"] for s in first.get("screens_to_lend", {}).get("screens", [])] == [1] and first["screens_to_lend"]["arrangement"] == screens.now().number and "screens_to_lend" not in second,
          f"the second one, not the main one, and only once {first.get('screens_to_lend')}")
    plug(*TABLE["three: left, main, right"], again=False)
    check(len(look().get("screens_to_lend", {}).get("screens", [])) == 2, "other screens: said again")
    lend(next(s.number for s in screens.now().screens if not s.primary))
    SHARE._offered = None
    check("screens_to_lend" not in look(), "one is lent already")


def _looked():
    with SHARE.step("screenshot") as done:
        return done({"ok": True, "arrangement": screens.now().number})


def test_presenting():
    print("«I am presenting»")
    for share in (False, True):
        fake, desk = together(on=share, presenting=True)
        plug(*LEFT)
        if share:
            give(desktop=True)
        sounds, old = [], audio.winsound
        audio.winsound = types.SimpleNamespace(Beep=lambda *a: sounds.append(a), MessageBeep=lambda *a: sounds.append(a), PlaySound=lambda *a: sounds.append(a),
                                        MB_OK=0, SND_FILENAME=1, SND_ASYNC=2, SND_ALIAS=4)
        try:
            outs = [keyboard.press_key("a"), mouse.mouse_click(100, 100), mouse.mouse_move(5, 5), tool("launch_application", path="notepad"), tool("show_notification", title="x", message="y"),
                    tool("message_box", title="x", message="y"), tool("beep"), tool("notify_attention"), tool("play_sound", alias="SystemAsterisk"), tool("focus_window", handle=desk.word),
                    tool("move_window", handle=desk.word, x=1, y=1)]
        finally:
            audio.winsound = old
        check(all(out.get("held_back") == "presenting" for out in outs) and not fake.log and not sounds, f"{'the whole desktop was handed over' if share else 'without sharing'}: no key, no click, no program, no message, no sound {[out.get('held_back') for out in outs]}")
        check(not any(fake.labels), "and no label at the edge of the screen")
    with program() as pc:
        together(presenting=True)
        front_fakes.plug(pc.desk)
        SHARE.__init__(pc.desk)
        SHARE._thread = True
        plug(*LEFT)
        lend(windows=[window(pc.desk, pc.window)])
        out = single.ui_step(name="Save", window=pc.window)
        check(out.get("held_back") == "presenting" and pc.save.pressed == 0, "a window that was given, on the person's screen: not now")
        pc.desk.rows[pc.window]["rect"] = (-1500, 500, 800, 600)
        out = single.ui_step(name="Save", window=pc.window)
        check(out["ok"] and pc.save.pressed == 1 and HANDS.windows.log == [], f"on the lent screen, without the mouse: goes on {out.get('error', '')}")
    fake, _ = together(on=False, presenting=True)
    opened, old = [], (browser._system_open, browser._AVAILABLE, browser._ensure_browser)

    async def launched(mode):
        opened.append(mode)
        raise RuntimeError("started")
    browser._system_open, browser._AVAILABLE, browser._ensure_browser = lambda *a: opened.append(a), True, launched
    try:
        check(tool("browser_open", url="https://x/").get("held_back") == "presenting" and tool("browser_open", url="https://x/", mode="managed").get("held_back") == "presenting" and not opened, "no page in the person's browser, and no browser of its own")
    finally:
        browser._system_open, browser._AVAILABLE, browser._ensure_browser = old
    fake, _ = together(on=False)
    keyboard.press_key("a")
    check(any(fake.labels), "switched off again: as always")
    old = sharing.GLANCE_S
    try:
        sharing.GLANCE_S = 0.02
        done = {}
        thread = threading.Thread(target=lambda: done.update(out=tool("type_text", text="x" * 90, use_clipboard=False)))
        thread.start()
        time.sleep(0.4)
        choose(presenting=True)
        thread.join(6)
        check(done["out"].get("held_back") == "presenting" and 0 < done["out"]["characters"] < 90 and "Nothing more was done" in done["out"]["error"] and done["out"]["rest"], f"it begins in the middle of a long text: that ends there, with what is left {done["out"]}")
    finally:
        sharing.GLANCE_S = old


if __name__ == "__main__":
    run(test_fitted, test_any_arrangement, test_the_same_screen, test_unplugged_while_it_acts, test_pictures, test_windows_go_there, test_ask_once, test_presenting)
