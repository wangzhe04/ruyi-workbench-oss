"""Which window has the keyboard, and whether it still is the one that the keys are meant for.

Windows gives every key to the window that is in front at that very moment. So the window that is in front when a tool begins to type is
remembered, and right before each key that goes down (Hands.key) it is looked at again. That is one question to Windows and takes about a
microsecond. When the keyboard has gone to another program nothing more is sent, and the answer says how much arrived and which window is in
front now: the model can look, and go on from there.

What is no reason to stop
  Completion lists, menus and popups never take the keyboard, so they are never in front and nobody asks for them. One that says of itself that
  it takes no keyboard may be in front all the same: the letters go on, but no Enter, which would choose something in it. The window of an input
  method. The search that takes over from the Start menu with the first letter. For an instant, while the keyboard goes from one window to the
  next, no window is in front at all.
What is
  Every other window, also one of the same program: another document, and above all a dialog. It would take the rest of the letters, and the Enter
  after them would press its button. Whoever wants to type into the dialog names it, in a call of its own.
Where typing does not even begin
  On the desktop and the taskbar, where letters choose an icon. In another window than the caller has named. In a batch: in the window from before
  a shortcut that brings another one to the front (Win+R, Alt+Tab), which takes a moment.
What is not seen: another tab of the same window. For Windows it is the same window.
"""

import contextvars
import ctypes
import ntpath
import os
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
_MENU, _NO_KEYBOARD, _ENTER = "#32768", 0x08000000, 0x0D      # WS_EX_NOACTIVATE
HELD = frozenset({"ctrl", "ctrlleft", "ctrlright", "shift", "shiftleft", "shiftright"})      # held down for the keys after them, in the same window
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
        u.IsWindow.argtypes = u.IsWindowEnabled.argtypes = [w.HWND]
        u.GetGUIThreadInfo.argtypes = [w.DWORD, ctypes.POINTER(GuiThread)]
        u.IsChild.argtypes = [w.HWND, w.HWND]
        u.GetClassNameW.argtypes = u.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]
        u.SendNotifyMessageW.argtypes, u.GetDlgCtrlID.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM], [w.HWND]
        u.FindWindowExW.argtypes, u.FindWindowExW.restype = [w.HWND, w.HWND, w.LPCWSTR, w.LPCWSTR], w.HWND
        k.OpenProcess.argtypes, k.OpenProcess.restype = [w.DWORD, w.BOOL, w.DWORD], w.HANDLE
        k.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ctypes.POINTER(w.DWORD)]
        k.CloseHandle.argtypes = [w.HANDLE]
        a = self._a = ctypes.WinDLL("advapi32")
        a.OpenProcessToken.argtypes = [w.HANDLE, w.DWORD, ctypes.POINTER(w.HANDLE)]
        a.GetTokenInformation.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.POINTER(w.DWORD)]
        a.GetSidSubAuthorityCount.argtypes, a.GetSidSubAuthorityCount.restype = [ctypes.c_void_p], ctypes.POINTER(ctypes.c_ubyte)
        a.GetSidSubAuthority.argtypes, a.GetSidSubAuthority.restype = [ctypes.c_void_p, w.DWORD], ctypes.POINTER(w.DWORD)
        self._ours = 0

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

    def thread(self, handle):
        """The thread that works for this window."""
        return self._u.GetWindowThreadProcessId(handle, None)

    def typed_into(self, handle, inside=False):
        """Whether the letters arrive in this control, which is a window for Windows. `inside`: or in the field that stands in it."""
        typed = GuiThread(ctypes.sizeof(GuiThread))
        there = self._u.GetGUIThreadInfo(0, ctypes.byref(typed)) and typed.focus
        return bool(there) and (there == handle or inside and bool(self._u.IsChild(handle, there)) and "edit" in self.class_name(there).lower())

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

    def rights(self, pid):
        """The integrity level of a process, 0 when Windows does not tell. It lets keys and clicks through only to programs with no more than ours."""
        process, token, said, size = self._k.OpenProcess(0x1000, False, pid), w.HANDLE(), ctypes.create_string_buffer(128), w.DWORD()
        try:
            if not process or not self._a.OpenProcessToken(process, 8, ctypes.byref(token)) or not self._a.GetTokenInformation(token, 25, said, 128, ctypes.byref(size)):
                return 0
            sid = ctypes.cast(said, ctypes.POINTER(ctypes.c_void_p))[0]
            return self._a.GetSidSubAuthority(sid, self._a.GetSidSubAuthorityCount(sid)[0] - 1)[0]
        finally:
            for one in (token, process):
                if one:
                    self._k.CloseHandle(one)

    def out_of_reach(self, handle):
        """Whether this window belongs to a program with more rights than Ruyi has: Windows drops what is sent to it, and reports nothing."""
        if not handle:
            return False
        self._ours = self._ours or self.rights(os.getpid())
        return bool(self._ours) and self.rights(self.process(handle)) > self._ours

    def styles(self, handle):
        return self._u.GetWindowLongW(handle, -16), self._u.GetWindowLongW(handle, -20)

    def class_name(self, handle):
        text = ctypes.create_unicode_buffer(256)
        self._u.GetClassNameW(handle, text, 256)
        return text.value

    def base(self, handle):
        """Which plain Windows control it is, also when a program gave it a name of its own (TMemo): as the control itself says it (OBJID_QUERYCLASSNAMEIDX). None: none of them, or it says nothing."""
        said = ctypes.c_size_t()
        self._u.SendMessageTimeoutW(w.HWND(handle), 0x003D, w.WPARAM(0), w.LPARAM(ctypes.c_int(0xFFFFFFF4).value), 2, 300, ctypes.byref(said))
        return said.value - 65536 if 65536 <= said.value < 65600 else None

    def pages(self, handle):
        """How many pages a plain tab control has (TCM_GETITEMCOUNT). None: it does not say."""
        said = ctypes.c_size_t()
        return said.value if self._u.SendMessageTimeoutW(w.HWND(handle), 0x1304, w.WPARAM(0), w.LPARAM(0), 2, 300, ctypes.byref(said)) else None

    def turn(self, handle, page):
        """Another page of a plain tab control (TCM_SETCURFOCUS): the control asks and tells its program itself, as when a person clicks. Without waiting for a program that hangs."""
        return bool(self._u.SendMessageTimeoutW(w.HWND(handle), 0x1330, w.WPARAM(page), w.LPARAM(0), 2, 5000, ctypes.byref(ctypes.c_size_t())))

    def tell(self, handle, what):
        """What a plain Windows control says to the window around it when a person has used it (WM_COMMAND). It is not waited for: the program may open a box."""
        above = self._u.GetAncestor(handle, 1)
        return bool(above and self._u.SendNotifyMessageW(above, 0x0111, self._u.GetDlgCtrlID(handle) & 0xFFFF | what << 16, handle))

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


