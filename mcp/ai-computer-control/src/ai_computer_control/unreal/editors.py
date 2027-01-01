"""Which Unreal Editors run on this computer, and the way to each of them.

The engine has a server for programs like this one since 5.9 (plugin "Model Context Protocol", on as shipped); only the server itself has to be started,
by the person or by a setting. Ruyi finds it by itself: the ports on which the process of the editor listens, and the one that answers with the number of
that process is it. Without the server, but with the project setting "Enable Remote Execution" of the Python plugin, Ruyi starts it over that way."""

import errno
import json
import os
import re
import socket
import sys
import threading
import time
import types
from dataclasses import dataclass, field

import psutil

from ai_computer_control.unreal.link import PATH, Gone, Link, Refused, Slow, _NoSession, watched
from ai_computer_control.utils.hands import HANDS

_NAME = re.compile(r"^UnrealEditor(-Win64-\w+)?\.exe$", re.IGNORECASE)
_PLUGIN = "Plugins/Experimental/ModelContextProtocol/ModelContextProtocol.uplugin"
_REMOTE = "Plugins/Experimental/PythonScriptPlugin/Content/Python/remote_execution.py"
SWITCH = "ModelContextProtocol.StartServer"
EXE = r"Binaries\Win64\UnrealEditor.exe"
HOW = (f"Ask the person to type {SWITCH} into the command box (Cmd) at the bottom of the editor and press Enter, once. To have it at every start: Editor Preferences, "
       "search for \"Auto Start Server\" (Model Context Protocol). Then call again: it is found by itself.")
HELLO_S = 12.0              # an editor that works on something else needs a while for its first word
FIND_S = 20.0               # right after its start an editor may show a picture every five seconds, and it answers no faster than that
START_S = 15.0              # and as long the line to it and the one command may take
_links = {}      # (process, when it began) -> Link


@dataclass
class Editor:
    pid: int
    born: float
    exe: str
    args: list = field(default_factory=list)
    project: str = ""       # the .uproject
    engine: str = ""        # "5.9"

    @property
    def name(self):
        return os.path.splitext(os.path.basename(self.project))[0] if self.project else ""

    @property
    def folder(self):
        return os.path.dirname(self.project)

    @property
    def root(self):
        """The folder Engine."""
        return os.path.normpath(os.path.join(os.path.dirname(self.exe), "..", ".."))

    @property
    def has_server(self):
        return os.path.isfile(os.path.join(self.root, _PLUGIN))

    @property
    def is_game(self):
        """The same program can run the game alone, without the editor."""
        return any(one.lower() in ("-game", "-server") for one in self.args)


def _version(exe):
    try:
        with open(os.path.join(os.path.dirname(exe), "..", "..", "Build", "Build.version"), encoding="utf-8-sig") as f:
            row = json.load(f)
        return f"{row['MajorVersion']}.{row['MinorVersion']}"
    except (OSError, ValueError, KeyError, TypeError):
        return ""


def _project(args, exe):
    for one in args[1:]:
        if one.lower().endswith(".uproject"):
            if os.path.isabs(one):
                return os.path.normpath(one)
            beside = os.path.normpath(os.path.join(os.path.dirname(exe), one))
            return beside if os.path.isfile(beside) else os.path.normpath(one)
    return ""


def running():
    """The editors that run now, without the ones that only run a game or a command."""
    found = []
    for process in psutil.process_iter(["name"]):      # the command line of every process would take seconds
        if not _NAME.match(process.info["name"] or ""):
            continue
        try:
            exe, args = process.exe(), process.cmdline()
            one = Editor(process.pid, process.create_time(), exe, args, _project(args, exe), _version(exe))
        except psutil.Error:
            continue
        if not one.is_game:
            found.append(one)
    return found


def reporter(pid):
    """The process that tells of a crash of this editor, or None. It waits beside the editor from the beginning and shows a window when the editor has crashed."""
    for process in psutil.process_iter(["name"]):
        if (process.info["name"] or "").lower().startswith("crashreportclient"):
            try:
                if f"-monitor={pid}" in map(str.lower, process.cmdline()):
                    return process
            except psutil.Error:
                continue
    return None


