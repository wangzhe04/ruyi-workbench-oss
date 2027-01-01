"""`ui_step` — one whole step in one call: find a control, act on it, wait for what happens, and answer with only what changed.

The same thing took three calls (ui_find, ui_invoke, ui_find), and a model has to be asked before each of them. The parts are shared with those
tools: the act itself with uia.py, the wait with utils/changes.py, the list of controls and how it stays right with utils/uia_rows.py.

It would rather do nothing than the wrong thing: with several windows or several controls to choose from it acts on none and lists them.
"""

import re
import time

from ai_computer_control.server import mcp
from ai_computer_control.tools import uia
from ai_computer_control.utils import changes, final, front, uia_rows

_ACTIONS = ("invoke", "set_value", "toggle", "expand", "focus")
_FILLED = frozenset({"Edit", "ComboBox", "Document", "Spinner", "Slider", "DataItem", "Custom"})
_LABELS = frozenset({"Text", "TitleBar", "Pane", "Group", "Window", "Separator", "ScrollBar", "Thumb", "Header"})
_WAYS = {"invoke": (10000, "GetInvokePattern"), "toggle": (10015, "GetTogglePattern"), "select": (10010, "GetSelectionItemPattern"),
         "expand": (10005, "GetExpandCollapsePattern")}
_EXPECT_S = 2.0             # so long the expected words may take
_AGAIN_S = 0.25             # how often the list of a program that draws itself is read while nothing was seen
_EYES = 40
_CHANGED, _NEW, _GONE, _CHOICE = 12, 30, 8, 25      # lines of an answer
_offers = {}                # for each window the list of the last answer that asked for a choice (uia_rows.Offer)


def _windows():
    """(handle, title) of the windows that a person sees, the front one first. Those of another virtual desktop and sleeping apps are left out."""
    import ctypes
    import win32gui
    found, away = [], ctypes.c_int()

    def one(handle, _):
        title = win32gui.GetWindowText(handle) if win32gui.IsWindowVisible(handle) else ""
        if title:
            ctypes.windll.dwmapi.DwmGetWindowAttribute(ctypes.c_void_p(handle), 14, ctypes.byref(away), 4)      # DWMWA_CLOAKED
            if not away.value:
                found.append((handle, title))
        return True
    win32gui.EnumWindows(one, None)
    return found


def _window(wanted):
    """(handle, None), or (0, the refusal)."""
    if wanted in (None, "", 0):
        handle = front.now()
        return (handle, None) if handle else (0, {"error": "no window is in front; name one with 'window'"})
    if isinstance(wanted, int) or str(wanted).strip().isdigit():
        if front.WINDOWS.exists(int(wanted)):
            return int(wanted), None
        if isinstance(wanted, int):
            return 0, {"error": f"window not found: there is no window with the handle {wanted} any more"}
    rows, words = _windows(), str(wanted).strip().casefold()
    match = [row for row in rows if row[1].strip().casefold() == words] or [row for row in rows if words in row[1].casefold()]
    if len(match) == 1:
        return match[0][0], None
    if match:
        return 0, {"error": f"{len(match)} windows match '{wanted}'; nothing was done. Give the handle of the one you mean as 'window'.",
                   "windows": [front.names(handle) for handle, _ in match[:8]]}
    return 0, {"error": "window not found", "searched": wanted, "hint": "use wait_for_window(title) if the app was just launched"}


