"""The controls of a window, read with the accessibility interface: one alone in a millisecond, all of them in one go, and kept for a while.

Reading all controls takes a quarter of a second for a hundred of them and more than one second for five hundred, whatever is asked about each:
walking through them is what takes the time. Looking once more at a control that is already known takes less than a millisecond, but in a plain
program with hundreds of controls forty times as long as soon as a button has been pressed. So nobody is asked who need not be.

So the list of a window is kept (`sheet`). How long, and how it stays right, depends on how the program is made:
  In a plain program every control is a window for Windows itself. Which ones came, went or changed is seen in a millisecond or two without asking
  the program (changes.Windows.frames), and only those are read again. The content of a field and the tick of a box are reported (Ears). The name of
  a field comes from the words before it, so with them the field is read again, too. Such a list is kept for a few minutes.
  Other programs (WPF, browsers, the store) draw their controls themselves and tell nobody. Their list is good for a moment only, enough to fill a
  few fields one after the other, and after a press it is read anew however long that takes: a second control of the same name may have come.
In any case the one control that is about to be used is looked at before.
"""

import re
import sys
import time
from collections import Counter

from ai_computer_control.utils import changes, front
from ai_computer_control.utils.hands import HANDS

NAME, KIND, IDENT, HANDLE, ENABLED, AWAY, SECRET, VALUE, TICKS, TICKED, KEY, CLASS = 30005, 30003, 30011, 30020, 30010, 30022, 30019, 30045, 30041, 30086, 30000, 30012
_ASKED = (NAME, KIND, IDENT, HANDLE, ENABLED, AWAY, SECRET, VALUE, TICKS, TICKED, KEY, CLASS)
KINDS = {50000 + at: name for at, name in enumerate((
    "Button", "Calendar", "CheckBox", "ComboBox", "Edit", "Hyperlink", "Image", "ListItem", "List", "Menu", "MenuBar", "MenuItem", "ProgressBar",
    "RadioButton", "ScrollBar", "Slider", "Spinner", "StatusBar", "Tab", "TabItem", "Text", "ToolBar", "ToolTip", "Tree", "TreeItem", "Custom",
    "Group", "Thumb", "DataGrid", "DataItem", "Document", "SplitButton", "Window", "Pane", "Header", "HeaderItem", "Table", "TitleBar", "Separator",
    "SemanticZoom", "AppBar"))}
# What a program writes its answer into, or ticks. A Document is left out: reading a long one again and again would hold up the program.
TELLING = frozenset({"Text", "Edit", "StatusBar", "ProgressBar", "CheckBox", "RadioButton", "ComboBox"})
_WORDED = frozenset({"Button", "SplitButton", "CheckBox", "RadioButton", "ListItem", "MenuItem", "TreeItem", "TabItem", "DataItem", "Hyperlink", "ComboBox"})
LINES = frozenset({"ListItem", "DataItem", "TreeItem"})
_FRAMES = frozenset({"Pane", "Group", "Custom", "Separator", "ScrollBar", "Thumb", "TitleBar", "Window", "Header", "ToolTip", "SemanticZoom"})
_LABELLED = frozenset({"Edit", "ComboBox", "List", "Slider", "Spinner", "Tree", "DataGrid", "Table", "Document", "Calendar", "ProgressBar"})      # named by the words before them
_USED = frozenset({"Button", "CheckBox", "ComboBox", "Edit", "Hyperlink", "ListItem", "MenuItem", "RadioButton", "Slider", "Spinner", "TabItem",
                   "TreeItem", "DataItem", "SplitButton", "Document"})
_BROWSERS = ("Chrome_WidgetWin_", "MozillaWindowClass")
KEEP_S = 180.0              # so long the list of a plain program is kept
MOMENT_S = 2.0              # so long the list of a program that draws its controls itself counts as fresh
SMALL_S = 0.7               # a list that is read as quickly as this can be read again
SOME_S = 2.0                # for the page of a browser
FEW = 12                    # more controls that came or went are another page
_client = _one = _all = None


