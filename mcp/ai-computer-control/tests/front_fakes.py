"""Invented windows for the tests of the keyboard tools: they take the place of front.WINDOWS, so no test asks which window of the person is in
front, and none depends on it. Not a test itself."""

try:
    from ai_computer_control.utils import front
except ImportError:      # so that the tests can be run against the state before front.py was there
    front = None

CAPTION, POPUP, NO_KEYBOARD = 0x00CF0000, 0x80000000, 0x08000000      # the style of an ordinary window, and of a list or a menu; WS_EX_NOACTIVATE


class Desk:
    """Same methods as front.Windows. `at` is the window in front, 0 for none."""

    def __init__(self):
        self.rows, self.at, self.asked, self.keyboard = {}, 0, 0, 0      # keyboard: the control, when it is a window for Windows
        self.word = self.at = self.add("Document1 - Word", "WINWORD.EXE", 10, cls="OpusApp")
        self.mail = self.add("Inbox", "OUTLOOK.EXE", 20)

    def add(self, title, program="WINWORD.EXE", pid=10, owner=0, cls="Window", style=CAPTION, extra=0, enabled=True, inside=0, field=""):
        handle = 100 + len(self.rows)
        self.rows[handle] = {"title": title, "program": program, "pid": pid, "owner": owner, "cls": cls, "style": style, "extra": extra,
                             "enabled": enabled, "inside": inside, "field": field}
        return handle

    def gone(self, handle):
        self.rows[handle]["gone"] = True

    def front(self):
        self.asked += 1
        return self.at

    def exists(self, handle):
        return handle in self.rows and not self.rows[handle].get("gone")

    def enabled(self, handle):
        return self.exists(handle) and self.rows[handle]["enabled"]

    def around(self, handle):
        return handle

    def under(self, x, y):
        return self.at

    def owners(self, handle):
        found = []
        while self.rows[handle]["owner"]:
            handle = self.rows[handle]["owner"]
            found.append(handle)
        return found

    def root(self, handle):
        return [handle, *self.owners(handle)][-1]

    def field(self, handle):
        return self.rows[handle]["field"]

    def thread(self, handle):
        return self.rows[handle].get("thread", self.rows[handle]["pid"]) if handle in self.rows else 0

    def typed_into(self, handle, inside=False):
        return self.keyboard == handle

    def out_of_reach(self, handle):
        return bool(handle) and self.rows[handle].get("administrator", False)

    def process(self, handle):
        return (self.rows[handle]["inside"] or self.rows[handle]["pid"]) if self.exists(handle) else 0

    def program(self, pid):
        return next((r"C:\Program Files\X" + "\\" + r["program"] for r in self.rows.values() if pid in (r["pid"], r["inside"])), "")

    def styles(self, handle):
        return self.rows[handle]["style"], self.rows[handle]["extra"]

    def class_name(self, handle):
        return self.rows[handle]["cls"] if handle in self.rows else "Button"      # a control of an invented program

    def title(self, handle):
        return self.rows[handle]["title"]


def plug(desk=None):
    """From now on these are the windows. Returns them."""
    desk = desk or Desk()
    if front:
        front.WINDOWS = desk
    return desk
