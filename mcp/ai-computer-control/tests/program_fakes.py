"""An invented program with a window of controls, which answers when it likes. It takes the place of the accessibility interface and of what
Windows says about its windows, so no window is opened and nothing on the desktop is read. Not a test itself."""

import sys
import threading
import time
import types

import front_fakes
from ai_computer_control.tools import uia

try:
    from ai_computer_control.utils import changes, uia_rows
except ImportError:      # so that the tests can be run against the state before these were there
    changes = uia_rows = None

KINDS = list(uia_rows.KINDS.values()) if uia_rows else []
BOX = types.SimpleNamespace(left=0, top=0, right=10, bottom=10)


class Control:
    """As the library uiautomation shows one."""
    ClassName, IsOffscreen, BoundingRectangle = "", False, BOX

    def __init__(self, program, kind, name="", ident="", value="", ticked=None, press=None, children=(), painted=False):
        self.program, self.kind, self.ControlTypeName, self.AutomationId = program, kind, kind + "Control", ident
        self.name, self.value, self.ticked, self.press, self.kids = name, value, ticked, press, list(children)
        self.enabled, self.pressed, self.waits, self.secret, self.chosen, self.painted = True, 0, [], False, False, painted
        program.handles += 1
        self.handle = program.handles
        self.NativeWindowHandle = 0 if program.drawn or painted else self.handle

    Name = property(lambda self: self.now() and self.name)
    IsEnabled = property(lambda self: self.now() and self.enabled)
    Element = property(lambda self: self)

    def now(self):
        self.program.catch_up()
        return True

    # as the accessibility interface shows it: what was read stays as it was, like the cached properties there
    def BuildUpdatedCache(self, _):  # noqa: N802
        self.program.looks += 1
        if not any(self in self.program.all(top) for top in (self.program.root, *(one for handle, one in self.program.others.items() if isinstance(one, Control) and self.program.desk.exists(handle)))):
            error = OSError("gone")
            error.hresult = -2147220991
            raise error
        return Read(self)

    def GetPattern(self, number):  # noqa: N802
        if number == 10010 and self.kind in ("TabItem", "ListItem"):
            control = self
            return type("Select", (), {"IsSelected": property(lambda _: (control.now(), bool(control.chosen))[1]), "Select": lambda _, waitTime=0.5: control._act(control.press, waitTime)})()
        return {10000: self.GetInvokePattern, 10015: self.GetTogglePattern}.get(number, lambda: None)()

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
                control._act(lambda: control.program.later(0, lambda: control.program.write(control, text)), waitTime)
        if self.kind != "Edit":
            raise RuntimeError("none")
        return Value()

    def SetFocus(self):  # noqa: N802
        self.program.focus, self.program.desk.keyboard = self, self.NativeWindowHandle
        return True

    def SendKeys(self, text, interval=0.01, waitTime=0.5):  # noqa: N802,N803
        self.SetFocus()
        uia.auto.SendKeys(text, 0, 0)

    def GetParentControl(self):  # noqa: N802
        return next((one for one in [*self.program.all(), *(c for top in self.program.others.values() if isinstance(top, Control) for c in self.program.all(top))] if self in one.kids), None)

    def GetRuntimeId(self):  # noqa: N802
        return [42, self.handle]


class Read:
    """One control, or with `deep` all under it, as they are now."""

    def __init__(self, control, deep=False):
        self.control, self.kids = control, [Read(kid, True) for kid in control.kids] if deep else []
        self.properties = {30005: control.name, 30003: 50000 + KINDS.index(control.kind), 30011: control.AutomationId, 30020: control.NativeWindowHandle, 30010: control.enabled,
                           30022: False, 30019: control.secret, 30045: control.value, 30041: control.ticked is not None, 30086: control.ticked, 30000: tuple(control.GetRuntimeId() or ()), 30012: getattr(control, "ClassName", "")}

    def GetCachedPropertyValue(self, number):  # noqa: N802
        return self.properties[number]

    def BuildUpdatedCache(self, request):  # noqa: N802
        return self.control.BuildUpdatedCache(request)

    def GetCachedChildren(self):  # noqa: N802
        return types.SimpleNamespace(Length=len(self.kids), GetElement=self.kids.__getitem__)


class Ears:
    def __init__(self, program):
        self.program = program

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def wait(self, seconds):
        time.sleep(seconds)
        self.program.catch_up()
        rows, self.program.reports[:] = list(self.program.reports), []
        return rows


