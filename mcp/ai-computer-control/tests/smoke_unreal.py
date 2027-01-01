"""The two tools for the Unreal Editor (unreal/), against an invented editor (unreal_fakes.py). No Unreal is needed. No window, pointer or key of anybody is touched.

Run: python -X utf8 tests/smoke_unreal.py [test_…]
"""

import ast
import asyncio
import base64
import errno
import inspect
import io
import itertools
import json
import os
import socket
import sys
import threading
import time
import types

from stop_key_fakes import HANDS, check, run
from sharing_fakes import SHARE, give, together, window
from unreal_fakes import WORLD, Engine, Process, Project, Umg
from ai_computer_control import server
from ai_computer_control.server import mcp
from ai_computer_control.tools import application
from ai_computer_control.unreal import editors, link as lines, tools
from ai_computer_control.utils import front, quiet
from ai_computer_control.utils.hands import Stopped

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
        self.lowered = []
        quiet.WINDOWS = types.SimpleNamespace(lower=self.lowered.append, lock=lambda _on: True)      # never the windows of this computer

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


def test_open():
    print("an editor that is not open yet")
    lab, started = Lab(), []
    lab.runs()
    lab.desk.rows.pop(lab.window)

    def begins(args, cwd, main="", ready=True, shows=True):
        started.append((args, cwd, main))
        SHARE.started(4000)
        if shows and not any(row["pid"] == 4000 for row in lab.desk.rows.values()):
            lab.desk.add("Lab - Unreal Editor", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(300, 300, 1200, 700))
        lab.process._args, lab.process.listens = args, (lab.engine.port,) if ready else ()
        lab.runs(lab.process)
        return lab.process, None
    old, quiet.start = quiet.start, begins
    alive, tools.psutil = tools.psutil, types.SimpleNamespace(pid_exists=lambda pid: pid == 4000)
    try:
        check("open" in tools.unreal_look()["error"], "none runs: the answer says how to start one")
        out = do({"open": lab.project.file}, {"play": "viewport"})
        args, cwd, main = started[0]
        check(lab.project.name == main, "the one who keeps it behind knows how its main window is called")
        check(out["ok"] and [row["did"] for row in out["done"]] == ["open", "play"] and out["done"][0]["pid"] == 4000, f"it is started, and the row goes on as soon as it answers ({out})")
        check(args[0].endswith("UnrealEditor.exe") and args[1] == os.path.normpath(lab.project.file) and "-ModelContextProtocolStartServer" in args and any(one.startswith("-ModelContextProtocolPort=") for one in args),
              "with its server on, by its command line: nothing is written to its settings")
        check(lab.quiet(), "and nobody has noticed anything")
        out = do({"open": lab.project.file}, {"stop": True})
        check(out["ok"] and out["done"][0]["already"] and len(started) == 1, "open already: it is not started again")
        out = do({"open": os.path.dirname(lab.project.file)}, {"stop": True})
        check(out["ok"] and len(started) == 1, "the folder of the project will do")
        out = do({"open": "\\\\?\\" + os.path.normpath(lab.project.file)}, {"stop": True})
        check(out.get("ok") and len(started) == 1, f"another way to the same file: no second editor for a project that is open ({out.get('error')})")
        lab.again(on=True)
        lab.engine.asked.clear()
        out = stopped({"open": lab.project.file})
        check(out.get("held_back") == "window" and not lab.engine.asked, f"one that runs is the person's, also for this step ({out})")
        lab.again()
        lab.process.listens = ()
        editors._links.clear()
        out = do({"open": lab.project.file}, {"stop": True})
        check(not out["ok"] and out["needs"] == "server" and "StartServer" in out["error"], f"one that runs without its server: what helps, and not to wait ({out.get('needs')}, {out['error'][:80]})")
        lab.process.listens = (lab.engine.port,)
        # It takes longer than a call may last.
        row, tools.ROW_S = tools.ROW_S, 0.3
        lab.runs()
        quiet.start = lambda args, cwd, main: begins(args, cwd, main, False)
        editors._links.clear()
        question = lab.desk.add("Restore packages", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(0, 0, 300, 200))
        out = do({"open": lab.project.file}, {"play": "viewport"}, {"stop": True})
        tools.ROW_S = row
        check(out["done"] == [{"step": 0, "did": "open", "pid": 4000}], "the start is done")
        check(not out["ok"] and out["needs"] == "time" and out["left"] == ["1: play viewport", "2: stop"] and "Do not open it again" in out["error"], f"it still loads: what is left, and not to open it again ({out})")
        check(out["its_windows"] == ["Restore packages"] and question, "the title of a question that waits for the person")
        check(tools.unreal_look()["its_windows"] == ["Restore packages"], "unreal_look tells it as well")
        out = application.launch_application(lab.project.file)
        check("unreal_do opens a project" in out["error"] and "Nothing was started" in out["error"] and len(started) == 2, "launch_application leaves a project to unreal_do")
        # Nobody knows whether Windows has started it.
        lab.runs()
        quiet.start = lambda *_: raises(quiet.MayStart("Windows has not answered for 30 s"))
        out = do({"open": lab.project.file}, {"stop": True})
        check(out["needs"] == "time" and "Do not open it again" in out["error"] and "Nothing was started" not in out["error"] and out["left"] == ["1: stop"], f"then it is not said that nothing was started, or there would be two ({out['error']})")
        # Its server answers before it has a window.
        lab.again(on=True)
        for handle in [one for one, row in lab.desk.rows.items() if row["pid"] == 4000]:
            lab.desk.rows.pop(handle)
        lab.runs()
        editors._links.clear()
        quiet.start = lambda args, cwd, main: begins(args, cwd, main, True, False)
        threading.Timer(0.8, lambda: lab.desk.add("Lab - Unreal Editor", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(0, 0, 900, 600))).start()
        lab.engine.playing = False
        out = do({"open": lab.project.file}, {"play": "viewport"})
        check(out["ok"] and [row["did"] for row in out["done"]] == ["open", "play"], f"it is waited for, or the next step would take it for the person's ({out.get('error')})")
        quiet.start = begins
        lab.again()
        # The answer comes at the very end of the time.
        row, tools.ROW_S = tools.ROW_S, 0.0
        lab.runs()
        editors._links.clear()
        out = do({"open": lab.project.file}, {"wait": 1})
        tools.ROW_S = row
        check(out["done"] == [{"step": 0, "did": "open", "pid": 4000}] and out["left"] == ["1: wait 1"], f"no time is left for more: the start is done all the same ({out['left']})")
        # The person stops it while it loads.
        lab.runs()
        quiet.start = lambda args, cwd, main: begins(args, cwd, main, False)
        editors._links.clear()
        threading.Timer(0.3, lambda: HANDS.let_go("key")).start()
        began = time.monotonic()
        out = mcp._tool_manager.get_tool("unreal_do").fn(steps=[{"open": lab.project.file}, {"stop": True}])
        check(out.get("stopped_by_person") and time.monotonic() - began < 3 and out["done"] == [{"step": 0, "did": "open", "pid": 4000}] and out["left"] == ["1: stop"] and "goes on loading" in out["note"], f"stopped meanwhile: that it was started is told ({out})")
        lab.again()
        lab.runs()

        quiet.start = lambda *_: raises(Stopped())
        out = stopped({"open": lab.project.file}, {"stop": True})
        check("may be starting" in out.get("note", "") and out["left"] == ["1: stop"] and "Do not open it again" in out["note"], f"stopped while Windows starts it ({out})")
        count = len(started)
        # What cannot be started.
        lab.runs()
        for what, path, words in (("a file that is not there", "D:\\No\\No.uproject", "no project"), ("another file", __file__, "no project"), ("no whole path", "Lab.uproject", "no project")):
            out = do({"open": path})
            check(not out["ok"] and words in out["error"] and "Nothing was started" in out["error"], f"{what}: nothing is started ({out['error'][:80]})")
        editors.roots = lambda: []
        out = do({"open": lab.project.file})
        check(not out["ok"] and "not installed" in out["error"] and len(started) == count and out.get("needs") is None, f"its engine is not there: nothing is started, or Windows would ask the person ({out['error'][:90]})")
        for family, address in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET, "0.0.0.0"), *([(socket.AF_INET6, "::")] if socket.has_dualstack_ipv6() else [])):
            with socket.socket(family) as taken:
                if family == socket.AF_INET6:
                    taken.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
                taken.bind((address, 0))      # not more than that: a program that listens for all makes Windows ask the person
                port = taken.getsockname()[1]
                check(not editors._free(port), f"a port that somebody has on {address} is not given to the editor")
            check(editors._free(port), "and a free one is")
        for what, lost in (("no socket of that kind", "make"), ("no address of that kind", "bind")):
            class Socket(socket.socket):
                def __init__(self, family=-1, *more, lost=lost, **how):
                    if family == socket.AF_INET6 and lost == "make":
                        raise OSError(errno.EAFNOSUPPORT, "no IPv6")
                    super().__init__(family, *more, **how)

                def bind(self, address):
                    if self.family == socket.AF_INET6:
                        raise OSError(errno.EADDRNOTAVAIL, "no IPv6")
                    super().bind(address)
            editors.socket = types.SimpleNamespace(**{**vars(socket), "socket": Socket})
            try:
                check(editors._free(port), f"a computer without IPv6, {what}: the port is free all the same")
                with socket.socket() as taken:
                    taken.bind(("0.0.0.0", 0))
                    check(not editors._free(taken.getsockname()[1]), "and one that somebody has is not")
            finally:
                editors.socket = socket
        check("first step" in do({"stop": True}, {"open": lab.project.file})["error"], "only as the first step")
    finally:
        quiet.start, tools.psutil = old, alive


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
    check(tools.unreal_look()["running"] is False, "none runs")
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
    lab.engine.playing = False
    check("note" not in do({"python": "level.set_x(1)  # the player"})["done"][0], "a script that changes something while no game plays: nothing of it goes with the stop")
    lab.engine.playing = True
    out = do({"python": "player.set_actor_location(x)"}, {"python": "controller.set_control_rotation(x)"})
    check("gone after the stop" in out["done"][0]["note"] and "note" not in out["done"][1], "a script that changes the copy which plays: that is said, once")
    check(not any("note" in do({"python": code})["done"][0] for code in ("player.get_actor_location()", "level.set_x(1)", "unreal.load_asset('/Game/A').set_editor_property('a', 1)")), "not for one that only asks, or changes the project")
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
    for name in ("WidgetExecutor.WidgetExecutorSubsystem.Hover", "SlateInspectorToolset.SlateInspectorToolset.MouseMove", "WidgetExecutor.WidgetExecutorSubsystem.ActivateWindow", "WidgetExecutor.WidgetExecutorSubsystem.KeyDown",
                 "InputToolset.InputToolset.ApplyInput"):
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
    lab.engine.umg = Umg()
    out = do({"click": "Quit"})
    check(out["stopped"]["why"] == "not_found" and "nothing" not in str(out.get("done")), "the engine shows no controls at all: they are looked for without its picture")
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


