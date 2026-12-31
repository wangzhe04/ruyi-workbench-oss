"""The two tools for the Unreal Editor (unreal/), against an invented editor (unreal_fakes.py). No Unreal is needed. No window, pointer or key of anybody is touched.

Run: python -X utf8 tests/smoke_unreal.py [test_…]
"""

import base64
import io
import json
import os
import sys
import threading
import time
import types

from stop_key_fakes import HANDS, check, run
from sharing_fakes import SHARE, give, together, window
from unreal_fakes import WORLD, Engine, Process, Project
from ai_computer_control import server
from ai_computer_control.server import mcp
from ai_computer_control.unreal import editors, link as lines, tools
from ai_computer_control.utils import front

PYTHON = "editor_toolset.toolsets.python_scripting.PythonScriptingTools.execute_python"


class Lab:
    """A computer with one editor that runs behind the person's Word."""

    def __init__(self, on=False, sse=False, listens=True, **project):
        self.again(on)
        self.project = Project(**project)
        self.engine = Engine(4000, sse)
        self.process = Process(4000, self.project, ports=(self.engine.port,) if listens else ())
        self.runs(self.process)
        editors._links.clear()
        editors.roots = lambda: [os.path.normpath(self.project.root)]

    def runs(self, *rows):
        by = {row.pid: row for row in rows}
        editors.psutil = types.SimpleNamespace(process_iter=lambda _what: iter(rows), Process=by.__getitem__, Error=KeyError, CONN_LISTEN="LISTEN")

    def again(self, on=False, **settings):
        """The hands as in a new process, so also after a stop."""
        self.fake, self.desk = together(on=on, **settings)
        self.window = self.desk.add("Lab - Unreal Editor", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(300, 300, 1200, 700))
        self.desk.at = self.desk.word

    def quiet(self):
        """The person has noticed nothing."""
        return not self.fake.log and self.desk.at == self.desk.word and self.fake.at == (100, 100)


def do(*steps, **more):
    return tools.unreal_do(steps=list(steps), **more)


def test_line():
    print("the line to the engine")
    for sse in (False, True):
        lab = Lab(sse=sse)
        link = lines.Link(lab.engine.port)
        about = link.open()
        check(about["serverInfo"]["name"] == "unreal-mcp" and link.session, f"{'as a stream' if sse else 'as one answer'}: it says hello and gets a session")
        check(link.tool("EditorToolset.EditorAppToolset.IsPIERunning") == (False, []), "a value")
        lab.engine.playing = True
        check(link.tool("SceneCaptureToolset.SceneCaptureToolset.CaptureGameViewport", {})[1] == [("image/png", "iVBORw0KGgo=")], "a picture")
        try:
            link.tool("No.Such")
            check(False, "a refusal is told")
        except lines.Refused as e:
            check("no tool" in str(e), "a refusal is told in the words of the engine")
        lab.engine.sessions.clear()      # the person has started the server again
        check(link.tool("EditorToolset.EditorAppToolset.IsPIERunning")[0] is True, "a new session when the old one is gone")
        lab.engine.close()
        try:
            link.tool("EditorToolset.EditorAppToolset.IsPIERunning", timeout=1)
            check(False, "an editor that has ended is told")
        except lines.Gone as e:
            check(not e.sent, "an editor that has ended: nothing was sent")


def test_which():
    print("which editor, and the way to it")
    lab = Lab()
    out = tools.unreal_look()
    check(out["ok"] and out["connected"] and out["editor"] == {"project": "Lab", "path": os.path.normpath(lab.project.file), "engine": "5.9", "pid": 4000} and out["playing"] is False, f"found by itself ({out})")
    other = Project("Other", server=False)
    more = Process(4001, other)
    lab.runs(lab.process, more, Process(4002, other, "-game"), Process(4003, other, name="UnrealEditor-Cmd.exe"), Process(4004, other, name="notepad.exe"))
    out = tools.unreal_look()
    check(not out["ok"] and [one["project"] for one in out["editors"]] == ["Lab", "Other"], "two editors: the answer names them, without games, commands and other programs")
    check(tools.unreal_look(project="lab")["connected"], "one of them by its name")
    out = tools.unreal_look(project="Other")
    check(out["ok"] and not out["connected"] and out["needs"] == "engine" and "5.4" in out["how"] and "'behind'" in out["how"], f"an older engine: what is possible all the same ({out.get('how')})")
    out = do({"stop": True}, project="Other")
    check(not out["ok"] and out["needs"] == "engine", "and nothing is tried there")
    lab.runs()
    check(tools.unreal_look() == {"ok": False, "error": "No Unreal Editor runs on this computer.", "running": False}, "none runs")
    # The port of another program, or of another editor, is not taken for this one.
    for what, change in (("another editor", dict(pid=5)), ("another program", dict(name="some-mcp"))):
        lab = Lab()
        for key, now in change.items():
            setattr(lab.engine, key, now)
        out = tools.unreal_look()
        check(not out["connected"] and out["needs"] == "server" and editors.SWITCH in out["how"], f"{what} answers on this port: it is not taken for it, and the person is told what to type")
    lab = Lab()
    tools.unreal_look()
    lab.process.create_time = lambda: 5.0      # Windows has given the number of the process to a new editor
    tools.unreal_look()
    check([key for key in editors._links] and (4000, 5.0) in editors._links, "a new process is a new editor")


