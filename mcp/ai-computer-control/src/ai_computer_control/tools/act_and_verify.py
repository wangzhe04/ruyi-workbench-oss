"""`act_and_verify` — perform one UI action and measure whether the screen actually changed.

Pattern: capture BEFORE -> execute the action (click / type / key) -> poll the region of interest until
it changes and then stops changing (bounded by settle_ms) -> capture AFTER -> compute the fraction of
pixels that differ. Everything is diffed in memory; shots are written to disk only when asked (or when
nothing changed, as evidence), downscaled, with collision-free names, and the directory is pruned. To keep the signal meaningful, a click with no
explicit region is diffed inside a tight box around the click point (whole-screen ambient churn — a
blinking clock, a toast — would otherwise swamp a small real change, or a one-char edit would read as
"nothing happened"). `changed_ratio_full` of the whole monitor that was acted on is always returned too so a change that
lands elsewhere (a dropdown, a dialog) is never missed. The pictures show ALL monitors: with a picture of the main one
only, a click on the second one read as "nothing happened" and was done again. What changes on another monitor is only
named: it may be the person who works there, or a film.
"""

import itertools
import os
import re
import time
from contextlib import nullcontext

from ai_computer_control.server import mcp
from ai_computer_control.paths import data_dir
from ai_computer_control.utils import front, screens
from ai_computer_control.utils.hands import HANDS

_POLL_MS = 80              # poll interval while waiting for the ROI to change / settle
_MIN_CHANGE_PX = 8         # fewer changed pixels than this in a poll is treated as ambient noise
_MAX_SETTLE_MS = 5000      # hard cap on settle_ms
_KEEP_SHOTS = 40           # newest before-/after- files kept in <data>/shots
_SHOT_WIDTH = 960          # saved shots are downscaled to this width
_SHOT_RE = re.compile(r"^(before|after)-.*\.(png|jpg)$")
_shot_counter = itertools.count(1)
_DONE_BUT_UNSEEN = "The action was done once, but whether it had an effect could not be seen. Look at the screen before you repeat it."
_ELSEWHERE = ("Something changed on a monitor other than the one that was acted on. It may have done so by itself (the person works there, a film "
              "runs): look there before you count it as the effect, or before you repeat the action.")

_VALID_ACTIONS = ("click", "type", "key")


def _shots_dir() -> str:
    d = os.path.join(data_dir(), "shots")
    try:
        os.makedirs(d, exist_ok=True)
    except Exception:
        pass
    return d


def _grab(region_tuple):
    """A picture of this region in desktop coordinates; without one, of the whole desktop with all its screens."""
    from ai_computer_control.utils.image import grab_screen
    return grab_screen(region=region_tuple, monitor="all" if screens.now().screens else None)[0]


def _virtual_bounds():
    """(x, y, w, h) of the whole virtual desktop (all monitors)."""
    return screens.now().box


def _clamp_roi(x, y, w, h, within=None):
    """Clamp a region of interest to `within` (default: the virtual-desktop bounds) so an edge/negative-coord click box
    can't crash the grab/crop."""
    try:
        vx, vy, vw, vh = within or _virtual_bounds()
    except Exception:
        vx, vy, vw, vh = 0, 0, 100000, 100000
    x = max(vx, min(int(x), vx + vw - 2))
    y = max(vy, min(int(y), vy + vh - 2))
    w = max(2, min(int(w), vx + vw - x))
    h = max(2, min(int(h), vy + vh - y))
    return (x, y, w, h)


def _foreground_rect():
    """(x, y, w, h) of the foreground window, or None."""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    try:
        hwnd = u.GetForegroundWindow()
        if not hwnd:
            return None
        r = wintypes.RECT()
        u.GetWindowRect(hwnd, ctypes.byref(r))
        w, h = r.right - r.left, r.bottom - r.top
        if w <= 0 or h <= 0:
            return None
        return (r.left, r.top, w, h)
    except Exception:
        return None