def test_awake():
    print("the editor is kept at its full speed while a row runs")
    lab = Lab()
    gone = lambda: until(lambda: lab.engine.naps and lab.engine.naps[-1] in lab.engine.given_up)  # noqa: E731
    seen = []
    lab.engine.python["seen"] = lambda: seen.append((list(lab.engine.naps), list(lab.engine.given_up))) or 1
    check(do({"wait": 0.1}, {"python": "seen"})["ok"] and len(seen[0][0]) == 1 and not seen[0][1], "something that only waits runs beside the row")
    check(gone() and len(lab.engine.naps) == 1, "and is taken back at its end")
    lab.engine.naps.clear()
    tools.unreal_look()
    check(gone() and len(lab.engine.naps) == 1, "a look asks several questions too")
    lab.engine.naps.clear()
    lab.engine.python["boom"] = lambda: 1 / 0
    check(not do({"wait": 0.1}, {"python": "boom"})["ok"] and gone(), "also when the row fails")
    nap, tools._Awake.NAP_S = tools._Awake.NAP_S, 1.1
    lab.engine.naps.clear()
    check(do({"wait": 1.6})["ok"] and gone() and len(set(lab.engine.naps)) == 2, "it ends by itself; a longer row begins it again, and takes that one back")
    tools._Awake.NAP_S = 0
    real = lines.Link.tool
    asked = []
    try:
        for what, answer in (("it does not wait", lambda: ("", [])), ("no Python in this project", lambda: raises(lines.Refused("no tool")))):
            asked.clear()
            lines.Link.tool = lambda self, name, args=None, *more, **how: (asked.append(1), answer())[1] if "asyncio" in str(args) else real(self, name, args, *more, **how)  # noqa: B023
            check(do({"wait": 0.3})["ok"] and len(asked) == 1, f"{what}: asked once, and the row goes on without it")
        asked.clear()
        lines.Link.tool = lambda self, name, args=None, *more, **how: (asked.append(1), raises(lines.Gone("no line")))[1] if "asyncio" in str(args) else real(self, name, args, *more, **how)
        check(do({"wait": 0.3})["ok"] and len(asked) == 1, "no line: not asked again at once")
    finally:
        lines.Link.tool, tools._Awake.NAP_S = real, nap


