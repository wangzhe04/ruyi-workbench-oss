"""The hands of this server: the one place that sends mouse and keyboard input, and the key that stops it.

What goes through here
  pyautogui and uiautomation keep their own logic (positions, layouts, shift, timing). Only the last step is ours: their
  calls of ``keybd_event`` / ``mouse_event`` / ``SetCursorPos`` / ``SendInput`` and of ``time.sleep`` land in ``HANDS``
  (see ``adopt``). Every event gets Ruyi's signature in ``dwExtraInfo``; an event without it is the person's.
  ``SetCursorPos`` has no such field. It stays, because it reaches every point of every screen exactly, and Raw Input, by
  which a person is recognised, does not report it.

The stop key
  While Ruyi has its hands on the desktop, and for AFTER_S seconds after the last event, a thread of this process holds a
  system-wide hot key. RegisterHotKey is used and not a keyboard hook: Windows tells us about this one combination and
  nothing else, no other key is seen, logged or stored, and Windows takes the key back by itself when the process ends,
  however it ends. Outside that time nobody holds the key, so it is never swallowed.
  Pressing it: no further event leaves this process, everything Ruyi holds down is released (and nothing else), a changed
  clipboard is put back, the rest of a batch is dropped, and every further input is refused until the person allows it.

The person takes over (a setting, off as shipped)
  While a tool sends input, Raw Input tells the same thread that something moved or was pressed. Every event without Ruyi's
  signature is the person's, whatever sent it. A key or a button counts at once, a movement only when it is more than the
  trembling of a table. Which key it was is not looked at. Ruyi lets go as after the stop key and waits until the person
  allows it again, but the work of the model is not ended.

Handed over (sharing.py, when the workbench has switched it on)
  The same always holds, and with the whole desktop in Ruyi's hands between two steps as well: a key or a button of the person ends it, a movement
  only while a tool acts. What does not
  count is talking to Ruyi: the talk key, and what is typed or clicked in Ruyi's own window. For the talk key the number of the key is compared,
  and kept nowhere.

Several of these processes can run at once (the workbench has one, each Claude Code thread starts its own). They share a
few bytes of memory, so that one press stops all of them, and the file ``hands-stopped.json`` in the data directory. The
workbench reads that file, shows it, and deletes it when the person lets Ruyi go on. Without the workbench the stop ends
when the process that wrote the file has ended, that is, when the person starts the client again.
The memory only tells of a press. What ends a stop is the file alone: it stood there and is gone. So a stop always gets into
the file, however long that takes, and as each Ruyi can have a data directory of its own, into the file of each directory
whose processes were stopped.
Nobody waits for the disk to stop: the process with the key lets go first, the others hear it from the memory, and the thread
that hears the key looks at no file. A virus
scanner, an indexer or one of us can have a file in use for a moment, and Windows replaces none that is. So the writing is
tried again every few milliseconds; without a file of this name it is simply made, which nobody can be in the way of; and when
there is one, with a takeover in it, ``hands-stopped-key.json`` beside it tells the workbench that the key was pressed as well.
"""

import asyncio
import contextvars
import json
import os
import sys
import threading
import time
import zlib
from contextlib import contextmanager

from ai_computer_control.paths import data_dir

try:
    import ctypes
    _since_start = ctypes.WinDLL("kernel32").GetTickCount64
    _since_start.restype = ctypes.c_uint64
except (AttributeError, OSError):      # not Windows: there is no stop key either
    _since_start = lambda: time.monotonic() * 1000  # noqa: E731


def ticks():
    """Seconds since Windows started: the same in every process, whatever becomes of the clock."""
    return _since_start() / 1000


SIGNATURE = 0x52555949      # "RUYI", in dwExtraInfo of every event we send
AFTER_S = 20.0              # so long after the last event the stop key still works: a model thinks between two steps
TICK_MS = 25                # how often the watching thread looks around when no key arrives
SLICE_S = 0.02              # a sleeping tool looks this often whether it was stopped
FINGERS_S = 1.5             # longest wait for the person's fingers on the modifiers of the stop key
TOLD_S = {"key": 2.5, "person": 5.0}   # so long the label says that Ruyi has let go; after a takeover the stop key still works meanwhile
MOVED, MOVED_S = 25, 0.3    # counts of the mouse within this time that are no trembling any more
FRESH_S = 3.0               # a press this young counts for everybody, also for a process that acts for the first time
HALF_S = 0.4                # so long the person may hold Ctrl or Alt before it counts: it may become the talk key or the stop key
HANDED_S = 600.0            # after so long without an input the desktop is no longer in Ruyi's hands, whatever the workbench has forgotten
SOON_S = 5.0                # so long after a stop its file is tried again every few milliseconds
TELL_S = 0.3                # a stop that the others may not know of for longer than this is said on the label
RULES_S = 1.0               # so long a file with the rules is waited for when it is new or has changed and somebody has it in use
FILE_S = 2.0                # so long the others leave the file to the process that took the key: it first waits for the clipboard
BACK_S = 1.5                # the longest wait until every process has put the person's clipboard back
CHANGED_S = 5.0             # a process that says it has changed the clipboard is believed so long: it can have ended meanwhile

MOD_ALT, MOD_CONTROL, MOD_SHIFT, MOD_WIN = 1, 2, 4, 8
_CTRL_ALT = MOD_CONTROL | MOD_ALT
# name -> (what the person reads, modifiers, virtual key, further modifiers with which it works as well). The last ones are
# there because Ruyi itself may hold Shift or the Windows key at that moment, and Windows compares modifiers exactly.
KEYS = {
    "ctrl-alt-esc": ("Ctrl+Alt+Esc", _CTRL_ALT, 0x1B, (MOD_SHIFT, MOD_WIN, MOD_SHIFT | MOD_WIN)),
    "ctrl-alt-backspace": ("Ctrl+Alt+Backspace", _CTRL_ALT, 0x08, (MOD_SHIFT, MOD_WIN, MOD_SHIFT | MOD_WIN)),
    "pause": ("Pause", 0, 0x13, (MOD_SHIFT, MOD_ALT)),
}
DEFAULT_KEY, SECOND_KEY = "ctrl-alt-esc", "ctrl-alt-backspace"
_MOD_KEYS = {MOD_CONTROL: (0x11, 0xA2, 0xA3), MOD_ALT: (0x12, 0xA4, 0xA5), MOD_SHIFT: (0x10, 0xA0, 0xA1), MOD_WIN: (0x5B, 0x5C)}

KEYUP, KEY_UNICODE = 0x0002, 0x0004
BUTTON, KEY, MODIFIER, TALK = 1000, 1001, 1002, -1      # what the person did, as hands_win tells it; a smaller number is how far the mouse went
_BUTTONS = ((0x0002, 0x0004), (0x0008, 0x0010), (0x0020, 0x0040), (0x0080, 0x0100))   # left, right, middle, X: down, up

