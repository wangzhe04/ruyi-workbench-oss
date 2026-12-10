"""Click the confirmation button on one fixture-owned Win32 credential dialog."""
import ctypes
import sys
import time
from ctypes import wintypes

user = ctypes.WinDLL("user32", use_last_error=True)
callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
user.EnumWindows.argtypes = [callback, wintypes.LPARAM]
user.EnumChildWindows.argtypes = [wintypes.HWND, callback, wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]


def windows(parent=None):
    handles = []

    @callback
    def collect(hwnd, _):
        handles.append(hwnd)
        return True

    if parent is None:
        user.EnumWindows(collect, 0)
    else:
        user.EnumChildWindows(parent, collect, 0)
    return handles


def window_text(hwnd, getter):
    buf = ctypes.create_unicode_buffer(16384)
    getter(hwnd, buf, len(buf))
    return buf.value


def confirm(pid, field):
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        for hwnd in windows():
            owner = wintypes.DWORD()
            user.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
            if owner.value != pid or window_text(hwnd, user.GetClassNameW) != "#32770":
                continue
            children = windows(hwnd)
            if not any(field in window_text(ch, user.GetWindowTextW) for ch in children):
                continue
            buttons = [ch for ch in children if window_text(ch, user.GetClassNameW) == "Button"]
            if len(buttons) == 1 and user.PostMessageW(buttons[0], 0x00F5, 0, 0):  # BM_CLICK
                return
        time.sleep(0.1)
    raise SystemExit("Expected credential dialog or confirmation button unavailable")


if __name__ == "__main__":
    confirm(int(sys.argv[1]), sys.argv[2])
