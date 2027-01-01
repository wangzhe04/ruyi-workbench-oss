"""Starts a program behind the other windows, and keeps it there until it has come to rest.

A program that starts takes the front as soon as Windows lets it: a large one does so several times within its first minute, whatever it was told at its
start. Two things are done against that, and neither touches a window of the person:
  - while nobody is at the computer, Windows is asked to give the front to no other program (LockSetForegroundWindow). The first key or movement of somebody
    ends that, so what they open comes to the front as always; for some minutes after it Windows itself lets no program in the background come forward;
  - should the program get there all the same, and the person has not fetched it, the window of before gets the front back.
What Ruyi itself fetches to the front, because somebody asked for it, is not undone (SHARE.fetching).
"""

import ctypes
import os
import subprocess
import sys
import threading
import time
from ctypes import wintypes as w

import psutil

from ai_computer_control.utils import front
from ai_computer_control.utils.hands import HANDS, ticks
from ai_computer_control.utils.sharing import SHARE

LOOK_S = 0.05
ALONE_S = 60.0              # nobody has touched anything for so long: what somebody has opened a moment ago must still be able to come to the front
GIVES_S = 5.0               # so long the front is free when Ruyi itself fetches a window or starts a program
WANTED_S = 10.0             # so long a window may take to come after somebody has gone to it
SAME_S = 0.3                # so long the keys may stay down after they have brought another window to the front
CALM_S = 45.0               # so long after its last new window a program is at rest
MOST_S = 900.0
STARTS_S = 30.0
MOST_BACK = 20              # a program that fights for the front gets it in the end: better than windows that flicker


class MayStart(OSError):
    """Nobody knows whether it was started. It may still come."""


class Windows:
    """The few questions to Windows that only this file has. Tests put an object with the same methods in its place."""

    def __init__(self):
        u = self._u = ctypes.WinDLL("user32")
        u.SetWindowPos.argtypes = [w.HWND, w.HWND, *[ctypes.c_int] * 4, w.UINT]

    def lock(self, on):
        """Whether Windows has agreed. It lifts the lock by itself when the person clicks a window or presses Alt."""
        return bool(self._u.LockSetForegroundWindow(1 if on else 2))

    def lower(self, handle):
        """Under all others, neither moved nor activated."""
        self._u.SetWindowPos(handle, 1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010 | 0x0200)      # NOSIZE | NOMOVE | NOACTIVATE | NOOWNERZORDER

    def start(self, args, cwd, began):
        """What `began` makes of the number of the process. It is asked as soon as there is one, also when nobody waits for it here any more. Windows starts it and not
        we: whoever closes Ruyi closes everything that Ruyi has started, and the person may have unsaved work in this one by then. It also gets the environment of the
        person, without what Ruyi was given for itself."""
        said = {}

        def run():      # on a thread of its own: COM stays as it is on ours, and the person can stop Ruyi while Windows thinks
            import pythoncom
            pythoncom.CoInitialize()
            try:
                said["code"], pid = self._create(args, cwd or os.path.dirname(args[0]))
                if said["code"] == 0:
                    said["value"] = began(pid)
            except Exception as e:  # noqa: BLE001
                said["error"] = f"{type(e).__name__}: {e}"
            finally:      # the objects are gone by now: they lived in _create
                pythoncom.CoUninitialize()
        worker = threading.Thread(target=run, name="ruyi-quiet-wmi", daemon=True)
        worker.start()
        end = time.monotonic() + STARTS_S
        while worker.is_alive():
            if time.monotonic() > end:
                raise MayStart(f"Windows has not answered for {STARTS_S:.0f} s")
            HANDS.sleep(0.02)
        if said.get("code"):
            raise OSError(f"Windows did not start it (Win32_Process.Create: {said['code']})")
        if "error" in said:
            raise OSError(f"Windows did not start it, or it ended again at once ({said['error']})")
        return said["value"]

    @staticmethod
    def _create(args, cwd):
        from win32com.client import GetObject
        wmi = GetObject(r"winmgmts:root\cimv2")
        how = wmi.Get("Win32_ProcessStartup").SpawnInstance_()
        how.ShowWindow, how.CreateFlags = 4, 0x200      # SW_SHOWNOACTIVATE, CREATE_NEW_PROCESS_GROUP
        what = wmi.Get("Win32_Process").Methods_("Create").InParameters.SpawnInstance_()
        what.CommandLine, what.CurrentDirectory, what.ProcessStartupInformation = subprocess.list2cmdline(args), cwd, how
        answer = wmi.ExecMethod("Win32_Process", "Create", what)
        return answer.ReturnValue, answer.ProcessId


WINDOWS = Windows() if sys.platform == "win32" else None


