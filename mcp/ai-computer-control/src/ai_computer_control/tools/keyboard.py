"""Keyboard control tools."""

import atexit
import ctypes
import threading
import time
from contextlib import contextmanager
from ctypes import wintypes

import pyautogui
import pyperclip
from ai_computer_control.server import mcp
from ai_computer_control.utils import behind as background, front
from ai_computer_control.utils.hands import HANDS, KEY_UNICODE, KEYUP, NotSent, NotYours, Stopped, adopt_pyautogui
from ai_computer_control.utils.sharing import SHARE

adopt_pyautogui(pyautogui)


def _clipboard_has_nontext() -> bool:
    """True if the clipboard currently holds an image or file list (not text) — so we must not
    clobber it with a naive text 'restore'. Uses IsClipboardFormatAvailable (no clipboard open needed)."""
    try:
        u = ctypes.windll.user32
        CF_BITMAP, CF_DIB, CF_HDROP = 2, 8, 15
        return any(u.IsClipboardFormatAvailable(f) for f in (CF_BITMAP, CF_DIB, CF_HDROP))
    except Exception:
        return False


class _InputMethod:
    """The input method (Chinese, Japanese, Korean) of the field that gets the keys, asked by WM_IME_CONTROL."""
    MODE, SET_MODE, OPEN, SET_OPEN = 1, 2, 5, 6

    def __init__(self):
        self._user, imm = ctypes.WinDLL("user32"), ctypes.WinDLL("imm32")
        self._user.GetForegroundWindow.restype = imm.ImmGetDefaultIMEWnd.restype = wintypes.HWND
        self._user.GetGUIThreadInfo.argtypes = [wintypes.DWORD, ctypes.POINTER(front.GuiThread)]
        self._user.SendMessageTimeoutW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM, wintypes.UINT, wintypes.UINT,
                                                   ctypes.POINTER(ctypes.c_size_t)]
        imm.ImmGetDefaultIMEWnd.argtypes = [wintypes.HWND]
        typed = front.GuiThread(ctypes.sizeof(front.GuiThread))
        self._user.GetGUIThreadInfo(0, ctypes.byref(typed))   # the field can belong to another program than the frame around it
        self._field = typed.focus or self._user.GetForegroundWindow()
        self.window = imm.ImmGetDefaultIMEWnd(self._field)

    def _send(self, window, message, what, value, wait_ms, flags=0x0002):
        """None when nobody answers in time; Windows then drops the message."""
        said = ctypes.c_size_t()
        return said.value if window and self._user.SendMessageTimeoutW(window, message, what, value, flags, wait_ms, ctypes.byref(said)) else None

    def ask(self, what, value=0):
        return self._send(self.window, 0x0283, what, value, 200) or 0

    def writes(self) -> bool:
        """It makes other text of letters: its own script, full width or its own punctuation. False when nobody answers."""
        return bool(self.ask(self.OPEN) and self.ask(self.MODE) & 0x0409)

    def settled(self, limit: float, letters: int = 0, unanswered: int = 2) -> bool:
        """The field has read the keys. A message goes past keys that wait, so one answer says little: a program that still works through
        them answers late now and then. Eight answers at once, one after the other, and it has nothing left to do. A program that needs
        only 1 or 2 ms for a letter is never late, so the caller first gives it the time that all letters need (`_reading_time`)."""
        time.sleep(0.03)
        quick, end = 0, time.monotonic() + limit
        while quick < 8 and unanswered and time.monotonic() < end:
            asked = time.perf_counter()
            answered = self._send(self._field, 0, 0, 0, 500) is not None
            quick = quick + 1 if answered and time.perf_counter() - asked < 0.003 else 0
            unanswered -= not answered
            time.sleep(0.012 if time.perf_counter() - asked < 0.25 else min(5.0, 0.005 * letters))      # it was away: it reads only now
        return quick >= 8

    def give_back(self, opened, mode, **patience) -> bool:
        patience = patience or {"wait_ms": 200}
        for _ in range(4):      # the Japanese one opens a moment after it was told to, and then has forgotten the mode, or the other way round
            for what, value in ((self.SET_OPEN, opened), (self.SET_MODE, mode)):
                if self._send(self.window, 0x0283, what, value, **patience) is None:
                    return False
            time.sleep(0.03)
            if (self.ask(self.OPEN), self.ask(self.MODE)) == (opened, mode):
                break
        return True

    def awake(self) -> bool:
        """False: a program that is still loading, or hangs, and has a Chinese, Japanese or Korean keyboard. Nobody can say then what its
        input method would make of the keys. (With other keyboards the keys simply wait.)"""
        if self._send(self._field, 0, 0, 0, 3000) is not None:
            return True
        self._user.GetWindowThreadProcessId.argtypes, self._user.GetWindowThreadProcessId.restype = [wintypes.HWND, ctypes.c_void_p], wintypes.DWORD
        self._user.GetKeyboardLayout.argtypes, self._user.GetKeyboardLayout.restype = [wintypes.DWORD], ctypes.c_size_t
        return self._user.GetKeyboardLayout(self._user.GetWindowThreadProcessId(self.window, None)) & 0x3FF not in (0x04, 0x11, 0x12)

    def closed(self) -> bool:
        return not self._user.IsWindow(self._field)

    def give_back_later(self, opened, mode, letters):
        self._send(self._field, 0, 0, 0, 30000, flags=0)      # until it wakes: Windows answers for a window that hangs, and the keys still wait
        time.sleep(min(5.0, 0.005 * letters))
        self.settled(30, letters, unanswered=60)
        self.give_back(opened, mode, wait_ms=30000, flags=0)