def test_slow():
    print("an editor that is slow with its first word")
    lab = Lab(remote=True)
    old = editors.HELLO_S, editors._told
    started = []
    try:
        editors.HELLO_S, editors._told = 1.0, lambda *_: started.append(1)
        lab.engine.hello_s = 3
        out = do({"stop": True})
        check(not out["ok"] and out["needs"] == "time" and "Nothing was started" in out["error"] and not started, "it is busy, and its server is not started a second time: that would end the work of whoever is connected")
        check(tools.unreal_look()["needs"] == "time", "the same when Ruyi only looks")
        lab.engine.hello_s = 0
        check(do({"stop": True})["ok"], "later it answers")
    finally:
        editors.HELLO_S, editors._told = old


def test_start_ends():
    print("starting the server over Python has an end")
    old = editors._remote_module, editors.FIND_S, editors.HELLO_S, editors.START_S
    said, waiting = [], threading.Event()

    class Remote:
        nodes = ()

        def __init__(self, config):
            self.remote_nodes = [{"node_id": "n1", "project_root": lab.project.folder}] if Remote.nodes else []

        def start(self):
            waiting.set()

        def stop(self):
            pass

        def open_command_connection(self, node):
            said.append("open")
            time.sleep(1.5)

        def run_command(self, *_, **__):
            said.append("run")
            time.sleep(30)
    try:
        editors._remote_module = lambda one: types.SimpleNamespace(RemoteExecution=Remote, RemoteExecutionConfig=lambda: types.SimpleNamespace(), MODE_EVAL_STATEMENT="e")
        lab = Lab(listens=False, remote=True)
        for nodes, seen in ((False, []), (True, ["open"])):      # stopped while it is looked for, and while the line is made
            Remote.nodes, done = nodes, []
            said.clear()
            waiting.clear()
            lab.again()
            worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"stop": True}])))  # noqa: B023
            worker.start()
            waiting.wait(5)
            time.sleep(0.4)
            began = time.monotonic()
            HANDS.let_go("key")
            worker.join(5)
            check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 1, "the stop key ends it at once")
            time.sleep(1.8)
            check(said == seen, f"and nothing is sent any more ({said})")
        lab.again()
        editors.FIND_S, editors.START_S, Remote.nodes = 0.5, 0.5, True
        said.clear()
        began = time.monotonic()
        out = do({"stop": True})
        check(said == ["open"] and not out["ok"] and time.monotonic() - began < 2.5 and "call again" in out["error"], "an editor that hangs does not hold Ruyi")
        editors.FIND_S, Remote.nodes = 0.3, False
        out = do({"stop": True})
        check(out["needs"] == "server" and "busy for a minute" in out["error"], "an editor that is not found: the answer says why that can be")
        editors.roots = lambda: ["C:\\elsewhere\\Engine"]
        said.clear()
        waiting.clear()
        out = do({"stop": True})
        check(out["needs"] == "server" and not waiting.is_set(), "the file of an engine that is not installed on this computer is not run")
    finally:
        editors._remote_module, editors.FIND_S, editors.HELLO_S, editors.START_S = old


def test_settings():
    print("the settings of a project")
    project = Project(settings="ServerUrlPath=\r\nServerPortNumber = \"8123\" \r\n; Other=1\r\n" + "\n" * 300_000)
    one = editors.Editor(1, 1.0, project.exe, [], project.file)
    began = time.monotonic()
    said = [editors._setting(one, name) for name in ("ServerUrlPath", "ServerPortNumber", "Other", "Nothing")]
    check(said == ["", "8123", "", ""] and time.monotonic() - began < 1, f"an empty one is empty and not the next line, and many empty lines cost nothing {said}")


def test_switched_on():
    print("the server is switched on over Python when the project allows that")
    old = editors._remote_module, editors._free
    try:
        for allowed in (True, False):
            lab = Lab(listens=False, remote=allowed, settings="RemoteExecutionMulticastGroupEndpoint=239.0.0.7:7777\n")
            said, seen = [], []

            class Remote:
                def __init__(self, config):
                    seen.append(config)
                    self.remote_nodes = [{"node_id": "x", "project_root": "C:/elsewhere/"}, {"node_id": "n1", "project_root": lab.project.folder.replace("\\", "/") + "/"}]  # noqa: B023

                def start(self):
                    pass

                def stop(self):
                    said.append("stopped")  # noqa: B023

                def open_command_connection(self, node):
                    said.append(node)  # noqa: B023

                def run_command(self, command, unattended, exec_mode):
                    said.append(command)  # noqa: B023
                    lab.process.listens = (lab.engine.port,)  # noqa: B023
                    return {"success": True}
            editors._remote_module = lambda one: types.SimpleNamespace(RemoteExecution=Remote, RemoteExecutionConfig=lambda: types.SimpleNamespace(multicast_group_endpoint=("239.0.0.1", 6766)), MODE_EVAL_STATEMENT="e")  # noqa: B023
            editors._free = lambda port: port != 8000
            look = tools.unreal_look()
            check(not look["connected"] and not said and ("unreal_do starts it" in look["how"]) is allowed, "to look starts nothing")
            out = do({"wait": 0})
            if allowed:
                check(out["ok"] and tools.unreal_look()["connected"] and said[0] == "n1" and f"{editors.SWITCH} 8001'" in said[1] and said[-1] == "stopped", f"in this project and no other, on a port that is free ({said})")
                check(seen[0].multicast_group_endpoint == ("239.0.0.7", 7777), "where the project listens")
            else:
                check(not out["ok"] and not said and editors.SWITCH in out["error"], "not when the project does not allow it: then the person is told what to do")
    finally:
        editors._remote_module, editors._free = old


