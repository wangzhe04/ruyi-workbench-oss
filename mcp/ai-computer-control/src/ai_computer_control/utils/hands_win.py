"""The few Windows functions under hands.py: sending an event with a signature, the hot key, and the small label.

Everything that shows or listens belongs to the thread that calls it (hands._watch); Windows ties hot keys and windows to a
thread and takes them away when it ends. Tests put an object with the same methods in the place of ``Windows``.
"""

import ctypes
import itertools
import struct
import sys
from ctypes import wintypes as w

from ai_computer_control.utils import screens
from ai_computer_control.utils.hands import BUTTON, KEY, MODIFIER, SIGNATURE, TALK

_SIZE = ctypes.c_size_t      # ULONG_PTR


class _Mouse(ctypes.Structure):
    _fields_ = [("dx", w.LONG), ("dy", w.LONG), ("data", w.DWORD), ("flags", w.DWORD), ("time", w.DWORD), ("extra", _SIZE)]


class _Key(ctypes.Structure):
    _fields_ = [("vk", w.WORD), ("scan", w.WORD), ("flags", w.DWORD), ("time", w.DWORD), ("extra", _SIZE)]


class _Either(ctypes.Union):
    _fields_ = [("mouse", _Mouse), ("key", _Key)]


class Input(ctypes.Structure):
    _fields_ = [("kind", w.DWORD), ("of", _Either)]


def key_input(vk, scan, flags):
    return Input(1, _Either(key=_Key(vk, scan, flags, 0, SIGNATURE)))


def mouse_input(flags, dx, dy, data):
    return Input(0, _Either(mouse=_Mouse(dx, dy, data & 0xFFFFFFFF, flags, 0, SIGNATURE)))


def events_of(count, inputs):
    """What a caller of SendInput handed over (an INPUT, an array of them, or byref of one), as (kind, fields)."""
    first = getattr(inputs, "_obj", inputs)
    rows = (Input * int(getattr(count, "value", count))).from_address(ctypes.addressof(first))
    for row in rows:
        if row.kind == 1:
            yield "key", (row.of.key.vk, row.of.key.scan, row.of.key.flags)
        elif row.kind == 0:
            yield "mouse", (row.of.mouse.flags, row.of.mouse.dx, row.of.mouse.dy, row.of.mouse.data)


_classes = itertools.count(1)      # a class keeps the function it was registered with, so each Windows object has its own
_PROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, w.HWND, w.UINT, w.WPARAM, w.LPARAM)


class _Class(ctypes.Structure):
    _fields_ = [("size", w.UINT), ("style", w.UINT), ("proc", _PROC), ("extra", ctypes.c_int), ("own", ctypes.c_int), ("module", w.HINSTANCE),
                ("icon", w.HANDLE), ("cursor", w.HANDLE), ("brush", w.HANDLE), ("menu", w.LPCWSTR), ("name", w.LPCWSTR), ("small", w.HANDLE)]


class _Paint(ctypes.Structure):
    _fields_ = [("dc", w.HDC), ("erase", w.BOOL), ("rect", w.RECT), ("a", w.BOOL), ("b", w.BOOL), ("c", ctypes.c_byte * 32)]


class _Monitor(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("all", w.RECT), ("work", w.RECT), ("flags", w.DWORD)]


class _Device(ctypes.Structure):
    _fields_ = [("page", w.USHORT), ("usage", w.USHORT), ("flags", w.DWORD), ("window", w.HWND)]


_RAW_HEAD = 8 + 2 * ctypes.sizeof(ctypes.c_void_p)      # RAWINPUTHEADER


