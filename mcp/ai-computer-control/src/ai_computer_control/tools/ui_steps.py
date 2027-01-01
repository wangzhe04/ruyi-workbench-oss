"""`ui_steps` — a few steps like ui_step in one call, each one checked before the next.

A model needs far longer to think of the next step than a program to do it, so steps that are clear beforehand go together. What makes that safe is not
the speed but the end: after each step it is looked at what really happened, and the row ends at the first one that did not do what it should.
Nothing is repeated, nothing after it is done, and the answer says what was done, where it ended and what is left.

Where a row ends although the step itself went well
  Words that were expected did not come, or a field does not say what it holds: nobody knows whether it worked.
  A window opened or closed that no step has spoken of: the next steps were thought out for what was there before.
  A field that an earlier step has filled holds something else now: the program has put it back, or the person is typing in it.
What a row never does
  Send, delete, pay, submit. Those are asked about one at a time, so the row ends before them: everything else is filled in by then.
  Use the real mouse or keyboard. A control that knows no other way ends the row, too, and the answer says so.
"""

import re

from ai_computer_control.server import mcp
from ai_computer_control.tools import ui_step as single
from ai_computer_control.tools import uia
from ai_computer_control.utils import front, uia_rows
from ai_computer_control.utils.errors import exc_text
from ai_computer_control.utils.hands import HANDS, NotYours, Stopped

MOST = 10                   # steps of one call; then somebody looks before the next ones
_KEYS = {"name", "control_type", "automation_id", "window", "action", "text", "expect", "nth"}
_THERE = 25                 # controls that the answer lists when the row ended
_BOX = 30                   # a window with at most so many controls is a question to the person
_PRESSED = frozenset({"Button", "SplitButton", "Hyperlink", "MenuItem", "Image", "Custom", "Text", "Pane", "Group"})
# What cannot be taken back. Rather once too often: the row ends before it, and the same press in a call of its own goes through.
_FINAL = re.compile(
    r"\b(send|deletes?|remove|erase|wipe|discard|don.?t save|uninstall|pay|pay now|buy|purchase|donate|check ?out|submit|publish|transfer|unsubscribe|overwrite|replace|"
    r"(?:place|confirm) (?:the |my |your )?order|order now|empty (?:the )?(?:recycle bin|trash)|format (?:disk|drive))\b|^post\b"
    r"|发送|发出|发布|发表|删除|移除|清空|付款|支付|购买|下单|结算|转账|汇款|充值|续费|提交|卸载|抹掉|格式化|覆盖|替换|不保存|放弃|注销|退订|退款", re.IGNORECASE)
_YES = re.compile(r"^\W*(yes|ok|okay|confirm|continue|proceed|是|是的|好|好的|确定|确认|继续)\b", re.IGNORECASE)


def _final(step):
    """Why this press is asked about alone, or None. Also the Yes of a box that asks whether to delete."""
    row, sheet = step.row, step.sheet
    if step.act != "invoke" or row.kind not in _PRESSED:
        return None
    words = _FINAL.search(row.name)
    if not words and _YES.match(row.name) and len(sheet.rows) <= _BOX:
        words = next((found for one in sheet.rows.values() if one is not row and one.kind in ("Text", "TitleBar", "Window", "Edit", "Document")
                      for found in [_FINAL.search(f"{one.name} {one.value}")] if found), None)
    return words and {"error": f"this step would {'answer a question about' if words.string != row.name else 'press'} '{words.group(0)}'. Sending, deleting, paying, submitting and the like "
                               "are never done inside of a row; nothing was pressed. When it is clear that the person wants it, do it with ui_step in a call of its own.",
                      "why": "ask_first"}