def test_play():
    print("a row: play, press, look, stop")
    lab = Lab()
    out = do({"play": "viewport"}, {"press": "w", "seconds": 1}, {"press": ["W", "space"]}, {"action": "/Game/Input/IA_Jump"}, {"console": "stat fps"}, picture="game")
    check(out["ok"] and [row["did"] for row in out["done"]] == ["play", "press", "press", "action", "console"] and out["image"] == "iVBORw0KGgo=" and out["picture"] == "game", f"done, with a picture ({ {k: v for k, v in out.items() if k != 'image'} })")
    pressed = [one["request"] for one in lab.engine.calls("ApplyInput")]
    check(pressed[0]["entries"] == [{"key": {"keyName": "W"}, "value": {"x": 1.0, "y": 0.0, "z": 0.0}}] and pressed[0]["durationSeconds"] == 1 and pressed[0]["world"]["refPath"] == WORLD, "the key goes into the input of the game that plays")
    check([one["key"]["keyName"] for one in pressed[1]["entries"]] == ["W", "SpaceBar"] and pressed[2]["entries"][0]["action"]["refPath"] == "/Game/Input/IA_Jump.IA_Jump", "several keys, and an action by its short name")
    check(lab.engine.calls("StartPIE")[0]["options"]["playMode"] == "PlayMode_InViewPort", "it plays in the viewport: no window comes up")
    check(lab.quiet(), "the person has noticed nothing")
    check(do({"play": "window"})["done"] == [{"step": 0, "did": "play", "already": True}], "it plays already")
    out = do({"stop": True}, {"stop": True}, {"press": "W"})
    check(out["done"] == [{"step": 0, "did": "stop"}, {"step": 1, "did": "stop", "already": True}] and out["stopped"]["why"] == "not_playing" and out["stopped"]["acted"] is False, "after the end no key is sent")
    lab.engine.asked.clear()
    lab.engine.playing = True
    lab.engine.keys["Mouse2D"] = ["/Game/Input/IA_Look.IA_Look"]
    do({"press": "Mouse2D", "x": 30, "y": -2})
    check(lab.engine.calls("ApplyInput")[-1]["request"]["entries"][0]["value"] == {"x": 30.0, "y": -2.0, "z": 0.0}, "an axis with its values")
    do({"press": "Mouse2D", "x": 0})
    check(lab.engine.calls("ApplyInput")[-1]["request"]["entries"][0]["value"] == {"x": 0.0, "y": 0.0, "z": 0.0}, "also the middle of a stick: nothing is made of it that nobody has said")


def test_kept():
    print("what was done stays in the answer, whatever happens after it")
    lab = Lab()
    call = mcp._tool_manager.get_tool("unreal_do").fn
    lab.engine.playing = True
    camera, seen = "SceneCaptureToolset.SceneCaptureToolset.CaptureGameViewport", threading.Event()
    good = lab.engine.tools[camera]
    lab.engine.tools[camera] = lambda a: (seen.set(), time.sleep(3), good(a))[2]
    done = []
    worker = threading.Thread(target=lambda: done.append(call(steps=[{"press": "W"}], picture="game")))
    worker.start()
    seen.wait(5)
    HANDS.let_go("key")
    worker.join(4)
    check(done[0].get("stopped_by_person") and [row["did"] for row in done[0]["done"]] == ["press"] and "after the steps" in done[0]["note"], "stopped at the picture")
    lab.again()
    for what, wrong in (("an answer of another shape", lambda a: ["?"]), ("no picture", lambda a: 1 / 0)):
        lab.engine.tools[camera] = wrong
        out = do({"press": "W"}, picture="game")
        check(out["ok"] and len(out["done"]) == 1 and "no_picture" in out, f"{what} ({out.get('no_picture')})")
    from sharing_fakes import choose
    from ai_computer_control.utils.hands import NotYours
    old = SHARE.shows

    def refuses(_handle):
        raise NotYours({"held_back": "not_lent", "error": "that is the screen of the person"})
    SHARE.shows = refuses
    try:
        out = call(steps=[{"press": "W"}], picture="game")
        check(out["ok"] and len(out["done"]) == 1 and out["no_picture"] == "that is the screen of the person", "only the picture is not to be had")
    finally:
        SHARE.shows = old
        choose(sharing=False)
    lab.engine.tools["InputToolset.InputToolset.ApplyInput"] = lambda a: ["?"]
    out = do({"console": "a"}, {"press": "W"}, {"stop": True})
    check(out["stopped"]["why"] == "unexpected" and out["stopped"]["acted"] and len(out["done"]) == 1 and out["left"] == ["2: stop"], f"an answer to a step that nobody has foreseen ({out['error']})")


def test_time():
    print("a row has an end")
    lab = Lab()
    lab.engine.playing = True
    old, tools.ROW_S = tools.ROW_S, 3.0
    try:
        out = do({"wait": 1}, {"press": "W", "seconds": 5}, {"stop": True})
        check(out["stopped"]["why"] == "time" and not out["stopped"]["acted"] and out["left"] == ["1: press W", "2: stop"] and not lab.engine.calls("ApplyInput"), f"a step for which there is no time is not begun, and stands in what is left ({out['left']})")
        out = do({"wait": 30})
        check(out["stopped"]["why"] == "time" and not out["done"], "nor is a wait cut short and called done")
        tools.ROW_S, lab.engine.tools[PYTHON] = 1.5, lambda a: time.sleep(4)
        began = time.monotonic()
        out = do({"python": "long"})
        check(out["stopped"]["why"] == "gone" and out["stopped"]["acted"] and time.monotonic() - began < 3.5, "an answer that does not come is not waited for longer than the row may take")
    finally:
        tools.ROW_S = old


