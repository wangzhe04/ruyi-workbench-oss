"""Batch execution + macro replay — run several tool calls in one MCP round-trip.

Reduces latency/overhead when an agent needs a short deterministic sequence (e.g. focus window ->
type -> press enter -> screenshot). Dispatches to the LIVE FastMCP tool registry so it always tracks
the real tool set; steps are isolated with per-step try/except.
"""

from ai_computer_control.server import mcp
from ai_computer_control.utils import front, screens
from ai_computer_control.utils.hands import ACTS, HANDS, Stopped

# Tools that must never be invoked from inside a batch (prevents recursion / round-trip storms).
_NON_BATCHABLE = {"batch_actions", "macro_run", "ui_steps", "unreal_do"}
# After one of these steps another window may be in front because the step has brought it there or was waiting for it. All others type, look or
# work elsewhere: the keys after them still belong to the window that got the letters.
_BRINGS = (ACTS | {"wait_for_window", "run_command", "browser_open", "browser_navigate", "browser_click", "browser_type", "browser_execute_js",
                   "browser_switch_tab", "browser_close"}) \
    - {"type_text", "press_key", "hotkey", "set_clipboard", "set_clipboard_image", "mouse_move", "mouse_scroll", "scroll_at", "move_window",
       "resize_window", "set_window_topmost"} - _NON_BATCHABLE


def _verified_action(args):
    action = args.get("action")
    return str(action.get("type")).lower() if isinstance(action, dict) else ""


def _brings(name, args) -> bool:
    if name == "key_down":
        return False      # the press itself still belongs to the preceding field
    if name == "key_up":
        return str(args.get("key")).strip().lower() not in front.HELD
    if name == "act_and_verify":      # with keys it types like the tools that do nothing else
        return _verified_action(args) not in ("type", "key")
    if name == "ocr_click":
        return not args.get("return_candidates")
    return name in _BRINGS or name == "ocr_find_text" and bool(args.get("click"))


def _requires_target(name, args) -> bool:
    """Following keys depend on this field or numbered choice even with on_error=continue."""
    if name in ("ui_step", "ui_invoke"):
        return args.get("nth") is not None or str(args.get("action")).strip().lower() in ("focus", "set_value")
    if name == "ocr_click":
        return args.get("nth") is not None and not args.get("return_candidates")
    return name == "type_text" or name == "act_and_verify" and _verified_action(args) == "type"


def _tool_map() -> dict:
    return {t.name: t for t in mcp._tool_manager.list_tools() if t.name not in _NON_BATCHABLE}


# F14: a screenshot/observe step inside a batch returns its base64 in results[i].result.image, which the
# Ruyi workbench never sees (extractToolImages only reads TOP-LEVEL `image` / `image_base64` /
# `screenshot.image`), so the pixels were paid for and thrown away. We lift the newest images into
# those top-level keys (same names as the single screenshot tool) and cap them so a batch of many
# screenshots cannot flood the context.
_MAX_LIFTED_IMAGES = 2
_MIN_IMAGE_B64 = 1000          # anything shorter is not a real image payload
_LIFT_KEYS = ("image", "image_base64")   # top-level keys the workbench reads, in its order
_META_KEYS = ("width", "height", "scale", "format", "origin", "monitor", "arrangement")   # what it takes to click on something in the picture


def _find_step_image(res):
    """(container_dict, key, b64) of the image payload inside one step result, or None."""
    if not isinstance(res, dict):
        return None
    for k in _LIFT_KEYS:
        v = res.get(k)
        if isinstance(v, str) and len(v) >= _MIN_IMAGE_B64:
            return res, k, v
    shot = res.get("screenshot")
    if isinstance(shot, dict):
        v = shot.get("image")
        if isinstance(v, str) and len(v) >= _MIN_IMAGE_B64:
            return shot, "image", v
    return None


