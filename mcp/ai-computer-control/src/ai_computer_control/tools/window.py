"""Window management tools for Windows OS."""

import time
import win32gui
import win32con
import win32process
import ctypes
from ai_computer_control.server import mcp
from ai_computer_control.utils import screens, wincap
from ai_computer_control.utils.sharing import SHARE


def _get_window_info(hwnd: int, require_title: bool = True) -> dict | None:
    """Get information about a window handle.

    require_title=True (default, for listing) skips visible-but-untitled windows; set False when the
    caller already knows the handle is meaningful (e.g. the foreground window) and an empty title is
    still useful.
    """
    if not win32gui.IsWindowVisible(hwnd):
        return None
    title = win32gui.GetWindowText(hwnd)
    if require_title and not title:
        return None
    rect = win32gui.GetWindowRect(hwnd)
    _, pid = win32process.GetWindowThreadProcessId(hwnd)
    return {
        "handle": hwnd,
        "title": title,
        "pid": pid,
        "x": rect[0],
        "y": rect[1],
        "width": rect[2] - rect[0],
        "height": rect[3] - rect[1],
    }


def _resolve(title: str | None, handle: int | None) -> tuple[int | None, list]:
    """Resolve a window handle from an explicit handle or a title.

    Returns (hwnd, matches) where matches is the list of (hwnd, title) partial-title matches (empty
    for an explicit handle or an exact FindWindow hit). Callers surface len(matches) > 1 so the model
    knows it acted on one of several candidates rather than silently hitting an arbitrary window.
    """
    if handle:
        return handle, []
    if not title:
        return None, []
    hwnd = win32gui.FindWindow(None, title)
    if hwnd:
        return hwnd, []
    results = []

    def callback(h, _):
        try:
            if not win32gui.IsWindowVisible(h):
                return True
            t = win32gui.GetWindowText(h)
            if t and title.lower() in t.lower():
                results.append((h, t))
        except Exception:
            pass
        return True

    win32gui.EnumWindows(callback, None)
    if not results:
        return None, []
    return results[0][0], results


def _process_name(hwnd: int) -> str | None:
    """Executable name of the window's owner process (None if unreadable)."""
    try:
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        import psutil
        return psutil.Process(pid).name()
    except Exception:
        return None


def _candidates(matches: list, limit: int = 10) -> list[dict]:
    """[{handle, title, process}] for _resolve()'s (hwnd, title) tuples — real handles, so the model
    can retry the call with handle=<n> instead of guessing a more specific title."""
    out = []
    for h, t in matches[:limit]:
        c = {"handle": int(h), "title": t, "process": _process_name(h)}
        if _is_foreground(h):
            c["foreground"] = True
        out.append(c)
    return out


def _needs_confirm(verb: str, title, matches: list) -> dict:
    """The refusal returned when a partial title matched several windows and confirm is not set."""
    return {"ok": False, "needs_confirm": True,
            "matches": _candidates(matches),
            "message": f"{len(matches)} windows match '{title}'. Retry with handle=<handle> from 'matches' "
                       f"(or a more specific title), or pass confirm=true to {verb} the first match."}


def _amb(matches: list) -> dict:
    """Ambiguity fragment to merge into a return dict when a partial title matched > 1 window."""
    if len(matches) > 1:
        return {
            "matched_count": len(matches),
            "ambiguous": [t for _, t in matches[:8]],
            "candidates": _candidates(matches, 8),
            "note": f"{len(matches)} windows matched; acted on the first ('{matches[0][1]}'). "
                    f"Pass an explicit handle (see 'candidates') or a more specific title to disambiguate.",
        }
    return {}


def _is_foreground(hwnd: int) -> bool:
    try:
        return bool(hwnd) and win32gui.GetForegroundWindow() == hwnd
    except Exception:
        return False


