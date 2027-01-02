"""Who has which window at the moment, when a person and Ruyi use one desktop together.

These rules hold only when the workbench has written ``sharing: true`` into hands.json, and only while that workbench runs. Without it, as with every
other client, nothing here says a word: there is no place there where a person could hand something over. With ``sharing_watch: true`` alone they do not hold
either, but may in a moment (somebody speaks to Ruyi): whose the windows are is looked at all the same.

Whose a window is
  The person's   the one in front, looked at or not; each one that was in front within the last USED_S; and each one of which nobody knows better,
                 because this process has not been watching for that long. The time counts only while somebody is at the computer: a window does not
                 become free because the person has gone to lunch.
  Given          the person has handed it over. That stands in hands-given.json, which the workbench writes when the person says so. This side only
                 reads it, and no tool can change it. A click or a key of the person in that window takes it back; that is noted in hands-back.json,
                 for the workbench and for the other processes of this component.
  Ruyi's         it came up because of something that Ruyi did, and the person has not used it since.
  Free           none of these.
  A dialog belongs to whom the window belongs that owns it. The window of Ruyi itself is nobody's to act on: there the person talks to Ruyi.

What that allows
  Controls, without mouse and keyboard: given, Ruyi's and free windows. Closing: given ones and Ruyi's. The real mouse, the real keyboard, and
  bringing a window to the front: only what was given, because the person has just one mouse, one keyboard and one window in front.
  The whole desktop can be handed over, too, until the person or the workbench ends it.
  When a program has locked the mouse (a game, a test run in an editor), nothing takes mouse, keyboard or the front from it.

A screen for Ruyi
  With two screens the person can lend one. It is known by its device and holds for this arrangement of the screens only (screens.py): when one is
  unplugged, moved, turned or scaled, Ruyi stops and says so, and does not go on on another screen. On the lent one the real mouse may be used in
  Ruyi's own windows; what a program of Ruyi's opens elsewhere is moved there; and pictures show this screen and what was given, nothing else.

"I am presenting"
  Windows does not say which screen others can see. So while the person presents, nothing comes up, sounds, moves or gets the front anywhere, but on the
  lent screen what needs no mouse goes on. This holds without `sharing`, too.

A few steps, then a look
  After BLIND calls with the real mouse or keyboard without a look at the screen, the next one is refused until somebody has looked.

Afterwards
  The pointer, the window in front, and windows that were small in the taskbar go back to where they were, unless the person has done something
  since. When the person was at work, that happens as soon as the call is over: they go on typing, and would type into Ruyi's window. When the whole
  desktop was handed over, it happens at the end. A window that comes to the front by itself while Ruyi works beside the person goes back behind at once. What was moved or sized on purpose stays.

All times are ticks() (hands.py), but for `at` in hands-given.json: that one is written by another program, and is the time of day.
"""

import ctypes
import json
import os
import sys
import threading
import time
from collections import deque
from contextlib import contextmanager
from contextvars import ContextVar
from ctypes import wintypes as w

from ai_computer_control.utils import front, screens
from ai_computer_control.utils.hands import ACTS, HANDED_S, HANDS, UNREAD, NotYours, ticks

USED_S = 300.0              # a window that the person has used so shortly ago is still theirs
AWAY_S = 60.0               # without any input for so long, nobody may be at the computer, and the time of USED_S stands still
GRACE_S = 2.0               # so long after handing a window over a movement in it does not take it back
QUIET_S, FRONT_QUIET_S = 1.0, 3.0      # so long the person has to rest before Ruyi takes the mouse, and before it brings a window to the front
WAIT_S = 10.0               # and so long it waits for that
BLIND = 8                   # calls with the real mouse or keyboard until somebody has to look
GLANCE_S = 0.5              # how often it is looked which window is in front
AUTHOR_S = 2.0              # how often it is asked whether the workbench that has set the rules still runs
BACK_S = 60.0               # after so long without a further act everything is put back
SOON_S = 1.5                # and after so long when the person was at work before: their next key must not land in Ruyi's window
LATE_S, LATE_START_S = 3.0, 60.0       # so long after an act, and after the start of a program, a window that comes to the front by itself goes back behind
NEAR = 25                   # pixels: a movement within them may be the trembling of a table
LOCK_S = 0.1                # so long the answer to the question whether a program has locked the mouse is good
OURS_S = 0.05               # Windows notes the time of an input in steps of 16 ms: as close to one of our own it is ours

_OWN = ("如意工作台", "ruyi workbench", "如意 ·")      # how the titles of Ruyi's own window begin, in a browser too
_OWN_PROGRAMS = frozenset({"ruyidesktop.exe", "ruyitower.exe"})
_BROWSERS = ("Chrome_WidgetWin_", "MozillaWindowClass", "ApplicationFrameWindow")
_LOOKS = frozenset({"ui_step", "ui_steps", "act_and_verify"})      # they tell what became of the step
_FRONTS = frozenset({"focus_window", "maximize_window"})           # to bring a window to the front is what they are for
_WIN, _ALT, _TAB, _ESC, _CTRL = (0x5B, 0x5C), (0x12, 0xA4, 0xA5), 0x09, 0x1B, (0x11, 0xA2, 0xA3)

_ASK = ("Do not look for another way. Say in plain words what you want to do there, and: 请在页面上点一下「交给如意」. Only that press hands it over; a yes in words does not. Until then "
        "do what needs nothing of theirs.")