def _user32():
    u = ctypes.WinDLL("user32", use_last_error=True)      # an own object: argtypes set here change nothing for others
    u.SendInput.argtypes = [w.UINT, ctypes.POINTER(Input), ctypes.c_int]
    u.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
    u.GetAsyncKeyState.argtypes, u.GetAsyncKeyState.restype = [ctypes.c_int], ctypes.c_short
    u.RegisterHotKey.argtypes = [w.HWND, ctypes.c_int, w.UINT, w.UINT]
    u.UnregisterHotKey.argtypes = [w.HWND, ctypes.c_int]
    u.MsgWaitForMultipleObjectsEx.argtypes = [w.DWORD, ctypes.c_void_p, w.DWORD, w.DWORD, w.DWORD]
    u.PeekMessageW.argtypes = [ctypes.POINTER(w.MSG), w.HWND, w.UINT, w.UINT, w.UINT]
    u.DispatchMessageW.argtypes, u.DispatchMessageW.restype = [ctypes.POINTER(w.MSG)], ctypes.c_ssize_t
    u.DefWindowProcW.argtypes, u.DefWindowProcW.restype = [w.HWND, w.UINT, w.WPARAM, w.LPARAM], ctypes.c_ssize_t
    u.RegisterClassExW.argtypes, u.RegisterClassExW.restype = [ctypes.POINTER(_Class)], w.ATOM
    u.CreateWindowExW.argtypes = [w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD, *[ctypes.c_int] * 4, w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID]
    u.CreateWindowExW.restype = w.HWND
    u.SetWindowPos.argtypes = [w.HWND, w.HWND, *[ctypes.c_int] * 4, w.UINT]
    u.ShowWindow.argtypes, u.DestroyWindow.argtypes = [w.HWND, ctypes.c_int], [w.HWND]
    u.SetLayeredWindowAttributes.argtypes = [w.HWND, w.DWORD, ctypes.c_byte, w.DWORD]
    u.SetWindowDisplayAffinity.argtypes = [w.HWND, w.DWORD]
    u.SetWindowRgn.argtypes = [w.HWND, w.HANDLE, w.BOOL]
    u.InvalidateRect.argtypes, u.GetClientRect.argtypes = [w.HWND, ctypes.c_void_p, w.BOOL], [w.HWND, ctypes.POINTER(w.RECT)]
    u.BeginPaint.argtypes, u.BeginPaint.restype = [w.HWND, ctypes.POINTER(_Paint)], w.HDC
    u.EndPaint.argtypes = [w.HWND, ctypes.POINTER(_Paint)]
    u.FillRect.argtypes = [w.HDC, ctypes.POINTER(w.RECT), w.HANDLE]
    u.DrawTextW.argtypes = [w.HDC, w.LPCWSTR, ctypes.c_int, ctypes.POINTER(w.RECT), w.UINT]
    u.GetDC.argtypes, u.GetDC.restype, u.ReleaseDC.argtypes = [w.HWND], w.HDC, [w.HWND, w.HDC]
    u.GetCursorPos.argtypes = [ctypes.POINTER(w.POINT)]
    u.RegisterRawInputDevices.argtypes = [ctypes.POINTER(_Device), w.UINT, w.UINT]
    u.GetRawInputData.argtypes, u.GetRawInputData.restype = [w.LPARAM, w.UINT, ctypes.c_void_p, ctypes.POINTER(w.UINT), w.UINT], w.UINT
    u.MonitorFromPoint.argtypes, u.MonitorFromPoint.restype = [w.POINT, w.DWORD], w.HANDLE
    u.GetMonitorInfoW.argtypes = [w.HANDLE, ctypes.POINTER(_Monitor)]
    return u


def _gdi32():
    g = ctypes.WinDLL("gdi32")
    g.CreateFontW.argtypes, g.CreateFontW.restype = [*[ctypes.c_int] * 5, *[w.DWORD] * 8, w.LPCWSTR], w.HANDLE
    g.CreateSolidBrush.argtypes, g.CreateSolidBrush.restype = [w.DWORD], w.HANDLE
    g.CreateRoundRectRgn.argtypes, g.CreateRoundRectRgn.restype = [ctypes.c_int] * 6, w.HANDLE
    g.SelectObject.argtypes, g.SelectObject.restype = [w.HDC, w.HANDLE], w.HANDLE
    g.DeleteObject.argtypes = [w.HANDLE]
    g.SetTextColor.argtypes, g.SetBkMode.argtypes = [w.HDC, w.DWORD], [w.HDC, ctypes.c_int]
    g.GetDeviceCaps.argtypes = [w.HDC, ctypes.c_int]
    return g


