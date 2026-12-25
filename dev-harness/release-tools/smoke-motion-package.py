"""Start the engine from an unpacked public package over stdio and ask it the cheap questions. No model, no GPU.
python -I -B -X utf8 smoke-motion-package.py <unpacked RuyiMotion folder> <python 3.11 with the engine's dependencies> <empty registry folder>"""
import json, os, subprocess, sys
from pathlib import Path
base, python, registry = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
models = base / "models.json"
if not models.exists():  # Prepare.cmd writes this list; without a login it leaves the restricted model out
    pinned = json.loads((base.parent / "tools/models.json").read_text("utf8"))
    models.write_text(json.dumps({k: v for k, v in pinned.items() if not v.get("restricted")}, indent=2), "utf8")
env = {**os.environ, "RUYI_TOOLBOX_HOME": registry, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "PYTHONDONTWRITEBYTECODE": "1"}
server = subprocess.Popen([python, "-I", "-B", "-X", "utf8", str(base / "plugin.py"), "serve"], cwd=base, env=env,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf8")
def rpc(method, **params):
    server.stdin.write(json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)) + "\n"); server.stdin.flush()
    return json.loads(server.stdout.readline())["result"]
def tool(name, **args):
    result = rpc("tools/call", name=name, arguments=args)
    text = result["content"][0]["text"]
    if result.get("isError"): raise SystemExit(name + ": " + text[:500])
    return json.loads(text)
try:
    init = rpc("initialize", protocolVersion="2025-11-25", capabilities={}, clientInfo=dict(name="smoke", version="1"))
    tools = [t["name"] for t in rpc("tools/list")["tools"]]
    info = tool("kimodo_info")
    print("server", init["serverInfo"], "tools", len(tools), tools)
    print("capabilities", sorted(info["rlink"]["capabilities"])[:60])
    for topic in ("engine", "assets", "delivery"):
        tool("motion_guide", topics=[topic])
    plan = tool("motion_guide", example="enter-driver-seat-car")
    print("guide example ok", len(json.dumps(plan)))
finally:
    server.stdin.close(); server.wait(timeout=60)
print("exit", server.returncode)