def installed():
    """Whether there is an Unreal Editor on this computer. Asked once, when the component starts: it decides whether the two tools are there."""
    return bool(roots())


def roots():
    """The folders Engine of the editors that are installed on this computer, or registered as a build of the person."""
    if sys.platform != "win32":
        return []
    import winreg
    folders = []
    for root, key, all_values in ((winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\EpicGames\Unreal Engine", False), (winreg.HKEY_CURRENT_USER, r"Software\Epic Games\Unreal Engine\Builds", True)):
        try:
            with winreg.OpenKey(root, key) as top:
                for at in range(200):
                    try:
                        if all_values:
                            folders.append(winreg.EnumValue(top, at)[1])
                        else:
                            with winreg.OpenKey(top, winreg.EnumKey(top, at)) as one:
                                folders.append(winreg.QueryValueEx(one, "InstalledDirectory")[0])
                    except FileNotFoundError:
                        continue
                    except OSError:
                        break
        except OSError:
            continue
    try:      # what the launcher has installed; not every version of it writes the registry as well
        with open(os.path.join(os.environ.get("ProgramData", r"C:\ProgramData"), r"Epic\UnrealEngineLauncher\LauncherInstalled.dat"), encoding="utf-8-sig") as f:
            folders += [one.get("InstallLocation") for one in json.load(f)["InstallationList"] if str(one.get("AppName", "")).startswith("UE_")]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        pass
    return [os.path.normpath(os.path.join(one, "Engine")) for one in folders if isinstance(one, str) and os.path.isfile(os.path.join(one, r"Engine\Binaries\Win64\UnrealEditor.exe"))]


# ── Starting one ──
def _engine_of(project):
    """The folder Engine that belongs to this project, or "" when it is not on this computer."""
    with open(project, encoding="utf-8-sig") as f:
        wanted = str(json.load(f).get("EngineAssociation") or "").strip()
    there = roots()
    if re.fullmatch(r"\d+\.\d+", wanted):
        return next((root for root in there if _version(os.path.join(root, EXE)) == wanted), "")
    if wanted.startswith("{") and sys.platform == "win32":      # a build of the person's own
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Epic Games\Unreal Engine\Builds") as top:
                named = os.path.normpath(os.path.join(winreg.QueryValueEx(top, wanted)[0], "Engine"))
        except OSError:
            return ""
        return next((root for root in there if os.path.normcase(root) == os.path.normcase(named)), "")
    beside = os.path.dirname(project)      # a project that lies in the folder of its engine names none
    while beside != os.path.dirname(beside):
        beside = os.path.dirname(beside)
        root = next((root for root in there if os.path.normcase(os.path.dirname(root)) == os.path.normcase(beside)), "")
        if root:
            return root
    return ""


def project_file(project):
    """The .uproject that is meant: itself, or the folder in which it lies. Raises Refused."""
    project = os.path.normpath(os.path.expandvars(str(project).strip().strip('"')))
    if os.path.isdir(project):
        inside = [name for name in os.listdir(project) if name.lower().endswith(".uproject")]
        project = os.path.join(project, inside[0]) if len(inside) == 1 else project
    if not (os.path.isabs(project) and project.lower().endswith(".uproject") and os.path.isfile(project)):
        raise Refused(f"there is no project '{project}'; give the whole path of its .uproject file")
    return project


def same(a, b):
    """One project, also by another way to it: a drive that is a share, a link, a short name."""
    try:
        return os.path.samefile(a, b)
    except OSError:
        return os.path.normcase(os.path.normpath(a)) == os.path.normcase(os.path.normpath(b))


def start(project):
    """Starts the editor with this project, behind the other windows and with its server on. Returns the Editor. Raises Refused when it cannot be, and quiet.MayStart when
    nobody knows."""
    from ai_computer_control.utils import quiet
    try:
        root = _engine_of(project)
    except (OSError, ValueError, AttributeError) as e:
        raise Refused(f"the project cannot be read: {e}") from e
    if not root:
        raise Refused("the engine of this project is not installed on this computer; Windows would ask the person which one to take. Installed: " + (", ".join(_version(os.path.join(one, EXE)) for one in roots()) or "none"))
    exe = os.path.join(root, EXE)
    port = next(one for one in range(8000, 8100) if _free(one))
    args = [exe, project, "-nosplash"]
    if os.path.isfile(os.path.join(root, _PLUGIN)):      # only for as long as this editor runs; nothing is written to its settings
        args += ["-ModelContextProtocolStartServer", f"-ModelContextProtocolPort={port}"]
    try:
        process, _ = quiet.start(args, os.path.dirname(exe), os.path.splitext(os.path.basename(project))[0])      # with this the title of its main window begins
    except quiet.MayStart:
        raise
    except OSError as e:
        raise Refused(f"the editor could not be started: {e}") from e
    try:
        born = psutil.Process(process.pid).create_time()
    except psutil.Error as e:
        raise Refused("the editor ended again at once; its log says why (Saved\\Logs in the folder of the project)") from e
    return Editor(process.pid, born, exe, args, project, _version(exe))


def ports(pid):
    """The ports on which this process listens for this computer only. The server of the engine is one of them."""
    try:
        process = psutil.Process(pid)
        rows = getattr(process, "net_connections", None) or process.connections
        return sorted({one.laddr.port for one in rows("tcp") if one.status == psutil.CONN_LISTEN and one.laddr.ip in ("127.0.0.1", "::1")})
    except (psutil.Error, AttributeError):
        return []


def _is_it(link, editor, limit):
    """None: somebody listens there and has not answered in time."""
    try:
        about = watched(lambda: link.open(limit), limit=2 * limit)
    except Slow:
        return None
    except (Gone, Refused, _NoSession):
        return False
    row = next((value for key, value in (about.get("_meta") or {}).items() if key.endswith("unrealengine/instance") and isinstance(value, dict)), {})
    return row.get("processId", editor.pid) == editor.pid and "unreal" in str((about.get("serverInfo") or {}).get("name", "")).lower()


def _known(editor):
    """(Link or None, a port of the editor that did not answer in time or None)."""
    key = editor.pid, editor.born
    link, there = _links.get(key), ports(editor.pid)
    if link and link.port in there:
        return link, None
    _links.pop(key, None)
    silent, end = None, time.monotonic() + 2 * HELLO_S
    for port in there:
        link = Link(port, _setting(editor, "ServerUrlPath") or PATH)
        is_it = _is_it(link, editor, max(1.0, min(HELLO_S, end - time.monotonic())))
        if is_it:
            _links[key] = link
            return link, None
        silent = port if is_it is None else silent
    return None, silent


def _setting(editor, name, files=("Saved/Config/WindowsEditor/EditorPerProjectUserSettings.ini", "Config/DefaultEditorPerProjectUserSettings.ini", "Config/DefaultEngine.ini")):
    """A value that the project holds in its settings, or "". Only read."""
    for one in files if editor.project else ():
        try:
            with open(os.path.join(editor.folder, one), "rb") as f:
                raw = f.read(4_000_000)
        except OSError:
            continue
        text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", "replace")
        found = re.findall(rf"^[ \t]*{re.escape(name)}[ \t]*=(.*)$", text, re.MULTILINE)
        if found and found[-1].strip():
            return found[-1].strip().strip('"')
    return ""


def _remote_module(editor):
    """remote_execution.py of that engine, run from where it lies. Nothing is written beside it."""
    path = os.path.join(editor.root, _REMOTE)
    with open(path, encoding="utf-8") as f:
        source = f.read()
    module = types.ModuleType("unreal_remote_execution")
    module.__file__ = path
    exec(compile(source, path, "exec"), module.__dict__)  # noqa: S102 — a file of the installed engine, made for programs like this one
    return module


def _free(port):
    """Nobody has this port, for this computer or for all."""
    for family, address in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET, "0.0.0.0"), (socket.AF_INET6, "::")):
        try:
            s = socket.socket(family)
        except OSError:      # this computer has no IPv6
            continue
        with s:
            try:
                s.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", socket.SO_REUSEADDR), 1)
                if family == socket.AF_INET6:      # one socket for both, as many servers have it
                    s.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
                s.bind((address, port))
            except OSError as e:
                if family == socket.AF_INET6 and e.errno in (errno.EADDRNOTAVAIL, errno.EAFNOSUPPORT):
                    continue
                return False
    return True


