"""The two tools for the Unreal Editor. `unreal_look` reads, `unreal_do` does a few steps in the editor or in the game that plays in it.

Everything goes to the engine's own server, on the game thread of the editor: neither the pointer nor the keyboard nor the window in front is touched,
and the editor may be covered or small. What the engine offers there and would move the person's pointer or fetch a window to the front is refused.
"""

import base64
import io
import json
import os
import re
import threading
import time
from contextlib import contextmanager

from ai_computer_control.server import mcp
from ai_computer_control.unreal import editors
from ai_computer_control.unreal.link import Gone, Refused, watched
from ai_computer_control.utils import front, wincap
from ai_computer_control.utils.errors import exc_text
from ai_computer_control.utils.hands import HANDS, NotYours, Stopped
from ai_computer_control.utils.sharing import SHARE

APP, INPUT, CAMERA, CONSOLE = "EditorToolset.EditorAppToolset", "InputToolset.InputToolset", "SceneCaptureToolset.SceneCaptureToolset", "Engine.ConsoleSubsystem"
PYTHON, FIND, HAND = "editor_toolset.toolsets.python_scripting.PythonScriptingTools", "WidgetFinder.WidgetFinderSubsystem", "WidgetExecutor.WidgetExecutorSubsystem"
ROW_S = 90.0                # a whole row, from the first word to the editor on; many programs wait two minutes for an answer and no longer
LOOK_S = 20.0               # what the picture after a row may take besides
MOST = 20                   # steps in a row
HOLD_S = 30.0               # longest hold of a key
WAIT_S = 60.0               # longest wait in one step
SLOW = "Not run:"           # so the answer of the engine begins while it loads, compiles or saves: nothing was done, and it may be asked again
# Tools of the engine that move the pointer of Windows or bring a window to the front, and tools that leave a key down. The same can be had without it.
_DISTURBS = {"Hover": "click", "MouseMove": "click", "MouseMoveTo": "click", "MouseDown": "click", "MouseUp": "click", "TouchStart": "click", "TouchMove": "click", "TouchEnd": "click",
             "ActivateWindow": "nothing: the editor works behind other windows", "Windows": "unreal_look"}
_HOLDS = ("KeyDown", "KeyUp", "AnalogInput")
_ARGS = {"play": {"at"}, "stop": set(), "press": {"seconds", "x", "y", "z"}, "action": {"seconds", "x", "y", "z"}, "click": {"nth"}, "type": {"text", "enter", "nth"},
         "console": set(), "python": set(), "tool": {"args"}, "wait": {"seconds"}, "expect": set()}
_WORDS = 1500               # characters of one result in an answer
_LINE = 300


# ── Asking the engine ──
def _ask(link, name, args=None, timeout=30.0, end=None):
    """(value, pictures). While the editor is busy with something of its own it is asked again, until `end`."""
    end = end or time.monotonic() + timeout
    while True:
        number, left = link.number(), max(1.0, min(timeout, end - time.monotonic()))
        try:
            return watched(lambda: link.tool(name, args, left, number), lambda: link.give_up(number), left + 1)  # noqa: B023
        except Refused as e:
            if not str(e).startswith(SLOW) or time.monotonic() + 1 > end:
                raise
            HANDS.sleep(1)


def _python(link, code, end=None, timeout=60.0):
    said, _ = _ask(link, f"{PYTHON}.execute_python", {"script": {"content": code, "language": "Python"}}, timeout, end)
    try:
        return json.loads(said) if isinstance(said, str) else said
    except ValueError:
        return said


# ── Which editor ──
class No(Exception):
    """What was asked for cannot be done; `answer` says why."""

    def __init__(self, **answer):
        super().__init__(answer.get("error", ""))
        self.answer = {"ok": False, **answer}


def _editor(project):
    there = editors.running()
    if not there:
        raise No(error="No Unreal Editor runs on this computer.", running=False)
    wanted = str(project or "").strip().lower()
    fits = [one for one in there if not wanted or wanted in (one.name.lower(), str(one.pid), one.project.lower())]
    if len(fits) != 1:
        raise No(error=f"{'Several editors run' if fits else 'No editor has this project open'}. Name one in 'project'.", editors=[_name(one) for one in fits or there])
    return fits[0]


def _name(one):
    return {"project": one.name, "path": one.project, "engine": one.engine, "pid": one.pid}


def _window(one):
    """The main window of the editor, 0 for none. The windows of a game that plays and of an asset are smaller, or have no project in their title."""
    if not front.WINDOWS:
        return 0
    mine = [handle for handle in SHARE.windows.tops() if front.WINDOWS.process(handle) == one.pid and front.WINDOWS.class_name(handle) == "UnrealWindow" and front.WINDOWS.title(handle).strip()]
    size = lambda handle: (lambda box: box[2] * box[3])(SHARE.windows.rect(handle))  # noqa: E731
    titled = [handle for handle in mine if one.name and front.WINDOWS.title(handle).startswith(one.name) and "NetMode" not in front.WINDOWS.title(handle)]
    return max(titled or mine, key=size, default=0)


