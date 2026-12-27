"""An invented program with a window of controls, which answers when it likes. It takes the place of the accessibility interface and of what
Windows says about its windows, so no window is opened and nothing on the desktop is read. Not a test itself."""

import threading
import time
import types

import front_fakes
from ai_computer_control.tools import uia

try:
    from ai_computer_control.utils import changes, uia_rows
except ImportError:      # so that the tests can be run against the state before these were there
    changes = uia_rows = None

BOX = types.SimpleNamespace(left=0, top=0, right=10, bottom=10)


class Control:
    """As the library uiautomation shows one."""
    ClassName, IsOffscreen, BoundingRectangle = "", False, BOX

    def __init__(self, program, kind, name="", ident="", value="", ticked=None, press=None, children=()):
        self.program, self.kind, self.ControlTypeName, self.AutomationId = program, kind, kind + "Control", ident
        self.name, self.value, self.ticked, self.press, self.kids = name, value, ticked, press, list(children)
        self.enabled, self.pressed, self.waits = True, 0, []
        program.handles += 1
        self.handle = program.handles
        self.NativeWindowHandle = 0 if program.drawn else self.handle

    Name = property(lambda self: self.now() and self.name)
    IsEnabled = property(lambda self: self.now() and self.enabled)
    Element = property(lambda self: self)

    def now(self):
        self.program.catch_up()
        return True

    def state(self):
        self.program.looks += 1
        if self not in self.program.all():
            raise OSError("gone")
        return self.name, self.value, self.ticked, self.enabled

    def GetChildren(self):  # noqa: N802
        self.now()
        return list(self.kids)

    def _act(self, how, waitTime):  # noqa: N803
        self.pressed += 1
        self.waits.append(waitTime)
        if how:
            how()
        time.sleep(waitTime)      # as the library does

    def _pattern(self, **parts):
        return types.SimpleNamespace(**parts)

    def GetInvokePattern(self):  # noqa: N802
        return self._pattern(Invoke=lambda waitTime=0.5: self._act(self.press, waitTime)) if self.kind == "Button" else None

    def GetTogglePattern(self):  # noqa: N802
        control = self

        class Toggle:
            ToggleState = property(lambda _: (control.now(), control.ticked)[1])

            def Toggle(_, waitTime=0.5):  # noqa: N802,N803,N805
                control._act(control.press, waitTime)
        return Toggle() if self.ticked is not None else None

    def GetValuePattern(self):  # noqa: N802
        control = self

        class Value:
            Value = property(lambda _: (control.now(), control.value)[1])

            def SetValue(_, text, waitTime=0.5):  # noqa: N802,N803,N805
                control._act(lambda: control.program.later(0, lambda: setattr(control, "value", text)), waitTime)
        if self.kind != "Edit":
            raise RuntimeError("none")
        return Value()

    def SetFocus(self):  # noqa: N802
        return True


class Program:
    """`delay`: seconds until it answers. `drawn`: it draws its controls itself and reports nothing, like WPF; otherwise each is a window."""

    def __init__(self, delay=0.0, drawn=False):
        self.delay, self.drawn, self.handles, self.looks, self.plan, self.lock = delay, drawn, 1000, 0, [], threading.RLock()
        self.desk = front_fakes.plug()
        self.window, self.pid, self.others, self.walks = self.desk.word, 10, {}, 0
        self.desk.at = self.desk.mail      # the person works in another window
        self.status = Control(self, "Text", "not saved", "301")
        self.field = Control(self, "Edit", "Name", "201")
        self.save = Control(self, "Button", "Save", press=lambda: self.later(self.delay, self.saved))
        self.idle = Control(self, "Button", "Idle")
        self.agree = Control(self, "CheckBox", "I agree", "204", ticked=0, press=lambda: self.later(self.delay, self.tick))
        self.root = Control(self, "Window", "Document1 - Word", children=[self.field, self.save, self.idle, self.agree, self.status])
        self.root.NativeWindowHandle = self.root.handle = self.window
        self.count = 0

    def saved(self):
        self.count += 1
        self.status.name = f"saved {self.count}"

    def tick(self):
        self.agree.ticked = 1 - self.agree.ticked

    def later(self, seconds, what):
        with self.lock:
            self.plan.append((time.perf_counter() + seconds, what))

    def catch_up(self):
        with self.lock:
            due = [row for row in self.plan if row[0] <= time.perf_counter()]
            self.plan = [row for row in self.plan if row not in due]
            for _, what in sorted(due, key=lambda row: row[0]):
                what()

    def all(self, start=None):
        self.catch_up()
        found = [start or self.root]
        for kid in found[0].kids:
            found += self.all(kid)
        return found

    # what Windows says (changes.Windows)
    def frames(self, window):
        self.catch_up()
        if window != self.window or not self.desk.exists(window):
            return {}
        return {c.handle: (True, c.enabled, c.name) for c in ([self.root] if self.drawn else self.all())}

    def tops(self, window, pid):
        self.catch_up()
        return [handle for handle in (self.window, *self.others) if self.desk.exists(handle)]

    def ears(self, pid):
        return types.SimpleNamespace(__enter__=lambda: self.deaf, __exit__=lambda *_: None, wait=self.deaf.wait)

    class deaf:      # noqa: N801 — reports nothing
        @staticmethod
        def wait(seconds):
            time.sleep(seconds)
            return []

        @staticmethod
        def __exit__(*_):
            pass

    def __enter__(self):
        self.old = uia._AVAILABLE, uia._root, changes and changes.WINDOWS, uia_rows and uia_rows.state
        uia._AVAILABLE, uia._root = True, lambda title: self.root
        if changes:
            changes.WINDOWS, uia_rows.state = self, lambda element: element.state()
        return self

    def __exit__(self, *_):
        uia._AVAILABLE, uia._root = self.old[:2]
        if changes:
            changes.WINDOWS, uia_rows.state = self.old[2:]