def _start_over_python(editor):
    """Lets the editor start its server. True when it was told to. The client of the engine waits without an end for an editor that hangs: nobody here waits for it
    longer than a while, and once the person has stopped Ruyi it sends nothing more."""
    over = threading.Event()
    try:
        return watched(lambda: _told(editor, over), limit=FIND_S + START_S)
    finally:
        over.set()


def _told(editor, over):
    module = _remote_module(editor)
    config = module.RemoteExecutionConfig()
    bound = _setting(editor, "RemoteExecutionMulticastBindAddress")
    if bound:
        config.multicast_bind_address = bound
    group = _setting(editor, "RemoteExecutionMulticastGroupEndpoint").rpartition(":")
    if group[0] and group[2].isdigit():
        config.multicast_group_endpoint = group[0], int(group[2])
    port = _setting(editor, "ServerPortNumber")
    port = int(port) if port.isdigit() else 8000
    command = SWITCH if _free(port) else f"{SWITCH} {next(one for one in range(port + 1, port + 50) if _free(one))}"
    remote = module.RemoteExecution(config)
    remote.start()
    try:
        end, node = time.monotonic() + FIND_S, None
        while node is None and time.monotonic() < end and not over.is_set():
            node = next((one for one in remote.remote_nodes if os.path.normcase(os.path.normpath(one.get("project_root", ""))) == os.path.normcase(editor.folder)), None)
            time.sleep(0.05)
        if node is None or over.is_set():
            return False
        remote.open_command_connection(node["node_id"])
        if over.is_set():
            return False
        said = remote.run_command(f"unreal.SystemLibrary.execute_console_command(None, '{command}')", unattended=True, exec_mode=module.MODE_EVAL_STATEMENT)
        return bool(said and said.get("success"))
    finally:
        remote.stop()