def test_short():
    print("a row ends where a step does not do what it should")
    lab = Lab()
    lab.engine.playing = True
    out = do({"press": "W"}, {"press": "J"}, {"python": "secret"}, {"stop": True})
    check(not out["ok"] and out["stopped"]["why"] == "nobody_listens" and out["stopped"]["acted"] and out["left"] == ["2: python secret", "3: stop"] and len(out["done"]) == 1 and "not to be sent again" in out["error"], f"nobody listens to J ({out['error'][:80]})")
    check(lab.engine.playing and not lab.engine.calls("StopPIE"), "what comes after it is not done")
    lab.engine.python = {"broken": lambda: 1 / 0, "never": False, "score": lambda: next(scores), "text": "'a' is no JSON"}
    scores = iter([0, None, "False", 3])
    out = do({"python": "broken"})
    check(out["stopped"]["why"] == "refused" and "division" in out["error"], "the engine's own words when a script fails")
    out = do({"wait": "score", "seconds": 5}, {"expect": "never"})
    check(out["done"] == [{"step": 0, "did": "wait", "result": 3}] and out["stopped"]["why"] == "not_so" and out["stopped"]["result"] is False, "waited until it was true; what is expected and not so ends the row")
    out = do({"wait": "never", "seconds": 0.3})
    check(out["stopped"]["why"] == "not_yet", "waited in vain")
    check(do({"python": "text"})["done"][0]["result"] == "'a' is no JSON", "a result that is a text")
    lab.engine.python = {"long": "x" * 9000}
    check(len(do({"python": "long"})["done"][0]["result"]) < 1700, "a long result is cut, and says how long it was")
    out = do({"tool": "No.Such"})
    check(out["stopped"]["why"] == "refused" and "no tool No.Such" in out["error"], "a tool that the engine does not have")
    for name in ("WidgetExecutor.WidgetExecutorSubsystem.Hover", "SlateInspectorToolset.SlateInspectorToolset.MouseMove", "WidgetExecutor.WidgetExecutorSubsystem.ActivateWindow", "WidgetExecutor.WidgetExecutorSubsystem.KeyDown"):
        lab.engine.asked.clear()
        out = do({"tool": name})
        check(out["stopped"]["why"] == "disturbs" and not out["stopped"]["acted"] and not lab.engine.asked, f"{name.rpartition('.')[2]} would move the person's pointer, take the front or leave a key down: it is not sent")
    out = do({"tool": "EditorToolset.EditorAppToolset.StartPIE", "args": {"options": {"playMode": "PlayMode_InNewProcess"}}})
    check(out["stopped"]["why"] == "disturbs" and not lab.engine.calls("StartPIE"), "nor a game in a process of its own, which comes to the front")


def test_wrong():
    print("what is wrong is said before anything is done")
    lab = Lab()
    for steps in ([], [{}] * 2, "play", [{"play": "desktop"}], [{"stop": False}], [{"press": ""}], [{"press": [1]}], [{"press": "W", "stop": True}], [{"press": "W", "hold": 1}], [{"type": "Name"}], [{"tool": "StartPIE"}],
                  [{"tool": "A.B", "args": "x"}], [{"wait": -1}], [{"wait": True}], [{"press": "W", "seconds": "1"}], [{"click": "x", "nth": -1}], [{"play": "viewport", "at": [1, 2]}], [{"play": "viewport", "at": ["a", 0, 0]}], [{"press": "W", "seconds": 31}], [{"wait": 61}], [{"wait": "x", "seconds": 61}], [{"type": "a", "text": "b", "enter": "yes"}], [{"wait": 1}] * 21, [{"stop": True}, {"jump": 1}]):
        out = tools.unreal_do(steps=steps)
        check(out["ok"] is False and "Nothing was done" in out["error"] and not lab.engine.asked, f"{str(steps)[:60]}: {out['error'][:90]}")
    check("Nothing was done" in tools.unreal_do(steps=[{"stop": True}], picture="all")["error"] and not tools.unreal_look(picture="all")["ok"], "and a picture that does not exist")


