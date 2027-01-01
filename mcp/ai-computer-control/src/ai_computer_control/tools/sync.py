"""Automation synchronization primitives (poll-until-condition)."""

import time

from ai_computer_control.server import mcp
from ai_computer_control.utils.hands import HANDS
from ai_computer_control.utils.sharing import SHARE
from ai_computer_control.utils.waits import capped_fields, clamp_wait_s


def _parse_hex(color_hex: str) -> tuple[int, int, int] | None:
    s = color_hex.strip().lstrip("#")
    if len(s) == 3:
        s = "".join(c * 2 for c in s)
    if len(s) != 6:
        return None
    try:
        return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)
    except ValueError:
        return None


@mcp.tool()
async def wait_for_pixel(x: int, y: int, color_hex: str, timeout_ms: int = 10000,
                         tolerance: int = 10, poll_ms: int = 100) -> dict:
    """Poll the pixel at (x, y) until it matches color_hex (within tolerance) or timeout.

    Args:
        x, y: Screen coordinates to sample.
        color_hex: Target color like "#3399ff" (or "39f").
        timeout_ms: Max wait in ms (capped at 120000; 'capped' is set when cut).
        tolerance: Per-channel absolute tolerance (0-255).
        poll_ms: Poll interval in ms.

    Returns:
        dict with ok, matched (bool), waited_ms, and the last observed 'rgb'/'hex'.
    """
    target = _parse_hex(color_hex)
    if target is None:
        return {"ok": False, "error": f"invalid color_hex: {color_hex!r} (want e.g. '#3399ff')"}
    try:
        import pyautogui
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"pyautogui not available: {e}"}

    SHARE.looks((int(x), int(y), 1, 1))
    tr, tg, tb = target
    tol = max(0, int(tolerance))
    # b3-P2: poll_ms 钳制到 [10, 5000] —— 0/负值会导致忙轮询空转 CPU,过大则错过瞬时状态。
    poll = max(10, min(5000, int(poll_ms)))
    # F8: 超时钳制到 120s(过长的等待与卡死无法区分,桥的唯一手段是杀进程)。
    try:
        requested_ms = int(timeout_ms)
    except (TypeError, ValueError):
        requested_ms = 10000
    timeout_s, capped = clamp_wait_s(requested_ms / 1000.0)
    extra = capped_fields(requested_ms, capped)
    deadline = time.monotonic() + timeout_s
    start = time.monotonic()
    last = None
    while True:
        try:
            r, g, b = pyautogui.pixel(int(x), int(y))
            last = (r, g, b)
            if abs(r - tr) <= tol and abs(g - tg) <= tol and abs(b - tb) <= tol:
                waited = int((time.monotonic() - start) * 1000)
                return {"ok": True, "matched": True, "waited_ms": waited,
                        "x": x, "y": y, "rgb": [r, g, b], "hex": f"#{r:02x}{g:02x}{b:02x}", **extra}
        except Exception as e:  # noqa: BLE001
            return {"ok": False, "error": f"pixel read failed: {e}", "x": x, "y": y}
        if time.monotonic() >= deadline:
            waited = int((time.monotonic() - start) * 1000)
            res = {"ok": True, "matched": False, "waited_ms": waited, "x": x, "y": y, **extra}
            if last is not None:
                res["rgb"] = [last[0], last[1], last[2]]
                res["hex"] = f"#{last[0]:02x}{last[1]:02x}{last[2]:02x}"
            return res
        # Yield to the event loop between polls (pings/cancellation stay serviced); the pixel read
        # itself still runs on the loop thread, so pyautogui keeps its single-thread semantics.
        await HANDS.asleep(poll / 1000.0)