def _wrong(steps, window):
    """What is wrong with the call itself. Found before the first step, so that nothing is left half done because of a slip in the fifth."""
    if not isinstance(steps, list) or not steps:
        return "give a list of steps, each with the arguments of ui_step"
    if len(steps) > MOST:
        return f"{len(steps)} steps are too many for one call: at most {MOST}, then look at what they did before you go on"
    for at, args in enumerate(steps):
        if not isinstance(args, dict):
            return f"step {at} is no object with the arguments of ui_step"
        unknown = sorted(set(args) - _KEYS)
        if unknown:
            return f"step {at}: unknown {', '.join(unknown)}; a step takes {', '.join(sorted(_KEYS))}"
        if not any(args.get(key) for key in ("name", "control_type", "automation_id")):
            return f"step {at}: give name, control_type or automation_id"
        action = args["action"] = str(args.get("action") or "invoke").strip().lower()
        if action not in single._ACTIONS:
            return f"step {at}: action must be one of {', '.join(single._ACTIONS)}"
        if action == "set_value" and not isinstance(args.get("text"), str):
            return f"step {at}: set_value needs 'text'"
    return None


def _planned(at, args):
    """A step in a few words. Without the text: it may be a secret, and the model knows it."""
    what = args.get("name") or args.get("automation_id") or args.get("control_type")
    return f"{at}: {args['action']} {uia_rows.short(what, 60)}"


class _Row:
    """The row while it runs."""

    def __init__(self, steps, window):
        self.steps, self.window, self.done, self.written = steps, window, [], []

    def _own_window(self, at):
        return self.steps[at].get("window") not in (None, "", 0) if at < len(self.steps) else True

    def _short(self, out):
        """A finished step without what the others say as well."""
        return {key: value for key, value in out.items() if key not in ("ok", "seen", "window") or key == "window" and value != self.title}

    def _fell_short(self, at, args, out):
        """None, or (why, in words) when the step did not do what it should, or something else besides."""
        if not out.get("ok"):
            return out.get("why") or ("needs_real_input" if out.get("needs") else "failed"), out.get("error") or "it did not work"
        act = out["did"]
        if act == "set_value" and not out.get("confirmed") and not (args.get("expect") and out.get("seen")):
            return "not_confirmed", "the text was written, but the field does not say what it holds now"
        if act != "focus" and not out.get("seen"):
            return "not_seen", f"it was done once, and {repr(args['expect']) + ' did not appear' if args.get('expect') else 'no change was seen'}"
        if at + 1 < len(self.steps) and not self._own_window(at + 1):
            if out.get("closed") and not self._own_window(at):
                return "window_closed", "the window closed, and the next step belongs to it"
            if out.get("opened") and not args.get("expect"):
                return "window_opened", "it opened another window, which no step has spoken of"
        return None

    def _undone(self):
        """The first field of an earlier step that holds something else now."""
        for at, row, before in self.written:
            try:
                now = uia_rows.state(row.element)
            except Exception:  # noqa: BLE001 — it went with its page
                continue
            if not _alike(before, now):
                row.state = now
                return at, uia_rows.said(row)
        return None

    def _keep_an_eye(self, at, step, out):
        """After a press the program may do with its fields what it likes: empty them for the next entry, or show another page."""
        if out["did"] in ("invoke", "press", "click"):
            self.written = []
        elif out["did"] != "focus" and step.row.kind not in ("TabItem", "TreeItem", "ListItem"):
            try:
                self.written = [one for one in self.written if one[1].key != step.row.key] + [(at, step.row, uia_rows.state(step.row.element))]
            except Exception:  # noqa: BLE001
                pass

    def run(self):
        for at, args in enumerate(self.steps):
            out, begun, stopped, undone = {}, None, None, None
            with HANDS.part() as term:
                try:
                    out, step = single.one(**{"window": self.window, **{key: value for key, value in args.items() if value not in (None, "") or key == "text"}}, real=False, ask=_final)
                    short = self._fell_short(at, args, out)
                    if not short:
                        undone = uia._run_bounded(self._undone, uia._READ_TIMEOUT_S) if out["did"] not in ("press", "click") else None
                        if undone is uia._TIMEOUT_SENTINEL:
                            short = "failed", "it was done, but the window did not answer when the earlier steps were looked at again"
                        elif undone:
                            short = "undone", f"step {undone[0]} does not hold any more: {undone[1]}"
                except Stopped as e:
                    stopped, short = e, ("not_yours" if isinstance(e, NotYours) else "stopped", "")
                except Exception as e:  # noqa: BLE001 — the row says how far it came
                    out, short = {"error": exc_text(e)}, ("failed", exc_text(e))
                begun = term.begun
            if short:
                return self._ended(at, short, out, begun, stopped)
            self._keep_an_eye(at, step, out)
            self.done.append({"step": at, **self._short(out)})
        return {"ok": True, "window": self.title, "done": self.done}

    def _ended(self, at, short, out, begun, stopped):
        why, words = short
        good = why == "undone" or why in ("window_opened", "window_closed")      # the step itself did what it should
        if good:
            self.done.append({"step": at, **self._short(out)})
        here = {"step": at, "why": why, "acted": bool(begun)}
        if not good:
            here.update({key: value for key, value in self._short(out).items() if key not in ("error", "why", "success")})
        left = [_planned(n, args) for n, args in enumerate(self.steps) if n > at or n == at and not begun]
        answer = {"ok": False, "window": self.title, "done": self.done, "stopped": here, "left": left}
        if stopped:
            return {**answer, **({"note": f"step {at} had begun and may have arrived"} if begun else {}), **HANDS.answer(stopped)}
        count = len(self.done)
        answer["error"] = f"the row ended at step {at}: {words.rstrip('.')}. {count} of {len(self.steps)} steps are done" + (" and are not to be sent again" if count else "") + (
            "; this one was done once, too: look before you do it again." if begun and not good else ".")
        if not {"controls", "candidates", "fields", "opened"} & here.keys() and not any("opened" in one for one in self.done[-1:]):
            there = uia._run_bounded(self._there, uia._READ_TIMEOUT_S)
            if there and there is not uia._TIMEOUT_SENTINEL:
                answer["there"] = there
        return answer

    def _there(self):
        """What the window shows now, so that nobody has to look first."""
        try:
            rows = uia_rows.worth(uia_rows.sheet(self.window)[0].rows.values())
        except Exception:  # noqa: BLE001
            return None
        return [uia_rows.said(row) for row in rows[:_THERE]] + ([f"and {len(rows) - _THERE} more"] if len(rows) > _THERE else [])