def raises(error):
    raise error


def stopped(*steps):
    """The answer to a model when the row was stopped."""
    try:
        return do(*steps)
    except Stopped as e:
        return {**getattr(e, "said", {}), **e.more}


def until(what, seconds=3):
    end = time.monotonic() + seconds
    while not what() and time.monotonic() < end:
        time.sleep(0.01)
    return bool(what())


def test_player():
    print("where the player is, and what a script finds there already")
    lab = Lab()
    places = iter([{"at": [0, 0, 92], "yaw": 0.0, "pitch": 0.0}, {"at": [450, 0, 92], "yaw": 0.0, "pitch": 0.0}])
    lab.engine.python["player.get_actor_location"] = lambda: next(places)
    check("player" not in tools.unreal_look(), "no game, no player")
    lab.engine.playing = True
    out = do({"press": "W"})
    check(out["done"][0].get("player") == {"before": {"at": [0, 0, 92], "yaw": 0.0, "pitch": 0.0}, "after": {"at": [450, 0, 92], "yaw": 0.0, "pitch": 0.0}}, f"a key says from where to where ({out['done'][0].get('player')})")
    lab.engine.python = {"player.get_actor_location": None}
    check("player" not in do({"press": "W"})["done"][0] and "player" not in tools.unreal_look(), "a game without a player: nothing is said of one")
    lab.engine.python = {"player.get_actor_location": lambda: time.sleep(2)}
    old, tools.PLAYER_S = tools.PLAYER_S, 0.5
    out = do({"press": "W"}, {"wait": 0.01})
    tools.PLAYER_S = old
    check(out["ok"] and len(out["done"]) == 2, f"the editor does not answer any more when it is asked where the player is: the key was pressed all the same ({out.get('stopped')})")
    lab.engine.python = {"player.get_actor_location": lambda: 1 / 0}
    check(do({"press": "W"})["ok"] and tools.unreal_look()["ok"], "nor does a game where it cannot be asked fail for it")
    sent = []
    lab.engine.python = {"mine": lambda: sent.append(1) or 7}
    run_ = lab.engine._run
    lab.engine._run = lambda code: sent.append(code) or run_(code)
    check(do({"python": "mine\nplayer"})["done"][0]["result"] == 7, "a script of the agent")
    script = next(one for one in sent if isinstance(one, str) and "mine" in one)
    first, _, rest = script.partition("\n")
    check(rest == "mine\nplayer" and all(f"{name} = " in first for name in ("game", "player", "controller", "level")), "finds the game, the player, the controller and the level, in one line before its own")

    def fails():
        raise ValueError("line 4: AttributeError: line 9 of the table\n  File \"<script>\", line 4, in <module>\n  File \"helper.py\", line 120, in f")
    lab.engine.python = {"wrong": fails}
    said = do({"python": "a\nb\nwrong"})["error"]
    check("line 3: AttributeError" in said and "line 3, in" in said and "line 4" not in said and "line 9 of" in said and "line 120" in said, f"and its lines are counted as it has written them ({said[:120]})")
    lab.engine.python = {"difflib": ["get_controlled_pawn", "k2_get_pawn"], "pc.pawn": lambda: raises(ValueError("RuntimeError: line 3: AttributeError: 'BP_Player_C' object has no attribute 'pawn'"))}
    said = do({"python": "x\npc.pawn"})["error"]
    check("no pawn in it, but get_controlled_pawn, k2_get_pawn. RuntimeError: line 2:" in said and '"BP_Player_C", "pawn"' in sent[-1], f"a name that does not exist: the nearest ones are told ({said[:160]})")
    for lost in ([], None, lambda: 1 / 0):
        lab.engine.python["difflib"] = lost
        check("RuntimeError: line 2: AttributeError" in do({"python": "x\npc.pawn"})["error"].replace("the row ended at step 0: ", "", 1)[:45], "none is near: the error as it is")
    names = near("Thing", "object_path")
    check(names[0] == "to_soft_object_path" and "package_path" in names and "rotate" not in names and near("unreal", "WidgetBlueprintLibrary")[0] == "WidgetLibrary" and near("Nothing", "x") == [] and near("Walker_C", "pawn") == ["get_controlled_pawn"],
          f"nearest by the words that it is made of ({names})")
    lab.engine.python = {}
    for code in ("ctypes.windll.user32.ShowWindow(h, 9)", "user32.SetForegroundWindow(h)", "import pyautogui", "call_tool('WidgetExecutor.WidgetExecutorSubsystem.Hover', {})", "call_tool(\"SlateInspectorToolset.SlateInspectorToolset.MouseMove\")"):
        sent.clear()
        out = do({"python": code})
        check(out["stopped"]["why"] == "disturbs" and not out["stopped"]["acted"] and "minimized" in out["error"] and not any(code in str(one) for one in sent), f"{code[:50]}: reaches the person's screen and is not sent")
        check(do({"expect": code})["stopped"]["why"] == "disturbs" and do({"wait": code, "seconds": 0.1})["stopped"]["why"] == "disturbs" and
              do({"tool": PYTHON, "args": {"script": {"content": code}}})["stopped"]["why"] == "disturbs" and not any(code in str(one) for one in sent), "nor in any other way")
    check(do({"tool": PYTHON, "args": {"script": {"content": "import ctypes\nSetForegroundWindow(1)"}}})["stopped"]["why"] == "disturbs", "also at the beginning of a line")
    for code in ("window = unreal.EditorUtilityWidget()", "widget.set_visibility(unreal.SlateVisibility.HIT_TEST_INVISIBLE)", "hover = 3", "player.show_window = 1"):
        check("stopped" not in do({"python": code}), f"{code}: has nothing to do with it")