def lift_batch_images(out: dict, max_images: int = _MAX_LIFTED_IMAGES) -> dict:
    """Move image payloads out of out['results'][i]['result'] into the top-level image channel.

    The NEWEST image lands in `image` (with its width/height/scale/format at top level, exactly like the
    screenshot tool); a second one, if any, in `image_base64`. `lifted_images` records which step each
    came from. Older images are dropped with `image_omitted: true` so the batch stays small.
    """
    results = out.get("results") if isinstance(out, dict) else None
    if not isinstance(results, list):
        return out
    found = []   # (result_index, container, key, b64)
    for i, r in enumerate(results):
        hit = _find_step_image(r.get("result")) if isinstance(r, dict) else None
        if hit:
            found.append((i, *hit))
    if not found:
        return out
    keep = found[-max(0, int(max_images)):] if max_images > 0 else []
    keep_ids = {f[0] for f in keep}
    lifted = []
    for slot, (i, cont, key, b64) in zip(_LIFT_KEYS, reversed(keep)):   # newest first
        res = results[i]["result"]
        entry = {"step": results[i].get("step", i), "tool": results[i].get("tool"), "key": slot}
        meta = {k: part[k] for part in (res, cont) for k in _META_KEYS if k in part}   # observe keeps them beside its nested picture
        entry.update(meta)
        if slot == "image":
            out.update(meta)
        out[slot] = b64
        lifted.append(entry)
    for i, cont, key, b64 in found:
        clean = dict(results[i]["result"])
        if cont is not results[i]["result"]:   # nested screenshot.image
            clean["screenshot"] = {k: v for k, v in cont.items() if k != "image"}
        else:
            clean.pop(key, None)
        if i in keep_ids:
            clean["image_lifted"] = True
        else:
            clean["image_omitted"] = True
            clean["hint"] = f"only the last {max_images} batch images are returned; call screenshot separately"
        results[i]["result"] = clean
    out["lifted_images"] = lifted
    return out


async def _invoke(tool, args: dict):
    fn = tool.fn
    if getattr(tool, "is_async", False):
        return await fn(**args)
    return fn(**args)


def _parts(step) -> tuple:
    step = step or {}
    return step.get("tool") or step.get("name"), step.get("args") or step.get("arguments") or {}


def _searched(name, args):
    """The region in which a tool looks for something to click on: a place from an earlier picture, too."""
    clicks = not args.get("return_candidates") if name == "ocr_click" else args.get("click", name == "vision_click")
    return args.get("region") if clicks and name in ("ocr_click", "ocr_find_text", "vision_click") else None


def _too_old(actions) -> dict | None:
    """The refusal for the first step that goes to a place from another arrangement of the screens. Asked before anything is sent: otherwise
    the keys before that step go out now, and once more when the model has looked again and repeats the batch."""
    tools = _tool_map()
    for i, (name, args) in enumerate(map(_parts, actions or [])):
        if name not in tools or not isinstance(args, dict):
            continue
        at, number = _searched(name, args), args.get("arrangement")
        if "arrangement" in tools[name].parameters.get("properties", {}):
            place = args["action"] if isinstance(args.get("action"), dict) else args
            at, number = place.get("x", place.get("start_x")), screens.real(place.get("arrangement")) or number
        no = screens.outdated(number) if at is not None else None
        if no:
            return {**no, "error": f"step {i} ({name}): {no['error']} The batch was not started. A picture in the same batch comes too late for it.",
                    "success": False, "completed": 0, "failed": 1, "results": []}
    return None


def _astray(res, ok) -> str | None:
    """Why a batch ends here, whatever on_error says: a click or a drag did not go where it was meant to, the right window was not in front when
    Ruyi typed, or the screens were rearranged. The next keys would land in whatever window has the keyboard."""
    if not isinstance(res, dict) or not (res.get("needs_confirm") or res.get("code") == "file_exists"
                                         or res.get("arrangement_changed") or res.get("held_back") or "window_changed" in res or res.get("clicked") is False
                                         or res.get("input_rejected") or not ok and res.get("reached") is False):
        return None
    return res.get("click_error") or res.get("error") or res.get("warning") or res.get("message") or "the step did not complete"


def _nothing_there(name, args, res) -> str | None:
    """A step that was to click has not found its target. With on_error=continue that is allowed: "click it away if it is there"."""
    clicks = name in ("ocr_click", "vision_click", "ocr_find_text") and _brings(name, args)
    return "nothing was found to click on" if clicks and isinstance(res, dict) and res.get("found") is False else None