def _changed_stats(before, after):
    """(ratio, changed_pixels, total_pixels) over a small tolerance. Best-effort -> (0.0, 0, 0)."""
    try:
        from PIL import Image, ImageChops
        if before.size != after.size:
            after = after.resize(before.size, Image.NEAREST)
        gray = ImageChops.difference(before.convert("RGB"), after.convert("RGB")).convert("L")
        hist = gray.histogram()
        total = before.size[0] * before.size[1]
        if total <= 0:
            return 0.0, 0, 0
        tol = 16  # ignore sub-16 level noise (font AA, cursor blink)
        changed = sum(hist[tol:])
        return round(changed / float(total), 4), int(changed), int(total)
    except Exception:
        return 0.0, 0, 0


def _clip_box(img, region, origin=(0, 0)):
    """`region` (x, y, w, h in screen coords) clipped to `img`, a grab whose first pixel is at `origin`, as an
    (x, y, w, h) box in screen coords, or None when the clipped box is degenerate/off this grab."""
    try:
        x, y, w, h = region
        L, T = max(origin[0], x), max(origin[1], y)
        R, B = min(origin[0] + img.width, x + w), min(origin[1] + img.height, y + h)
        if R - L < 2 or B - T < 2:
            return None
        return (L, T, R - L, B - T)
    except Exception:
        return None


def _crop(img, region, origin=(0, 0)):
    """Crop `img` to `region`, clamped to the image. Returns the cropped image, or None if degenerate."""
    box = _clip_box(img, region, origin)
    if box is None:
        return None
    try:
        left, top = box[0] - origin[0], box[1] - origin[1]
        return img.crop((left, top, left + box[2], top + box[3]))
    except Exception:
        return None


def _full_stats(before, after, here, origin, acted_on):
    """(ratio, changed_pixels) of the whole monitor that was acted on, and the numbers of all monitors on which something changed."""
    rows = {}
    for s in here.screens:
        was, is_now = _crop(before, s.rect, origin), _crop(after, s.rect, origin)
        if was and is_now:
            rows[s] = _changed_stats(was, is_now)
    ratio, pixels, _ = rows.get(acted_on) or _changed_stats(before, after)
    return ratio, pixels, [s.number for s, row in rows.items() if row[1] >= _MIN_CHANGE_PX]


def _wait_settled(grab_roi, before_roi, settle_ms, sleep=time.sleep, clock=time.monotonic,
                  poll_ms=_POLL_MS):
    """Poll the region of interest until it differs from `before_roi` and then stops changing.

    Replaces a fixed sleep: a fast app returns as soon as the frame is stable. We wait up to
    2*settle_ms for the FIRST change (so an app that reacts after ~700ms is not read as "no effect"
    under the default settle_ms=500), then up to settle_ms more for it to stop changing. An action with
    no visible effect therefore costs 2*settle_ms. Returns (last_frame, waited_ms, changed, settled)
    where `settled` means two consecutive frames were equal (or nothing ever changed within the budget).
    """
    budget = max(0, min(int(settle_ms), _MAX_SETTLE_MS)) / 1000.0
    poll = max(10, int(poll_ms)) / 1000.0
    if budget <= 0:
        return grab_roi(), 0, False, True
    start = clock()
    first_deadline = start + 2 * budget
    frame, changed, prev = None, False, None
    stable_deadline = None
    while True:
        sleep(poll)
        frame = grab_roi()
        if not changed:
            _, px, _ = _changed_stats(before_roi, frame)
            if px >= _MIN_CHANGE_PX:
                changed, prev = True, frame
                stable_deadline = clock() + budget
            elif clock() >= first_deadline:
                return frame, int((clock() - start) * 1000), False, True
        else:
            _, px, _ = _changed_stats(prev, frame)
            if px < _MIN_CHANGE_PX:
                return frame, int((clock() - start) * 1000), True, True
            prev = frame
            if clock() >= stable_deadline:
                return frame, int((clock() - start) * 1000), True, False