def near(kind, name):
    """What the script of the nearest names finds, run here."""
    thing = type("Thing", (), dict.fromkeys(("to_soft_object_path", "package_path", "rotate", "get_class")))
    unreal = types.ModuleType("unreal")
    unreal.Thing, unreal.WidgetLibrary, unreal.Actor = thing, 1, 2
    *lines, last = ast.parse(tools._NEAR % json.dumps([kind, name])).body
    room = {"game": 1, "level": 1, "player": None, "controller": type("Walker_C", (), {"get_controlled_pawn": 1, "jump": 2})()}
    sys.modules["unreal"] = unreal
    try:
        exec(compile(ast.Module(lines, []), "<script>", "exec"), room)  # noqa: S102
        return json.loads(eval(compile(ast.Expression(last.value), "<script>", "eval"), room))  # noqa: S307
    finally:
        del sys.modules["unreal"]


class Walker:
    """`player` for the script of walk_to: each picture it goes `pace` units the way that it is told, up to a wall at x = `wall`."""

    def __init__(self, pace=40, wall=float("inf"), legs=True):
        self.at, self.pace, self.wall, self.valid, self.told, self.hangs, self.door = [0.0, 0.0], pace, wall, True, 0, 0, None
        if legs:
            self.add_movement_input = self._goes

    def get_actor_location(self):
        if not self.valid:
            raise ReferenceError("it is gone")
        if self.door and self.at[0] >= self.door:      # behind it another level is loaded
            threading.Timer(0.05, lambda: setattr(self, "valid", False)).start()
        return types.SimpleNamespace(x=self.at[0], y=self.at[1], z=92.0)

    def _goes(self, way, much):
        self.told += 1
        if self.told == self.hangs:
            time.sleep(1.8)      # the editor makes its shaders, and nobody has moved meanwhile
            return
        self.at = [min(self.at[0] + way.x * self.pace * much, self.wall), self.at[1] + way.y * self.pace * much]


def walks(player, script):
    """Runs the script as the engine does it: with its loop, and the value of the last line."""
    unreal = types.SimpleNamespace(Vector=lambda x, y, z: types.SimpleNamespace(x=x, y=y, z=z), SystemLibrary=types.SimpleNamespace(is_valid=lambda one: one.valid or raises(TypeError("ObjectInstance is null!"))))
    *lines, last = ast.parse(script.partition("\n")[2]).body      # without the line that finds the player
    room = {"unreal": unreal, "player": player, "game": 1, "controller": 1, "level": None}
    work = eval(compile(ast.Module(lines, []), "<script>", "exec", ast.PyCF_ALLOW_TOP_LEVEL_AWAIT), room)  # noqa: S307
    asyncio.run(work)
    check("player" not in room, "it holds nothing of the game afterwards")
    return eval(compile(ast.Expression(last.value), "<script>", "eval"), room)  # noqa: S307


