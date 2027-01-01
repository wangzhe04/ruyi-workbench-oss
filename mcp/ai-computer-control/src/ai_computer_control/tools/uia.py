"""UI Automation accessibility-tree tools — reliable native-app control by semantics, not pixels.

Requires the pure-Python `uiautomation` package (pulls in `comtypes`). If it is not present, the
tools load but return a clear install hint instead of crashing server startup. "Semantic-first,
pixel-fallback": every located control also returns its center point so callers can click it.
"""

import contextvars
import sys
import threading
import time
import types
from functools import partial

from ai_computer_control.server import mcp
from ai_computer_control.utils import changes, final, front, screens, uia_rows
from ai_computer_control.utils.hands import HANDS, Late, Term, adopt
from ai_computer_control.utils.sharing import SHARE

try:
    import uiautomation as auto  # type: ignore
    adopt(sys.modules.get("uiautomation.uiautomation"))   # its clicks and keys carry Ruyi's signature and obey the stop key
    uia_rows.without_focus(sys.modules["uiautomation.uiautomation"])
    _AVAILABLE = True
    _IMPORT_ERROR = ""
    try:
        auto.SetGlobalSearchTimeout(2)
    except Exception:
        pass
except Exception as e:  # noqa: BLE001 — optional dependency
    auto = None
    _AVAILABLE = False
    _IMPORT_ERROR = str(e)


def _unavailable() -> dict:
    return {"error": "uiautomation not installed", "hint": "Add 'uiautomation' (+comtypes) to the offline "
            "package (requirements_offline.txt) and reinstall, or run update.bat --deps.",
            "detail": _IMPORT_ERROR}

_MAX_NODES = 5000          # tree-walk node cap shared by ui_find / ui_invoke
_DEFAULT_DEPTH = 8         # default tree depth for ui_find / ui_invoke (kept identical on purpose)
_CANDIDATE_CAP = 10        # ui_invoke: how many matches it collects to report ambiguity
_ACTION_TIMEOUT_S = 10     # bound for a single pattern action (Invoke/SetValue/Toggle/...)
_STATE_S = 2               # bound for asking once more how a box or a list stands after the act
_READ_TIMEOUT_S = 15       # bound for reading properties of the matched controls (after the walk)
_EYES = 40                 # so many controls that may tell what became of an act are remembered on the walk
# The words inside these are part of the control itself.
_WORDED = frozenset({"ButtonControl", "SplitButtonControl", "ListItemControl", "TabItemControl", "MenuItemControl", "TreeItemControl", "DataItemControl",
                     "CheckBoxControl", "RadioButtonControl", "HyperlinkControl", "ComboBoxControl"})

# A single ctrl.GetChildren() (or Invoke/SetValue/SendKeys) on an unresponsive window is a
# synchronous COM call with no per-call timeout. SetGlobalSearchTimeout only bounds search ops, not
# tree walks or pattern actions. Run such calls in a daemon thread with a join deadline so a hung
# window degrades to a clean error at `timeout` instead of hanging until the 120s bridge kill.
# NOTE: the COM WORK runs off the calling thread, but the tool functions here are sync, so the
# calling (event-loop) thread still waits up to `timeout` in join() — the bound limits the damage of
# a hung window (<=15s/10s per call), it does not keep the loop free meanwhile.
_TIMEOUT_SENTINEL = object()


def _run_bounded(fn, timeout, *args, term=None, **kwargs):
    """Run fn in a daemon thread, join with `timeout` seconds.

    Returns the fn result, raises any exception fn raised, or returns _TIMEOUT_SENTINEL on timeout.
    COM safety: uiautomation/comtypes need CoInitialize on each worker thread; we do it here so
    tree walks and pattern actions can run on a worker thread (pywin32 is a hard dependency).
    The thread belongs to the same tool call as the caller: a stop key pressed since the call began ends its waits too.
    A late worker cannot start more input. The application can still finish a request sent before timeout.
    """
    holder, term = {}, term or Term()
    term.deadline = time.monotonic() + timeout
    context = contextvars.copy_context()

    def _run():
        with changes._com():
            try:
                holder["r"] = context.run(HANDS.within, term, fn, *args, **kwargs)
            except BaseException as e:  # noqa: BLE001 — Stopped is no Exception
                holder["e"] = e
    t = threading.Thread(target=_run, daemon=True)
    t.start()
    end = term.deadline
    try:
        while t.is_alive() and time.monotonic() < end:
            t.join(min(0.05, max(0.0, end - time.monotonic())))
            HANDS.sleep(0)      # the person pressed the stop key: nobody waits for a window that does not answer
    finally:
        HANDS.give_up(term)
    if t.is_alive():
        return _TIMEOUT_SENTINEL
    if isinstance(holder.get("e"), Late):      # it came to an end only because it was given up
        return _TIMEOUT_SENTINEL
    if "e" in holder:
        raise holder["e"]
    return holder.get("r")


def control_of(element):
    """The library's control for an element of the accessibility interface."""
    return auto.Control.CreateControlFromElement(element)


def _center(control) -> list[int] | None:
    try:
        r = control.BoundingRectangle
        if r is None:
            return None
        return [int((r.left + r.right) / 2), int((r.top + r.bottom) / 2)]
    except Exception:
        return None


def _actionable_state(control) -> tuple[bool, bool, bool]:
    """(enabled, offscreen, empty_rect) for a control; each read is guarded (unknown -> not excluded)."""
    enabled, offscreen, empty = True, False, False
    try:
        enabled = bool(getattr(control, "IsEnabled", True))
    except Exception:
        pass
    try:
        offscreen = bool(getattr(control, "IsOffscreen", False))
    except Exception:
        pass
    try:
        r = control.BoundingRectangle
        empty = r is not None and (r.right <= r.left or r.bottom <= r.top)
    except Exception:
        pass
    return enabled, offscreen, empty


def _node(control, include_center: bool = True, include_state: bool = False) -> dict:
    d = {}
    for attr, key in (("Name", "name"), ("ControlTypeName", "type"), ("AutomationId", "automation_id"),
                      ("ClassName", "class")):
        try:
            v = getattr(control, attr, "")
            if v:
                d[key] = v
        except Exception:
            pass
    if include_center:
        c = _center(control)
        if c:
            d["center"] = c
    if include_state:
        # Only the notable states, to keep the payload small: a disabled or offscreen control is
        # a poor click target and the model should see that before choosing among matches.
        enabled, offscreen, empty = _actionable_state(control)
        if not enabled:
            d["enabled"] = False
        if offscreen or empty:
            d["offscreen"] = True
    return d


def _root(window_title: str | None):
    if not window_title:
        try:
            return auto.GetForegroundControl()
        except Exception:
            return auto.GetRootControl()
    # match a top-level window by (sub)string. SubName covers exact matches too,
    # so the separate Name probe is redundant — drop it to halve worst-case latency.
    # Use a real (non-zero) interval so a miss SLEEPS instead of spinning the CPU.
    try:
        win = auto.WindowControl(searchDepth=1, SubName=window_title)
        if win.Exists(1, 0.2):
            return win
    except Exception:
        pass
    return None


def _window_identity(root) -> dict:
    """Identity block for a resolved root; {} when the window does not say it soon."""
    ident = _run_bounded(lambda: _read_identity(root), _STATE_S)
    return {} if ident is _TIMEOUT_SENTINEL else ident