def without_focus(library):
    """Left to itself, Windows gives a control the keyboard before every press, tick or text, and wants its window in front for that. Where it does not get there, it
    tries for two seconds. Nothing that is done through this interface needs it, so it is switched off (IUIAutomation2.AutoSetFocus, since Windows 8)."""
    class Client(library._AutomationClient):
        def __init__(self):
            super().__init__()
            try:
                from comtypes.client import CreateObject
                own = CreateObject("{e22ad333-b25f-460c-83d0-0581107395c9}", interface=self.UIAutomationCore.IUIAutomation2)
                own.AutoSetFocus = 0
                self.IUIAutomation = own.QueryInterface(self.UIAutomationCore.IUIAutomation)
                self.ViewWalker = self.IUIAutomation.RawViewWalker
            except Exception as e:  # noqa: BLE001 - an older Windows: as before
                print(f"[Ruyi Computer Control] acts in the background may take the keyboard: {type(e).__name__}: {e}", file=sys.stderr)
    library._AutomationClient = Client
    library.DocumentControl.ControlTypeName = property(lambda self: "EditControl" if plain(self.ClassName) else "DocumentControl")


def client():
    """The accessibility interface itself, as the library uiautomation has loaded it."""
    global _client, _one, _all
    if _client is None:
        found = sys.modules["uiautomation.uiautomation"]._AutomationClient.instance()
        _one, _all = found.IUIAutomation.CreateCacheRequest(), found.IUIAutomation.CreateCacheRequest()
        for number in _ASKED:
            _one.AddProperty(number), _all.AddProperty(number)
        _all.TreeScope = 7      # the control and everything under it
        _client = found
    return _client


def plain(words):
    """Of the class of the plain field of Windows: with several lines it is a Document for the interface that leaves the focus alone, and was an Edit before."""
    return (words or "").upper() == "EDIT" or "RICHEDIT20" in (words or "").upper()      # also those of WinForms


def _kind(get):
    kind = KINDS.get(get(KIND), "Custom")
    return "Edit" if kind == "Document" and plain(get(CLASS)) else kind


def _value(get):
    return "" if get(SECRET) else get(VALUE) or ""


def _state(get):
    return get(NAME) or "", _value(get), get(TICKED) if get(TICKS) else None, bool(get(ENABLED))


def state(element):
    """(words, content, ticked, can be used) of a control as it is now. Raises when it is gone. The content of a password field is never read."""
    client()
    return _state(element.BuildUpdatedCache(_one).GetCachedPropertyValue)


class Row:
    """One control as it was at the last look."""
    __slots__ = ("key", "element", "kind", "ident", "handle", "part", "state", "holder", "aside", "line", "words")

    def __init__(self, element, around, number):
        get = element.GetCachedPropertyValue
        self.key, self.element = tuple(get(KEY) or ()) or number, element
        self.kind, self.ident, self.handle = _kind(get), get(IDENT) or "", get(HANDLE) or 0
        self.aside = bool(get(AWAY) or around and (around.kind == "TitleBar" or around.aside))      # out of sight, or a button of the title bar: not worth a line
        self.part = bool(around and around.kind in _WORDED and self.kind in ("Text", "Image"))      # the words inside a button are the button
        self.holder = self.handle or (around.holder if around else 0)      # the nearest window around it, for Windows
        self.state = _state(get)
        self.line, self.words = self if self.kind in LINES else around and around.line, None      # the line of a list in which it stands; its first words
        if self.kind == "Text" and self.name and self.line and not self.line.words:
            self.line.words = self

    name, value, ticked, usable = (property(lambda self, at=at: self.state[at]) for at in range(4))

    def look(self):
        """The state before, when it is different now, otherwise None. Raises Gone when the control is not there any more. Some answer nothing at
        all to this question (a title bar): they count as unchanged."""
        try:
            before, self.state = self.state, state(self.element)
        except Exception as e:  # noqa: BLE001
            if getattr(e, "hresult", None) in _NOT_THERE:
                raise Gone from e
            return None
        return before if before != self.state else None