def test_walk():
    print("the player walks to a place")
    lab = Lab()
    lab.engine.playing = True
    player = Walker()
    lab.engine.python["add_movement_input"] = lambda: walks(player, lab.script)
    run_ = lab.engine._run
    lab.engine._run = lambda code: (setattr(lab, "script", code), run_(code))[1]
    out = do({"walk_to": [1500, 1000]}, {"wait": 0.01})
    check(out["ok"] and out["done"][0]["left"] <= 50 and abs(out["done"][0]["at"][0] - 1500) < 50 and abs(out["done"][0]["at"][1] - 1000) < 50, f"there, as near as was asked for ({out['done'][0]})")
    out = do({"walk_to": [0, 0, 92], "near": 10})
    check(out["ok"] and out["done"][0]["left"] <= 10 and player.told > 50, f"and back, nearer ({out}, {player.told}, {player.at})")
    player.wall = 400
    began = time.monotonic()
    out = do({"walk_to": [1500, 0]}, {"stop": True})
    check(out["stopped"]["why"] == "blocked" and out["stopped"]["at"][0] == 400 and out["stopped"]["left"] == 1100 and out["stopped"]["acted"] and out["left"] == ["1: stop"] and time.monotonic() - began < 4, f"a wall: it ends soon and says where ({out['stopped']})")
    player.wall, player.pace = float("inf"), 1e-6
    out = do({"walk_to": [1500, 0], "seconds": 1})
    check(out["stopped"]["why"] == "not_there" and "after 1 s" in out["error"], f"not there in time ({out['error'][:80]})")
    player = Walker()
    player.hangs = 2
    check(do({"walk_to": [1500, 0]})["ok"], "the editor stands still for a while: that is no wall")
    player = Walker()
    player.door = 450
    out = do({"walk_to": [500, 0]}, {"wait": 0.01})
    check(out["ok"] and out["done"][0]["left"] <= 50 and "level" in out["done"][0]["then"], f"through a door into another level: it was there ({out['done'][:1]})")
    check(do({"walk_to": [1500, 0]})["stopped"]["why"] == "gone", "the player is gone")
    player = Walker(legs=False)
    out = do({"walk_to": [1500, 0]})
    check(out["stopped"]["why"] == "no_walker" and out["stopped"]["acted"] is False, "a game with nobody that walks")
    for wrong in ("there", [1], [1, "2"], [True, 2], [1, 2, 3, 4]):
        check("walk_to is [x, y]" in do({"walk_to": wrong})["error"], f"{wrong}: not a place")
    lab.engine.playing = False
    check(do({"walk_to": [1, 1]})["stopped"]["why"] == "not_playing", "no game")