def test_menu():
    print("the menu of the game")
    lab = Lab()
    lab.engine.menu = [("SButton", "StartButton", "Start game"), ("SButton", "Quit", "Quit"), ("SButton", "QuitNow", "Quit now"), ("SEditableTextBox", "NameBox", "")]
    lab.engine.playing = True
    out = do({"click": "start GAME"}, {"type": "NameBox", "text": "Ann", "enter": True}, {"type": "NameBox", "text": ""}, {"click": "quit"})
    check(out["ok"] and lab.engine.hands == [("click", "q_StartButton", None), ("key", "q_NameBox", "Ctrl+A"), ("type", "q_NameBox", "Ann"), ("key", "q_NameBox", "Ctrl+A"), ("key", "q_NameBox", "BackSpace"), ("click", "q_Quit", None)],
          f"by name or text, whole words first; what stood in a field is replaced ({lab.engine.hands})")
    end = time.monotonic() + 2
    while not lab.engine.calls("StopService") and time.monotonic() < end:
        time.sleep(0.01)
    check(len(lab.engine.calls("StartService")) == len(lab.engine.calls("StopService")) == 1, "the copy of the interface is begun once, waited for, and ended with the row")
    lab.engine.mirror = 0      # the person, or another program, uses it
    lab.engine.asked.clear()
    do({"click": "quit"})
    time.sleep(0.1)
    check(not lab.engine.calls("StartService") and not lab.engine.calls("StopService"), "one that was there before stays")
    lab.engine.mirror = None
    lab.engine.hands.clear()
    out = do({"click": "qui"})
    check(out["stopped"]["why"] == "several" and len(out["stopped"]["controls"]) == 2 and not out["stopped"]["acted"] and not lab.engine.hands, f"several fit: the answer names them ({out['stopped']['controls']})")
    check(do({"click": "qui", "nth": 1})["ok"] and lab.engine.hands == [("click", "q_QuitNow", None)], "and the second one can be chosen")
    out = do({"click": "Options"})
    check(out["stopped"]["why"] == "not_found" and 'button "Start game" (StartButton)' in out["stopped"]["controls"], f"none fits: the answer says what is there ({out['stopped']['controls'][:1]})")
    lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.Click"] = lambda a: {"result": "Refused", "errorMessage": "another widget lies over it"}
    out = do({"click": "Quit"})
    check(out["stopped"]["why"] == "not_taken" and "lies over it" in out["error"] and not out["stopped"]["acted"], "a control that takes no click: the engine has sent nothing")
    lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.Click"] = lambda a: {"result": "Unhandled"}
    check(do({"click": "Quit"})["stopped"]["acted"], "one that was sent and that nobody took may have done something")
    lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.Type"] = lambda a: {"result": "Refused"}
    check(do({"type": "NameBox", "text": "x"})["stopped"]["acted"], "the text was refused, but what stood there was marked already")
    lab.engine.hands.clear()
    do({"type": "NameBox", "text": "", "enter": True})
    check([one[2] for one in lab.engine.hands] == ["Ctrl+A", "BackSpace", "Enter"], "an empty field, and Enter")
    press = lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.PressKey"]
    old, tools.ROW_S = tools.ROW_S, 3.0

    def busy_after(args):
        if args["request"]["key"] == "BackSpace":
            raise ValueError("Not run: the editor is busy")
        return press(args)
    lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.PressKey"] = busy_after
    out = do({"type": "NameBox", "text": ""})
    check(out["stopped"]["why"] == "busy" and out["stopped"]["acted"], "busy in the middle of a step: something of it is done")
    lab.engine.tools["WidgetExecutor.WidgetExecutorSubsystem.PressKey"], tools.ROW_S = press, old
    check(tools.unreal_look(menu=True)["menu"][0] == 'button "Start game" (StartButton)', "the whole menu to read")
    lab.engine.tools["WidgetFinder.WidgetFinderSubsystem.GetServiceStatus"] = lambda a: {"bRunning": True, "widgetCount": 0}      # so it is while the window is minimized
    out = do({"click": "Quit"})
    check(out["stopped"]["why"] == "no_interface" and "may stay behind" in out["error"], "a minimized editor shows no controls: the person is told what helps")
    lab.engine.tools["WidgetFinder.WidgetFinderSubsystem.GetServiceStatus"] = lambda a: {"bRunning": False, "widgetCount": 0}
    lab.engine.asked.clear()
    seen, done = threading.Event(), []
    begins = lab.engine.tools["WidgetFinder.WidgetFinderSubsystem.StartService"]
    lab.engine.tools["WidgetFinder.WidgetFinderSubsystem.StartService"] = lambda a: (begins(a), seen.set())[0]
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"click": "Quit"}])))
    worker.start()
    seen.wait(5)
    HANDS.let_go("key")
    worker.join(4)
    end = time.monotonic() + 2
    while not lab.engine.calls("StopService") and time.monotonic() < end:
        time.sleep(0.01)
    check(done[0].get("stopped_by_person") and len(lab.engine.calls("StopService")) == 1, "stopped while the copy fills: it is ended all the same")
    lab.again()
    check(lab.quiet(), "the person has noticed nothing")


