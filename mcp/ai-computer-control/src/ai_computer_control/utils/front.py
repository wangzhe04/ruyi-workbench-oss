"""Which window has the keyboard, and whether it still is the one that the keys are meant for.

Windows gives every key to the window that is in front at that very moment. So the window that is in front when a tool begins to type is
remembered, and right before each key that goes down (Hands.key) it is looked at again. That is one question to Windows and takes about a
microsecond. When the keyboard has gone to another program nothing more is sent, and the answer says how much arrived and which window is in
front now: the model can look, and go on from there.

What belongs to the remembered window, so that typing goes on
  Another window in front is no mistake when it is one of the same owner (a dialog, whatever process shows it), a menu, a list or a message of
  the same program, a dialog without an owner that holds the program, the window of an input method, or the search that takes over from the Start
  menu with the first letter. A popup that never takes the keyboard is never in front, so nobody asks for it. For an instant, while the keyboard
  goes from one window to the next, no window is in front at all.
What does not
  Every other program, and another document window of the same one: letters for one document are as wrong in the other. An owner that nobody can
  see does not make two windows one: in some older programs a hidden window owns all documents.
Where typing does not even begin
  On the desktop and the taskbar, where letters choose an icon. In another window than the caller has named. In a batch: in the window from before
  a shortcut that brings another one to the front (Win+R, Alt+Tab), which takes a moment.
What is not seen: another tab of the same window. For Windows it is the same window.
"""

import contextvars
import ctypes
import ntpath
import sys
import time
from contextlib import contextmanager
from ctypes import wintypes as w

from ai_computer_control.utils.hands import HANDS

NOBODY_S = 0.5              # so long nobody may have the keyboard while it goes from one window to the next
COMES_S = 1.5               # so long after Win+R or Alt+Tab another window may take to come to the front
STILL_S = 0.05              # and so long it has to stay there: Alt+Tab shows a window of its own before
TITLE = 80                  # characters of a title in an answer
REST = 300                  # characters of what is left to type: more than one by one are typed without being asked to
# A title bar, a frame to size it, a button to make it small, or a place in the taskbar: a window of its own. Menus and completion lists have none.
_CAPTION, _SIZES, _APP = 0x00C00000, 0x00040000 | 0x00020000, 0x00040000
_SHELL = frozenset({"Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW"})      # taskbar and desktop: one process with the Explorer windows
_FRAME = "ApplicationFrameWindow"                                                         # one process draws these for all apps from the store
_INPUT_METHODS = frozenset({"textinputhost.exe", "ctfmon.exe", "chsime.exe", "chtime.exe", "imebroker.exe"})
_START = frozenset({"startmenuexperiencehost.exe", "searchhost.exe", "searchapp.exe", "searchui.exe"})      # one thing for a person, two programs
_INPUT_CLASSES = frozenset({"IME", "MSCTFIME UI"})
MODIFIERS = frozenset({0x10, 0x11, 0x12, 0x5B, 0x5C, *range(0xA0, 0xA6)})


class GuiThread(ctypes.Structure):
    """Which window has the keyboard, as GetGUIThreadInfo says it."""
    _fields_ = [("size", w.DWORD), ("flags", w.DWORD), ("active", w.HWND), ("focus", w.HWND), ("others", w.HWND * 4), ("caret", w.RECT)]