class _Step(uia.Look):
    """The control that was found, with what the act is watched, and what became of it."""

    def __init__(self, window, name, kind, ident, nth, action, expect, text):
        super().__init__()
        self.window, self.name, self.ident, self.nth, self.action = window, (name or "").strip().casefold(), ident, nth, action
        self.kind, self.words = (kind or "").strip().casefold().removesuffix("control"), (expect or "").strip()
        self.expect, self.text, self.value_seen = self.words.casefold(), text, False
        self.sheet = self.row = self.control = self.act = None
        self.changed, self.new, self.gone, self.opened = {}, {}, {}, {}      # by the key of the control; the last one by the handle of the window
        self.looked, self.read_at, self.noticed, self.effects = [], 0.0, 0, set()      # effects: the keys of those that changed, and not by themselves
        self.offer, self.chosen, self.came, self.went = None, False, False, set()      # chosen: by its number in the last answer; came, went: the expected words
        if self.expect:
            self.done, self.limit = self._there, _EXPECT_S

    # ── finding ──
    def _match(self):
        """The controls that are meant: the whole name before a part of it, what can be used before what cannot, a field or a button before its label."""
        rows = [row for row in self.sheet.rows.values() if not row.part and self.kind in row.kind.casefold() and self.ident in (None, "", row.ident)
                and self.name in row.name.casefold()]
        whole = lambda row: self.name and row.name.strip().casefold() == self.name  # noqa: E731
        fits = (lambda row: row.kind in _FILLED) if self.action == "set_value" else lambda row: row.kind not in _LABELS
        if not self.kind and not self.ident:      # "Save" is not to press the words "Saved at 9:15"
            rows = [row for row in rows if whole(row) or fits(row)]
        for better in (whole, fits, lambda row: row.usable):
            rows = [row for row in rows if better(row)] or rows
        return rows

    def _known(self, row):
        """Whether one from a kept list can be used as it is. Otherwise everything is read again."""
        if row.kind in _LABELS or not self._sure(row):      # words are seldom what is meant, and the field beside them may have got their name only now
            return False
        if not row.handle and time.monotonic() - self.sheet.at > uia_rows.MOMENT_S:      # a line of a list: nobody tells when there are others
            return False
        before = row.name
        try:
            row.state = uia_rows.state(row.element)
        except Exception:  # noqa: BLE001 — gone, or it does not answer
            return False
        return row.name == before

    def _sure(self, row):
        """The name begins with the words that were given, or it was chosen in another way. "Save" is not to press "Don't Save"."""
        start = lambda text: re.sub(r"^\W+", "", text).casefold()  # noqa: E731
        return self.chosen or bool(self.ident) or self.action == "focus" or start(row.name).startswith(start(self.name))

    def find(self):
        """None, or the refusal. The control is looked at right before it is used; if it is not what the kept list says, everything is read again."""
        for fresh in (False, True):
            self.sheet, new = uia_rows.sheet(self.window, fresh or self.nth is not None)
            rows = self._match()
            offer = _offers.get(self.window) if self.nth is not None else None
            self.chosen = bool(offer and offer.stands(self.sheet, rows))
            at = (int(self.nth) if self.nth < _CHOICE else -1) if self.chosen else 0 if len(rows) == 1 and self.nth is None else -1
            if 0 <= at < len(rows) and (new or self._known(rows[at])):
                self.row = rows[at]
                break
            if new:
                break
        if not front.WINDOWS.enabled(self.window):      # asked now: the kept list may be from before the dialog, or from while it was there
            others = [front.names(handle) for handle in changes.WINDOWS.tops(self.window, self.sheet.pid) if handle != self.window][:4]
            return {"error": "a dialog holds this window: nothing can be done in it until that one is answered. Nothing was done.", "windows": others}
        if self.row is None or not self._sure(self.row):
            return self._refuse(rows)
        if self.action == "set_value" and self.row.kind in _LABELS and not self.kind and not self.ident:
            return self._no_field()
        if not self.row.usable:
            return {"error": f"{uia_rows.said(self.row)}: it is there but switched off now; nothing was done"}
        self.meant, self.control = uia_rows.meant(self.row, self.sheet, self.chosen), uia.control_of(self.row.element)
        self.pid = self.sheet.pid
        if self.row.line:
            self.line = uia.control_of(self.row.line.element)
        self.begin = lambda: None      # it is all there
        self.apart, near = self.row.handle, list(self.sheet.rows.values())
        if self.sheet.plain:      # Windows itself says what changes there
            self.looked = []
        else:
            at = near.index(self.row)
            near = [(abs(place - at), row) for place, row in enumerate(near) if row.kind in uia_rows.TELLING and not row.part]
            self.looked = [self.row, *(row for _, row in sorted(near, key=lambda pair: pair[0])[:_EYES] if row is not self.row)]
            self.every = _AGAIN_S if self.sheet.small else None
        self.had = bool(self.expect) and any(map(self._says, self.sheet.rows.values()))
        return None

    def _listed(self, rows):
        """The controls to choose from, with the numbers that the next call can use."""
        self.offer = uia_rows.Offer(self.sheet, rows)
        count = self.sheet.lines()
        in_line = lambda row: row.line and row.line is not row and next((f" (in: {uia_rows.short(words, 40)})" for _, words in uia_rows.line_of(row, count) if words != row.name), "") or ""  # noqa: E731
        return [f"{at}: {uia_rows.said(row)}" + (f" #{row.ident}" if row.name and row.ident else "") + in_line(row) for at, row in enumerate(rows[:_CHOICE])]

    def _refuse(self, rows):
        if rows:
            old = self.nth is not None and _offers.get(self.window)
            if self.chosen:
                return {"error": f"nth={self.nth} out of range (0..{min(len(rows), _CHOICE) - 1}); nothing was done", "candidates": self._listed(rows)}
            many = "these are not the controls that the last answer listed" if old else "nth counts in the list of an answer, and there was none before" if self.nth is not None \
                else f"{len(rows)} controls match" if len(rows) > 1 else "these words are only a part in the middle of a name"
            return {"error": f"{many}; nothing was done. " + ("Choose from this one." if self.nth is not None else "Give the whole name, automation_id or control_type, or choose with nth."),
                    "candidates": self._listed(rows)}
        there = uia_rows.worth(self.sheet.rows.values())
        out = {"error": "no control matched; nothing was done", "controls": [uia_rows.said(row) for row in there[:_CHOICE]]}
        if len(there) > _CHOICE:
            out["more"] = len(there) - _CHOICE
        if self.sheet.cut:
            out["hint"] = "Only a part of this page was read. Give the name exactly as it is written, use the browser_* tools, or ocr_click."
        return out

    def _no_field(self):
        """The words were found, but not as the name of a field: in some programs they only stand beside it."""
        words, self.name, self.kind = uia_rows.said(self.row), "", "edit"
        fields = self._match()      # counted as the next call counts them
        return {"error": f"{words}: only these words match and no field has them as its name; nothing was done. Choose the field with "
                         "control_type='Edit' and nth, or with its automation_id.",
                "fields": self._listed(fields)}

    # ── the way to act ──
    def way(self):
        """What pressing means for this control: a box is ticked, an item is chosen."""
        self.act = self._way()
        return self.act

    def _way(self):
        if self.action in ("set_value", "focus"):
            return self.action
        first = {"CheckBox": ("toggle",), "RadioButton": ("select",), "TabItem": ("select",), "ListItem": ("select",), "TreeItem": ("select",)}.get(self.row.kind, ())
        for act in (*first, "invoke", "toggle", "select", "expand") if self.action == "invoke" else (self.action,):
            pattern = uia._read(lambda act=act: self.control.GetPattern(_WAYS[act][0]))
            if pattern is not None:
                setattr(self.control, _WAYS[act][1], lambda: pattern)      # the library knows it only for some kinds of controls
                return act
        self.control.GetInvokePattern = lambda: None      # then with the mouse
        return self.action

    # ── watching ──
    def eyes(self):
        def reader(row):
            def read():
                now = uia_rows.state(row.element)
                if self.watch is None:      # right before the act: what is different after it was changed by it
                    row.state = now
                return now
            read.row, read.before = row, row.state      # from the list, which was read a moment ago
            return read
        return [reader(row) for row in self.looked]

    def deeper(self):
        """Reads the whole list again. True when something is different."""
        if not self.sheet.small:
            return False
        self.read_at = time.perf_counter()
        return self._take(self.sheet.renew())

    def _follow(self, itself=False):
        """A plain program: what Windows has noted or reported since the last time. `itself`: the control was filled or ticked, and the report of
        that may still be on its way."""
        boxes = {row.handle for row in self.sheet.rows.values() if row.kind in ("CheckBox", "RadioButton")}
        reports, self.noticed = self.watch.heard[self.noticed:], len(self.watch.heard)
        touched = {handle for event, handle, _ in reports if event == changes._VALUE or event == changes._STATE and handle in boxes}
        self._take(self.sheet.follow(self.watch.after, touched | ({self.row.handle} if itself else set())))

    def _take(self, found):
        """Adds to what is different since the act: how it was before, and how it is now. True when something came to it that does not change by
        itself."""
        changed, new, gone = found
        watch, idle = self.watch, {eye.read.row.key for eye in self.watch.eyes if eye.restless or eye.now != eye.was and not eye.effect}
        idle |= {row.key for row, before in changed if changes.by_itself(before, row.state) or row.handle and watch.before.get(row.handle) != watch.after.get(row.handle)
                 and row.handle not in watch.effects}
        effects = {row.key for row, _ in changed} - idle
        self.effects |= effects
        for row, before in changed:
            if row.key in self.new:
                self.new[row.key] = row
                continue
            before = self.changed.pop(row.key, (row, before))[1]
            if before != row.state:
                self.changed[row.key] = row, before
        for row in new:
            if not self.gone.pop(row.key, None):
                self.new[row.key] = row
        for row in gone:
            self.changed.pop(row.key, None)
            if not self.new.pop(row.key, None):
                self.gone[row.key] = row
        return bool(new or gone or effects)

    def _says(self, row):
        return self.expect in f"{row.name} {row.value}".casefold()

    def _there(self):
        """The expected words have come since the act. Once seen they count, also when they, or the window with them, are gone again."""
        self.came = self.came or self._look_for_words()
        return self.came

    def _shown(self, rows):
        """rows: [(where, the words there before the act, the words there now)], None for not there; the name of a control and what stands in it are
        two. Words that stood there before and have not changed are no news, whatever else happened to that control."""
        for where, was, now in rows:
            for at in range(len(now or was or ())):
                if not now or self.expect not in now[at].casefold():
                    self.went.add((where, at))
                elif (where, at) in self.went or not was:
                    return True
                elif self.expect not in was[at].casefold():
                    # A read-back of the requested value in this field may look like a clock tick.
                    if at == 1 and self.act == "set_value" and now[at] == self.text and (where == self.row.key or where is self.row):
                        self.value_seen = True
                        return True
                    if not changes.by_itself(was[at:at + 1], now[at:at + 1]):
                        return True
        return False

    def _look_for_words(self):
        watch, frame = self.watch, lambda row: (row[2],) if row and row[0] else None
        if self._shown([(handle, frame(watch.before.get(handle)), frame(now)) for handle, now in watch.after.items()]) \
                or self._shown([(eye.read.row, eye.was[:2], eye.now[:2]) for eye in watch.eyes if eye.now is not None]) \
                or any(self._says(row) for one in self._read_opened(again=True) for row in one.rows.values()):
            return True
        if watch.closed:
            return False
        if self.sheet.plain:
            self._follow()
        if (watch.elsewhere or not self.sheet.plain) and time.perf_counter() - self.read_at > _AGAIN_S:
            self.deeper()
        return any(map(self._says, self.new.values())) or self._shown([(row.key, before[:2], row.state[:2]) for row, before in self.changed.values()])

    def _read_opened(self, again=False):
        """What stands in the windows that have opened. `again`: also in one that was read a moment ago, as it can be empty at first."""
        for handle in self.watch.opened[:2]:
            one = self.opened.get(handle)
            if handle not in self.opened or again and (not one or one.small and time.monotonic() - one.at > _AGAIN_S):
                try:
                    self.opened[handle], _ = uia_rows.sheet(handle, True)
                except Exception:  # noqa: BLE001 — closed again
                    self.opened[handle] = None
        return [one for handle, one in self.opened.items() if one and self.watch.belongs(handle)]

    # ── the answer ──
    def tell(self):
        """Only what changed. Runs after the act."""
        watch, out = self.watch, {}
        seen = self._there() if self.expect else None      # before the list is read once more: what it says then is no news
        if watch.closed:
            uia_rows.forget(self.window)
            out["closed"] = True
        elif self.sheet.plain and not (watch.elsewhere and self.sheet.small):
            self._follow(itself=self.act not in ("invoke", "focus"))
        elif self.sheet.small:
            if watch.latest > self.read_at or self.act not in ("invoke", "focus"):      # something was noticed after the last reading
                self.deeper()
        elif any(eye.now != eye.was for _, eye in self._pairs()):      # a page with thousands of controls
            self._take(([(row, eye.was) for row, eye in self._pairs() if eye.now not in (None, eye.was) and not setattr(row, "state", eye.now)], [], []))
            out["partly"] = "a large window: only controls that were known before were looked at"
        if not self.sheet.plain and not (self.sheet.small and self.act == "set_value"):
            uia_rows.forget(self.window)      # what a press still brings, or brought where nobody looked, is in no list
        seen_now = bool(watch.changed or self.new or self.gone or self.changed.keys() & self.effects)
        out.update(self._lines(seen_now))
        self._read_opened()
        if self.opened:
            out["opened"] = [{**(front.names(handle) or {"handle": handle}), **(self._some("controls", uia_rows.worth(one.rows.values()), _NEW) if one else {})}
                             for handle, one in self.opened.items()]
        for handle in [handle for handle, one in self.opened.items() if one and not one.plain]:
            uia_rows.forget(handle)      # read while it opened: it may not have been complete
        out["seen"] = seen_now if seen is None else seen
        if out["seen"] and len(out) == 1 and not self.value_seen:
            out["advice"] = "Something changed, but not in a control that can be read. Look at the window."
        elif not out["seen"]:
            out["advice"] = f"'{self.words}' did not show up " + ("before the window closed" if watch.closed else f"within {_EXPECT_S:g} s") + (" (it stood there before, too)" if self.had else "") \
                + ". The act was done once: look before you do it again." if self.expect else uia.ONLY_IDLE if self.changed else uia._NOT_SEEN
        return out

    def _pairs(self):
        return [(eye.read.row, eye) for eye in self.watch.eyes]

    def _lines(self, seen):
        """What changed. A clock that went on meanwhile is only named when nothing else changed."""
        rows = []
        for row, before in self.changed.values():
            if row.part or seen and row.key not in self.effects or row.key == self.row.key and self.action == "set_value" and before[0] == row.name:      # that it holds the text now says 'confirmed'
                continue
            one = {"control": uia_rows.said(row)}
            if before[0] != row.name:
                one["was"] = uia_rows.short(before[0], 80)
            elif before[1] != row.value:
                one["was"] = uia_rows.short(before[1], 60)
            rows.append(one)
        out = {}
        if rows:
            out["changed"] = rows[:_CHANGED]
            if len(rows) > _CHANGED:
                out["changed_more"] = len(rows) - _CHANGED
        return {**out, **self._some("new", uia_rows.worth(self.new.values()), _NEW), **self._some("gone", uia_rows.worth(self.gone.values()), _GONE)}

    @staticmethod
    def _some(what, rows, limit):
        if not rows:
            return {}
        return {what: [uia_rows.said(row) for row in rows[:limit]], **({what + "_more": len(rows) - limit} if len(rows) > limit else {})}