def _activate(hwnd: int) -> tuple[bool, int]:
    """Bring `hwnd` to the foreground, defeating the Win32 foreground lock, then VERIFY.

    A bare SetForegroundWindow from a process that does not own the foreground is a documented no-op
    (it only flashes the taskbar) or raises. We restore-if-minimized, BringWindowToTop, try
    SetForegroundWindow, and — if still not foreground — do a bounded AttachThreadInput sandwich
    (always detached in finally, never fatal). We do NOT synthesize an ALT keystroke by default
    (that would leak into whatever currently has focus / an IME). Returns (focused, foreground_hwnd)
    reflecting the REAL post-state, not merely "the call did not raise".
    """
    SHARE.fetching(hwnd)
    try:
        if win32gui.IsIconic(hwnd):
            win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
    except Exception:
        pass
    try:
        win32gui.BringWindowToTop(hwnd)
    except Exception:
        pass
    try:
        win32gui.SetForegroundWindow(hwnd)
    except Exception:
        pass
    if _is_foreground(hwnd):
        return True, hwnd

    # Foreground lock still in effect — attach input queues so SetForegroundWindow is honored.
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    attached_fg = attached_tgt = False
    fg_thread = tgt_thread = 0
    try:
        cur = kernel32.GetCurrentThreadId()
        fg = win32gui.GetForegroundWindow()
        if fg:
            fg_thread, _ = win32process.GetWindowThreadProcessId(fg)
        tgt_thread, _ = win32process.GetWindowThreadProcessId(hwnd)
        if fg_thread and fg_thread != cur:
            attached_fg = bool(user32.AttachThreadInput(cur, fg_thread, True))
        if tgt_thread and tgt_thread != cur and tgt_thread != fg_thread:
            attached_tgt = bool(user32.AttachThreadInput(cur, tgt_thread, True))
        win32gui.BringWindowToTop(hwnd)
        win32gui.SetForegroundWindow(hwnd)
    except Exception:
        pass
    finally:
        try:
            if attached_fg:
                user32.AttachThreadInput(cur, fg_thread, False)
            if attached_tgt:
                user32.AttachThreadInput(cur, tgt_thread, False)
        except Exception:
            pass

    for _ in range(5):
        if _is_foreground(hwnd):
            return True, hwnd
        time.sleep(0.05)
    try:
        return False, win32gui.GetForegroundWindow()
    except Exception:
        return False, 0


@mcp.tool()
def list_windows() -> dict:
    """List all visible windows with their titles, handles, and positions.

    Returns:
        'windows'. On a shared desktop each has 'whose': act on 'yours', 'free', 'given_to_you' only.
    """
    try:
        windows, sharing = [], SHARE.refresh()

        def callback(hwnd, _):
            info = _get_window_info(hwnd)
            if info:
                if sharing:
                    info["whose"] = SHARE.tell(hwnd)
                windows.append(info)
            return True

        win32gui.EnumWindows(callback, None)
        return {"ok": True, "windows": windows, "count": len(windows)}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool()
def get_active_window() -> dict:
    """Get information about the currently focused/active window.

    Returns:
        dict with 'ok' and window info (handle, title, position, size). A focused window with an
        empty title (splash/child/mid-launch) is still reported, with title:"".
    """
    try:
        hwnd = win32gui.GetForegroundWindow()
        if not hwnd:
            return {"ok": False, "error": "No foreground window (desktop has focus)"}
        info = _get_window_info(hwnd, require_title=False)
        if info:
            info["ok"] = True
            return info
        # Not visible / off — report the raw handle rather than claiming nothing is active.
        return {"ok": True, "handle": int(hwnd), "title": win32gui.GetWindowText(hwnd) or "",
                "note": "foreground window is not in the normal visible state"}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def focus_window(title: str | None = None, handle: int | None = None, confirm: bool = False) -> dict:
    """Bring a window to the foreground by title or handle, and confirm it actually took focus.

    Args:
        title: Window title (partial match).
        handle: Window handle (takes priority over title).
        confirm: If several windows match a partial title, the call refuses without confirm and lists them in
            'matches' [{handle, title, process}] — retry with handle=<handle>.

    Returns:
        dict with 'ok' (activation attempted) plus 'focused'/'foreground_verified' (whether the target REALLY
        became foreground) — if false, do NOT type/click yet.
    """
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        # b2-P2: 模糊标题多匹配时默认不擅动 —— 与 close_window 同款护栏
        if len(matches) > 1 and not confirm:
            return _needs_confirm("focus", title, matches)
        SHARE.bringing(hwnd)

        focused, fg = _activate(hwnd)
        out = {"ok": True, "focused": focused, "foreground_verified": focused, **(_get_window_info(hwnd, require_title=False) or {})}
        out.update(_amb(matches))
        if not focused:
            out["foreground_handle"] = int(fg) if fg else None
            out["note"] = "activation did not take (foreground lock / modal owner). The target is NOT focused — " \
                          "retry, or click its taskbar/window first."
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