def _linked(one):
    link, why = editors.connect(one, may_start=True)
    if not link:
        raise No(error=why["how"], editor=_name(one), needs=why["needs"])
    return link


# ── The log: read from its file, so it works with every version and also while the editor hangs ──
class Log:
    def __init__(self, one):
        self.path = self._path(one)
        self.at = self._size()

    @staticmethod
    def _path(one):
        for arg in one.args[1:]:
            key, _, value = arg.partition("=")
            if key.lower() == "-abslog" and value:
                return value.strip('"')
        folder = os.path.join(one.folder, "Saved", "Logs")
        named = next((arg.partition("=")[2].strip('"') for arg in one.args[1:] if arg.lower().startswith("-log=")), "")
        try:      # a second editor with the same project writes Name_2.log, and one of last week may still lie there
            rows = [os.path.join(folder, name) for name in os.listdir(folder) if name.lower().endswith(".log") and "-backup-" not in name]
            rows = [row for row in rows if os.path.getmtime(row) >= one.born - 2]
            stem = os.path.splitext(os.path.basename(named))[0] if named else one.name
            mine = [row for row in rows if re.fullmatch(re.escape(stem) + r"(_\d+)?\.log", os.path.basename(row), re.IGNORECASE)] or rows
            return min(mine, key=lambda row: abs(_opened(row) - one.born)) if len(mine) > 1 else mine[0]
        except (OSError, IndexError):
            return ""

    def _size(self):
        try:
            return os.path.getsize(self.path)
        except OSError:
            return 0

    def lines(self, since=None, most=2_000_000):
        try:
            with open(self.path, "rb") as f:
                size = f.seek(0, 2)
                f.seek(max(since if since is not None and since <= size else 0, size - most))
                return f.read().decode("utf-8", "replace").splitlines()
        except OSError:
            return []

    def matching(self, pattern, count, since=None):
        try:
            fits = re.compile(pattern, re.IGNORECASE).search
        except re.error:
            fits = lambda line: pattern.lower() in line.lower()  # noqa: E731
        rows = {}      # what comes again and again stands there once, with the time of the last one
        for line in self.lines(since):
            if line.strip() and fits(line) and ("[Callstack]" not in line or "allstack" in pattern):
                same = re.sub(r"^\[[\d.:-]+\]\[[\s\d]+\]", "", line)
                rows[same] = line, rows.pop(same, ("", 0))[1] + 1
        return [_cut(line, _LINE) + (f" (×{times})" if times > 1 else "") for line, times in list(rows.values())[-count:]]

    def errors(self):
        """What has gone wrong since this object was made. Not what Ruyi's own calls leave there."""
        return [line for line in self.matching(r": (Error|Fatal): ", 30, self.at) if "LogModelContextProtocol" not in line and "LogToolsetRegistry" not in line][-8:]


def _opened(path):
    """When this log was begun. Its first line says it; the time at which Windows has made the file can be that of an older one with this name."""
    with open(path, "rb") as f:
        found = re.search(rb"Log file open, (\d+/\d+/\d+ \d+:\d+:\d+)", f.read(200))
    try:
        return time.mktime(time.strptime(found[1].decode(), "%m/%d/%y %H:%M:%S"))
    except (TypeError, ValueError, OverflowError):
        return os.path.getctime(path)


def _cut(text, most):
    text = text if isinstance(text, str) else json.dumps(text, ensure_ascii=False)
    return text if len(text) <= most else text[:most] + f"… ({len(text)} characters)"


def _kept(value):
    """A result for the answer: as it is when it is short."""
    return value if value is None or len(value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)) <= _WORDS else _cut(value, _WORDS)


# ── Pictures ──
def _shrunk(data, kind, width):
    """A picture of the engine, no wider than asked for."""
    from PIL import Image
    from ai_computer_control.utils.image import encode_with_budget
    try:
        image = Image.open(io.BytesIO(base64.b64decode(data)))
        if width and image.width > width:
            return encode_with_budget(image.convert("RGB"), width, "jpeg", 80)
        return {"image": data, "format": kind, "width": image.width, "height": image.height}
    except (OSError, ValueError):
        return {"image": data, "format": kind}