def _read_identity(root) -> dict:
    """Each property read is guarded (stale controls raise)."""
    ident = {}
    try:
        ident["name"] = getattr(root, "Name", "") or ""
    except Exception:
        pass
    try:
        ident["class"] = getattr(root, "ClassName", "") or ""
    except Exception:
        pass
    try:
        ident["handle"] = getattr(root, "NativeWindowHandle", 0) or 0
    except Exception:
        pass
    return ident


def _browser_accessibility_status(root, node_count: int, control_types: set[str]) -> dict | None:
    """Detect a browser whose accelerated page surface is absent from the UIA tree.

    Chromium/Edge/WebView and Firefox can expose only their native window chrome when renderer
    accessibility is unavailable.  Retrying UIA cannot reveal that Direct3D surface; callers need
    a deterministic signal to switch to DOM/CDP, OCR, or screenshot grounding.
    """
    ident = _window_identity(root)
    name = str(ident.get("name", "")).lower()
    class_name = str(ident.get("class", "")).lower()
    browser_window = (
        class_name.startswith("chrome_widgetwin_")
        or class_name == "mozillawindowclass"
        or any(token in name for token in ("chrome", "edge", "firefox", "browser"))
    )
    if not browser_window:
        return None
    normalized_types = {str(value).lower().replace("control", "") for value in control_types}
    has_document = any(value in {"document", "webarea"} for value in normalized_types)
    if has_document:
        return None
    return {
        "accessibilityLimited": True,
        "reason": (
            "The browser page surface is not exposed through UI Automation; this commonly occurs "
            "with Direct3D/hardware-accelerated rendering."
        ),
        "observedNodes": int(node_count),
        "fallback": ["browser DOM/CDP", "OCR text coordinates", "screenshot/vision coordinates"],
        "hint": (
            "Do not keep retrying UIA. Use browser_* DOM tools in CDP/managed mode when attached; "
            "otherwise use ocr_find_text/ocr_screen or screenshot-based coordinates."
        ),
    }


@mcp.tool()
def ui_inspect(window_title: str | None = None, max_depth: int = 4, max_nodes: int = 200) -> dict:
    """Dump the UI Automation tree of a window (or the foreground window) as nested nodes.

    Args:
        window_title: Substring of the target window title; omit for the foreground window.
        max_depth: Tree depth limit.
        max_nodes: Hard cap on nodes returned (prevents huge dumps).

    Returns:
        dict with 'tree' (nested {name,type,automation_id,center,children}) or an error.
    """
    if not _AVAILABLE:
        return _unavailable()
    root = _root(window_title)
    if root is None:
        return {"error": "window not found", "searched": window_title,
                "hint": "use wait_for_window(title) if the app was just launched"}
    count = [0]
    control_types: set[str] = set()

    def walk(ctrl, depth):
        if count[0] >= max_nodes or depth > max_depth:
            return None
        count[0] += 1
        node = _node(ctrl)
        if node.get("type"):
            control_types.add(str(node["type"]))
        children = []
        if depth < max_depth:
            try:
                for ch in ctrl.GetChildren():
                    if count[0] >= max_nodes:
                        break
                    cn = walk(ch, depth + 1)
                    if cn:
                        children.append(cn)
            except Exception:
                pass
        if children:
            node["children"] = children
        return node

    try:
        tree = _run_bounded(lambda: walk(root, 0), 15)
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}"}
    if tree is _TIMEOUT_SENTINEL:
        return {"error": "UIA tree walk timed out (>15s); the window may be unresponsive",
                "window": _window_identity(root)}
    out = {"success": True, "nodes": count[0], "truncated": count[0] >= max_nodes, "tree": tree,
           "window": _window_identity(root)}
    # A deliberately shallow/truncated request has not inspected enough of the tree to diagnose
    # renderer accessibility; avoid a false Direct3D warning in that case.
    limitation = None
    if max_depth >= 3 and count[0] < max_nodes:
        limitation = _browser_accessibility_status(root, count[0], control_types)
    if limitation:
        out.update(limitation)
    return out


def _find_controls(root, name=None, control_type=None, automation_id=None, max_results=20,
                   max_depth=_DEFAULT_DEPTH, max_nodes=_MAX_NODES, visible_only=False,
                   enabled_only=False, before_act=False) -> dict:
    """ONE depth-first walk shared by ui_find and ui_invoke (so invoke never walks twice).

    Returns {controls: [live control objects], control_types, nodes_scanned, more, node_cap, depth_cut,
    skipped_offscreen, skipped_disabled, kinds, telling}. `more` = at least one further match exists beyond max_results;
    `node_cap`/`depth_cut` = the walk was cut short by the node/depth limit (results may be incomplete).
    `kinds` counts the controls by type, `telling` holds those in which a program usually says what it has done. `before_act`: with their state,
    and with what Windows knows about the window (`told`, `frames`): what is different again when the act begins changes by itself.
    Must run inside _run_bounded by the caller (COM calls on an unresponsive window can hang).
    """
    name_l = name.lower() if name else None
    type_l = control_type.lower() if control_type else None
    have_selector = name_l is not None or type_l is not None or automation_id is not None
    controls: list = []
    control_types: set[str] = set()
    st = {"nodes": 0, "more": False, "node_cap": False, "depth_cut": False,
          "offscreen": 0, "disabled": 0}
    kinds: dict[str, int] = {}
    telling: list = []
    told: list = []
    lines, line_of = [], []      # the lines of lists, each with its first words; for each control that was found the line in which it stands
    window = before_act and _read(lambda: root.NativeWindowHandle) or 0
    pid = front.WINDOWS.process(window) if window else 0
    frames = changes.WINDOWS.frames(window) if window and changes.WINDOWS else {}

    def stop() -> bool:
        return st["more"] or st["node_cap"]

    def walk(ctrl, depth, inside="", line=None):
        if stop():
            return
        if st["nodes"] >= max_nodes:
            st["node_cap"] = True
            return
        st["nodes"] += 1
        try:
            tp = (getattr(ctrl, "ControlTypeName", "") or "")
            if tp:
                control_types.add(tp)
                kinds[tp] = kinds.get(tp, 0) + 1
                if tp.removesuffix("Control") in uia_rows.LINES:
                    line = [ctrl, None]
                    lines.append(line)
                elif line and not line[1] and tp == "TextControl":
                    line[1] = ctrl
                # One that is a window for Windows itself need not be asked: utils/changes.py sees what happens to it.
                if len(telling) < _EYES and tp.removesuffix("Control") in uia_rows.TELLING and inside not in _WORDED and not getattr(ctrl, "NativeWindowHandle", 0):
                    telling.append(ctrl)
                    told.append(_read(lambda: uia_rows.state(ctrl.Element)) if before_act else None)
            ok = have_selector
            if ok and type_l is not None:
                ok = type_l in tp.lower()
            if ok and name_l is not None:
                ok = name_l in (getattr(ctrl, "Name", "") or "").lower()
            if ok and automation_id is not None:
                ok = automation_id == (getattr(ctrl, "AutomationId", "") or "")
            if ok:
                enabled, offscreen, empty = _actionable_state(ctrl)
                if visible_only and (offscreen or empty):
                    st["offscreen"] += 1
                elif enabled_only and not enabled:
                    st["disabled"] += 1
                elif len(controls) >= max_results:
                    st["more"] = True
                    return
                else:
                    controls.append(ctrl)
                    line_of.append(line)
        except Exception:
            tp = ""
        try:
            kids = ctrl.GetChildren()
        except Exception:
            return
        if depth >= max_depth:
            if kids:
                st["depth_cut"] = True
            return
        for ch in kids:
            if stop():
                break
            walk(ch, depth + 1, tp, line)

    began = time.perf_counter()
    walk(root, 0)
    return {"controls": controls, "took": time.perf_counter() - began, "control_types": control_types, "nodes_scanned": st["nodes"],
            "more": st["more"], "node_cap": st["node_cap"], "depth_cut": st["depth_cut"],
            "skipped_offscreen": st["offscreen"], "skipped_disabled": st["disabled"], "kinds": kinds, "telling": telling,
            "told": told, "frames": frames, "lines": lines, "line_of": line_of, "window": window, "pid": pid}


