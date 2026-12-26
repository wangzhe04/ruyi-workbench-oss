"""Extra desktop helpers implemented with ctypes + pyautogui + PIL (no pywin32 dependency).

Covers: DPI awareness (set once at import so coordinates are consistent), pixel sampling, clipboard
image read, monitor enumeration, and wait-for-window / wait-for-window-idle primitives.
"""

import ctypes
import os
import time
from ctypes import wintypes

from ai_computer_control.server import mcp
from ai_computer_control.utils.errors import exc_text
from ai_computer_control.utils.hands import HANDS
from ai_computer_control.utils.programs import windows_powershell
from ai_computer_control.tools.safety import protected_path_reason
from ai_computer_control.utils.waits import capped_fields, clamp_wait_s

_user32 = ctypes.windll.user32
_kernel32 = ctypes.windll.kernel32

# Declare signatures so 64-bit HANDLEs aren't truncated to 32-bit ints (default ctypes restype=c_int).
try:
    _kernel32.OpenProcess.restype = wintypes.HANDLE
    _kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    _kernel32.CloseHandle.restype = wintypes.BOOL
    _kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    _user32.WaitForInputIdle.restype = wintypes.DWORD
    _user32.WaitForInputIdle.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    _user32.GetWindowTextLengthW.restype = ctypes.c_int
    _user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
except Exception:
    pass


def _set_dpi_awareness() -> str:
    # Per-Monitor-Aware v2 (-4) is best; fall back to older modes. Idempotent/no-op if already set.
    try:
        fn = _user32.SetProcessDpiAwarenessContext
        fn.restype = wintypes.BOOL
        fn.argtypes = [ctypes.c_void_p]
        if fn(ctypes.c_void_p(-4)):
            return "per-monitor-v2"
    except Exception:
        pass
    try:
        if ctypes.windll.shcore.SetProcessDpiAwareness(2) == 0:
            return "per-monitor"
    except Exception:
        pass
    try:
        if _user32.SetProcessDPIAware():
            return "system"
    except Exception:
        pass
    return "unset"


_DPI_MODE = _set_dpi_awareness()


def _true_awareness() -> str | None:
    """Query the process's ACTUAL current DPI awareness (not merely what we requested at import).

    DPI awareness is process-wide and first-setter-wins; another import (e.g. pyautogui) may have set
    it before us, so the requested mode can differ from reality. Available since Windows 10 1607.
    """
    try:
        _user32.GetThreadDpiAwarenessContext.restype = ctypes.c_void_p
        ctx = _user32.GetThreadDpiAwarenessContext()
        _user32.GetAwarenessFromDpiAwarenessContext.restype = ctypes.c_int
        _user32.GetAwarenessFromDpiAwarenessContext.argtypes = [ctypes.c_void_p]
        a = _user32.GetAwarenessFromDpiAwarenessContext(ctx)
        return {0: "unaware", 1: "system", 2: "per-monitor"}.get(a, f"unknown({a})")
    except Exception:
        return None


@mcp.tool()
def get_dpi_info() -> dict:
    """Return the process DPI-awareness mode and the primary monitor's scale factor.

    'awareness' is the TRUE current mode (queried live); 'awareness_requested' is what this module
    asked for at import — they can differ because DPI awareness is process-wide and first-setter-wins.
    """
    scale = None
    try:
        dpi = _user32.GetDpiForSystem()
        scale = round(dpi / 96.0, 3)
    except Exception:
        pass
    return {"awareness": _true_awareness() or _DPI_MODE, "awareness_requested": _DPI_MODE,
            "primary_scale": scale}


@mcp.tool()
def get_pixel_color(x: int, y: int) -> dict:
    """Get the RGB color of the screen pixel at (x, y).

    Returns dict with 'rgb' [r,g,b] and 'hex'.
    """
    try:
        import pyautogui
        r, g, b = pyautogui.pixel(int(x), int(y))
        return {"success": True, "x": x, "y": y, "rgb": [r, g, b], "hex": f"#{r:02x}{g:02x}{b:02x}"}
    except Exception as e:  # noqa: BLE001
        return {"error": exc_text(e)}