# Tools that act on the desktop. After a stop they do nothing until the person allows it.
ACTS = frozenset({
    "mouse_click", "mouse_move", "mouse_drag", "mouse_scroll", "scroll_at", "type_text", "press_key", "hotkey", "key_down", "key_up",
    "ui_invoke", "ui_step", "ui_steps", "ocr_click", "vision_click", "act_and_verify", "focus_window", "resize_window", "move_window", "minimize_window",
    "maximize_window", "close_window", "set_window_topmost", "launch_application", "set_clipboard", "set_clipboard_image",
    "unreal_do",
})
# These act without sending an event of their own, so the hands go on before they start; for the others the first event does it.
_HANDS_FIRST = frozenset({"ui_invoke", "ui_step", "ui_steps", "focus_window", "resize_window", "move_window", "minimize_window", "maximize_window",
                          "close_window", "set_window_topmost", "unreal_do"})
# Tools that a stop ends early although they send nothing themselves.
_APART = frozenset({"launch_application", "set_clipboard", "set_clipboard_image"})      # act, but neither with the mouse nor with keys
_LASTING = frozenset({"batch_actions", "macro_run", "wait", "wait_for_pixel", "wait_for_image", "wait_for_window", "wait_for_window_idle",
                      "ocr_find_text"})

_TEXT = {
    "zh": {"on": "如意在用鼠标和键盘 · 按 {key} 停下", "nokey": "如意在用鼠标和键盘 · 停止键被别的程序占用",
           "plain": "如意在用鼠标和键盘 · 你一动它就停手", "key": "如意停手了，不会再动鼠标和键盘", "person": "你动了鼠标或键盘，如意先停手了",
           "telling": "如意在这里停手了，正在通知另外几个如意",
           "beside": "如意在旁边干活，不用你的鼠标键盘 · 按 {key} 停下"},
    "en": {"on": "Ruyi is using the mouse and keyboard · {key} stops it", "nokey": "Ruyi is using the mouse and keyboard · another program owns the stop key",
           "plain": "Ruyi is using the mouse and keyboard · it stops when you move", "key": "Ruyi has stopped and will not touch the mouse or keyboard",
           "person": "You took the mouse or keyboard, so Ruyi has let go", "telling": "Ruyi has stopped here and is telling the other ones",
           "beside": "Ruyi is working beside you, without your mouse and keyboard · {key} stops it"},
}
_ANSWER = {
    "key": "The person pressed the stop key. Ruyi let go of the mouse and keyboard and sent nothing more. The desktop stays off limits "
           "until the person allows it again in Ruyi (without Ruyi: until this client is started again). Do not try again and do not "
           "look for another way. Say in plain words that the person stopped it, and what was already done.",
    "person": "The person took the mouse or keyboard. Ruyi let go and sent nothing more. The desktop stays off limits until the person lets "
              "Ruyi go on (in Ruyi: the button above the page). Do not try again on your own. Say in plain words that you stopped because the "
              "person took over, and what is left to do.",
}


_UNKNOWN = ("The rules for the desktop ({}) cannot be read at this moment, so nobody knows what the person has allowed. Nothing was done. Try again in a few seconds. "
            "If it stays like this, tell the person: the file is damaged, or another program keeps it in use.")
UNREAD, _NONE = {}, {}      # what _read gives for a file that is there and cannot be read, and what rules() gives without one. Compared with `is`


class Stopped(BaseException):
    """The person stopped Ruyi. Not an Exception on purpose: no ``except Exception`` on the way out may turn it into an
    ordinary error, after which a tool would go on."""

    def __init__(self, why="key"):
        super().__init__(why)
        self.why, self.more = why, {}      # `more`: what the answer has to say besides, for example that a picture in the clipboard is gone


class NotYours(Stopped):
    """The mouse, the keyboard or a window belong to the person at the moment (sharing.py). Nobody has stopped anything: only this call ends, and
    `answer` says why."""

    def __init__(self, answer):
        super().__init__("not_yours")
        self.said = answer


class NotSent(Exception):
    """Windows has not taken an event."""


class Late(BaseException):
    """Nobody waits for this any more: the call has answered, or this part of it was given up. Like Stopped no Exception on purpose, so that nobody
    on the way out tries another way."""


class Term:
    """How long something may still be changed: as long as somebody waits for it. A tool call is one, and each part of it that has a limit of its own.
    It goes with the threads that work for it, as they take over the context. `begun`: something was sent or done."""
    __slots__ = ("outer", "over", "begun", "deadline", "down")

    def __init__(self):
        self.outer, self.over, self.begun = _TERM.get(), False, False
        self.deadline, self.down = float("inf"), {}

    def chain(self):
        term = self
        while term:
            yield term
            term = term.outer


_CALL: contextvars.ContextVar = contextvars.ContextVar("ruyi_hands_call", default=None)
_TERM: contextvars.ContextVar = contextvars.ContextVar("ruyi_hands_term", default=None)


class Board:
    """Bytes shared by all processes of this server in one Windows session: how often the stop key was pressed, by whom the last press
    was taken, for which data directory it stands in the file, which process holds which key at the moment, and which one has changed
    the person's clipboard. The memory disappears with the last process, a dead holder by its old beat. All times are ticks().
    name None: of this process alone."""

    def __init__(self, name="Local\\RuyiHands.v2"):
        import mmap
        import struct
        self._map, self._struct, self.shared = mmap.mmap(-1, 256, tagname=name), struct, name is not None

    def _get(self, form, at):
        return self._struct.unpack_from(form, self._map, at)[0]

    def _put(self, form, at, value):
        self._struct.pack_into(form, self._map, at, value)

    @property
    def stops(self):
        return self._get("<I", 0)

    @property
    def folder(self):
        """The data directory of the process that took the last press (Hands.folder)."""
        return self._get("<I", 12)

    @property
    def stopped_at(self):
        return self._get("<d", 24)

    @property
    def taker(self):
        """The process that took the last press: its number and when it was started."""
        return self._get("<I", 32), self._get("<d", 40)

    @property
    def said_at(self):
        """The time of day of the last press, by which the workbench knows it. 0.0: an older version took it."""
        return self._get("<d", 128)

    def stopped(self, folder, pid, created, at=0.0):
        self._put("<d", 128, at)
        self._put("<I", 12, folder)
        self._put("<I", 32, pid)
        self._put("<d", 40, created or 0.0)
        self._put("<d", 24, ticks())
        self._put("<I", 0, (self.stops + 1) & 0xFFFFFFFF)      # last: who sees the new count sees what belongs to it
        return self.stops

    # For each data directory the press that was last written into its file: eight pairs of directory and press.
    def filed(self, folder):
        return next((self._get("<I", at + 4) for at in range(64, 128, 8) if self._get("<I", at) == folder), 0)

    def file(self, folder, stops):
        places = range(64, 128, 8)
        at = next((at for at in places if self._get("<I", at) == folder), None) or min(places, key=lambda at: self._get("<I", at + 4))
        self._put("<I", at + 4, stops)
        self._put("<I", at, folder)

    @property
    def changed(self):
        """Some process has the person's clipboard changed at the moment."""
        return ticks() < self._get("<d", 48)

    def change(self, pid, on):
        if on:
            self._put("<I", 36, pid)
            self._put("<d", 48, ticks() + CHANGED_S)
        elif self._get("<I", 36) == pid:
            self._put("<d", 48, 0.0)

    @property
    def key(self):
        """The key that is held now or was held last."""
        return list(KEYS)[self._get("<I", 8) % len(KEYS)]

    def hold(self, pid, key):
        """`pid` holds `key`; repeated as a sign of life. key None: it does not any more."""
        if key is None:
            if self._get("<I", 4) == pid:
                self._put("<d", 16, 0.0)
            return
        self._put("<I", 4, pid)
        self._put("<I", 8, list(KEYS).index(key))
        self._put("<d", 16, ticks())

    def held_by_another(self, pid, key):
        return self._get("<I", 4) != pid and self.key == key and abs(ticks() - self._get("<d", 16)) < 0.4


