"""What a program does after something was done to one of its controls: come back as soon as something has changed.

The library behind the ui_ tools waits half a second after every act. That is far too long for most programs, and too short for a slow one: when a
program answered after 0.8 seconds the next look came too early in seven of eight cases. So instead of a fixed time a Watch looks, from just
before the act on, every 20 milliseconds, and ends when something has changed and then nothing more for a moment, at the latest after LIMIT_S.
Then the answer is that no change was seen. The act is never done a second time.

What it looks at, from cheap to dear
  The windows of the program, and every control that is a window for Windows itself (its words, whether it is there and can be used): a few
  milliseconds for five hundred of them, and no program is asked. Plain programs consist of nothing else.
  The controls that are most likely to say what happened, one by one, with the accessibility interface: about a millisecond each.
  What Windows reports by itself (WinEvents). It only makes the next look come at once, and counts on its own only for controls that are no
  windows. WPF reports nothing at all, so nobody may rely on it.

What says nothing about the act: a clock, how long a film has run, a number that was already changing shortly before. Such a change does not end the
wait, and when there is no other one the answer says just that.
"""

import contextvars
import ctypes
import re
import sys
import threading
import time
from ctypes import wintypes as w

from ai_computer_control.utils import front
from ai_computer_control.utils.hands import HANDS

LIMIT_S = 1.5               # so long a program has to show a change
AFTER_S = 0.5               # and so long in any case after a call that took its time has come back
ROUND_S = 0.02              # from one look to the next
QUIET_S = 0.03              # nothing more for so long: that was all of it
SETTLE_S = 0.5              # something that never rests (a clock, a film) is not waited for longer than this
EYES_S = 0.02               # of each round at most, for asking single controls
BLIND_S = 0.5               # when there is nothing to look at: the time a program always had
DRAWN_S = 0.1               # so close together, what a program reports about a part of a window and what is seen there are one thing

_CREATE, _DESTROY, _SHOW, _HIDE, _REORDER, _STATE, _NAME, _VALUE = 0x8000, 0x8001, 0x8002, 0x8003, 0x8004, 0x800A, 0x800C, 0x800E
_TELL = frozenset({_CREATE, _DESTROY, _SHOW, _HIDE, _REORDER, _STATE, _NAME, _VALUE})
_HINTS = frozenset({"tooltips_class32", "IME", "MSCTFIME UI", "CicMarshalWndClass"})      # windows that come and go without meaning anything
_TIME = re.compile(r"(\d{1,2}(?::\d{2,3}){1,2})(?:[.,]\d{1,3})?")      # 12:05, 0:07:31, a stop watch with its hundredths


def _goes_on(was, now):
    """Two texts that differ only in a time, by no more than three steps: a clock, or the time of a film. 9:15 and 9:30 is a change."""
    times = [[sum(int(part) * 60 ** at for at, part in enumerate(reversed(time.split(":")))) for time in _TIME.findall(text)] for text in (was, now)]
    return bool(times[0]) and _TIME.sub("0", was) == _TIME.sub("0", now) and all(abs(one - other) <= 3 for one, other in zip(*times))


def by_itself(was, now):
    """Whether nothing but a clock has gone on between these two states of a control (Windows.frames, uia_rows.state)."""
    return bool(was and now) and was != now and all(one == other or isinstance(one, str) and isinstance(other, str) and _goes_on(one, other) for one, other in zip(was, now))