_giving_back = {}      # the windows of input methods that still have to be switched back, and the thread that waits for each


@atexit.register
def _wait_for_them():
    for thread in list(_giving_back.values()):
        thread.join(3)


def _reading_time(letters: int, since: float) -> float:
    """5 ms for each letter, less the time the typing took, and 0.15 s in any case: the last key is on its way."""
    return 0.15 + max(0.0, min(5.0, 0.005 * letters) - (time.monotonic() - since))


@contextmanager
def _plain_letters(letters: int):
    """While keys are sent: the input method of the field is switched to plain letters, and back afterwards. With Microsoft Pinyin
    "abc def" arrived as 按不出. Gives {"plain": False} when it cannot be switched, and adds "later" when the window is too busy to be
    switched back now (Enter started something long): a thread does it as soon as the window answers. Keys stay keys, because some
    programs (PowerShell's console, remote desktops, virtual machines) drop a character that comes without one."""
    how = {"plain": True}
    try:
        method = _InputMethod()
        before = _giving_back.get(method.window)
    except Exception:
        before = None
    if before and before.is_alive():
        before.join(5)
        if before.is_alive():      # what is typed now would be read after the switch back
            raise RuntimeError("the window is still busy with what was typed before, so nothing was typed; wait, look at it, then call again")
    try:
        awake = method.awake()
    except Exception:
        awake = True
    if not awake:
        raise RuntimeError("the window does not answer (it is busy, or it runs with more rights), so nothing was typed; wait, look at it, then call again")
    try:
        opened, mode = (method.ask(method.OPEN), method.ask(method.MODE)) if method.writes() else (0, 0)
    except Exception:
        opened = 0
    if not opened:
        yield how
        return
    with HANDS.restoring():
        patience = 0.6      # the person has stopped Ruyi and waits to hear so
        since = time.monotonic()
        try:
            method.ask(method.SET_MODE, 0)
            how["plain"] = not method.writes()
            yield how
            HANDS.sleep(_reading_time(letters, since))
            patience = 4
        except front.Moved:      # the letters that did arrive are read before the switch back, too
            HANDS.sleep(_reading_time(how.get("typed", 0), since))
            patience = 4
            raise
        finally:
            if not ((method.closed() or method.settled(patience, letters)) and method.give_back(opened, mode)):
                how["later"] = True
                _giving_back[method.window] = threading.Thread(target=method.give_back_later, args=(opened, mode, letters), daemon=True)
                _giving_back[method.window].start()