def _picture(one, link, what, width, end=None):
    """The keys of a picture for the answer, or the reason why there is none."""
    handle = _window(one)
    if handle:
        SHARE.shows(handle)
    if what == "editor":
        if not handle:
            return {"no_picture": "the editor has no window yet"}
        shot = wincap.capture_handle(handle)
        if not shot.get("ok"):
            return {"no_picture": f"{shot['error']}. picture=\"game\" works while the editor is small."}
        from ai_computer_control.utils.image import encode_with_budget
        image = encode_with_budget(shot["img"], width, "jpeg", 80)
        return {**image, "origin": shot["origin"], "picture": "editor"}
    if not link:
        return {"no_picture": "only picture=\"editor\" works without the server"}
    try:
        if what == "game":
            world = _playing(link, end)
            if not world:
                return {"no_picture": "no game plays"}
            value, images = _ask(link, f"{CAMERA}.CaptureGameViewport", {"world": {"refPath": world}, "maxResolution": width or 4096}, end=end)
        else:
            value, images = _ask(link, f"{CAMERA}.CaptureEditorViewport", {}, end=end)
    except (Refused, Gone) as e:
        return {"no_picture": _cut(str(e), 400)}
    if not images:
        return {"no_picture": _cut(value, 400) if value else "the engine gave no picture"}
    kind, data = images[0]
    return {**_shrunk(data, kind.rpartition("/")[2], width), "picture": what}


def _playing(link, end=None):
    """The world of the game that plays, '' for none."""
    worlds, _ = _ask(link, f"{CAMERA}.ListWorlds", end=end)
    for row in worlds if isinstance(worlds, list) else (worlds or {}).get("worlds") or []:
        if row.get("worldType") in ("PIE", "Game"):
            return (row.get("world") or {}).get("refPath", "")
    return ""


# ── Steps ──
_UNTOUCHED = ("time", "not_playing", "disturbs", "not_found", "several", "no_interface", "not_yet", "not_so")      # with these reasons the step has changed nothing


class Short(Exception):
    """A step did not do what it should. `acted`: whether it has changed something, where `why` does not say it."""

    def __init__(self, why, words, acted=None, **more):
        super().__init__(words)
        self.why, self.acted, self.more = why, why not in _UNTOUCHED if acted is None else acted, more