class Windows:
    WM_HOTKEY, WM_PAINT, WM_NCHITTEST, WM_INPUT = 0x0312, 0x000F, 0x0084, 0x00FF
    MOD_NOREPEAT = 0x4000

    def __init__(self):
        self._u, self._g = _user32(), _gdi32()
        kernel = ctypes.WinDLL("kernel32")
        kernel.GetModuleHandleW.argtypes, kernel.GetModuleHandleW.restype = [w.LPCWSTR], w.HMODULE
        self._module = kernel.GetModuleHandleW(None)
        self._label = self._font = self._proc = self._ear = None
        self._size = 0
        self._found, self._raw = [], ctypes.create_string_buffer(256)
        self._text = ""

    # ── events ──
    # False: Windows has not taken it. For a program with more rights it says nothing (front.Windows.out_of_reach).
    def key(self, vk, scan, flags):
        return self._u.SendInput(1, ctypes.byref(key_input(vk, scan, flags)), ctypes.sizeof(Input)) == 1

    def mouse(self, flags, dx, dy, data):
        return self._u.SendInput(1, ctypes.byref(mouse_input(flags, dx, dy, data)), ctypes.sizeof(Input)) == 1

    def move(self, x, y):
        return self._u.SetCursorPos(x, y)

    def is_down(self, vk):
        return bool(self._u.GetAsyncKeyState(vk) & 0x8000)

    @staticmethod
    def speaks_chinese():
        return ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF == 0x04

    # ── the hot key ──
    def register(self, number, mods, vk):
        """False when another program owns the combination. Without a window the message goes to this thread."""
        return bool(self._u.RegisterHotKey(None, number, mods | self.MOD_NOREPEAT, vk))

    def unregister(self, number):
        self._u.UnregisterHotKey(None, number)

    def messages(self, ms):
        """Waits up to `ms` and handles what came. "hotkey" for each press of the stop key, a number for each event of the person
        while watch_input is on: how far the mouse went, or BUTTON, KEY, MODIFIER, TALK (hands.py)."""
        self._u.MsgWaitForMultipleObjectsEx(0, None, ms, 0x04FF, 0x0004)
        self._found = found = []
        msg = w.MSG()
        while self._u.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1):
            if msg.message == self.WM_HOTKEY and not msg.hWnd:
                found.append("hotkey")
            else:
                self._u.DispatchMessageW(ctypes.byref(msg))
        return found

    # ── the person's own events ──
    # Raw Input tells what happened in every program without slowing anybody, unlike a hook. It is on only while a tool sends input.
    def watch_input(self, on):
        if on == bool(self._ear):
            return
        if on:
            self._register_class()
            self._ear = self._u.CreateWindowExW(0, self._class, "", 0, 0, 0, 0, 0, w.HWND(-3), None, self._module, None)      # HWND_MESSAGE: never visible
        rows = (_Device * 2)(*(_Device(1, usage, 0x100 if on else 0x1, self._ear if on else None) for usage in (2, 6)))      # mouse, keyboard; INPUTSINK or REMOVE
        self._u.RegisterRawInputDevices(rows, 2, ctypes.sizeof(_Device))
        if not on:
            self._u.DestroyWindow(self._ear)
            self._ear = None

    talk = frozenset()      # the keys with which the person talks to Ruyi

    def _heard(self, handle):
        """One event. Read are: the signature, how far, and whether something went down. Of a key only this is told: a modifier, the talk key, or another."""
        size = w.UINT(ctypes.sizeof(self._raw))
        if self._u.GetRawInputData(handle, 0x10000003, self._raw, ctypes.byref(size), _RAW_HEAD) in (0, 0xFFFFFFFF):
            return
        kind = struct.unpack_from("<I", self._raw, 0)[0]
        if kind == 0:
            flags, _, buttons, _, _, dx, dy, extra = struct.unpack_from("<HHHHIiiI", self._raw, _RAW_HEAD)
            weight = BUTTON if buttons else 8 if flags & 1 else abs(dx) + abs(dy)      # flags & 1: absolute places, as from a remote desktop
        elif kind == 1:
            scan, flags, _, vk, _, extra = struct.unpack_from("<HHHHII", self._raw, _RAW_HEAD)
            weight = 0 if flags & 1 else self._kind(vk, scan, bool(flags & 2))
        else:
            return
        if extra != SIGNATURE and weight:
            self._found.append(weight)

    def _kind(self, vk, scan, right):
        """Raw Input says Ctrl, Alt and Shift without the side; the talk key may be one of them."""
        side = {0x10: 0xA1 if scan == 0x36 else 0xA0, 0x11: 0xA3 if right else 0xA2, 0x12: 0xA5 if right else 0xA4}.get(vk, vk)
        return TALK if self.talk & {vk, side} else MODIFIER if side != vk or vk in (0x5B, 0x5C) else KEY

    def anything_down(self, but=frozenset()):
        both = {0xA0: 0x10, 0xA1: 0x10, 0xA2: 0x11, 0xA3: 0x11, 0xA4: 0x12, 0xA5: 0x12}      # a side of Ctrl, Alt or Shift, and the key without its side
        return any(self._u.GetAsyncKeyState(vk) & 0x8000 for vk in {*range(1, 255)} - but - {both[vk] for vk in but if vk in both})

    # ── the label ──
    # Clicks go through it, it never gets the focus, and it is left out of every picture of the screen, Ruyi's own included.
    # Windows before 10 2004 cannot leave it out; there is no label then, or Ruyi would see and measure its own words.
    def show(self, text):
        try:
            self._text = text
            if not self._label:
                self._create()
            if self._label:
                self._place()
        except Exception as e:  # noqa: BLE001 — the label is a help, the stop key works without it
            print(f"[Ruyi Computer Control] no label: {type(e).__name__}: {e}", file=sys.stderr)
            self.hide()

    def hide(self):
        if self._label:
            self._u.DestroyWindow(self._label)
        if self._font:
            self._g.DeleteObject(self._font)
        self._label = self._font = None

    def _register_class(self):
        if not self._proc:
            self._proc, self._class = _PROC(self._on_message), f"RuyiHands{next(_classes)}"
            self._u.RegisterClassExW(ctypes.byref(_Class(ctypes.sizeof(_Class), 0, self._proc, 0, 0, self._module, None, None, None, None, self._class, None)))

    def _create(self):
        self._register_class()
        # LAYERED | TRANSPARENT | TOPMOST | TOOLWINDOW | NOACTIVATE, a popup; no title, so that no list of windows names it
        window = self._u.CreateWindowExW(0x80000 | 0x20 | 0x8 | 0x80 | 0x08000000, self._class, "", 0x80000000, 0, 0, 1, 1, None, None, self._module, None)
        if not window:
            return
        if not self._u.SetWindowDisplayAffinity(window, 0x11):      # WDA_EXCLUDEFROMCAPTURE
            self._u.DestroyWindow(window)
            return
        self._u.SetLayeredWindowAttributes(window, 0, ctypes.c_byte(-24), 2)
        self._label = window

    def _place(self):
        u, g, at, box = self._u, self._g, w.POINT(), w.RECT()
        u.GetCursorPos(ctypes.byref(at))
        monitor, screen = u.MonitorFromPoint(at, 2), _Monitor(ctypes.sizeof(_Monitor))
        u.GetMonitorInfoW(monitor, ctypes.byref(screen))
        dc, size = u.GetDC(None), screens.WINDOWS.dpi(monitor) / 96      # as large as that screen shows its own words
        if self._font and size != self._size:
            g.DeleteObject(self._font)
            self._font = None
        self._size = size
        if not self._font:
            self._font = g.CreateFontW(-round(13 * size), 0, 0, 0, 500, 0, 0, 0, 1, 0, 0, 5, 0, "Microsoft YaHei UI")
        before = g.SelectObject(dc, self._font)
        u.DrawTextW(dc, self._text, -1, ctypes.byref(box), 0x0400 | 0x0020)      # CALCRECT | SINGLELINE
        g.SelectObject(dc, before)
        u.ReleaseDC(None, dc)
        width, height = box.right + round(28 * size), box.bottom + round(10 * size)
        left = (screen.work.left + screen.work.right - width) // 2
        u.SetWindowRgn(self._label, g.CreateRoundRectRgn(0, -height, width + 1, height + 1, height // 2, height // 2), True)
        u.SetWindowPos(self._label, w.HWND(-1), left, screen.work.top, width, height, 0x0010 | 0x0040)      # NOACTIVATE | SHOWWINDOW
        u.InvalidateRect(self._label, None, True)

    def _on_message(self, window, message, wp, lp):
        if message == self.WM_NCHITTEST:
            return -1      # HTTRANSPARENT
        if message == self.WM_INPUT:
            self._heard(lp)
        if message == self.WM_PAINT:
            paint, u, g = _Paint(), self._u, self._g
            dc = u.BeginPaint(window, ctypes.byref(paint))
            box = w.RECT(0, 0, 10000, 10000)
            brush = g.CreateSolidBrush(0x00302A26)
            u.FillRect(dc, ctypes.byref(box), brush)
            g.DeleteObject(brush)
            u.GetClientRect(window, ctypes.byref(box))
            g.SetBkMode(dc, 1)
            g.SetTextColor(dc, 0x00F5F5F5)
            before = g.SelectObject(dc, self._font)
            u.DrawTextW(dc, self._text, -1, ctypes.byref(box), 0x0001 | 0x0004 | 0x0020)      # CENTER | VCENTER | SINGLELINE
            g.SelectObject(dc, before)
            u.EndPaint(window, ctypes.byref(paint))
            return 0
        return self._u.DefWindowProcW(window, message, wp, lp)
