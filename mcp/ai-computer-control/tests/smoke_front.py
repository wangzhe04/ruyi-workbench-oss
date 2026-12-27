"""Typing watches the window (utils/front.py): the letters belong to the window that had the keyboard when the typing began. The windows are invented
and the events stay in this process: no real window is asked, no key reaches the desktop.

What a person met with 3.4.0: while Ruyi typed letter by letter into Word another window came to the front for 3.7 seconds. 25 letters went there,
and type_text answered ok.

Run: python -X utf8 tests/smoke_front.py [test_…]
"""

import asyncio
import json
import time
import types

from stop_key_fakes import CTRL, SHIFT, STOP, V, FakeWindows, HANDS, check, downs, fresh, run
from front_fakes import CAPTION, NO_KEYBOARD, POPUP, Desk, front, plug
from ai_computer_control.tools import act_and_verify, batch, keyboard, uia

ENTER, TAB = 0x0D, 0x09
MAIL = {"title": "Inbox", "process": "OUTLOOK.EXE"}
WORD = {"title": "Document1 - Word", "process": "WINWORD.EXE"}


class Typed(FakeWindows):
    """Notes in which window each key arrives, and lets something happen after so many letters."""

    def __init__(self, desk, after=None, then=None):
        super().__init__()
        self.desk, self.got, self.after, self.then, self.count = desk, {}, after, then, 0

    def key(self, vk, scan, flags):
        super().key(vk, scan, flags)
        if flags & 2:
            return
        self.got.setdefault(self.desk.at, []).append(chr(scan) if not vk else vk)
        if vk not in (CTRL, SHIFT, 0x12, 0x5B):
            self.count += 1
            if self.count == self.after:
                self.then()


def desk_and_hands(after=None, then=None):
    """Word is in front. After `after` letters `then(desk)` happens."""
    desk = plug()
    return desk, fresh(Typed(desk, after, then and (lambda: then(desk))))


def to_front(handle):
    return lambda desk: setattr(desk, "at", getattr(desk, handle) if isinstance(handle, str) else handle)


def same(names, wanted):
    return isinstance(names, dict) and all(names.get(k) == v for k, v in wanted.items())


class Clipboard:
    """The person's clipboard, invented."""

    def __init__(self, text="the person's", picture=False):
        self.text, self.seq, self.picture, self.copies = text, 0, picture, []

    def __enter__(self):
        self.old = keyboard.pyperclip, keyboard._clipboard_has_nontext, keyboard._clipboard_seq, keyboard._paste_wait_s
        keyboard.pyperclip = types.SimpleNamespace(copy=self.copy, paste=lambda: self.text)
        keyboard._clipboard_has_nontext, keyboard._clipboard_seq, keyboard._paste_wait_s = lambda: self.picture, lambda: self.seq, lambda text: 0.02
        return self

    def __exit__(self, *_):
        keyboard.pyperclip, keyboard._clipboard_has_nontext, keyboard._clipboard_seq, keyboard._paste_wait_s = self.old

    def copy(self, text):
        self.text, self.seq = text, self.seq + 1
        self.copies.append(text)


# ------------------------------------------------------------------------------------------ letter by letter
def test_letters():
    print("another program comes to the front while Ruyi types letter by letter")
    text = "The quick brown fox jumps over the lazy dog"
    desk, fake = desk_and_hands(18, to_front("mail"))
    out = keyboard.type_text(text, interval=0)
    check(not fake.got.get(desk.mail), f"no letter goes there ({len(fake.got.get(desk.mail, []))})")
    check(out["ok"] is False and out.get("window_changed") is True, "the answer is not ok")
    check(out.get("characters") == 18 and out.get("of") == len(text) and out.get("rest") == text[18:], f"it says how many arrived and what is left ({out.get('characters')} of {out.get('of')})")
    check(same(out.get("window"), WORD) and same(out.get("in_front"), MAIL), "and names both windows")
    check(out.get("in_front", {}).get("handle") == desk.mail, "with the handle, for focus_window")
    check(not downs(fake.events()), "nothing stays held down")

    desk, fake = desk_and_hands(3, to_front("mail"))
    out = keyboard.type_text("abcDEF", interval=0)
    check(out.get("characters") == 3 and not downs(fake.events()) and SHIFT not in fake.got.get(desk.mail, []), "a capital letter: Shift does not go there either")

    def flash(desk):      # it comes at the letter 5 and is gone again long before the text is over
        desk.at = desk.mail
        desk.back = time.perf_counter() + 0.05
    desk, fake = desk_and_hands(5, flash)
    real = desk.front
    desk.front = lambda: (setattr(desk, "at", desk.word) if getattr(desk, "back", 9e9) < time.perf_counter() else None, real())[1]
    out = keyboard.type_text("x" * 20, interval=0.01)
    check(out["ok"] is False and out.get("characters") == 5, "it was there only for a moment: Ruyi stops all the same, and does not go on by itself")

    desk, fake = desk_and_hands(3, to_front("mail"))
    out = keyboard.type_text("ab按cd如", interval=0, use_clipboard=False)
    check(out["ok"] is False and out.get("rest") == "d如" and out.get("characters") == 4 and out.get("warning", "").startswith("1 non-ASCII"),
          "a character that cannot be typed is counted with the text, so the rest begins at the right place, and the answer says that it is missing")

    text = "Dear Ms Miller, thank you for the offer of 14 December. We would like to order 250 pieces at the price that you named, delivery by 20 January."
    desk, fake = desk_and_hands(10, to_front("mail"))
    out = keyboard.type_text(text, interval=0)
    check(out.get("rest") == text[10:] and "'rest'" in out["error"], f"a sentence of {len(text)} characters: the rest is there to its end, because the answer says to type it")
    text = "x" * 40 + "the end of a long text " * 30
    desk, fake = desk_and_hands(40, to_front("mail"))
    out = keyboard.type_text(text, interval=0, use_clipboard=False)
    check("rest" not in out and out.get("rest_begins", "").startswith("the end") and "text of your call" in out["error"] and len(json.dumps(out)) < 700,
          "a long one: the answer says where to go on, and does not call a part of it the rest")

    def list_then_mail(desk):      # its completion list takes some letters, then another program comes
        desk.at = desk.add("Names", style=POPUP, extra=NO_KEYBOARD)
        fake.after, fake.then = 6, lambda: setattr(desk, "at", desk.mail)
    desk, fake = desk_and_hands(3, list_then_mail)
    out = keyboard.type_text("abcdefghij", interval=0)
    check(out.get("characters") == 6 and [w["title"] for w in out.get("then", [])] == ["Names"] and "'then'" in out["error"],
          "a list of the program took a part of the letters: the answer names it, also when it ends badly")


