"""An invented Unreal Editor: a server on this computer that speaks like the one of the engine (measured with 5.9), the process that owns it, and its project folder.
Not a test itself. Nothing of the engine is needed, and none of its text is in here."""

import ast
import json
import os
import re
import sys
import tempfile
import threading
import time
import types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WORLD = "/Game/Maps/UEDPIE_0_Main.Main"


def value(what):
    return {"structuredContent": {"returnValue": what}, "content": [{"type": "text", "text": json.dumps({"returnValue": what})}]}


class Engine:
    """`tools`: name -> function of the arguments, which returns a value, a whole result, or raises to refuse. `slow`: how many calls are answered with "Not run:"."""

    def __init__(self, pid, sse=False):
        self.pid, self.sse, self.asked, self.given_up, self.sessions, self.slow, self.name = pid, sse, [], [], set(), 0, "unreal-mcp"
        self.playing, self.menu, self.python, self.mirror, self.hello_s = False, [], {}, None, 0
        self.tools = {
            "EditorToolset.EditorAppToolset.IsPIERunning": lambda a: self.playing,
            "EditorToolset.EditorAppToolset.StartPIE": lambda a: self._play(True),
            "EditorToolset.EditorAppToolset.StopPIE": lambda a: self._play(False),
            "SceneCaptureToolset.SceneCaptureToolset.ListWorlds": lambda a: [{"world": {"refPath": "/Game/Maps/Main.Main"}, "worldType": "Editor"}, *([{"world": {"refPath": WORLD}, "worldType": "PIE"}] if self.playing else [])],
            "SceneCaptureToolset.SceneCaptureToolset.CaptureGameViewport": lambda a: {**value({"width": 64, "height": 36}), "content": [{"type": "text", "text": "{}"}, {"type": "image", "mimeType": "image/png", "data": "iVBORw0KGgo="}]},
            "SceneCaptureToolset.SceneCaptureToolset.CaptureEditorViewport": lambda a: {**value({"width": 64, "height": 36}), "content": [{"type": "image", "mimeType": "image/png", "data": self.view}]},
            "SceneCaptureToolset.SceneCaptureToolset.CaptureActiveEditorView": lambda a: {**value({"width": 64, "height": 36}), "content": [{"type": "image", "mimeType": "image/png", "data": self.view}]},
            "InputToolset.InputToolset.ApplyInput": self._input,
            "Engine.ConsoleSubsystem.RunConsoleCommand": lambda a: ["Cmd"],
            "editor_toolset.toolsets.python_scripting.PythonScriptingTools.execute_python": lambda a: self._run(a["script"]["content"]),
            "WidgetFinder.WidgetFinderSubsystem.GetServiceStatus": lambda a: {"bRunning": self.mirror is not None, "widgetCount": 0 if self.mirror is None or time.monotonic() < self.mirror else 300},
            "WidgetFinder.WidgetFinderSubsystem.StartService": lambda a: self._mirror(),
            "WidgetFinder.WidgetFinderSubsystem.StopService": lambda a: setattr(self, "mirror", None),
            "WidgetFinder.WidgetFinderSubsystem.Query": self._query,
            "WidgetExecutor.WidgetExecutorSubsystem.Click": lambda a: self._handled("click", a), "WidgetExecutor.WidgetExecutorSubsystem.Type": lambda a: self._handled("type", a),
            "WidgetExecutor.WidgetExecutorSubsystem.PressKey": lambda a: self._handled("key", a),
            "SlateInspectorToolset.SlateInspectorToolset.Snapshot": lambda a: "\n".join(f'button "{one[2]}" [pos=1,1 size=9,9] [umg=Menu.{one[1]}(Button)] [ref=b_{n}]' for n, one in enumerate(self.menu)),
        }
        self.keys = {"W": ["/Game/Input/IA_Move.IA_Move"], "SpaceBar": ["/Game/Input/IA_Jump.IA_Jump"]}
        self.hands, self.view, self.umg, self.naps, self.ended = [], "iVBORw0KGgo=", None, [], False
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *_):
                pass

            def do_POST(self):  # noqa: N802
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                said, session = outer.answer(body, self.headers)
                if said == 404:
                    self.send_response(404)
                    self.send_header("Content-Length", "0")
                    return self.end_headers()
                data = json.dumps(said).encode() if said is not None else b""
                if outer.sse and said is not None:
                    data = b"event: message\r\ndata: " + json.dumps({"jsonrpc": "2.0", "method": "notifications/progress"}).encode() + b"\r\n\r\ndata: " + data + b"\r\n\r\n"
                self.send_response(200 if said is not None else 202)
                self.send_header("Content-Type", "text/event-stream" if outer.sse else "application/json")
                if session:
                    self.send_header("Mcp-Session-Id", session)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                try:
                    self.wfile.write(data)
                except OSError:
                    pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.http.daemon_threads = True
        self.port = self.http.server_address[1]
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def close(self):
        self.ended = True
        self.http.shutdown()
        self.http.server_close()

    def answer(self, body, headers):
        method, number = body["method"], body.get("id")
        if method == "initialize":
            time.sleep(self.hello_s)
            session = f"s{len(self.sessions) + 1}"
            self.sessions.add(session)
            return {"jsonrpc": "2.0", "id": number, "result": {"protocolVersion": "2025-06-18", "capabilities": {}, "serverInfo": {"name": self.name, "version": "5.9.0"},
                                                               "_meta": {"com.epicgames.unrealengine/instance": {"processId": self.pid, "projectName": "Lab"}}}}, session
        if headers.get("Mcp-Session-Id") not in self.sessions:
            return 404, None
        if method == "notifications/cancelled":
            self.given_up.append(body["params"]["requestId"])
        if number is None:
            return None, None
        call = body["params"]["arguments"]
        name = f"{call['toolset_name']}.{call['tool_name']}" if "toolset_name" in call else call["tool_name"]
        if "import asyncio\\nawait asyncio.sleep" in json.dumps(call["arguments"]):      # what only waits runs beside everything else, until it is taken back
            self.naps.append(number)
            end = time.monotonic() + float(re.search(r"asyncio\.sleep\(([\d.]+)", json.dumps(call["arguments"]))[1])
            while number not in self.given_up and not self.ended and time.monotonic() < end:
                time.sleep(0.005)
            return {"jsonrpc": "2.0", "id": number, "result": value(None)}, None
        self.asked.append((name, call["arguments"]))
        if self.slow:
            self.slow -= 1
            result = {"isError": True, "content": [{"type": "text", "text": "Not run: the editor is busy"}]}
        elif name not in self.tools:
            result = {"isError": True, "content": [{"type": "text", "text": f"no tool {name}"}]}
        else:
            try:
                out = self.tools[name](call["arguments"])
                result = out if isinstance(out, dict) and "content" in out else value(out)
            except Exception as e:  # noqa: BLE001
                result = {"isError": True, "content": [{"type": "text", "text": str(e)}]}
        return {"jsonrpc": "2.0", "id": number, "result": result}, None

    def calls(self, end):
        return [args for name, args in self.asked if name.endswith("." + end)]

    def _play(self, on):
        if self.playing == on:
            raise ValueError("A play session is already running." if on else "A play session is not currently running.")
        self.playing = on

    def _input(self, args):
        rows = []
        for one in args["request"]["entries"]:
            to = self.keys.get(one["key"]["keyName"], []) if "key" in one else [one["action"]["refPath"]]
            rows.append({"heldTicks": 3, "handledTicks": 3 if to else 0, "mappedTo": to, "bHasHandler": bool(to)})
        return {"entries": rows}

    def _run(self, code):
        """`python`: what stands in the script -> the result, or a function that gives it."""
        if self.umg and "_ruyi(json.loads(" in code:
            return self.umg.runs(code)
        for part, said in self.python.items():
            if part in code:
                said = said() if callable(said) else said
                return said if isinstance(said, str) else json.dumps(said)
        return "null"

    def _mirror(self):
        self.mirror = time.monotonic() + 0.2

    def _query(self, args):
        """`menu`: (type, name, text). The grammar is the engine's; here it is only looked for the words."""
        if self.mirror is None:
            raise ValueError("the service does not run")
        asked = args["request"]["query"]
        if asked == "type(SGameLayerManager)":
            rows = [("SGameLayerManager", "SGameLayerManager", "")]
        else:
            fits = lambda word: f"({word})".lower() in asked.lower() or "*" in asked and any(part and part in word.lower() for part in asked.lower().split("*")[1::2])  # noqa: E731
            rows = [one for one in self.menu if fits(one[1]) or one[2] and fits(one[2])]
        return {"bSuccess": True, "totalMatchCount": len(rows), "results": [{"ref": f"q_{one[1]}", "type": one[0], "name": one[1], "path": f"/game/{one[1]}", "bVisible": True} for one in rows]}

    def _handled(self, what, args):
        self.hands.append((what, args["request"].get("ref"), args["request"].get("text", args["request"].get("key"))))
        return {"result": "Handled"}