async def _run_batch(actions: list[dict], on_error: str, delay_ms: int) -> dict:
    tools = _tool_map()
    # b2-P1: on_error 白名单 + delay_ms 钳制
    # b2-P2: 批量上限(防一次性提交数千条副作用步骤)
    if len(actions or []) > 200:
        return {"error": "actions 超过 200 条上限;请拆成多次 batch_actions 调用", "success": False}
    if on_error not in ("stop", "continue"):
        return {"error": f"on_error must be 'stop' or 'continue', got {on_error!r}; refusing to guess (a typo would silently become continue and run all steps)", "success": False}
    try:
        delay_ms = max(0, int(delay_ms))
    except (TypeError, ValueError):
        delay_ms = 0
    results, completed, failed, astray = [], 0, 0, None
    began, held = HANDS.stops, HANDS.holds()
    for i, step in enumerate(actions or []):
        if HANDS.stops != began:   # the person stopped it: the rest is dropped, whatever on_error says
            break
        name, args = _parts(step)
        if not isinstance(args, dict):
            results.append({"step": i, "tool": name, "ok": False, "error": "args must be an object"})
            failed += 1
            if on_error == "stop":
                break
            continue
        if name not in tools:
            results.append({"step": i, "tool": name, "ok": False, "error": f"unknown or non-batchable tool: {name}"})
            failed += 1
            if on_error == "stop":
                break
            continue
        if _brings(name, args):
            front.forget()
        required = _requires_target(name, args)
        try:
            res = await _invoke(tools[name], args)
            # Prefer the tool's own normalized 'ok'; fall back to absence of an 'error' key.
            if isinstance(res, dict) and "ok" in res:
                ok = bool(res["ok"])
            else:
                ok = not (isinstance(res, dict) and res.get("error"))
            results.append({"step": i, "tool": name, "ok": ok, "result": res})
            completed, failed, astray = completed + ok, failed + (not ok), _astray(res, ok) or (on_error == "stop" and _nothing_there(name, args, res) or None)
            if required and not ok:
                astray = res.get("error") or "the target was not ready"
            if astray or not ok and (on_error == "stop" or isinstance(res, dict) and res.get("stopped_by_person")):
                break
        except Exception as e:  # noqa: BLE001 — isolate each step
            results.append({"step": i, "tool": name, "ok": False, "error": f"{type(e).__name__}: {e}"})
            failed += 1
            if required:
                astray = str(e) or "the target was not ready"
                break
            if on_error == "stop":
                break
        if delay_ms:
            try:
                await HANDS.asleep(delay_ms / 1000.0)
            except Stopped:   # what was done so far is still reported
                break
    if astray or failed and on_error == "stop":
        HANDS.let_up(held)
    out = lift_batch_images({"success": failed == 0 and not astray, "completed": completed, "failed": failed,
                             "results": results})
    if astray:
        out["error"] = f"the batch ended at step {i} ({name}), and nothing after it was sent: {astray}"
    last = results[-1].get("result") if results else None
    if isinstance(last, dict) and last.get("held_back"):      # the workbench asks the person for it
        out.update({key: last[key] for key in ("held_back", "window", "hint") if key in last})
    if results and isinstance(results[-1].get("result"), dict) and results[-1]["result"].get("stopped_by_person"):
        out.update(HANDS.answer(Stopped("person" if results[-1]["result"].get("person_took_over") else "key")))
    return out


@mcp.tool(audit=True)
async def batch_actions(actions: list[dict], on_error: str = "stop", delay_ms: int = 0) -> dict:
    """Run several tool calls in ONE round-trip.

    Args:
        actions: list of steps, each {"tool": "<tool_name>", "args": {...}}.
        on_error: "stop" (default) halts on the first failing step, or one that finds nothing to click on; "continue" runs all, but no batch goes on after a
            filename conflict, a request for confirmation, failed typing or focus, a rejected numbered choice or a click or drag that missed its target.
            Stale screen coordinates stop the batch before it starts.
        delay_ms: optional pause between steps (ms).

    Returns:
        dict with 'success', 'completed', 'failed', 'results' (per-step {tool, ok, result|error}). Step screenshots
        come back in the top-level 'image' (newest; plus 'image_base64' for the one before) — at most the last 2 —
        and are marked image_lifted/image_omitted in 'results'.
    """
    refused = _too_old(actions)
    with screens.steps(), front.row():
        return refused or await _run_batch(actions, on_error, delay_ms)


@mcp.tool(audit=True)
async def macro_run(steps: list[dict], on_error: str = "stop", delay_ms: int = 120) -> dict:
    """Replay a Claude-authored macro (a JSON list of tool steps) in one round-trip.

    Same shape as batch_actions but with a small default inter-step delay suited to UI automation
    (focus -> type -> click sequences). See batch_actions for the step schema.
    """
    with screens.steps(), front.row():   # before the question whether a place is too old: it comes from the recording, not from the last look
        return _too_old(steps) or await _run_batch(steps, on_error, delay_ms)