class Gone(Exception):
    """This control is not there any more."""


def often(lines):
    """In how many lines of a list each name or first words stand. Each line: [(element, words)]."""
    return Counter(words for one in lines for words in {words for _, words in one if words})


def marks(line, count):
    """Keep both the row name and its first label. Show the most useful one first."""
    known = [(element, words) for element, words in line if words]
    return known[::-1] if len(known) == 2 and count[known[1][1]] < 2 else known


def numbered(matches, count, runtime_id):
    """A unique line identifies a control only if no other match in it has the same kind, automation ID and name."""
    places = [(kind, ident, name, tuple(words for _, words in line)) for kind, ident, name, line, _ in matches]
    copies = Counter(places)
    result = []
    for place, match in zip(places, matches):
        unique = copies[place] == 1 and any(count[word] == 1 for word in place[-1])
        result.append((*place, None if unique else runtime_id(match[-1])))
    return result


def as_listed(was, now):
    """A traversal index cannot confirm a number across reads. Required runtime IDs must be present and distinguish the matches."""
    return bool(was) and was == now and len(set(now)) == len(now) and all(
        key is None or isinstance(key, tuple) and key for *_, key in now)


class Meant:
    """The control that was chosen, as it was at that time. The last look before the act compares: a program can use the same control again for the
    next line of a list, or give the button another meaning. One without a name or a number is compared by what it has; one that cannot be read
    any more counts as another one."""

    def __init__(self, element, kind, ident, name, usable=True, line=(), key=None, displayed=None):
        self.element, self.kind, self.ident, self.name, self.usable, self.line = element, kind, ident, name, usable, line
        self.key = key if isinstance(key, tuple) else None
        self.displayed = displayed

    def changed(self, clicked=False):
        """None, or why it is not to be used now. `clicked`: with the mouse, which reaches the window behind a control that is switched off."""
        try:
            client()
            get = self.element.BuildUpdatedCache(_one).GetCachedPropertyValue
            if self.key and self.key != tuple(get(KEY) or ()):
                return "a different control has taken its place"
            if self.displayed is not None and short(_value(get), 60) != self.displayed:
                return "the field no longer shows the listed value"
            kind, ident, name, usable = _kind(get), get(IDENT) or "", get(NAME) or "", bool(get(ENABLED))
        except Exception as e:  # noqa: BLE001
            return "the control is not there any more" if getattr(e, "hresult", None) in _NOT_THERE else "the control does not say any more what it is"
        moved = any(not _still(element, words) for element, words in self.line)
        other = name != self.name and not (self.kind in LINES and self.line and not moved)      # a line that counts up while it loads
        if other or (kind, ident) != (self.kind, self.ident):
            return f"the control has changed meanwhile: it was '{short(self.name, 60) or self.kind}' and is '{short(name, 60) or kind}' now"
        if not usable and (self.usable or clicked):
            return "the control is switched off now"
        if moved:
            return f"the control stands in another line now: it was '{short(self.line[0][1], 60)}'"
        return None


def _still(element, words):
    try:
        now = state(element)[0]
        if now == words:
            return True
        # An advancing percentage is harmless only if the rest of the label is identical.
        progress = r"\s+\d{1,3}\s*%$"
        return words.endswith("%") and now.endswith("%") and re.sub(progress, "", words) == re.sub(progress, "", now)
    except Exception:  # noqa: BLE001 — this line, or its first words, are not there any more
        return False


# Element not available, the program has ended, the object is cut off from its clients.
_NOT_THERE = frozenset({-2147220991, -2147023174, -2147417848, -2147023179})


