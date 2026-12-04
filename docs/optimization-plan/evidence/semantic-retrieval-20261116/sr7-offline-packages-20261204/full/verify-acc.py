import argparse,hashlib,json,os,queue,subprocess,threading,time
from pathlib import Path

def digest(p):
    with p.open("rb") as f: return hashlib.file_digest(f,"sha256").hexdigest()

def main():
    ap=argparse.ArgumentParser()
    for k in ("installed","output","head"): ap.add_argument("--"+k,required=True)
    ap.add_argument("--home")
    args=ap.parse_args()
    pkg=Path(args.installed).resolve()
    output=Path(args.output).resolve()
    output.mkdir()
    h=Path(args.home).resolve() if args.home else output/"profile"
    h.mkdir(parents=True,exist_ok=False)
    local=h/"AppData"/"Local";roam=h/"AppData"/"Roaming";tmp=h/"Temp";acc=local/"ai-computer-control"
    for p in (local,roam,tmp):p.mkdir(parents=True)
    reg=roam/"Claude"/"claude_desktop_config.json";reg.parent.mkdir()
    reg.write_text(json.dumps({"releaseMarker":"keep","mcpServers":{"unrelated":{"command":"synthetic-unrelated"}}}))
    env=dict(os.environ)
    for k in ("PYTHONPATH","PYTHONHOME","NODE_OPTIONS","WCW_PORT","WCW_TOKEN","RUYI_TEST_SERVER_JS","RUYI_BUNDLED_PYTHON","PIP_INDEX_URL","PIP_EXTRA_INDEX_URL"):env.pop(k,None)
    env.update({k:str(v) for k,v in dict(USERPROFILE=h,HOME=h,LOCALAPPDATA=local,APPDATA=roam,TEMP=tmp,TMP=tmp,HOMEDRIVE=h.drive,HOMEPATH="\\"+str(h.relative_to(h.anchor)),RUYI_HOME=h/"data",WIN_CLAUDE_WORKBENCH_HOME=h/"data",WCW_DATA_DIR=local/"acc-data",ACC_INSTALL_DIR=acc,CLAUDE_CONFIG_DIR=h/".claude",CODEX_HOME=h/".codex",KIMI_CODE_HOME=h/".kimi-code",RUYI_TOOLBOX_HOME=h/".ruyi-toolbox",PYTHONUTF8=1,PIP_NO_INDEX=1,PIP_DISABLE_PIP_VERSION_CHECK=1,PYTHONDONTWRITEBYTECODE=1,HTTP_PROXY="http://127.0.0.1:9",HTTPS_PROXY="http://127.0.0.1:9",ALL_PROXY="http://127.0.0.1:9",NO_PROXY="127.0.0.1,localhost").items()})
    donor=pkg/"mcp"/"ai-computer-control";py=donor/"python_embed/python.exe";ins=acc/"runtime/python/python.exe"
    summary=dict(schema=1,sourceHead=args.head,variant="full",input="Fully extracted release ZIP",wheelIndexDisabled=True,proxyLoopbackOnly=True,logs={},installedStdio={})
    def save(): (output/"receipt.json").write_text(json.dumps(summary,indent=2)+"\n",encoding="utf-8")
    def run(key,exe,argv,cwd):
        log=output/(key+".log")
        with log.open("wb") as f:
            r=subprocess.run([str(exe),*argv],cwd=cwd,env=env,stdout=f,stderr=subprocess.STDOUT,timeout=600)
        summary["logs"][key]={"exitCode":r.returncode,"rawSha256":digest(log)};save()
        if r.returncode:raise ValueError(key+" failed. See "+str(log))
        print(key,r.returncode,flush=True)
        return log.read_bytes()
    flags=["-I","-B","-X","utf8"]
    run("verified-imports",py,[*flags,"-c","import runpy; m=runpy.run_path('install.py'); assert m['verify_offline_payload'](); exec(m['IMPORT_PROBE'])"],donor)
    first=run("first-ensure",py,[*flags,"install.py","--ensure"],donor)
    state=acc/"install-state.json";before=digest(state)
    data=json.loads(reg.read_text(encoding="utf-8"));assert data["releaseMarker"]=="keep" and data["mcpServers"]["unrelated"]["command"]=="synthetic-unrelated"
    assert Path(data["mcpServers"]["ai-computer-control"]["command"]).samefile(ins)
    second=run("second-ensure",py,[*flags,"install.py","--ensure"],donor)
    assert b"already installed" in second and digest(state)==before
    summary.update(installStateSha256=before,firstEnsureRegisteredIsolatedPython=True,priorRegistrationPreserved=True,secondEnsureIdempotent=True)
    provenance="import os,ai_computer_control as a,ai_computer_control.server as s;import winsdk.windows.media.ocr;assert os.path.commonpath([a.__file__,os.environ['ACC_INSTALL_DIR']])==os.environ['ACC_INSTALL_DIR'];assert len(s.mcp._tool_manager.list_tools())==108;print('108 installed tools, WinSDK OCR available')"
    run("installed-imports",ins,[*flags,"-c",provenance],output)
    summary["installedWinSdkOcr"]=True
    def handshake(mod):
        with (output/("stdio-"+mod+".log")).open("wb") as log:
            proc=subprocess.Popen([str(ins),*flags,"-m",mod],cwd=output,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=log,bufsize=0)
            q=queue.Queue()
            def fill():
                for ln in iter(proc.stdout.readline,b""):
                    try:q.put(json.loads(ln))
                    except (ValueError,UnicodeError):continue
            threading.Thread(target=fill,daemon=True).start()
            def send(body):proc.stdin.write((json.dumps(dict(jsonrpc="2.0",**body))+"\n").encode());proc.stdin.flush()
            def recv(rid):
                end=time.monotonic()+50
                while True:
                    msg=q.get(timeout=max(0.01,end-time.monotonic()))
                    if msg.get("id")==rid:return msg["result"]
            try:
                send(dict(method="initialize",id=1,params=dict(protocolVersion="2024-11-05",capabilities={},clientInfo=dict(name="sr7-full",version="1"))))
                init=recv(1);send(dict(method="notifications/initialized",params={}))
                send(dict(method="tools/list",id=2,params={}));tools={t["name"] for t in recv(2)["tools"]}
                assert {"observe","screenshot","window_screenshot","diagnostics","act_and_verify"}<=tools and len(tools)==108
                return {"protocolVersion":init["protocolVersion"],"tools":len(tools),"requiredToolsPresent":True}
            finally:
                proc.stdin.close()
                try:proc.wait(timeout=8)
                except subprocess.TimeoutExpired:proc.terminate();proc.wait(timeout=8)
    for name in ("ai_computer_control.server","ai_computer_control"):
        summary["installedStdio"][name]=handshake(name);save()
    smoke=run("stdio-smoke",ins,["-B","-X","utf8",str(donor/"tests/smoke_stdio.py")],donor)
    assert b"ALL PASS" in smoke and smoke.count(b"tools returned over stdio: 108")==2
    summary["stdioStdinIsolationAndSchemaPassed"]=True
    summary["pass"]=True;save()
if __name__=="__main__":main()