@mcp.tool(audit=True)
def ui_step(name: str | None = None, control_type: str | None = None, automation_id: str | None = None, window: str | int | None = None,
            action: str = "invoke", text: str = "", expect: str | None = None, nth: int | None = None, answers: str = "") -> dict:
    """One whole step in a program: finds a control, acts on it, waits for the effect, returns only what changed.

    何时用: press, tick, choose, fill what you can name.
    何时别用: the page of a browser (browser_*); a control without a name (ui_find, ocr_click).

    Args:
        name: Its name, or how it begins. control_type ("Button", "Edit") and automation_id narrow it down.
        window: Part of the title, or a handle; default the one in front.
        action: invoke (press; flips a box, chooses an item) | set_value (writes text) | toggle | expand | focus.
        expect: Words that should appear; waits 2 s for them.
        nth: Which one, when the answer lists several.
        answers: See the refusal.

    Returns 'seen' (false: no change noticed; look, do not repeat), 'changed', 'new', 'gone', 'opened' (windows and their controls).
    """
    def unsaid(step):
        if step.act != "invoke" or step.row.kind not in final.PRESSED:
            return None
        return final.unsaid(step.row.name, name) or final.unsaid_answer(step.row, step.sheet, answers)
    return one(name, control_type, automation_id, window, action, text, expect, nth, ask=unsaid)[0]