def _walk_report(found: dict) -> dict:
    """Truncation / scan stats to merge into a ui_find / ui_invoke answer."""
    by = [k for k, on in (("node_cap", found["node_cap"]), ("max_depth", found["depth_cut"]),
                          ("max_results", found["more"])) if on]
    out = {"nodes_scanned": found["nodes_scanned"], "truncated": bool(by)}
    if by:
        out["truncated_by"] = by
    skipped = {}
    if found["skipped_offscreen"]:
        skipped["offscreen"] = found["skipped_offscreen"]
    if found["skipped_disabled"]:
        skipped["disabled"] = found["skipped_disabled"]
    if skipped:
        out["skipped"] = skipped
    return out


def _locate(root, **kw):
    """Run _find_controls bounded. Returns (found, error_dict); exactly one is None."""
    try:
        found = _run_bounded(lambda: _find_controls(root, **kw), 15)
    except Exception as e:  # noqa: BLE001
        return None, {"error": f"{type(e).__name__}: {e}"}
    if found is _TIMEOUT_SENTINEL:
        return None, {"error": "UIA tree walk timed out (>15s); the window may be unresponsive",
                      "window": _window_identity(root)}
    return found, None


@mcp.tool()
def ui_find(name: str | None = None, control_type: str | None = None, automation_id: str | None = None,
            window_title: str | None = None, max_results: int = 20, max_depth: int = _DEFAULT_DEPTH,
            visible_only: bool = False, enabled_only: bool = False) -> dict:
    """Find controls by name / control type / automation id within a window.

    Args:
        name: Part of the control name (case-insensitive).
        control_type: Substring of the control type, e.g. "Button", "Edit".
        automation_id: Exact automation id.
        window_title: Substring of the window title; omit for the foreground window.
        max_results: Stop after so many matches.
        max_depth: Tree depth limit (default 8).
        visible_only: Skip offscreen / empty controls.
        enabled_only: Skip disabled ones.

    Returns:
        dict with 'matches': [{name,type,automation_id,center}] (click via center; disabled -> enabled:false,
        offscreen -> offscreen:true; fields: 'value', set_value replaces it), 'nodes_scanned', and 'truncated' (+ 'truncated_by') when a limit cut the
        search short.
    """
    if not _AVAILABLE:
        return _unavailable()
    root = _root(window_title)
    if root is None:
        return {"error": "window not found", "searched": window_title,
                "hint": "use wait_for_window(title) if the app was just launched"}
    found, err = _locate(root, name=name, control_type=control_type,
                         automation_id=automation_id, max_results=max_results, max_depth=max_depth,
                         visible_only=visible_only, enabled_only=enabled_only)
    if err:
        return err
    try:   # property reads are cross-process COM calls too: bound them like the walk
        matches = _run_bounded(lambda: [{**_node(c, include_state=True), **_holds(c)} for c in found["controls"]],
                               _READ_TIMEOUT_S)
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}"}
    if matches is _TIMEOUT_SENTINEL:
        return {"error": "UIA property read timed out (>%ds); the window may be unresponsive" % _READ_TIMEOUT_S,
                "window": _window_identity(root)}
    out = {"success": True, "count": len(matches), "matches": matches,
           "window": _window_identity(root), **_walk_report(found)}
    if not matches:
        limitation = _browser_accessibility_status(root, found["nodes_scanned"], found["control_types"])
        if limitation:
            out.update(limitation)
        elif out["truncated"]:
            out["hint"] = ("no match, but the search was cut short (see truncated_by); narrow it with "
                           "window_title / automation_id, or raise max_depth.")
    return out


class Refused(Exception):
    """Nothing was done, and `answer` says why."""

    def __init__(self, error, **more):
        super().__init__(error)
        self.answer = {"error": error, **more}


_SILENT = "the control did not answer; nothing was done"


def _timeout_note(what: str, seconds: int = _ACTION_TIMEOUT_S) -> str:
    return (f"{what} did not return within {seconds}s. The action may ALREADY have been delivered "
            f"(e.g. a modal dialog opened and is holding the call) — check the current state "
            f"(screenshot / ui_find) BEFORE retrying, or you may act twice.")


def _read_back_value(ctrl):
    """(value, source) read through ValuePattern -> LegacyIAccessible -> TextPattern; (None, None) if unreadable."""
    for source, getter in (
        ("value_pattern", lambda: ctrl.GetValuePattern().Value),
        ("legacy_accessible", lambda: ctrl.GetLegacyIAccessiblePattern().Value),
        ("text_pattern", lambda: ctrl.GetTextPattern().DocumentRange.GetText(-1)),
    ):
        try:
            v = getter()
        except Exception:
            continue
        if isinstance(v, str):
            return v, source
    return None, None


def _holds(ctrl) -> dict:
    """What stands in a field, for whoever wants to change a part of it: set_value writes the whole. Nothing of a password, and not without end."""
    if _kind(ctrl) not in _TYPED or _read(lambda: bool(ctrl.IsPassword)) is not False:
        return {}
    value, _ = _read_back_value(ctrl)
    return {} if value is None else {"value": value[:_HOLDS], **({"value_cut": len(value)} if len(value) > _HOLDS else {})}


def _norm_text(v: str) -> str:
    return v.replace("\r\n", "\n").replace("\r", "\n")


def _confirm_set_value(ctrl, text: str) -> dict:
    """Did set_value take? Compares ONLY against a real readable value (never the control's Name).

    Returns {"confirmed": True|False|None, "read_back_via": ..., "actual": ...}. None = the control
    exposes no readable value (or is a password field), i.e. UNVERIFIABLE — not a failure.
    """
    try:
        if bool(getattr(ctrl, "IsPassword", False)):
            return {"confirmed": None, "note": "password field: value not read back"}
    except Exception:
        return {"confirmed": None, "note": "The password flag could not be checked. The value was not read."}
    value, source = _read_back_value(ctrl)
    if value is None:
        return {"confirmed": None,
                "note": "value set; the control does not expose a readable value, so it could not be confirmed"}
    a, b = _norm_text(value), _norm_text(text)
    if source == "text_pattern":  # document ranges often carry a trailing newline
        a, b = a.rstrip("\n"), b.rstrip("\n")
    if a == b or a == b + "\n" and "RICHEDIT" in str(_read(lambda: ctrl.ClassName)).upper():      # a RichEdit always ends its text with a line end of its own
        return {"confirmed": True, "read_back_via": source}
    return {"confirmed": False, "read_back_via": source, "actual": value}


# What the accessibility interface itself answers when a control does not know how: then it has not been done. E_NOTIMPL and "invalid operation" say
# nothing of the kind: they are what .NET makes of NotImplementedException and InvalidOperationException in the program's own code. Only the old
# interface (MSAA) uses E_NOTIMPL and "member not found" for that.
_CANNOT = -2147220988       # not supported
_OFF = -2147220992          # element not enabled
_CANNOT_OLD = (_CANNOT, -2147467263, -2147352573)
_NO_FIELD = frozenset({"Text", "Button", "SplitButton", "CheckBox", "RadioButton", "Hyperlink", "Image", "Menu", "MenuBar", "MenuItem", "Tab", "TabItem", "ToolBar",
                       "StatusBar", "TitleBar", "ToolTip", "ScrollBar", "Thumb", "Separator", "ProgressBar", "Header", "HeaderItem", "Window"})