class Row:
    def __init__(self, one, link, steps, end):
        self.one, self.link, self.steps, self.done, self.more = one, link, steps, [], {}
        self.end, self.log, self.finding = end, Log(one), False

    def _time_for(self, seconds):
        if seconds > self.end - time.monotonic():
            raise Short("time", f"a row takes at most {ROW_S:.0f} s, and there is no time left for this step; send what is left in another call")

    def _ask(self, name, args=None, timeout=30.0):
        return _ask(self.link, name, args, timeout, self.end)[0]

    def _world(self):
        world = _playing(self.link, self.end)
        if not world:
            raise Short("not_playing", "no game plays; begin with {\"play\": \"viewport\"}")
        return world

    def _play(self, step):
        where = "window" if step["play"] == "window" else "viewport"
        if self._ask(f"{APP}.IsPIERunning"):
            return {"already": True}
        options = {"playMode": {"viewport": "PlayMode_InViewPort", "window": "PlayMode_InEditorFloating"}[where], "warmupSeconds": 0.5}
        if step.get("at"):
            options["startTransform"] = {"translation": dict(zip("xyz", map(float, step["at"])))}
        ahead, person = front.WINDOWS.front(), SHARE.person()
        with self._mouse_left_alone():
            self._ask(f"{APP}.StartPIE", {"options": options}, 60)
        came = front.WINDOWS.front()
        if came != ahead and front.WINDOWS.process(came) == self.one.pid and SHARE.person() <= person and front.WINDOWS.exists(ahead):      # nobody has gone there
            return {"front_given_back": SHARE.windows.bring(ahead)}
        return {}

    @contextmanager
    def _mouse_left_alone(self):
        """With "Game Gets Mouse Control" (off as shipped) a game takes the person's mouse when it begins to play. It is switched off for the start, in the
        memory of the editor only: its settings are not written, and afterwards it is as before."""
        setting = "o = unreal.get_default_object(unreal.LevelEditorPlaySettings)\n"
        try:
            on = _python(self.link, setting + "o.get_editor_property('game_gets_mouse_control')", self.end) in (True, "True", "true")
        except Refused as e:
            if str(e).startswith(SLOW):
                raise
            on = False      # without the Python plugin nobody can ask
        if not on:
            yield
            return
        stopped, back = False, []
        try:
            _python(self.link, setting + "o.set_editor_property('game_gets_mouse_control', False)", self.end)
            yield
        except Stopped:
            stopped = True
            raise
        finally:      # whatever has happened: the editor gets its setting back, and how the start went stays the answer
            worker = threading.Thread(target=lambda: back.append(self._as_before(setting + "o.set_editor_property('game_gets_mouse_control', True)")), name="ruyi-unreal", daemon=True)
            worker.start()
            until, stops = time.monotonic() + (0 if stopped else 10), HANDS.stops
            while worker.is_alive() and time.monotonic() < until and HANDS.stops == stops:      # nor does the person wait for it who stops Ruyi just now
                worker.join(0.02)
            if back != [True]:
                self.more["mouse_setting"] = ("\"Game Gets Mouse Control\" was on, was switched off for the start, and could not be switched on again" + (
                    " yet; Ruyi goes on trying for a minute." if worker.is_alive() else ".") + " It is not saved: after the next start of the editor it is on, or the person switches it on (Editor Preferences, Play)")

    def _as_before(self, code):
        """True when the editor has done it. Not over _ask: this has to be done also when the person has stopped Ruyi, and doing it twice changes nothing."""
        end = time.monotonic() + 60
        while time.monotonic() < end:
            try:
                self.link.tool(f"{PYTHON}.execute_python", {"script": {"content": code, "language": "Python"}}, 20)
                return True
            except Refused as e:
                if not str(e).startswith(SLOW):
                    return False
            except Gone:
                pass
            time.sleep(1)
        return False

    def _stop(self, step):
        if not self._ask(f"{APP}.IsPIERunning"):
            return {"already": True}
        self._ask(f"{APP}.StopPIE")
        return {}

    def _input(self, step, kind):
        names = step[kind] if isinstance(step[kind], list) else [step[kind]]
        value = {axis: float(step.get(axis) or 0) for axis in "xyz"} if any(step.get(axis) is not None for axis in "xyz") else {"x": 1.0, "y": 0.0, "z": 0.0}
        seconds = float(step.get("seconds") or (0.1 if kind == "press" else 0))
        self._time_for(seconds + 2)
        entries = [{**({"key": {"keyName": _KEYS.get(str(name).lower(), str(name))}} if kind == "press" else {"action": {"refPath": _object(name)}}),
                    "value": value} for name in names]
        said = self._ask(f"{INPUT}.ApplyInput", {"request": {"entries": entries, "durationSeconds": seconds, "world": {"refPath": self._world()}}}, seconds + 30)
        rows = said.get("entries") or []
        heard = [{"input": name, "mapped_to": [one.rpartition(".")[2] for one in row.get("mappedTo") or []], "handled": bool(row.get("handledTicks"))} for name, row in zip(names, rows)]
        if not any(row["handled"] for row in heard):
            raise Short("nobody_listens", "the game has no use for this input now. A menu is worked with 'click' and 'type'; the names of keys are those of the engine (W, SpaceBar, LeftShift, Gamepad_LeftX, Mouse2D)", inputs=heard)
        return {"inputs": heard}

    def _mirror(self):
        """The engine finds controls in a copy of the interface that it begins to keep now. The copy fills over a few pictures of the editor."""
        if not self.finding:
            self.finding = "begun" if _mirrored(self.link, self.end) else "there"

    def _found(self, words, nth):
        """The control of the running game with this name or text."""
        self._world()
        self._mirror()
        plain = re.sub(r"([\\()\[\],*])", r"\\\1", str(words).strip())
        for asked in (f"or(name({plain}), text({plain}))", f"or(name(*{plain}*), text(*{plain}*))"):
            said = self._ask(f"{FIND}.Query", {"request": {"query": f"and(under({_GAME}), visible(true), {asked})", "limit": 20}})
            rows = [row for row in said.get("results") or [] if row.get("ref")]
            rows = [row for row in rows if not any(other is not row and other.get("path", "").startswith(row.get("path", "") + "/") and other.get("type") == "STextBlock" for other in rows)] or rows
            if rows:
                break
        else:
            raise Short("not_found", f"no control of the game is called '{words}' or shows this text", controls=_menu(self.link, self.end)[:30])
        if nth is None and len(rows) > 1 or nth is not None and not 0 <= int(nth) < len(rows):
            raise Short("several", f"{len(rows)} controls fit '{words}'; name one with 'nth', from 0", controls=[f"{n}: {_control(row)}" for n, row in enumerate(rows)])
        return rows[int(nth or 0)]

    def _hand(self, name, request, begun=False):
        """`begun`: an earlier part of this step has already done something."""
        try:
            said = self._ask(f"{HAND}.{name}", {"request": request})
        except (Refused, Gone) as e:
            if not begun:
                raise
            raise Short("gone" if isinstance(e, Gone) else "busy" if str(e).startswith(SLOW) else "refused", _cut(str(e), 1200), acted=True) from e
        if said.get("result") != "Handled":      # Refused: the engine has sent nothing
            raise Short("not_taken", said.get("errorMessage") or "nothing at this place took it", acted=begun or said.get("result") != "Refused")

    def _click(self, step):
        row = self._found(step["click"], step.get("nth"))
        self._hand("Click", {"ref": row["ref"]})
        return {"control": _control(row)}

    def _type(self, step):
        row = self._found(step["type"], step.get("nth"))
        self._hand("PressKey", {"ref": row["ref"], "key": "Ctrl+A"})      # what stood there is replaced
        if step["text"]:
            self._hand("Type", {"ref": row["ref"], "text": step["text"], "bSubmit": step.get("enter") is True}, True)
        else:
            self._hand("PressKey", {"ref": row["ref"], "key": "BackSpace"}, True)
            if step.get("enter") is True:
                self._hand("PressKey", {"ref": row["ref"], "key": "Enter"}, True)
        return {"control": _control(row)}

    def _console(self, step):
        begun = Log(self.one)
        self._ask(f"{CONSOLE}.RunConsoleCommand", {"command": str(step["console"])})
        said = [line for line in begun.matching(".", 20, begun.at) if "LogModelContextProtocol" not in line and "]Cmd: " not in line]
        return {"log": said} if said else {}

    def _run_python(self, step):
        return {"result": _kept(_python(self.link, str(step["python"]), self.end))}

    def _tool(self, step):
        name = str(step["tool"])
        own = name.rpartition(".")[2] if "SlateInspector" in name or "WidgetExecutor" in name else ""
        instead = _DISTURBS.get(own)
        if own in _HOLDS:
            raise Short("disturbs", f"{name} can leave a key held down; use {{\"press\": …, \"seconds\": …}}, or {HAND}.PressKey for a control")
        if instead:
            raise Short("disturbs", f"{name} would move the person's pointer or fetch a window to the front; use {instead}")
        if "InNewProcess" in json.dumps(step.get("args") or {}):
            raise Short("disturbs", "a game in a process of its own comes to the front and locks the mouse up; use {\"play\": \"window\"}")
        value, images = _ask(self.link, name, step.get("args") or {}, 60, self.end)
        return {"result": _kept(value), **({"pictures_left_out": len(images)} if images else {})}

    def _wait(self, step):
        until = step["wait"]
        if isinstance(until, (int, float)) and not isinstance(until, bool):
            self._time_for(float(until))
            HANDS.sleep(float(until))
            return {}
        end = min(self.end, time.monotonic() + float(step.get("seconds") or 10))
        while True:
            now = _python(self.link, str(until), self.end)
            if now and now not in ("False", "None", "0", "0.0"):
                return {"result": _kept(now)}
            if time.monotonic() > end:
                raise Short("not_yet", "it did not become true in time", result=_kept(now))
            HANDS.sleep(0.2)

    def _expect(self, step):
        now = _python(self.link, str(step["expect"]), self.end)
        if not now or now in ("False", "None", "0", "0.0"):
            raise Short("not_so", "what was expected is not so", result=_kept(now))
        return {"result": _kept(now)}

    def one_step(self, step):
        kind = _kind(step)
        work = {"play": self._play, "stop": self._stop, "press": lambda s: self._input(s, "press"), "action": lambda s: self._input(s, "action"), "click": self._click, "type": self._type,
                "console": self._console, "python": self._run_python, "tool": self._tool, "wait": self._wait, "expect": self._expect}[kind]
        return work(step)

    def run(self):
        for at, step in enumerate(self.steps):
            begun = False
            try:
                self._time_for(0)
                SHARE.controls(_window(self.one))
                HANDS.wanted()      # also when the stop was allowed again meanwhile
                begun = True
                self.done.append({"step": at, "did": _kind(step), **self.one_step(step)})
            except Short as e:
                return self._ended(at, e.why, str(e), begun and e.acted, **e.more)
            except Refused as e:
                return self._ended(at, "busy" if str(e).startswith(SLOW) else "refused", _cut(str(e), 1200), not str(e).startswith(SLOW))
            except Gone as e:
                return self._ended(at, "gone", str(e), e.sent)
            except Stopped as e:
                if self.done or begun:
                    e.more = {**e.more, **self.more, "done": self.done, "left": [_said(n, one) for n, one in enumerate(self.steps) if n >= at]}
                    if begun and not isinstance(e, NotYours):
                        e.more["note"] = f"step {at} had begun and may have been done"
                raise
            except Exception as e:  # noqa: BLE001 — an answer that nobody has foreseen: what was done must be said all the same
                return self._ended(at, "unexpected", exc_text(e), begun)
        return {"ok": True, "done": self.done, **self.more}

    def _ended(self, at, why, words, acted, **more):
        left = [_said(n, one) for n, one in enumerate(self.steps) if n > at or n == at and why == "time"]
        return {"ok": False, "done": self.done, "stopped": {"step": at, "why": why, "acted": acted, **more}, "left": left, **self.more,
                "error": f"the row ended at step {at}: {words.rstrip('.')}. {len(self.done)} of {len(self.steps)} steps are done" + (" and are not to be sent again." if self.done else ".")}


