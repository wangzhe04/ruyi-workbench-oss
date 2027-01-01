"""Mouse control tools."""

import pyautogui
from ai_computer_control.server import mcp
from ai_computer_control.utils import behind as background, pointer
from ai_computer_control.utils.hands import HANDS, NotSent, adopt_pyautogui

adopt_pyautogui(pyautogui)   # every event gets Ruyi's signature and obeys the stop key

# Disable pyautogui fail-safe. NOTE: this is process-wide and intentional — the agent may legitimately
# need to reach a screen corner, which pyautogui's default FAILSAFE would abort with an exception.
pyautogui.FAILSAFE = False

_WHEEL_DELTA = 120
_MOUSEEVENTF_WHEEL, _MOUSEEVENTF_HWHEEL = 0x0800, 0x01000


def _failure(error):
    out = {"ok": False, "error": str(error)}
    if isinstance(error, NotSent):
        out["input_rejected"] = True
    return out


def _turn_wheel(notches: int, which: int = _MOUSEEVENTF_WHEEL) -> None:
    """One event for each notch, as a real wheel sends them: many programs limit how far one event scrolls. Windows counts 120 for a
    notch; pyautogui.scroll passes its number on as it is, so "3" turned the wheel by a fortieth of a notch. From 120 on a vertical number
    is taken as counted by Windows: only such numbers did anything before, and macros hold them."""
    notches = int(notches)
    if which == _MOUSEEVENTF_WHEEL and abs(notches) >= _WHEEL_DELTA:
        HANDS.mouse(which, 0, 0, notches)
        return
    for _ in range(abs(notches)):
        HANDS.mouse(which, 0, 0, _WHEEL_DELTA if notches > 0 else -_WHEEL_DELTA)
        pyautogui.sleep(0.01)


def _move_for_scroll(x: int, y: int, arrangement: int | None) -> dict | None:
    """Park the cursor at (x, y) before a wheel event; a refusal dict if the wheel must NOT be sent.

    The wheel goes to whatever window is under the cursor, so scrolling after a clamped/off-screen move would
    scroll an unrelated window at the screen edge. Same guards as click/move/drag: refuse a target that no screen
    shows or that was seen in another arrangement of the screens, and read the cursor back after moving.
    """
    refused = pointer.refusal("scroll", (x, y), arrangement=arrangement)
    if refused:
        return refused
    at = pointer.go(x, y)
    if not at["reached"]:
        return pointer.missed(x, y, at, "not scrolling, the wheel would hit another window")
    return None


@mcp.tool(audit=True)
def mouse_click(
    x: int,
    y: int,
    button: str = "left",
    clicks: int = 1,
    interval: float = 0.1,
    arrangement: int | None = None,
    behind: str | int | None = None,
) -> dict:
    """Click the mouse at the specified coordinates.

    Args:
        x: X coordinate (virtual-screen pixels; negative on a monitor left of the primary).
        y: Y coordinate (negative above the primary).
        button: "left", "right", or "middle".
        clicks: Number of clicks (1 single, 2 double).
        interval: Seconds between multiple clicks.
        arrangement: The number that came with the picture or place the coordinates are from. If the screens have changed
            since, nothing is clicked ('arrangement_changed'): look again. Omitted: the last look counts.
        behind: A window (part of its title, or handle) that gets the click as a message, also when covered; pointer and
            front stay. For games and drawings (else ui_step). Not every program listens: look afterwards.

    Returns:
        'ok', the requested position and the ACTUAL one of the cursor ('actual_x/y', 'reached'); with several monitors
        'monitor', the one to check. Nothing is clicked where no monitor shows it, or when the cursor did not get there.
    """
    try:
        if behind not in (None, ""):
            return background.click(behind, x, y, button, clicks, arrangement)
        # b2-P1: 越界预校验 —— 先于点击拦截,避免「先点后报」在屏边缘真实误点
        return pointer.click(x, y, button=button, clicks=clicks, interval=interval, arrangement=arrangement)
    except Exception as e:  # noqa: BLE001
        return _failure(e)


@mcp.tool(audit=True)
def mouse_move(x: int, y: int, duration: float = 0.2, arrangement: int | None = None) -> dict:
    """Move the mouse cursor to the specified coordinates.

    Args:
        x: Target X coordinate.
        y: Target Y coordinate.
        duration: Time in seconds for the movement animation.
        arrangement: See mouse_click.

    Returns:
        'ok', the requested position and the ACTUAL one.
    """
    try:
        refused = pointer.refusal("move", (x, y), arrangement=arrangement)
        if refused:
            return refused
        out = {"ok": True, "x": x, "y": y, **pointer.go(x, y, duration=duration)}
        if not out["reached"]:
            out["note"] = "the cursor is not on the target; something else holds or moves it."
        return out
    except Exception as e:  # noqa: BLE001
        return _failure(e)