_TYPED = frozenset({"Edit", "ComboBox", "Document", "Spinner"})
_HOLDS = 4000                # characters of a field in the answer of ui_find
_WITH_FIELD = frozenset({"ComboBox", "Spinner"})      # the keyboard is in the one field inside of it. A line of a table has several fields, and buttons
_FOCUS_S = 0.5              # so long a program may need until the keyboard is in the field


def _write_value(ctrl, text: str, sure=lambda *_: None, real=True) -> str:
    """Set a control's value; returns the method used. The next way is only tried when the one before cannot have done anything. `sure`: the last look
    at the control (Look.sure), before each way, as it can take a while until the control says that it knows it. `real`: the last way, the real
    keyboard, may be used."""
    kind = (_read(lambda: ctrl.ControlTypeName) or "").removesuffix("Control")
    if kind in _NO_FIELD:      # the old interface would write over the words of a label, and keys would go into whatever field has the keyboard
        raise Refused("these are only words and no field; nothing was written" if kind == "Text" else f"this is a {kind} and no field; nothing was written")
    if _given(_read(lambda: ctrl.GetValuePattern()), text, (_CANNOT,), sure):
        _read(partial(_told_of, ctrl, kind, sure, text))
        return "value_pattern"
    # No ValuePattern: prefer a non-keystroke setter (no SendKeys syntax parsing, so
    # braces/parens in JSON/code/paths are not corrupted).
    if _given(_read(lambda: ctrl.GetLegacyIAccessiblePattern()), text, _CANNOT_OLD, sure):
        _read(partial(_told_of, ctrl, kind, sure, text))
        return "legacy_accessible"
    window = _window_of(ctrl) if kind in _TYPED else 0
    if not window:
        raise Refused("the control takes no text this way, and " + ("the window around it cannot be found" if kind in _TYPED else f"a {kind or 'control of no known kind'} is no field to type into")
                      + "; nothing was written", hint=_CLICK_AND_TYPE)
    if not real:
        raise Refused("this field takes text only from the real keyboard; nothing was written", needs="the real keyboard")
    SHARE.bringing(window)
    _do(ctrl.SetFocus, sure)
    end = time.monotonic() + _FOCUS_S
    while not (there := has_keyboard(ctrl, kind)) and time.monotonic() < end:
        HANDS.sleep(0.01)
    if not there:
        raise Refused(("another field has the keyboard" if there is False else "nobody says which field has the keyboard") + ", so nothing was typed", hint=_CLICK_AND_TYPE)
    sure("only the keyboard was put there, nothing was typed")
    from ai_computer_control.tools.keyboard import _type_character
    with front.kept(window, sure=lambda: has_keyboard(ctrl, kind)):
        auto.SendKeys("{Ctrl}a", waitTime=0)
        if not text:
            auto.SendKeys("{Delete}", waitTime=0)
        for char in _norm_text(text):
            _type_character(char, 0)      # literal text, never parsed as SendKeys commands
    return "sendkeys"


def _turned(ctrl):
    """Another page of a plain tab control. When it is chosen through the accessibility interface, only the tab looks chosen: the program hears nothing and shows the page before."""
    tabs = ctrl.GetParentControl()
    handle = tabs.NativeWindowHandle

    def place():
        pages = [one for one in tabs.GetChildren() if _kind(one) == "TabItem"]
        where = lambda one: (one.Name, str(one.BoundingRectangle))      # those of WinForms have no number of their own (GetRuntimeId is empty)
        at = [n for n, one in enumerate(pages) if where(one) == where(ctrl)]
        return at[0] if len(at) == 1 and len(pages) == front.WINDOWS.pages(handle) else None      # the control tells its pages by their place only

    def turn():
        at = place()      # once more, right before: a page may have come or gone
        if at is None:
            raise RuntimeError("the pages have changed meanwhile, nothing was done")
        if not front.WINDOWS.turn(handle, at):
            raise TimeoutError("the program has not answered yet")
    if front.WINDOWS.base(handle) != 15 or front.WINDOWS.styles(handle)[0] & 0x0100 or place() is None:      # TCS_BUTTONS: there only the focus would go to it
        return None
    return turn


def _told_of(ctrl, kind, sure, text=""):
    """Three plain Windows controls keep quiet when they are used from outside: a field of several lines, a list that folds out, and a list whose line is chosen.
    The text stands there, but the program goes by the old one: it does not ask to save, and uses what was chosen before. So it is told what it hears when a
    person does it. Each notice is an act of its own: after a stop none goes out."""
    def tell(what):
        _do(partial(front.WINDOWS.tell, handle, what), sure)
    owner = ctrl.GetParentControl() if kind == "ListItem" else ctrl
    handle = kind in ("Edit", "Document", "ComboBox", "ListItem") and _read(lambda: owner.NativeWindowHandle)
    if not handle:
        return
    name, style = front.WINDOWS.class_name(handle).upper(), front.WINDOWS.styles(handle)[0]
    which = front.WINDOWS.base(handle)
    if (which == 4 or name == "EDIT" or ".EDIT." in name) and style & 0x0004:      # ES_MULTILINE -> EN_CHANGE
        tell(0x0300)
    elif (which == 5 or name == "COMBOBOX" or ".COMBOBOX." in name) and style & 0x0003 != 0x0003:      # words can be typed into it -> CBN_EDITCHANGE
        tell(5)
    elif (which == 5 or name == "COMBOBOX" or ".COMBOBOX." in name) and _confirm_set_value(ctrl, text)["confirmed"]:      # CBS_DROPDOWNLIST -> CBN_SELENDOK, CBN_SELCHANGE
        tell(9)
        tell(1)
    elif (which == 0 or name == "LISTBOX" or ".LISTBOX." in name) and style & 0x0001:      # LBS_NOTIFY -> LBN_SELCHANGE
        tell(1)


_CLICK_AND_TYPE = "Click into the field, look whether the keyboard is there, and use type_text."


def _given(pattern, text, cannot, sure) -> bool:
    """Whether the control was given the text this way. Any other error than that it cannot do this goes on: the text may stand there all the same."""
    if pattern is None:
        return False
    try:
        _do(partial(pattern.SetValue, text, waitTime=0), sure)
    except Exception as e:  # noqa: BLE001
        if getattr(e, "hresult", None) in cannot:
            return False
        raise
    return True


def focused():
    """The control that has the keyboard, as the accessibility interface says it."""
    return auto.GetFocusedControl()


def same(one, other) -> bool:
    return auto.ControlsAreSame(one, other)


def _kind(ctrl) -> str:
    return (ctrl.ControlTypeName or "").removesuffix("Control")


def _inside(inner, outer, levels) -> bool:
    """Whether `inner` is this control, or stands at most so many levels under it."""
    for _ in range(levels + 1):
        if not inner:
            return False
        if same(inner, outer):
            return True
        inner = inner.GetParentControl()
    return False