# ── What a step may look like ──
_KEYS = {"space": "SpaceBar", "spacebar": "SpaceBar", "enter": "Enter", "return": "Enter", "esc": "Escape", "escape": "Escape", "shift": "LeftShift", "ctrl": "LeftControl", "alt": "LeftAlt",
         "tab": "Tab", "up": "Up", "down": "Down", "left": "Left", "right": "Right", "mouse": "Mouse2D", "click": "LeftMouseButton", "left mouse": "LeftMouseButton", "right mouse": "RightMouseButton",
         **{str(n): word for n, word in enumerate(("Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"))}, **{chr(n): chr(n).upper() for n in range(97, 123)}}


def _object(path):
    """The engine names an asset twice: /Game/Input/IA_Jump.IA_Jump."""
    path = str(path)
    return path if "." in path.rpartition("/")[2] else f"{path}.{path.rpartition('/')[2]}"


def _kind(step):
    return next(iter(set(step) & set(_ARGS)), "")


def _said(at, step):
    kind = _kind(step)
    return f"{at}: {kind} {_cut(step[kind], 60)}" if step[kind] is not True else f"{at}: {kind}"


def _wrong(steps):
    """What cannot be done at all, before the first step."""
    if not isinstance(steps, list) or not 1 <= len(steps) <= MOST:
        return f"steps is a list of 1 to {MOST} objects"
    for at, step in enumerate(steps):
        kinds = set(step) & set(_ARGS) if isinstance(step, dict) else ()
        if len(kinds) != 1:
            return f"step {at} needs exactly one of {', '.join(_ARGS)}"
        kind = _kind(step)
        unknown = sorted(set(step) - {kind} - _ARGS[kind])
        if unknown:
            return f"step {at}: unknown {', '.join(unknown)}; {kind} takes {', '.join(sorted(_ARGS[kind])) or 'nothing else'}"
        value = step[kind]
        if kind == "play" and value not in (True, "viewport", "window"):
            return f"step {at}: play is \"viewport\" or \"window\""
        if kind == "stop" and value is not True:
            return f"step {at}: stop is true"
        if kind not in ("play", "stop", "wait") and not (isinstance(value, str) and value.strip() or kind in ("press", "action") and isinstance(value, list) and value and all(isinstance(one, str) and one for one in value)):
            return f"step {at}: {kind} needs a text"
        if kind == "wait" and not (isinstance(value, str) and value.strip() or isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= WAIT_S):
            return f"step {at}: wait needs seconds, at most {WAIT_S:.0f}, or a Python expression"
        if kind == "type" and not isinstance(step.get("text"), str):
            return f"step {at}: type needs 'text'"
        if kind == "tool" and ("." not in value or not isinstance(step.get("args", {}), dict)):
            return f"step {at}: tool needs the full name as unreal_look(find=…) gives it, and 'args' as an object"
        if kind == "play" and step.get("at") is not None and not (isinstance(step["at"], list) and len(step["at"]) == 3 and all(isinstance(one, (int, float)) and not isinstance(one, bool) for one in step["at"])):
            return f"step {at}: at is [x, y, z]"
        for key in ("seconds", "x", "y", "z", "nth"):
            if step.get(key) is not None and (isinstance(step[key], bool) or not isinstance(step[key], (int, float)) or key in ("seconds", "nth") and step[key] < 0):
                return f"step {at}: {key} is a number"
        most = WAIT_S if kind == "wait" else HOLD_S
        if (step.get("seconds") or 0) > most:
            return f"step {at}: seconds is at most {most:.0f}"
        if not isinstance(step.get("enter", False), bool):
            return f"step {at}: enter is true or false"
    return ""