def _modifiers(held, wanted):
    return all(any(("key", vk) in held for vk in _MOD_KEYS[mod]) for mod in _MOD_KEYS if wanted & mod)


class Hands:
    share = None            # sharing.py: whose the windows are. Without it Ruyi may act everywhere

    def __init__(self, windows=None, board=None, home=None):
        self._windows, self._board, self._home, self._me = windows, board, home, os.getpid()
        self._lock = threading.RLock()          # one event, or the letting go, at a time
        self._starting = threading.Lock()
        self._held = {}                         # what Ruyi holds down -> what releases it
        self._stuck = {}                        # the same for what Windows did not let it release: tried again before the next event
        self._watcher = None
        self._taken = threading.Event()         # the key is there, or it is known that it cannot be had
        self._key = self._chosen = None         # the key that works now, and the one the person chose
        self._borrowed = False                  # another process of this server holds it for all
        self._note = None
        self._last = self._looked = self._heard = self._since = self._broken = self._telling = float("-inf")
        self._busy = self._restores = 0
        self._restored = threading.Event()
        self._restored.set()
        self._stopped = None                    # why: "key", or "person" who took the mouse
        self._filed = False                     # the stop stands in the file; when the file is gone, the person has allowed it
        self._guessed = False                   # we were stopped by a file that could not be read: what stands in it shows later
        self._rest, self._parts = [], 0         # files of ours that somebody had in use when they were to be taken away, and how many we have begun
        self._beside = None                     # the press that stands beside the file (hands-stopped-key.json)
        self._known = {}                        # the files with the rules as they were last read: name -> (its stamp, what stands in it)
        self._looker = None                     # the thread that looks at the file while Ruyi acts
        self._press = None                      # Board.stops of the press that stopped us; None when the file told us, or the person took over
        self._took = False                      # this process took that press itself
        self._said = ("", 0.0)                  # the name of the key and the time, for the file
        self._writer = None                     # the thread that brings the stop into the file
        self._pause = False                     # let go when the person takes the mouse or the keyboard
        self._acting = self._acting_from = 0    # tools that send input now, and `sent` when the first of them began
        self._acting_at = float("inf")          # ticks() when it began
        self._moves = []
        self._shown = None
        self._seen = None                       # Board.stops as we know it
        self._folder = self._born = None
        self._tolerated = self._minded = False
        self._aim = threading.local()           # .now: who is asked before each key of this thread, and what was held when that began
        self.stops = 0                          # grows with each stop, so that a tool can tell whether one came while it ran
        self.sent = 0
        self.at = float("-inf")                 # ticks() of the last event
        self._period = 0                        # `sent` when the hands went on: more means that the real mouse or keyboard was used since
        self._talk = frozenset()                # the keys with which the person talks to Ruyi
        self._half = None                       # since when the person holds Ctrl, Alt, Shift or the Windows key alone

    # ── What the person chose ─────────────────────────────────────────────────────────────────────────────────────────
    @property
    def windows(self):
        if self._windows is None:
            from ai_computer_control.utils.hands_win import Windows
            self._windows = Windows()
        return self._windows

    @property
    def board(self):
        if self._board is None:
            try:
                self._board = Board()
            except OSError as e:   # made by a process with more rights: the file still carries a stop from one process to the others
                print(f"[Ruyi Computer Control] the stop is not shared with the other processes at once: {e}", file=sys.stderr)
                self._board = Board(None)
        return self._board

    @property
    def folder(self):
        """A short number for our data directory: only processes with the same one share the file."""
        if self._folder is None:
            path = os.path.normcase(os.path.realpath(self._home or data_dir()))
            self._folder = zlib.crc32(path.encode("utf-8", "surrogatepass")) or 1
        return self._folder

    @property
    def born(self):
        if self._born is None:
            self._born = self._created(os.getpid()) or 0.0
        return self._born

    def _path(self, name):
        return os.path.join(self._home or data_dir(), name)

    def _read(self, name):
        """None: there is no such file. UNREAD: it cannot be read now."""
        try:
            with open(self._path(name), encoding="utf-8") as f:
                row = json.load(f)
            return row if isinstance(row, dict) else UNREAD
        except FileNotFoundError:
            return None
        except (OSError, ValueError):
            return UNREAD

    def _ended(self, pid, created):
        """Surely: there is no such process any more, or another one has its number. When Windows does not say, it still runs: a stop does not end by that."""
        now = self._created(pid)
        if now is not None:
            return bool(created) and now != created
        try:
            import psutil
            return not psutil.pid_exists(pid)
        except Exception:  # noqa: BLE001
            return False

    def _stamp(self, name):
        """What changes with the file. None: there is none. UNREAD: Windows does not say."""
        try:
            found = os.stat(self._path(name))
            return found.st_mtime_ns, found.st_size, found.st_ino
        except FileNotFoundError:
            return None
        except OSError:
            return UNREAD

    def rules(self, name, wait=RULES_S):
        """What stands in hands.json, hands-given.json or hands-back.json now, {} without such a file; the same object as long as the file is the same. Somebody can have it in
        use: what was read before holds as long as it has not changed since. Otherwise it is waited for, and if that is in vain NotYours is raised: nobody acts by rules that
        could not be read."""
        end = time.monotonic() + wait
        while True:
            stamp, known = self._stamp(name), self._known.get(name)
            if stamp is None:
                self._known.pop(name, None)
                return _NONE
            if known and known[0] == stamp:
                return known[1]
            row = self._read(name) if stamp is not UNREAD else UNREAD
            if row is not UNREAD and row is not None and self._stamp(name) == stamp:
                self._known[name] = stamp, row
                return row
            if time.monotonic() > end:
                raise NotYours({"error": _UNKNOWN.format(name), "held_back": "settings"})
            time.sleep(0.02)

    def _note_row(self, wait=0.2):
        """The stop as it stands in the file, None without one. A file that somebody has in use, or that is just being deleted, is
        read again for a moment. One that is there and stays unreadable counts: a press put it there. What the workbench has not kept
        ends with its writer, and is cleared away here. Nobody waits for the file when the board has told of a press already."""
        end = time.monotonic() + wait
        while (row := self._read("hands-stopped.json")) is UNREAD and time.monotonic() < end and self._seen in (None, self.board.stops):
            time.sleep(0.02)
        if row is UNREAD and self._stamp("hands-stopped.json") is None:
            return None
        if row and not row.get("kept") and row.get("pid") and self._ended(row["pid"], row.get("created")):
            try:
                os.remove(self._path("hands-stopped.json"))
            except OSError:
                pass
            return None
        return row

    def settings(self):
        """{key: a name in KEYS or "off", pause, lang}. ACC_STOP_KEY goes before hands.json, which the workbench writes. It is read when
        the hands go on, so a change in the settings holds from the next time on."""
        row = self.rules("hands.json")
        key = str(os.environ.get("ACC_STOP_KEY") or row.get("stop_key") or DEFAULT_KEY).strip().lower()
        return {"key": key if key in KEYS or key == "off" else DEFAULT_KEY, "pause": row.get("pause_on_person") is True, "lang": row.get("lang"),
                "talk": frozenset(key for key in (row.get("talk_key") if isinstance(row.get("talk_key"), list) else ()) if type(key) is int and 0 < key < 256)}

    def status(self):
        """For diagnostics(): that this version has a stop key, and which one works at the moment."""
        chosen = self.settings()
        return {"chosen": chosen["key"], "pause_on_person": chosen["pause"], "active": self._key, "stopped": self._stopped or None,
                "sharing": self._together()}

    # ── The end of all input ──────────────────────────────────────────────────────────────────────────────────────────
    def let_go(self, why="key"):
        """At once: nothing more is sent, and what Ruyi holds down is released. Other keys and buttons stay as they are.
        The stop key says more than a takeover: pressed after one, it counts as well."""
        with self._lock:
            if self._stopped in (why, "key") and not (self._guessed and why == "key"):
                return False
            self._stopped, self._since, self._filed, self._press, self._took = why, time.monotonic(), False, None, False
            self._guessed = False
            self._said = KEYS[self._key or self.board.key][0], time.time()
            self.stops += 1
            self._release()
        return True

    @property
    def halted(self):
        return bool(self._stopped)

    @property
    def busy(self):
        """A tool that acts, or waits, is running."""
        return self._busy > 0

    def _together(self):
        """The person and Ruyi share the desktop by the rules of sharing.py."""
        return self.share is not None and self.share.on

    def _listens(self):
        """The rules do not hold now and may in a moment, and Ruyi still has a window of the person: when they use it, it is theirs again."""
        return self.share is not None and self.share.watching and not self.share.on and self.share.shares()

    def _asks(self, question):
        """The question for sharing.py before an event, or None when it has no say."""
        return question if self.share is not None and (self.share.on or self.share.presenting) else None

    def sent_by_call(self):
        """How much was sent before the running call of a tool. None: no tool runs here."""
        call = _CALL.get()
        return call and call["sent"]

    def holds(self):
        """The keys and buttons that Ruyi holds down now."""
        return set(self._held)

    def let_up(self, but):
        """Releases them, except `but`: a row of steps ended early, and the one that was to release them is not done any more."""
        with self._lock:
            self._release(but)

    def _release(self, but=()):
        self.at = ticks() if self._held else self.at
        held, self._held = [row for row in self._held.items() if row[0] not in but], {name: how for name, how in self._held.items() if name in but}
        for name, how in reversed(held):
            kind = name[0]
            try:
                if (self.windows.key if kind == "key" else self.windows.mouse)(*how) is False:
                    self._stuck[name] = how
            except Exception as e:  # noqa: BLE001 — the next one has to be released all the same
                print(f"[Ruyi Computer Control] could not release {kind}: {e}", file=sys.stderr)

    def _release_stuck(self):
        """What Windows did not take when it was to be released, once more. Not what a later call holds down meanwhile."""
        if self._stuck:
            with self._lock:
                others = set(self._held)
                stuck, self._stuck = {name: how for name, how in self._stuck.items() if name not in others}, {}
                self._held.update(stuck)
                self._release(others)

    def _pressed(self):
        """The person pressed the stop key. Runs on the watching thread."""
        if self.let_go("key"):
            self._seen = self._press = self.board.stopped(self.folder, os.getpid(), self.born, self._said[1])
            self._took = True
            self._write_down()

    def _took_over(self):
        """The person has the mouse or the keyboard."""
        if self.let_go("person"):
            self._write_down()

    def _press_elsewhere(self, press):
        """Another process took the key. If we were stopped already, this press counts from now on: what allowed the old one again
        says nothing about the new one."""
        with self._lock:
            if not self.let_go("key"):
                self.stops += 1
                self._since, self._filed, self._took = time.monotonic(), False, False
            self._press, self._said = press, (self._said[0], self.board.said_at or self._said[1])
        self._write_down()

    # ── The file ──────────────────────────────────────────────────────────────────────────────────────────────────────
    def _write_down(self):
        """On a thread of its own: a directory can be full, slow, or have the file in use, and the watching thread has to go on."""
        with self._lock:
            if not self._writer:
                self._writer = threading.Thread(target=self._write, name="ruyi-hands-file", daemon=True)
                self._writer.start()

    def _write(self):
        """Tries until the stop stands in the file, every few milliseconds first and less often later. Until then nobody can
        allow it again, neither here nor in another process that this press has stopped."""
        told, tidied = False, 0
        while True:
            with self._lock:
                over = not self._stopped or self._filed
                if over and (not self._rest or tidied > 200):
                    self._rest, self._writer = [], None
                    return
                why, press, stops, waited = self._stopped, self._press, self.stops, time.monotonic() - self._since
            if over:
                tidied += 1
                self._tidy()
                if self._rest:
                    time.sleep(0.05)
                continue
            try:
                done = self._stands(why, press) or not self._left_to_the_taker(waited) and self._put(why, press)
            except Exception as e:  # noqa: BLE001 — whatever it is, the next attempt may go through
                done = False
                if waited > 1 and not told:
                    told = True
                    print(f"[Ruyi Computer Control] could not note the stop, still trying: {e}", file=sys.stderr)
            with self._lock:
                if done and self.stops == stops:
                    self._filed = True
                    continue
            time.sleep(0.025 if waited < SOON_S else 0.25 if waited < 60 else 1)

    def _stands(self, why, press):
        """Somebody else has written it. For a press the board says so, also when the person has allowed it since."""
        if press is not None and self.board.filed(self.folder) == press:
            return True
        if (self._read("hands.json") or {}).get("allowed") == self._said[1]:
            return True      # the workbench knew of it from the file beside this one, and the person has allowed it
        row = self._note_row(0)
        if row is UNREAD:      # some stop is there, and a takeover says no more than that. The key does, and nobody can see whether it is in there
            return why == "person"
        if row is None or row.get("why") == "person" and why == "key":
            return False
        if press is not None:
            self.board.file(self.folder, press)
        return True

    def _left_to_the_taker(self, waited):
        """The process that took the key writes the file, when it shares our directory, lives and is not much too late."""
        return self._press is not None and not self._took and self.board.folder == self.folder and waited < FILE_S and self._taker_lives()

    def _taker_lives(self):
        pid, created = self.board.taker
        return (self._created(pid) or 0.0) == created

    def _put(self, why, press):
        # The workbench ends the processes when it reads the file, so the person's clipboard has to be back before, whoever has changed it.
        end = time.monotonic() + BACK_S
        self._restored.wait(BACK_S)
        while self.board.changed and time.monotonic() < end:
            time.sleep(0.005)
        path, (key, at) = self._path("hands-stopped.json"), self._said
        text = json.dumps({"why": why, "key": key, "at": at, "pid": os.getpid(), "created": self.born or None})
        self._parts += 1
        part = f"{path}.{os.getpid()}.{self._parts}.tmp"      # a new name each time: a scanner may have the last one in use
        whole = False
        try:
            with open(part, "w", encoding="utf-8") as f:
                f.write(text)
            whole = True
            # Any stop says at least as much as a takeover, so that one replaces nothing (Windows does not rename over a file): held up on its way it would stand in the
            # place of the key.
            (os.rename if why == "person" else os.replace)(part, path)
        except OSError:
            self._rest.append(part)
            self._tidy(".tmp")
            if press is not None and self.board.filed(self.folder) == press:
                return True      # another process has written it meanwhile, and perhaps the person has allowed it
            if not (whole and self._make(path, text)):      # not on a full disk: half a file is a stop that nobody can read
                if why == "key" and self._beside != at and os.path.exists(path):
                    self._say_beside(text, at)
                raise
        if press is not None:
            self.board.file(self.folder, press)      # from now on, a file that is gone means: the person has allowed it
        return True

    def _say_beside(self, text, at):
        """A takeover stands in the file, and somebody has it in use. The workbench looks here too then, and ends the turns without waiting for the file."""
        path = self._path("hands-stopped-key.json")
        try:
            with open(path, "w", encoding="utf-8") as f:      # nothing is replaced here: who reads half of it reads it once more
                f.write(text)
            self._beside = at
            self._rest.append(path)
        except OSError:
            pass      # the next attempt

    def _tidy(self, ending=""):
        """Takes away what is left of the attempts. A scanner can have it in use, then it is tried again."""
        for path in [one for one in self._rest if one.endswith(ending)]:
            try:
                os.remove(path)
            except FileNotFoundError:
                pass
            except OSError:
                continue
            self._rest.remove(path)

    @staticmethod
    def _make(path, text):
        """Makes a file that is not there yet. False: there is one, or the disk does not take it. Half a file is taken away again, but not the stop of another process, which
        can stand under this name by then."""
        made = False
        try:
            with open(path, "x", encoding="utf-8") as f:
                made = True
                f.write(text)
            return True
        except OSError:
            try:
                if made:
                    with open(path, encoding="utf-8") as f:
                        json.load(f)
            except ValueError:
                try:
                    os.remove(path)
                except OSError:
                    pass
            except OSError:
                pass
            return False

    @staticmethod
    def _created(pid):
        try:
            import psutil
            return round(psutil.Process(pid).create_time(), 2)
        except Exception:  # noqa: BLE001
            return None

    def _look(self, watcher=False):
        """What the file says now. Kept by the workbench: until it is deleted. Otherwise as long as its writer lives."""
        if not watcher:      # what is sent looks for itself, and at more than this file (_ready)
            self._looked = time.monotonic()
        # All this before the file: what was filed by now is in it, or has been allowed since.
        began, stood, stops, filed = self.stops, self._filed, self.board.stops, self.board.filed(self.folder)
        row = self._note_row()
        there = row is not None or os.path.isdir(os.path.dirname(self._path("")))      # asked before the lock: letting go needs it, and the disk may hang
        with self._lock:
            if row is UNREAD:      # a stop, and nobody can see which. Who was stopped before keeps what he knows, and goes on writing it down
                if not self._stopped:
                    self.let_go("key")
                    self._filed = self._guessed = True
            elif row is not None:
                why = "person" if row.get("why") == "person" else "key"
                if self._guessed:
                    self._stopped, self._guessed = why, False
                if why == "key":      # the last press is known, and covered by this file: the board does not bring it a second time
                    self._seen = stops
                    if stops and filed != stops:
                        self.board.file(self.folder, stops)
                self.let_go(why)
                self._filed = self._filed or self._stopped == why
            elif self._stopped and self.stops == began and (stood or self._press is not None and filed == self._press):
                if there:      # a directory that cannot be reached allows nothing
                    self._stopped, self._filed, self._guessed = None, False, False

    def _follow(self):
        """A press that another process has taken. A process that was idle learns of it only now, perhaps long after the person has
        allowed everything again. A call that was already waiting at the press is stopped all the same."""
        board, now = self.board, self.board.stops
        if now == self._seen:
            return
        first, self._seen = self._seen is None, now
        call, at = _CALL.get(), board.stopped_at
        if not now:
            return
        # A call was under way at the press, or a key was held down. The thread that hears the key knows that without the file: it has to let go, whatever the disk does.
        if not (call["at"] <= at if call else self._acting and self._acting_at <= at or self._held and self.at <= at):
            if board.filed(self.folder) == now:              # it stood in our file: the file tells the rest
                if not os.path.exists(self._path("hands-stopped.json")):
                    return
            # It is not in our file. A young press counts. An old one counts as long as its taker may still write it; from another
            # directory nobody writes it here, so it counts for whoever was there at the time.
            elif ticks() - at > FRESH_S and (not self._taker_lives() if board.folder == self.folder else first):
                return
        self._press_elsewhere(now)

    def check(self):
        if self._stopped:
            raise Stopped(self._stopped)

    # ── The last word before anything is changed ──────────────────────────────────────────────────────────────────────
    def wanted(self):
        """Raises when the person has stopped Ruyi since this call began, also when they have allowed it again meanwhile, and when nobody waits for
        this any more: a window that did not answer in time wakes up, and a worker that was given up goes on where it was."""
        self.check()
        if self.stops != self._began():
            raise Stopped("key")
        if _TERM.get() and any(term.over or time.monotonic() >= term.deadline for term in _TERM.get().chain()):
            raise Late

    def act(self, look=False):
        """Right before each change. After give_up() has returned, nothing gets past this place. `look`: at the file as well. Keys and the mouse have done so
        already; for a control that is pressed through the accessibility interface the last look may be a tenth of a second old, on a busy computer much more."""
        if look:
            self._look()
        with self._lock:
            self.wanted()
            for term in _TERM.get().chain() if _TERM.get() else ():
                term.begun = True

    @staticmethod
    def within(term, work, *args, **more):
        """Does it, and what it starts, within this term."""
        _TERM.set(term)
        return work(*args, **more)

    @contextmanager
    def part(self):
        """A step of a row, as a term of its own: `begun` tells whether it has done anything, and nothing of it goes on once the next one has begun."""
        term = Term()
        token = _TERM.set(term)
        try:
            yield term
        finally:
            self.give_up(term)
            _TERM.reset(token)

    def _hold(self, name, release):
        self._held[name] = release
        if not self._watcher and not self._minded:
            self._minded = True
            threading.Thread(target=self._mind, name="ruyi-held", daemon=True).start()
        for term in _TERM.get().chain() if _TERM.get() else ():
            if term.deadline != float("inf"):
                term.down[name] = release

    def _mind(self):
        """With the stop key switched off no thread looks at the file while a key stays down between two calls."""
        try:
            while self._held and not self._watcher and not self._stopped:
                time.sleep(0.1)
                self._look(True)
        finally:
            self._minded = False

    def give_up(self, term):
        """Release only this worker's presses, including when another call holds the same key again."""
        with self._lock:
            term.over = True
            if term.down:
                self._release({name for name, how in self._held.items() if term.down.get(name) is not how})

    # ── The time in which Ruyi has its hands on the desktop ───────────────────────────────────────────────────────────
    def begin(self):
        """Returns when the stop key works, or when it is known that it cannot."""
        self._last = time.monotonic()
        if self._watcher and self._taken.is_set() or self._last < self._broken:
            return
        with self._starting:
            if not self._watcher:
                chosen = self.settings()
                if chosen["key"] == "off" and not chosen["pause"] and not self._together():
                    return
                self._taken.clear()
                self._watcher = threading.Thread(target=self._watch, args=(chosen,), name="ruyi-hands", daemon=True)
                self._watcher.start()
        self._taken.wait(0.5)

    def _untold(self):
        """The stop key was pressed here, and the other processes may not know of it: we share no memory with them, and the file does not say so yet."""
        return self._stopped == "key" and not self.board.shared and not self._filed and time.monotonic() - self._since > TELL_S

    def _over(self):
        now = time.monotonic()
        if self._stopped:
            return now - max(self._since, self._telling) > TOLD_S["person" if self._guessed else self._stopped] and not self._untold()
        handed = self._together() and self.share.desktop and self.sent > self._period
        return not self._busy and not self._held and not self._stuck and now - self._last > (HANDED_S if handed else AFTER_S)

    def _watch(self, chosen):
        lang = chosen["lang"] if chosen["lang"] in _TEXT else "zh" if self.windows.speaks_chinese() else "en"
        self._chosen, self._pause, self._words, self._shown, retry = chosen["key"], chosen["pause"], _TEXT[lang], None, 0.0
        self._period, self._half, self._talk = self.sent, None, chosen["talk"]
        self.windows.talk = self._talk
        try:
            while True:
                if self._stopped == "key" and not self._guessed and self._taken.is_set():      # no key is held while Ruyi does nothing
                    self._taken.clear()
                    self._give_key_back()
                    retry = 0.0
                elif self._borrowed and not self.board.held_by_another(self._me, self._key):
                    self._give_key_back()
                    retry = 0.0
                if not self._stopped and not self._key and time.monotonic() >= retry:
                    self._take_key()
                    retry = time.monotonic() + 1
                    self._taken.set()
                self.born  # noqa: B018 — looked up now, so that a press does not wait for it
                self._show()
                self._release_stuck()
                self.windows.watch_input(not self._stopped and (self._acting > 0 and (self._pause or self._together()) or self._together() and (self._all_ears() or self.share.shares()) or self._listens()))
                if self._key and not self._borrowed:
                    self.board.hold(self._me, self._key)
                for message in self.windows.messages(TICK_MS):
                    if message == "hotkey" and self._key:
                        self._pressed()
                    elif message != "hotkey":
                        self._moved(message)
                self._half_pressed()
                self._follow()
                # A stop that the workbench has written, also while an editor is waited for, when nothing is sent, and while a key stays down between two calls. On a thread
                # of its own: a disk can hang, and this one has to hear the key and to let go.
                if (self._acting > 0 or self._held) and not self._looker:
                    self._looker = threading.Thread(target=self._look_on, name="ruyi-hands-look", daemon=True)
                    self._looker.start()
                if self._over() and self._end():
                    return
        except Exception as e:  # noqa: BLE001 — without this thread there is no stop key; an event some seconds later tries again
            print(f"[Ruyi Computer Control] the stop key does not work: {type(e).__name__}: {e}", file=sys.stderr)
            with self._starting:
                self._broken = time.monotonic() + 10
                self._leave()
                self._taken.set()      # whoever waits for the key goes on

    def _look_on(self):
        try:
            while self._watcher and (self._acting > 0 or self._held):
                self._look(True)
                time.sleep(0.1)
        finally:
            self._looker = None

    def _end(self):
        """begin() may put the hands on again at this very moment: it notes the time first and then looks at _taken."""
        with self._starting:
            self._taken.clear()
            if not self._over():
                self._taken.set()
                return False
            self._leave()
            return True

    def _leave(self):
        self._taken.clear()
        self._give_key_back()
        self.windows.watch_input(False)
        self.windows.hide()
        self._watcher = None

    def _take_key(self):
        for name in () if self._chosen == "off" else (self._chosen, *(k for k in (DEFAULT_KEY, SECOND_KEY) if k != self._chosen)):
            _, mods, vk, more = KEYS[name]
            if self.windows.register(1, mods, vk):
                for number, extra in enumerate(more, 2):
                    self.windows.register(number, mods | extra, vk)
                self._key = name
            elif self.board.held_by_another(self._me, name):
                self._key, self._borrowed = name, True
            if self._key:
                break
        self._note = None if self._chosen in (self._key, "off") else {
            "key": KEYS[self._key][0] if self._key else None, "instead_of": KEYS[self._chosen][0]}

    def _give_key_back(self):
        if self._key and not self._borrowed:
            for number in range(1, 5):
                self.windows.unregister(number)
            self.board.hold(self._me, None)
        self._key, self._borrowed = None, False

    def _show(self):
        """A small label at the edge of the screen, for as long as the key works: who uses the mouse, and what stops it."""
        if self._stopped:
            telling = self._untold()
            self._telling = time.monotonic() if telling else self._telling
            text = self._words["telling" if telling else self._stopped]
        elif self._key:
            text = self._words["beside" if self._together() and self.sent == self._period else "on"].format(key=KEYS[self._key][0])
        else:
            text = self._words["plain" if self._chosen == "off" else "nokey"]
        if self.share is not None and self.share.presenting:
            text = ""      # others may see the screen
        if text != self._shown:
            self._shown = text
            if text:
                self.windows.show(text)
            else:
                self.windows.hide()

    # ── The person takes over ─────────────────────────────────────────────────────────────────────────────────────────
    def _moved(self, weight):
        """Something moved or was pressed without Ruyi's signature. It counts only after the running tool has sent something."""
        now, idle = time.monotonic(), not self._acting or self.sent == self._acting_from
        if self._together():
            if weight == TALK:
                self._half = None
            if weight < 0 or self._stopped or weight >= BUTTON and self.share.talking(weight):
                return
            if idle and (weight < BUTTON or not self._all_ears()):
                if weight in (BUTTON, KEY):
                    self.share.felt(weight)
                self._moves = []
                return
            if self.sent == self._period:
                return
            if weight == MODIFIER:
                self._half = self._half or now
                return
            idle = False
        elif not self._pause or self._stopped or weight < 0:
            if idle and weight in (BUTTON, KEY) and not self._stopped and self._listens() and not self.share.talking(weight):
                self.share.felt(weight)
            idle = True
        if idle:
            self._moves = []
            return
        self._moves = [row for row in self._moves if now - row[0] < MOVED_S] + [(now, weight)]
        if sum(row[1] for row in self._moves) >= MOVED:
            self._moves = []
            self._took_over()

    def _all_ears(self):
        """Between two steps a key or a button counts when the whole desktop was handed over, or Ruyi holds something down. With a single window the
        person works on in the others meanwhile; what they do in that one, sharing.py sees."""
        return self.sent > self._period and bool(self.share.desktop or self._held)

    def _half_pressed(self):
        """Ctrl, Alt, Shift or the Windows key went down alone. With another key it has counted already, and as a part of the talk key it does not."""
        if self._half is None or self._stopped:
            self._half = None
        elif time.monotonic() - self._half > HALF_S:
            self._half = None
            if any(self.windows.is_down(vk) and not any(("key", one) in self._held for one in keys) for keys in _MOD_KEYS.values() for vk in keys):
                self._took_over()

    def _find_held(self):
        """Before the first event of a tool: the person holds a key or a button. Raw Input reports only what changes."""
        if (self._pause or self._together()) and self._acting and self.sent == self._acting_from and not self._held and self.windows.anything_down(self._talk):
            self._took_over()
            self.check()

    # ── Sending ───────────────────────────────────────────────────────────────────────────────────────────────────────
    def _ready(self, whose=None):
        """`whose`: asks sharing.py whether the person has handed over what this event goes to, and raises NotYours."""
        if time.monotonic() - self._looked > 0.1:
            self._look()
            if self.share is not None:
                self.share.refresh()      # also in the middle of a long text: the person may have begun to present
        self._follow()      # after the look, which may allow an old stop: what was already waiting at the last press is dropped
        self.wanted()
        if whose:
            try:
                whose()
            except (NotYours, Exception):
                with self._lock:
                    self._release()      # Ctrl does not stay down when the letter after it was not allowed any more
                raise
        self._release_stuck()
        if self._stuck:
            raise NotSent("a key or button that Ruyi held down cannot be released: Windows does not take it, so nothing more was sent")
        self.begin()
        self._find_held()

    def key(self, vk, scan, flags):
        vk &= 0xFF
        up, name = flags & KEYUP, ("key", vk) if vk else ("key", 0, scan)
        self._ready(None if up else self._asks(lambda: self.share.keys(vk)))
        if not up:
            self._not_the_stop_key(vk)
            self._wait_for_fingers()
            check = self._look_where(vk)
        with self._lock:
            if not up and check:
                self._look_where(vk, check)
            self.act()
            if self.windows.key(vk, scan, flags) is False:
                if up and name in self._held:
                    self._stuck[name] = self._held.pop(name)
                self._release((getattr(self._aim, "now", None) or (None, self._held))[1])      # Ctrl does not stay down when the letter after it was not taken
                raise NotSent("Windows did not take the key, so nothing more was sent (the screen may be locked, or another program blocks input)")
            self.sent, self.at = self.sent + 1, ticks()
            if up:
                self._held.pop(name, None)
            else:
                self._hold(name, (vk, scan, flags | KEYUP))

    def mouse(self, flags, dx, dy, data):
        self._ready(self._asks(lambda: self.share.button()) if flags & (0x1800 | sum(down for down, _ in _BUTTONS)) else None)      # a button goes down, or the wheel turns
        if flags & ~0xC001:   # more than a move
            self._wait_for_fingers()
        pressed = getattr(self._aim, "click", None)
        if pressed and any(flags & down for down, _ in _BUTTONS):
            pressed()
        with self._lock:
            self.act()
            if self.windows.mouse(flags, dx, dy, data) is False:
                for down, up in _BUTTONS:
                    if flags & up and ("button", down) in self._held:
                        self._stuck[("button", down)] = self._held.pop(("button", down))
                raise NotSent("Windows did not take the mouse event, so nothing more was sent (the screen may be locked, or another program blocks input)")
            self.sent, self.at = self.sent + 1, ticks()
            for down, up in _BUTTONS:
                if flags & up:
                    self._held.pop(("button", down), None)
                elif flags & down:
                    self._hold(("button", down), (up, 0, 0, data if down == 0x80 else 0))

    def move(self, x, y):
        self._ready(self._asks(lambda: self.share.pointer()))
        with self._lock:
            self.wanted()
            self.sent, self.at = self.sent + 1, ticks()
            return self.windows.move(x, y)

    def _not_the_stop_key(self, vk):
        if self._key and vk == KEYS[self._key][2] and _modifiers(self._held, KEYS[self._key][1]):
            with self._lock:
                self._release()
            raise ValueError(f"{KEYS[self._key][0]} is the key with which the person stops Ruyi; Ruyi does not press it")

    @contextmanager
    def aimed(self, look):
        """While this lasts, this thread calls `look` right before each key that goes down. It raises when the key would arrive in another window
        than the one it is meant for (front.py); what was pressed since then is released, and nothing more is sent."""
        before, self._aim.now = getattr(self._aim, "now", None), (look, self.holds())
        try:
            yield
        finally:
            self._aim.now = before

    @contextmanager
    def on_press(self, look):
        """The same for the mouse: `look` is called right before a button goes down, also after the wait for the person's fingers."""
        self._aim.click = look
        try:
            yield
        finally:
            self._aim.click = None

    def _look_where(self, vk, check=None):
        look, held = getattr(self._aim, "now", None) or (None, None)
        try:
            if check:
                check()
            elif look:
                return look(vk)
        except Exception:
            with self._lock:
                self.wanted()      # given up meanwhile: then it holds nothing any more, and what is down belongs to somebody else
                self._release(held)
            raise

    def _wait_for_fingers(self):
        """The person reaches for the stop key: Ctrl and Alt go down first. A letter sent now would arrive as Ctrl+letter and
        could close a tab. So keys and clicks wait a moment. If the modifiers stay down, it goes on as it always did."""
        mods, end = KEYS[self._key][1] if self._key else 0, None
        while any(mods & mod and not _modifiers(self._held, mod) and self.windows.is_down(_MOD_KEYS[mod][0]) for mod in (MOD_CONTROL, MOD_ALT)):
            self.check()
            if self._tolerated:
                return
            end = end or time.monotonic() + FINGERS_S
            if time.monotonic() > end:
                self._tolerated = True
                return
            time.sleep(0.005)
        self._tolerated = False

    # ── Waiting ───────────────────────────────────────────────────────────────────────────────────────────────────────
    def _began(self):
        call = _CALL.get()
        return self.stops if call is None else call["stops"]

    def _hear(self):
        """Whoever waits looks for a stop that the workbench has written, when the watching thread does not run because the stop key is off."""
        if self._watcher is None and self._acting > 0 and time.monotonic() - self._heard > 0.1:
            self._heard = time.monotonic()
            self._look(True)

    def sleep(self, seconds):
        """time.sleep that ends with Stopped when the person stops Ruyi."""
        began, end = self._began(), time.perf_counter() + seconds
        while True:
            if self.stops != began:
                raise Stopped(self._stopped or "key")
            self._hear()
            left = end - time.perf_counter()
            if left <= 0:
                return
            time.sleep(min(left, SLICE_S))

    async def asleep(self, seconds):
        """The same for tools that let others run meanwhile."""
        began, end = self._began(), time.perf_counter() + seconds
        while True:
            if self.stops != began:
                raise Stopped(self._stopped or "key")
            self._hear()
            left = end - time.perf_counter()
            if left <= 0:
                return
            await asyncio.sleep(min(left, SLICE_S))

    @contextmanager
    def restoring(self):
        """Something of the person's is changed for a moment (the clipboard). A stop is reported when it is back."""
        with self._lock:
            self._restores += 1
            self._restored.clear()
            self.board.change(self._me, True)
        try:
            yield
        finally:
            with self._lock:
                self._restores -= 1
                if not self._restores:
                    self._restored.set()
                    self.board.change(self._me, False)

    def renew(self):
        """The change lasts longer than the others believe in it (CHANGED_S): long typing."""
        with self._lock:
            if self._restores:
                self.board.change(self._me, True)

    # ── Around every tool call (server.tool) ──────────────────────────────────────────────────────────────────────────
    @contextmanager
    def call(self, name):
        """The steps of a batch belong to the call of the batch: a stop during the batch counts for all of them."""
        if name not in ACTS and name not in _LASTING:
            yield None
            return
        call = _CALL.get() or {"stops": self.stops, "at": ticks(), "sent": self.sent}
        token, term = _CALL.set(call), Term()
        within = _TERM.set(term)
        lasting = 0 if name == "launch_application" else 1      # it may wait for a console program for minutes
        self._busy += lasting
        acting = name in ACTS - _APART or name in ("batch_actions", "macro_run")
        if acting and not self._acting:
            self._acting_from, self._acting_at = self.sent, ticks()
        self._acting += acting
        try:
            if name in ACTS:
                self._look()
                self._follow()
                self.check()
                if name in _HANDS_FIRST:
                    self.begin()
            yield call
        finally:
            self._busy -= lasting
            self._acting -= acting
            term.over = True      # what it has started and not waited for changes nothing any more
            _TERM.reset(within)
            _CALL.reset(token)

    def tell(self, out, call):
        """What the answer of a finished tool has to say besides: that the person stopped it, and that another key works."""
        if call is not None and self.stops != call["stops"]:
            out.update(self.answer(Stopped(self._stopped or "key")))
        if call is not None and self._note:
            out["stop_key"], self._note = self._note, None
        return out

    @staticmethod
    def answer(stopped=None):
        if isinstance(stopped, NotYours):
            return {"ok": False, **stopped.said, **stopped.more}
        why = stopped.why if stopped else "key"
        return {"ok": False, "stopped_by_person": True, **({"person_took_over": True} if why == "person" else {}), "error": _ANSWER[why],
                **(stopped.more if stopped else {})}

    def close(self):
        with self._lock:
            self._release()
        self._release_stuck()


