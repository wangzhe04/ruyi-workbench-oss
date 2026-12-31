"""Where the screens are, which one is which, and whether a place that was seen is still good.

One unit
  Physical pixels of the whole desktop. The main screen begins at (0, 0), so what lies left of it or above it has negative numbers.
  Pictures, windows, controls, words and clicks all use it. Nothing is converted between them, because Windows is told first of all
  that this process handles every screen in that screen's own pixels (use_physical_pixels). Without that Windows converts, for a
  screen that is scaled differently from the main one, some of the numbers and not others, and a click lands beside its target.

Which screen
  A screen is known by its monitor device: maker, model and the socket it is plugged into. Tools show a running number, too. It is
  given at the first sight of a device and stays with it while this process runs, so a number that a model has seen never means
  another screen later. At first the numbers are those of Windows (0, 1, 2 in the order of EnumDisplayMonitors), as they always were.

The arrangement
  Where the screens are, how large, how scaled and how turned gives one number of six digits. It is computed from these facts, not
  counted: the same arrangement has the same number in every process, also after a restart. Which device a screen is does not count: with
  another cable, or another screen of the same size, every place is still where it was, also the places of a recorded macro.
  The answer of a tool that has looked at the screen carries the number, and only that one: a tool that moves a window or tells where the
  pointer is shows nothing of what is on the screens now. With a number that is not the present one nothing is clicked: the model has to
  look again. A click that brings no number is measured by the last look of this process, one in a macro by the start of the macro.

The space around the screens
  The box around all screens has corners where no screen is. Windows would push the pointer from there to the nearest screen, and the click
  would hit something else, so such a place is refused.
"""

import contextvars
import ctypes
import re
import struct
import sys
import threading
import zlib
from contextlib import contextmanager
from ctypes import wintypes as w
from typing import NamedTuple


def use_physical_pixels() -> str:
    """The first in a process who sets this decides, and pyautogui sets the older mode when it is imported. So this runs on the import of
    this file, which server.py loads before everything else."""
    if sys.platform != "win32":
        return "unset"
    user = ctypes.WinDLL("user32")
    try:
        user.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        if user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            return "per-monitor-v2"
    except AttributeError:      # Windows before 10 1703
        pass
    try:
        if ctypes.WinDLL("shcore").SetProcessDpiAwareness(2) == 0:
            return "per-monitor"
    except (AttributeError, OSError):
        pass
    return "system" if user.SetProcessDPIAware() else "unset"


MODE = use_physical_pixels()


class Screen(NamedTuple):
    device: str                 # who it is: the path of the monitor device; two of them for a picture that is duplicated
    left: int
    top: int
    right: int
    bottom: int
    work: tuple                 # left, top, right, bottom of the part without the taskbar
    dpi: int = 96
    turned: int = 0             # degrees; the rectangle is already the turned one
    primary: bool = False
    port: str = ""              # \\.\DISPLAY5. Windows gives it anew when screens come and go
    number: int = -1

    @property
    def rect(self):
        return self.left, self.top, self.right - self.left, self.bottom - self.top

    @property
    def id(self):
        """What a tool can be given instead of the number: maker and model, and four characters for the socket."""
        kind = re.search(r"#([^#]+)#", self.device)
        return f"{kind[1] if kind else 'screen'}-{zlib.crc32(self.device.lower().encode('utf-8', 'replace')) & 0xFFFF:04x}"

    def has(self, x, y):
        return self.left <= x < self.right and self.top <= y < self.bottom

    def shared(self, rect):
        """How many pixels of the rectangle x, y, width, height lie on this screen."""
        x, y, width, height = rect
        across, down = min(x + width, self.right) - max(x, self.left), min(y + height, self.bottom) - max(y, self.top)
        return across * down if across > 0 and down > 0 else 0


class Arrangement:
    """The screens at one moment. `number` is None and `box` is None when Windows says nothing about them."""

    def __init__(self, found=()):
        self.screens = tuple(found)
        facts = sorted((s[1:5], s.dpi, s.turned) for s in self.screens)
        self.number = 100000 + zlib.crc32(repr(facts).encode("utf-8", "replace")) % 900000 if facts else None

    @property
    def main(self):
        return next((s for s in self.screens if s.primary), self.screens[0] if self.screens else None)

    @property
    def box(self):
        """x, y, width, height of the smallest rectangle around all screens."""
        if not self.screens:
            return None
        left, top = min(s.left for s in self.screens), min(s.top for s in self.screens)
        return left, top, max(s.right for s in self.screens) - left, max(s.bottom for s in self.screens) - top

    def at(self, x, y):
        """The screen that shows this point. None: no screen does."""
        return next((s for s in self.screens if s.has(int(x), int(y))), None)

    def holding(self, rect):
        """The screen on which most of this rectangle lies. None: it lies on none."""
        best = max(self.screens, key=lambda s: s.shared(rect), default=None)
        return best if best and best.shared(rect) else None

    def called(self, name):
        """The screen with this number or this id."""
        text = str(name).strip().lower()
        return next((s for s in self.screens if text in (str(s.number), s.id.lower())), None)

    def rows(self):
        """What the tools say about each screen, in the order of the numbers."""
        return [{"index": s.number, "screen": s.id, "x": s.left, "y": s.top, "width": s.right - s.left, "height": s.bottom - s.top,
                 "is_primary": s.primary, "dpi": s.dpi, "scale": round(s.dpi / 96, 3), "rotation": s.turned,
                 "work": {"x": s.work[0], "y": s.work[1], "width": s.work[2] - s.work[0], "height": s.work[3] - s.work[1]}}
                for s in self.screens]