# ── The interface of the game ──
_GAME = "type(SGameLayerManager)"


def _forget(link):
    """The copy costs the editor a little time for each picture, so it ends with the work for which it was begun. Nobody waits for it."""
    threading.Thread(target=lambda: _quietly(link.tool, f"{FIND}.StopService"), name="ruyi-unreal", daemon=True).start()


def _quietly(work, *args):
    try:
        work(*args)
    except (Refused, Gone):
        pass


def _mirrored(link, end=None):
    """Lets the engine copy its interface, and waits until the copy is there. True: it was begun now."""
    begun = not _ask(link, f"{FIND}.GetServiceStatus", end=end)[0].get("bRunning")
    try:
        if begun:
            _ask(link, f"{FIND}.StartService", end=end)
        until = time.monotonic() + 6
        before = -1
        while time.monotonic() < until:
            there = _ask(link, f"{FIND}.GetServiceStatus", end=end)[0].get("widgetCount") or 0
            if there and there == before:
                return begun
            before = there
            HANDS.sleep(0.3)
        if before:
            return begun
        raise Short("no_interface", "the engine shows no controls while its window is small; keys, Python and the picture work. Ask the person to open the window of the editor (it may stay behind others)")
    except BaseException:      # also when the person stops Ruyi here
        if begun:
            _forget(link)
        raise