def test_mouse_setting():
    print("a game that takes the mouse when it begins")
    lab = Lab()
    now = {"on": True, "during": None}
    lab.engine.python = {"_control', False)": lambda: now.update(on=False), "_control', True)": lambda: now.update(on=True), "get_editor_property('game_gets_mouse_control')": lambda: now["on"]}
    start = lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"]
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = lambda a: (now.update(during=now["on"]), start(a))[1]
    check(do({"play": "viewport"})["ok"] and now == {"on": True, "during": False}, "the setting is off while it starts, and as before afterwards")
    now["on"], lab.engine.playing = True, True
    lab.engine.tools["EditorToolset.EditorAppToolset.IsPIERunning"] = lambda a: False
    check(not do({"play": "viewport"})["ok"] and now["on"], "also when it does not start")
    # The editor is busy right after the start, or the person stops Ruyi just then: the setting comes back, and the answer to the start is what it was.
    lab.engine.tools["EditorToolset.EditorAppToolset.IsPIERunning"], lab.engine.playing = lambda a: lab.engine.playing, False
    begins = lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"]
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = lambda a: (begins(a), setattr(lab.engine, "slow", 2))[0]
    out = do({"play": "viewport"})
    check(out["ok"] and now["on"] and "mouse_setting" not in out, "the editor was busy when the setting had to come back: it was asked again")
    lab.engine.playing, seen, done = False, threading.Event(), []
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = lambda a: (seen.set(), time.sleep(1), begins(a))[2]
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"play": "viewport"}])))
    worker.start()
    seen.wait(5)
    HANDS.let_go("key")
    worker.join(4)
    end = time.monotonic() + 4
    while not now["on"] and time.monotonic() < end:
        time.sleep(0.01)
    check(done[0].get("stopped_by_person") and "goes on trying" in done[0].get("mouse_setting", "") and now["on"], "stopped during the start: it comes back behind the answer, and the answer says so")
    lab.again()
    # Stopped while the setting comes back, and allowed again before that is over: the next step belongs to the row that was stopped.
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"], lab.engine.playing = begins, False
    lab.engine.asked.clear()
    seen.clear()
    done.clear()
    back = lab.engine.python["_control', True)"]
    lab.engine.python["_control', True)"] = lambda: (seen.set(), time.sleep(1.5), back())[2]
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"play": "viewport"}, {"python": "spawn"}])))
    worker.start()
    seen.wait(5)
    began = time.monotonic()
    HANDS.let_go("key")
    HANDS._stopped = None
    worker.join(5)
    check(done[0].get("stopped_by_person") and time.monotonic() - began < 1 and not [one for one in lab.engine.calls("execute_python") if one["script"]["content"] == "spawn"] and [row["did"] for row in done[0]["done"]] == ["play"], f"stopped while it comes back: at once, and nothing more is sent ({done[0].get('left')})")
    end = time.monotonic() + 4
    while not now["on"] and time.monotonic() < end:
        time.sleep(0.01)
    check(now["on"], "and it is back all the same")
    lab.engine.python["_control', True)"] = lambda: "Nobody" and 1 / 0
    lab.again()
    lab.engine.playing = False
    out = do({"play": "viewport"})
    check(out["ok"] and "goes on trying" not in out["mouse_setting"] and "after the next start" in out["mouse_setting"], "an editor that refuses it: the answer says what is so, and no more")
    lab.engine.python["_control', True)"] = back
    now.update(on=False)
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = begins
    lab.engine.tools["EditorToolset.EditorAppToolset.IsPIERunning"], lab.engine.playing = lambda a: lab.engine.playing, False
    lab.engine.asked.clear()
    check(do({"play": "viewport"})["ok"] and len(lab.engine.calls("execute_python")) == 1, "off as shipped: it is only asked")


def test_front():
    print("a game in a window of its own")
    lab = Lab()
    start = lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"]

    def comes(args):
        game = lab.desk.add("Lab Preview [NetMode: Standalone 0]", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(0, 0, 1280, 720))
        lab.desk.at = game
        return start(args)
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = comes
    out = do({"play": "window"})
    check(out["ok"] and lab.desk.at == lab.desk.word and out["done"][0].get("front_given_back") is True, "it came to the front, and the person has it back")
    check(tools._window(editors.running()[0]) == lab.window, "the editor is the editor and not the window of the game")
    lab.engine.playing = False

    def fetched(args):
        comes(args)
        lab.desk.types()
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = fetched
    out = do({"play": "window"})
    check(out["ok"] and lab.desk.at != lab.desk.word and "front_given_back" not in out["done"][0], "the person was at work when it came: it stays as it is")


def test_busy():
    print("an editor that is busy, or gone")
    lab = Lab()
    tools.unreal_look()
    lab.engine.slow = 2
    began = time.monotonic()
    check(do({"play": "viewport"})["ok"] and time.monotonic() - began > 1.8, "it loads or compiles: asked again until it answers")
    old, tools.ROW_S = tools.ROW_S, 1.5
    try:
        lab.engine.slow = 99
        out = do({"stop": True})
        check(out["stopped"]["why"] == "busy" and not out["stopped"]["acted"], "but not for ever, and nothing was done")
    finally:
        tools.ROW_S, lab.engine.slow = old, 0
    lab.engine.tools[PYTHON] = lambda a: time.sleep(3)
    old, tools._python.__defaults__ = tools._python.__defaults__, (None, 0.5)
    try:
        out = do({"python": "crash"})
        check(out["stopped"]["why"] == "gone" and out["stopped"]["acted"], "no answer: it may have been done")
    finally:
        tools._python.__defaults__ = old


def test_stop_key():
    print("the stop key while the editor works")
    lab = Lab()
    lab.engine.playing = True
    seen = threading.Event()
    lab.engine.tools[PYTHON] = lambda a: (seen.set(), time.sleep(5))[1]
    done = []
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"press": "W"}, {"python": "long"}, {"stop": True}])))
    worker.start()
    seen.wait(5)
    began = time.monotonic()
    HANDS.let_go("key")
    worker.join(4)
    out = done[0] if done else {}
    check(out.get("stopped_by_person") and time.monotonic() - began < 1, "it ends at once and does not wait for the engine")
    check([row["did"] for row in out.get("done", [])] == ["press"] and out.get("left") == ["1: python long", "2: stop"] and "step 1 had begun" in out.get("note", ""), f"the answer says how far it came ({out.get('left')}, {out.get('note')})")
    end = time.monotonic() + 3
    while not lab.engine.given_up and time.monotonic() < end:
        time.sleep(0.01)
    check(len(lab.engine.given_up) == 1, "the engine is told that nobody waits any more")
    lab.engine.asked.clear()
    out = mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"stop": True}])
    check(out.get("stopped_by_person") and not lab.engine.asked, "after it nothing is sent")
    lab.again()      # and a stop that the workbench writes into its file, because the person has said it
    seen.clear()
    done.clear()
    worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"python": "long"}, {"stop": True}])))
    worker.start()
    seen.wait(5)
    began = time.monotonic()
    path = os.path.join(HANDS._home, "hands-stopped.json")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
    os.replace(path + ".tmp", path)
    worker.join(4)
    check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 1 and not lab.engine.calls("StopPIE"), "a spoken stop reaches a row that sends no key and no click")
    for what in ("with the stop key switched off", "stopped and allowed again in the middle"):
        off = "off" in what
        lab.again(**({"stop_key": "off"} if off else {}))
        seen.clear()
        done.clear()
        worker = threading.Thread(target=lambda: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"python": "long"}, {"stop": True}])))
        worker.start()
        seen.wait(5)
        began = time.monotonic()
        check(bool(HANDS._watcher) is not off, f"{what}: {'no thread listens' if off else 'a thread listens'}")
        path = os.path.join(HANDS._home, "hands-stopped.json")
        with open(path + ".tmp", "w", encoding="utf-8") as f:
            json.dump({"why": "person", "said": True, "key": "", "at": time.time(), "kept": True}, f)
        os.replace(path + ".tmp", path)
        if not off:
            time.sleep(0.25)
            os.remove(path)
        worker.join(4)
        check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 1 and not lab.engine.calls("StopPIE"), "the row ends all the same")
    # The editor's server was started again, and the stop comes while the line is made anew: the question does not go out after the answer.
    lab.again()
    link = lines.Link(lab.engine.port)
    link.open()
    lab.engine.sessions.clear()
    lab.engine.asked.clear()
    lab.engine.hello_s = 0.6
    number = link.number()
    threading.Timer(0.2, lambda: link.give_up(number)).start()
    try:
        link.tool("EditorToolset.EditorAppToolset.StopPIE", number=number)
        check(False, "a question that was given up is not sent")
    except lines.Gone:
        check(not lab.engine.asked, "a question that was given up is not sent")


