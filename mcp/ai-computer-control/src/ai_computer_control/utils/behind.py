"""Keys and clicks for one window that stays where it is: covered, behind others, without the keyboard. For games and drawings, whose parts have no names
for ui_step.

Windows puts such a message into the queue of the program, and nowhere else. The pointer does not move, the window in front stays in front, and what the
person types meanwhile goes where it always goes. What a program makes of it is its own affair:
  - it sees the message, so whoever reads WM_KEYDOWN and WM_LBUTTONDOWN reacts as to a real key or click;
  - whoever asks Windows for the state of the keyboard (GetAsyncKeyState, DirectInput, Raw Input) sees nothing. That is most of what turns a camera with
    the mouse, and every shortcut with Ctrl or Alt.
Nobody can tell from outside which of the two it is, so the answer says that somebody has to look. What was measured with Unreal: docs/unreal.md.
"""

import ctypes
import sys
from ctypes import wintypes as w

from ai_computer_control.utils import front, screens
from ai_computer_control.utils.hands import HANDS
from ai_computer_control.utils.sharing import SHARE

_DOWN, _UP, _CHAR = 0x0100, 0x0101, 0x0102
_MOVE = 0x0200
_BUTTONS = {"left": (0x0201, 0x0202, 0x0203, 0x0001), "right": (0x0204, 0x0205, 0x0206, 0x0002), "middle": (0x0207, 0x0208, 0x0209, 0x0010)}      # down, up, second down of a double click, held
_EXTENDED = frozenset({0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2D, 0x2E, 0x6F, 0xA3, 0xA5})      # arrows, Home, Insert, …: keys with a second place
PRESS_S = 0.06              # a program that looks once for each picture sees a shorter one not at all
LONGEST_S = 30.0
NOTE = "It went to this window alone, and nobody can tell from outside whether the program listens to such messages: look (window_screenshot)."


class Windows:
    """The few questions to Windows that only this file has. Tests put an object with the same methods in its place."""

    def __init__(self):
        u = self._u = ctypes.WinDLL("user32", use_last_error=True)
        u.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
        u.MapVirtualKeyW.argtypes = [w.UINT, w.UINT]
        u.ScreenToClient.argtypes = [w.HWND, ctypes.POINTER(w.POINT)]
        u.ChildWindowFromPointEx.argtypes, u.ChildWindowFromPointEx.restype = [w.HWND, w.POINT, w.UINT], w.HWND
        u.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.c_void_p]
        u.GetGUIThreadInfo.argtypes = [w.DWORD, ctypes.POINTER(front.GuiThread)]
        u.IsChild.argtypes = [w.HWND, w.HWND]
        u.GetClassLongW.argtypes = [w.HWND, ctypes.c_int]

    def post(self, handle, message, what, value):
        if not self._u.PostMessageW(handle, message, what, value):
            code = ctypes.get_last_error()
            raise OSError("this window belongs to a program with more rights than Ruyi, and Windows lets nothing through to it" if code == 5
                          else f"Windows did not take the message for this window (error {code})")

    def doubles(self, handle):
        """Whether Windows tells this window of a double click with a message of its own (CS_DBLCLKS)."""
        return bool(self._u.GetClassLongW(handle, -26) & 0x0008)

    def scan(self, key):
        return self._u.MapVirtualKeyW(key, 0)

    def inside(self, handle, x, y):
        """(the part of the window at this place of the screen, x and y in it)."""
        while True:
            at = w.POINT(x, y)
            self._u.ScreenToClient(handle, ctypes.byref(at))
            part = self._u.ChildWindowFromPointEx(handle, at, 0x0001 | 0x0002)      # none that is hidden or switched off
            if not part or part == handle:
                return handle, at.x, at.y
            handle = part

    def typed(self, handle):
        """The part of this window that has the keyboard whenever the window has it, or the window."""
        info = front.GuiThread(ctypes.sizeof(front.GuiThread))
        there = self._u.GetGUIThreadInfo(self._u.GetWindowThreadProcessId(handle, None), ctypes.byref(info)) and info.focus
        return there if there and self._u.IsChild(handle, there) else handle


WINDOWS = Windows() if sys.platform == "win32" else None


def _window(window):
    """(handle, None), or (0, the refusal)."""
    from ai_computer_control.utils import wincap
    if isinstance(window, int) and not isinstance(window, bool) or str(window).isdigit():
        handle = int(window)
        return (front.WINDOWS.around(handle), None) if front.WINDOWS.exists(handle) else (0, {"ok": False, "error": f"there is no window with the handle {handle}"})
    chosen, several = wincap._pick_window(str(window), wincap._enum_matches(str(window)))
    if several:
        return 0, {"ok": False, "error": f"{len(several)} windows have '{window}' in their title; nothing was sent. Name one by its handle.",
                   "candidates": [{"handle": int(handle), "title": title} for handle, title in several[:10]]}
    return (chosen[0], None) if chosen else (0, {"ok": False, "error": f"no window with '{window}' in its title; nothing was sent"})