class Umg:
    """As much of the module `unreal` as unreal/umg.py uses: a menu of a running game that it can read and work. `heard`: what the controls have said."""

    def __init__(self):
        self.heard, self.world, self.all, self.deaf, self.then, self.before = [], object(), [], set(), lambda *_: None, lambda: None
        fake = self

        class Says:
            def __init__(self, name, what):
                self.name, self.what = name, what

            def broadcast(self, *args):
                fake.heard.append((self.name, self.what, *args))
                fake.then(self.name, self.what)

            def is_bound(self):
                return self.name not in fake.deaf

        class Widget:
            def __init__(self, name, words="", over=None, visible=True, enabled=True, world=None, read_only=False):
                self.name, self.words, self.over, self.visible, self.enabled, self.world, self.read_only, self.on, self.children = name, words, over, visible, enabled, world or fake.world, read_only, False, []
                if over is not None and hasattr(over, "children"):
                    over.children.append(self)
                fake.all.append(self)
                for event in ("on_pressed", "on_released", "on_clicked", "on_text_changed", "on_text_committed", "on_check_state_changed"):
                    setattr(self, event, Says(name, event))
            get_name, get_text, get_hint_text, is_visible, get_is_enabled = (lambda s: s.name), (lambda s: s.words), (lambda s: ""), (lambda s: s.visible), (lambda s: s.enabled)
            get_world, is_checked, get_all_children, get_is_read_only = (lambda s: s.world), (lambda s: s.on), (lambda s: s.children), (lambda s: s.read_only)
            is_in_viewport, get_path_name = (lambda s: s.over is None), (lambda s: f"{s.name}_{id(s)}")
            set_text, set_is_checked = (lambda s, words: setattr(s, "words", words)), (lambda s, on: setattr(s, "on", on))

            def get_class(self):
                return types.SimpleNamespace(get_name=lambda: type(self).__name__)

            def get_parent(self):
                return None if isinstance(self, UserWidget) and isinstance(self.over, Tree) or isinstance(self.over, Tree) else self.over

            def get_outer(self):
                return self.over

        class Tree:
            def __init__(self, owner):
                self.owner = owner

            def get_outer(self):
                return self.owner

        class UserWidget(Widget):
            pass

        class PanelWidget(Widget):
            pass

        class WidgetSwitcher(PanelWidget):
            def get_active_widget(self):
                return self.children[0]
        kinds = {name: type(name, (Widget,), {}) for name in ("TextBlock", "RichTextBlock", "EditableTextBox", "EditableText", "MultiLineEditableTextBox", "MultiLineEditableText", "ComboBoxString", "Slider")}
        kinds.update({name: type(name, (PanelWidget,), {}) for name in ("Button", "CheckBox", "Border")})
        self.module = types.SimpleNamespace(
            Widget=Widget, UserWidget=UserWidget, PanelWidget=PanelWidget, WidgetSwitcher=WidgetSwitcher, WidgetTree=Tree, **kinds, Text=str, TextCommit=types.SimpleNamespace(ON_ENTER="enter", ON_USER_MOVED_FOCUS="left"),
            UnrealEditorSubsystem=None, get_editor_subsystem=lambda _: types.SimpleNamespace(get_game_world=lambda: self.world), ObjectIterator=lambda kind: [one for one in self.all if isinstance(one, kind)])

    def runs(self, code):
        """Like the engine: the value of the last line."""
        self.before()
        *lines, last = ast.parse(code).body
        room = {}
        sys.modules["unreal"] = self.module
        try:
            exec(compile(ast.Module(lines, []), "<script>", "exec"), room)  # noqa: S102
            return eval(compile(ast.Expression(last.value), "<script>", "eval"), room)  # noqa: S307
        finally:
            del sys.modules["unreal"]