def test_answer_names_the_window():
    print("the answer names the window that got the text")
    desk, fake = desk_and_hands()
    desk.at = desk.mail
    out = keyboard.type_text("hello again", interval=0)
    check(out["ok"] and same(out.get("window"), MAIL), "also when everything went well: a model that meant another window sees it")
    check(same(keyboard.press_key("a").get("window"), MAIL) and same(keyboard.hotkey("ctrl+s").get("window"), MAIL), "press_key and hotkey too")
    with Clipboard():
        check(same(keyboard.type_text("你好").get("window"), MAIL), "a paste too")
    desk.rows[desk.mail]["title"] = "x" * 1000
    check(len(json.dumps(keyboard.press_key("a"))) < 350, "a long title is cut")
    desk.at = 0
    t = time.perf_counter()
    out = keyboard.type_text("abc", interval=0)
    check(out["ok"] is False and out.get("characters") == 0 and time.perf_counter() - t < 1.5, "no window has the keyboard: nothing is typed, and that is said")
    n = len(fake.log)
    out = keyboard.hotkey("win+r")
    check(out["ok"] and len(fake.log) == n + 4 and out.get("window") is None, "a shortcut of Windows itself needs no window")


# ------------------------------------------------------------------------------------------ what is no reason to stop
def test_no_reason():
    print("no reason to stop")
    def goes_on(what, change, there=True, text="abcdefgh"):
        desk, fake = desk_and_hands(3, change)
        out = keyboard.type_text(text, interval=0)
        got = sum(len(v) for v in fake.got.values())
        check(out["ok"] is True and got == len(text), f"{what} ({got} of {len(text)}, {out.get('error', 'ok')[:60]})")
        check(not there or [n.get("handle") for n in out.get("then", [])] == [desk.at], f"{what}: the answer names it, too")
        return out

    goes_on("a menu", lambda d: setattr(d, "at", d.add("", cls="#32768", style=POPUP)))
    goes_on("a completion list", lambda d: setattr(d, "at", d.add("", cls="Net UI Tool Window", style=POPUP, extra=NO_KEYBOARD)))
    goes_on("a completion list that is not in front, as they usually are", lambda d: d.add("", cls="Net UI Tool Window", style=POPUP), there=False)
    goes_on("the window of an input method", lambda d: setattr(d, "at", d.add("Windows 输入体验", "TextInputHost.exe", 5, cls="Windows.UI.Core.CoreWindow", style=POPUP)))
    goes_on("a popup that never takes the keyboard", lambda d: d.add("New message", "Teams.exe", 30, style=POPUP, extra=NO_KEYBOARD), there=False)

    def start(desk):      # the first letter in the Start menu of Windows 11 brings the search to the front, which is a program of its own
        desk.at = desk.add("搜索", "SearchHost.exe", 61, cls="Windows.UI.Core.CoreWindow", style=POPUP)
    desk, fake = desk_and_hands(1, start)
    desk.at = menu = desk.add("开始", "StartMenuExperienceHost.exe", 60, cls="Windows.UI.Core.CoreWindow", style=POPUP)
    out = keyboard.type_text("notepad", interval=0)
    check(out["ok"] and out["window"]["handle"] == menu and out["then"][0]["process"] == "SearchHost.exe", f"the Start menu and its search ({out.get('error', 'ok')[:60]})")

    def away(desk):      # Windows names no window while the keyboard goes from one to the next
        desk.at, real, end = 0, desk.front, time.perf_counter() + 0.05
        desk.front = lambda: (setattr(desk, "at", desk.word) if time.perf_counter() > end else None, real())[1]
    goes_on("no window for a moment", away, there=False)