def has_keyboard(ctrl, kind):
    """Whether letters arrive in this control now: True, False, or None when nobody says. A field that is a window for Windows costs microseconds,
    one that the program draws about a millisecond; both are asked before each key."""
    try:
        handle = getattr(ctrl, "NativeWindowHandle", 0)
        if handle and kind == "Edit" and front.WINDOWS.typed_into(handle):
            return True
        there = focused()
        if kind in _WITH_FIELD:
            return there and _kind(there) == "Edit" and _inside(there, ctrl, 3) or bool(handle and front.WINDOWS.typed_into(handle, True) and not front.WINDOWS.typed_into(handle))
        return there and same(there, ctrl)
    except Exception:  # noqa: BLE001
        return None


def _is_words(ctrl) -> bool:
    return _read(lambda: ctrl.ControlTypeName) == "TextControl"


def _window_of(ctrl) -> int:
    """The window around a control. 0: it has none that Windows knows."""
    for _ in range(64):
        if not ctrl:
            break
        handle = getattr(ctrl, "NativeWindowHandle", 0)
        if handle:
            return front.WINDOWS.around(handle)
        ctrl = ctrl.GetParentControl()
    return 0


def _bounded_action(fn, what: str):
    """Run one pattern action with the action timeout. Returns (result, timeout_error_dict|None)."""
    r = _run_bounded(fn, _ACTION_TIMEOUT_S)
    if r is _TIMEOUT_SENTINEL:
        return None, {"error": _timeout_note(what)}
    return r, None


class Look:
    """With what an act is watched, and afterwards what was seen. This one is for a control that a walk through the window has found."""

    def __init__(self, ctrl=None, root=None, found=None):
        self.root, self.found, self.control = root, found or {}, ctrl
        self.window, self.apart, self.controls, self.watch, self.meant = 0, 0, [], None, None
        self.pid = self.target = 0
        self.line = None

    brings = False      # the act gives the control the keyboard, and with it brings its window to the front
    real = True         # the real mouse and keyboard may be used when the control has no other way
    done = None         # what should become true; None: any change
    limit = changes.LIMIT_S
    every = None        # how often `deeper` is asked while nothing was seen; None: only before the answer that nothing changed

    def begin(self):
        """What has to be asked of the program, on the thread that may take its time."""
        self.apart = int(getattr(self.control, "NativeWindowHandle", 0) or 0)
        self.controls = [*([] if self.apart and self.window else [self.control]), *self.found.get("telling", ())]

    def home(self):
        """The window in which the control stands. 0 when it cannot be found."""
        return self.target

    def sure(self, so="nothing was done", clicked=False):
        """The last look at the control, right before the act. The search, the question what the control can do, and the first look at the window
        take their time, and meanwhile a list can be sorted and a button get another meaning. Raises Refused, with `so` in the answer."""
        no = self.meant and self.meant.changed(clicked=clicked)
        if no:
            raise Refused(f"{no}; {so}. Look again before you go on.")
        if self.line is not None and not _read(lambda: _inside(self.control, self.line, 40)):
            raise Refused(f"The control no longer belongs to the selected row. {so.capitalize()}.")
        self.target = _read(lambda: _window_of(self.control)) or 0
        if self.window:
            if not front.WINDOWS.exists(self.window) or self.pid != front.WINDOWS.process(self.window) or self.target and self.target != front.WINDOWS.around(self.window):
                raise Refused(f"the control is no longer in the chosen window; {so}")
            if not front.WINDOWS.enabled(self.window):
                raise Refused(f"a dialog holds this window now; {so}")
        (SHARE.bringing if self.brings else SHARE.controls)(self.target or self.window)

    def eyes(self):
        def reader(control, before=None):
            def read():
                return uia_rows.state(control.Element)
            read.before = before
            return read
        told = self.found.get("told", ())
        return [*map(reader, self.controls[:len(self.controls) - len(told)]), *map(reader, self.found.get("telling", ()), told)]

    def deeper(self) -> bool:
        """In a program that draws its controls itself: are there other controls than before? WPF reports nothing when a line is added to a list."""
        if not self.found or self.found["more"] or self.found["took"] > 1 or len(self.watch.before) > self.found["nodes_scanned"] / 2:
            return False
        return _find_controls(self.root)["kinds"] != self.found["kinds"]


def _act_and_look(act, what: str, look, done=None, limit=None, held=True):
    """Do it once and come back as soon as something has changed (utils/changes.py). The library's own fixed half second is switched off with
    waitTime=0 at each call. Returns (result, timeout_error_dict|None); what was seen is in look.watch. The result of a call that a dialog holds
    is None; `held` False: wait for it all the same."""
    both, term = [f for f in (done, look.done) if f], Term()

    def work():
        look.begin()
        with changes.Watch(look.window, look.eyes(), look.apart, look.found.get("frames")) as look.watch:
            look.watch.sent = lambda: term.begun
            return look.watch.run(act, both and (lambda: all([f() for f in both])), limit or look.limit, _ACTION_TIMEOUT_S, look.deeper, look.every, held)
    # The watch ends by itself; the bound is for a window that does not even answer when it is looked at.
    result = _run_bounded(work, _ACTION_TIMEOUT_S + min(2, _ACTION_TIMEOUT_S), term=term)
    watch = look.watch
    if watch and watch.trouble:      # also when the look after it has hung
        if not isinstance(watch.trouble[0], Late):
            raise watch.trouble[0]
    elif watch and (watch.returned or result is not _TIMEOUT_SENTINEL and watch.held):
        return None if result is _TIMEOUT_SENTINEL else result, None
    return None, {"error": _timeout_note(what) if term.begun else _SILENT}


def _do(how, sure):
    """The act itself. Right before it the last look at the control, and then whether somebody still waits for it."""
    sure()
    HANDS.act(look=True)
    return how()


_NOT_SEEN = (f"No change was seen in the window within {changes.LIMIT_S:g} s. It was done once: the program may need longer, or it had no effect. "
             "Look before you do it again.")
ONLY_IDLE = (f"Within {changes.LIMIT_S:g} s only something changed that also changes by itself, such as a clock. It was done once: the program may need "
             "longer, or it had no effect. Look before you do it again.")


def _in_words(was, now) -> str:
    """One control that is different: saved 1 (was: not saved)."""
    (old, usable), (new, usable_now) = was or ("", True), now or ("", True)
    old, new = uia_rows.short(old, 40), uia_rows.short(new, 60)
    if not now or not was:
        return f"{'new' if now else 'gone'}: {new or old}" if new or old else ""
    return f"{new or 'nothing'} (was: {old or 'nothing'})" if old != new else f"{new}: {'can' if usable_now else 'cannot'} be used now" if usable != usable_now and new else ""


def _told(watch) -> dict:
    """What the answer of an act says about its effect. Nothing when there was nothing to look at."""
    if watch is None or watch.changed is None:
        return {}
    out, rows = {"changed": watch.changed}, [] if watch.closed else watch.different
    rows = [words for words in (_in_words(was, now) for idle, was, now in rows if idle != watch.changed) if words]
    if rows:
        out["what"] = rows[:3] + ([f"and {len(rows) - 3} more"] if len(rows) > 3 else [])
    if not watch.changed:
        out["advice"] = ONLY_IDLE if rows else _NOT_SEEN
    if watch.opened:
        out["opened"] = [front.names(handle) for handle in watch.opened[:3]]
    if watch.closed:
        out["closed"] = True
    return out