def _begin(window):
    handle, no = _window(window)
    if no:
        return handle, no
    if front.WINDOWS.out_of_reach(handle):
        return 0, {"ok": False, "error": "this window belongs to a program with more rights than Ruyi (run as administrator), and Windows lets nothing through to it; nothing was sent. "
                                         "The person has to do this step.", "window": front.names(handle)}
    SHARE.controls(handle)
    HANDS.begin()
    return handle, None


def _let_go(there, message, what, value):
    """The key or button up again. False: the window is gone, for example because Escape has closed it; then there is nothing to let go."""
    try:
        WINDOWS.post(there, message, what, value)
        return True
    except OSError:
        if front.WINDOWS.exists(there):
            raise
        return False


def _place(x, y):
    return (int(y) & 0xFFFF) << 16 | int(x) & 0xFFFF


def key(window, name, seconds=0.0):
    """One key, down and up again. `name` as pyautogui calls it."""
    import pyautogui
    code = pyautogui.platformModule.keyboardMapping.get(name)
    if not 0 <= float(seconds or 0) <= LONGEST_S:
        return {"ok": False, "error": f"seconds is 0 to {LONGEST_S:.0f}. Nothing was sent."}
    if code is None or code & 0xFF00 or "+" in name and len(name) > 1:
        return {"ok": False, "error": f"'{name}' cannot be sent to a window that is not in front: only single keys without Shift, Ctrl or Alt can, because a program asks Windows "
                                      "whether those are held. Nothing was sent."}
    handle, no = _begin(window)
    if no:
        return no
    whose = front.names(handle)
    there, scan = WINDOWS.typed(handle), WINDOWS.scan(code) << 16 | (0x01000000 if code in _EXTENDED else 0) | 1
    HANDS.check()
    WINDOWS.post(there, _DOWN, code, scan)
    try:
        HANDS.sleep(max(PRESS_S, float(seconds or 0)))
    finally:      # also when the person has stopped Ruyi: nothing stays held down
        still = _let_go(there, _UP, code, scan | 0xC0000000)
    return {"ok": True, "key": name, "behind": True, "window": whose, **({"note": NOTE} if still else {"closed": True})}


def click(window, x, y, button="left", clicks=1, arrangement=None):
    """A click at a place of the screen, for this window only, whatever lies over it."""
    if button not in _BUTTONS:
        return {"ok": False, "error": "button must be left, right or middle"}
    if int(clicks) not in (1, 2, 3):
        return {"ok": False, "error": "clicks is 1 to 3 with 'behind'; nothing was clicked"}
    no = screens.outdated(arrangement, screens.now())
    if no:
        return no
    handle, no = _begin(window)
    if no:
        return no
    from ai_computer_control.utils import wincap
    if SHARE.windows.small(handle):
        return {"ok": False, "error": "this window is minimized, so it has no places; nothing was clicked", "window": front.names(handle)}
    left, top, width, height = SHARE.windows.rect(handle)
    if not (left <= x < left + width and top <= y < top + height):
        return {"ok": False, "error": f"({x},{y}) does not lie in this window ({width}x{height} at {left},{top}); nothing was clicked", "window": front.names(handle)}
    if abs(wincap._stretch(handle, (left, top, left + width, top + height)) - 1) > 0.01:      # it counts its places in another size, and nobody has measured what arrives there
        return {"ok": False, "error": "Windows enlarges this window, because its program knows nothing of scaling, so a place in it cannot be named reliably; nothing was clicked. "
                                      "ui_step works by the names of the controls.", "window": front.names(handle)}
    whose = front.names(handle)
    part, inner_x, inner_y = WINDOWS.inside(handle, int(x), int(y))
    down, up, second, held = _BUTTONS[button]
    at, doubles, still = _place(inner_x, inner_y), WINDOWS.doubles(part), True
    for n in range(int(clicks)):
        HANDS.check()
        if n and not front.WINDOWS.exists(part):
            return {"ok": False, "error": f"the window closed after {n} of {clicks} clicks", "clicks": n, "behind": True, "closed": True, "window": whose}
        WINDOWS.post(part, _MOVE, 0, at)
        WINDOWS.post(part, second if n == 1 and doubles else down, held, at)
        try:
            HANDS.sleep(PRESS_S)
        finally:
            still = _let_go(part, up, 0, at)
        HANDS.sleep(PRESS_S)
    return {"ok": True, "x": x, "y": y, "button": button, "clicks": clicks, "behind": True, "window": whose, **({"note": NOTE} if still else {"closed": True})}