def _type_character(char: str, interval: float) -> None:
    """The character is sent as itself and not as a key, so no input method sees it. Enter and Tab stay keys."""
    if char in "\r\n\t":
        pyautogui.press(char)
    else:
        units = char.encode("utf-16-le")
        for at in range(0, len(units), 2):
            unit = int.from_bytes(units[at:at + 2], "little")
            HANDS.key(0, unit, KEY_UNICODE)
            HANDS.key(0, unit, KEY_UNICODE | KEYUP)
    pyautogui.sleep(interval)


def _type_letters(text: str, interval: float, how: dict, sent: dict) -> None:
    """One letter after the other. `sent` and `how` count them, also for what comes after one that is refused (front.Moved)."""
    each = max(1, int(3 / max(interval, 0.01)))   # about three seconds of typing
    for at, char in enumerate(text):
        if at and at % each == 0:
            HANDS.renew()
        if how["plain"]:
            pyautogui.typewrite(char, interval=interval, _pause=at == len(text) - 1)
        else:
            _type_character(char, interval)
        sent["characters"] = how["typed"] = at + 1
        sent["dropped"] += how["plain"] and ord(char) > 127


# type_text routing: key-by-key typing is 20ms/char (200 chars = 4s of loop-blocking typing), and every
# "\n" is a real Enter that editors answer with auto-indent / auto-closing brackets (corrupting pasted
# code). So long or multi-line text goes through the clipboard, which pastes verbatim.
_CLIPBOARD_MIN_CHARS = 200


def _route_clipboard(text: str, use_clipboard: bool | None) -> tuple[bool, str]:
    """(use_clipboard, reason) — the auto-routing decision, kept pure so it can be unit-tested."""
    if use_clipboard is not None:
        return bool(use_clipboard), "explicit"
    if not text.isascii():
        return True, "non_ascii"
    # A trailing newline alone ("ls\n" = type it, then press Enter) is not multi-line content.
    if "\n" in text.rstrip("\r\n") or "\r" in text.rstrip("\r\n"):
        return True, "multiline"
    if len(text) > _CLIPBOARD_MIN_CHARS:
        return True, "long"
    return False, "short_ascii"


def _split_trailing_enter(text: str, reason: str) -> tuple[str, int]:
    """(body, enters): a single-line text that ends in newline(s) means "type it, then press Enter".

    A pasted trailing newline is dropped by a one-line field (search box, address bar), so the body is pasted
    and Enter pressed instead. Applies to the two routes that paste single-line text: "long" and "non_ascii"
    (ASCII "ls\\n" already gets this by being typed key by key). Multi-line text keeps its newlines verbatim
    (pasted code ends in a newline on purpose), as do explicit use_clipboard=True calls. Kept pure for tests.
    """
    if reason not in ("long", "non_ascii"):
        return text, 0
    body = text.rstrip("\r\n")
    if len(body) == len(text) or not body:
        return text, 0
    if "\n" in body or "\r" in body:
        return text, 0
    return body, text[len(body):].count("\n") or 1


def _clipboard_seq() -> int | None:
    """Windows clipboard sequence number (changes on every clipboard write); None if unavailable."""
    try:
        return int(ctypes.windll.user32.GetClipboardSequenceNumber())
    except Exception:
        return None


def _paste_wait_s(text: str) -> float:
    """How long to let the target read the clipboard before restoring it (slow/remote/Electron targets
    read it late and would otherwise paste the OLD text): 0.4s, growing with size, capped at 2s."""
    return min(2.0, 0.4 + len(text) / 20000.0)