def test_small():
    print("the editor is minimized")
    lab = Lab()
    lab.desk.small_ones.add(lab.window)
    lab.engine.playing, lab.engine.umg = True, Umg()
    game, u = lab.engine.umg, lab.engine.umg.module
    menu = u.UserWidget("WBP_Menu_C_0")
    box = u.PanelWidget("Root", over=u.WidgetTree(menu))
    button = u.Button("StartButton", over=box)
    u.TextBlock("T", "Start game", over=u.Border("B", over=button))
    u.EditableTextBox("NameBox", "old", over=box)
    u.CheckBox("SoundBox", over=box)
    u.Button("Later", over=box, enabled=False)
    u.Button("Secret", over=u.PanelWidget("Page2", over=box, visible=False))
    pages = u.WidgetSwitcher("Pages", over=box)
    u.PanelWidget("Open", over=pages)
    u.Button("Back", over=u.PanelWidget("Settings", over=pages))      # every page of a switcher says that it is visible
    u.Button("StartButton", over=u.WidgetTree(u.UserWidget("Old", world="the game of before")), world="the game of before")
    inner = u.UserWidget("QuitEntry", over=box)
    u.Button("Inner", over=u.WidgetTree(inner))
    inner.over = box
    out = tools.unreal_look(menu=True)
    check(out["ok"] and out["menu"] == ['Button (StartButton) "Start game"', 'EditableTextBox (NameBox) "old"', "CheckBox (SoundBox) off", "Button (Later) disabled", "Button (Inner)"], f"the menu to read: what can be seen in this game ({out.get('menu')})")
    check("all that the menus show" in out["menu_note"] and "minimized" in out["menu_note"], "and that there is nothing else")
    out = do({"click": "start GAME"}, {"type": "NameBox", "text": "Ann", "enter": True}, {"click": "SoundBox"})
    check(out["ok"] and out["done"][0] == {"step": 0, "did": "click", "control": 'Button (StartButton) "Start game"', "by": "event"}, f"they can be worked, and the answer says how ({out})")
    check(game.heard == [("StartButton", "on_pressed"), ("StartButton", "on_released"), ("StartButton", "on_clicked"), ("NameBox", "on_text_changed", "Ann"), ("NameBox", "on_text_committed", "Ann", "enter"), ("SoundBox", "on_check_state_changed", True)],
          f"each says what it says for a hand ({game.heard})")
    check(lab.quiet() and lab.window in lab.desk.small_ones and not lab.engine.hands and not lab.engine.calls("StartService"), "its window stays as it was, and no click looks for a place")
    game.heard.clear()
    for step, why, words in (({"click": "Options"}, "not_found", "made with UMG"), ({"click": "o"}, "several", "nth"), ({"click": "Later"}, "disabled", "disabled"), ({"click": "Secret"}, "not_found", "no control"), ({"click": "Back"}, "not_found", "no control"),
                             ({"type": "SoundBox", "text": "x"}, "no_field", "type"), ({"click": "NameBox"}, "no_button", "open"), ({"click": "o", "nth": 9}, "several", "nth")):
        out = do(step)
        check(out["stopped"]["why"] == why and words in out["error"] and not out["stopped"]["acted"] and not game.heard, f"{step}: {why}, and nothing was done")
    check(do({"click": "QuitEntry"})["ok"] and game.heard[-1] == ("Inner", "on_clicked"), "a button goes also by the name of the part of the menu that it is made of")
    out = do({"type": "NameBox", "text": "a \"b\" \\ ' \n %s 好"})
    check(out["ok"] and game.heard[-1] == ("NameBox", "on_text_committed", "a \"b\" \\ ' \n %s 好", "left"), "whatever is in the text")
    # What has become of it: everybody asks that next.
    out = do({"click": "StartButton"}, {"wait": 0.01})
    check(out["menu_change"].startswith("none, 1.") and "the game has a function there" in out["menu_change"] and out["menu_now"][0] == 'Button (StartButton) "Start game"' and "heard" not in out["done"][0], f"a click that the menu does not show: that is said ({out.get('menu_now')})")
    game.then = lambda name, what: setattr(button, "visible", False) if name == "StartButton" else None
    out = do({"type": "NameBox", "text": "Eve"}, {"click": "StartButton"})
    check(out["menu_gone"] == ['Button (StartButton) "Start game"', 'EditableTextBox (NameBox) "a \\"b\\" \\\\ \' \\n %s 好"'] and 'EditableTextBox (NameBox) "Eve"' in out["menu_now"] and "menu_change" not in out,
          f"what is there now, and what is not there any more, against the beginning of the row ({out.get('menu_gone')})")
    button.visible = True
    gold = u.TextBlock("Gold", "100", over=box)
    game.then = lambda name, what: threading.Timer(0.4, lambda: setattr(gold, "words", "90")).start() if what == "on_clicked" else None
    out = do({"click": "StartButton"})
    check('TextBlock (Gold) "90"' in out["menu_now"] and out["menu_gone"] == ['TextBlock (Gold) "100"'] and not any("(T)" in one for one in out["menu_now"]) and out["menu_change"].startswith("only what the texts say, 1."), f"a text that changes a moment later counts too; the text on a button is its name ({out['menu_now']})")
    out = do({"click": "90"})
    check(out["stopped"]["why"] == "not_found" and "menu_change" not in out and out["menu_now"], "but nobody can click a text, and then it is not said what the click has changed")
    runs, late = itertools.count(), []
    lab.engine.umg.before = lambda: setattr(gold, "words", f"0:{next(runs)}")      # a clock

    def then(name, what):
        if what == "on_clicked":
            threading.Timer(0.4, lambda: late.append(u.Button("Level 1", over=box))).start()
    game.then = then
    out = do({"type": "NameBox", "text": "Zoe"}, {"click": "StartButton"})
    check(late and "Button (Level 1)" in out["menu_now"] and "menu_change" not in out, f"a page that comes a moment after the last click is waited for, also when a clock runs on it and something was typed before ({out['menu_now']})")
    late[0].visible = False
    out = do({"type": "NameBox", "text": "Zoe"})
    check("after the last text" in out["menu_change"] and "function" not in out["menu_change"], f"a text that was there already is no click ({out['menu_change']})")
    out = do({"click": "StartButton"}, {"wait": 1.2})
    late[-1].visible = False
    began = time.monotonic()
    game.then, lab.engine.umg.before = lambda *_: None, lambda: None
    do({"click": "StartButton"}, {"wait": 1.2})
    check(time.monotonic() - began < 1.9, "a row that has waited by itself is not kept waiting again")
    many = [u.TextBlock(f"Line{n}", f"line {n}", over=box) for n in range(70)]
    game.all.sort(key=lambda one: one in many, reverse=True)      # the engine has an order of its own
    lines_ = tools.unreal_look(menu=True)["menu"]
    check("Button (StartButton) \"Start game\"" in lines_[:10] and len(lines_) <= 130, f"however many texts there are, the controls come first ({lines_[:3]})")
    for one in many:
        one.visible = False
    check("is all" in do({"click": "Options"})["error"] and "this is all" in tools.unreal_look(menu=True)["menu_note"], "a control that is not there: all that there is")
    more = [u.Button(f"Slot{n}", over=box) for n in range(70)]
    out = tools.unreal_look(menu=True)
    check("there is more" in out["menu_note"] and "this is all" not in out["menu_note"] and "is all" not in do({"click": "Options"})["error"], "but not when some were left out")
    for one in more:
        one.visible = False
    page = u.Button("Extra", over=box, visible=False)
    game.then = lambda name, what: setattr(page, "visible", not page.visible) if what == "on_clicked" else None
    out = do({"click": "StartButton"}, {"click": "StartButton"}, {"click": "No such"})
    check(not out["ok"] and "menu_now" in out and "menu_change" not in out, "a row that ended early: what its last click has changed was not looked at, so nothing is said of it")
    game.then = lambda *_: None
    check("function" not in do({"click": "StartButton", "nth": 0})["menu_change"], "chosen by its number: another list has other numbers")
    game.then = lambda *_: None
    gold.visible = False
    out = do({"click": "StartButton"}, {"expect": "nothing"})
    check(not out["ok"] and "menu_now" in out, "also when a later step fails")
    check("menu_now" not in do({"press": "W"}), "nobody has clicked: nothing is said of menus")
    game.deaf, game.then, button.visible = {"StartButton"}, lambda *_: None, True
    out = do({"click": "StartButton"})
    check("by nobody" in out["done"][0]["heard"] and "no function on the events" in out["menu_change"], "a button to whose events nobody listens: the answer does not pretend that something was done")
    game.deaf = set()
    lab.engine.playing = False
    check(do({"click": "StartButton"})["stopped"]["why"] == "not_playing", "no game, no menu")
    out = tools.unreal_look(picture="level", max_width=640)
    check("note" in out and out["picture"] == "level" and lab.engine.calls("CaptureActiveEditorView") == [{"mode": "Lit", "options": {"width": 640, "height": 360}}] and not lab.engine.calls("CaptureEditorViewport"),
          "the picture of the level comes from its camera")
    lab.desk.small_ones.clear()
    check("note" not in tools.unreal_look(picture="level"), "with the window open it is the viewport itself")
    lab.engine.tools["SceneCaptureToolset.SceneCaptureToolset.CaptureEditorViewport"] = lambda a: 1 / 0
    check("note" in tools.unreal_look(picture="level"), "or its camera, when the viewport lies behind another tab")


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
    check(len(lab.lowered) == 1 and lab.lowered[0] != lab.window, "and then it goes under the others, or it would lie over all but one of them")
    lab.lowered.clear()
    check(tools._window(editors.running()[0]) == lab.window, "the editor is the editor and not the window of the game")
    lab.engine.playing = False

    def over(args):      # without the front, but over what the person looks at
        lab.desk.add("Lab Preview [NetMode: Standalone 1]", "UnrealEditor.exe", 4000, cls="UnrealWindow", rect=(0, 0, 1280, 720))
        return start(args)
    lab.engine.tools["EditorToolset.EditorAppToolset.StartPIE"] = over
    there = set(lab.desk.tops())
    check(do({"play": "window"})["ok"] and len(lab.lowered) == 1 and lab.lowered[0] not in there, "its window goes under the others, and only that one")
    lab.engine.playing, lab.lowered[:], lab.desk.at = False, [], lab.window
    check(do({"play": "window"})["ok"] and not lab.lowered, "somebody works in the editor itself: they want to see the game")
    lab.engine.playing, lab.desk.at = False, lab.desk.word
    check(do({"play": "viewport"})["ok"] and not lab.lowered, "in the viewport no window comes")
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