_SAYS = {
    "window": "This window is the person's{why}, and they have not handed it to Ruyi. Nothing was done. " + _ASK,
    "desktop": "This needs the person's mouse, keyboard or desktop, and they have not handed them to Ruyi. Nothing was done. " + _ASK,
    "own": "This is Ruyi's own window, where the person talks to you. Ruyi does not act in it. Nothing was done.",
    "busy": "The person is using the mouse or the keyboard right now. Nothing was done. Do something that needs neither, or try again a little later.",
    "locked": "A program has locked the mouse (a game, or a test run in an editor): mouse, keyboard and the front belong to it. Nothing was done. Do what needs none "
              "of them, note down the rest, and do it when the program has let go.",
    "look_first": f"{BLIND} steps with the real mouse or keyboard were sent without a look. Nothing more was done. Look at the screen (screenshot, observe, ui_inspect), "
            "compare it with what you expected, then go on.",
    "screen": "The screen that was lent to Ruyi is gone, or the screens were rearranged. Nothing was done, and nothing goes on on the person's screen instead. Say so: the "
              "person lends a screen again, or takes it back, in Ruyi.",
    "not_lent": "That is the person's screen or window. They have lent you another screen: pictures show that one, and windows that were given to you. Leave out region and "
                "monitor to see it. If you have to see something else, ask the person for it.",
    "presenting": "The person is presenting: others may see the screen. Nothing may come up, sound or move there. Nothing was done. Do what shows nothing (files, commands), "
                  "or wait until the person says that it is over.",
}


_TOGETHER = ("The front goes back to the person after each call. When you need the real keyboard in a window that was given to you, put focus_window and the keys into one "
             "batch_actions.")


class _LastInput(ctypes.Structure):
    _fields_ = [("size", w.UINT), ("time", w.DWORD)]


class _Cursor(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("flags", w.DWORD), ("handle", w.HANDLE), ("at", w.POINT)]


class Windows:
    """The few questions to Windows that only this file has. Tests put an object with the same methods in its place."""

    def __init__(self):
        u, k = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")      # own objects: argtypes set here change nothing for others
        self._u, self._k = u, k
        self._each = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        u.EnumWindows.argtypes = [self._each, w.LPARAM]
        u.SetWindowPos.argtypes = [w.HWND, w.HWND, *[ctypes.c_int] * 4, w.UINT]
        for name in ("IsWindowVisible", "IsIconic", "IsZoomed"):
            getattr(u, name).argtypes = [w.HWND]
        u.ShowWindow.argtypes = [w.HWND, ctypes.c_int]
        u.GetAsyncKeyState.argtypes, u.GetAsyncKeyState.restype = [ctypes.c_int], ctypes.c_short
        u.GetWindowRect.argtypes = [w.HWND, ctypes.POINTER(w.RECT)]
        u.GetGUIThreadInfo.argtypes = [w.DWORD, ctypes.POINTER(front.GuiThread)]
        u.GetLastInputInfo.argtypes, u.GetCursorInfo.argtypes = [ctypes.POINTER(_LastInput)], [ctypes.POINTER(_Cursor)]
        u.GetClipCursor.argtypes, u.GetCursorPos.argtypes = [ctypes.POINTER(w.RECT)], [ctypes.POINTER(w.POINT)]

    def last_input(self):
        """When somebody, or Ruyi, last used the mouse or the keyboard."""
        info = _LastInput(ctypes.sizeof(_LastInput))
        if not self._u.GetLastInputInfo(ctypes.byref(info)):
            return ticks()      # not known: then it was just now
        return ticks() - ((self._k.GetTickCount() - info.time) & 0xFFFFFFFF) / 1000

    def pointer(self):
        at = w.POINT()
        self._u.GetCursorPos(ctypes.byref(at))
        return at.x, at.y

    def cage(self):
        """left, top, right, bottom of the part of the desktop that the pointer cannot leave. All of it when nobody has locked the pointer up."""
        box = w.RECT()
        return (box.left, box.top, box.right, box.bottom) if self._u.GetClipCursor(ctypes.byref(box)) else None

    def hidden(self):
        """A program has taken the pointer from the screen. Not when there is no mouse, or when somebody uses a pen or a finger."""
        info = _Cursor(ctypes.sizeof(_Cursor))
        return bool(self._u.GetSystemMetrics(19)) and bool(self._u.GetCursorInfo(ctypes.byref(info))) and info.flags == 0

    def writes(self):
        """There is a caret in the window in front: many programs hide the pointer while somebody types."""
        info = front.GuiThread(ctypes.sizeof(front.GuiThread))
        return bool(self._u.GetGUIThreadInfo(0, ctypes.byref(info)) and info.others[3])

    def rect(self, handle):
        """x, y, width, height."""
        box = w.RECT()
        self._u.GetWindowRect(handle, ctypes.byref(box))
        return box.left, box.top, box.right - box.left, box.bottom - box.top

    def put(self, handle, x, y, width, height):
        self._u.SetWindowPos(handle, None, x, y, width, height, 0x0004 | 0x0010 | 0x0200)      # NOZORDER | NOACTIVATE | NOOWNERZORDER

    def large(self, handle):
        return bool(self._u.IsZoomed(handle))

    def pressed(self, *keys):
        """Whether one of these keys or buttons is down, or was pressed since somebody asked last. Another program that asks too may take the second part away."""
        return any([self._u.GetAsyncKeyState(key) & 0x8001 for key in keys])

    def tops(self):
        """All windows that can be seen or stand in the taskbar."""
        found = []

        def one(handle, _):
            if self._u.IsWindowVisible(handle):
                found.append(handle)
            return True
        self._u.EnumWindows(self._each(one), 0)
        return found

    def small(self, handle):
        return bool(self._u.IsIconic(handle))

    def away(self, handle):
        """Counts as visible and is not seen: on another virtual desktop, or an app that sleeps."""
        away = w.DWORD()
        return ctypes.windll.dwmapi.DwmGetWindowAttribute(w.HWND(handle), 14, ctypes.byref(away), 4) == 0 and bool(away.value)      # DWMWA_CLOAKED

    def make_small(self, handle):
        self._u.ShowWindow(handle, 7)      # SW_SHOWMINNOACTIVE

    @staticmethod
    def bring(handle):
        """Not longer than a moment: a program that does not answer can hold whoever asks for the front."""
        from ai_computer_control.tools.window import _activate
        done = []
        worker = threading.Thread(target=lambda: done.append(_activate(handle)[0]), name="ruyi-front", daemon=True)
        worker.start()
        worker.join(2)
        return bool(done and done[0])