class Sheet:
    """The controls of one window, in their order."""

    def __init__(self, window):
        self.window, self.pid = window, front.WINDOWS.process(window)
        self._read()

    def _read(self):
        window, began = self.window, time.perf_counter()
        self.frames = changes.WINDOWS.frames(window)
        self.rows, self.cut = {}, False
        if front.WINDOWS.class_name(window).startswith(_BROWSERS):
            self._read_some(window)
        else:
            self._read_all(window)
        self.at, self.took = time.monotonic(), time.perf_counter() - began

    def _add(self, element, around=None):
        row = Row(element, around, len(self.rows))
        if row.key in self.rows:
            row.key = object()  # keep both controls, without treating a duplicate ID as stable across reads
        self.rows[row.key] = row
        return row

    def _read_all(self, handle, around=None):
        def under(element, around):
            row = self._add(element, around)
            kids = element.GetCachedChildren()
            for at in range(kids.Length if kids else 0):
                under(kids.GetElement(at), row)
        under(client().IUIAutomation.ElementFromHandleBuildCache(handle, _all), around)

    def _read_some(self, handle):
        """A page can have ten thousand controls: level by level, until it is enough."""
        walk, end = client().IUIAutomation, time.perf_counter() + SOME_S
        level = [(walk.ElementFromHandleBuildCache(handle, _one), None)]
        while level and not self.cut:
            below = []
            for element, around in level:
                row = self._add(element, around)
                if row.kind not in ("Text", "Image", "Separator"):
                    kids = element.FindAllBuildCache(2, walk.ControlViewCondition, _one)
                    below += [(kids.GetElement(at), row) for at in range(kids.Length)]
                if time.perf_counter() > end:
                    self.cut = True
                    break
            level = below

    def lines(self):
        return often(_marks_of(one) for one in self.rows.values() if one.line is one)

    @property
    def plain(self):
        """Every control is a window for Windows itself; the title bar does not count."""
        rows = [row for row in self.rows.values() if row.kind != "TitleBar" and not row.aside]
        return sum(1 for row in rows if row.handle) >= 0.8 * len(rows) > 0

    @property
    def small(self):
        return self.took <= SMALL_S

    def renew(self):
        """Reads everything again. Returns what is different: ([(row, state before)], new rows, rows that are gone)."""
        old = self.rows
        self._read()
        new, gone, changed = [row for key, row in self.rows.items() if key not in old], [row for key, row in old.items() if key not in self.rows], []
        changed = [(row, old[key].state) for key, row in self.rows.items() if key in old and old[key].state != row.state]
        # Some programs make a control anew when they paint: the same kind with the same words or the same number is the same one.
        for same in (lambda row: (row.kind, row.ident, row.state), lambda row: row.ident and (row.kind, row.ident)):
            there = {}
            for row in new:
                there.setdefault(same(row), []).append(row)
            for row in list(gone):
                twin = there.get(same(row)) if same(row) else None
                if twin:
                    twin = twin.pop(0)
                    new.remove(twin), gone.remove(row)
                    if twin.state != row.state:
                        changed.append((twin, row.state))
        return changed, new, gone

    def follow(self, frames, handles=()):
        """A plain program: reads only what Windows has noted as changed, and the controls with these handles. Returns the same as renew."""
        was, self.frames = self.frames, frames
        came, went = ([h for h, row in now.items() if row[0] and not then.get(h, _GONE)[0]] for now, then in ((frames, was), (was, frames)))
        if len(came) + len(went) > FEW:      # another page
            return self.renew()
        gone, changed, count = [row for row in self.rows.values() if row.holder in went], [], len(self.rows)
        for row in gone:
            del self.rows[row.key]
        known = {row.holder for row in self.rows.values()}
        for handle in came:      # one that stands in another comes with it
            if handle not in known:
                try:
                    self._read_all(handle)
                except Exception:  # noqa: BLE001 — gone again, or nothing for the accessibility interface
                    continue
                known = {row.holder for row in self.rows.values()}
        new = list(self.rows.values())[count - len(gone):]
        touched = {h for h, row in frames.items() if h in was and row != was[h]} | set(handles)
        order = list(self.rows.values()) if touched else []
        touched |= {after.handle for before, after in zip(order, order[1:]) if before.handle in touched and before.kind == "Text" and after.kind in _LABELLED} - {0}
        rows = [row for row in self.rows.values() if row.holder in touched and row not in new] if touched else []
        for row in rows:
            if row.handle or len(rows) <= 40:      # not each of the thousand lines of a list
                try:
                    before = row.look()
                except Gone:
                    gone.append(self.rows.pop(row.key))
                    continue
                if before:
                    changed.append((row, before))
        return changed, new, gone