def _type_via_clipboard(text: str, sleep=None, seq=None, sent=None) -> dict:
    """Paste `text` via the clipboard, preserving the user's prior TEXT clipboard.

    If the clipboard holds an image/files we still paste but cannot restore it (a text 'restore' would
    only destroy it further) — reported via 'displaced'. After Ctrl+V we wait for the paste to land and
    only restore if nobody else wrote the clipboard meanwhile (sequence number unchanged). `sent` notes at once that a picture is gone.
    Returns {"displaced": bool, "restore": "done" | "skipped_changed" | "failed" | "none"}.
    """
    sleep = sleep or pyautogui.sleep
    seq = seq or _clipboard_seq
    displaced = _clipboard_has_nontext()
    old = None
    if not displaced:
        try:
            old = pyperclip.paste()
        except Exception:
            old = None
    def put_back(mine) -> str:
        if old is None or displaced:
            return "none"
        now = seq()
        if mine is not None and now is not None and now != mine:
            return "skipped_changed"   # someone else copied while we pasted: don't clobber that
        try:
            pyperclip.copy(old)
            return "done"
        except Exception:
            return "failed"

    with HANDS.restoring():
        if sent is not None:
            sent["displaced"] = displaced
        pyperclip.copy(text)
        mine, before = seq(), HANDS.sent
        try:
            pyautogui.hotkey("ctrl", "v")
            sleep(_paste_wait_s(text))
        except (Stopped, Exception):   # a failed key-up can still leave a paste in flight
            if HANDS.sent - before >= 2:
                if sent is not None:
                    sent["characters"] = None
                time.sleep(min(0.5, _paste_wait_s(text)))
            put_back(mine)
            raise
        restore = put_back(mine)
    return {"displaced": displaced, "restore": restore}


@mcp.tool(audit=True)
def type_text(text: str, interval: float = 0.02, use_clipboard: bool | None = None, window: str | int | None = None) -> dict:
    """Type text with the keyboard.

    Args:
        interval: Seconds between keystrokes (not for a paste).
        use_clipboard: None = auto: paste for non-ASCII/CJK, multi-line or long (>200 chars) text (verbatim, no editor
            auto-indent), key by key for short single-line ASCII. True = force paste. False = force key by key (no CJK;
            editors may auto-indent). A single-line text ending in "\\n" is pasted without it and Enter is pressed.
        window: The window or dialog you mean (part of its title, or handle): nothing is typed when another one is in front.

    Returns:
        'ok', 'length', 'method', 'route' (why), 'restore' (of the clipboard), 'window', the one that got the text: check
        it. When another window comes to the front, including a dialog, it stops: ok false, 'characters' processed,
        the 'rest', 'in_front'. Look, then type the rest. Null 'characters' means the paste may have arrived. Check the field before retrying.
    """
    sent = {"characters": 0, "dropped": 0, "displaced": False}
    try:
        # b2-P2: 超长文本禁止逐键 typewrite(百万字符可阻塞数分钟)—— 强制走剪贴板路由
        if len(text) > 20000 and use_clipboard is False:
            return {"ok": False, "error": "text exceeds 20000 chars and use_clipboard=false would block for minutes; call with use_clipboard=true instead"}
        route_clipboard, reason = _route_clipboard(text, use_clipboard)
        try:
            with front.kept(text=True, named=window) as place:
                SHARE.typing()      # before the clipboard or the input method is touched
                out = (_pasted if route_clipboard else _lettered)(text, interval, reason, sent)
        except front.Moved as e:
            return _broken_off(e, text, **sent)
        if not out.get("trailing_enter") and (route_clipboard or not set(text) & set("\r\n")):
            place.stay()
        return place.tell(out)
    except Stopped as e:
        done = sent["characters"] if isinstance(e, NotYours) else 0
        e.more = {**_displaced(sent["displaced"]), **_uncertain_paste(sent, text),
                  **({"characters": done, "of": len(text), **({"rest": text[done:]} if len(text) - done <= front.REST else {"rest_begins": text[done:done + 60]})} if done else {})}
        raise
    except Exception as e:  # noqa: BLE001
        arrived = _uncertain_paste(sent, text)
        if not arrived and isinstance(e, NotSent):
            arrived = {"characters": sent["characters"], "of": len(text)}
        return {"ok": False, "error": str(e), **arrived, **_displaced(sent["displaced"])}


def _uncertain_paste(sent, text):
    if sent["characters"] is None:
        return {"characters": None, "of": len(text), "hint": "The paste may have arrived. Check the field before retrying."}
    return {}


def _displaced(gone: bool) -> dict:
    return {"clipboard_displaced_nontext": True,
            "note": "the clipboard held an image/files; it was replaced to paste this text and "
                    "could not be restored — re-copy that content if you still need it."} if gone else {}


def _dropped(count: int) -> dict:
    return {"warning": f"{count} non-ASCII character(s) cannot be typed key-by-key and were dropped; "
                       f"call again with use_clipboard=true to enter them."} if count else {}