def parent(pid):
    """The process that has started this one, 0 when nobody knows."""
    try:
        import psutil
        return psutil.Process(pid).ppid()
    except Exception:  # noqa: BLE001
        return 0


def runs(pid, since=None):
    """Whether this process, which began at about `since` (the time of day), still runs. When nobody knows, it does."""
    try:
        import psutil
        return psutil.pid_exists(pid) and (since is None or abs(psutil.Process(pid).create_time() - since) < 10)
    except ImportError:
        return True
    except psutil.NoSuchProcess:
        return False
    except Exception:  # noqa: BLE001 — a process of somebody else
        return True


def fitted(rect, work):
    """x, y, width, height of a window that lies in `work` (left, top, right, bottom) completely, moved as little as possible, and made smaller only
    when it has to be."""
    x, y, width, height = rect
    left, top, right, bottom = work
    width, height = min(width, right - left), min(height, bottom - top)
    return min(max(x, left), right - width), min(max(y, top), bottom - height), width, height


class Sharing:
    def __init__(self, windows=None, hands=HANDS):
        self._windows, self.hands, self._lock = windows, hands, threading.RLock()
        self.on = self.presenting = False
        self.watching = False                   # the rule does not hold now, and may in a moment: whose the windows are is looked at all the same
        self.screen = None                      # {"id", "arrangement"}: the screen that was lent, whether it is still there or not
        self._offered = None                    # the arrangement in which it was said that there is a screen to lend
        self._settled = set()                   # windows that were moved to it once
        self._wanted, self._by = (False, False, False), None      # what the settings say, and which process has written them
        self._runs = float("-inf"), True        # whether that one still runs, and when that was asked
        self._row, self._unread = {}, None      # hands-given.json as it was last read, and since when it cannot be read
        self._heard = False                     # whether it was ever known what the person has taken back (hands-back.json)
        self._stamps = None
        self.gifts = {}                         # window -> what stands about it in hands-given.json
        self.desktop = None                     # the time of day at which the whole desktop was handed over
        self._began = self._forgotten = None    # when this process saw that first, and the one that has ended by itself since
        self._since = self._glanced = ticks()   # since when this process watches
        self.clock = 0.0                        # seconds that the person was at the computer since then
        self._person = float("-inf")            # the last input that was not ours
        self.used = {}                          # window -> clock when it was last in front
        self.mine = {}                          # windows that came up because of Ruyi -> when
        self.back = {}                          # window -> the time of day at which the person has taken it back
        self._front = self._front_since = 0     # the window in front at the last glance, and since when
        self._at = (0, 0)                       # and the pointer
        self.blind = 0                          # calls with the real mouse or keyboard since the last look
        self._seen = -1                         # Hands.sent at the last look inside of a batch
        self.before = None                      # what is to be put back: {"front", "pointer", "small"}
        self._late = float("-inf")              # until then a window may still come to the front because of us
        self._started = {}                      # processes that Ruyi has started -> when they began (Windows gives their numbers a second time)
        self._opened = None                     # the time of day at which Ruyi has opened a document: nobody says which process shows it
        self._felt = deque(maxlen=50)           # windows in which the person has clicked or typed, as the ear of the stop key heard it
        self._clicked = self._switched = False  # a button, and a key that goes to another window, since the last glance
        self._click_at = self._switch_at = float("-inf")      # when somebody last clicked, and last went to another window with Alt+Tab or a Windows key
        self._tabbing = False                   # Tab was pressed with Alt, and Alt is still down
        self.keepers = set()                    # utils/quiet.py: programs that start behind the other windows
        self._fetched = set()                   # windows that the person has fetched to the front although Ruyi had sent them behind
        self._acted = {}                        # windows in which Ruyi has pressed or written something -> when
        self._there = set()                     # the windows that were there at the last act
        self._returned = set()                  # windows that were sent behind once since the last act. The second time it was the person
        self._locked = (float("-inf"), 0)
        self._gave = 0                          # how often the front went back to the person's window
        self._keep = 0                          # the person's window, to which the front goes back meanwhile
        self._thread = None

    @property
    def windows(self):
        if self._windows is None:
            self._windows = Windows()
        return self._windows

    # ── What the person has said ──────────────────────────────────────────────────────────────────────────────────────
    def refresh(self):
        """Reads the files when they have changed. Called before each act, and from the thread that glances. False: nothing here has a say. Raises NotYours when the
        settings could not be read once yet: without them nobody knows that."""
        stamps = []
        for name in ("hands.json", "hands-given.json", "hands-back.json"):
            try:
                found = os.stat(self.hands._path(name))
                stamps.append((found.st_mtime_ns, found.st_size, found.st_ino))
            except OSError:
                stamps.append(None)
        if stamps == self._stamps:
            return self._hold()
        chosen, fresh = self.hands.choice()      # it may wait, so before the lock. Not fresh: somebody has the file, what it said last holds, and the next look asks again
        with self._lock:
            given, back, self._stamps = self.hands._read("hands-given.json"), self.hands._read("hands-back.json"), stamps
            self._wanted = tuple(chosen.get(name) is True for name in ("sharing", "presenting", "sharing_watch"))
            self._by = (int(chosen["by"]), _number(chosen.get("by_since"))) if _number(chosen.get("by")) else None
            self._runs = float("-inf"), True
            if given is UNREAD and stamps[1]:
                self._unread = self._unread or ticks()
                given = self._row if ticks() - self._unread < 2 else {}
            else:
                self._unread = None
            self._heard = self._heard or back is not UNREAD
            if not self._heard:
                given = {}      # nobody knows yet what the person has taken back since
            if self._unread or not fresh or back is UNREAD:
                self._stamps = None
            self._row = given or {}
            self._understand(back)
        self._hold()
        if (self.on or self.presenting or self.watching) and not self._thread:
            if ticks() - self._glanced > USED_S / 10:      # nobody has looked for a while: what was known then says nothing about now
                with self._lock:
                    self.clock, self._glanced = 0.0, ticks()
                    self.used.clear()
                    self.mine.clear()
            self._thread = threading.Thread(target=self._glances, name="ruyi-sharing", daemon=True)
            self._thread.start()
        return self.on or self.presenting

    def _hold(self):
        """Whether one of the two rules holds now."""
        if any(self._wanted) and self._by and ticks() - self._runs[0] > AUTHOR_S:
            self._runs = ticks(), runs(*self._by)
        self.on, self.presenting, self.watching = (one and self._runs[1] for one in self._wanted)
        return self.on or self.presenting

    def _understand(self, back):
        for row in back["windows"] if back and isinstance(back.get("windows"), list) else ():      # noticed here or in another process of this component
            if isinstance(row, dict) and all(_number(row.get(name)) for name in ("handle", "pid", "at")):
                key = int(row["handle"]), int(row["pid"])
                self.back[key] = max(self.back.get(key, 0), row["at"])
        desktop = self._row.get("desktop")
        at = _number(desktop.get("at")) if isinstance(desktop, dict) else None
        if at != self.desktop:
            if at and time.time() - at > HANDED_S:
                at = None      # left behind by a workbench that has ended without a word. One that runs writes the time anew
            self.desktop, self._began = at if at != self._forgotten else None, ticks()
        screen = self._row.get("screen")
        self.screen = screen if isinstance(screen, dict) and screen.get("id") else None
        rows = self._row.get("windows")
        gifts = {(int(row["handle"]), int(row["pid"])): row for row in (rows if isinstance(rows, list) else ())
                 if isinstance(row, dict) and _number(row.get("handle")) and _number(row.get("pid"))}
        for key in self.gifts.keys() - gifts.keys() - self.mine.keys():
            self.used[key] = self.clock      # given back to the person: it is theirs, and not free
        self.gifts = gifts      # at once: other threads read it

    # ── Whose it is ───────────────────────────────────────────────────────────────────────────────────────────────────
    def _key(self, handle):
        return int(handle), front.WINDOWS.process(handle)

    def _chain(self, handle):
        """The window, and those that own it. A menu or a list has no owner: it belongs to the window in front, or to the one of its program that Ruyi has."""
        top = front.WINDOWS.around(handle) if handle else 0
        chain = [top, *front.WINDOWS.owners(top)] if top else []
        if len(chain) == 1 and not front.framed(top) and front.WINDOWS.class_name(top) not in front._SHELL:
            pid, ahead = front.WINDOWS.process(top), front.WINDOWS.front()
            if ahead != top and ahead and front.WINDOWS.process(ahead) == pid:
                return [top, ahead, *front.WINDOWS.owners(ahead)]
            chain += [one for one, its in (*self.mine, *self.gifts) if its == pid and one != top and front.WINDOWS.exists(one)]
        return chain

    def own(self, handle):
        """The window in which the person talks to Ruyi."""
        if not handle:
            return False
        program = front.WINDOWS.program(front.WINDOWS.process(handle)).replace("/", "\\").rsplit("\\", 1)[-1].lower()
        return program in _OWN_PROGRAMS or front.WINDOWS.title(handle).strip().lower().startswith(_OWN) and front.WINDOWS.class_name(handle).startswith(_BROWSERS)

    def _given(self, handle):
        key = self._key(handle)
        row = self.gifts.get(key)
        if not row or self.back.get(key, float("-inf")) >= (_number(row.get("at")) or 0):
            return None
        born = _number(row.get("born"))      # Windows gives handles and numbers of processes a second time
        return row if born is None or abs((self.hands._created(key[1]) or 0) - born) < 0.05 else None

    def person(self):
        """When the person last used the mouse or the keyboard, as far as it can be told from Ruyi's own input."""
        at = self.windows.last_input()
        if at > self.hands.at + OURS_S:
            self._person = max(self._person, at)
        return self._person

    def glance(self):
        """Which window is in front, and whether the person does something in it."""
        with self._lock:
            while self._felt:
                self._touched(self._felt.popleft())
            now, person = ticks(), self.person()
            self._presses()
            clicked = self._clicked and now - self.hands.at > GLANCE_S and person > self._glanced - OURS_S      # not by Ruyi
            if self.desktop and now - max(self.hands.at, self._began) > HANDED_S and not self.hands.busy:
                self.desktop, self._forgotten = None, self.desktop      # nobody has listened to the person for so long
            if now - person < AWAY_S:
                self.clock += min(max(0.0, now - self._glanced), 2.0)      # not the time in which the computer has slept
            handle, at = front.WINDOWS.front(), self.windows.pointer()
            if handle != self._front:
                self._front, self._front_since = handle, now
                if self._to_the_back(at):
                    self._front = handle = front.WINDOWS.front()
                elif now > self._late and person > self._glanced - OURS_S:      # not because of Ruyi: the person has fetched it
                    self._touched(handle, fetched=True)
            # While Ruyi itself moves the mouse, hands.py listens to the person.
            elif (clicked or now - self.hands.at > 1) and person > max(self._front_since, self._glanced - OURS_S) and (clicked or at == self._at or self._moved_in(at, handle)):
                self._touched(handle, moved=at != self._at and not clicked)
            self._glanced, self._at, self._clicked, self._switched = now, at, False, False
            for key, row in self.gifts.items():
                if not front.WINDOWS.exists(key[0]) and self.back.get(key, 0) < (_number(row.get("at")) or 0):
                    self._taken(key)
            for one in self._chain(handle):
                key = self._key(one)
                if key not in self.mine and not self._given(one):
                    self.used[key] = self.clock
            if self.before and self._done(now):
                self.put_back()

    def _presses(self):
        clicked, alt, tab, win = self.windows.pressed(1, 2, 4), self.windows.pressed(0x12), self.windows.pressed(_TAB), self.windows.pressed(*_WIN)      # with these somebody goes to another window
        self._clicked, self._switched = clicked or self._clicked, alt or tab or win or self._switched
        self._tabbing = alt and (tab or self._tabbing)
        self._click_at, self._switch_at = ticks() if clicked else self._click_at, ticks() if win or self._tabbing else self._switch_at

    def _went_there(self, at, handle):
        """The person has gone to this window that was there before: with the mouse, over the taskbar, or with Alt+Tab."""
        self._presses()
        if handle not in self._there or self.person() <= self._glanced - OURS_S:
            return False
        there = front.WINDOWS.under(*at)
        return self._switched or self._clicked and bool(there) and (there == handle or handle in front.WINDOWS.owners(there) or front.WINDOWS.class_name(there) in front._SHELL)

    def fetches(self, pid, seconds=1.0):
        """When the person has gone to a window of this process, or may have: with the mouse, over the taskbar, or with Alt+Tab. 0 when not within the last moment. Also
        without sharing."""
        with self._lock:      # Windows tells only once what was pressed, so all ask over here
            self._presses()
            since = ticks() - seconds
            there = front.WINDOWS.under(*self.windows.pointer()) if self._click_at > since else 0
            clicked = self._click_at if there and (front.WINDOWS.process(there) == pid or front.WINDOWS.class_name(there) in front._SHELL) else 0
            return max(clicked, self._switch_at if self._switch_at > since else 0)

    def fetching(self, handle=0, **more):
        """Ruyi is about to fetch this window to the front, or to start a program that may go there: nobody here keeps it from that."""
        for keeper in list(self.keepers):
            keeper.gives_way(handle, **more)

    def shares(self):
        """Whether Ruyi has a window that the person could use at any moment."""
        return bool(self.gifts or self.mine)

    def felt(self, kind):
        """The person has clicked or typed, between two steps. Called on the thread of the stop key; the next glance makes something of it, and there
        is one before each act."""
        from ai_computer_control.utils.hands import BUTTON
        try:
            handle = front.WINDOWS.under(*self.windows.pointer()) if kind == BUTTON else front.WINDOWS.front()
        except Exception:  # noqa: BLE001 — then the glance has to notice it
            return
        if handle:
            self._felt.append(handle)

    def _moved_in(self, at, handle):
        """The pointer has gone a good way, and is over this window now."""
        if max(abs(at[0] - self._at[0]), abs(at[1] - self._at[1])) < NEAR:
            return False
        there = front.WINDOWS.under(*at)
        return bool(there) and (there == handle or handle in front.WINDOWS.owners(there))

    def _touched(self, handle, moved=False, fetched=False):
        """The person does something in the window in front. From now on it is theirs. A given one takes a key or a click: it was handed over to be
        watched, and who watches fetches it to the front and moves the mouse over it."""
        for one in self._chain(handle):
            key, row = self._key(one), self._given(one)
            if self.mine.pop(key, None) is not None:
                self.used[key] = self.clock
            if row and not moved and not fetched and time.time() - (_number(row.get("at")) or 0) > GRACE_S:
                self._taken(key)

    def _taken(self, key):
        """The person has taken this window back, or it is gone."""
        self.back[key] = time.time()
        try:
            row = self.hands._read("hands-back.json")
            rows = [one for one in (row or {}).get("windows", []) if isinstance(one, dict) and (one.get("handle"), one.get("pid")) != key]
            path = self.hands._path("hands-back.json")
            with open(f"{path}.{os.getpid()}", "w", encoding="utf-8") as f:
                json.dump({"windows": [*rows[-40:], {"handle": key[0], "pid": key[1], "at": self.back[key]}]}, f)
            os.replace(f"{path}.{os.getpid()}", path)
        except (OSError, TypeError, AttributeError) as e:      # it holds here all the same
            print(f"[Ruyi Computer Control] cannot note that a window was taken back: {e}", file=sys.stderr)

    def whose(self, handle):
        """"own", "given", "ruyi", "person", "unknown" (taken for the person's) or "free"."""
        chain = self._chain(handle)
        if not chain or any(map(self.own, chain)):
            return "own" if chain else "person"
        if self.desktop or any(map(self._given, chain)):
            return "given"
        keys = [self._key(one) for one in chain]
        if any(key in self.mine for key in keys):
            return "ruyi"
        if not any(key in self.used for key in keys) and self._started_it(keys[0][1]):
            self.mine[keys[0]] = ticks()
            return "ruyi"
        ahead = [self._key(one) for one in self._chain(front.WINDOWS.front())]
        known = [self.used[key] for key in keys if key in self.used]
        if any(key in ahead for key in keys) or known and self.clock - max(known) < USED_S:
            return "person"
        return "free" if self.clock >= USED_S else "unknown"

    def tell(self, handle):
        """For list_windows: whose it is, in a word that a model understands."""
        return {"own": "ruyi_chat", "given": "given_to_you", "ruyi": "yours", "free": "free"}.get(self.whose(handle), "person")

    # ── The screen that was lent ──────────────────────────────────────────────────────────────────────────────────────
    def lent(self, here=None):
        """The screen for Ruyi. None when there is none, and when it was lent in another arrangement."""
        if not self.on or not self.screen:
            return None
        here = here or screens.now()
        return here.called(self.screen["id"]) if here.number == self.screen.get("arrangement") else None

    def only(self, here=None):
        """The one screen that a look means."""
        return None if self.desktop else self.lent(here)

    def _lies_there(self, handle, point=None):
        """The window lies on the lent screen, and so does the point in it that is meant."""
        lent = self.lent()
        if not lent or not handle:
            return False
        rect = self.windows.rect(front.WINDOWS.around(handle))
        return lent.shared(rect) >= 0.9 * max(1, rect[2] * rect[3]) and (point is None or lent.has(*point))

    def sees(self, rect, here):
        """Before a picture of this part of the desktop is taken. With a lent screen: that one, and windows that were given."""
        lent = self.only(here)
        gone = self.on and self.screen and not self.desktop and not lent
        if not gone and (not lent or lent.shared(rect) >= rect[2] * rect[3]):
            return
        for handle, _ in self.gifts:
            if front.WINDOWS.exists(handle) and self._given(handle):
                left, top, width, height = self.windows.rect(handle)
                if left <= rect[0] and top <= rect[1] and rect[0] + rect[2] <= left + width and rect[1] + rect[3] <= top + height:
                    return
        self.refuse("screen" if gone else "not_lent")

    def looks(self, what):
        """The same for a tool that does not take its picture in utils/image.py. `what` is a screen, or left, top, width, height."""
        if self.refresh() and what:
            self.sees(getattr(what, "rect", what), screens.now())

    def shows(self, handle):
        """Before a picture of this window is taken."""
        if self.refresh() and self.only() and not self._lies_there(handle) and self.whose(handle) in ("person", "unknown", "free"):
            self.refuse("not_lent", handle)

    def unfolds(self, handle):
        """Whether a small window may be opened for a picture. It becomes small again afterwards."""
        if not self.refresh():
            return True
        if self.presenting or self.on and self.whose(handle) not in ("given", "ruyi"):
            return False
        self._remember(handle)
        return True

    def _settle(self, handle):
        """A window of Ruyi's that has come up on another screen goes to the lent one. Once: when the person moves it, it stays where they put it."""
        lent, key = self.lent(), self._key(handle)
        if not lent or key in self._settled or self.windows.small(handle) or self.windows.large(handle) or not front.framed(handle):
            return
        self._settled.add(key)
        for _ in range(2):      # a program may give itself another size on a screen with another scaling
            rect = self.windows.rect(handle)
            there = fitted(rect, lent.work)
            if there == rect:
                return
            self.windows.put(handle, *there)

    def _offer(self, out):
        """There is a second screen, and nobody was asked yet whether Ruyi may have it. The workbench asks once; the model does not have to do anything."""
        here = screens.now()
        if self.on and len(here.screens) > 1 and not self.screen and self._offered != here.number:
            self._offered = here.number
            out["screens_to_lend"] = {"arrangement": here.number, "screens": [{"id": s.id, "index": s.number, "width": s.right - s.left, "height": s.bottom - s.top, "x": s.left, "y": s.top}
                                                                              for s in here.screens if not s.primary]}

    # ── What may be done ──────────────────────────────────────────────────────────────────────────────────────────────
    def refuse(self, why, handle=0, **more):
        words = _SAYS[why]
        if why == "window":
            words = words.format(why={"unknown": " as far as anybody knows"}.get(more.pop("whose", ""), ""))
        began = _step.get()["sent"] if _step.get() is not _NO_STEP else self.hands.sent_by_call()      # the rule may be younger than the call
        if began is not None and self.hands.sent > began:
            words = words.replace("Nothing was done", "Nothing more was done")
        raise NotYours({"error": words, "held_back": why, **({"window": self.names(handle)} if handle else {}), **more})

    def names(self, handle):
        """The window as the workbench needs it to hand it over: also when Windows gives its number to another one later."""
        handle = self._chain(handle)[-1] if self._chain(handle) else handle
        pid = front.WINDOWS.process(handle)
        return {**front.names(handle), "pid": pid, "born": self.hands._created(pid)}

    def controls(self, handle, closing=False):
        """Before a control is pressed or written, or a window is moved or closed: without the mouse, and without taking the front from the person."""
        if not self.refresh():
            return
        self._stage(handle)
        if not self.on:
            return
        self.glance()
        whose = self.whose(handle)
        if whose == "own":
            self.refuse("own")
        self._screen_there(whose)
        if whose not in ("given", "ruyi") and (closing or whose != "free"):
            self.refuse("window", handle, whose=whose)
        if handle and front.WINDOWS.front() in self._chain(handle) and ticks() - self.person() < QUIET_S:
            self.refuse("busy")      # two who type into one window lose letters
        for one in self._chain(handle):
            self._acted[self._key(one)] = ticks()
            self._fetched.discard(self._key(one))
        self._acts(LATE_S)

    def _acts(self, seconds):
        self._keep, self._late, self._there = self._keep_front(), ticks() + seconds, set(self.windows.tops())
        self._returned = set()

    def _stage(self, handle=0):
        """While the person presents nothing is done where others may see it."""
        if self.presenting and not self._lies_there(handle):
            self.refuse("presenting")

    def _screen_there(self, whose):
        """A screen was lent, and it is not there any more as it was: what Ruyi did there does not go on elsewhere."""
        if self.screen and whose != "given" and not self.lent():
            self.refuse("screen")

    def real(self, handle, point=None):
        """Before the pointer goes to this window, so that it does not go there in vain."""
        if self.refresh():
            self._stage()
            if self.on:
                self.glance()
                self._real(handle, point=point)

    def bringing(self, handle):
        """Before a window is brought to the front or gets the keyboard."""
        if not self.refresh():
            return
        self._stage()
        if not self.on:
            return
        self.glance()
        self._real(handle)
        if front.WINDOWS.front() != front.WINDOWS.around(handle):
            self._quiet(FRONT_QUIET_S)
        self._keep = 0      # it is meant to be in front
        self._remember(handle)

    def keys(self, vk=0):
        """Before a key goes down. It would arrive in the window in front, or, with the Windows key or Alt+Tab, in Windows itself."""
        self._stage()
        if not self.on:
            return
        held = {name[1] for name in self.hands.holds() if name[0] == "key"}
        ahead = front.WINDOWS.front()
        whole = vk in _WIN or held & {*_WIN} or held & {*_ALT} and vk in (_TAB, _ESC) or held & {*_CTRL} and vk == _ESC
        self._real(ahead, whole=bool(whole))
        if self._begin() and front.WINDOWS.front() != ahead:      # while it waited for the person
            self._real(front.WINDOWS.front(), whole=bool(whole))

    def typing(self):
        """Before the clipboard or an input method is changed for what is typed next."""
        if self.refresh():
            self.keys()

    def button(self):
        """Before a button goes down or the wheel turns."""
        self._stage()
        if not self.on:
            return
        at = self.windows.pointer()
        self._real(front.WINDOWS.under(*at), point=at)
        if self._begin() and self.windows.pointer() != at:      # while it waited for the person
            at = self.windows.pointer()
            self._real(front.WINDOWS.under(*at), point=at)

    def pointer(self):
        """Before the pointer is moved: it may pass over everything, but only on its way to something that was given."""
        self._stage()
        if not self.on:
            return
        if not self.desktop and not self.lent() and not any(front.WINDOWS.exists(handle) and self._given(handle) for handle, _ in self.gifts):
            self.refuse("screen" if self.screen else "desktop")
        self._lock_of(0)
        self._begin()

    def _real(self, handle, whole=False, point=None):
        whose = self.whose(handle) if handle else "person"
        if whose == "own":
            self.refuse("own")
        self._screen_there(whose)
        if not self.desktop and (whole or whose != "given" and not (whose == "ruyi" and self._lies_there(handle, point))):
            if whole or not handle or front.WINDOWS.class_name(handle) in front._SHELL:
                self.refuse("desktop")
            more = {"hint": _TOGETHER} if self.gifts or self.lent() else {}
            self.refuse("window", handle, whose=whose, **more)
        self._lock_of(handle)

    def _begin(self):
        """Before the first event of a call: a look is not too long ago, and the person rests. True: this was the first."""
        if self.hands.sent != _step.get()["sent"]:
            return False
        if self.blind >= BLIND:
            self.refuse("look_first")
        self._quiet(QUIET_S)
        self._keep = 0
        self._remember()
        return True

    def _quiet(self, seconds):
        end = time.monotonic() + WAIT_S
        while (left := seconds - (ticks() - self.person())) > 0:
            if time.monotonic() > end:
                self.refuse("busy")
            self.hands.sleep(min(left, 0.1))

    def locked(self):
        """The window that has locked the mouse up or taken the pointer away, 0 when none has."""
        here, cage, handle = screens.now(), self.windows.cage(), front.WINDOWS.front()
        if cage and here.box:
            left, top, width, height = here.box
            if cage[0] > left or cage[1] > top or cage[2] < left + width or cage[3] < top + height:
                return handle or -1
        if not self.windows.hidden() or self.windows.writes():
            return 0
        # Without a cage it may be a program that hides the pointer while somebody types. It counts as long as somebody does, and always on a full screen.
        x, y, width, height = self.windows.rect(handle) if handle else (0, 0, 0, 0)
        full = any(x <= s.left and y <= s.top and x + width >= s.right and y + height >= s.bottom for s in here.screens)
        return (handle or -1) if full or ticks() - self.person() < WAIT_S else 0

    def _lock_of(self, handle):
        """Nothing goes to another window while one has the mouse locked. The one that has it can be given like any other: "play it for me"."""
        if ticks() - self._locked[0] > LOCK_S:
            self._locked = ticks(), self.locked()
        by = self._locked[1]
        if by and (by == -1 or not (any(map(self._given, self._chain(by))) or self._key(by) in self.mine)):
            self.refuse("locked", max(by, 0))

    def popping(self, starts=False):
        """Before something comes up on the screen by itself: a message, or, with `starts`, a program."""
        if starts:
            self.fetching(seconds=LATE_START_S)
        if self.refresh():
            self._stage()
            if not self.on:
                return
            self.glance()
            self._lock_of(0)
            if starts:
                self._screen_there("")
                self._acts(LATE_START_S)

    def sounding(self):
        """Before a sound."""
        if self.refresh():
            self._stage()

    def started(self, pid=None):
        """Ruyi has started this process, or is about to open a document: then nobody says which process will show it."""
        if pid:
            self._started[pid] = self.hands._created(pid)
        else:
            self._opened, self._opened_at = time.time(), ticks()

    def talking(self, kind):
        """Whether this key or this button of the person went to Ruyi's own window. Called on the thread of the stop key."""
        from ai_computer_control.utils.hands import BUTTON
        try:
            return self.own(front.WINDOWS.under(*self.windows.pointer()) if kind == BUTTON else front.WINDOWS.front())
        except Exception as e:  # noqa: BLE001 — then it was a touch
            print(f"[Ruyi Computer Control] cannot tell where the person typed: {e}", file=sys.stderr)
            return False

    # ── Around every tool call (server.tool) ──────────────────────────────────────────────────────────────────────────
    @contextmanager
    def step(self, name):
        """Yields what completes the answer: which windows came up, whether the front was given back, and how many steps were done without a look."""
        acts, looks = name in ACTS or name == "ocr_find_text", name in screens.SEES or name in _LOOKS
        if not (acts or looks or name in ("batch_actions", "macro_run")) or not self.refresh() or not self.on:
            yield lambda out: out
            return
        outer, own = _step.get(), {"sent": self.hands.sent}
        token = _step.set({**own, "inside": outer is not _NO_STEP})
        if acts:
            self.glance()
        own.update(tops=set(self.windows.tops()) if acts else None, person=self.person(), front=front.WINDOWS.front(), gave=self._gave)
        try:
            yield lambda out: self._after(name, own, acts, looks, outer is not _NO_STEP, out)
        finally:
            _step.reset(token)

    def _after(self, name, own, acts, looks, inside, out):
        sent = self.hands.sent
        with self._lock:
            if acts and sent != own["sent"]:
                self.blind += 1
                looks = name in _LOOKS      # ocr_click has looked before it clicked, and not since
            if looks and out.get("ok") and (name in _LOOKS or "arrangement" in out):
                if inside:      # the model reads it when the whole batch is over. What comes after it in the batch is not to be seen in it
                    self._seen = sent
                else:
                    self.blind = 0
            elif not inside and name not in ACTS and self._seen == sent:
                self.blind = 0
        if looks and out.get("ok"):
            self._offer(out)
        if acts:
            new = self._came_up(own)
            if new:
                out.setdefault("yours", [front.names(handle) for handle in new[:3]])
            if sent == own["sent"] and name not in _FRONTS:
                self._to_the_back(self.windows.pointer())
                if self._gave != own["gave"]:      # also when the thread that glances was faster
                    out["front_given_back"] = True
        return out

    def _came_up(self, own):
        """Windows that were not there before this call. They are Ruyi's when they belong to what it works with, or came to the front while the person did
        nothing. A chat window that opens behind, and a question of the person's own program, are not."""
        alone, new = self.person() <= own["person"], []
        with self._lock:
            for handle in self.windows.tops():
                if handle in own["tops"] or not front.framed(handle) or self.own(handle):
                    continue
                if any(self.whose(one) in ("person", "unknown") for one in front.WINDOWS.owners(handle)):
                    continue
                if self._related(handle) or alone and front.WINDOWS.front() == handle:
                    self.mine[self._key(handle)] = ticks()
                    self._settle(handle)
                    new.append(handle)
        return new

    def _related(self, handle):
        """It belongs to a program in which Ruyi works, or which it has started, or it is what a program that ran already shows of a document that Ruyi has opened."""
        pid, now = front.WINDOWS.process(handle), ticks()
        return any(its == pid for _, its in (*self.mine, *self.gifts, *(key for key, at in self._acted.items() if now - at < LATE_START_S))) or self._started_it(pid) \
            or self._opened is not None and now - self._opened_at < LATE_START_S and handle not in self._there and self.person() <= self._opened_at + OURS_S

    def _started_it(self, pid):
        if self._opened and 0 <= time.time() - self._opened < LATE_START_S and (self.hands._created(pid) or 0) >= self._opened - 1:
            return True      # a program that has begun to run after Ruyi opened a document
        born = self.hands._created(pid) if self._started else None
        for _ in range(4 if self._started else 0):
            if pid in self._started:
                return self._started[pid] == born
            pid = parent(pid)
            before, born = born, self.hands._created(pid) if pid else None
            if not pid or born and before and born > before:      # the number of its parent belongs to a later process by now
                break
        return False

    # ── Afterwards ────────────────────────────────────────────────────────────────────────────────────────────────────
    def _keep_front(self):
        """The person's window in front, while Ruyi works beside them. 0: nobody's front has to be kept."""
        handle = front.WINDOWS.front()
        return 0 if self.desktop or not handle else handle if self.whose(handle) in ("own", "person", "unknown", "free") else self._keep if ticks() < self._late else 0

    def _to_the_back(self, at):
        """A window that has come to the front by itself, because of something that Ruyi did beside the person, goes back behind. Not when the person
        has gone there with the mouse, and not a second time: then they have fetched it."""
        handle, keep = front.WINDOWS.front(), self._keep
        if not keep or ticks() > self._late or handle == keep or not handle or self.desktop or not front.WINDOWS.exists(keep) or self.hands.halted or self.locked():
            return False
        key = self._key(handle)
        if key in self._fetched:
            return False
        if key not in self.mine and not self._given(handle):
            if not self._related(handle):
                self._keep = 0      # another window of the person's
                return False
            if handle not in self._there:
                self.mine[key] = ticks()
                self._settle(handle)
        if key in self._returned or self._moved_in(at, handle) or self._went_there(at, handle):
            self._fetched.add(key)
            self._keep = 0
            self._touched(handle)
            return False
        self._returned.add(key)
        back = bool(self.windows.bring(keep))
        self._gave += back
        return back

    def _remember(self, handle=0):
        """How it was before Ruyi took the mouse or the front."""
        with self._lock:
            if not self.before:
                self.before = {"front": front.WINDOWS.front(), "pointer": self.windows.pointer(), "small": [], "since": ticks(), "desktop": bool(self.desktop),
                               "busy": ticks() - self.person() < AWAY_S}
            self.before["since"] = ticks()
            if handle and self.windows.small(handle):
                self.before["small"].append(handle)

    def _done(self, now):
        if self.hands.busy:
            return False
        if self.before["desktop"]:
            return not self.desktop
        return now - max(self.hands.at, self.before["since"]) > (SOON_S if self.before["busy"] else BACK_S)

    def put_back(self):
        """The pointer, the window in front, and what was small. Not when the person has done something since, or has stopped Ruyi: then it is as they want it."""
        with self._lock:
            was, self.before = self.before, None
            if not was or self.presenting or self.hands.halted or self.person() > max(self.hands.at, was["since"]) + OURS_S or self.locked():
                return False
            for handle in was["small"]:
                if front.WINDOWS.exists(handle):
                    self.windows.make_small(handle)
            if was["front"] and front.WINDOWS.exists(was["front"]) and front.WINDOWS.front() != was["front"]:
                self.windows.bring(was["front"])
            if self.windows.pointer() != was["pointer"]:
                self.hands.windows.move(*was["pointer"])
            return True

    def close(self):
        """The process ends."""
        try:
            if self.on:
                self.put_back()
        except Exception as e:  # noqa: BLE001
            print(f"[Ruyi Computer Control] not put back: {type(e).__name__}: {e}", file=sys.stderr)

    def _glances(self):
        while True:
            time.sleep(GLANCE_S)
            try:
                if not self.refresh() and not self.watching:
                    with self._lock:
                        self._thread = None
                    return
                if self.on or self.watching:
                    self.glance()
            except (NotYours, Exception) as e:  # noqa: BLE001 — what is not known counts as the person's
                print(f"[Ruyi Computer Control] cannot see which window is in front: {type(e).__name__}: {e}", file=sys.stderr)
                time.sleep(5)


def _number(value):
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None


_NO_STEP = {"sent": -1, "inside": False}
_step: ContextVar = ContextVar("ruyi_sharing_step", default=_NO_STEP)      # of the running tool call: Hands.sent when it began
SHARE = HANDS.share = Sharing()
screens.lent = SHARE.only