_GONE = (False, False, "")
_kept = {}


def sheet(window, fresh=False):
    """The list of this window: the kept one, brought up to date, or a new one. (sheet, whether it was read just now)"""
    for handle, one in list(_kept.items()):
        if time.monotonic() - one.at > KEEP_S or not front.WINDOWS.exists(handle) or front.WINDOWS.process(handle) != one.pid:      # a number is used again
            del _kept[handle]
    one = _kept.get(window)
    if one and not fresh:
        if one.plain:
            one.follow(changes.WINDOWS.frames(window))
            return one, False
        if time.monotonic() - one.at < MOMENT_S:
            return one, False
    one = Sheet(window)
    HANDS.wanted()      # reading takes its time: a list that nobody waited for is not kept, or two threads would work on it
    if len(_kept) >= 8:
        del _kept[min(_kept, key=lambda handle: _kept[handle].at)]
    _kept[window] = one
    return one, True


def _marks_of(line):
    return [(one.element, one.name) for one in (line, line.words) if one]


def line_of(row, count):
    """By what the line of the list is known again in which this control stands (Sheet.lines). [] when it stands in none."""
    return marks(_marks_of(row.line), count) if row.line else []


def _displayed(row):
    return short(row.value, 60) if row.kind in ("Edit", "ComboBox", "Spinner", "Slider", "Document") else None


def meant(row, sheet, chosen=False):
    """A row of this list as it is known again right before the act."""
    return Meant(row.element, row.kind, row.ident, row.name, row.usable, line_of(row, sheet.lines()) if row.line else (), row.key,
                 _displayed(row) if chosen else None)


class Offer:
    """The controls that an answer has listed with their numbers. A number is only good as long as the list is the same."""

    def __init__(self, sheet, rows):
        count = sheet.lines()
        self.pid = sheet.pid
        matches = [(row.kind, row.ident, row.name, line_of(row, count), row) for row in rows]
        self.rows = numbered(matches, count, lambda row: row.key)
        self.values = [_displayed(row) for row in rows]

    def stands(self, sheet, rows):
        now = Offer(sheet, rows)
        return self.pid == now.pid and self.values == now.values and as_listed(self.rows, now.rows)


def forget(window):
    _kept.pop(window, None)


def said(row, value=True):
    """A control in a few words: Button Save; Edit #201 = Ada; CheckBox I agree [on]."""
    words = short(row.name, 80) or (f"#{row.ident}" if row.ident else "")
    more = f" = {shown}" if value and (shown := _displayed(row)) else ""
    return f"{row.kind} {words}".strip() + more + (f" [{('off', 'on', 'mixed')[row.ticked]}]" if row.ticked is not None and row.ticked < 3 else "") \
        + ("" if row.usable else " [cannot be used]")


def short(text, length):
    text = " ".join(str(text).split())
    return text if len(text) <= length else text[:length - 1] + "…"


def worth(rows):
    """Those that a model can use or read, without frames, bars and what cannot be seen."""
    return [row for row in rows if not row.part and not row.aside and row.kind not in _FRAMES and (row.name or row.ident and row.kind in _USED)]
