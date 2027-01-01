"""An invented computer that a person and Ruyi share: windows with places, the person's mouse and keyboard, and what the workbench writes when the
person hands something over. It takes the place of sharing.WINDOWS; the keys and the mouse are those of stop_key_fakes.py. Not a test itself."""

import json
import os
import time

import front_fakes
from ai_computer_control.utils import sharing
from ai_computer_control.utils.hands import BUTTON, ticks
from ai_computer_control.utils.sharing import SHARE
from stop_key_fakes import HANDS, FakeWindows, fresh

sharing.LOCK_S = 0      # what a program does with the mouse changes from one line of a test to the next


class Desk(front_fakes.Desk):
    """Also sharing.Windows: the front window lies on top, the others below it in the order in which they were in front."""

    def __init__(self):
        self.over, self.box, self.vanished, self.caret, self.shown, self.brought = [], None, False, False, [], []
        super().__init__()
        self.ruyi = self.add("如意工作台", "msedge.exe", 30, cls="Chrome_WidgetWin_1", rect=(1500, 0, 400, 900))
        self.sheet = self.add("Book1 - Excel", "EXCEL.EXE", 40, rect=(900, 0, 500, 800))
        self.rows[self.word]["rect"], self.rows[self.mail]["rect"] = (0, 0, 800, 800), (0, 900, 800, 400)
        self.bar = self.add("", "explorer.exe", 50, cls="Shell_TrayWnd", rect=(0, 1392, 2560, 48))
        self.touched, self.down = float("-inf"), set()
        self.small_ones, self.large_ones, self.put_there = set(), set(), []
        self.at = self.word

    def add(self, *args, rect=(0, 0, 0, 0), **kwargs):
        handle = super().add(*args, **kwargs)
        self.rows[handle]["rect"] = rect
        self.over.append(handle)
        return handle

    # ── front.Windows ──
    @property
    def at(self):
        return self._at

    @at.setter
    def at(self, handle):
        self._at = handle
        if handle in self.over:
            self.over = [handle, *(one for one in self.over if one != handle)]

    def under(self, x, y):
        for handle in self.over:
            left, top, width, height = self.rows[handle]["rect"]
            if left <= x < left + width and top <= y < top + height and self.exists(handle) and handle not in self.small_ones:
                return handle
        return 0

    # ── sharing.Windows ──
    def last_input(self):
        return max(self.touched, HANDS.at)

    def pointer(self):
        return HANDS.windows.at

    def cage(self):
        return self.box or (-99999, -99999, 99999, 99999)

    def hidden(self):
        return self.vanished

    def pressed(self, *keys):
        """Like Windows: what was pressed is told once."""
        found = self.down & set(keys)
        self.down -= found
        return bool(found)

    def writes(self):
        return self.caret

    def rect(self, handle):
        return self.rows[handle]["rect"]

    def tops(self):
        return [handle for handle in self.rows if self.exists(handle)]

    def put(self, handle, x, y, width, height):
        self.put_there.append(handle)
        self.rows[handle]["rect"] = (x, y, width, height)

    def large(self, handle):
        return handle in self.large_ones

    def away(self, handle):
        return bool(self.rows[handle].get("away"))

    def small(self, handle):
        return handle in self.small_ones

    def make_small(self, handle):
        self.small_ones.add(handle)

    def bring(self, handle):
        SHARE.fetching(handle)      # as tools/window.py does it
        self.at = handle
        self.brought.append(handle)
        return True

    # ── the person ──
    def types(self, ago=0.0):
        """A key of the person in the window in front, or a click where the pointer is."""
        self.touched = ticks() - ago
        return self

    def goes(self, handle):
        """The person clicks on this window."""
        left, top, width, height = self.rows[handle]["rect"]
        HANDS.windows.at = left + width // 2, top + height // 2
        self.at, self.touched = handle, ticks()
        self.down.add(1)
        return self

    def clicks(self, handle):
        """The same as the ear of the stop key hears it (hands_win.py), between two steps of Ruyi."""
        self.goes(handle)
        HANDS._moved(BUTTON)
        return self

    def switches(self, handle):
        """The person goes to this window with Alt+Tab."""
        self.at, self.touched = handle, ticks()
        self.down |= {0x12, 0x09}
        return self


def together(on=True, fake=None, home=None, **settings):
    """The hands as in a new process, on a computer that is shared. The thread that glances does not run: the tests say when it is looked."""
    fake = fresh(fake or FakeWindows(), home, sharing=on, **settings)
    desk = front_fakes.plug(Desk())
    HANDS._created = lambda pid: 1000.0 + pid
    SHARE.__init__(desk)
    SHARE._thread = True
    fake.at = 100, 100      # over the Word window
    return fake, desk


def window(desk, handle, **more):
    row = desk.rows[handle]
    return {"handle": handle, "pid": row["pid"], "born": 1000.0 + row["pid"], "title": row["title"], "at": time.time() - 60, **more}


def give(desktop=False, windows=(), **more):
    """What the workbench writes when the person hands something over. Each call replaces all that was said before."""
    row = {"desktop": desktop if isinstance(desktop, dict) else {"at": time.time() - 60} if desktop else None, "windows": list(windows), **more}
    path = os.path.join(HANDS._home, "hands-given.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(row, f)
    os.replace(path + ".tmp", path)


def choose(**settings):
    """The person changes the settings while the component runs."""
    path = os.path.join(HANDS._home, "hands.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(settings, f)
    os.replace(path + ".tmp", path)


def go_on():
    """The person lets Ruyi go on after a stop: the workbench takes the file away."""
    until, path = time.time() + 2, os.path.join(HANDS._home, "hands-stopped.json")
    while not os.path.exists(path) and time.time() < until:
        time.sleep(0.01)
    time.sleep(0.05)
    os.remove(path)


def program(desk_of=Desk, **how):
    """program_fakes.Program on this computer. The person works in the mail, the program has the Word window."""
    from program_fakes import Program
    plain, front_fakes.Desk = front_fakes.Desk, desk_of
    try:
        pc = Program(**how)
    finally:
        front_fakes.Desk = plain
    SHARE._windows = pc.desk
    return pc


class Gui:
    """win32gui for tools/window.py: it notes what would have been done to a window."""
    CHANGES = ("MoveWindow", "SetWindowPos", "ShowWindow", "PostMessage", "SetForegroundWindow", "BringWindowToTop")

    def __init__(self, desk):
        self.desk, self.done = desk, []

    def __getattr__(self, name):
        desk = self.desk
        if name in self.CHANGES:
            return lambda handle, *more: self.done.append((name, handle, *more))
        return {"GetWindowRect": lambda h: (desk.rect(h)[0], desk.rect(h)[1], desk.rect(h)[0] + desk.rect(h)[2], desk.rect(h)[1] + desk.rect(h)[3]),
                "GetWindowText": lambda h: desk.title(h), "GetClassName": lambda h: desk.class_name(h), "GetForegroundWindow": lambda: desk.at,
                "IsWindowVisible": lambda h: True, "IsWindow": lambda h: desk.exists(h), "IsIconic": lambda h: False, "GetWindowPlacement": lambda h: (0, 1),
                "FindWindow": lambda c, t: next((h for h in desk.rows if desk.title(h) == t), 0),
                "EnumWindows": lambda each, extra: [each(h, extra) for h in list(desk.rows)]}.get(name, lambda *a: 0)