def _click_center(ctrl, rect, arrangement, look):
    """A click with the mouse on the middle of a control that cannot be invoked. What lies there is asked twice: before the pointer moves, and right
    before the button goes down, because a menu may have opened under the pointer or the list have moved on."""
    from ai_computer_control.utils import pointer
    x, y, window = (rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2, _read(lambda: _window_of(ctrl)) or 0

    if window:
        SHARE.real(window)

    def free():
        if not window:
            return {"error": "The control is not there or its window is unknown. Nothing was clicked."}
        if not front.WINDOWS.enabled(window):
            return {"error": "a dialog holds this window: it would not take the click; nothing was clicked"}
        there = front.WINDOWS.under(x, y)
        if there != window:
            return {"error": "another window lies over this control and would get the click; nothing was clicked", "in_front": front.names(there),
                    "hint": f"focus_window(handle={window}) brings its window to the front; then do it again"}

    def sure(at_x, at_y):
        no = free()
        if no:
            return no
        look.sure("nothing was clicked", clicked=True)
        no = _hit(ctrl, at_x, at_y)
        return no and {"error": f"{no}; nothing was clicked", "hint": "Look at the window. If the place is right all the same, mouse_click clicks on it."}
    no = free()
    return {"ok": False, **no} if no else pointer.click(x, y, arrangement=arrangement, sure=sure)


def at_point(x, y):
    """The control that the program shows at this place."""
    return auto.ControlFromPoint(x, y)


# These do something of their own when they are clicked, also inside of another control: the Delete button in a line of a list.
_OWN = frozenset({"Button", "SplitButton", "CheckBox", "RadioButton", "Hyperlink", "ComboBox", "ListItem", "TreeItem", "TabItem", "MenuItem", "Slider", "Edit", "DataItem", "Spinner"})


def _hit(ctrl, x, y):
    """A frame alone cannot identify the control under the pointer."""
    try:
        inner = there = at_point(x, y)
        if not there or _the_desktop(getattr(there, "NativeWindowHandle", 0)):
            return "the window does not say what is at this place"
        whole = _kind(ctrl) in _WITH_FIELD | {"SplitButton"}      # the button of a list that drops down is a part of it
        for _ in range(12):
            if not inner:
                break
            if same(inner, ctrl):
                return None
            if not whole and _kind(inner) in _OWN:
                there = inner
                break
            inner = inner.GetParentControl()
        return f"{_called(there)} is at this place"
    except Exception:  # noqa: BLE001
        return "the window does not say what is at this place"


def _the_desktop(handle) -> bool:
    """The desktop itself, in which all windows of all programs stand."""
    return bool(handle) and front.WINDOWS.class_name(handle) == "#32769"


def _called(control) -> str:
    kind, name = _read(lambda: control.ControlTypeName) or "", _read(lambda: control.Name) or ""
    return f"{kind.removesuffix('Control')} {uia_rows.short(name, 60)}".strip() or "another control"


def _read(getter):
    """What it returns, None when it cannot be read."""
    try:
        return getter()
    except Exception:  # noqa: BLE001
        return None


# What changes a control itself: where it is found, how it is done, how the state reads, and which state is wanted.
_SWITCHES = {
    "toggle": ("GetTogglePattern", lambda p: lambda: p.Toggle(waitTime=0), lambda p: ("off", "on", "mixed")[p.ToggleState], lambda before, now: now not in (None, before)),
    "expand": ("GetExpandCollapsePattern", lambda p: lambda: p.Expand(waitTime=0),
               lambda p: ("collapsed", "expanded", "partly expanded", "leaf")[p.ExpandCollapseState], lambda before, now: now == "expanded"),
    "select": ("GetSelectionItemPattern", lambda p: lambda: p.Select(waitTime=0), lambda p: "selected" if p.IsSelected else "not selected", lambda before, now: now == "selected"),
}


def _switch(act: str, ctrl, name, how, state, wanted, info: dict, look) -> dict:
    """toggle, expand and select: what they change is read from the control itself."""
    def first():
        pattern = _read(lambda: getattr(ctrl, name)())
        return pattern, pattern and _read(lambda: state(pattern))
    found, tmo = _bounded_action(first, "reading the control")
    if tmo:
        return {"error": _SILENT, "control": info}
    pattern, before = found
    if pattern is None:
        return {"error": f"control does not support {act}", "control": info,
                "hint": "fall back to clicking 'center' with mouse_click"}

    def after():
        """How it is now, None when it does not say so soon."""
        now = _run_bounded(lambda: _read(lambda: state(pattern)), min(_STATE_S, _ACTION_TIMEOUT_S))
        return None if now is _TIMEOUT_SENTINEL else now
    done = (lambda: wanted(before, _read(lambda: state(pattern)))) if before is not None else None

    def do():
        _do((_read(partial(_turned, ctrl)) if act == "select" and _kind(ctrl) == "TabItem" else None) or how(pattern), look.sure)
        if act == "select" and _read(lambda: _kind(ctrl)) == "RadioButton" and _read(lambda: state(pattern)) == "not selected":
            # WinForms says yes to the choice of a round button and does nothing. What a click on it does is its other way, and to choose it twice is to choose it once.
            old = _read(lambda: ctrl.GetLegacyIAccessiblePattern())
            _ = old and _do(partial(old.DoDefaultAction, waitTime=0), look.sure)
        elif act == "select":
            _read(lambda: _told_of(ctrl, _kind(ctrl), look.sure))
    try:
        _, tmo = _act_and_look(do, f"{act.capitalize()}()", look, done)
    except Refused:
        raise
    except Exception as e:  # noqa: BLE001
        now = after()
        return {**_broken_off(e, info), **({"state": now} if now else {})}
    if tmo:
        return {**tmo, "control": info}
    out = {"success": True, "action": act, "control": info, **_told(look.watch)}
    now = after() if done else None
    if now:
        out.update(changed=now != before, state=now)
        if wanted(before, now):      # or it was so already
            out.pop("advice", None)
        elif not out["changed"]:
            out.setdefault("advice", _NOT_SEEN)
    elif done:
        out["note"] = "the control did not say how it is now"
    return out


def _broken_off(e, info: dict) -> dict:
    """The control answered with an error to what was done to it. That is no proof that nothing happened: a program's own code can do its work and
    fail afterwards. So nothing is done a second time in another way, and nobody is advised to."""
    if getattr(e, "hresult", None) == _OFF:
        return {"error": "the control cannot be used now: it is switched off, or a dialog holds its window. Nothing was done.", "control": info}
    return {"error": f"the control broke off the press ({type(e).__name__}: {e}). It may have arrived all the same: look before you press it again.",
            "control": info}


def _perform(act: str, ctrl, text: str, info: dict, look=None) -> dict:
    """Carry out `act` on the resolved control. Every COM action is bounded (a hung window must not
    freeze the server); exceptions propagate to the caller's handler."""
    HANDS.sleep(0)      # the search took its time: the person may have pressed the stop key meanwhile
    look = look or Look(ctrl)
    try:
        out = _carry_out(act, ctrl, text, info, look)
    except Refused as e:
        return {**e.answer, "control": info}
    if act == "set_value" and out.get("success") and (not SHARE.on or SHARE.desktop) and look.home() and front.WINDOWS.front() == look.home():
        # Enter or more words may follow, and are meant for this field. Its window is in front already, and no person types there with whom the desktop is shared.
        _run_bounded(lambda: _read(lambda: ctrl.HasKeyboardFocus) or _read(lambda: _do(ctrl.SetFocus, lambda: _still_in_front(look))), _STATE_S)
    if act in ("set_value", "focus") and out.get("success"):
        front.expect(look.home)
    return out


def _still_in_front(look):
    """Asked right before the field gets the keyboard: the program took its time to answer, and the person may have gone to another window or taken the desktop back."""
    look.sure()
    if front.WINDOWS.front() != look.home() or SHARE.on and not SHARE.desktop:
        raise Refused("another window is in front now")


def _carry_out(act: str, ctrl, text: str, info: dict, look) -> dict:
    if act in ("invoke", "click"):
        pattern, tmo = _bounded_action(lambda: _read(lambda: ctrl.GetInvokePattern()), "reading the control")
        if tmo:
            return {"error": _SILENT, "control": info}
        try:
            if pattern is None:
                raise NotImplementedError
            _, tmo = _act_and_look(lambda: _do(partial(pattern.Invoke, waitTime=0), look.sure), "Invoke()", look)
        except Refused:
            raise
        except Exception as e:  # noqa: BLE001
            if pattern is None or getattr(e, "hresult", None) == _CANNOT:
                return _click(act, ctrl, info, look)
            return _broken_off(e, info)
        if tmo:
            # Deliberately NOT falling back to a click here: the invoke may have gone through.
            return {**tmo, "control": info}
        # 'verified' means the event was SENT, not that the effect is confirmed; 'changed' tells whether something happened after it.
        return {"success": True, "action": act, "control": info,
                "method": "invoke_pattern", "verified": False, **_told(look.watch)}
    if act == "set_value":
        return _fill(ctrl, text, info, look)
    if act == "focus":
        term, look.brings = Term(), True
        took = _run_bounded(lambda: _do(ctrl.SetFocus, look.sure), _ACTION_TIMEOUT_S, term=term)
        if took is _TIMEOUT_SENTINEL:
            return {"error": _timeout_note("SetFocus()") if term.begun else _SILENT, "control": info}
        return {"error": "the control did not take the keyboard", "control": info} if took is False else {"success": True, "action": act, "control": info}
    if act in _SWITCHES:
        return _switch(act, ctrl, *_SWITCHES[act], info, look)
    return {"error": f"unknown action: {act}", "target": info}


def _click(act: str, ctrl, info: dict, look) -> dict:
    """The mouse, for a control that cannot be invoked. A zero/offscreen rect makes the click a silent no-op, so re-check before clicking."""
    if not look.real:
        raise Refused("only the real mouse can press this control; nothing was done", needs="the real mouse")
    r = None
    try:
        r, tmo = _bounded_action(lambda: ctrl.BoundingRectangle, "BoundingRectangle read")
        if tmo:
            return {**tmo, "control": info}
    except Exception:
        r = None
    # A control on a monitor left of or above the primary has negative coordinates and is as good a target as any.
    here = screens.now()
    empty = (r is None or r.right <= r.left or r.bottom <= r.top
             or here.screens and not here.holding((r.left, r.top, r.right - r.left, r.bottom - r.top)))
    if empty:
        return {"error": "control has empty/offscreen BoundingRectangle; not clicked",
                "control": info}
    try:
        sent, tmo = _act_and_look(lambda: _click_center(ctrl, r, here.number, look), "Click()", look, held=False)
    except Refused:
        raise
    except Exception as e:  # noqa: BLE001
        return _broken_off(e, info)
    if tmo or not sent:
        return {**(tmo or {"error": _timeout_note("Click()")}), "control": info}
    if not sent["ok"]:
        return {**sent, "control": info}
    return {"success": True, "action": act, "control": info, **({"monitor": sent["monitor"]} if "monitor" in sent else {}),
            "method": "mouse_click_fallback", "used": "the real mouse: this control has no other way to be pressed", "verified": False, **_told(look.watch)}


def _fill(ctrl, text: str, info: dict, look) -> dict:
    """set_value: written once, then read back until it stands there."""
    conf = {"confirmed": None, "note": "value set; the read-back timed out, so it could not be confirmed"}
    how, began, sent = {}, time.perf_counter(), HANDS.sent

    def there():
        try:
            conf.update({"note": None, "actual": None, "read_back_via": None, **_confirm_set_value(ctrl, text)})
        except Exception:  # noqa: BLE001
            conf.update(confirmed=None, note="value set; the read-back failed, so it could not be confirmed")
        # What cannot be read back cannot be waited for: the program gets the time that it always had.
        return conf["confirmed"] is True or conf["confirmed"] is None and time.perf_counter() - began > changes.BLIND_S

    try:
        _, tmo = _act_and_look(lambda: how.update(method=_write_value(ctrl, text, look.sure, look.real)), "set_value", look, there, look.done and look.limit or 1.0)
    except front.Moved as e:
        return {**e.answer("only a part of the text was typed into the field." if HANDS.sent > sent else "nothing was typed into the field."), "control": info}
    except Refused:
        raise
    except Exception as e:  # noqa: BLE001
        if getattr(e, "hresult", None) == _OFF:
            raise Refused("the field cannot be written now: it is switched off or only to be read, or a dialog holds its window. Nothing was written") from e
        stands = _run_bounded(lambda: _confirm_set_value(ctrl, text), min(_STATE_S, _ACTION_TIMEOUT_S))
        if stands is _TIMEOUT_SENTINEL or not stands["confirmed"]:      # not tried again in another way: a program may do something at each new text
            holds = f"the field holds {uia_rows.short(stands['actual'], 60)!r}" if stands is not _TIMEOUT_SENTINEL and stands["confirmed"] is False else "what the field holds now cannot be read"
            return {"error": f"the field broke off the writing ({type(e).__name__}: {e}); {holds}. Look before you write it again.", "control": info}
        return {"success": True, "action": "set_value", "control": info, "confirmed": True, "verified": True, "read_back_via": stands["read_back_via"],
                "note": "the program reported an error, but the text stands in the field"}
    if tmo:
        return {**tmo, "control": info}
    if conf["confirmed"] is False:
        return {"success": False, "error": "set_value not confirmed", "expected": text,
                "actual": conf.get("actual"), "read_back_via": conf.get("read_back_via"),
                "method": how.get("method"), "control": info}
    out = {"success": True, "action": "set_value", "control": info, "method": how.get("method"),
           "confirmed": conf["confirmed"], "verified": conf["confirmed"] is True,
           **({"used": "the real keyboard: this field takes text in no other way"} if how.get("method") == "sendkeys" else {})}
    for key in ("note", "read_back_via"):
        if conf.get(key):
            out[key] = conf[key]
    return {**out, **{key: what for key, what in _told(look.watch).items() if key in ("opened", "closed")}}      # it may have asked back


def _has(info, key, words) -> bool:
    return not words or words.lower() in info.get(key, "").lower()


def _words_in(line, words_of) -> list:
    """The name of a line and its first words, with the controls that have them. `words_of` remembers what was asked already."""
    found = []
    for part in filter(None, line or ()):
        if id(part) not in words_of:
            words_of[id(part)] = _read(lambda part=part: part.Name) or ""
        found.append((part, words_of[id(part)]))
    return found


def _near(found, words_of):
    """In how many lines each name or first words stand (uia_rows.often): of a long list those near the ones that were found, as each is asked for its name."""
    lines = found["lines"]
    near = {at for line in found["line_of"] if line for middle in [lines.index(line)] for at in range(max(0, middle - 15), min(len(lines), middle + 16))}
    return uia_rows.often(_words_in(lines[at], words_of) for at in near)


def _runtime_id(ctrl):
    return tuple(_read(lambda: ctrl.GetRuntimeId()) or ())


def _meant(ctrl, info, line, count, words_of, key):
    """What was chosen, as it is known again right before the act (uia_rows.Meant)."""
    known = uia_rows.marks(_words_in(line, words_of), count)
    return uia_rows.Meant(ctrl.Element, info.get("type", "").removesuffix("Control"), info.get("automation_id", ""), info.get("name", ""), _actionable_state(ctrl)[0],
                          [(part.Element, words) for part, words in known], key or _runtime_id(ctrl))


# What the last answers have listed, by window and question: a number only means something in the list that it was read from.
_offers = {}


def _keep_offer(question, offer, offers=_offers):
    offers.pop(question, None)
    if offer:
        offers[question] = offer
        if len(offers) > 8:
            del offers[next(iter(offers))]


@mcp.tool(audit=True)
def ui_invoke(action: str = "invoke", name: str | None = None, control_type: str | None = None,
              automation_id: str | None = None, window_title: str | None = None, text: str = "",
              nth: int | None = None) -> dict:
    """Act on a control matching the given selectors (the first ACTIONABLE match unless `nth` is given).

    Enabled, on-screen matches are preferred. Several matches are listed ('candidates'): choose with `nth` or
    tighter selectors.

    Args:
        action: invoke | click | set_value | focus | toggle | expand.
        name/control_type/automation_id/window_title: selectors (see ui_find).
        text: value for action="set_value".
        nth: Its number in the last answer's 'candidates'. If they have changed, nothing is done.

    Returns 'success' and the control, or an error (with its center for a pixel fallback), as soon as something
    changed in the window ('what'). 'changed' false (nothing seen within 1.5 s), or an error that says it may already
    have arrived: look before you repeat it. set_value adds 'confirmed' (null = no readable value).
    """
    if not _AVAILABLE:
        return _unavailable()
    # b2-P2: selector 全空会静默匹配一切 —— 显式要求至少一个定位条件
    if not any([name, control_type, automation_id, window_title]):
        return {"error": "至少提供 name / control_type / automation_id / window_title 之一作为定位条件"}
    root = _run_bounded(_root, _READ_TIMEOUT_S, window_title)
    if root is _TIMEOUT_SENTINEL:
        return {"error": _SILENT}
    if root is None:
        return {"error": "window not found", "searched": window_title,
                "hint": "use wait_for_window(title) if the app was just launched"}
    found, err = _locate(root, name=name, control_type=control_type,
                         automation_id=automation_id, max_results=_CANDIDATE_CAP, before_act=True)  # the ONLY tree walk
    if err:
        return err
    report = _walk_report(found)
    if not found["controls"]:
        out = {"error": "no control matched the selectors", **report}
        limitation = _browser_accessibility_status(root, found["nodes_scanned"], found["control_types"])
        if limitation:
            for key in ("accessibilityLimited", "reason", "observedNodes", "fallback", "hint"):
                if key in limitation:
                    out[key] = limitation[key]
        return out

    # Rank: enabled + on-screen first (stable within each group), then the rest. The property reads run
    # bounded (one worker call) so a window that stalls after the walk cannot block the server.
    handle, pid = found.get("window", 0), found.get("pid", 0)
    if _the_desktop(handle):
        return {"error": "No application window was selected. Nothing was done."}
    question, words_of = (handle, pid, name, control_type, automation_id), {}

    def _rank_and_describe():
        ranked, count = [], _near(found, words_of)
        for c, line in zip(found["controls"], found["line_of"]):
            enabled, offscreen, empty = _actionable_state(c)
            ranked.append((c, enabled and not offscreen and not empty, line))
        ranked.sort(key=lambda t: (not t[1], action.lower() == "set_value" and _is_words(t[0])))      # a field before the words beside it
        total, many = len(ranked), len(ranked) > 1 or found["more"]
        try:
            idx = int(nth or 0)
        except (TypeError, ValueError):
            idx = 0
        rows = [_node(c, include_state=True) for c, *_ in ranked] if many or nth is not None else []
        matches = [(row.get("type"), row.get("automation_id"), row.get("name"), uia_rows.marks(_words_in(line, words_of), count), c)
                   for row, (c, _, line) in zip(rows, ranked)]
        offer = uia_rows.numbered(matches, count, _runtime_id)
        was = _offers.get(question)
        if nth is not None and not uia_rows.as_listed(was, offer):
            raise Refused(("these are not the controls that the last answer listed" if was else "nth counts in the list of an answer, and there was none before for this")
                          + "; nothing was done. Choose from this list.", matched_count=total, candidates=[dict(row, nth=i) for i, row in enumerate(rows)], offer=offer)
        if not (0 <= idx < total):
            return ranked, total, idx, None, [], None, None
        ctrl, _, line = ranked[idx]
        info = {key: what for key, what in rows[idx].items() if key not in ("enabled", "offscreen")} if rows else _node(ctrl)      # the one that was compared with the list
        if not (_has(info, "name", name) and _has(info, "type", control_type) and info.get("automation_id", "") == (automation_id or info.get("automation_id", ""))):
            raise Refused("the control has changed while the window was read; nothing was done. Look again before you go on.")
        meant = _meant(ctrl, info, line, count, words_of, offer[idx][-1] if offer else None)
        return ranked, total, idx, info, [dict(row, nth=i) for i, row in enumerate(rows)] if many else [], meant, offer
    try:
        rd = _run_bounded(_rank_and_describe, _READ_TIMEOUT_S)
    except Refused as e:
        _keep_offer(question, e.answer.pop("offer", None))
        return {**e.answer, **report}
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}", **report}
    if rd is _TIMEOUT_SENTINEL:
        return {"error": "UIA property read timed out (>%ds); the window may be unresponsive" % _READ_TIMEOUT_S,
                "window": _window_identity(root), **report}
    ranked, total, idx, info, candidates, meant, offer = rd
    if info is None:
        return {"error": f"nth={nth} out of range (0..{total - 1})", "matched_count": total, **report}
    if offer:
        _keep_offer(question, offer)
    ctrl, actionable, line = ranked[idx]
    extra = {}
    if total > 1 or found["more"]:
        extra["matched_count"] = total
        if found["more"]:
            extra["matched_more"] = True   # capped at _CANDIDATE_CAP: at least this many
        extra["candidates"] = candidates
        extra["note"] = (f"{total}{'+' if found['more'] else ''} controls matched; this is nth={idx}. "
                         f"Pass `nth` or tighter selectors (automation_id / control_type) to choose another.")
    refused = action.lower() in ("invoke", "click") and info.get("type", "").removesuffix("Control") in final.PRESSED and final.unsaid(info.get("name", ""), name)
    if not refused and action.lower() in ("invoke", "click") and final.answers(info.get("name", "")):
        under = _run_bounded(lambda: _read(lambda: final.unsaid_answer(types.SimpleNamespace(name=info["name"]), uia_rows.sheet(handle, True)[0], "")), _READ_TIMEOUT_S)
        refused = under if under is not _TIMEOUT_SENTINEL else {"error": _SILENT}
        if refused and refused.get("answers"):
            refused["error"] = f"this answers a question about '{refused['answers']}'. Nothing was pressed. If that is what the person wants, use ui_step with answers='{refused['answers']}'."
    if refused:
        return {**refused, "control": info, **extra, **report}
    if not actionable:
        extra["warning"] = "the chosen control is disabled or offscreen; the action may have no effect"
    if report["truncated"]:
        extra["truncated"] = True
        extra["truncated_by"] = report["truncated_by"]
    try:
        look = Look(ctrl, root, found)
        look.window, look.pid, look.line = handle, pid, line and line[0]
        look.meant = meant
        out = _perform(action.lower(), ctrl, text, info, look)
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}", "control": info, **extra,
                "hint": "fall back to clicking 'center' with mouse_click"}
    for k, v in extra.items():
        out.setdefault(k, v)
    return out
