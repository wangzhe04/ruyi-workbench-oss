"""Invented screens for the tests: they take the place of screens.WINDOWS, and of the pointer and the pictures of Windows. No real screen
is read, no event reaches the desktop. The windows in front are invented as well (front_fakes.py). Not a test itself."""

import random

import front_fakes
from ai_computer_control.utils import screens
from ai_computer_control.utils.screens import Screen

front_fakes.plug()


def screen(name, left, top, width, height, scale=100, turned=0, primary=False, port=1):
    """`name` is maker and model; two screens of one model differ in the socket. The taskbar is at the bottom of the main screen."""
    model, _, socket = name.partition("/")
    device = rf"\\?\DISPLAY#{model}#5&22b1bb3c&0&UID{socket or 4352}#{{e6f07b5f-ee97-4a90-b076-33f57bf4eaa7}}"
    bar = round(48 * scale / 100) if primary else 0
    return Screen(device, left, top, left + width, top + height, (left, top, left + width, top + height - bar), 96 * scale // 100, turned,
                  primary, rf"\\.\DISPLAY{port}")


MAIN = screen("HEC107A", 0, 0, 2560, 1440, primary=True)
# What people have on their desks. The main screen always begins at (0, 0).
TABLE = {
    "one screen": [MAIN],
    "one at 250 %": [screen("LEN4K", 0, 0, 3840, 2400, 250, primary=True)],
    "second on the right, 150 %": [MAIN, screen("DEL41A8", 2560, 0, 3840, 2160, 150)],
    "second on the left, lower and smaller": [MAIN, screen("CMN1652", -1920, 360, 1920, 1080, 125)],
    "second above, 200 %": [MAIN, screen("DEL41A8", -640, -2160, 3840, 2160, 200)],
    "laptop below and left, 175 %": [MAIN, screen("CMN1652", -400, 1440, 2880, 1800, 175)],
    "portrait on the left": [MAIN, screen("DEL41A8", -1440, -700, 1440, 2560, turned=90)],
    "ultra wide with a small one": [screen("GSM5B0A", 0, 0, 5120, 1440, primary=True), screen("AUO21ED", 5120, 700, 1366, 768, 100)],
    "a gap between them": [MAIN, screen("DEL41A8", 3000, 200, 1920, 1080)],
    "touching only at a corner": [MAIN, screen("DEL41A8", 2560, 1440, 1920, 1080, 150)],
    "three: left, main, right": [MAIN, screen("DEL41A8/1", -3840, 0, 3840, 2160, 225), screen("DEL41A8/2", 2560, 100, 1920, 1080)],
    "three: main on the right, small": [screen("CMN1652", 0, 0, 1920, 1200, 125, primary=True), screen("DEL41A8/1", -7680, -300, 3840, 2160, 150),
                                        screen("DEL41A8/2", -3840, -300, 3840, 2160, 150)],
    "three wide ones": [screen("GSM5B0A/1", 0, 0, 5120, 1440, primary=True), screen("GSM5B0A/2", 5120, 0, 5120, 1440), screen("GSM5B0A/3", -5120, 0, 5120, 1440)],
}


def invented(seed, count):
    """`count` arrangements of one to four screens: each new one stands at some side of one that is there, flush or shifted, now and then
    with a gap, and never upon another. Then one of them becomes the main one, and everything is counted from its corner."""
    chance = random.Random(seed)
    sizes = [(1920, 1080), (2560, 1440), (3840, 2160), (1366, 768), (1920, 1200), (2880, 1800), (3440, 1440), (5120, 1440), (1280, 1024)]
    for _ in range(count):
        rects = []
        for _ in range(chance.choice((1, 2, 2, 2, 3, 3, 4))):
            turned = chance.choice((0, 0, 0, 90, 180, 270))
            width, height = chance.choice(sizes)
            if turned in (90, 270):
                width, height = height, width
            for _attempt in range(50):
                if rects:
                    x, y, w, h, _turned = chance.choice(rects)
                    gap, slide = chance.choice((0, 0, 0, 0, chance.randrange(1, 400))), chance.random()
                    across, down = x + round(slide * (w + width)) - width, y + round(slide * (h + height)) - height
                    left, top = chance.choice(((x + w + gap, down), (x - width - gap, down), (across, y + h + gap), (across, y - height - gap)))
                else:
                    left = top = 0
                if all(left + width <= x or x + w <= left or top + height <= y or y + h <= top for x, y, w, h, _turned in rects):
                    rects.append((left, top, width, height, turned))
                    break
        main = chance.randrange(len(rects))
        x0, y0 = rects[main][:2]
        yield [screen(f"INV{i:04d}", x - x0, y - y0, w, h, chance.choice((100, 100, 125, 150, 175, 200, 225, 250)), turned, i == main, i + 1)
               for i, (x, y, w, h, turned) in enumerate(rects)]


class Desk:
    """A computer with these screens. It moves the pointer as Windows does: a place that no screen shows becomes the nearest one that does."""

    def __init__(self, *rows):
        self.rows, self.at, self.clicks, self.asked = list(rows), (0, 0), [], 0
        self.beside = []        # so many moves end this far beside the place; one to where the pointer already is ends there

    def screens(self):
        self.asked += 1
        return list(self.rows)

    def dpi(self, _monitor):
        return 96

    def move(self, x, y, *_, **__):
        if self.beside and (x, y) != self.at:
            x += self.beside.pop(0)

        def pushed(s):
            return min(max(x, s.left), s.right - 1), min(max(y, s.top), s.bottom - 1)
        self.at = min(map(pushed, self.rows), key=lambda p: (p[0] - x) ** 2 + (p[1] - y) ** 2)
        return 1

    def click(self, x=None, y=None, **how):
        if x is not None:
            self.move(x, y)
        self.clicks.append(self.at)


def plug(*rows, again=True):
    """The screens of this process are these from now on. `again`: as in a new process, with no numbers and no look from before."""
    if again:
        screens._numbers.clear()
        screens._looked = None
    screens.WINDOWS = Desk(*rows)
    return screens.WINDOWS