def _prune_shots(directory: str, keep: int = _KEEP_SHOTS) -> int:
    """Delete all but the newest `keep` before-/after- shot files (legacy PNGs included). Returns #deleted."""
    try:
        names = [n for n in os.listdir(directory) if _SHOT_RE.match(n)]
        stamped = []
        for n in names:
            try:
                stamped.append((os.path.getmtime(os.path.join(directory, n)), n))
            except OSError:
                pass
        stamped.sort(reverse=True)
        gone = 0
        for _, n in stamped[max(0, int(keep)):]:
            try:
                os.remove(os.path.join(directory, n))
                gone += 1
            except OSError:
                pass
        return gone
    except Exception:
        return 0


def _save_shots(before, after, directory: str, keep: int = _KEEP_SHOTS) -> dict:
    """Write downscaled JPEG shots with collision-free names, then prune the directory."""
    os.makedirs(directory, exist_ok=True)
    stem = f"{time.strftime('%Y%m%d-%H%M%S')}-{time.time_ns() % 10**9:09d}-{next(_shot_counter)}"
    out = {}
    for label, img in (("before", before), ("after", after)):
        if img is None:
            continue
        im = img.convert("RGB")
        if im.width > _SHOT_WIDTH:
            im = im.resize((_SHOT_WIDTH, max(1, round(im.height * _SHOT_WIDTH / im.width))))
        path = os.path.join(directory, f"{label}-{stem}.jpg")
        im.save(path, "JPEG", quality=70)
        out[f"{label}_path"] = path
    _prune_shots(directory, keep)
    return out


def _diff_bbox(before, after, pad: int = 12):
    """Bounding box (l, t, r, b) of the changed pixels between two same-origin frames, padded; None if identical."""
    try:
        from PIL import Image, ImageChops
        if before.size != after.size:
            after = after.resize(before.size, Image.NEAREST)
        gray = ImageChops.difference(before.convert("RGB"), after.convert("RGB")).convert("L")
        box = gray.point(lambda v: 255 if v >= 16 else 0).getbbox()
        if not box:
            return None
        l, t, r, b = box
        return (max(0, l - pad), max(0, t - pad), min(before.width, r + pad), min(before.height, b + pad))
    except Exception:
        return None


def _result_image(mode: str, before_full, after_full, origin=(0, 0), screen=None) -> dict:
    """Small image payload for return_image='after'|'diff' (same keys as the screenshot tool). `screen` is the rect of the monitor that
    was acted on: the picture shows this one, and another only when the change landed there."""
    from ai_computer_control.utils.image import encode_with_budget
    part = _clip_box(after_full, screen, origin) if screen else None
    left, top = part[:2] if part else origin
    before, img = (_crop(before_full, part, origin), _crop(after_full, part, origin)) if part else (before_full, after_full)
    note = {}
    if mode == "diff":
        box = _diff_bbox(before, img)
        if box is None and part:
            (left, top), img = origin, after_full
            box = _diff_bbox(before_full, after_full)
        if box is None:
            return {"image_note": "nothing changed; no diff region to return"}
        img, left, top = img.crop(box), left + box[0], top + box[1]
        note = {"diff_region": {"x": left, "y": top, "width": img.width, "height": img.height}}
    enc = encode_with_budget(img, max_width=640, fmt="png")
    return {**enc, "origin": {"x": left, "y": top}, **note}


def _do_action(action: dict) -> dict:
    """Execute a single {type: click|type|key, ...} action via the existing tool functions."""
    atype = (action.get("type") or "").lower()
    if atype not in _VALID_ACTIONS:
        return {"ok": False, "error": f"action.type must be one of {_VALID_ACTIONS}, got {atype!r}"}
    if atype == "click":
        from ai_computer_control.tools.mouse import mouse_click
        x, y = action.get("x"), action.get("y")
        if x is None or y is None:
            return {"ok": False, "error": "click action requires x and y"}
        return mouse_click(int(x), int(y), button=action.get("button", "left"),
                           clicks=int(action.get("clicks", 1)), arrangement=action.get("arrangement"))
    if atype == "type":
        from ai_computer_control.tools.keyboard import type_text
        return type_text(str(action.get("text", "")),
                         use_clipboard=action.get("use_clipboard", None), window=action.get("window"))
    # key
    from ai_computer_control.tools.keyboard import press_key
    key = action.get("key")
    if not key:
        return {"ok": False, "error": "key action requires 'key'"}
    return press_key(str(key), window=action.get("window"))