def _is_maximized(hwnd: int) -> bool:
    return win32gui.GetWindowPlacement(hwnd)[1] == win32con.SW_SHOWMAXIMIZED   # win32gui has no IsZoomed


def _came_up(was_small: bool) -> dict:
    """The answer when a program fetches its window to the front by itself."""
    return {"ok": False, "minimized": True, "error": "this window comes to the front by itself when it is opened, and would take the keyboard from the person; it stays minimized and nothing was changed" if was_small else
            "this window came to the front by itself as soon as it was no longer maximized, and would have taken the keyboard from the person, so it was minimized; it was not moved or resized. The person can open it again"}


def _unmaximize_if_needed(hwnd: int) -> bool:
    """Clear maximized/minimized state so MoveWindow can actually reposition/resize the window. Neither this nor MoveWindow gives it the
    keyboard or puts it in front of the window the person works in. False: its program would, so it stays minimized."""
    try:
        if not win32gui.IsWindowVisible(hwnd):   # restoring would show a window that its program hides
            return True
        for _ in range(2):   # a window that was maximized before it was minimized comes back maximized first
            if _is_maximized(hwnd) or win32gui.IsIconic(hwnd):
                if not wincap._restore(hwnd):
                    return False
        if _is_maximized(hwnd) or win32gui.IsIconic(hwnd):   # a program that goes its own way: then as it always was
            win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
    except Exception:
        pass
    return True


def _monitor_of(rect: dict) -> dict:
    """On which monitor a window lies, when that is worth saying: there are several, or it lies on none."""
    here = screens.now()
    screen = here.holding((rect["x"], rect["y"], rect["width"], rect["height"]))
    if here.screens and not screen:
        return {"monitor": None, "hint": "No monitor shows the window there; get_screen_info lists where the monitors are."}
    return {"monitor": screen.number} if len(here.screens) > 1 else {}


def _rect_dict(hwnd: int) -> dict:
    r = win32gui.GetWindowRect(hwnd)
    return {"x": r[0], "y": r[1], "width": r[2] - r[0], "height": r[3] - r[1]}


