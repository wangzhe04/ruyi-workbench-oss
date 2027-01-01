"""Putting the pointer on a place and clicking there. All tools that click by coordinates come through here.

Before anything is sent: the place belongs to the present arrangement of the screens, and a screen shows it (screens.py). After the pointer
has moved, and before the button goes down: the pointer really is there, and so is the window that was there before. All events go through the hands
(hands.py).
"""

import pyautogui

from ai_computer_control.utils import front, screens
from ai_computer_control.utils.hands import HANDS, adopt_pyautogui
from ai_computer_control.utils.sharing import SHARE

adopt_pyautogui(pyautogui)      # every event gets Ruyi's signature and obeys the stop key

NEAR = 2        # so many pixels beside the place still count as there


def refusal(what, *points, arrangement=None):
    """Why nothing may be sent to these points, or None. `arrangement` is the number that came with them. Raises NotYours when the window there
    was not handed over (sharing.py)."""
    here = screens.now()
    no = screens.outdated(arrangement, here)
    no = no or here.screens and next((screens.nowhere(what, x, y, here) for x, y in points if not here.at(x, y)), None)
    if no:
        return no
    for point in points:
        SHARE.real(under(*point), point)
    return None


def where():
    at = pyautogui.position()
    return int(at.x), int(at.y)


def landed(x, y):
    at = where()
    return {"actual_x": at[0], "actual_y": at[1], "reached": abs(at[0] - x) <= NEAR and abs(at[1] - y) <= NEAR}


def go(x, y, **how):
    """Moves there and reads where the pointer is now. On the way to a screen with another scaling Windows can set it down beside the place;
    from there the second attempt arrives."""
    pyautogui.moveTo(x, y, **how)
    at = landed(x, y)
    if not at["reached"]:
        pyautogui.moveTo(x, y)
        at = landed(x, y)
    return at


def missed(x, y, at, left_out):
    """The refusal when the pointer did not get where it should be."""
    return {"ok": False, "error": f"cursor did not land on ({x},{y}) (it was at {at['actual_x']},{at['actual_y']}); {left_out}", **at}


def under(x, y):
    return front.WINDOWS.under(x, y) if front.WINDOWS else 0


class Elsewhere(Exception):
    """The button would go down on something else than it was meant for. Nothing was pressed; `answer` says why."""

    def __init__(self, error, **more):
        super().__init__(error)
        self.answer = {"ok": False, "error": error, "window_changed": True, **more}      # a batch ends here (batch._astray)


def pressing(x, y, meant, sure=None):
    """Around what puts a button down: right before that it is asked whether the window under the pointer still is `meant`, whether it takes clicks
    from Ruyi, and what `sure` says (None, or a refusal). Raises Elsewhere."""
    def look():
        point = where()
        there = under(*point)
        if there != meant:      # a menu that opens under the pointer, a bar that slides in, a window that came just now
            raise Elsewhere("another window came under the pointer while it moved there; nothing was clicked. Look again: the pointer stands there now.", in_front=front.names(there))
        if front.WINDOWS and front.WINDOWS.out_of_reach(there):
            raise Elsewhere("this window belongs to a program with more rights than Ruyi (run as administrator), and Windows lets no click through to it; nothing was clicked. "
                            "The person has to do this step.", window_changed=False, in_front=front.names(there))
        no = sure and sure(*point)
        if no:
            raise Elsewhere(**no)
        at = landed(x, y)
        actual = at["actual_x"], at["actual_y"]
        if not at["reached"] or sure and actual != point or under(*actual) != meant:
            raise Elsewhere("The pointer or window moved before the press. Nothing was clicked.", **at)
    return HANDS.on_press(look)


def click(x, y, button="left", clicks=1, interval=0.0, arrangement=None, sure=None):
    """One click, or several, at a place. Nothing is clicked when `ok` is False. `sure` is asked right before the button goes down: None, or the
    refusal."""
    x, y = int(x), int(y)
    no = refusal("click", (x, y), arrangement=arrangement)
    if no:
        return no
    meant = under(x, y)
    at = go(x, y)
    if not at["reached"]:
        return missed(x, y, at, "nothing was clicked, the click would hit something else")
    for count in range(clicks):
        try:
            with pressing(x, y, meant, sure if not count else None):
                pyautogui.click(x=x, y=y, button=button, _pause=count == clicks - 1)
        except Elsewhere as e:
            if count:      # the first click has closed a menu or opened a window: the second is not meant for what is there now
                e.answer.update(error=f"another window came under the pointer after click {count} of {clicks}; no more was clicked. Look at it.", clicks=count)
            return {**at, **e.answer}
        if count < clicks - 1:
            HANDS.sleep(interval)
    return {"ok": True, "x": x, "y": y, "button": button, "clicks": clicks, **at, **on(x, y)}


def click_found(x, y, rect, picture, arrangement=None):
    """A click on something that was found in a picture: words, or a small picture. Finding it takes a while, so the place is looked at once more, before
    the pointer gets there and the program paints it in another colour. `picture`: (the image, its place on the desktop), or None."""
    if picture and _other(*picture, rect):
        return {"ok": False, "error": "something else is at this place now than when it was found; nothing was clicked. Look again.", "window_changed": True, "x": x, "y": y}
    return click(x, y, arrangement=arrangement)


def _other(image, origin, rect):
    """Whether this part of the screen looks different from the image. Not when only a caret blinks in it or the colours change a little. When it
    cannot be checked, refuse the click."""
    from PIL import Image, ImageChops, ImageStat
    from ai_computer_control.utils.image import grab_screen
    left, top, width, height = (int(rect[key]) for key in ("left", "top", "width", "height"))
    at = left - origin[0], top - origin[1]
    if width < 2 or height < 2:
        return False
    try:
        now = grab_screen(region=(left, top, width, height))[0].convert("L")
    except Exception:  # noqa: BLE001
        return True
    before = image.crop((*at, at[0] + width, at[1] + height)).convert("L")
    if now.size != before.size:
        return True
    apart = lambda one, other: ImageStat.Stat(ImageChops.difference(one, other)).mean[0]  # noqa: E731
    drawn = apart(before, Image.new("L", before.size, ImageStat.Stat(before).median[0]))      # how much is written there at all, on the colour of the ground
    return apart(before, now) > max(6, drawn / 2)


def on(x, y):
    """With several screens the answer names the one on which Ruyi acted, so that the next picture is taken of it."""
    here = screens.now()
    screen = here.at(x, y)
    return {"monitor": screen.number} if screen and len(here.screens) > 1 else {}


def tell(out, sent):
    """What became of the click, in the answer of a tool that has looked for the target itself."""
    out["clicked"] = sent["ok"]
    out.update({key: sent[key] for key in ("monitor", "arrangement_changed", "hint") if key in sent})
    if not sent["ok"]:
        out["click_error"] = sent["error"]
