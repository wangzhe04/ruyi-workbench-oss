"""UI Automation accessibility-tree tools — reliable native-app control by semantics, not pixels.

Requires the pure-Python `uiautomation` package (pulls in `comtypes`). If it is not present, the
tools load but return a clear install hint instead of crashing server startup. "Semantic-first,
pixel-fallback": every located control also returns its center point so callers can click it.
"""

import contextvars
import sys
import time

from ai_computer_control.server import mcp
from ai_computer_control.utils import changes, front, screens, uia_rows
from ai_computer_control.utils.hands import HANDS, adopt

try:
    import uiautomation as auto  # type: ignore
    adopt(sys.modules.get("uiautomation.uiautomation"))   # its clicks and keys carry Ruyi's signature and obey the stop key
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

import threading

_MAX_NODES = 5000          # tree-walk node cap shared by ui_find / ui_invoke
_DEFAULT_DEPTH = 8         # default tree depth for ui_find / ui_invoke (kept identical on purpose)
_CANDIDATE_CAP = 10        # ui_invoke: how many matches it collects to report ambiguity
_ACTION_TIMEOUT_S = 10     # bound for a single pattern action (Invoke/SetValue/Toggle/...)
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


def _run_bounded(fn, timeout, *args, **kwargs):
    """Run fn in a daemon thread, join with `timeout` seconds.

    Returns the fn result, raises any exception fn raised, or returns _TIMEOUT_SENTINEL on timeout.
    COM safety: uiautomation/comtypes need CoInitialize on each worker thread; we do it here so
    tree walks and pattern actions can run on a worker thread (pywin32 is a hard dependency).
    The thread belongs to the same tool call as the caller: a stop key pressed since the call began ends its waits too.
    """
    holder = {}
    context = contextvars.copy_context()

    def _run():
        co_inited = False
        try:
            try:
                import pythoncom
                pythoncom.CoInitialize()
                co_inited = True
            except Exception:
                pass
            holder["r"] = context.run(fn, *args, **kwargs)
        except BaseException as e:  # noqa: BLE001 — Stopped (the person pressed the stop key) is no Exception
            holder["e"] = e
        finally:
            if co_inited:
                try:
                    import pythoncom
                    pythoncom.CoUninitialize()
                except Exception:
                    pass
    t = threading.Thread(target=_run, daemon=True)
    t.start()
    end = time.monotonic() + timeout
    while t.is_alive() and time.monotonic() < end:
        t.join(min(0.05, max(0.0, end - time.monotonic())))
        HANDS.sleep(0)      # the person pressed the stop key: nobody waits for a window that does not answer
    if t.is_alive():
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
    """Identity block for a resolved root; each property read is guarded (stale controls raise)."""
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
    window = before_act and _read(lambda: root.NativeWindowHandle) or 0
    frames = changes.WINDOWS.frames(window) if window and changes.WINDOWS else {}

    def stop() -> bool:
        return st["more"] or st["node_cap"]

    def walk(ctrl, depth, inside=""):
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
            walk(ch, depth + 1, tp)

    began = time.perf_counter()
    walk(root, 0)
    return {"controls": controls, "took": time.perf_counter() - began, "control_types": control_types, "nodes_scanned": st["nodes"],
            "more": st["more"], "node_cap": st["node_cap"], "depth_cut": st["depth_cut"],
            "skipped_offscreen": st["offscreen"], "skipped_disabled": st["disabled"], "kinds": kinds, "telling": telling,
            "told": told, "frames": frames}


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
        name: Substring of the control name (case-insensitive).
        control_type: Substring of the control type, e.g. "Button", "Edit".
        automation_id: Exact automation id.
        window_title: Substring of the window title; omit for the foreground window.
        max_results: Stop after this many matches.
        max_depth: Tree depth limit (default 8).
        visible_only: Skip offscreen / zero-size controls.
        enabled_only: Skip disabled controls.

    Returns:
        dict with 'matches': [{name,type,automation_id,center}] (click via center; disabled -> enabled:false,
        offscreen -> offscreen:true), 'nodes_scanned', and 'truncated' (+ 'truncated_by') when a limit cut the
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
        matches = _run_bounded(lambda: [_node(c, include_state=True) for c in found["controls"]],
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
        pass
    value, source = _read_back_value(ctrl)
    if value is None:
        return {"confirmed": None,
                "note": "value set; the control does not expose a readable value, so it could not be confirmed"}
    a, b = _norm_text(value), _norm_text(text)
    if source == "text_pattern":  # document ranges often carry a trailing newline
        a, b = a.rstrip("\n"), b.rstrip("\n")
    if a == b:
        return {"confirmed": True, "read_back_via": source}
    return {"confirmed": False, "read_back_via": source, "actual": value}


def _write_value(ctrl, text: str) -> str:
    """Set a control's value; returns the method used. Runs bounded (see _perform)."""
    try:
        ctrl.GetValuePattern().SetValue(text, waitTime=0)
        return "value_pattern"
    except Exception:
        pass
    HANDS.sleep(0)      # the first way can take long before it fails: the person may have pressed the stop key meanwhile
    if _is_words(ctrl):      # keys would go into whatever field of this window has the keyboard
        raise ValueError("these are only words and no field; nothing was written")
    # No ValuePattern: prefer a non-keystroke setter (no SendKeys syntax parsing, so
    # braces/parens in JSON/code/paths are not corrupted).
    try:
        ctrl.GetLegacyIAccessiblePattern().SetValue(text, waitTime=0)
        return "legacy_accessible"
    except Exception:
        pass
    HANDS.sleep(0)
    # SendKeys fallback: escape braces in the VALUE only, NOT the select-all literal.
    safe = text.replace("{", "{{}").replace("}", "{}}")
    ctrl.SetFocus()
    with front.kept(_window_of(ctrl)):      # Ctrl+A and the text would replace what stands in the window that happens to be in front
        ctrl.SendKeys("{Ctrl}a" + safe, waitTime=0)
    return "sendkeys"


def _is_words(ctrl) -> bool:
    return _read(lambda: ctrl.ControlTypeName) == "TextControl"


def _window_of(ctrl) -> int:
    """The window around a control. 0: it has none that Windows knows."""
    while ctrl:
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
        self.window, self.apart, self.controls, self.watch = 0, 0, [], None

    done = None         # what should become true; None: any change
    limit = changes.LIMIT_S
    every = None        # how often `deeper` is asked while nothing was seen; None: only before the answer that nothing changed

    def begin(self):
        """What has to be asked of the program, on the thread that may take its time."""
        self.window, self.apart = (int(getattr(control, "NativeWindowHandle", 0) or 0) for control in (self.root, self.control))
        if self.window and front.WINDOWS.class_name(self.window) == "#32769":      # the desktop itself, with all windows of all programs
            self.window = 0
        self.controls = [*([] if self.apart and self.window else [self.control]), *self.found.get("telling", ())]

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
    both = [f for f in (done, look.done) if f]

    def work():
        look.begin()
        with changes.Watch(look.window, look.eyes(), look.apart, look.found.get("frames")) as look.watch:
            return look.watch.run(act, both and (lambda: all([f() for f in both])), limit or look.limit, _ACTION_TIMEOUT_S, look.deeper, look.every, held)
    # The watch ends by itself; the bound is for a window that does not even answer when it is looked at.
    result = _run_bounded(work, _ACTION_TIMEOUT_S + min(2, _ACTION_TIMEOUT_S))
    watch = look.watch
    if not (watch and (watch.returned or result is not _TIMEOUT_SENTINEL and watch.opened)):
        return None, {"error": _timeout_note(what)}
    return None if result is _TIMEOUT_SENTINEL else result, None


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


def _click_center(rect, arrangement, window=0):
    """A click with the mouse on the middle of a control that cannot be invoked. Not through another window that lies over it."""
    from ai_computer_control.utils import pointer
    x, y = (rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2
    if window and not front.WINDOWS.enabled(window):
        return {"ok": False, "error": "a dialog holds this window: it would not take the click; nothing was clicked"}
    there = front.WINDOWS.under(x, y) if window else 0
    # A list that has dropped down belongs to the window; a dialog of the same program would get the click like any other window.
    if there and there != window and (front.WINDOWS.root(there) != front.WINDOWS.root(window) or front.framed(there)):
        return {"ok": False, "error": "another window lies over this control and would get the click; nothing was clicked", "in_front": front.names(there),
                "hint": f"focus_window(handle={window}) brings its window to the front; then do it again"}
    return pointer.click(x, y, arrangement=arrangement)


def _read(getter):
    """What it returns, None when it cannot be read."""
    try:
        return getter()
    except Exception:  # noqa: BLE001
        return None


# What changes a control itself: where it is found, how it is done, how the state reads, and which state is wanted.
_SWITCHES = {
    "toggle": ("GetTogglePattern", lambda p: p.Toggle(waitTime=0), lambda p: ("off", "on", "mixed")[p.ToggleState], lambda before, now: now not in (None, before)),
    "expand": ("GetExpandCollapsePattern", lambda p: p.Expand(waitTime=0),
               lambda p: ("collapsed", "expanded", "partly expanded", "leaf")[p.ExpandCollapseState], lambda before, now: now == "expanded"),
    "select": ("GetSelectionItemPattern", lambda p: p.Select(waitTime=0), lambda p: "selected" if p.IsSelected else "not selected", lambda before, now: now == "selected"),
}


def _switch(act: str, pattern, how, state, wanted, info: dict, look) -> dict:
    """toggle, expand and select: what they change is read from the control itself."""
    before = _read(lambda: state(pattern))
    done = (lambda: wanted(before, _read(lambda: state(pattern)))) if before is not None else None
    try:
        _, tmo = _act_and_look(lambda: how(pattern), f"{act.capitalize()}()", look, done)
    except Exception as e:  # noqa: BLE001
        now = _read(lambda: state(pattern))
        return {**_broken_off(e, info), **({"state": now} if now else {})}
    if tmo:
        return {**tmo, "control": info}
    out = {"success": True, "action": act, "control": info, **_told(look.watch)}
    now = _read(lambda: state(pattern)) if done else None
    if now:
        out.update(changed=now != before, state=now)
        if wanted(before, now):      # or it was so already
            out.pop("advice", None)
        elif not out["changed"]:
            out.setdefault("advice", _NOT_SEEN)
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
    look = look or Look(ctrl)
    HANDS.sleep(0)      # the search took its time: the person may have pressed the stop key meanwhile
    if act in ("invoke", "click"):
        pattern, tmo = _bounded_action(lambda: _read(lambda: ctrl.GetInvokePattern()), "reading the control")
        if tmo:
            return {"error": "the control did not answer; nothing was done", "control": info}
        try:
            if pattern is None:
                raise NotImplementedError
            _, tmo = _act_and_look(lambda: pattern.Invoke(waitTime=0), "Invoke()", look)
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
        _, tmo = _bounded_action(lambda: ctrl.SetFocus(), "SetFocus()")
        return {**tmo, "control": info} if tmo else {"success": True, "action": act, "control": info}
    if act in _SWITCHES:
        name, *switch = _SWITCHES[act]
        pattern, tmo = _bounded_action(lambda: _read(lambda: getattr(ctrl, name)()), "reading the control")
        if tmo:
            return {"error": "the control did not answer; nothing was done", "control": info}
        if pattern is None:
            return {"error": f"control does not support {act}", "control": info,
                    "hint": "fall back to clicking 'center' with mouse_click"}
        return _switch(act, pattern, *switch, info, look)
    return {"error": f"unknown action: {act}", "target": info}


# The accessibility interface itself says that the control does not know how: then it has not been pressed. E_NOTIMPL and "invalid operation" say
# nothing of the kind: they are what .NET makes of NotImplementedException and InvalidOperationException in the program's own code.
_CANNOT = -2147220988       # not supported
_OFF = -2147220992          # element not enabled


def _click(act: str, ctrl, info: dict, look) -> dict:
    """The mouse, for a control that cannot be invoked. A zero/offscreen rect makes the click a silent no-op, so re-check before clicking."""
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
        sent, tmo = _act_and_look(lambda: _click_center(r, here.number, look.window), "Click()", look, held=False)
    except Exception as e:  # noqa: BLE001
        return _broken_off(e, info)
    if tmo or not sent:
        return {**(tmo or {"error": _timeout_note("Click()")}), "control": info}
    if not sent["ok"]:
        return {**sent, "control": info}
    return {"success": True, "action": act, "control": info, **({"monitor": sent["monitor"]} if "monitor" in sent else {}),
            "method": "mouse_click_fallback", "verified": False, **_told(look.watch)}


def _fill(ctrl, text: str, info: dict, look) -> dict:
    """set_value: written once, then read back until it stands there."""
    conf = {"confirmed": None, "note": "value set; the read-back timed out, so it could not be confirmed"}
    how, began, sent = {}, time.perf_counter(), HANDS.sent

    def there():
        try:
            conf.update(note=None, **{**{"actual": None, "read_back_via": None}, **_confirm_set_value(ctrl, text)})
        except Exception:  # noqa: BLE001
            conf.update(confirmed=None, note="value set; the read-back failed, so it could not be confirmed")
        # What cannot be read back cannot be waited for: the program gets the time that it always had.
        return conf["confirmed"] is True or conf["confirmed"] is None and time.perf_counter() - began > changes.BLIND_S

    try:
        _, tmo = _act_and_look(lambda: how.update(method=_write_value(ctrl, text)), "set_value", look, there, look.done and look.limit or 1.0)
    except front.Moved as e:
        return {**e.answer("only a part of the text was typed into the field." if HANDS.sent > sent else "nothing was typed into the field."), "control": info}
    if tmo:
        return {**tmo, "control": info}
    if conf["confirmed"] is False:
        return {"success": False, "error": "set_value not confirmed", "expected": text,
                "actual": conf.get("actual"), "read_back_via": conf.get("read_back_via"),
                "method": how.get("method"), "control": info}
    out = {"success": True, "action": "set_value", "control": info, "method": how.get("method"),
           "confirmed": conf["confirmed"], "verified": conf["confirmed"] is True}
    for key in ("note", "read_back_via"):
        if conf.get(key):
            out[key] = conf[key]
    return {**out, **{key: what for key, what in _told(look.watch).items() if key in ("opened", "closed")}}      # it may have asked back


@mcp.tool(audit=True)
def ui_invoke(action: str = "invoke", name: str | None = None, control_type: str | None = None,
              automation_id: str | None = None, window_title: str | None = None, text: str = "",
              nth: int = 0) -> dict:
    """Act on a control matching the given selectors (the first ACTIONABLE match unless `nth` is given).

    Enabled, on-screen matches are preferred. Several matches are listed ('candidates'): choose with `nth` or
    tighter selectors.

    Args:
        action: invoke | click | set_value | focus | toggle | expand.
        name/control_type/automation_id/window_title: selectors (see ui_find).
        text: value for action="set_value".
        nth: 0-based index into the ordered matches (actionable first).

    Returns 'success' and the control, or an error (with its center for a pixel fallback), as soon as something
    changed in the window ('what'). 'changed' false (nothing seen within 1.5 s), or an error that says it may already
    have arrived: look before you repeat it. set_value adds 'confirmed' (null = no readable value).
    """
    if not _AVAILABLE:
        return _unavailable()
    # b2-P2: selector 全空会静默匹配一切 —— 显式要求至少一个定位条件
    if not any([name, control_type, automation_id, window_title]):
        return {"error": "至少提供 name / control_type / automation_id / window_title 之一作为定位条件"}
    root = _root(window_title)   # the ONLY root resolution for this call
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
    def _rank_and_describe():
        ranked = []
        for c in found["controls"]:
            enabled, offscreen, empty = _actionable_state(c)
            ranked.append((c, enabled and not offscreen and not empty))
        ranked.sort(key=lambda t: (not t[1], action.lower() == "set_value" and _is_words(t[0])))      # a field before the words beside it
        total = len(ranked)
        try:
            idx = int(nth)
        except (TypeError, ValueError):
            idx = 0
        if not (0 <= idx < total):
            return ranked, total, idx, None, []
        return (ranked, total, idx, _node(ranked[idx][0]),
                [dict(_node(c, include_state=True), nth=i) for i, (c, _a) in enumerate(ranked[:5])]
                if total > 1 or found["more"] else [])
    try:
        rd = _run_bounded(_rank_and_describe, _READ_TIMEOUT_S)
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}", **report}
    if rd is _TIMEOUT_SENTINEL:
        return {"error": "UIA property read timed out (>%ds); the window may be unresponsive" % _READ_TIMEOUT_S,
                "window": _window_identity(root), **report}
    ranked, total, idx, info, candidates = rd
    if info is None:
        return {"error": f"nth={nth} out of range (0..{total - 1})", "matched_count": total, **report}
    ctrl, actionable = ranked[idx]
    extra = {}
    if total > 1 or found["more"]:
        extra["matched_count"] = total
        if found["more"]:
            extra["matched_more"] = True   # capped at _CANDIDATE_CAP: at least this many
        extra["candidates"] = candidates
        extra["note"] = (f"{total}{'+' if found['more'] else ''} controls matched; acted on nth={idx}. "
                         f"Pass `nth` or tighter selectors (automation_id / control_type) to choose another.")
    if not actionable:
        extra["warning"] = "the chosen control is disabled or offscreen; the action may have no effect"
    if report["truncated"]:
        extra["truncated"] = True
        extra["truncated_by"] = report["truncated_by"]
    try:
        out = _perform(action.lower(), ctrl, text, info, Look(ctrl, root, found))
    except Exception as e:  # noqa: BLE001
        return {"error": f"{type(e).__name__}: {e}", "control": info, **extra,
                "hint": "fall back to clicking 'center' with mouse_click"}
    for k, v in extra.items():
        out.setdefault(k, v)
    return out