def _broken_off(moved, text: str, characters: int | None, dropped: int, displaced: bool) -> dict:
    """Report progress without assuming the application accepted every character."""
    said = {"characters": characters, "of": len(text), **_dropped(dropped), **_displaced(displaced)}
    if characters is None:
        return moved.answer("the paste may have arrived.", "Check the field before retrying.", **said)
    if not characters:
        return moved.answer("nothing was typed.", **said)
    rest = text[characters:]
    where = "in 'window' and in 'then'" if moved.place.others else "in 'window'"
    did = f"Ruyi stopped after processing {characters} of {len(text)} characters {where}." if rest.strip("\r\n") else \
        "Enter was not pressed. Check the text in the field."
    # What is called the rest is typed as it stands there, so it is never a part of it.
    left, go_on = ({"rest": rest}, "type only the 'rest'.") if len(rest) <= front.REST else \
        ({"rest_begins": rest[:60]}, "go on from 'rest_begins' with the text of your call.")
    return moved.answer(did, f"Look at both windows before you go on (focus_window takes the handle), then {go_on}", **said, **left)


def _pasted(text: str, interval: float, reason: str, sent: dict) -> dict:
    # A long or non-ASCII single-line text ending in newline(s) meant "type it, then press Enter"; a
    # pasted trailing newline would be dropped by a one-line field, so paste the body and press Enter.
    body, enters = _split_trailing_enter(text, reason)
    res = _type_via_clipboard(body, sent=sent)
    sent["characters"] = len(body)
    for _ in range(enters):
        pyautogui.press("enter")
        sent["characters"] += 1
    out = {"ok": True, "length": len(text), "method": "clipboard", "route": reason,
           "restore": res["restore"]}
    if enters:
        out["trailing_enter"] = enters
    if res["displaced"]:
        out.update(_displaced(True))
    elif res["restore"] == "skipped_changed":
        out["note"] = ("the clipboard changed while pasting (another copy), so the previous "
                       "clipboard text was NOT restored over it.")
    return out


def _lettered(text: str, interval: float, reason: str, sent: dict) -> dict:
    with _plain_letters(len(text)) as how:
        _type_letters(text, interval, how, sent)
    out = {"ok": True, "length": len(text), "method": "typewrite" if how["plain"] else "characters", "route": reason, **_dropped(sent["dropped"])}
    if how.get("later"):
        out["input_method"] = "switched to plain letters; it is switched back as soon as the window, which is busy, answers"
    if "\n" in text:
        out["note"] = ("multi-line text was typed key by key: each newline is a real Enter, so the "
                       "editor may have auto-indented / auto-closed brackets. Use use_clipboard=true "
                       "to paste verbatim.")
    return out


def _validate_keys(parts: list[str]) -> list[str]:
    """Return the subset of key names pyautogui does not recognize (it silently ignores unknowns)."""
    try:
        valid = set(pyautogui.KEYBOARD_KEYS)
    except Exception:
        # b2-P2: 校验器异常时保守返回全部键名(调用方会全部拒绝),不再静默放行未知键
        return list(parts)
    return [k for k in parts if k not in valid]


# Single keys, alone or with Shift, and the few combinations with Ctrl that do not bring another window to the front.
_STAYS = frozenset({"tab", "up", "down", "left", "right", "home", "end", "pageup", "pgup", "pagedown", "pgdn", "backspace", "delete", "del", "insert"})
_CTRL_STAYS = frozenset({"a", "c", "v", "x", "z", "y", "left", "right", "home", "end"})
# And those after which another window is in front: with the Windows key (alone it opens the Start menu), and with others. Win+Up, Win+V and the
# like leave the keyboard where it is.
_WIN_LEAVES = frozenset({"win", "tab", *"abcdeimnqrstwx", *"0123456789"})
_LEAVES = frozenset(map(frozenset, (("alt", "tab"), ("alt", "shift", "tab"), ("ctrl", "alt", "tab"), ("alt", "esc"), ("alt", "f4"), ("ctrl", "esc"),
                                    ("ctrl", "shift", "esc"))))