class Windows:
    """The few questions to Windows. Tests put an object with the same methods in the place of WINDOWS."""

    def __init__(self):
        u, k = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")      # own objects: argtypes set here change nothing for others
        self._u, self._k = u, k
        u.GetForegroundWindow.argtypes, u.GetForegroundWindow.restype = [], w.HWND
        u.GetAncestor.argtypes, u.GetAncestor.restype = [w.HWND, w.UINT], w.HWND
        u.GetWindow.argtypes, u.GetWindow.restype = [w.HWND, w.UINT], w.HWND
        u.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
        u.GetWindowLongW.argtypes, u.GetWindowLongW.restype = [w.HWND, ctypes.c_int], ctypes.c_ulong
        u.WindowFromPoint.argtypes, u.WindowFromPoint.restype = [w.POINT], w.HWND
        u.IsWindow.argtypes = u.IsWindowEnabled.argtypes = u.IsWindowVisible.argtypes = [w.HWND]
        u.GetWindowRect.argtypes, u.GetGUIThreadInfo.argtypes = [w.HWND, ctypes.POINTER(w.RECT)], [w.DWORD, ctypes.POINTER(GuiThread)]
        u.GetClassNameW.argtypes = u.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
        u.FindWindowExW.argtypes, u.FindWindowExW.restype = [w.HWND, w.HWND, w.LPCWSTR, w.LPCWSTR], w.HWND
        k.OpenProcess.argtypes, k.OpenProcess.restype = [w.DWORD, w.BOOL, w.DWORD], w.HANDLE
        k.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD)]
        k.CloseHandle.argtypes = [w.HANDLE]

    def front(self):
        """The window that gets the keys now, 0 when none does."""
        return self._u.GetForegroundWindow() or 0

    def exists(self, handle):
        return bool(self._u.IsWindow(handle))

    def enabled(self, handle):
        return bool(self._u.IsWindowEnabled(handle))

    def owners(self, handle):
        """The chain of owners, the nearest first. Not GetAncestor: that one knows the owner of a popup only, and a dialog of WPF is none."""
        found = []
        while len(found) < 20 and (handle := self._u.GetWindow(handle, 4)):
            found.append(handle)
        return found

    def root(self, handle):
        """The end of the chain of owners."""
        return [handle, *self.owners(handle)][-1]

    def seen(self, handle):
        """Whether it can be seen at all: it is shown, and has a size."""
        box = w.RECT()
        return bool(self._u.IsWindowVisible(handle) and self._u.GetWindowRect(handle, ctypes.byref(box)) and box.right > box.left and box.bottom > box.top)

    def field(self, handle):
        """The class of the control in this window that has the keyboard, '' for none."""
        typed = GuiThread(ctypes.sizeof(GuiThread))
        there = self._u.GetGUIThreadInfo(self._u.GetWindowThreadProcessId(handle, None), ctypes.byref(typed)) and typed.focus
        return self.class_name(there) if there else ""

    def around(self, handle):
        """The window in which a control with a handle of its own stands."""
        return self._u.GetAncestor(handle, 2) or handle

    def under(self, x, y):
        """The window that would get a click there, 0 for none."""
        there = self._u.WindowFromPoint(w.POINT(int(x), int(y)))
        return self.around(there) if there else 0

    def process(self, handle):
        """The process whose window this is. For an app from the store: the app, not the process that draws its frame."""
        inside = self._u.FindWindowExW(handle, None, "Windows.UI.Core.CoreWindow", None) if self.class_name(handle) == _FRAME else None
        pid = w.DWORD()
        self._u.GetWindowThreadProcessId(inside or handle, ctypes.byref(pid))
        return pid.value

    def program(self, pid):
        """The full path of its program, '' when Windows does not tell."""
        process = self._k.OpenProcess(0x1000, False, pid)      # PROCESS_QUERY_LIMITED_INFORMATION: also for a program with more rights
        if not process:
            return ""
        try:
            path, size = ctypes.create_unicode_buffer(1024), w.DWORD(1024)
            return path.value if self._k.QueryFullProcessImageNameW(process, 0, path, ctypes.byref(size)) else ""
        finally:
            self._k.CloseHandle(process)

    def styles(self, handle):
        return self._u.GetWindowLongW(handle, -16), self._u.GetWindowLongW(handle, -20)

    def class_name(self, handle):
        text = ctypes.create_unicode_buffer(256)
        self._u.GetClassNameW(handle, text, 256)
        return text.value

    def title(self, handle):
        text = ctypes.create_unicode_buffer(512)
        self._u.GetWindowTextW(handle, text, 512)      # of another program: what Windows has noted, without asking the program
        return text.value


WINDOWS = Windows() if sys.platform == "win32" else None
_row = contextvars.ContextVar("ruyi_front_row", default=None)      # of a running batch: the window of the last letters


def names(handle):
    """A window as the answers call it. None for no window."""
    if not handle:
        return None
    title = WINDOWS.title(handle)
    return {"handle": int(handle), "title": title if len(title) <= TITLE else title[:TITLE - 1] + "…",
            "process": ntpath.basename(WINDOWS.program(WINDOWS.process(handle)))}


def now():
    """The window in front. While the keyboard goes from one window to the next there is none for an instant."""
    handle, end = WINDOWS.front(), None
    while not handle:
        end = end or time.monotonic() + NOBODY_S
        if time.monotonic() > end:
            return 0
        HANDS.sleep(0.005)
        handle = WINDOWS.front()
    return handle


def belongs(handle, place):
    """'' when the window in front counts as the remembered one, otherwise what it is."""
    pid, kind = WINDOWS.process(handle), WINDOWS.class_name(handle)
    program, owners = ntpath.basename(WINDOWS.program(pid)).lower(), WINDOWS.owners(handle)
    if program in _INPUT_METHODS or kind in _INPUT_CLASSES or place.handle in owners or handle in place.owners:
        return ""
    if owners and place.owners and owners[-1] == place.owners[-1] and WINDOWS.seen(owners[-1]):      # two dialogs of one document
        return ""
    if program in _START and place.names["process"].lower() in _START:
        return ""
    if pid != place.pid:
        return "same" if program and program == place.names["process"].lower() else "other"
    if kind == "#32770" or WINDOWS.exists(place.handle) and not WINDOWS.enabled(place.handle):      # a message box; a dialog that holds the program
        return ""
    return "same" if framed(handle) or kind in _SHELL else ""


def framed(handle):
    """A window of its own, and no menu or list of another one."""
    style, extra = WINDOWS.styles(handle)
    return bool(style & _CAPTION == _CAPTION or style & _SIZES or extra & _APP)


_WHY = {"other": "Another program's window came to the front", "same": "Another window of the same program came to the front",
        "none": "No window has the keyboard any more", "desk": "The desktop or the taskbar has the keyboard, and no window for a text is open there",
        "named": "The window that you named is not in front", "still": "No other window has come to the front since the shortcut"}