def stranger(handle, place, enter=False):
    """'' when the keys may go on although another window than the remembered one is in front, otherwise what that window is."""
    pid, kind = WINDOWS.process(handle), WINDOWS.class_name(handle)
    program, owners = ntpath.basename(WINDOWS.program(pid)).lower(), WINDOWS.owners(handle)
    if program in _INPUT_METHODS or kind in _INPUT_CLASSES or place.taken_over_by(program):
        return ""
    if pid != place.pid and place.handle not in owners:
        return "same" if program and program == place.names["process"].lower() else "other"
    if WINDOWS.exists(place.handle) and WINDOWS.enabled(place.handle) and not framed(handle) and (kind == _MENU or WINDOWS.styles(handle)[1] & _NO_KEYBOARD):
        return "list" if enter else ""
    # One that belongs to it, a message box, one that holds the program: a dialog, also for the words of the answer.
    return "dialog" if place.handle in owners or kind == "#32770" or not WINDOWS.enabled(place.handle) and WINDOWS.exists(place.handle) else "same"


def framed(handle):
    """A window of its own, and no menu or list of another one."""
    style, extra = WINDOWS.styles(handle)
    return bool(style & _CAPTION == _CAPTION or style & _SIZES or extra & _APP)


_WHY = {"other": "Another program's window came to the front", "same": "Another window of the same program came to the front",
        "dialog": "A dialog of the same program came to the front", "list": "A list or a menu of the program has the keyboard and would take the Enter",
        "rights": "The window in front belongs to a program with more rights than Ruyi (run as administrator), and Windows lets nothing through to it",
        "behind": "The window with the field is not in front", "field": "The keyboard is not in the field any more",
        "none": "No window has the keyboard any more", "desk": "The desktop or the taskbar has the keyboard, and no window for a text is open there",
        "named": "The window that you named is not in front", "still": "No other window has come to the front since the shortcut"}
GO_ON = "Look at both windows before you go on (focus_window takes the handle)."
_INTO = " To type into the dialog, give its handle as 'window'."
_NEXT = {"desk": "Bring the window for the text to the front first (focus_window, launch_application).", "named": "focus_window brings it there.",
         "behind": "focus_window brings it there.", "rights": "The person has to do this step.",
         "still": "Look at the window in front. If it is the right one, do the rest in a call of its own."}


class Moved(Exception):
    """The next key would arrive in another window than the one it is meant for. Nothing was sent since this was seen."""

    def __init__(self, place, handle, what):
        super().__init__(f"{_WHY[what]}, so nothing was typed there.")
        self.place, self.in_front, self.what = place, names(handle), what

    def answer(self, did, go_on=None, **more):
        """What the tool says: that it is not done, which window the keys were for and which one is in front now."""
        began = {} if self.what in _NEXT else self.place.tell({})      # otherwise it did not even begin
        return {"ok": False, "window_changed": self.what not in _NEXT, "error": f"{_WHY[self.what]}, so {did} {go_on or _NEXT.get(self.what, GO_ON)}" + (_INTO if self.what == "dialog" else ""),
                **more, **began, "in_front": self.in_front}