def _control(row):
    name = row.get("name") if row.get("name") != row.get("type") else ""
    return " ".join(one for one in (str(row.get("type", "")).removeprefix("S"), name) if one)


def _menu(link, end=None):
    """The controls of the game, one line each, as the engine says them."""
    said, _ = _ask(link, f"{FIND}.Query", {"request": {"query": _GAME, "limit": 1}}, end=end)
    layer = next((row["ref"] for row in said.get("results") or [] if row.get("ref")), None)
    if not layer:
        return []
    text, _ = _ask(link, "SlateInspectorToolset.SlateInspectorToolset.Snapshot", {"ref": layer, "maxDepth": 60, "bIncludeSourceLocations": False}, end=end)
    lines = [re.sub(r" \[(ref|pos)=[^\]]*\]", "", line).rstrip() for line in str(text).splitlines()]
    lines = [re.sub(r"\[umg=[^\]]*?\.([^.\]()]+)\([^)]*\)\]", r"(\1)", line) for line in lines]
    return [_cut(line, 200) for line in lines if line.strip() and not re.fullmatch(r"\s*(image|textbox)", line)]


# ── The tools ──
def _tools_for(link, words):
    """The tools of the engine whose name or description has all these words, with what they take."""
    said, _ = _ask(link, "list_toolsets")
    words = words.lower().split()
    rows = [(name, f"{name} {about}".lower()) for name, about in re.findall(r"^- ([\w.]+): *(.*(?:\n(?!- ).*)*)", str(said), re.MULTILINE)]
    fits = {name: sum(word in text for word in words) for name, text in rows}
    names = sorted((name for name in fits if fits[name]), key=lambda name: -fits[name])
    if any("." in word for word in words):      # a toolset or a tool that is known already
        names = [name for name, _ in rows if any(word == name.lower() or word.rpartition(".")[0] == name.lower() for word in words)] or names
    if not names:
        return []
    told, _ = _ask(link, "describe_toolsets", {"toolset_names": names[:12], "include_schemas": False})      # one question for all: a small editor answers three times a second
    found = []
    for tool in _each_tool(told):
        name, own = tool["name"], tool["name"].rpartition(".")[2]
        text = f"{name} {tool.get('description', '')}".lower()
        found.append((-sum(3 * (word.rpartition(".")[2] in own.lower()) + (word in text) for word in words), name))
    best = [name for _, name in sorted(found, key=lambda row: row[0])[:8]]
    said, _ = _ask(link, "describe_tools", {"tool_names": best})
    rows = said.get("tools") if isinstance(said, dict) else None
    rows = {one.get("name"): one for one in rows if isinstance(one, dict)} if isinstance(rows, list) else rows or {}
    return [{"tool": name, "about": _cut(" ".join(str(rows[name].get("description", "")).split()), 300), "args": _takes(rows[name].get("inputSchema") or {})} for name in best if name in rows]


def _each_tool(told):
    """The rows of all toolsets of an answer."""
    groups = (told or {}).get("toolsets") if isinstance(told, dict) else told
    for group in groups.values() if isinstance(groups, dict) else groups or []:
        tools = group.get("tools") or [] if isinstance(group, dict) else []
        for one in [{"name": name, **row} for name, row in tools.items()] if isinstance(tools, dict) else tools:
            if isinstance(one, str):
                one = {"name": one}
            if one.get("name"):
                yield one if one["name"].startswith(group.get("name", "")) else {**one, "name": f"{group.get('name', '')}.{one['name']}"}


def _takes(schema, depth=0):
    """A schema in a few words: {"seconds?": "number"}."""
    if not isinstance(schema, dict):
        return "any"
    if schema.get("properties") and depth < 5:
        needed = set(schema.get("required") or ())
        return {key + ("" if key in needed else "?"): _takes(value, depth + 1) for key, value in schema["properties"].items()}
    if schema.get("enum"):
        return "|".join(map(str, schema["enum"][:12]))
    if schema.get("type") == "array":
        return [_takes(schema.get("items") or {}, depth + 1)]
    return schema.get("type") if isinstance(schema.get("type"), str) else "any"