def test_dialogs():
    print("a dialog of the same program comes while Ruyi types")
    for what, comes in (("its own", lambda d: d.add("Find", owner=d.word, cls="bosa_sdm")), ("one that another process shows for it", lambda d: d.add("Open", "PickerHost.exe", 77, owner=d.word)),
                        ("one without an owner that holds the program", lambda d: (d.rows[d.word].update(enabled=False), d.add("Really?"))[1]),
                        ("a message box without an owner", lambda d: d.add("Word", cls="#32770")),
                        ("one without a title bar", lambda d: d.add("Really?", owner=d.word, style=POPUP))):
        desk, fake = desk_and_hands(3, lambda desk: setattr(desk, "at", comes(desk)))
        out = keyboard.type_text("abcdefgh\n", interval=0)
        check(out["ok"] is False and out.get("window_changed") is True and out.get("characters") == 3 and out.get("rest") == "defgh\n" and not fake.got.get(desk.at),
              f"{what}: no letter and no Enter goes there {fake.got.get(desk.at)}")
        check(out.get("in_front", {}).get("handle") == desk.at and same(out.get("window"), WORD) and "A dialog" in out.get("error", "") and "'window'" in out["error"], f"{what}: the answer names both, and how to type there ({out.get('error', 'ok')[:60]})")
        check(keyboard.type_text("yes", interval=0, window=desk.at)["ok"] and len(fake.got[desk.at]) == 3, f"{what}: named in the next call, it gets the text")
    with Clipboard():
        desk, fake = desk_and_hands(1, lambda desk: setattr(desk, "at", desk.add("Replace the file?", owner=desk.word, cls="#32770")))
        out = keyboard.type_text("搜索词\n")
        check(out["ok"] is False and out.get("rest") == "\n" and not fake.got.get(desk.at), f"after a paste: its button is not pressed by the Enter {fake.got.get(desk.at)}")
    desk, fake = desk_and_hands(3, lambda desk: setattr(desk, "at", desk.add("Really?", owner=desk.word)))
    out = asyncio.run(batch.batch_actions([{"tool": "type_text", "args": {"text": "abc", "interval": 0}}, {"tool": "press_key", "args": {"key": "enter"}}]))
    check(out["success"] is False and not fake.got.get(desk.at), "the Enter of a batch neither")
    desk, fake = desk_and_hands(2)
    desk.at = find = desk.add("Find", owner=desk.word)
    fake.then = lambda: (desk.gone(find), setattr(desk, "at", desk.word))
    out = keyboard.type_text("abcd", interval=0)
    check(out["ok"] is False and out.get("characters") == 2 and not fake.got.get(desk.word), "one that closes while Ruyi types into it: the rest does not go into the document behind it")

    desk, fake = desk_and_hands(3, lambda desk: setattr(desk, "at", desk.add("", style=POPUP, extra=NO_KEYBOARD)))
    out = keyboard.type_text("abcde\n", interval=0)
    check(out["ok"] is False and out.get("rest") == "\n" and ENTER not in fake.got[desk.at], f"a completion list that is in front gets the letters, but no Enter: it would choose something {fake.got[desk.at]}")