class Ears:
    """What Windows reports about one program, for as long as `with` lasts. It comes to a thread of its own, which has to fetch it."""

    def __init__(self, pid):
        self.pid, self.rows, self.bell, self._thread = pid, [], threading.Event(), 0
        self._ready = threading.Event()

    def __enter__(self):
        self._keeper = threading.Thread(target=self._run, name="ruyi-ears", daemon=True)
        self._keeper.start()
        self._ready.wait(1)
        return self

    def __exit__(self, *_):
        if self._thread:
            ctypes.WinDLL("user32").PostThreadMessageW(self._thread, 0x0012, 0, 0)      # WM_QUIT

    def _run(self):
        user = ctypes.WinDLL("user32")
        kind = ctypes.WINFUNCTYPE(None, w.HANDLE, w.DWORD, w.HWND, w.LONG, w.LONG, w.DWORD, w.DWORD)

        def heard(_hook, event, window, thing, child, _thread, _at):
            if event in _TELL and window and thing in (0, -4):      # the window or what is in it; not the caret, a scroll bar or the pointer
                self.rows.append((event, window, child))
                self.bell.set()

        proc, message = kind(heard), w.MSG()
        user.SetWinEventHook.argtypes = [w.DWORD, w.DWORD, w.HMODULE, kind, w.DWORD, w.DWORD, w.DWORD]
        user.SetWinEventHook.restype, user.UnhookWinEvent.argtypes = w.HANDLE, [w.HANDLE]
        user.PeekMessageW(ctypes.byref(message), None, 0, 0, 0)      # makes the queue, so that the end can be posted to it
        self._thread = ctypes.WinDLL("kernel32").GetCurrentThreadId()
        hook = user.SetWinEventHook(_CREATE, _VALUE, None, proc, self.pid, 0, 0)
        self._ready.set()
        try:
            while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
                pass
        finally:
            if hook:
                user.UnhookWinEvent(hook)

    def wait(self, seconds):
        """Sleeps, but not past the next report. Returns what was reported since the last time."""
        self.bell.wait(seconds)
        self.bell.clear()
        rows, self.rows = self.rows, []
        return rows


class Windows:
    """What Windows knows about the windows of a program without asking it. Tests put an object with the same methods in the place of WINDOWS."""

    def __init__(self):
        u = self._u = ctypes.WinDLL("user32")
        self._each = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
        u.EnumChildWindows.argtypes, u.EnumWindows.argtypes = [w.HWND, self._each, w.LPARAM], [self._each, w.LPARAM]
        u.IsWindowVisible.argtypes = u.IsWindowEnabled.argtypes = u.IsWindow.argtypes = [w.HWND]
        u.GetWindowThreadProcessId.argtypes = [w.HWND, ctypes.POINTER(w.DWORD)]
        u.InternalGetWindowText.argtypes = [w.HWND, w.LPWSTR, ctypes.c_int]      # what Windows has noted; no message, so nobody can hang
        self.ears = Ears

    def frames(self, window):
        """{handle: (visible, enabled, text)} of every control that is a window, and of the window itself."""
        found, text = {}, ctypes.create_unicode_buffer(300)

        def one(handle, _):
            self._u.InternalGetWindowText(handle, text, 300)
            found[handle] = bool(self._u.IsWindowVisible(handle)), bool(self._u.IsWindowEnabled(handle)), text.value
            return True

        if self._u.IsWindow(window):
            one(window, 0)
            self._u.EnumChildWindows(window, self._each(one), 0)
        return found

    def tops(self, window, pid):
        """The windows of this program that can be seen now, dialogs that another process shows for it included."""
        found, mine, root = [], w.DWORD(), front.WINDOWS.root(window)

        def one(handle, _):
            if self._u.IsWindowVisible(handle):
                self._u.GetWindowThreadProcessId(handle, ctypes.byref(mine))
                if (mine.value == pid or front.WINDOWS.root(handle) == root) and front.WINDOWS.class_name(handle) not in _HINTS:
                    found.append(handle)
            return True

        self._u.EnumWindows(self._each(one), 0)
        return found


WINDOWS = Windows() if sys.platform == "win32" else None


class Eye:
    """One control that is looked at again and again. `read` gives its state, or raises when it is gone; `read.before` is its state at an earlier
    look, not long ago: if it is another one now, this control changes all the time."""
    __slots__ = ("read", "was", "now", "restless", "effect")

    def __init__(self, read):
        self.read = read
        self.was = self.now = self._look()
        before = getattr(read, "before", None)
        self.restless, self.effect = bool(before and self.was and before != self.was), False      # effect: it has changed, and not by itself

    def _look(self):
        try:
            return self.read()
        except Exception:  # noqa: BLE001 — the control is gone
            return None

    def differs(self):
        """None: as at the last look. True: it is different. False: it is, but by itself."""
        state = self._look()
        before, self.now = self.now, state
        if state == before:
            return None
        real = not state or not (self.restless or by_itself(before, state))
        self.effect = self.effect or real
        return real


