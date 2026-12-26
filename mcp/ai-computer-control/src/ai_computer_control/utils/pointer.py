"""Putting the pointer on a place and clicking there. All tools that click by coordinates come through here.

Before anything is sent: the place belongs to the present arrangement of the screens, and a screen shows it (screens.py). After the pointer
has moved, and before the button goes down: the pointer really is there. All events go through the hands (hands.py).
"""

import pyautogui

from ai_computer_control.utils import screens
from ai_computer_control.utils.hands import adopt_pyautogui

adopt_pyautogui(pyautogui)      # every event gets Ruyi's signature and obeys the stop key

NEAR = 2        # so many pixels beside the place still count as there


def refusal(what, *points, arrangement=None):
    """Why nothing may be sent to these points, or None. `arrangement` is the number that came with them."""
    here = screens.now()
    no = screens.outdated(arrangement, here)
    if no or not here.screens:
        return no
    return next((screens.nowhere(what, x, y, here) for x, y in points if not here.at(x, y)), None)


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
    """The refusal when the pointer is not where it should be."""
    return {"ok": False, "error": f"cursor did not land on ({x},{y}) (it is at {at['actual_x']},{at['actual_y']}); {left_out}", **at}


def click(x, y, button="left", clicks=1, interval=0.0, arrangement=None):
    """One click, or several, at a place. Nothing is clicked when `ok` is False."""
    x, y = int(x), int(y)
    no = refusal("click", (x, y), arrangement=arrangement)
    if no:
        return no
    at = go(x, y)
    if not at["reached"]:
        return missed(x, y, at, "nothing was clicked, the click would hit something else")
    pyautogui.click(x=x, y=y, button=button, clicks=clicks, interval=interval)
    return {"ok": True, "x": x, "y": y, "button": button, "clicks": clicks, **at, **on(x, y)}


def on(x, y):
    """Notes that Ruyi acted there. With several screens the answer names the one, so that the next picture is taken of it."""
    here = screens.now()
    screen = screens.acted(x, y, here)
    return {"monitor": screen.number} if screen and len(here.screens) > 1 else {}


def tell(out, sent):
    """What became of the click, in the answer of a tool that has looked for the target itself."""
    out["clicked"] = sent["ok"]
    out.update({key: sent[key] for key in ("monitor", "arrangement_changed", "hint") if key in sent})
    if not sent["ok"]:
        out["click_error"] = sent["error"]