GO_ON = "Look at both windows before you go on (focus_window takes the handle)."
_NEXT = {"desk": "Bring the window for the text to the front first (focus_window, launch_application).", "named": "focus_window brings it there.",
         "still": "Look at the window in front. If it is the right one, do the rest in a call of its own."}


class Moved(Exception):
    """The next key would arrive in another window than the one it is meant for. Nothing was sent since this was seen."""

    def __init__(self, place, handle, what):
        super().__init__(f"{_WHY[what]}, so nothing was typed there.")
        self.place, self.in_front, self.what = place, names(handle), what

    def answer(self, did, go_on=None, **more):
        """What the tool says: that it is not done, which window the keys were for and which one is in front now."""
        began = {} if self.what in _NEXT else self.place.tell({})      # otherwise it did not even begin
        return {"ok": False, "window_changed": self.what not in _NEXT, "error": f"{_WHY[self.what]}, so {did} {go_on or _NEXT.get(self.what, GO_ON)}",
                **more, **began, "in_front": self.in_front}


class Place:
    """The window that the keys are meant for, and what belongs to it."""

    def __init__(self, handle, once=False):
        self.handle, self.once, self.names = handle, once, names(handle)
        self.pid, self.owners = (WINDOWS.process(handle), WINDOWS.owners(handle)) if handle else (0, [])      # now: it can be gone afterwards
        self.family = [handle]      # it and the windows that took over from it, in this order
        self.over = not handle and once      # a shortcut of Windows itself (Win+R) needs no window

    def look(self, vk=0):
        """Before a key goes down."""
        if self.over:
            return
        handle = WINDOWS.front()
        if handle != self.family[-1]:
            self._judge(handle or now())
        self.over = self.once and vk not in MODIFIERS      # after Alt+Tab the other window is what was wanted

    def _judge(self, handle):
        if handle not in self.family:
            what = belongs(handle, self) if handle else "none"
            if what:
                raise Moved(self, handle, what)
        else:
            self.family.remove(handle)
        self.family.append(handle)

    def tell(self, out):
        """Which window got the keys, for the answer of the tool."""
        out["window"] = self.names
        if len(self.family) > 1:
            out["then"] = [names(handle) or {"handle": int(handle)} for handle in self.family if handle != self.handle]
        return out

    def stay(self):
        """What was typed cannot have brought another window to the front, so the next keys of the same batch are meant for this one too."""
        row = _row.get()
        if row is not None and self.handle:
            row["place"] = self

    def leave(self):
        """These keys bring another window to the front, and that takes a moment. Until a step looks for a window itself, the keys of this batch
        are not meant for the window in which the shortcut was pressed."""
        row = _row.get()
        if row is not None:
            row["left"] = self.family[-1]


def _arrived(left):
    """The window in front as soon as it is another one than `left`, and stays there for a moment. 0: none has come."""
    end, seen, since = time.monotonic() + COMES_S, 0, 0.0
    while True:
        handle, at = WINDOWS.front(), time.monotonic()
        if handle != seen:
            seen, since = handle, at
        if seen and seen != left and at - since >= STILL_S:
            return seen
        if at > end:
            return 0
        HANDS.sleep(0.005)


def is_named(wanted, handle):
    """Whether this window, or one that owns it, is the one with this handle or these words in its title."""
    words, family = str(wanted).strip().casefold(), [handle, *WINDOWS.owners(handle)] if handle else []
    return any(words == str(one) or words in WINDOWS.title(one).casefold() for one in family)


@contextmanager
def kept(handle=None, once=False, text=False, named=None, leaves=False):
    """The keys that this thread sends meanwhile are meant for the window in front, or for `handle`. Raises Moved instead of sending one to
    another. `once`: a shortcut, which counts as sent with its first key that is no modifier. `text`: letters, which the desktop itself does
    not take. `named`: the window that the caller means, by handle or title. `leaves`: this shortcut brings another window to the front."""
    row = _row.get()
    place, left = (row.pop("place", None), row.get("left")) if row else (None, None)
    if place:
        place.once, place.over = once, False
        place.look(0x10)
    else:
        if left and not handle and not leaves and not _arrived(left):
            raise Moved(None, WINDOWS.front(), "still")
        place = Place(handle or now(), once)
        if not place.handle and not once:
            raise Moved(place, 0, "none")
        if handle:
            place.look(0x10)
    at = place.family[-1]
    if named not in (None, "") and not is_named(named, at):
        raise Moved(place, at, "named")
    if text and WINDOWS.class_name(at) in _SHELL and WINDOWS.field(at) != "Edit":      # an icon that is given a new name has a field
        raise Moved(place, at, "desk")
    with HANDS.aimed(place.look):
        yield place


@contextmanager
def row():
    """Around the steps of a batch or a macro: the Enter after the letters is meant for the window that got the letters."""
    token = _row.set({})
    try:
        yield
    finally:
        _row.reset(token)


def forget():
    """A step that may bring a window to the front itself."""
    row = _row.get()
    if row:
        row.clear()