class Project:
    """A folder with a project and its log, and an engine folder with or without the server in it."""

    def __init__(self, name="Lab", server=True, remote=False, settings=""):
        self.top = tempfile.mkdtemp(prefix="ruyi-unreal-")
        self.name, self.folder, self.root = name, os.path.join(self.top, name), os.path.join(self.top, "UE", "Engine")
        self.file, self.exe = os.path.join(self.folder, name + ".uproject"), os.path.join(self.root, "Binaries", "Win64", "UnrealEditor.exe")
        self.write(self.file, json.dumps({"EngineAssociation": "5.9" if server else "5.4"}))
        self.write(self.exe, "")
        self.write(os.path.join(self.root, "Build", "Build.version"), json.dumps({"MajorVersion": 5, "MinorVersion": 9 if server else 4}))
        if server:
            self.write(os.path.join(self.root, "Plugins", "Experimental", "ModelContextProtocol", "ModelContextProtocol.uplugin"), "{}")
        self.write(os.path.join(self.folder, "Config", "DefaultEngine.ini"), ("[/Script/PythonScriptPlugin.PythonScriptPluginSettings]\nbRemoteExecution=True\n" if remote else "") + settings)
        self.write(os.path.join(self.root, "Plugins", "Experimental", "PythonScriptPlugin", "Content", "Python", "remote_execution.py"), "")
        self.log = os.path.join(self.folder, "Saved", "Logs", name + ".log")
        self.write(self.log, "")

    @staticmethod
    def write(path, text, mode="w"):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, mode, encoding="utf-8") as f:
            f.write(text)

    def says(self, *lines):
        self.write(self.log, "".join(f"[2026.12.31-15.02.13:9{n:02}][{n:3}]{line}\n" for n, line in enumerate(lines)), "a")


class Process:
    """psutil.Process of the editor."""

    def __init__(self, pid, project, *args, name="UnrealEditor.exe", ports=()):
        self.pid, self.info, self._args, self._exe, self.listens = pid, {"name": name}, [project.exe, project.file, *args], project.exe, ports

    def exe(self):
        return self._exe

    def cmdline(self):
        return self._args

    def create_time(self):
        return 1000.0 + self.pid

    def net_connections(self, _kind):
        return [types.SimpleNamespace(laddr=types.SimpleNamespace(ip="127.0.0.1", port=port), status="LISTEN") for port in self.listens]