class _Info(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("all", w.RECT), ("work", w.RECT), ("flags", w.DWORD), ("port", w.WCHAR * 32)]


class _Device(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("name", w.WCHAR * 32), ("words", w.WCHAR * 128), ("flags", w.DWORD), ("id", w.WCHAR * 128),
                ("key", w.WCHAR * 128)]


class Windows:
    """What Windows says about its screens. Tests put an object with the same method in its place."""

    def __init__(self):
        u = self._u = ctypes.WinDLL("user32")       # an own object: argtypes set here change nothing for others
        self._each = ctypes.WINFUNCTYPE(w.BOOL, w.HMONITOR, w.HDC, ctypes.POINTER(w.RECT), w.LPARAM)
        u.EnumDisplayMonitors.argtypes = [w.HDC, ctypes.c_void_p, self._each, w.LPARAM]
        u.GetMonitorInfoW.argtypes = [w.HMONITOR, ctypes.POINTER(_Info)]
        u.EnumDisplayDevicesW.argtypes = [w.LPCWSTR, w.DWORD, ctypes.POINTER(_Device), w.DWORD]
        u.EnumDisplaySettingsW.argtypes = [w.LPCWSTR, w.DWORD, ctypes.c_void_p]
        self._dpi_of = None
        try:
            self._dpi_of = ctypes.WinDLL("shcore").GetDpiForMonitor
            self._dpi_of.argtypes = [w.HMONITOR, ctypes.c_int, ctypes.POINTER(w.UINT), ctypes.POINTER(w.UINT)]
        except (AttributeError, OSError):
            pass

    def screens(self):
        found = []

        def one(monitor, _dc, _rect, _data):
            found.append(monitor)
            return True

        self._u.EnumDisplayMonitors(None, None, self._each(one), 0)
        return [screen for screen in map(self._screen, found) if screen]

    def _screen(self, monitor):
        info = _Info(ctypes.sizeof(_Info))
        if not self._u.GetMonitorInfoW(monitor, ctypes.byref(info)):
            return None      # unplugged at this very moment
        around, work = info.all, info.work
        return Screen(self._device(info.port), around.left, around.top, around.right, around.bottom, (work.left, work.top, work.right, work.bottom),
                      self.dpi(monitor), self._turned(info.port), bool(info.flags & 1), info.port)

    def _device(self, port):
        found, row = [], _Device()
        for number in range(32):
            row.size = ctypes.sizeof(_Device)
            if not self._u.EnumDisplayDevicesW(port, number, ctypes.byref(row), 1):      # 1: the path of the device, not the name of its driver
                break
            found.append((row.flags & 1, row.id))
        return "|".join(sorted(path for on, path in found if on and path)) or port      # a remote session may have no monitor device

    def dpi(self, monitor):
        across, down = w.UINT(96), w.UINT(96)
        if self._dpi_of:
            self._dpi_of(monitor, 0, ctypes.byref(across), ctypes.byref(down))
        return int(across.value) or 96

    def _turned(self, port):
        mode = ctypes.create_string_buffer(220)       # DEVMODEW; its size stands at 68, the orientation at 84
        struct.pack_into("<H", mode, 68, 220)
        if not self._u.EnumDisplaySettingsW(port, 0xFFFFFFFF, mode):
            return 0
        return struct.unpack_from("<I", mode, 84)[0] % 4 * 90


WINDOWS = Windows() if sys.platform == "win32" else None
_lock = threading.Lock()
_numbers = {}                   # device -> its number; none is ever given twice
_looked = None                  # the number of the last look
_began = contextvars.ContextVar("ruyi_screens_began", default=None)      # the number with which the running batch or macro began