HANDS = Hands()


class _User32:
    """user32 as pyautogui and uiautomation call it. What sends input goes to the hands, the rest to Windows."""

    def __init__(self, real, hands):
        self._real, self._hands = real, hands

    def __getattr__(self, name):
        return getattr(self._real, name)

    def keybd_event(self, vk, scan, flags, extra=0):
        self._hands.key(_plain(vk), _plain(scan), _plain(flags))

    def mouse_event(self, flags, dx, dy, data, extra=0):
        self._hands.mouse(_plain(flags), _plain(dx), _plain(dy), _plain(data))

    def SetCursorPos(self, x, y):  # noqa: N802 — the name of the Windows function
        return self._hands.move(_plain(x), _plain(y))

    def SendInput(self, count, inputs, size):  # noqa: N802
        from ai_computer_control.utils.hands_win import events_of
        for kind, fields in events_of(count, inputs):
            (self._hands.key if kind == "key" else self._hands.mouse)(*fields)
        return _plain(count)


def _plain(value):
    return int(getattr(value, "value", value) or 0)


class _Over:
    """`real` with a few attributes of its own."""

    def __init__(self, real, **own):
        self.__dict__.update(own, _real=real)

    def __getattr__(self, name):
        return getattr(self._real, name)


def adopt(*modules, hands=HANDS):
    """Let these modules send and sleep through the hands. Undone by giving them back the real ctypes and time."""
    for module in modules:
        if module is None or isinstance(getattr(module, "ctypes", None) or getattr(module, "time", None), _Over):
            continue
        real = getattr(module, "ctypes", None)
        if real is not None and hasattr(real, "windll"):
            module.ctypes = _Over(real, windll=_Over(real.windll, user32=_User32(real.windll.user32, hands)))
        if hasattr(module, "time"):
            module.time = _Over(module.time, sleep=hands.sleep)


def adopt_pyautogui(pyautogui):
    """pyautogui moves, clicks and types in its Windows module and sleeps in its main module."""
    adopt(getattr(pyautogui, "_pyautogui_win", None), pyautogui)
    return pyautogui