def test_crash():
    print("the editor crashes")
    for front_ in ("their Word", "the editor itself", "nobody knows of a crash", "the crash window, after a step that only waits", "their Word, and the last step has lost its answer"):
        lab = Lab(on="waits" in front_)
        if "waits" in front_:      # the window was handed over, as long as there is one
            give(windows=[window(lab.desk, lab.window)])
        kept, real, keep = [], lines.Link.tool, quiet.behind
        tells = types.SimpleNamespace(pid=4001, info={"name": "CrashReportClientEditor.exe"}, cmdline=lambda: ["CrashReportClientEditor.exe", "-READ=1", "-MONITOR=4000"])
        other = types.SimpleNamespace(pid=4002, info={"name": "CrashReportClientEditor.exe"}, cmdline=lambda: ["CrashReportClientEditor.exe", "-READ=1", "-MONITOR=40001"])
        lab.runs(lab.process, other, tells)
        if "itself" in front_:
            lab.desk.at = lab.window

        def tool(self, name, args=None, *more, **how):
            if "falls" not in str(args):
                return real(self, name, args, *more, **how)
            crashes()
            raise lines.Gone("the line to the editor is broken", sent=True)

        def crashes():
            if "nobody" not in front_:
                lab.desk.gone(lab.window)      # its process is gone, and its window belongs to nobody
                lab.project.says("LogWindows: Error: appError called: Assertion failed: Blueprint != nullptr [File:a.cpp] [Line: 371]", "LogWindows: Error: === Critical error: ===")
            if "waits" in front_:
                lab.desk.at = lab.desk.add("Lab Crash Reporter", "CrashReportClientEditor.exe", 4001)
        quiet.behind, lines.Link.tool = lambda process, ahead: kept.append((process.pid, ahead)), tool
        waits = tools.Row._wait
        if "waits" in front_:
            tools.Row._wait = lambda self, step: crashes() or {}
        elif "last" in front_:
            lab.engine.python["last"] = lambda: crashes() or 7
        try:
            out = do({"wait": 0.01}, {"python": "last"}) if "last" in front_ else do({"wait": 0.01}, {"python": "falls"}, {"stop": True})
        finally:
            quiet.behind, lines.Link.tool, tools.Row._wait = keep, real, waits
        if "nobody" in front_:
            check(out["stopped"]["why"] == "gone" and not kept and "crashed" not in out["error"], "a line that is only broken is no crash")
            continue
        which, acted, left = ("during step 0 or after it", False, ["2: stop"]) if "waits" in front_ else ("in step 1", True, [] if "last" in front_ else ["2: stop"])
        check(not out["ok"] and out["stopped"] == {"step": 1, "why": "crashed", "acted": acted} and f"has crashed {which}" in out["error"] and "Blueprint != nullptr" in out["error"] and "Restore Packages" in out["error"]
              and len(out["done"]) == (2 if "last" in front_ else 1) and out["left"] == left, f"that is said, where, and why ({out['error'][:500]})")
        check(kept == ([] if "itself" in front_ else [(4001, lab.desk.word)]), f"in front was {front_}: " + ("the person is to see the crash window" if "itself" in front_ else "its crash window is kept behind their Word"))


def test_foremost():
    print("what the person works in, when the crash window is in front")
    lab = Lab()
    desk = lab.desk
    crash = desk.add("Lab Crash Reporter", "CrashReportClientEditor.exe", 4001)
    over = desk.add("Picture in picture", "vlc.exe", 50, extra=8, rect=(0, 0, 300, 200))
    hidden = desk.add("Store", "ApplicationFrameHost.exe", 51, cls="ApplicationFrameWindow", rect=(0, 0, 900, 700))
    desk.rows[hidden]["away"] = True
    sheet = desk.add("Sheet - Excel", "EXCEL.EXE", 52, rect=(0, 0, 900, 700))
    desk.rows[desk.word]["rect"] = (0, 0, 900, 700)
    desk.at, without = crash, {4000, 4001}
    desk.tops = lambda: [over, crash, hidden, lab.window, sheet, desk.word]
    check(tools._foremost(without, desk.word) == sheet, "the highest one, without a player that always lies on top, an app that sleeps, and the editor")
    desk.small_ones.add(sheet)
    check(tools._foremost(without, sheet) == desk.word, "not one that was made small")
    desk.tops = lambda: [over, crash, hidden]
    check(tools._foremost(without, over) == over and tools._foremost(without, sheet) == 0 and tools._foremost(without) == 0, "none is left: what was in front before, if it is still there to be seen")
    desk.at = over
    check(tools._foremost(without) == over, "what is in front now, whatever it is")