@mcp.tool(audit=True)
def resize_window(
    width: int,
    height: int,
    title: str | None = None,
    handle: int | None = None,
) -> dict:
    """Resize a window, then report its ACTUAL size (a maximized window is restored first). It does not come to the front.

    Returns:
        dict with 'ok', the achieved 'width'/'height' (re-read, not echoed), and 'requested'.
    """
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        SHARE.controls(hwnd)
        small = bool(win32gui.IsIconic(hwnd))
        if not _unmaximize_if_needed(hwnd):
            return _came_up(small)
        rect = win32gui.GetWindowRect(hwnd)
        win32gui.MoveWindow(hwnd, rect[0], rect[1], width, height, True)
        actual = _rect_dict(hwnd)
        out = {"ok": True, "width": actual["width"], "height": actual["height"],
               "requested": {"width": width, "height": height},
               "matched": actual["width"] == width and actual["height"] == height}
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def move_window(
    x: int,
    y: int,
    title: str | None = None,
    handle: int | None = None,
) -> dict:
    """Move a window to a new position (virtual-screen coordinates, any monitor), then report its ACTUAL position (a maximized
    window is restored first). It does not come to the front: use focus_window for that.

    Returns:
        dict with 'ok', the achieved 'x'/'y' (re-read, not echoed), 'requested', and with several monitors 'monitor'.
    """
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        SHARE.controls(hwnd)
        small = bool(win32gui.IsIconic(hwnd))
        if not _unmaximize_if_needed(hwnd):
            return _came_up(small)
        rect = win32gui.GetWindowRect(hwnd)
        width = rect[2] - rect[0]
        height = rect[3] - rect[1]
        win32gui.MoveWindow(hwnd, x, y, width, height, True)
        actual = _rect_dict(hwnd)
        out = {"ok": True, "x": actual["x"], "y": actual["y"],
               "requested": {"x": x, "y": y}, "matched": actual["x"] == x and actual["y"] == y, **_monitor_of(actual)}
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def minimize_window(title: str | None = None, handle: int | None = None) -> dict:
    """Minimize a window. Returns 'ok' and the resulting 'minimized' state."""
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        SHARE.controls(hwnd)
        win32gui.ShowWindow(hwnd, win32con.SW_MINIMIZE)
        out = {"ok": True, "minimized": bool(win32gui.IsIconic(hwnd))}
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def maximize_window(title: str | None = None, handle: int | None = None) -> dict:
    """Maximize a window. Returns 'ok' and the resulting 'maximized' state."""
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        SHARE.bringing(hwnd)
        win32gui.ShowWindow(hwnd, win32con.SW_MAXIMIZE)
        out = {"ok": True, "maximized": _is_maximized(hwnd)}
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def close_window(title: str | None = None, handle: int | None = None, confirm: bool = False) -> dict:
    """Ask a window to close, then confirm whether it actually closed.

    A modal 'save changes?' prompt can keep the window open — this reports closed:false and
    possibly_blocked_by_dialog:true rather than claiming success. It never auto-confirms a save dialog.

    Returns:
        dict with 'ok' (close requested), 'closed' (actual), 'possibly_blocked_by_dialog'.
    """
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}
        # b2-P1: 模糊标题匹配到多个窗口时,默认不擅动 —— 需 confirm=true 或更精确的 title
        if len(matches) > 1 and not confirm:
            return _needs_confirm("close", title, matches)
        SHARE.controls(hwnd, closing=True)
        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        win32gui.PostMessage(hwnd, win32con.WM_CLOSE, 0, 0)
        closed = False
        for _ in range(12):  # ~1.2s
            time.sleep(0.1)
            if not win32gui.IsWindow(hwnd) or not win32gui.IsWindowVisible(hwnd):
                closed = True
                break
        blocked = False
        if not closed:
            # A dialog-class (#32770) window owned by the same process appearing suggests a save prompt.
            def _cb(h, _):
                nonlocal blocked
                try:
                    if win32gui.IsWindowVisible(h) and win32gui.GetClassName(h) == "#32770":
                        _, ppid = win32process.GetWindowThreadProcessId(h)
                        if ppid == pid:
                            blocked = True
                except Exception:
                    pass
                return True
            win32gui.EnumWindows(_cb, None)
        out = {"ok": True, "closed": closed, "possibly_blocked_by_dialog": blocked}
        if not closed:
            out["note"] = "window still open" + (" — a modal dialog (e.g. unsaved changes) is likely holding it." if blocked else ".")
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}


@mcp.tool(audit=True)
def set_window_topmost(
    topmost: bool = True,
    title: str | None = None,
    handle: int | None = None,
) -> dict:
    """Set a window to always stay on top (or remove topmost).

    Args:
        topmost: True to pin on top, False to unpin.
        title: Window title to find.
        handle: Window handle.

    Returns:
        dict with 'ok' and topmost state.
    """
    try:
        hwnd, matches = _resolve(title, handle)
        if not hwnd:
            return {"ok": False, "error": f"Window not found: {title or handle}"}

        (SHARE.bringing if topmost else SHARE.controls)(hwnd)      # on top it lies over what the person works on
        flag = win32con.HWND_TOPMOST if topmost else win32con.HWND_NOTOPMOST
        rect = win32gui.GetWindowRect(hwnd)
        ctypes.windll.user32.SetWindowPos(
            hwnd, flag, rect[0], rect[1],
            rect[2] - rect[0], rect[3] - rect[1],
            win32con.SWP_SHOWWINDOW | win32con.SWP_NOACTIVATE,   # on top, but the keyboard stays where the person types
        )
        out = {"ok": True, "topmost": topmost}
        out.update(_amb(matches))
        return out
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}
