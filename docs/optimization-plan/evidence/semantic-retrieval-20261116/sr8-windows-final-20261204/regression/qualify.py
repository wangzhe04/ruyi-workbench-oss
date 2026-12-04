"""Run the frozen SR8 candidate's existing regression runner and capture its receipts."""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from threading import Thread

FROZEN = "2392f25dfa880db15398c612313b14ca99d722b9"
FULL_SHA = "dbe987c3d9a8eec53118f7b07ef5abc96cd0ceae036a9dbb9d7eecd39a328149"
LIVE = set("""deepseek-live deepseek-tools desktop-bridge-live claude-binary-live
claude-compact-probe-live compact-quality-live prompt-cache-discipline-live""".split())
EXCLUDED = set("artifacts desktop-mcp-smoke privacy-clipboard-copy privacy-mermaid-export".split())
P0 = """composer-voice-stream.browser composer-voice-warmup.browser composer-voice.browser
mcp-consumer-relay mcp-consumer-resources mcp-consumer-restart privacy-audio-send-boundary
privacy-bot-disclosure privacy-channels privacy-failure.browser privacy-gateway privacy-managed-mcp
privacy-text-export privacy-bot-disclosure privacy-failure.browser""".split()
SEMANTIC = """cli-semantic-lifetime compaction-refetch-guard memory-auto-semantic-additions memory-caller-safety
memory-check-persist memory-explicit-semantic memory-preflight-snapshot memory-preflight-stale-core memory-semantic
observation-full-restore observation-messages observation-precompact observation-query rail-session-search.browser
semantic-loop-guard semantic-owner-observation semantic-retrieval semantic-unavailable-fallback
session-search session-search-background subagent-compaction-parity""".split()
OBSERVER = Path(__file__).with_name("observe.cjs")
now = lambda: datetime.now(timezone.utc).isoformat()
sha = lambda b: hashlib.sha256(b).hexdigest()
def digest_file(p):
    with p.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()
def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
def save(p, value):
    p.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode())
def git(root, *args):
    return subprocess.check_output(["git","--no-optional-locks","-C",str(root),*args], stderr=subprocess.PIPE)
def cases(root):
    names = git(root,"ls-tree","--name-only",FROZEN+":dev-harness").decode().splitlines()
    blocked = {n+".e2e.js" for n in LIVE | EXCLUDED}
    if not blocked.issubset(names):
        raise RuntimeError("Excluded names missing from frozen tree")
    allowed = sorted(n for n in names if n.endswith(".e2e.js") and n not in blocked)
    ordered = sorted(allowed, key=lambda n: not n.endswith(".static.e2e.js"))
    if len(ordered) != 660 or sha(encode(ordered)) != FULL_SHA: raise RuntimeError("Selection mismatch")
    return ordered
def check_external(where, root):
    if where.is_relative_to(root) or root.is_relative_to(where):
        raise RuntimeError("Evidence and scratch must be disjoint from the checkout")
def snapshot(root, out, name):
    head = git(root,"rev-parse","HEAD").decode().strip()
    tree = git(root,"rev-parse","HEAD^{tree}").decode().strip()
    status = git(root,"status","--porcelain","--untracked-files=no").decode()
    tracked = git(root,"ls-files","-z").decode().strip("\0").split("\0")
    rows = []
    for rel in tracked:
        p = root / rel
        if p.is_file():
            rows.append([rel,p.stat().st_size,digest_file(p)])
        else:
            rows.append([rel,None,None])
    payload=encode(rows)
    (out/(name+"-tracked.json.gz")).write_bytes(gzip.compress(payload, mtime=0))
    return {"head":head,"tree":tree,"trackedClean":not status,"trackedCount":len(rows),"actualContentsSha256":sha(payload)}