@mcp.tool(audit=True)
def act_and_verify(action: dict, region: str | None = None, settle_ms: int = 500,
                   save_shots: bool = False, return_image: str = "", arrangement: int | None = None) -> dict:
    """Do one UI action and report how much the screen changed as a result.

    Args:
        action: {"type": "click"|"type"|"key", ...}. click -> x, y (physical screen coords; optional button,
            clicks). type -> text (optional use_clipboard, better for CJK). key -> key (e.g. "enter", "ctrl+s"). Both take window.
        region: Optional "x,y,width,height" limiting the diff. Default: ~200x200 around a click, the foreground
            window for type/key — pass the target field's rect for the tightest signal.
        settle_ms: Time the UI gets to react (cap 5000): waits up to 2*settle_ms for a change, then up to settle_ms
            for it to stop; a no-op waits the full 2*settle_ms. Raise for slow apps.
        save_shots: Also write before/after JPEGs under <data>/shots (newest 40 kept) and return their paths;
            written automatically when NOTHING changed.
        return_image: "" (default) | "after" (small after-screenshot of the monitor acted on) | "diff" (changed region
            only), returned in screenshot's image/width/height/scale/format/origin keys.
        arrangement: See mouse_click. A number inside the action goes before this one.

    Returns:
        dict with ok, changed_ratio (fraction changed inside the region), changed_pixels, changed_ratio_full (whole
        monitor acted on), action_result, region, settled, waited_ms, before_path/after_path when shots were
        saved; with several monitors also 'changed_on', all on which something changed: another one may have changed by itself ('note').
        Both ~0 => no effect there; region ~0 but full >0 => the change landed OUTSIDE the region. Both null => it
        could not be checked ('warning'): the action WAS done, look before you repeat it.
    """
    # Keys are meant for the window that is in front now, and not for one that comes while the picture is taken.
    keys = str((action or {}).get("type") or "").lower() in ("type", "key")
    with front.held_from_here() if keys else nullcontext():
        return _verified(action, region, settle_ms, save_shots, return_image, arrangement)


