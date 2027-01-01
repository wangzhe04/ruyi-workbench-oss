"""The line to the MCP server of one Unreal Editor: JSON-RPC over HTTP on this computer. Each request has a connection of its own."""

import http.client
import itertools
import json
import threading
import time

from ai_computer_control.utils.hands import HANDS, Stopped

PATH = "/mcp"
_VERSION = "2025-06-18"
_CALL = "call_tool"        # the engine shows four tools that lead to all others


class Refused(Exception):
    """The engine has answered that it does not do this. It has changed nothing, unless the text says so."""


class Gone(Exception):
    """No answer. `sent`: the question was on its way, so it may have been done."""

    def __init__(self, text, sent=False):
        super().__init__(text)
        self.sent = sent


class Slow(Gone):
    """Somebody listens there and has not answered in time."""


def watched(work, given_up=lambda: None, limit=None):
    """The answer of `work`, which waits for the editor in another thread: the person may stop Ruyi meanwhile, and an editor that hangs holds nobody up.
    `given_up` is told in either case that nobody waits any more. `limit`: seconds, after which it is Gone."""
    done, end = {}, time.monotonic() + limit if limit else float("inf")

    def run():
        try:
            done["value"] = work()
        except BaseException as e:  # noqa: BLE001 — it is raised again below
            done["error"] = e
    worker = threading.Thread(target=run, name="ruyi-unreal", daemon=True)
    worker.start()
    try:
        while worker.is_alive():
            if time.monotonic() > end:
                raise Slow(f"the editor did not answer within {limit:.0f} s", True)
            HANDS.sleep(0.02)
    except (Stopped, Gone):
        threading.Thread(target=given_up, name="ruyi-unreal", daemon=True).start()
        raise
    if "error" in done:
        raise done["error"]
    return done["value"]


class Link:
    def __init__(self, port, path=PATH, host="127.0.0.1"):
        self.host, self.port, self.path = host, port, path
        self.session = self.version = None
        self.about = {}
        self._numbers, self._dropped = itertools.count(1), set()

    # ── One question ──
    def _post(self, body, timeout, number=None):
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if self.session:
            headers["Mcp-Session-Id"] = self.session
        if self.version:
            headers["MCP-Protocol-Version"] = self.version
        line, sent = http.client.HTTPConnection(self.host, self.port, timeout=timeout), False
        try:
            line.connect()
            sent = True
            line.request("POST", self.path, json.dumps(body).encode(), headers)
            answer = line.getresponse()
            if answer.status == 404 and self.session:
                raise _NoSession
            if answer.status >= 400:
                raise Gone(f"the server of the editor answered {answer.status}")
            self.session = answer.getheader("Mcp-Session-Id") or self.session
            if number is None:
                answer.read()
                return None
            if "event-stream" not in (answer.getheader("Content-Type") or ""):
                return json.loads(answer.read() or b"null")
            data = []
            for row in answer:
                row = row.decode("utf-8").rstrip("\r\n")
                if row.startswith("data:"):
                    data.append(row[5:].strip())
                elif not row and data:
                    said, data = json.loads("\n".join(data)), []
                    if said.get("id") == number and ("result" in said or "error" in said):
                        return said
            raise Gone("the editor broke off in the middle of its answer", True)
        except TimeoutError as e:
            raise Slow(f"the editor did not answer within {timeout:.0f} s", sent) from e
        except (OSError, http.client.HTTPException, ValueError) as e:
            raise Gone(f"the line to the editor is broken ({type(e).__name__}: {e})", sent) from e
        finally:
            line.close()

    def ask(self, method, params=None, timeout=30, number=None):
        number = number or next(self._numbers)
        said = self._post({"jsonrpc": "2.0", "id": number, "method": method, "params": params or {}}, timeout, number)
        if not isinstance(said, dict) or "result" not in said:
            wrong = (said or {}).get("error") if isinstance(said, dict) else None
            raise Refused(str(wrong.get("message") if isinstance(wrong, dict) else wrong or "the editor gave an empty answer")[:1500])
        return said["result"]

    def open(self, timeout=8):
        """Says hello. The engine names the process, the project and its version."""
        self.session = self.version = None
        self.about = self.ask("initialize", {"protocolVersion": _VERSION, "capabilities": {}, "clientInfo": {"name": "Ruyi", "version": "1"}}, timeout)
        self.version = self.about.get("protocolVersion")
        self._post({"jsonrpc": "2.0", "method": "notifications/initialized"}, timeout)
        return self.about

    def number(self):
        """For a call that may be given up."""
        return next(self._numbers)

    def give_up(self, number):
        self._dropped.add(number)
        try:
            self._post({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": number, "reason": "stopped by the person"}}, 3)
        except (Gone, _NoSession):
            pass

    # ── The engine's tools ──
    def tool(self, name, args=None, timeout=30, number=None, again=True):
        """(what it returned, its pictures as [(mime type, base64)]). `name`: "Toolset.Tool". `again`: say hello once more when the server was started again."""
        group, _, own = name.rpartition(".")
        params = {"name": _CALL, "arguments": {**({"toolset_name": group} if group else {}), "tool_name": own, "arguments": args or {}}}
        try:
            result = self.ask("tools/call", params, timeout, number)
        except _NoSession:      # the server was started again: the question was not looked at
            if not again:
                raise Gone("the server was started again") from None
            self.open()
            if number in self._dropped:      # the person has stopped Ruyi meanwhile
                raise Gone("nobody waits for this any more") from None
            result = self.ask("tools/call", params, timeout, number)
        rows = [one for one in result.get("content") or [] if isinstance(one, dict)]
        text = "\n".join(str(one.get("text", "")) for one in rows if one.get("type") == "text")
        if result.get("isError"):
            raise Refused(text[:3000] or "the engine gave no reason")
        value = result.get("structuredContent")
        if value is None:
            try:
                value = json.loads(text)
            except ValueError:
                value = text
        if isinstance(value, dict) and set(value) == {"returnValue"}:
            value = value["returnValue"]
        return value, [(one.get("mimeType") or "image/png", one["data"]) for one in rows if one.get("type") == "image" and one.get("data")]


class _NoSession(Exception):
    pass