def _alike(before, now):
    """Whether a field still says what it said. A program may write 1000 as 1,000.00 when the keyboard leaves the field."""
    if before[2] != now[2]:
        return False
    plain = lambda text: "".join(filter(str.isalnum, text)).casefold()  # noqa: E731
    return before[1] == now[1] or bool(plain(before[1])) and plain(now[1]).startswith(plain(before[1]))


@mcp.tool(audit=True)
def ui_steps(steps: list[dict], window: str | int | None = None) -> dict:
    """A few steps like ui_step in one call, each checked before the next. Ends at the first that did not do what it should.

    何时用: forms, boxes, pages whose controls you know.
    何时别用: the next page is unknown; to send, delete, pay or submit (it ends before that).

    Args:
        steps: At most 10, each an object with the arguments of ui_step. Give each press the 'expect' that proves it.
        window: Of the steps that name none; default the one in front.

    Returns 'done' (what each changed; never send these again). Ended early: ok false, 'stopped' (step, why, acted), 'left', 'there' (the window now).
    It never uses the real mouse or keyboard.
    """
    if not uia._AVAILABLE:
        return uia._unavailable()
    wrong = _wrong(steps, window)
    if wrong:
        return {"error": f"{wrong}. Nothing was done."}
    handle, refused = single._window(window)
    if refused:
        return refused
    row = _Row(steps, handle)
    row.title = uia_rows.short(front.WINDOWS.title(handle), front.TITLE)
    return row.run()