def test_late():
    print("the log tells of the crash only after the row has ended")
    lab = Lab()
    row = tools.Row(editors.running()[0], None, [{"press": "W"}, {"press": "A"}, {"wait": 1}], time.monotonic() + 9)
    row.done = [{"step": 0, "did": "press"}]
    lab.project.says("LogWindows: Error: appError called: Assertion failed: x")
    for acted, which in ((True, "in step 1, or right before it"), (False, "in step 1, or after step 0")):
        left = ["2: wait 1"] if acted else ["1: press A", "2: wait 1"]
        out = row.fell({"ok": False, "done": row.done, "stopped": {"step": 1, "why": "gone" if acted else "time", "acted": acted}, "left": left, "error": "the line is broken", "errors": ["x"]})
        check(out["stopped"] == {"step": 1, "why": "crashed", "acted": acted} and f"crashed {which}" in out["error"] and out["left"] == left and out["errors"], f"the step that it was, and what is left as it was ({out['error'][:120]})")


def test_stop_key():
    print("the stop key while the editor works")
    lab = Lab()
    lab.engine.playing = True
    seen = threading.Event()
    lab.engine.python["long"] = lambda: (seen.set(), time.sleep(5))[1]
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
    others = lambda: [one for one in lab.engine.given_up if one not in lab.engine.naps]  # noqa: E731
    while not others() and time.monotonic() < end:
        time.sleep(0.01)
    check(len(others()) == 1, "the engine is told that nobody waits any more")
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
    for what, step, words in (("a key that is held", {"press": "W", "seconds": 20}, "set_input_mode_game_and_ui_ex"), ("an action", {"action": "/Game/Input/IA_Jump", "seconds": 20}, "/Game/Input/IA_Jump.IA_Jump")):
        lab.again()      # the engine would hold it to the end
        lab.engine.playing, over, held = True, threading.Event(), lab.engine._input
        seen.clear()
        done.clear()
        lab.engine.tools["InputToolset.InputToolset.ApplyInput"] = lambda a, held=held, over=over: (seen.set(), over.wait(5), held(a))[2]
        worker = threading.Thread(target=lambda step=step: done.append(mcp._tool_manager.get_tool("unreal_do").fn(steps=[step])))
        worker.start()
        seen.wait(5)
        lab.engine.asked.clear()
        began = time.monotonic()
        HANDS.let_go("key")
        worker.join(4)
        sent = [one["script"]["content"] for one in lab.engine.calls("execute_python") if "stop_continuous_input_injection_for_action" in one["script"]["content"]]
        check(done and done[0].get("stopped_by_person") and time.monotonic() - began < 2 and any(words in code for code in sent), f"{what} is let go in the engine, which would hold it for 20 s ({len(sent)} asked)")
        over.set()
    row, tried = tools.Row.__new__(tools.Row), []
    row.link = types.SimpleNamespace(tool=lambda *a: (tried.append(time.monotonic()), time.sleep(0.05), (_ for _ in ()).throw(tools.Gone("x")))[2])
    began = time.monotonic()
    check(row._as_before("1", began + 0.3) is False and time.monotonic() - began < 2 and tried, f"an editor that does not answer is not asked any more once the key would be up by itself: it could be the next game by then ({len(tried)})")
    tried.clear()
    check(row._as_before("1", time.monotonic() - 1) is False and len(tried) == 1, "and once it is asked in any case, also when the word comes just as the time is over")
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
    lab.project.says("LogModelContextProtocol: Dispatching tool: 'A.B.Hello'", "LogModelContextProtocol: Running ToolsetRegistry tool: 'A.B.Hello'", "LogModelContextProtocol: Error: Hello is broken")
    check([line.partition("]")[2].partition("]")[2] for line in tools.unreal_look(log="hello")["log"] if "Protocol" in line] == ["LogModelContextProtocol: Error: Hello is broken"] and len(tools.unreal_look(log="ModelContextProtocol")["log"]) == 3,
          "what each question of Ruyi leaves there is not told, unless somebody asks for it")
    check(tools.unreal_look(log="hello (")["log"] == [] and len(tools.unreal_look(log="DISPLAY: HELLO")["log"]) == 1, "words, too")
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
    source = inspect.getsource(server.main)
    check("_add_unreal()" in source and "_add_unreal" not in inspect.getsource(server._load_tool_modules), "asked when the server starts, not when it is imported: the list of the tools for everybody is the same everywhere")
    for name in both:
        text = getattr(sys.modules["ai_computer_control.unreal.tools"], name).__doc__
        check("何时用" in text and len(text) < 2600, f"{name}: when to use it, in {len(text)} characters")


if __name__ == "__main__":
    front.WINDOWS and run(test_line, test_open, test_which, test_slow, test_start_ends, test_settings, test_switched_on, test_play, test_kept, test_time, test_short, test_player, test_walk, test_wrong, test_menu, test_awake, test_small, test_mouse_setting, test_front, test_busy, test_crash, test_foremost, test_late, test_stop_key, test_whose, test_log, test_tools_of_the_engine, test_pictures, test_registered)