class Place:
    """The window that the keys are meant for, and what belongs to it."""

    def __init__(self, handle, once=False, sure=None):
        self.handle, self.once, self.names, self.sure = handle, once, names(handle), sure
        self.pid = WINDOWS.process(handle) if handle else 0      # now: it can be gone afterwards
        self.silent = False         # nothing was typed into it yet: a tool has filled one of its fields in another way
        self.pinned = False
        self.at = handle            # it, or the one that took over from it
        self.others = []            # those that got a part of the keys besides
        self.over = not handle and once      # a shortcut of Windows itself (Win+R) needs no window

    def look(self, vk=0):
        """Before a key goes down."""
        if self.over:
            return
        handle = WINDOWS.front() or now()
        changed = handle != self.at
        if changed:
            self._judge(handle, vk)
        if self.sure and not self.sure():
            raise Moved(self, handle, "field")
        self.over = self.once and vk not in MODIFIERS      # after Alt+Tab the other window is what was wanted
        if self.sure or changed or self.pinned:
            # Focus and ownership queries can block. Recheck the foreground under the input lock.
            def check():
                here = WINDOWS.front()
                if here != handle:
                    raise Moved(self, here, "other" if here else "none")
            return check

    def _judge(self, handle, vk):
        if handle == self.at:
            return
        what = stranger(handle, self, vk == _ENTER) if handle else "none"
        if what or self.pinned:
            raise Moved(self, handle, what or "named")
        if handle not in self.others:
            self.others.append(handle)
        if self.taken_over_by(ntpath.basename(WINDOWS.program(WINDOWS.process(handle))).lower()):
            self.at = handle

    def taken_over_by(self, program):
        """The Start menu and its search are one thing for a person, and two programs."""
        return program in _START and self.names["process"].lower() in _START

    def tell(self, out):
        """Which window got the keys, for the answer of the tool."""
        out["window"] = self.names
        if self.others:
            out["then"] = [names(handle) or {"handle": int(handle)} for handle in self.others]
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
            row["left"] = self.at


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
    """Whether this window is the one with this handle or these words in its title. A dialog is not the window that owns it: words that stand in
    the titles of both name the dialog only when they are its whole title."""
    if isinstance(wanted, int):
        return bool(handle) and wanted == handle
    words, title = str(wanted).strip().casefold(), WINDOWS.title(handle).strip().casefold() if handle else ""
    return bool(handle and words) and (words in (str(handle), title) or words in title and not any(words in WINDOWS.title(one).casefold() for one in WINDOWS.owners(handle)))


@contextmanager
def kept(handle=None, once=False, text=False, named=None, leaves=False, sure=None):
    """The keys that this thread sends meanwhile are meant for the window in front, or for `handle`. Raises Moved instead of sending one to
    another. `once`: a shortcut, which counts as sent with its first key that is no modifier. `text`: letters, which the desktop itself does
    not take. `named`: the window that the caller means, by handle or title. `leaves`: this shortcut brings another window to the front. `sure`: also asked before
    each key, whether the keyboard is in the right field."""
    row = _row.get()
    place, left = (row.pop("place", None), row.get("left")) if row else (None, None)
    if place and not handle:
        place.once, place.over = once, False
        if place.silent and now() != place.at:
            raise Moved(place, WINDOWS.front(), "behind")
        place.look(0x10)
    else:
        if left and not handle and not leaves and not _arrived(left):
            raise Moved(None, WINDOWS.front(), "still")
        place = Place(handle or now(), once, sure)
        if not place.handle and not once:
            raise Moved(place, 0, "none")
        if handle and now() != handle:
            raise Moved(place, WINDOWS.front(), "behind")
    at = place.at
    if named not in (None, "") and not is_named(named, at):
        raise Moved(place, at, "named")
    place.pinned |= bool(handle) or str(named).strip() == str(at)
    if not leaves and at and WINDOWS.out_of_reach(at):
        raise Moved(place, at, "rights")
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


def expect(window):
    """A step has filled a field without the keyboard, or has given it the keyboard: the next keys of the same batch are meant for its window, also
    when another one is in front. `window` is asked only in a batch."""
    row = _row.get()
    if row is not None:
        row["place"] = Place(window())      # 0 when nobody can say it: then no window is the right one, until a step brings one to the front
        row["place"].silent = True


@contextmanager
def held_from_here():
    """Around a look at the screen and the keys after it: they are meant for the window that is in front now, before the look."""
    row, handle = _row.get(), WINDOWS.front()
    token = _row.set(row := {}) if row is None else None
    try:
        if handle and not row:
            row["place"] = Place(handle)
        yield
    finally:
        if token:
            _row.reset(token)