def isolated(scratch, python):
    # Pass OS/tool discovery only. Product/provider credentials and developer environment switches are excluded.
    names = """PATH PATHEXT SYSTEMROOT SYSTEMDRIVE WINDIR COMSPEC PROGRAMFILES PROGRAMFILES(X86)
    PROGRAMW6432 COMMONPROGRAMFILES COMMONPROGRAMFILES(X86) COMMONPROGRAMW6432 ALLUSERSPROFILE PROGRAMDATA
    PROCESSOR_ARCHITECTURE PROCESSOR_IDENTIFIER NUMBER_OF_PROCESSORS COMPUTERNAME USERNAME USERDOMAIN OS
    PSModulePath DOTNET_ROOT LANG LC_ALL TZ""".upper().split()
    env = {k:v for k,v in os.environ.items() if k.upper() in names}
    home = scratch/"h"
    local,roam,tmp = home/"AppData/Local",home/"AppData/Roaming",scratch/"t"
    for d in [local,roam,tmp]: d.mkdir(parents=True)
    env.update(HOME=str(home),USERPROFILE=str(home),APPDATA=str(roam),LOCALAPPDATA=str(local),TEMP=str(tmp),
        TMP=str(tmp),HOMEDRIVE=home.drive,HOMEPATH=str(home)[len(home.drive):],RUYI_REAL_HOME=str(Path.home()),
        PYTHONIOENCODING="utf-8",GIT_TERMINAL_PROMPT="0")
    # The repo restores these two host paths only for a scoped browser --user-data-dir launch.
    # Keep ordinary application processes and direct fixture children on the synthetic defaults above.
    for key in ("LOCALAPPDATA", "APPDATA"):
        host_value = os.environ.get(key)
        if host_value:
            env["RUYI_REAL_" + key] = host_value
    if python: env["RUYI_TEST_ACC_INSTALLER_PYTHON"]=str(python)
    return env
def collect(source, destination, result):
    try:
        with source, destination.open("xb") as writer:
            for block in iter(lambda:source.read1(65536), b""):
                writer.write(block)
                writer.flush()
        result.update(end=True,bytes=destination.stat().st_size,sha256=digest_file(destination))
    except Exception as error:
        result["error"]=type(error).__name__
def identity(p):
    return (p.stat().st_mtime_ns,p.stat().st_size,digest_file(p)) if p.is_file() else None