@mcp.tool()
def get_clipboard_image(save_path: str | None = None, allow_protected: bool = False,
                        max_width: int = 1280, format: str = "png", quality: int = 80) -> dict:
    """Read an image currently on the clipboard (e.g. a screenshot the user copied).

    Args:
        save_path: Optional PNG path to save to (full resolution); omitted -> base64.
        allow_protected: Bypass the protected-path guard on save_path (default off).
        max_width: Base64 return only: downscale to this width (default 1280; 0 = original); 'scale' reports the
            factor.
        format: 'png' (default) or 'jpeg' for the base64 return.
        quality: JPEG quality 1-100 (ignored for PNG).

    Returns:
        dict with 'has_image', and 'path'+size or 'image_base64' (+ 'width'/'height', 'original_width'/
        'original_height', 'scale', 'format'), or 'files' if the clipboard holds file paths instead of a bitmap.
    """
    try:
        from PIL import ImageGrab
        data = ImageGrab.grabclipboard()
    except Exception as e:  # noqa: BLE001
        return {"error": exc_text(e)}
    if data is None:
        return {"has_image": False}
    if isinstance(data, list):
        return {"has_image": False, "files": [str(p) for p in data]}
    # data is a PIL Image
    width, height = data.size
    if save_path:
        # Saving is a file write — apply the same protected-destination guard as write_file.
        reason = protected_path_reason(save_path)
        if reason and not allow_protected:
            return {"has_image": True,
                    "error": f"refused to write: destination {reason}. Pass allow_protected=true to override."}
        data.save(save_path, "PNG")
        # v1.5.1: 补 output_path(== path)供产物收割。
        return {"has_image": True, "path": os.path.abspath(save_path), "output_path": os.path.abspath(save_path), "width": width, "height": height}
    from ai_computer_control.utils.image import encode_with_budget
    enc = encode_with_budget(data, max_width=max_width, fmt=format, quality=quality)
    return {"has_image": True, "width": enc["width"], "height": enc["height"],
            "original_width": width, "original_height": height,
            "scale": enc["scale"], "format": enc["format"], "image_base64": enc["image"]}


@mcp.tool(audit=True)
def set_clipboard_image(path: str) -> dict:
    """Put an image file onto the clipboard, so it can be pasted into other apps (Ctrl+V).

    何时用: 生成/截图了一张图,想直接粘贴到聊天窗口、文档或设计工具里。
    何时别用: 剪贴板里是文本时用 set_clipboard;只是要看图用 image_info/screenshot。

    Args:
        path: 源图片文件路径 (PNG/JPG 等 Pillow 可读格式;写入前预验,坏文件直接报错)。

    Returns:
        dict with 'success' and 'path' (绝对路径); 文件不存在 / 非图片 / PowerShell 失败 -> {'error': 人话说明}。
        注意: 写入会覆盖用户当前剪贴板里的图片/文本。
    """
    import subprocess
    if not os.path.exists(path):
        return {"error": f"file not found: {path}"}
    # b2-P2: 用 Pillow 预验图片格式,坏文件在交给 PowerShell 前就报错(而不是透传 PS 的晦涩错误)
    try:
        from PIL import Image as _PILImage
        with _PILImage.open(path) as _im:
            _im.verify()
    except Exception as _e:
        return {"error": f"not a valid image file: {_e}"}
    # Pass the path out-of-band via env (no string interpolation) to avoid PowerShell injection and
    # to handle paths containing quotes/apostrophes.
    ps = (
        "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; "
        "$img=[System.Drawing.Image]::FromFile($env:WCW_CLIP_IMG); "
        "[System.Windows.Forms.Clipboard]::SetImage($img); $img.Dispose()"
    )
    try:
        env = dict(os.environ, WCW_CLIP_IMG=os.path.abspath(path))
        r = subprocess.run([windows_powershell(), "-NoProfile", "-STA", "-Command", ps],
                           stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=15, env=env)
        if r.returncode != 0:
            return {"error": (r.stderr or "powershell failed").strip()}
        return {"success": True, "path": os.path.abspath(path)}
    except Exception as e:  # noqa: BLE001
        return {"error": exc_text(e)}


@mcp.tool()
def list_monitors() -> dict:
    """Enumerate physical monitors with their pixel bounds and which is primary."""
    monitors = []
    MonitorEnumProc = ctypes.WINFUNCTYPE(
        wintypes.BOOL, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM
    )

    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT),
                    ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]

    def _cb(hmon, hdc, lprc, lparam):
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(MONITORINFO)
        if _user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            r = mi.rcMonitor
            monitors.append({
                "index": len(monitors),
                "left": r.left, "top": r.top, "right": r.right, "bottom": r.bottom,
                "width": r.right - r.left, "height": r.bottom - r.top,
                "primary": bool(mi.dwFlags & 1),
            })
        return True

    try:
        _user32.EnumDisplayMonitors(0, 0, MonitorEnumProc(_cb), 0)
    except Exception as e:  # noqa: BLE001
        return {"error": exc_text(e)}
    return {"count": len(monitors), "monitors": monitors}


