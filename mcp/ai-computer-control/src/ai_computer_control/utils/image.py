"""Image encoding utilities."""

import base64
import io
import re

from PIL import Image

from ai_computer_control.utils import screens
from ai_computer_control.utils.sharing import SHARE


def pil_to_base64(image: Image.Image, format: str = "PNG", quality: int = 85) -> str:
    """Convert a PIL Image to a base64-encoded string."""
    buffer = io.BytesIO()
    if format.upper() == "JPEG":
        image = image.convert("RGB")
        image.save(buffer, format=format, quality=quality)
    else:
        image.save(buffer, format=format)
    return base64.b64encode(buffer.getvalue()).decode("utf-8")


def fitted(width: int, height: int, max_width) -> tuple[int, int, float]:
    """(width, height, scale) of the picture that stands for width x height pixels of the screen. A place in it is at origin + place / scale.

    The scale keeps six digits: with four, a place in a picture of three wide monitors came out up to six pixels beside itself. The height
    is rounded down: with one row more, the last one could be a place on the monitor below."""
    try:
        budget = int(max_width or 0)
    except (TypeError, ValueError):
        budget = 0
    if budget <= 0 or width <= budget:
        return width, height, 1.0
    return budget, max(1, height * budget // width), round(budget / width, 6)


def encode_with_budget(image: Image.Image, max_width: int = 0, fmt: str = "png",
                       quality: int = 80) -> dict:
    """Encode a PIL image under a size budget, returning payload + the scale that was applied.

    Downscaling is what shrinks the base64 an agent must read; the returned `scale` lets a caller
    map a coordinate found in the *scaled* image back to physical pixels of the CAPTURED area:
    x_screen = origin_x + x_img / scale, where origin_x is the capture origin (left edge of the
    captured area in virtual-screen coordinates; 0 for a full primary-screen capture). Region /
    window captures report that origin as `origin:{x,y}` next to this dict.

    IMPORTANT coordinate contract: `scale` describes the RETURNED IMAGE only. Any rect/center this
    server reports elsewhere (observe's uia_elements/ocr_words, ocr_find_text, ui_find …) is always
    in UNSCALED physical screen coordinates and is directly clickable — it is NOT multiplied by scale.

    Args:
        image: source PIL image (physical pixels).
        max_width: if >0 and narrower than the image, the image is proportionally resized to this
            width; 0 keeps the original size (scale=1.0).
        fmt: 'png' (lossless) or 'jpeg' (uses `quality`).
        quality: JPEG quality 1-100 (ignored for PNG).

    Returns:
        dict with 'image' (base64), 'width'/'height' (of the returned image), 'scale'
        (returned_width / original_width; <1.0 means downscaled), and 'format'.
    """
    fmt = (fmt or "png").lower()
    width, height, scale = fitted(image.width, image.height, max_width)
    out_img = image if (width, height) == image.size else image.resize((width, height), Image.LANCZOS)
    pil_fmt = "JPEG" if fmt in ("jpeg", "jpg") else "PNG"
    buffer = io.BytesIO()
    if pil_fmt == "JPEG":
        rgb = out_img.convert("RGB")
        rgb.save(buffer, format="JPEG", quality=max(1, min(100, int(quality))))
    else:
        out_img.save(buffer, format="PNG")
    return {
        "image": base64.b64encode(buffer.getvalue()).decode("utf-8"),
        "width": out_img.width,
        "height": out_img.height,
        "scale": scale,
        "format": "jpeg" if pil_fmt == "JPEG" else "png",
    }


# --- screen capture (virtual desktop aware) -------------------------------------------------------
#
# Every capture used to go through pyautogui.screenshot(region=...) / ImageGrab.grab(bbox=...), which on
# Windows only sees the PRIMARY monitor: a region on a second display was cropped out of nothing and
# came back as a silent all-black image with ok:true. grab_screen() is the one place that takes pictures
# of the desktop: it knows the screens (utils/screens.py), validates the region against them, and reports
# the capture origin and the arrangement, so the caller can map image pixels back to screen coordinates.


def clip_to_virtual(region, here=None):
    """Clip region (x, y, w, h) to the virtual desktop.

    Returns (clipped_region_or_None, bounds_or_None). clipped is None when the region does not intersect
    the desktop at all; when the screens are unknown the region is returned unchanged (no validation).
    """
    bounds = (here or screens.now()).box
    x, y, w, h = (int(v) for v in region)
    if bounds is None:
        return (x, y, w, h), None
    bl, bt, bw, bh = bounds
    left, top = max(x, bl), max(y, bt)
    right, bottom = min(x + w, bl + bw), min(y + h, bt + bh)
    if right <= left or bottom <= top:
        return None, bounds
    return (left, top, right - left, bottom - top), bounds


def is_blank_frame(image: Image.Image) -> bool:
    """True when every pixel is black (0,0,0) - the signature of a failed/blocked screen capture."""
    try:
        extrema = image.getextrema()
    except Exception:
        return False
    if not extrema:
        return False
    bands = extrema if isinstance(extrema[0], tuple) else (extrema,)
    color_bands = bands[:3]  # ignore alpha
    return all(hi == 0 for (_lo, hi) in color_bands)


BLANK_FRAME_WARNING = (
    "the captured frame is completely black - it does not show the real screen content")
BLANK_FRAME_HINT = (
    "Possible causes: a region/window on another display or off the desktop, a locked screen or secure "
    "desktop (UAC), a minimized or GPU/DRM-protected window, or a display that is off. Check "
    "get_screen_info/list_monitors for the coordinate space, try window_screenshot for one window, or "
    "use ocr_screen / UI automation tools instead of trusting this image.")


def capture_fields(image: Image.Image, info: dict) -> dict:
    """Result keys describing a grab_screen() capture: origin, arrangement, other screens, clipped flag, blank-frame warning."""
    out = {"origin": dict(info.get("origin") or {"x": 0, "y": 0})}
    if info.get("clipped"):
        out["clipped"] = True
        out["requested_region"] = info.get("requested_region")
    for key in ("monitor", "arrangement", "monitors", "other_monitors", "not_shown"):
        if info.get(key) is not None:
            out[key] = info[key]
    if is_blank_frame(image):
        out["blank"] = True
        out["warning"] = BLANK_FRAME_WARNING
        out["hint"] = BLANK_FRAME_HINT
    return out


def grab_screen(region=None, monitor=None):
    """Capture the screen, honouring the virtual desktop. Returns (PIL image, info).

    Args:
        region: optional (x, y, w, h) in VIRTUAL-SCREEN coordinates (negative x/y are valid on a
            secondary display left of / above the primary). Partly off-desktop regions are clipped
            (info['clipped']); a region wholly outside raises ValueError instead of returning black.
        monitor: optional 'all' (whole virtual desktop) or a monitor index or id (see list_monitors).
            Ignored when `region` is given.

    With neither argument the screen that was lent to Ruyi is captured, or, without one, the PRIMARY monitor (keeps the default image size / token cost
    unchanged on multi-monitor rigs); info then says which other screens there are.

    info: {'origin': {'x','y'}} - virtual-screen coordinates of the image's top-left pixel; 'arrangement' - the
    number of the arrangement of the screens it was taken in; plus 'clipped'/'requested_region' when a region
    was clipped and 'monitor' when one was selected.
    """
    for again in (True, False):
        here = screens.now()
        img, info = _grab(here, region, monitor)
        if screens.now().number == here.number:
            break
        if not again:   # a place in a picture that was taken half before and half after the change belongs nowhere
            raise RuntimeError("the screens were being rearranged while the picture was taken; try again in a moment")
    if here.number is not None:
        info["arrangement"] = here.number
    return img, info


def _wanted(here, region, monitor):
    """(region or None for the primary screen, info) for what grab_screen was asked."""
    SHARE.refresh()
    lent = screens.lent(here)
    if region is None and lent and (monitor is None or str(monitor).strip().lower() in ("all", "virtual")):
        return lent.rect, {"monitor": lent.number, "not_shown": "This is the screen that was lent to you. The others are the person's."}
    if region is not None or monitor is None:
        return region, {} if region is not None else screens.beside(here.main, here)
    name = str(monitor).strip().lower()
    if name in ("all", "virtual"):
        if here.box is None:
            raise ValueError("cannot determine the virtual desktop bounds for monitor='all'")
        return here.box, {"monitor": "all", **({"monitors": screens.short(here.screens)} if len(here.screens) > 1 else {})}
    screen = here.called(name)
    if screen:
        return screen.rect, {"monitor": screen.number}
    have = ", ".join(str(s.number) for s in here.screens) or "none"
    gone = screens.unplugged(name)
    if gone:
        raise ValueError(f"monitor {name} ({gone}) is no longer connected (have {have}; see list_monitors)")
    if not re.fullmatch(r"-?\d+", name):
        raise ValueError(f"monitor must be 'all' or a monitor index (have {have}; see list_monitors)")
    raise ValueError(f"monitor {name} not found (have {have}; see list_monitors)")


def _grab(here, region, monitor):
    from PIL import ImageGrab

    region, info = _wanted(here, region, monitor)
    if region is None:
        SHARE.sees(here.main.rect if here.main else (0, 0, 1, 1), here)
        img = ImageGrab.grab()
        info["origin"] = {"x": 0, "y": 0}
        return img, info

    x, y, w, h = (int(v) for v in region)
    clipped, bounds = clip_to_virtual((x, y, w, h), here)
    if clipped is None:
        raise ValueError(f"region ({x},{y},{w},{h}) is outside the virtual desktop ({bounds_text(bounds)}); "
                         f"see get_screen_info/list_monitors for the valid coordinate space")
    if here.screens and not here.holding(clipped):
        raise ValueError(f"region ({x},{y},{w},{h}) lies between the screens of the virtual desktop, where no screen shows anything; "
                         f"see get_screen_info/list_monitors for where the screens are")
    if clipped != (x, y, w, h):
        info["clipped"] = True
        info["requested_region"] = {"x": x, "y": y, "width": w, "height": h}
    SHARE.sees(clipped, here)
    cx, cy, cw, ch = clipped
    inside_primary = here.main is not None and here.main.primary and here.main.shared(clipped) == cw * ch
    # Only pay for the whole-desktop BitBlt when the region leaves the primary monitor.
    img = ImageGrab.grab(bbox=(cx, cy, cx + cw, cy + ch), all_screens=not inside_primary)
    info["origin"] = {"x": cx, "y": cy}
    return img, info


def bounds_text(bounds) -> str:
    return "unknown" if bounds is None else f"x={bounds[0]}..{bounds[0] + bounds[2]}, y={bounds[1]}..{bounds[1] + bounds[3]}"


def pil_to_bytes(image: Image.Image, format: str = "PNG") -> bytes:
    """Convert a PIL Image to bytes."""
    buffer = io.BytesIO()
    image.save(buffer, format=format)
    return buffer.getvalue()