def test_whose():
    print("when windows have to be handed over first")
    lab = Lab(on=True)
    tool = mcp._tool_manager.get_tool("unreal_do").fn
    lab.desk.goes(lab.window).goes(lab.desk.word).types(ago=5)
    out = tool(steps=[{"play": "viewport"}])
    check(out.get("held_back") == "window" and out["window"]["handle"] == lab.window and not lab.engine.calls("StartPIE"), f"the person's editor is asked for ({out.get('held_back')})")
    check(mcp._tool_manager.get_tool("unreal_look").fn()["ok"], "to look at its state is free")
    give(windows=[window(lab.desk, lab.window)])
    lab.desk.types()
    check(tool(steps=[{"play": "viewport"}, {"press": "W"}])["ok"], "handed over, it works also while the person types elsewhere")
    press = lab.engine.tools["InputToolset.InputToolset.ApplyInput"]

    def meanwhile(args):
        time.sleep(0.2)      # as close to an input of Ruyi's it would count as that
        lab.desk.goes(lab.window)
        return press(args)
    lab.engine.tools["InputToolset.InputToolset.ApplyInput"] = meanwhile
    lab.engine.asked.clear()
    out = tool(steps=[{"press": "W"}, {"press": "W"}, {"stop": True}])
    check(not out["ok"] and [row["did"] for row in out["done"]] == ["press"] and out["left"] == ["1: press W", "2: stop"] and len(lab.engine.calls("ApplyInput")) == 1, f"the person goes into the editor in the middle of a row: it ends there ({out.get('held_back')})")
    lab = Lab(on=True, )
    SHARE.presenting = True
    from sharing_fakes import choose
    choose(sharing=True, presenting=True)
    out = tool(steps=[{"play": "viewport"}])
    check(out.get("held_back") == "presenting" and not lab.engine.calls("StartPIE"), "nothing begins to play while the person presents")


def test_log():
    print("the log")
    lab = Lab()
    lab.project.says("LogTemp: Display: hello", *["LogNet: Warning: again and again"] * 5, "LogBlueprint: Error: Accessed None", "LogOutputDevice: Error: [Callstack] 0x1")
    out = tools.unreal_look(log=": (Error|Warning)")
    check(len(out["log"]) == 2 and out["log"][0].endswith("again and again (×5)") and "Accessed None" in out["log"][1], f"what comes again and again stands there once ({out['log']})")
    check(tools.unreal_look(log="hello (")["log"] == [] and len(tools.unreal_look(log="HELLO")["log"]) == 1, "words, too")
    lab.engine.python = {"go": lambda: lab.project.says("LogTemp: Error: broken now", "LogModelContextProtocol: Error: mine")}
    out = do({"python": "go"})
    check(len(out["errors"]) == 1 and "broken now" in out["errors"][0], "after a row: what has gone wrong during it, and nothing older")
    lab.engine.tools["SceneCaptureToolset.SceneCaptureToolset.ListWorlds"] = lambda a: 1 / 0
    out = tools.unreal_look(log="broken now")
    check(not out["ok"] and len(out["log"]) == 1, "the editor does not answer, and the log is told all the same")
    # Logs of other days and of a second editor lie beside it.
    stale, other = lab.project.log.replace(".log", "_2.log"), lab.project.log.replace(".log", "_3.log")
    begun = time.strftime("Log file open, %m/%d/%y %H:%M:%S\n", time.localtime(lab.process.create_time() + 3))
    lab.project.write(stale, time.strftime("Log file open, %m/%d/%y %H:%M:%S\n", time.localtime(lab.process.create_time())) + "[1][  1]LogTemp: of last week\n")
    os.utime(stale, (100, 100))
    lab.project.write(other, "Log file open, 12/31/26 23:46:44\n[1][  1]LogTemp: of another editor\n")
    lab.project.write(lab.project.log, begun + "[1][  1]LogTemp: mine\n")
    made, tools.os.path.getctime = os.path.getctime, lambda path: lab.process.create_time() if path == other else made(path)      # Windows gives a file that is made again the time of the old one
    try:
        check(tools.Log(editors.running()[0]).path == lab.project.log, "the log that was begun with this editor")
    finally:
        tools.os.path.getctime = made
    os.remove(stale)
    os.remove(other)
    os.remove(lab.project.log)
    check(tools.unreal_look(log="x")["log"] == [] and do({"stop": True})["ok"], "no log: everything else works")
    lab = Lab()
    lab.project.write(os.path.join(lab.project.folder, "Saved", "Logs", "Mine.log"), "[1][  1]LogTemp: found\n")
    lab.process._args.append("-log=Mine.log")
    check(len(tools.unreal_look(log="found")["log"]) == 1, "a log with a name of its own")