def _enum_windows():
    out = []
    EnumWindowsProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _cb(hwnd, lparam):
        if not _user32.IsWindowVisible(hwnd):
            return True
        n = _user32.GetWindowTextLengthW(hwnd)
        if n == 0:
            return True
        buf = ctypes.create_unicode_buffer(n + 1)
        _user32.GetWindowTextW(hwnd, buf, n + 1)
        out.append((hwnd, buf.value))
        return True

    _user32.EnumWindows(EnumWindowsProc(_cb), 0)
    return out


def _window_rect(hwnd) -> dict:
    r = wintypes.RECT()
    _user32.GetWindowRect(hwnd, ctypes.byref(r))
    return {"left": r.left, "top": r.top, "right": r.right, "bottom": r.bottom,
            "width": r.right - r.left, "height": r.bottom - r.top}


@mcp.tool()
async def wait_for_window(title: str, timeout: float = 10.0, poll_ms: int = 250, exact: bool = False) -> dict:
    """Wait until a top-level window whose title matches `title` appears.

    Args:
        title: Substring (default) or exact title (exact=True), case-insensitive.
        timeout: Max seconds to wait (wall-clock bounded; capped at 120, 'capped' is set when cut).
        poll_ms: Poll interval in ms.
        exact: Require an exact (case-insensitive) title match.

    Returns:
        dict with 'found', and on success 'hwnd', 'title', 'rect'.
    """
    target = title.lower()
    timeout_s, capped = clamp_wait_s(timeout)
    extra = capped_fields(timeout, capped)
    poll_s = max(0.05, min(5.0, int(poll_ms) / 1000.0))
    deadline = time.monotonic() + timeout_s
    while True:
        for hwnd, wtitle in _enum_windows():
            wl = wtitle.lower()
            if (wl == target) if exact else (target in wl):
                return {"found": True, "hwnd": int(hwnd), "title": wtitle, "rect": _window_rect(hwnd), **extra}
        if time.monotonic() >= deadline:
            return {"found": False, "title": title, "timeout": timeout_s, **extra}
        await HANDS.asleep(poll_s)


_IDLE_POLL_S = 0.1


@mcp.tool()
async def wait_for_window_idle(pid: int, timeout_ms: int = 5000) -> dict:
    """Wait until a process's UI message queue is idle (WaitForInputIdle).

    Useful right after launching an app before driving its UI. timeout_ms is capped at 120000 ('capped' is
    set when cut). Returns dict with 'state' (idle | timeout | not_gui_process | error).
    """
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000  # works across integrity levels (Vista+)
    PROCESS_QUERY_INFORMATION = 0x0400
    SYNCHRONIZE = 0x00100000
    try:
        requested_ms = int(timeout_ms)
    except (TypeError, ValueError):
        requested_ms = 5000
    timeout_s, capped = clamp_wait_s(requested_ms / 1000.0, default=5.0)
    extra = capped_fields(requested_ms, capped)
    h = _kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, False, int(pid))
    if not h:
        h = _kernel32.OpenProcess(PROCESS_QUERY_INFORMATION | SYNCHRONIZE, False, int(pid))
    if not h:
        return {"state": "error", "error": f"OpenProcess failed for pid {pid}"}
    try:
        # Poll with a zero-timeout WaitForInputIdle and yield to the event loop between polls, so a long
        # wait never stops the server from servicing pings / other calls.
        deadline = time.monotonic() + timeout_s
        while True:
            res = _user32.WaitForInputIdle(h, 0)
            if res == 0:
                return {"state": "idle", **extra}
            if res == 0x102:  # WAIT_TIMEOUT: not idle yet
                if time.monotonic() >= deadline:
                    return {"state": "timeout", **extra}
                await HANDS.asleep(_IDLE_POLL_S)
                continue
            break
    finally:
        _kernel32.CloseHandle(h)
    if res == 0xFFFFFFFF:  # WAIT_FAILED — commonly "process has no GUI message queue"
        return {"state": "not_gui_process",
                "hint": "this pid has no GUI input queue (console or UWP-hosted UI). "
                        "Use wait_for_window(title) to confirm readiness instead."}
    return {"state": "error", "code": res}