def one(name=None, control_type=None, automation_id=None, window=None, action="invoke", text="", expect=None, nth=None, real=True, ask=None):
    """(the answer, the step with its control or None). `real`: the real mouse and keyboard may be used when the control has no other way. `ask`: gets
    the step right before the act, and gives None or the refusal."""
    step = None

    def said(out):
        return out, step
    if not uia._AVAILABLE:
        return said(uia._unavailable())
    if not any([name, control_type, automation_id]):
        return said({"error": "give name, control_type or automation_id"})
    action = (action or "invoke").strip().lower()
    if action not in _ACTIONS:
        return said({"error": f"action must be one of {', '.join(_ACTIONS)}; nothing was done"})
    handle, refused = _window(window)
    if refused:
        return said(refused)
    step, where = _Step(handle, name, control_type, automation_id, nth, action, expect, text), uia_rows.short(front.WINDOWS.title(handle), front.TITLE)
    step.real = real
    refused = uia._run_bounded(step.find, uia._READ_TIMEOUT_S)
    if refused is uia._TIMEOUT_SENTINEL:
        uia_rows.forget(handle)      # a thread that nobody waits for may still be at work on it
        return said({"error": f"reading the controls took longer than {uia._READ_TIMEOUT_S} s; nothing was done. The window may not respond.", "window": where})
    if refused:
        if step.offer:
            uia._keep_offer(handle, step.offer, _offers)
        return said({**refused, "window": where})
    act, control = uia._run_bounded(step.way, uia._READ_TIMEOUT_S), uia_rows.said(step.row, value=False)
    if act is uia._TIMEOUT_SENTINEL:      # what pressing means for it is not known, and it was not always asked to be pressed
        uia_rows.forget(handle)
        return said({"error": f"the control did not say within {uia._READ_TIMEOUT_S} s what it can do; nothing was done", "control": control, "window": where})
    refused = ask and ask(step)
    if refused:
        return said({**refused, "control": control, "window": where})
    done = uia._perform(act, step.control, text, control, step)
    did = {"invoke_pattern": "press", "mouse_click_fallback": "click"}.get(done.get("method"), act)
    out = {"did": did, "control": control, "window": where}
    if done.get("error"):
        uia_rows.forget(handle)
        if "does not support" in done["error"]:
            done.pop("hint", None)      # "click on its center": that is another act, and the center is not in this answer
        return said({**{key: value for key, value in done.items() if key not in ("success", "method")}, "window": done.get("window", where)})
    if act == "focus":
        return said({"ok": True, **out})
    told = uia._run_bounded(step.tell, uia._READ_TIMEOUT_S)
    if told is uia._TIMEOUT_SENTINEL:
        told = {"seen": step.came if step.expect else bool(step.watch.changed), "advice": "It was done, but the window did not answer when it was read again. Look before you do it again."}
        uia_rows.forget(handle)
    for key in ("used", "confirmed", "state", "note"):
        if done.get(key) is not None:
            out[key] = done[key]
    if not expect and (done.get("confirmed") or done.get("state") and "advice" not in done):      # the control itself says that it is done
        told["seen"] = True
        told.pop("advice", None)
    return said({"ok": True, **out, **told})