def _leaves(parts: list[str]) -> bool:
    keys = [key.removesuffix("left").removesuffix("right") or key for key in ("esc" if key == "escape" else key for key in parts)]
    return keys[-1] in _WIN_LEAVES if "win" in keys else frozenset(keys) in _LEAVES


def _pressed(parts: list[str], window=None, **said) -> dict:
    """Presses them for the window that is in front now, and for no other. The answer names it."""
    leaves = _leaves(parts)
    try:
        with front.kept(once=True, named=window, leaves=leaves) as place:
            if len(parts) > 1:
                pyautogui.hotkey(*parts)
            else:
                pyautogui.press(parts[0])
    except front.Moved as e:
        return e.answer("the key was not pressed.", **said)
    with_ctrl, key = "ctrl" in parts[:-1], parts[-1]
    if leaves:
        place.leave()
    elif set(parts[:-1]) <= {"shift", "ctrl"} and (key in _CTRL_STAYS if with_ctrl else key in _STAYS or len(key) == 1):
        place.stay()
    return place.tell({"ok": True, **said})


@mcp.tool(audit=True)
def press_key(key: str, window: str | int | None = None, behind: str | int | None = None, seconds: float = 0) -> dict:
    """Press a single key or key combination.

    Args:
        key: Key name (e.g. "enter", "tab", "escape", "f5", "delete")
             or combination with + (e.g. "ctrl+c", "alt+f4", "ctrl+shift+s").
        window: As in type_text.
        behind: As in mouse_click. Single keys only.
        seconds: Hold it so long, at most 30 (with 'behind' only).

    Returns:
        'ok', the key and the 'window' that got it.
    """
    try:
        parts = [k.strip().lower() for k in key.split("+")] if "+" in key else [key.strip().lower()]
        bad = _validate_keys(parts)
        if bad:
            return {"ok": False, "error": f"unknown key name(s): {bad}. Use names like enter, tab, esc, "
                                          f"space, f5, ctrl, alt, shift, win, delete, up/down/left/right."}
        if behind not in (None, ""):
            return background.key(behind, "+".join(parts), seconds)
        if seconds:
            return {"ok": False, "error": "'seconds' works together with 'behind' only; use key_down and key_up for the window in front. Nothing was pressed."}
        return _pressed(parts, window, key=key)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def hotkey(keys: str | list[str]) -> dict:
    """Press a keyboard shortcut (multiple keys held simultaneously).

    Args:
        keys: Shortcut such as "ctrl+l" or a list such as ["ctrl", "shift", "s"].

    Returns:
        'ok', the keys and the 'window' that got them.
    """
    try:
        if isinstance(keys, str):
            parts = [k.strip().lower() for k in keys.split("+") if k.strip()]
        elif isinstance(keys, list):
            parts = [str(k).strip().lower() for k in keys if str(k).strip()]
        else:
            return {"ok": False, "error": "keys must be a '+'-separated string or a list of key names"}
        if not parts:
            return {"ok": False, "error": "provide at least one key"}
        bad = _validate_keys(parts)
        if bad:
            return {"ok": False, "error": f"unknown key name(s): {bad}. Use names like ctrl, alt, shift, "
                                          f"win, enter, tab, esc, f1-f12, a-z, 0-9."}
        return _pressed(parts, keys=parts)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def key_down(key: str) -> dict:
    """Hold down a key (useful for drag operations or key combinations).

    Args:
        key: Key to hold down.
    """
    try:
        k = key.strip().lower()
        if _validate_keys([k]):
            return {"ok": False, "error": f"unknown key name: {key}"}
        try:
            with front.kept(once=True) as place:
                pyautogui.keyDown(k)
        except front.Moved as e:
            return e.answer("the key was not pressed.", key=key)
        if k in front.HELD:
            place.stay()
        return place.tell({"ok": True, "key": key, "state": "down"})
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def key_up(key: str) -> dict:
    """Release a held key.

    Args:
        key: Key to release.
    """
    try:
        k = key.strip().lower()
        if _validate_keys([k]):
            return {"ok": False, "error": f"unknown key name: {key}"}
        pyautogui.keyUp(k)
        return {"ok": True, "key": key, "state": "up"}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}