class Watch:
    """Around one act, on one thread:  with Watch(window, eyes) as watch: watch.run(act).

    `eyes`: controls that are likely to change, as functions that read their state. `apart`: the handle of the control that is pressed: that it
    looks pressed for a moment is no change. `earlier`: Windows.frames from a moment ago, to know what changes all the time. Afterwards: `changed`
    (True, False, or None when there was nothing to look at), `different` (what), `opened` and `closed` (windows of the program), `before` and
    `after` (Windows.frames), `eyes`, `heard`, `elsewhere` (something that is no window for Windows), `returned` (False: the act has not come
    back)."""

    def __init__(self, window=0, eyes=(), apart=0, earlier=None):
        self.window, self.apart, self.sent, self.trouble = window, apart, lambda: True, []
        self.pid = front.WINDOWS.process(window) if window else 0
        self.eyes, self._next = [], 0
        end = time.perf_counter() + 4 * EYES_S
        for read in eyes:
            eye = Eye(read)
            if eye.was is not None:
                self.eyes.append(eye)
            if time.perf_counter() > end:      # a program that answers slowly: then not all of them
                break
        self.before = self.after = WINDOWS.frames(window) if window else {}
        self.tops = self.tops_after = WINDOWS.tops(window, self.pid) if window else []
        self.restless = {handle for handle, row in (earlier or {}).items() if self.before.get(handle, row) != row}
        self.effects, self._idle_at = set(), float("-inf")      # the windows that changed not by themselves; when one was last seen that did
        self.heard, self.moved, self.elsewhere, self.returned, self.first, self.latest = [], False, False, False, None, 0.0

    def __enter__(self):
        self.ears = WINDOWS.ears(self.pid).__enter__() if self.window else None
        return self

    def __exit__(self, *how):
        if self.ears:
            self.ears.__exit__(*how)

    @property
    def opened(self):
        return [handle for handle in self.tops_after if handle not in self.tops]

    def belongs(self, one):
        """An explicit owner takes precedence over a shared UI thread."""
        there = front.WINDOWS
        owners = there.owners(one)
        if owners:
            return self.window in owners
        return there.exists(self.window) and there.thread(one) == there.thread(self.window) and (
            there.class_name(one) == "#32770" or not there.enabled(self.window))

    @property
    def held(self):
        return self.sent() and any(self.belongs(one) for one in self.opened)

    @property
    def closed(self):
        """Also when it is only out of sight so far: Windows hides it first, and takes it away some hundredths of a second later."""
        was, now = self.before.get(self.window), self.after.get(self.window)
        return bool(self.window and (now is None or was and was[0] and not now[0]))

    @property
    def changed(self):
        """Also when it was only there for a moment."""
        return self.moved if self.window or self.eyes else None

    @property
    def different(self):
        """[(whether it changes by itself, the state before, the state now)], each state as (words, can be used), None for not there."""
        eye = lambda state: state and (state[0] + (f" = {state[1]}" if state[1] and state[1] != state[0] else ""), state[3])
        frame = lambda row: row and row[0] and (row[2], row[1]) or None
        rows = [(not one.effect, eye(one.was), eye(one.now)) for one in self.eyes if one.now != one.was]
        for handle in dict.fromkeys([*self.after, *self.before]):      # what is there now comes first
            was, now = self.before.get(handle), self.after.get(handle)
            if was != now and "edit" not in front.WINDOWS.class_name(handle).lower():      # what Windows has noted for a field may be its first content
                rows.append((handle not in self.effects, frame(was), frame(now)))
        return [row for row in rows if row[1] != row[2]]

    def look(self, reports=()):
        """One round. True when something is different from the round before, and not only by itself."""
        new = drawn = idle = False
        for event, window, child in reports:
            self.heard.append((event, window, child))
            # For a control that is a window the comparison below says more, apart from the content of a field. Others are drawn by the program
            # itself, and only the report tells.
            if event in (_NAME, _VALUE, _SHOW, _HIDE) and window != self.apart and window in self.after:
                drawn |= bool(child)
                new |= event == _VALUE and not child
        if self.window:
            frames, tops = WINDOWS.frames(self.window), WINDOWS.tops(self.window, self.pid)
            for handle in frames.keys() | self.after.keys() if frames != self.after else ():
                was, now = self.after.get(handle), frames.get(handle)
                if was != now:
                    if was and now and was[:2] == now[:2] and (handle in self.restless or by_itself(was, now)):
                        idle = True
                    else:
                        new = True
                        self.effects.add(handle)
            new |= tops != self.tops_after
            self.after, self.tops_after = frames, tops
        end = time.perf_counter() + EYES_S
        for _ in self.eyes:
            self._next = (self._next + 1) % len(self.eyes)
            how = self.eyes[self._next].differs()
            idle, new = idle or how is False, new or bool(how)
            if time.perf_counter() > end and not drawn:
                break
        now = time.perf_counter()
        if idle:
            self._idle_at = now
        if drawn:
            self.elsewhere = True
            new |= now - self._idle_at > DRAWN_S
        if new:
            self.moved, self.latest = True, now
        return new

    def run(self, act, done=None, limit=LIMIT_S, hard=10.0, deeper=None, every=None, held=True):
        """Does it, and returns what it returned, or raises what it raised. `done`: this is what should become true; other changes do not end
        the wait. `deeper`: a dearer look, for what the others do not see; it is asked before the answer that nothing has changed, and every
        `every` seconds until then. A call that does not come back because a dialog holds it (`held`) is not waited for. `held` False: a call that no dialog can hold, and without its answer nobody knows whether it was done (the mouse)."""
        result, trouble, over = [], self.trouble, threading.Event()
        context = contextvars.copy_context()

        def work():
            with _com():
                try:
                    result.append(context.run(act))
                except BaseException as e:  # noqa: BLE001 — Stopped is no Exception
                    trouble.append(e)
                finally:
                    over.set()

        HANDS.wanted()      # nothing is done any more after the stop key, or when nobody waits for it, however long the look before it has taken
        start = asked = time.perf_counter()
        threading.Thread(target=work, name="ruyi-act", daemon=True).start()
        last = back = free = None      # when the last change was seen, the call came back, and nobody has to wait for the call any more
        while True:
            reports = self.ears.wait(ROUND_S) if self.ears else time.sleep(ROUND_S)
            HANDS.sleep(0)      # the person may have pressed the stop key
            if trouble:
                raise trouble[0]
            new, now = self.look(reports or ()), time.perf_counter()
            back = back or over.is_set() and now
            self.returned, free = bool(back), free or back or held and self.held and now
            if every and back and not new and not last and now - asked > every:
                new, now = deeper(), time.perf_counter()
                self.elsewhere, self.moved, asked = self.elsewhere or new, self.moved or new, now
            if new:
                self.first, last = self.first or now - start, now
            quiet = not last or now - last >= QUIET_S or now - start - self.first > SETTLE_S
            if done:
                if free and done() and quiet:
                    break
            elif last and quiet and free:
                break
            elif self.changed is None and back:
                HANDS.sleep(max(0.0, BLIND_S - (now - back)))
                break
            if free and now > max(start + limit, free + min(limit, AFTER_S)) or now > start + hard:
                if back and deeper and self.changed is False and deeper():
                    self.elsewhere, self.moved, self.first = True, True, now - start
                break
        if trouble:      # it came during the last look
            raise trouble[0]
        return result[0] if result else None


class _com:
    """Join the server's MTA so UIA elements and patterns stay in the same COM apartment."""

    def __enter__(self):
        try:
            import pythoncom
            pythoncom.CoInitializeEx(pythoncom.COINIT_MULTITHREADED)
            self._out = pythoncom.CoUninitialize
        except Exception:  # noqa: BLE001 — not Windows, or it is initialized already
            self._out = None

    def __exit__(self, *_):
        if self._out:
            self._out()