def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("mode",choices=["plan","full","p0"])
    ap.add_argument("--repo",type=Path,required=True)
    ap.add_argument("--out",type=Path)
    ap.add_argument("--python",type=Path)
    ap.add_argument("--scratch-parent",type=Path,default=Path("C:/s8t"))
    opts=ap.parse_args()
    root=opts.repo.resolve(strict=True); full=cases(root)
    p0=[x+".e2e.js" for x in P0]
    if len(set(p0))!=13 or len(p0)!=15 or not set(p0).issubset(full):raise RuntimeError("Invalid P0 coverage")
    capture=sorted(set(p0) | {n+".e2e.js" for n in SEMANTIC})
    if not set(capture).issubset(full): raise RuntimeError("Unknown detailed case")
    selected=p0 if opts.mode=="p0" else full
    if opts.mode=="plan":
        print(json.dumps({"fullCount":len(full),"fullSha256":sha(encode(full)),"p0":p0,"capture":capture},indent=2));return 0
    if not opts.out: ap.error("--out is required for runs")
    out=opts.out.resolve(); check_external(out,root); check_external(opts.scratch_parent.resolve(),root)
    if out.exists(): raise RuntimeError("Output directory must be new")
    python = opts.python.resolve(strict=True) if opts.python else None
    node=shutil.which("node")
    if not node: raise RuntimeError("Node not found")
    if git(root,"rev-parse","HEAD").decode().strip()!=FROZEN or git(root,"status","--porcelain","--untracked-files=no").strip():
        raise RuntimeError("Checkout must match clean frozen commit")
    out.mkdir(parents=True); captures=out/"cases";captures.mkdir()
    opts.scratch_parent.mkdir(exist_ok=True,parents=True)
    scratch=Path(tempfile.mkdtemp(prefix="s",dir=opts.scratch_parent)).resolve()
    env=isolated(scratch,python);env["SR8_CAPTURE"]=str(captures)
    probe="require('./dev-harness/lib/browser-cleanup').countRuyiTestBrowsers()"
    browsers=subprocess.check_output([node,"-p",probe],cwd=root,env=env,timeout=45).decode().strip()
    if browsers!="0": raise RuntimeError("Matching browser profiles present or browser inventory unavailable")
    node_version=subprocess.check_output([node,"--version"]).decode().strip()
    if not node_version.startswith("v24."):raise RuntimeError("Node 24 required for this candidate")
    py=None
    if python:
        p=subprocess.run([str(python),"-I","-B","-c","import unittest.mock,struct,sys;assert sys.version_info >= (3,12);print(sys.version.split()[0],struct.calcsize('P')*8)"],capture_output=True,env=env,timeout=20,check=True)
        py={"versionAndBits":p.stdout.decode().strip(),"sha256":digest_file(python)}
    plan={"selected":selected,"capture":capture}
    save(captures/"plan.json",plan)
    before = snapshot(root,out,"before")
    prior = {n:identity(root/"dev-harness"/n) for n in ["last-unit-run.log","last-run.log"]}
    runner="dev-harness/run-all.js"
    lanes="1" if opts.mode=="p0" else "4"
    command=[node,"--require",str(OBSERVER),runner,"--parallel",lanes,*selected]
    receipt={"schema":1,"mode":opts.mode,"source":FROZEN,"started":now(),"selectedCount":len(selected),
        "selectedSha256":sha(encode(selected)),"fullSelectedSha256":FULL_SHA,"excludedUser":sorted(EXCLUDED),
        "excludedLive":sorted(LIVE),"controllerSha256":digest_file(Path(__file__)),"observerSha256":digest_file(OBSERVER),
        "runnerSha256":digest_file(root/runner),"nodeVersion":node_version,"nodeSha256":digest_file(Path(node)),
        "command":["node","--require","observe.cjs",runner,"--parallel",lanes,"<selected cases>"],
        "before":before,"python":py,"isolatedHomeAndTemp":True,"matchingBrowsersBefore":int(browsers),
        "stdout":{},"stderr":{}}
    save(out/"start.json",receipt)
    process=subprocess.Popen(command,cwd=root,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
        creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    readers=[Thread(target=collect,args=(getattr(process,k),out/(k+".log"),receipt[k])) for k in ["stdout","stderr"]]
    for r in readers:r.start()
    code=process.wait()
    for r in readers:r.join()
    receipt.update(runnerExitCode=code,finished=now(),copiedRunnerLogs={})
    for n,prev in prior.items():
        p=root/"dev-harness"/n; current=identity(p)
        if current and current!=prev:
            shutil.copyfile(p,out/n);receipt["copiedRunnerLogs"][n]=current[2]
    receipt["after"]=snapshot(root,out,"after")
    receipt["unchanged"]=before==receipt["after"]
    evidence=captures/"children.ndjson"
    if evidence.exists():
        rows=[json.loads(l) for l in evidence.read_bytes().splitlines()]
        receipt.update(observedExecutions=len(rows),observedUniqueCases=len({r["file"] for r in rows}),
            childLogSha256=digest_file(evidence),
            casesReportingSkips=sorted({r["file"] for r in rows if any(v["skipLines"] for v in r["streams"].values())}),
            casesMentioningSkipForReview=sorted({r["file"] for r in rows if any(v["skipMentionLinesForReview"] for v in r["streams"].values())}),
            childExitAccounting="Process exits and individual business assertions are separate. All original per-attempt streams are available for skipped and failed checks.",
            allObservedChildStreamsEnded=all(r["streams"][k]["end"] for r in rows for k in ["stdout","stderr"]))
    save(out/"receipt.json",receipt)
    return code or int(not (receipt["unchanged"] and all(receipt[k].get("end") for k in ["stdout","stderr"])
        and receipt.get("observedExecutions",0)>=len(selected) and receipt.get("observedUniqueCases",0)==len(set(selected))
        and receipt.get("allObservedChildStreamsEnded") and len(receipt["copiedRunnerLogs"])==2))
if __name__=="__main__":
    sys.exit(main())
