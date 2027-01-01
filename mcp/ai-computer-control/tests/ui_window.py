"""A small window of plain Windows controls, to be looked at and pressed by smoke_ui_windows.py. It never takes the keyboard (WS_EX_NOACTIVATE, shown
without being activated) and stays at the bottom of the pile. Not a test itself.

  python ui_window.py <title> <number of further buttons> <milliseconds until it answers> [fields] [usual]
fields: a field of several lines, a list that folds out and one with lines to choose, and the window writes down what it is told of them.
usual: a window like any other, which can be activated. Only for a desktop that nobody sees (test_usual).
Its handle is the first line it prints. It ends when stdin is closed.
"""

import ctypes as C
import sys
import threading
from ctypes import wintypes as W

title, extra, delay = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
u, k = C.windll.user32, C.windll.kernel32
u.SetProcessDpiAwarenessContext(C.c_void_p(-4))
PROC = C.WINFUNCTYPE(C.c_ssize_t, W.HWND, W.UINT, W.WPARAM, W.LPARAM)
u.DefWindowProcW.argtypes, u.DefWindowProcW.restype = [W.HWND, W.UINT, W.WPARAM, W.LPARAM], C.c_ssize_t
u.CreateWindowExW.argtypes = [W.DWORD, W.LPCWSTR, W.LPCWSTR, W.DWORD, *[C.c_int] * 4, W.HWND, C.c_void_p, W.HINSTANCE, C.c_void_p]
u.CreateWindowExW.restype = W.HWND
u.SetWindowPos.argtypes = [W.HWND, C.c_void_p, *[C.c_int] * 4, W.UINT]
u.SetWindowTextW.argtypes, u.SetTimer.argtypes, u.KillTimer.argtypes = [W.HWND, W.LPCWSTR], [W.HWND, C.c_size_t, W.UINT, C.c_void_p], [W.HWND, C.c_size_t]
u.PostMessageW.argtypes, u.DestroyWindow.argtypes, u.EnableWindow.argtypes = [W.HWND, W.UINT, W.WPARAM, W.LPARAM], [W.HWND], [W.HWND, W.BOOL]
u.ShowWindow.argtypes = [W.HWND, C.c_int]
k.GetModuleHandleW.restype, k.GetModuleHandleW.argtypes = W.HMODULE, [W.LPCWSTR]


class Class(C.Structure):
    _fields_ = [("style", W.UINT), ("proc", PROC), ("a", C.c_int), ("b", C.c_int), ("inst", W.HINSTANCE), ("icon", W.HANDLE), ("cursor", W.HANDLE),
                ("brush", W.HANDLE), ("menu", W.LPCWSTR), ("name", W.LPCWSTR)]


saved, here, second, heard = 0, {}, None, []


def child(parent, kind, text, at, number, style=0):
    x, y, width = at
    here[text or f"#{number}"] = handle = u.CreateWindowExW(0x200 if kind == "EDIT" else 0, kind, text, 0x50000000 | style, x, y, width, 24, parent, C.c_void_p(number), inst, None)
    return handle


def window(name, x, y, width, height):
    handle = u.CreateWindowExW(0 if "usual" in sys.argv[4:] else 0x08000000 | 0x80, "RuyiSmokeWindow", name, 0x00CF0000, x, y, width, height, None, None, inst, None)
    u.ShowWindow(handle, 4)
    u.SetWindowPos(handle, C.c_void_p(1), 0, 0, 0, 0, 0x0013)
    return handle


def answer():
    global saved
    saved += 1
    u.SetWindowTextW(here["status"], f"saved {saved}")