class Program:
    """`delay`: seconds until it answers. `drawn`: it draws its controls itself and reports nothing, like WPF; otherwise each is a window."""

    def __init__(self, delay=0.0, drawn=False):
        self.delay, self.drawn, self.handles, self.looks, self.plan, self.lock = delay, drawn, 1000, 0, [], threading.RLock()
        self.desk = front_fakes.plug()
        self.window, self.pid, self.others, self.walks, self.reading, self.reports = self.desk.word, 10, {}, 0, 0, []
        self.desk.at = self.desk.mail      # the person works in another window
        self.status = Control(self, "Text", "not saved", "301")
        self.field = Control(self, "Edit", "Name", "201")
        self.save = Control(self, "Button", "Save", press=lambda: self.later(self.delay, self.saved))
        self.idle = Control(self, "Button", "Idle")
        self.agree = Control(self, "CheckBox", "I agree", "204", ticked=0, press=lambda: self.later(self.delay, self.tick))
        self.root = Control(self, "Window", "Document1 - Word", children=[self.field, self.save, self.idle, self.agree, self.status])
        self.root.NativeWindowHandle = self.root.handle = self.window
        self.count, self.desk.around = 0, self.around
        self.hidden = False      # the window is out of sight
        self.focus, self.hit = None, "the last one"      # the control that has the keyboard, and the one that the program shows at any place (None: it does not say)

    def around(self, handle):
        """The window in which a control with a handle of its own stands."""
        return next((top for top, start in ((self.window, self.root), *self.others.items()) if isinstance(start, Control) and any(one.handle == handle for one in self.all(start))), handle)

    def at_point(self, x, y):
        return [one for one in self.all() if one.BoundingRectangle.right > x][-1] if self.hit == "the last one" else self.hit

    def saved(self):
        self.count += 1
        self.status.name = f"saved {self.count}"

    def tick(self):
        self.agree.ticked = 1 - self.agree.ticked
        self.report(0x800A, self.agree)

    def write(self, field, text):
        field.value = text
        self.report(0x800E, field)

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
        # The name of a field comes from the label beside it, and Windows itself knows none for it. What is only `painted` is no window for it.
        return {c.handle: (not self.hidden, c.enabled, "" if c.kind in ("Edit", "ComboBox") else c.name) for c in ([self.root] if self.drawn else self.all()) if not c.painted}

    def tops(self, window, pid):
        self.catch_up()
        return [handle for handle in (self.window, *self.others) if self.desk.exists(handle)]

    def ears(self, pid):
        self.reports.clear()
        return Ears(self)

    def report(self, event, control, child=0):
        """What Windows tells about a control that is a window, or about a part of it. A program that draws itself has nothing to tell."""
        if not self.drawn:
            self.reports.append((event, control.handle, child))

    def clock(self, name="{}", every=0.25, painted=False):
        """A clock in the window. `painted`: as a part of the status line, which is a window; the program reports for it."""
        text = lambda n: name.format(f"12:{n // 60:02}:{n % 60:02}")
        face, count, end = Control(self, "Text", text(0), painted=painted), [0], time.perf_counter() + 20

        def tick():
            count[0] += 1
            face.name = text(count[0])
            if painted:
                self.report(0x800C, self.status, 3)
            if time.perf_counter() < end:
                self.later(every, tick)
        self.root.kids.append(face)
        self.later(0.02, tick)
        return face

    # the accessibility interface (IUIAutomation)
    def ElementFromHandleBuildCache(self, handle, request):  # noqa: N802
        self.walks += 1
        time.sleep(self.reading)
        start = self.root if handle == self.window else self.others.get(handle) or next(c for c in self.all() if c.handle == handle)
        self.all()
        return Read(start, True)

    def __enter__(self):
        self.old = uia._AVAILABLE, uia._root, getattr(uia, "control_of", None), changes and changes.WINDOWS, uia_rows and uia_rows.client
        uia._AVAILABLE, uia._root, uia.control_of = True, lambda title: self.root, lambda element: element.control
        self.library = [(name, getattr(uia, name)) for name in ("at_point", "focused", "same") if hasattr(uia, name)]
        uia.at_point, uia.focused, uia.same = self.at_point, lambda: self.focus, lambda one, other: one is other
        if changes:
            changes.WINDOWS, uia_rows.client = self, lambda: types.SimpleNamespace(IUIAutomation=self)
            uia_rows._kept.clear()
            for module in (uia, sys.modules.get("ai_computer_control.tools.ui_step")):
                getattr(module, "_offers", {}).clear()
        return self

    def __exit__(self, *_):
        uia._AVAILABLE, uia._root, uia.control_of = self.old[:3]
        for name, what in self.library:
            setattr(uia, name, what)
        if changes:
            changes.WINDOWS, uia_rows.client = self.old[3:]