class Keeper:
    """Keeps one program behind while it starts. `back`: how often the front had to be given back. `main`: how the title of its main window begins; a program
    that still asks something, or loads, has not come to rest."""

    def __init__(self, process, ahead, main=""):
        self.process, self.ahead, self.main, self.back = process, ahead, main, 0
        self._last = ahead      # what was in front, without the taskbar, which is only on the way
        self.locked = self.theirs = False      # theirs: the person, or Ruyi for them, has gone to this program, so it stays where it is
        self.seen, self.calm = set(), time.monotonic()
        self._free, self._one = float("-inf"), threading.Lock()      # so long the front is not locked, whatever is so
        self._wanted = self._spent = float("-inf")      # until then it may still come to the front because somebody has gone to it; what was pressed by then led elsewhere
        SHARE.fetches(process.pid)      # what was pressed before does not count

    def _lock(self, on):
        """Windows may refuse either: then it is asked again at the next look. The lock ends also with this process."""
        with self._one:
            if on != self.locked and not (on and time.monotonic() < self._free) and WINDOWS.lock(on):
                self.locked = on

    def gives_way(self, handle=0, seconds=GIVES_S):
        """Ruyi fetches this window to the front, or starts a program that may go there within so many seconds."""
        self._free = max(self._free, time.monotonic() + seconds)
        if handle and front.WINDOWS.process(handle) == self.process.pid:
            self._wanted = ticks() + WANTED_S
        self._lock(False)

    def look(self):
        tops = SHARE.windows.tops()
        pressed = SHARE.fetches(self.process.pid)
        if pressed and pressed > self._spent:
            self._wanted = pressed + WANTED_S
        wanted = ticks() < self._wanted
        self._lock(not self.theirs and not wanted and ticks() - SHARE.windows.last_input() > ALONE_S)
        ahead = front.WINDOWS.front()
        if ahead and front.WINDOWS.process(ahead) != self.process.pid:
            theirs = front.framed(ahead) and front.WINDOWS.class_name(ahead) not in front._SHELL
            if self.theirs or theirs and ahead != self._last:      # it was there and was left, or they have gone elsewhere
                self._wanted, self._spent = float("-inf"), ticks() + SAME_S
            self._last = ahead if theirs else self._last
            self.ahead, self.theirs = ahead, False
        elif ahead and (self.theirs or wanted):
            self.theirs = True
        elif ahead and self.back < MOST_BACK and self.ahead in tops and front.WINDOWS.process(self.ahead) != self.process.pid and not SHARE.windows.small(self.ahead):      # no window is opened for it
            SHARE.windows.bring(self.ahead)      # which makes the front free first (SHARE.fetching)
            self.back += 1
        for handle in tops:
            if handle not in self.seen and front.WINDOWS.process(handle) == self.process.pid and (self.theirs or ticks() >= self._wanted):      # or the next look decides
                self.seen.add(handle)
                self.calm = time.monotonic()
                if not self.theirs:
                    WINDOWS.lower(handle)

    def rests(self):
        if time.monotonic() - self.calm < CALM_S:
            return False
        return any(front.WINDOWS.exists(one) and front.WINDOWS.title(one).startswith(self.main) for one in self.seen)

    def keep(self):
        end = time.monotonic() + MOST_S
        try:
            while self.process.is_running() and time.monotonic() < end and not self.rests():
                self.look()
                time.sleep(LOOK_S)
        except Exception as e:  # noqa: BLE001 — the program runs on without it
            print(f"[Ruyi Computer Control] a program that starts is no longer kept behind: {type(e).__name__}: {e}", file=sys.stderr)
        finally:
            SHARE.keepers.discard(self)
            self._lock(False)
            while self.locked and time.monotonic() < end + MOST_S:
                time.sleep(0.5)
                self._lock(False)


def lower_new(pid, before):
    """Puts the windows of this process that are not in `before` under the others: one that opens lies over what the person looks at, also without the front.
    Not one without a title: menus and hints have none."""
    for handle in SHARE.windows.tops():
        if handle not in before and front.WINDOWS.process(handle) == pid and handle != front.WINDOWS.front() and front.WINDOWS.title(handle).strip():
            WINDOWS.lower(handle)


def behind(process, ahead=None, main=""):
    """Keeps this program behind while it starts, or until it has shown its window. `ahead`: what was in front before it, when that is known."""
    keeper = Keeper(process, ahead or front.WINDOWS.front(), main)
    SHARE.keepers.add(keeper)
    threading.Thread(target=keeper.keep, name="ruyi-quiet-start", daemon=True).start()
    return keeper


def start(args, cwd=None, main=""):
    """(the process, its Keeper). Raises OSError when it cannot be started, and MayStart when nobody knows."""
    SHARE.popping(starts=True)
    ahead = front.WINDOWS.front()

    def began(pid):
        SHARE.started(pid)
        keeper = behind(psutil.Process(pid), ahead, main)
        return keeper.process, keeper
    return WINDOWS.start(args, cwd, began)