def now() -> Arrangement:
    """Asked anew each time: it takes a fraction of a millisecond, and a screen can go at any moment."""
    try:
        rows = WINDOWS.screens()
    except Exception as e:  # noqa: BLE001 — without the screens the tools work as on a computer that says nothing about them
        if WINDOWS is not None:
            print(f"[Ruyi Computer Control] cannot read the screens: {type(e).__name__}: {e}", file=sys.stderr)
        rows = []
    found, seen = [], set()
    with _lock:
        for screen in rows:
            device = screen.device if screen.device not in seen else f"{screen.device}|{screen.port}"
            seen.add(device)
            found.append(screen._replace(device=device, number=_numbers.setdefault(device, len(_numbers))))
    return Arrangement(sorted(found, key=lambda s: s.number))


def unplugged(name):
    """The id of the screen that had this number, when it is no longer there."""
    with _lock:
        return next((Screen(device, 0, 0, 0, 0, ()).id for device, number in _numbers.items() if str(number) == str(name).strip()), None)


# Tools whose answer shows what is on the screens (act_and_verify does when it returns a picture). After any other tool a place from an old
# picture is as old as before.
SEES = frozenset({
    "screenshot", "screenshot_region", "window_screenshot", "observe", "find_on_screen", "find_template", "find_all_templates",
    "vision_click", "wait_for_image", "ocr_screen", "ocr_click", "ocr_find_text", "ui_inspect", "ui_find",
})


def before(tool):
    """The number that belongs to what this tool is going to see. None: it shows nothing of the screens."""
    return now().number if tool in SEES else None


def stamp(out, number):
    """The answer of a tool that has looked carries the number of the arrangement in which it did. A search that found nothing has shown nothing."""
    global _looked
    if number is not None and out.get("ok") and out.get("found") is not False and out.get("count") != 0:
        _looked = out.setdefault("arrangement", number)
    return out


def real(number):
    """`number` when it can be that of an arrangement, otherwise None. A model that has to fill every field writes 0 or -1: that says nothing."""
    try:
        number = int(number)
    except (TypeError, ValueError, OverflowError):
        return None
    return number if 100000 <= number <= 999999 else None


@contextmanager
def steps():
    """Around the steps of a batch or a macro. Their places were written down before the first of them ran: those without a number count for
    the screens as they are now, and no look on the way makes them newer."""
    token = _began.set(now().number)
    try:
        yield
    finally:
        _began.reset(token)


def outdated(given=None, here=None):
    """The refusal for a place from another arrangement than the present one, or None. `given` is the number that came with the place. The
    refusal does not name the present number: with it the old place would go through."""
    here = here or now()
    given, began = real(given), _began.get()
    taken = given or began or _looked
    if here.number is None or taken is None or taken == here.number:
        return None
    if not began:
        hint = ("Look again with a tool of this server (screenshot, observe, ui_find or ocr_find_text; the picture of another tool does not "
                "count) and use the coordinates from there.")
    elif taken != began:
        hint = "The macro was recorded with these other screens. Record it again, or run it without the 'arrangement' numbers if its places are still right."
    else:
        hint = "The screens changed while the steps ran. Look at what they have done so far before you start them again."
    return {"ok": False, "arrangement_changed": True,
            "error": "The screens are arranged differently than when this place was seen: one was plugged in or unplugged, moved, turned or "
                     "scaled differently. Nothing was sent.", "hint": hint}


def nowhere(what, x, y, here):
    """The refusal for a point that no screen shows."""
    left, top, width, height = here.box
    if left <= x < left + width and top <= y < top + height:
        error = (f"{what} target ({x},{y}) lies between the screens of the virtual desktop, where no screen shows anything. Windows would put "
                 f"the pointer somewhere else, so nothing was sent. The screens stand in 'monitors'.")
    else:
        error = (f"{what} target ({x},{y}) is outside the virtual desktop (x {left}..{left + width - 1}, y {top}..{top + height - 1}); "
                 f"refusing to act off-screen. Check the coordinates against get_screen_info 'virtual' "
                 f"(a secondary display can have negative coordinates).")
    return {"ok": False, "error": error, "reached": False, "virtual_desktop": {"x": left, "y": top, "width": width, "height": height},
            "monitors": short(here.screens)}


def short(screens):
    return [{"index": s.number, "x": s.left, "y": s.top, "width": s.right - s.left, "height": s.bottom - s.top} for s in screens]


def lent(here):  # noqa: ARG001 — sharing.py puts its own in this place
    """The screen that the person has lent to Ruyi. Then a look means this one, and the others are the person's."""
    return None


def beside(shown, here):
    """What an answer that knows only the screen `shown` has to say when there are more. Without it a model that has clicked on another one
    reads "nothing happened" and clicks again. It says the same to everybody: one process serves many threads, and who acted where is known
    to the thread itself."""
    if not shown or len(here.screens) < 2 or lent(here):
        return {}
    return {"other_monitors": short(s for s in here.screens if s.device != shown.device),
            "not_shown": f"Only monitor {shown.number} was looked at. If you did something on another one, look there before you repeat it: "
                         "monitor='<index>' or region='x,y,width,height' from other_monitors."}