def test_reasons():
    print("reasons to stop")
    def stops(what, change, why=None):
        desk, fake = desk_and_hands(3, change)
        out = keyboard.type_text("abcdefgh", interval=0)
        check(out["ok"] is False and out.get("characters") == 3 and sum(len(v) for v in fake.got.values()) == 3, f"{what} ({out.get('characters')})")
        if why:
            check(why in out.get("error", ""), f"{what}: the answer says so ({out.get('error', '')[:70]})")

    stops("another program", to_front("mail"), "Another program")
    stops("another document of the same program", lambda d: setattr(d, "at", d.add("Document2 - Word", cls="OpusApp")), "same program")
    stops("a second process of the same program", lambda d: setattr(d, "at", d.add("Document2 - Word", pid=11)))
    stops("the taskbar, when an Explorer window was in front", lambda d: (d.rows[d.word].update(program="explorer.exe", cls="CabinetWClass"),
          setattr(d, "at", d.add("", "explorer.exe", cls="Shell_TrayWnd", style=POPUP))))
    stops("the program is gone, another window of it is there", lambda d: (d.gone(d.word), setattr(d, "at", d.add("Start", cls="OpusApp"))))
    stops("the keyboard belongs to nobody any more (locked)", lambda d: setattr(d, "at", 0), "No window")

    stops("a popup of the same program that has taken the keyboard", lambda d: setattr(d, "at", d.add("", style=POPUP)))

    desk, fake = desk_and_hands(3)      # older Delphi programs: one hidden window owns all others
    desk.rows[desk.word]["owner"] = desk.add("TApplication")
    fake.then = lambda: setattr(desk, "at", desk.add("Letter 2", owner=desk.rows[desk.word]["owner"]))
    out = keyboard.type_text("abcdefgh", interval=0)
    check(out["ok"] is False and out.get("characters") == 3 and "Another window" in out.get("error", ""), "another document, when both belong to a hidden window")

    def apps(desk):      # two apps from the store share the process that draws their frames
        desk.rows[desk.word].update(program="Calculator.exe", pid=50, inside=51, cls="ApplicationFrameWindow")
        desk.at = desk.add("Settings", "SystemSettings.exe", 50, inside=52, cls="ApplicationFrameWindow")
    desk, fake = desk_and_hands()
    desk.rows[desk.word].update(program="Calculator.exe", pid=50, inside=51, cls="ApplicationFrameWindow")
    fake.after, fake.then = 3, lambda: apps(desk)
    out = keyboard.type_text("abcdefgh", interval=0)
    check(out["ok"] is False and out.get("characters") == 3, "another app from the store, although one process draws both frames")


# ------------------------------------------------------------------------------------------ a paste, Enter, shortcuts
def test_paste():
    print("the pasted route")
    desk, fake = desk_and_hands()
    with Clipboard() as clip:
        real = keyboard.pyperclip.copy
        keyboard.pyperclip.copy = lambda text: (real(text), text == "你好" and setattr(desk, "at", desk.mail))
        out = keyboard.type_text("你好")
        check(out["ok"] is False and not fake.got.get(desk.mail) and V not in [r[1] for r in fake.events()], "it comes before the paste: nothing is pasted")
        check(out.get("characters") == 0 and clip.text == "the person's", "and the clipboard is back")
        check(not downs(fake.events()), "Ctrl does not stay down")

        desk, fake = desk_and_hands(1, to_front("mail"))      # right after Ctrl+V
        clip.copies.clear()
        out = keyboard.type_text("搜索词\n")
        check(out["ok"] is False and ENTER not in fake.got.get(desk.mail, []), "it comes between the paste and Enter: Enter does not go there")
        check(out.get("characters") == 3 and out.get("rest") == "\n" and "Enter" in out.get("error", "") and clip.text == "the person's", "the answer says that the text arrived and Enter did not")
    with Clipboard(picture=True) as clip:
        desk, fake = desk_and_hands()
        desk.at = 0
        out = keyboard.type_text("你好")
        check(out["ok"] is False and not clip.copies, "no window to paste into: a picture in the clipboard is not given up for nothing")
    lost = lambda out: out["ok"] is False and out.get("clipboard_displaced_nontext") is True and "could not be restored" in out.get("note", "")
    with Clipboard(picture=True) as clip:
        desk, fake = desk_and_hands(1, to_front("mail"))
        out = keyboard.type_text("搜索词\n")
        check(out.get("characters") == 3 and lost(out), "a picture was in the clipboard, and another window comes before Enter: the answer says that the picture is gone")
        desk, fake = desk_and_hands()
        real = keyboard.pyperclip.copy
        keyboard.pyperclip.copy = lambda text: (real(text), setattr(desk, "at", desk.mail))
        out = keyboard.type_text("你好")
        check(out.get("characters") == 0 and lost(out), "also when it comes before the paste")
        keyboard.pyperclip.copy = lambda text: (real(text), HANDS.let_go("key"))
        fresh(Typed(plug()))
        out = keyboard.type_text("你好")
        check(out.get("stopped_by_person") is True and lost(out), "and when the person stops Ruyi there")
    with Clipboard() as clip:
        desk, fake = desk_and_hands()
        fake.key = lambda *a: (_ for _ in ()).throw(OSError("no"))
        out = keyboard.type_text("你好")
        check(out["ok"] is False and clip.text == "the person's", "a key that cannot be sent: the person's text comes back into the clipboard")


def test_paste_release():
    for release in (False, True):
        with Clipboard("old") as clip:
            _, fake = desk_and_hands()
            send, field = fake.key, []

            def key(vk, scan, flags, release=release, clip=clip, send=send, field=field):
                if vk == V:
                    if bool(flags & 2) == release:
                        return False
                    field.append(clip.text)
                return send(vk, scan, flags)
            fake.key = key
            out = keyboard.type_text("hello", use_clipboard=True)
            check(not out["ok"] and clip.text == "old" and out.get("of") == 5, "a rejected paste key restores the clipboard")
            if release:
                check(field == ["hello"] and out["characters"] is None and "check the field" in out.get("hint", "").lower()
                      and "retry" in out["hint"], "V was pressed but its release failed: check the field before retrying")
            else:
                check(not field and out["characters"] == 0, "V was refused before the paste")