@mcp.tool(audit=True)
def mouse_drag(
    start_x: int,
    start_y: int,
    end_x: int,
    end_y: int,
    duration: float = 0.5,
    button: str = "left",
    arrangement: int | None = None,
) -> dict:
    """Drag the mouse from one position to another.

    Args:
        start_x: Starting X coordinate.
        start_y: Starting Y coordinate.
        end_x: Ending X coordinate.
        end_y: Ending Y coordinate.
        duration: Time in seconds for the drag operation.
        button: Mouse button to hold during drag.
        arrangement: See mouse_click.

    Returns:
        'ok', start, end and the ACTUAL end. When the cursor does not get there, what it holds is let go at the start ('ok': false).
    """
    try:
        refused = pointer.refusal("drag", (start_x, start_y), (end_x, end_y), arrangement=arrangement)
        if refused:
            return refused
        meant = pointer.under(start_x, start_y)
        at = pointer.go(start_x, start_y)
        if not at["reached"]:
            return pointer.missed(start_x, start_y, at, "not dragging, it would take hold of something else")
        if (start_x, start_y) != (end_x, end_y):   # nothing to drag is no click either
            try:
                with pointer.pressing(start_x, start_y, meant):
                    pyautogui.mouseDown(button=button)
            except pointer.Elsewhere as e:
                return {**e.answer, **at}
            try:
                at = pointer.go(end_x, end_y, duration=duration)
                if not at["reached"]:
                    back = pointer.go(start_x, start_y)
            finally:
                pyautogui.mouseUp(button=button)
            if not at["reached"]:
                where = "back at the start" if back["reached"] else f"at ({back['actual_x']},{back['actual_y']}), look what is there now"
                return pointer.missed(end_x, end_y, at, f"what was dragged was not dropped there but let go {where}")
        return {
            "ok": True,
            "start": {"x": start_x, "y": start_y},
            "end": {"x": end_x, "y": end_y},
            **at,
            **pointer.on(end_x, end_y),
        }
    except Exception as e:  # noqa: BLE001
        return _failure(e)


@mcp.tool(audit=True)
def mouse_scroll(
    clicks: int,
    x: int | None = None,
    y: int | None = None,
    direction: str = "vertical",
    arrangement: int | None = None,
) -> dict:
    """Scroll the mouse wheel.

    Args:
        clicks: Wheel notches, at most 119 (vertically, 120 = one notch in Windows units). Positive = up/right, negative = down/left.
        x: Optional X to scroll at (default: current position).
        y: Optional Y to scroll at (default: current position).
        direction: "vertical" (default) or "horizontal".
        arrangement: See mouse_click.

    Returns:
        'ok' and scroll details. With x/y nothing is scrolled where no monitor shows it, or when the cursor did not get there.
    """
    try:
        if x is not None and y is not None:
            refused = _move_for_scroll(x, y, arrangement)
            if refused:
                return refused
        if direction == "horizontal" and abs(clicks) >= _WHEEL_DELTA:
            return {"ok": False, "error": f"at most {_WHEEL_DELTA - 1} notches at a time (got {clicks})"}
        if direction == "horizontal":
            # pyautogui.hscroll delegates to the vertical wheel on Windows -> content moves the wrong
            # way. Send a genuine horizontal wheel event instead. dwData>0 = right.
            _turn_wheel(clicks, _MOUSEEVENTF_HWHEEL)
        else:
            _turn_wheel(clicks)
        return {"ok": True, "clicks": clicks, "direction": direction}
    except Exception as e:  # noqa: BLE001
        return _failure(e)


@mcp.tool(audit=True)
def scroll_at(x: int, y: int, amount: int, arrangement: int | None = None) -> dict:
    """Scroll the wheel by `amount` notches (at most 119, see mouse_scroll) at screen position (x, y). Positive = up, negative = down.

    Convenience wrapper over mouse_scroll for the (x, y, amount) calling convention ('arrangement': see mouse_click).

    Returns:
        dict with 'ok', position, and amount. A target that no monitor shows, or a cursor that does not
        land there, is refused before any wheel event.
    """
    try:
        refused = _move_for_scroll(x, y, arrangement)
        if refused:
            return refused
        _turn_wheel(amount)
        return {"ok": True, "x": x, "y": y, "amount": amount}
    except Exception as e:  # noqa: BLE001
        return _failure(e)


@mcp.tool()
def get_mouse_position() -> dict:
    """Get the current mouse cursor position.

    Returns:
        dict with 'x' and 'y' coordinates.
    """
    try:
        pos = pyautogui.position()
        return {"ok": True, "x": pos.x, "y": pos.y}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)}