def connect(editor, may_start=False):
    """(Link, None), or (None, {"needs": …, "how": why not and what helps}). `may_start`: Ruyi may let the editor start its server, where the project allows it."""
    if not editor.has_server:
        return None, {"needs": "engine", "how": f"Unreal {editor.engine or 'of this version'} has no server for this (it is part of the engine since 5.9). Use ui_step for its windows, or press_key "
                                                "and mouse_click with 'behind' for a game that plays in it."}
    link, silent = _known(editor)
    if link:
        return link, None
    if silent:      # to start it again would end the work of whoever is connected
        return None, {"needs": "time", "how": f"The editor listens on port {silent} and has not answered in time: it loads, compiles, or waits for the person (a question in a window of its own). "
                                              "Nothing was started or changed. Call again in a while. If that never helps, its server does not run: " + HOW}
    allowed = _setting(editor, "bRemoteExecution").lower() == "true" and os.path.isfile(os.path.join(editor.root, _REMOTE))
    if not allowed or os.path.normcase(editor.root) not in map(os.path.normcase, roots()):      # its file is run here, so only one of an engine that is installed
        return None, {"needs": "server", "how": "The server of this editor does not run yet. " + HOW}
    if not may_start:
        return None, {"needs": "server", "how": "The server of this editor does not run yet. unreal_do starts it by itself, because the project allows it (Python, Enable Remote Execution)."}
    told = False
    try:
        told = _start_over_python(editor)
    except Exception as e:  # noqa: BLE001 — then the person has to start it
        print(f"[Ruyi Computer Control] the server of the editor could not be started over Python: {type(e).__name__}: {e}", file=sys.stderr)
    end = time.monotonic() + (HELLO_S if told else 0)
    while time.monotonic() < end:
        link, _ = _known(editor)
        if link:
            return link, None
        HANDS.sleep(0.2)
    return None, {"needs": "time" if told else "server", "how": ("The editor was told to start its server and has not answered yet. " if told else "The editor did not answer when Ruyi wanted to start its server "
                                                                "over Python. ") + "Right after its start it is busy for a minute or two: call again. If that does not help: " + HOW}