def test_shortcuts():
    print("press_key and hotkey between the look and the press")
    desk, fake = desk_and_hands()
    begin = HANDS.begin
    HANDS.begin = lambda: (begin(), setattr(desk, "at", desk.mail))[0]      # it takes half a second at most until the stop key is there
    try:
        out = keyboard.press_key("enter")
        check(out["ok"] is False and not fake.log and out.get("window_changed") and same(out.get("in_front"), MAIL), "Enter does not go to the window that came meanwhile")
        desk.at = desk.word
        out = keyboard.hotkey("ctrl+s")
        check(out["ok"] is False and not fake.log, "nor does Ctrl+S")
        desk.at = desk.word
        out = keyboard.key_down("shift")
        check(out["ok"] is False and not fake.log, "nor a key that is held down")
    finally:
        HANDS.begin = begin
    desk, fake = desk_and_hands(1, to_front("mail"))
    out = keyboard.hotkey(["alt", "tab"])
    check(out["ok"] and not downs(fake.events()), "a shortcut that itself brings another window to the front is no mistake")
    desk, fake = desk_and_hands(1, to_front("mail"))
    check(keyboard.press_key("alt+tab+tab")["ok"], "also when it goes on after that")
    fake = desk_and_hands()[1]
    fake.key = lambda vk, scan, flags: (Typed.key(fake, vk, scan, flags), vk == CTRL and not flags and setattr(fake.desk, "at", fake.desk.mail))
    out = keyboard.hotkey("ctrl+s")
    check(out["ok"] is False and [r[1] for r in fake.events()] == [CTRL, CTRL] and not downs(fake.events()), "it comes between Ctrl and S: S is not sent and Ctrl is released")


def test_no_window_for_text():
    print("typing that begins where no text belongs")
    for what, cls, title in (("the desktop itself", "Progman", "Program Manager"), ("the desktop with a moving background", "WorkerW", ""), ("the taskbar", "Shell_TrayWnd", "")):
        desk, fake = desk_and_hands()
        desk.at = desk.add(title, "explorer.exe", 1, cls=cls, style=POPUP, field="SysListView32")
        out = keyboard.type_text("report\n", interval=0)
        check(out["ok"] is False and not fake.log and out.get("characters") == 0 and "no window" in out["error"], f"{what}: letters choose an icon there and Enter opens it, so nothing is typed ({len(fake.log)} events)")
        check(keyboard.press_key("enter")["ok"], f"{what}: a key that is pressed on purpose goes there")
    with Clipboard(picture=True) as clip:
        check(keyboard.type_text("报告")["ok"] is False and not clip.copies, "nothing is pasted either")
    desk, fake = desk_and_hands()
    desk.at = desk.add("Program Manager", "explorer.exe", 1, cls="Progman", style=POPUP, field="Edit")      # of an icon that gets a new name
    check(keyboard.type_text("report", interval=0)["ok"], "an icon that is being given a new name takes text")

    desk, fake = desk_and_hands()
    desk.at = desk.mail
    out = keyboard.type_text("hello\n", interval=0, window="Document1")
    check(out["ok"] is False and not fake.log and same(out.get("in_front"), MAIL) and "focus_window" in out["error"], "the caller names a window and another one is in front: nothing is typed")
    out = keyboard.press_key("enter", window=desk.word)
    check(out["ok"] is False and not fake.log and same(out.get("in_front"), MAIL), "nor pressed, with a handle")
    check(keyboard.type_text("a", window="inbox")["ok"] and keyboard.press_key("enter", window=desk.mail)["ok"] and keyboard.press_key("enter", window=str(desk.mail))["ok"], "the right one, by a part of its title or its handle")
    desk.at = desk.add("Find", owner=desk.word)
    n = len(fake.log)
    check(keyboard.type_text("a", window="Document1 - Word")["ok"] is False and keyboard.press_key("enter", window=desk.word)["ok"] is False and len(fake.log) == n, "a dialog of the named window is not that window")
    check(keyboard.type_text("a", window="find")["ok"] and keyboard.press_key("enter", window=desk.at)["ok"], "it is named itself")
    desk.at, n = desk.add("Microsoft Word", owner=desk.word, cls="#32770"), len(fake.log)
    check(keyboard.press_key("enter", window="word")["ok"] is False and len(fake.log) == n, "words that stand in both titles do not name a dialog")
    check(keyboard.press_key("enter", window="Microsoft Word")["ok"], "its whole title does")