@mcp.tool(audit=True)
def unreal_look(project: str | None = None, picture: str = "", log: str = "", menu: bool = False, find: str = "", max_width: int = 1280) -> dict:
    """What an Unreal Editor on this computer does now, without touching the mouse, the keyboard or the window in front. It may be covered.

    何时用: first, for everything about Unreal: is it running, can it be reached, does a game play.
    何时别用: other programs; a game that runs without the editor (window_screenshot).

    Args:
        project: Name of the project; only needed when several editors run.
        picture: "game" (the game that plays, with its menus; also while the editor is minimized), "level" (the viewport of the editor) or "editor" (its whole window).
        log: Words or a regular expression: the last 30 lines of the log with them, e.g. ": (Error|Warning)".
        menu: The buttons, fields and texts of the running game, for 'click' and 'type' of unreal_do.
        find: Words, or a full name: the engine's own tools for them with their arguments, for 'tool' of unreal_do.
        max_width: Of the picture.

    Returns 'editor', 'connected', 'playing', and what was asked for. Not connected: 'needs', and in 'how' what helps: unreal_do itself, a while, or the person.
    """
    out = {}
    try:
        if picture not in ("", "game", "level", "editor"):
            return {"ok": False, "error": "picture is \"game\", \"level\" or \"editor\""}
        one = _editor(project)
        out.update(ok=True, editor=_name(one))
        if log:
            out["log"] = Log(one).matching(log, 30)
        link, why = editors.connect(one)
        out["connected"] = bool(link)
        if link:
            out["playing"] = _playing(link) or False
            if menu and out["playing"]:
                begun = _mirrored(link)
                try:
                    out["menu"] = _menu(link)
                finally:
                    if begun:
                        _forget(link)
            if find:
                out["tools"] = _tools_for(link, find)
        else:
            out.update(why)
        if picture:
            out.update(_picture(one, link, picture, int(max_width or 0)))
        return out
    except No as e:
        return e.answer
    except Short as e:
        return {**out, "ok": False, "error": str(e), "why": e.why, **e.more}
    except Exception as e:  # noqa: BLE001 — what was found out before stays in the answer, above all the log of an editor that hangs
        return {**out, "ok": False, "error": _cut(str(e) if isinstance(e, (Refused, Gone)) else exc_text(e), 1200)}


@mcp.tool(audit=True)
def unreal_do(steps: list[dict], project: str | None = None, picture: str = "") -> dict:
    """A few steps in an Unreal Editor or in the game that plays in it, one after the other. The person goes on working: mouse, keyboard and the window in front stay
    theirs, and the editor may be covered or minimized (only 'click' and 'type' need its window open, behind others is enough). Ends at the first step that fails.

    何时用: play and test a game, change the project, run console commands or Python in the editor.
    何时别用: a game that runs without the editor. When unreal_look says 'needs', do first what 'how' says.

    Args:
        steps: At most 20 objects, each with one of these:
            {"play": "viewport"} or "window", with "at": [x, y, z] to begin there; {"stop": true}
            {"press": "W", "seconds": 1} (at most 30), several keys together as a list; axes with values: {"press": "Mouse2D", "x": 30}, {"press": "Gamepad_LeftY", "x": 1}. It goes into the player's input.
            {"action": "/Game/Input/IA_Jump"}: an input action, with x, y, z and seconds.
            {"click": "Start game"}, {"type": "NameBox", "text": "Ann", "enter": true}: a control of the game by its name or text; "nth" if there are several.
            {"python": "…"} runs in the editor; the last line is the result. {"console": "stat fps"}. {"tool": "Set.Tool", "args": {…}}: any tool that unreal_look(find=…) shows.
            {"wait": 2}, or until a Python expression is true (for "seconds", 10 unless given, at most 60); {"expect": "…"}: a Python expression that has to be true.
            All together at most 90 seconds.
        project: As in unreal_look.
        picture: As in unreal_look, taken after the last step.

    Returns 'done' (never send these again) and 'errors', what the log has reported meanwhile. Ended early: ok false, 'stopped' (step, why, and acted: it may have changed something), 'left'.
    """
    wrong = _wrong(steps) or picture not in ("", "game", "level", "editor") and "picture is \"game\", \"level\" or \"editor\""
    if wrong:
        return {"ok": False, "error": f"{wrong}. Nothing was done."}
    end = time.monotonic() + ROW_S
    try:
        one = _editor(project)
        SHARE.controls(_window(one))
        link = _linked(one)
    except No as e:
        return e.answer
    row = Row(one, link, steps, end)
    try:
        out = row.run()
    finally:
        if row.finding == "begun":
            _forget(link)
    try:      # whatever happens here: what was done stays in the answer, or it would be done again
        errors = row.log.errors()
        if errors:
            out["errors"] = errors
        if picture:
            out.update(_picture(one, link, picture, 1280, end + LOOK_S))
    except NotYours as e:      # only the picture is not to be had
        out["no_picture"] = e.said.get("error") or "this window is the person's"
    except Stopped as e:
        e.more = {**e.more, **{key: value for key, value in out.items() if key not in ("ok", "error")}, "note": "it was stopped at the picture, after the steps"}
        raise
    except Exception as e:  # noqa: BLE001
        out["no_picture"] = exc_text(e)
    return out