def test_tools_of_the_engine():
    print("the engine's own tools")
    lab = Lab()
    schema = {"type": "object", "properties": {"command": {"type": "string"}, "times": {"type": "array", "items": {"type": "object", "properties": {"mode": {"enum": ["a", "b"]}}}}}, "required": ["command"]}
    lab.engine.tools["list_toolsets"] = lambda a: {"content": [{"type": "text", "text": "- Engine.ConsoleSubsystem: Console operations\n  and variables\n- Other.Set: Something else\n"}]}
    lab.engine.tools["describe_toolsets"] = lambda a: {"content": [], "structuredContent": {"toolsets": {name: {"name": name, "tools": [{"name": f"{name}.RunConsoleCommand", "description": "Runs a command"}, {"name": f"{name}.SearchCVars", "description": "variables"}]} for name in a["toolset_names"]}}}
    lab.engine.tools["describe_tools"] = lambda a: {"content": [], "structuredContent": {"tools": {name: {"name": name, "description": "Runs a\n command", "inputSchema": schema} for name in a["tool_names"]}}}
    out = tools.unreal_look(find="console command")
    check([one["tool"] for one in out["tools"]] == ["Engine.ConsoleSubsystem.RunConsoleCommand", "Engine.ConsoleSubsystem.SearchCVars"] and out["tools"][0]["args"] == {"command": "string", "times?": [{"mode?": "a|b"}]}, f"the best first, and what they take in a few words ({out['tools'][0]})")
    check(len(lab.engine.asked) <= 4, "three questions, however many toolsets fit: a small editor answers three times a second")
    check(tools.unreal_look(find="nothing like it")["tools"] == [], "none fits")
    lab.engine.tools["Engine.ConsoleSubsystem.RunConsoleCommand"] = lambda a: {"content": [{"type": "text", "text": "fine"}, {"type": "image", "data": "x"}]}
    check(do({"tool": "Engine.ConsoleSubsystem.RunConsoleCommand", "args": {"command": "x"}})["done"] == [{"step": 0, "did": "tool", "result": "fine", "pictures_left_out": 1}], "called by its full name")


def test_pictures():
    print("pictures")
    lab = Lab()
    from PIL import Image
    data = io.BytesIO()
    Image.new("RGB", (400, 200), "red").save(data, "PNG")
    lab.engine.view = base64.b64encode(data.getvalue()).decode()
    out = tools.unreal_look(picture="level", max_width=100)
    check((out["width"], out["height"], out["picture"]) == (100, 50, "level"), "no wider than asked for, also the viewport of the editor")
    out = tools.unreal_look(picture="level")
    check((out["width"], out["format"]) == (400, "png") and out["image"] == lab.engine.view, "one that is small enough stays as it is")
    check(tools.unreal_look(picture="game")["no_picture"] == "no game plays", "none of a game that does not play")


def test_registered():
    print("nobody without Unreal reads about it")
    names = lambda: {one.name for one in mcp._tool_manager.list_tools()}  # noqa: E731
    both, old, environ = {"unreal_look", "unreal_do"}, editors.installed, dict(os.environ)

    def again():
        for name in both:
            try:
                mcp._tool_manager.remove_tool(name)
            except Exception:  # noqa: BLE001
                pass
        for name in ("ai_computer_control.unreal.tools",):
            sys.modules.pop(name, None)
    try:
        for there, sets, hidden, want in ((False, "", "", set()), (True, "", "", both), (True, "filesystem", "", set()), (True, "filesystem,unreal", "", both), (True, "", "unreal_do", {"unreal_look"})):
            again()
            editors.installed = lambda: there  # noqa: B023
            os.environ.update(ACC_TOOLSETS=sets, ACC_HIDE_TOOLS=hidden)
            server._add_unreal()
            check(names() & both == want, f"Unreal {'is' if there else 'is not'} on this computer, ACC_TOOLSETS={sets!r}, ACC_HIDE_TOOLS={hidden!r}: {sorted(want) or 'no tool'}")
    finally:
        editors.installed = old
        os.environ.clear()
        os.environ.update(environ)
    import inspect
    source = inspect.getsource(server.main)
    check("_add_unreal()" in source and "_add_unreal" not in inspect.getsource(server._load_tool_modules), "asked when the server starts, not when it is imported: the list of the tools for everybody is the same everywhere")
    for name in both:
        text = getattr(sys.modules["ai_computer_control.unreal.tools"], name).__doc__
        check("何时用" in text and len(text) < 2600, f"{name}: when to use it, in {len(text)} characters")


if __name__ == "__main__":
    front.WINDOWS and run(test_line, test_which, test_slow, test_start_ends, test_settings, test_switched_on, test_play, test_kept, test_time, test_short, test_wrong, test_menu, test_mouse_setting, test_front, test_busy, test_stop_key, test_whose, test_log, test_tools_of_the_engine, test_pictures, test_registered)