# ------------------------------------------------------------------------------------------ the tools that type through these
def test_rows_of_steps():
    print("batches")
    steps = lambda *rows, **k: asyncio.run(batch.batch_actions([{"tool": t, "args": a} for t, a in rows], **k))
    letters = ("type_text", {"text": "abc", "interval": 0})
    for on_error in ("stop", "continue"):
        desk, fake = desk_and_hands(2, to_front("mail"))
        out = steps(letters, ("press_key", {"key": "enter"}), on_error=on_error)
        check(out["success"] is False and len(out["results"]) == 1 and not fake.got.get(desk.mail), f"the batch ends there, on_error={on_error}")
    desk, fake = desk_and_hands(3, to_front("mail"))      # after the last letter
    out = steps(letters, ("press_key", {"key": "enter"}))
    check(out["success"] is False and not fake.got.get(desk.mail), "between the letters and Enter: Enter does not go to the other window")
    check(same(out["results"][-1]["result"].get("in_front"), MAIL), "and the step says why")
    desk, fake = desk_and_hands(4, to_front("mail"))
    out = steps(letters, ("press_key", {"key": "tab"}), ("wait", {"seconds": 0.01}), letters)
    check(out["success"] is False and not fake.got.get(desk.mail), "the next field is in the window of the first")
    desk, fake = desk_and_hands(1, to_front("mail"))
    out = steps(("hotkey", {"keys": "win+r"}), letters)
    check(out["success"] is True and fake.got.get(desk.mail) == [0x41, 0x42, 0x43], "a step that brings a window to the front is meant so")
    desk, fake = desk_and_hands()
    old, batch._tool_map = batch._tool_map, lambda: {**old(), "focus_window": types.SimpleNamespace(fn=lambda **_: (setattr(desk, "at", desk.mail), {"ok": True})[1], is_async=False, parameters={})}
    try:
        out = steps(letters, ("focus_window", {"title": "Inbox"}), letters)
        check(out["success"] is True and len(fake.got.get(desk.mail, [])) == 3, "so is another tool in between")
    finally:
        batch._tool_map = old
    others = lambda **fakes: {**old(), **{name: types.SimpleNamespace(fn=lambda _do=do, **_: (_do(), {"ok": True})[1], is_async=False, parameters={}) for name, do in fakes.items()}}
    try:
        for name in ("ui_find", "get_active_window", "wait_for_window_idle", "screenshot", "ocr_find_text", "set_clipboard"):
            desk, fake = desk_and_hands(3, to_front("mail"))
            batch._tool_map = lambda name=name: others(**{name: lambda: None})
            out = steps(letters, (name, {}), ("press_key", {"key": "enter"}))
            check(out["success"] is False and not fake.got.get(desk.mail), f"{name} between the letters and Enter only looks: Enter still belongs to the window of the letters")
        for name, args in (("mouse_click", {}), ("wait_for_window", {}), ("run_command", {}), ("ocr_find_text", {"click": True}), ("browser_open", {}), ("ui_step", {})):
            desk, fake = desk_and_hands()
            batch._tool_map = lambda name=name: others(**{name: lambda: setattr(desk, "at", desk.mail)})
            check(steps(letters, (name, args), ("press_key", {"key": "enter"}))["success"], f"{name} may bring a window to the front, and then it is meant")
    finally:
        batch._tool_map = old
    check(batch._BRINGS <= set(old()), f"the names of these steps are names of tools {batch._BRINGS - set(old())}")
    desk, fake = desk_and_hands()
    desk.at = 0
    out = steps(("press_key", {"key": "a"}), ("press_key", {"key": "b"}))
    check(out["success"] is True and [row["result"]["window"] for row in out["results"]] == [None, None], "without a window in front it presses keys, as before")
    desk, fake = desk_and_hands(3, to_front("mail"))
    steps(letters)
    check(keyboard.press_key("a")["ok"], "the next call has a window of its own")


def comes_late(seconds, at_key=0x52, **window):
    """After this key the window needs a moment until it is in front."""
    desk, fake = desk_and_hands()
    desk.new, desk.due = desk.add(**{"title": "Run", "program": "explorer.exe", "pid": 1, "cls": "#32770", **window}), None

    def key(vk, scan, flags):
        Typed.key(fake, vk, scan, flags)
        if vk == at_key and not flags & 2 and seconds is not None:
            desk.due = time.perf_counter() + seconds
    real = desk.front

    def look():
        if desk.due and time.perf_counter() > desk.due:
            desk.at, desk.due = desk.new, None
        return real()
    fake.key, desk.front = key, look
    return desk, fake