def pressed(number, top):
    global second
    if number == 101:
        u.SetTimer(top, 1, delay, None) if delay else answer()
    elif number == 103:      # another page
        for name in ("Name", "#201", "Agree", "Next page"):
            u.DestroyWindow(here.pop(name))
        child(top, "STATIC", "City", (10, 12, 60), 11)
        child(top, "EDIT", "", (80, 10, 180), 211, 0x00810000)
        child(top, "BUTTON", "Back", (420, 10, 80), 105, 0x00010000)
    elif number == 104:
        second = window(title + " two", 60, 60, 300, 160)
        child(second, "STATIC", "The file is there already.", (10, 10, 240), 21)
        child(second, "BUTTON", "Yes", (10, 50, 80), 121, 0x00010000)
    elif number == 121:
        u.DestroyWindow(second)
    elif number == 107:      # the same controls with other words: only the label changes, and Windows notes nothing for the field
        u.SetWindowTextW(here["Name"], "IBAN")
    elif number == 106:
        u.EnableWindow(here["Save"], False)


@PROC
def proc(handle, message, wp, lp):
    if message == 0x0111 and wp & 0xFFFF in (401, 402, 403):
        heard.append(f"{wp & 0xFFFF}:{wp >> 16:x}")
        u.SetWindowTextW(here["heard"], "heard " + " ".join(heard[-4:]))
        return 0
    if message == 0x0111:
        pressed(wp, handle)
        return 0
    if message == 0x0113:
        u.KillTimer(handle, 1)
        answer()
        return 0
    if message == 0x0002 and handle == top:
        u.PostQuitMessage(0)
        return 0
    return u.DefWindowProcW(handle, message, wp, lp)


inst = k.GetModuleHandleW(None)
kind = Class(0, proc, 0, 0, inst, None, None, 16, None, "RuyiSmokeWindow")
u.RegisterClassW(C.byref(kind))
top = 0
top = window(title, max(0, u.GetSystemMetrics(0) - 940), max(0, u.GetSystemMetrics(1) - 500), 900, 420)
child(top, "STATIC", "Name", (10, 12, 60), 1)
child(top, "EDIT", "", (80, 10, 180), 201, 0x00810000)
child(top, "BUTTON", "Agree", (280, 10, 120), 204, 0x00010003)
child(top, "BUTTON", "Save", (520, 10, 80), 101, 0x00010000)
child(top, "BUTTON", "Next page", (610, 10, 90), 103, 0x00010000)
child(top, "BUTTON", "Ask", (710, 10, 60), 104, 0x00010000)
child(top, "BUTTON", "Lock", (780, 10, 60), 106, 0x00010000)
child(top, "BUTTON", "Continue", (420, 40, 80), 107, 0x00010000)
here["status"] = child(top, "STATIC", "not saved", (10, 44, 300), 301)
for at in range(extra):
    child(top, "BUTTON", f"Item {at + 1}", (10 + at % 8 * 108, 76 + at // 8 * 26, 104), 1000 + at, 0x00010000)
if "fields" in sys.argv[4:]:
    child(top, "STATIC", "Notes", (10, 80, 60), 2)
    child(top, "EDIT", "#401", (80, 80, 180), 401, 0x00810004)
    child(top, "STATIC", "Place", (280, 80, 60), 3)
    place = child(top, "COMBOBOX", "#402", (350, 80, 120), 402, 0x00210003)
    u.SetWindowPos(place, None, 0, 0, 120, 200, 0x0006)
    u.SendMessageW.argtypes = [W.HWND, W.UINT, W.WPARAM, W.LPCWSTR]
    for city in ("Oslo", "Paris", "Rome"):
        u.SendMessageW(place, 0x0143, 0, city)
    lines = child(top, "LISTBOX", "#403", (80, 110, 180), 403, 0x00810001)
    u.SetWindowPos(lines, None, 0, 0, 180, 70, 0x0006)
    for line in ("Everything", "Paper", "Lamps"):
        u.SendMessageW(lines, 0x0180, 0, line)
    here["heard"] = child(top, "STATIC", "heard nothing", (480, 84, 300), 302)
    heard.clear()
print(top, flush=True)
threading.Thread(target=lambda: (sys.stdin.read(), u.PostMessageW(top, 0x0010, 0, 0)), daemon=True).start()
message = W.MSG()
while u.GetMessageW(C.byref(message), None, 0, 0) > 0:
    u.TranslateMessage(C.byref(message))
    u.DispatchMessageW(C.byref(message))