def _verified(action, region, settle_ms, save_shots, return_image, arrangement) -> dict:
    action = dict(action or {})
    if not screens.real(action.get("arrangement")):   # one that stands right beside the place is that of its picture
        action["arrangement"] = arrangement
    here = screens.now()
    # The pictures show the whole desktop, whatever screen the action is on; `origin` is the place of their first pixel.
    lent = screens.lent(here)      # or only the one that was lent to Ruyi
    origin = lent.rect[:2] if lent else here.box[:2] if here.box else (0, 0)
    # Determine a region of interest. Explicit region wins; otherwise narrow to the action locus so a
    # small real change is distinguishable from ambient churn (and from "nothing happened").
    region_tuple = None
    region_auto = None
    acted_on = lent or here.main
    atype = str(action.get("type") or "").lower()
    clicked = atype == "click" and action.get("x") is not None and action.get("y") is not None
    if clicked:
        acted_on = here.at(action["x"], action["y"]) or acted_on
    if region:
        try:
            x, y, w, h = (int(v.strip()) for v in region.split(","))
            region_tuple = (x, y, w, h)
        except Exception:
            return {"ok": False, "error": "region must be 'x,y,width,height'"}
    elif clicked:
        region_tuple = _clamp_roi(int(action["x"]) - 100, int(action["y"]) - 100, 200, 200, acted_on and acted_on.rect)
        region_auto = "click-box"
    elif atype in ("type", "key"):
        fr = _foreground_rect()
        if fr:
            region_tuple = _clamp_roi(*fr)
            region_auto = "foreground-window"
    if region_tuple and not clicked:
        acted_on = here.holding(region_tuple) or acted_on

    # One before/after pair brackets the single action; we derive BOTH the whole-screen ratio and the
    # region ratio from it (never executing the action twice).
    try:
        before_full = _grab(None)
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": f"before-capture failed: {e}"}

    def shown(img):
        """The screen that was acted on, out of a picture of all."""
        return _crop(img, acted_on.rect, origin) or img if acted_on else img

    action_result = _do_action(action)
    if not action_result.get("ok", False):
        out = {"ok": False, "error": "action failed", "action_result": action_result}
        for key in ("arrangement_changed", "window_changed", "input_rejected", "reached", "hint", "held_back", "window"):
            if key in action_result:
                out[key] = action_result[key]
        try:  # on failure keep the BEFORE frame as evidence (downscaled, pruned)
            out.update(_save_shots(shown(before_full), None, _shots_dir()))
        except Exception as e:  # noqa: BLE001
            out["shot_error"] = str(e)
        return out

    # Poll the region of interest (small grab) instead of a fixed sleep; fall back to the plain wait
    # when no screen shows the ROI (nothing to poll against).
    waited_ms, settled = None, None
    # Poll EXACTLY the box before_roi was cut from: frames of different sizes would always read as "changed".
    poll_box = _clip_box(before_full, region_tuple, origin) if region_tuple else None
    before_roi = _crop(before_full, poll_box, origin) if poll_box else None
    if poll_box and before_roi is not None:
        try:
            _, waited_ms, _changed, settled = _wait_settled(lambda: _grab(poll_box), before_roi, settle_ms, sleep=HANDS.sleep)
        except Exception:  # noqa: BLE001 — polling is best-effort; the final capture below decides
            waited_ms, settled = None, None
    if waited_ms is None:
        pre = time.monotonic()
        HANDS.sleep(max(0, min(int(settle_ms), _MAX_SETTLE_MS)) / 1000.0)
        waited_ms = int((time.monotonic() - pre) * 1000)

    unchecked = {"ok": True, "changed_ratio": None, "changed_pixels": None, "changed_ratio_full": None,
                 "action_result": action_result, "region": region_tuple, "waited_ms": waited_ms}
    try:
        after_full = _grab(None)
    except Exception as e:  # noqa: BLE001
        return {**unchecked, "ok": False, "error": f"after-capture failed: {e}", "warning": _DONE_BUT_UNSEEN}
    if screens.now().number != here.number:
        # The pictures show two different desktops: comparing them says nothing about the action.
        return {**unchecked, "arrangement_changed": True, "warning": "The screens were rearranged meanwhile. " + _DONE_BUT_UNSEEN}

    ratio_full, px_full, changed_on = _full_stats(before_full, after_full, here, origin, acted_on)
    if region_tuple:
        bcrop, acrop = _crop(before_full, region_tuple, origin), _crop(after_full, region_tuple, origin)
        if bcrop is not None and acrop is not None:
            ratio, px, _ = _changed_stats(bcrop, acrop)
        else:
            # No screen shows the region — fall back to whole-screen.
            ratio, px = ratio_full, px_full
            region_auto = (region_auto or "region") + " (outside every screen; used full screen)"
    else:
        ratio, px = ratio_full, px_full

    out = {"ok": True, "changed_ratio": ratio, "changed_pixels": px,
           "changed_ratio_full": ratio_full, "action_result": action_result, "region": region_tuple,
           "waited_ms": waited_ms}
    if len(here.screens) > 1:
        out["changed_on"] = changed_on
        if any(number != acted_on.number for number in changed_on):
            out["note"] = _ELSEWHERE
    if settled is not None:
        out["settled"] = settled
    if region_auto:
        out["region_auto"] = region_auto
    no_change = px == 0 and ratio_full == 0
    if save_shots or no_change:
        try:
            out.update(_save_shots(shown(before_full), shown(after_full), _shots_dir()))
            if no_change and not save_shots:
                out["shots_reason"] = "no_change"
        except Exception as e:  # noqa: BLE001
            out["shot_error"] = str(e)
    if str(return_image or "").lower() in ("after", "diff"):
        try:
            out.update(_result_image(str(return_image).lower(), before_full, after_full, origin, acted_on and acted_on.rect))
            if "image" in out:   # the model sees the screen: that is a look
                screens.stamp(out, here.number)
        except Exception as e:  # noqa: BLE001
            out["image_error"] = str(e)
    return out