def test_shortcuts_that_bring_a_window():
    print("a shortcut of Windows, and then letters, in one batch")
    steps = lambda *rows, **k: asyncio.run(batch.batch_actions([{"tool": t, "args": a} for t, a in rows], **k))
    text = ("type_text", {"text": "notepad\n", "interval": 0})
    where = lambda desk, fake: {desk.rows[handle]["title"]: len([vk for vk in keys if vk not in (0x5B, 0x12)]) for handle, keys in fake.got.items()}
    for keys, at_key in (("win+r", 0x52), ("win", 0x5B), ("alt+tab", TAB)):
        desk, fake = comes_late(0.2, at_key)
        out = steps(("hotkey", {"keys": keys}), text)
        check(out["success"] and len(fake.got[desk.new]) == 8, f"{keys}: the window needs 0.2 s, and all letters go there {where(desk, fake)}")
    desk, fake = comes_late(0.2)
    out = steps(("press_key", {"key": "win+r"}), ("ui_find", {"name": "x", "window_title": "no such window"}), text, on_error="continue")
    check(len(fake.got.get(desk.new, [])) == 8, "a look in between changes nothing")

    for on_error in ("stop", "continue"):
        desk, fake = comes_late(None)
        t = time.perf_counter()
        out = steps(("hotkey", {"keys": "win+r"}), text, text, on_error=on_error)
        check(out["success"] is False and len(out["results"]) == 2 and where(desk, fake) == {"Document1 - Word": 1} and time.perf_counter() - t < 3,
              f"it does not come: nothing is typed into the window of before {where(desk, fake)}")
    check("shortcut" in out["results"][-1]["result"]["error"] and same(out["results"][-1]["result"].get("in_front"), WORD), "and the answer says so")
    check(keyboard.type_text("abc", interval=0)["ok"], "a call of its own types where it is told to")

    desk, fake = comes_late(0.05)
    calc = desk.add("Untitled - Notepad", "notepad.exe", 70)
    press = fake.key

    def key(vk, scan, flags):      # Enter closes the box, the document is in front again, and 0.4 s later the new program
        press(vk, scan, flags)
        if vk == ENTER and not flags & 2 and desk.at == desk.new:
            desk.at, desk.new, desk.due = desk.word, calc, time.perf_counter() + 0.4
    fake.key = key
    out = steps(("hotkey", {"keys": "win+r"}), text, ("type_text", {"text": "hello", "interval": 0}))
    check(out["success"] and len(fake.got.get(calc, [])) == 5, f"the box closes and the program that it starts comes later: the text waits for it {where(desk, fake)}")

    desk, fake = desk_and_hands()
    press = fake.key

    def swap(vk, scan, flags):
        press(vk, scan, flags)
        if vk == TAB and not flags & 2:
            desk.at = desk.mail if desk.at == desk.word else desk.word
    fake.key = swap
    out = steps(("hotkey", {"keys": "alt+tab"}), ("press_key", {"key": "ctrl+c"}), ("hotkey", {"keys": "alt+tab"}), ("press_key", {"key": "ctrl+v"}))
    check(out["success"] and V in fake.got[desk.word], "there and back again: the window of the beginning is meant then")
    desk, fake = desk_and_hands()
    t = time.perf_counter()
    out = steps(("hotkey", {"keys": "win+up"}), ("type_text", {"text": "abc", "interval": 0}))
    check(out["success"] and time.perf_counter() - t < 1, "a shortcut that leaves the window where it is needs no other one")


def test_other_ways():
    print("other tools that type")
    from PIL import Image
    grab, act_and_verify._grab = act_and_verify._grab, lambda region: Image.new("RGB", region[2:] if region else (400, 400))
    try:
        desk, fake = desk_and_hands(2, to_front("mail"))
        out = act_and_verify.act_and_verify({"type": "type", "text": "abcdef", "use_clipboard": False}, settle_ms=0)
        check(out["ok"] is False and out.get("window_changed") is True and out["action_result"].get("characters") == 2, "act_and_verify hands the answer on")
    finally:
        act_and_verify._grab = grab
    if not uia._AVAILABLE:
        print("  (uiautomation not installed)")
        return
    auto = uia.sys.modules["uiautomation.uiautomation"]

    class Field:
        """A field that can only be filled with keys."""
        NativeWindowHandle, ControlTypeName = 0, "EditControl"

        def GetValuePattern(self):  # noqa: N802
            raise RuntimeError("none")
        GetLegacyIAccessiblePattern = GetTextPattern = GetValuePattern

        def GetParentControl(self):  # noqa: N802
            return types.SimpleNamespace(NativeWindowHandle=self.home, GetParentControl=lambda: None)

        def SetFocus(self):  # noqa: N802
            keyboard_in.append(self)
            return True

    field, keyboard_in = Field(), []
    typed, focused, same_one = uia.auto.SendKeys, uia.focused, uia.same
    uia.auto.SendKeys, uia.focused, uia.same = lambda text, waitTime: auto.SendKeys(text, 0, 0), lambda: keyboard_in[-1], lambda one, other: one is other
    try:
        fill_with_keys(field)
    finally:
        uia.auto.SendKeys, uia.focused, uia.same = typed, focused, same_one


def fill_with_keys(field):
    desk, fake = desk_and_hands()
    field.home = desk.word
    desk.at = desk.mail      # SetFocus did not bring the window to the front
    info = {"name": "x"}
    try:
        out = uia._perform("set_value", field, "abc", info)
    except Exception as e:  # noqa: BLE001 — ui_invoke makes its answer of it
        out = {"error": str(e)}
    check(not fake.log and out["ok" if "ok" in out else "window_changed"] is False and same(out.get("in_front"), MAIL),
          f"ui_invoke: Ctrl+A and the text do not go to the window that happens to be in front ({len(fake.log)} events)")
    desk.at = desk.word
    out = uia._perform("set_value", field, "abc", info)
    check(out.get("success") and len(fake.got.get(desk.word, [])) == 5, "into its own window they go")
    desk, fake = desk_and_hands(3, to_front("mail"))
    out = uia._perform("set_value", field, "abcdef", info)
    check(out.get("window_changed") and "part" in out["error"] and not fake.got.get(desk.mail), "another window comes in the middle: the answer says that the field is filled only in part")


def test_real_windows():
    print("the questions to Windows itself, with windows of this process that are never shown")
    if not front:
        return
    import win32api
    import win32gui
    kind = win32gui.WNDCLASS()
    kind.lpszClassName, kind.lpfnWndProc, kind.hInstance = "RuyiFrontTest", {}, win32api.GetModuleHandle(None)
    win32gui.RegisterClass(kind)
    made = []

    def window(title, style, owner=0):
        made.append(win32gui.CreateWindow("RuyiFrontTest", title, style, 0, 0, 10, 10, owner, 0, kind.hInstance, None))
        return made[-1]

    real = front.Windows()
    old, front.WINDOWS = front.WINDOWS, types.SimpleNamespace(**{n: getattr(real, n) for n in dir(real) if not n.startswith("_")})
    try:
        one, other = window("one", CAPTION), window("two", CAPTION)
        dialog, listed = window("dialog", CAPTION, one), window("list", POPUP - (1 << 32))
        win32gui.SetWindowLong(listed, -20, NO_KEYBOARD)
        place = front.Place(one)
        check(place.names["title"] == "one" and place.names["process"].lower().startswith("python"), f"title and program {place.names}")
        said = {what: front.stranger(handle, place) for what, handle in (("dialog", dialog), ("list", listed), ("two", other))}
        check(said == {"dialog": "dialog", "list": "", "two": "same"} and front.stranger(listed, place, enter=True) == "list", f"what may take the rest of the letters: {said}")
        desktop = win32gui.FindWindow("Progman", None)      # a server without a desktop has none
        check(not desktop or front.stranger(desktop, place) == "other" and front.names(desktop)["process"].lower() == "explorer.exe", "the desktop of Windows is another program")
        hidden = window("TApplication", CAPTION)
        first, second = window("letter 1", CAPTION, hidden), window("letter 2", CAPTION, hidden)
        check(front.stranger(second, front.Place(first)) == "same" and front.stranger(window("find", CAPTION, first), front.Place(first)) == "dialog",
              "two documents that a hidden window owns are two, and a dialog of one is called a dialog")
        check(real.field(one) == "", "no control in a window that is not in front has the keyboard")
        win32gui.EnableWindow(one, False)
        check(front.stranger(other, place) == "dialog" and not real.enabled(one), "a dialog without an owner holds the first one")
        win32gui.DestroyWindow(dialog), win32gui.DestroyWindow(one)
        made.remove(dialog), made.remove(one)
        check(not real.exists(one) and front.stranger(other, place) == "same", "the first one is gone")
        front.WINDOWS.front = lambda: other
        try:
            place.look()
            raised = None
        except front.Moved as e:
            raised = e.answer("x")
        check(raised and same(raised["window"], {"title": "one"}) and same(raised["in_front"], {"title": "two"}), "the answer still has its name")
    finally:
        front.WINDOWS = old
        for handle in filter(win32gui.IsWindow, made):
            win32gui.DestroyWindow(handle)


def test_costs():
    print("what it costs")
    desk, fake = desk_and_hands()
    with_it, without = [], []
    for _ in range(4):      # in turns, and the quickest of each: on a busy computer every sleep takes longer now and then
        t = time.perf_counter()
        keyboard.pyautogui.typewrite("x" * 25, interval=0.02)
        without.append(time.perf_counter() - t)
        t, desk.asked = time.perf_counter(), 0
        out = keyboard.type_text("x" * 25, interval=0.02)
        with_it.append(time.perf_counter() - t)
    check(out["ok"] and min(with_it) < min(without) * 1.2 + 0.1, f"25 letters at 20 ms take as long as without looking ({min(with_it):.2f} s, {min(without):.2f} s)")
    check(25 <= desk.asked <= 30, f"one look for each letter ({desk.asked})")
    if front:
        real = front.Windows()
        t = time.perf_counter()
        for _ in range(1000):
            real.front()
        each = (time.perf_counter() - t) * 1000
        check(each < 100, f"a look at the real desktop: {each:.2f} microseconds")


if __name__ == "__main__":
    run(test_letters, test_answer_names_the_window, test_no_reason, test_dialogs, test_reasons, test_paste, test_no_window_for_text, test_shortcuts,
        test_rows_of_steps, test_shortcuts_that_bring_a_window, test_other_ways, test_real_windows, test_costs, test_paste_release)
