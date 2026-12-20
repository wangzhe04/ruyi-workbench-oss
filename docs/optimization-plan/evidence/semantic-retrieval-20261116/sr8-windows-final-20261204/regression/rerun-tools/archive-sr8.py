"""Project local SR8 qualification logs into a public, content-allowlisted receipt."""
import argparse
from collections import Counter,defaultdict
from datetime import datetime
from functools import lru_cache
import gzip,hashlib,json,os,re,subprocess,sys,zipfile
from pathlib import Path

BASE="2392f25dfa880db15398c612313b14ca99d722b9"
SELECTION={"full":"dbe987c3d9a8eec53118f7b07ef5abc96cd0ceae036a9dbb9d7eecd39a328149",
           "p0":"0756189991b625559787a60e014dc1026e38d0a0dfd678e31e5210b2b057f4eb"}
SHA=re.compile(r"[0-9a-f]{64}\Z")
OID=re.compile(r"[0-9a-f]{40}\Z")
SIGNALS={"SIGTERM","SIGKILL","SIGINT","SIGABRT","SIGBREAK","SIGHUP","SIGSEGV"}
STATUS=r"(PASS|FAIL|KNOWN_FAIL|UNEXPECTED_PASS|FLAKY_PASS)"
counts=("pass","fail","knownFail","unexpectedPass","flaky","ran","skippedLive")
summary_re=re.compile(r"(\d+) pass / (\d+) fail / (\d+) known-fail / (\d+) unexpected-pass / (\d+) flaky / (\d+) ran / (\d+) skipped")
unit_re=re.compile(r"^[#ℹ]\s+(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+(\d+(?:\.\d+)?)\s*$")
ansi=re.compile(r"\x1b\[[0-9;]*[a-zA-Z]")
header=re.compile(r"^\s*(?:\[([A-Z]+)\]|(PASS|FAIL|SKIP))\s*(?:[:：]\s*)?(.*)$")
sha=lambda b:hashlib.sha256(b).hexdigest()
enc=lambda v:json.dumps(v,ensure_ascii=False,separators=(",",":")).encode()
pretty=lambda v:(json.dumps(v,ensure_ascii=False,indent=2)+"\n").encode()
def safe_read(p):
    if p.is_symlink() or not p.is_file():raise ValueError("missing_or_linked_file")
    return p.read_bytes()
def digest(b):
    return {"bytes":len(b),"sha256":sha(b)}
def safe_stamp(v):
    if isinstance(v,str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:\+00:00|Z)",v):
        try:datetime.fromisoformat(v.replace("Z","+00:00"));return v
        except ValueError: pass
    return None
def runner_summary(text):
    lines=text.splitlines()
    totals=next((dict(zip(counts,map(int,m.groups()))) for s in reversed(lines) if s.startswith("#") and (m:=summary_re.search(s))),None)
    numbers={}
    for s in lines:
        m=unit_re.fullmatch(s.strip())
        if m:numbers[m[1]]=float(m[2]) if "." in m[2] else int(m[2])
        elif s.startswith("# unit 测试:"):
            for k,v in re.findall(r"(tests|pass|fail|skipped) (\d+)\b",s):numbers[k]=int(v)
    leftovers=next((int(m[1]) for s in reversed(lines) if (m:=re.fullmatch(r"# 收工残留测试浏览器\(ruyi-/wcw- profile\): (\d+)",s))),None)
    return {"cases":totals,"unit":numbers,"testBrowserCountAtEnd":leftovers}

class Projection:
    def __init__(self,repo,source):
        self.repo=repo;self.source=source
    @lru_cache(maxsize=100)
    def labels(self,name):
        b=subprocess.check_output(["git","-C",str(self.repo),"show",self.source+":dev-harness/"+name],stderr=subprocess.PIPE)
        text=b.decode("utf-8-sig"); found={}
        for n,line in enumerate(text.splitlines(),1):
            # Only published checks are eligible for a human-readable copied label.
            if not re.search(r"(?:\bok|\bfail|\bassert\.\w+|\bconsole\.(?:log|error|warn))\s*\(",line):continue
            # A source anchor still identifies any sensitive or dynamic expression.

            for m in re.finditer(r"""(?:,\s*|(?:\bconsole\.(?:log|warn|error)|\bfail)\(\s*)(['"])([^'"\\\r\n]{3,220})\1\s*\)""",line):
                lit=re.sub(r"^(?:PASS|FAIL|SKIP)\s+","",m[2])
                # A written label must match the complete text in the frozen fixture.
                if lit not in found: found[lit]=n
        return found
    @staticmethod
    def label(text):
        # Copy only short, natural-language assertion descriptions already published in the frozen source.
        if not re.fullmatch(r"[A-Za-z0-9 㐀-鿿.,，。()?()（）!?-]{6,140}",text):return None
        if len(text.split())<3 and len(re.findall(r"[㐀-鿿]",text))<6:return None
        if re.search(r"token|secret|passw|credential|api.?key|authorization|bearer|session.?id|raw.?body|request.?body|环境变量|密钥|口令|令牌|凭据|请求正文|连续载荷",text,re.I):return None
        if any(len(w)>32 or (len(w)>10 and re.search(r"[A-Za-z]",w) and re.search(r"\d",w)) for w in text.split()):return None
        return text
    def stream(self,raw,filename):
        lines=ansi.sub("",raw.decode("utf8","replace")).splitlines()
        labels=self.labels(filename); rows=[]; totals=Counter()
        for number,line in enumerate(lines,1):
            m=header.match(line)
            mark=(m[1] or m[2]) if m else None
            if mark in ("PASS","FAIL","SKIP"):
                text=m[3].strip()
                source_line=labels.get(text)
                rows.append([number,mark,source_line,self.label(text) if source_line else None])
                totals[mark]+=1
            elif re.search(r"\bskip(?:ped)?\b|跳过",line,re.I):
                rows.append([number,"SKIP_MENTION_REVIEW",None,None]);totals["mention"]+=1
            elif re.fullmatch(r"[A-Z0-9 _–-]{2,90}(?: E2E)?: ALL PASS",line.strip()):
                rows.append([number,"SUITE_ALL_PASS",None,None])
            elif re.fullmatch(r"[A-Z0-9 _–-]{2,90}(?: E2E)?: FAIL \(\d+\)",line.strip()):
                rows.append([number,"SUITE_FAIL",None,None]);totals["suiteFail"]+=1
        return rows,dict(totals),len(lines)

def archive(source_dir,out,repo,commit,expect=None,hint=None,explicit=()):
    if not isinstance(commit,str) or not OID.fullmatch(commit):raise ValueError("full_commit_id_required")
    # Archiving past runs may use an advanced checkout; all labels/trees come from the requested Git object.
    if subprocess.check_output(["git","-C",str(repo),"rev-parse",commit+"^{commit}"]).decode().strip()!=commit:raise ValueError("not_a_commit")
    subprocess.run(["git","-C",str(repo),"merge-base","--is-ancestor",BASE,commit],check=True)
    source_dir=source_dir.resolve(strict=True);out=out.resolve()
    if out.exists() or out.is_relative_to(source_dir) or source_dir.is_relative_to(out):
        raise ValueError("new_external_destination_required")
    out.mkdir(parents=True)
    issues=[];incomplete=[]; artifacts={}
    def issue(code,at=None):
        item={"code":code}
        if at is not None:item["location"]=at
        if item not in issues:issues.append(item)
    def raw(name,allow_absent=False):
        p=source_dir/name
        if not p.resolve().is_relative_to(source_dir):issue("outside_input_tree",name);return None
        try:return safe_read(p)
        except (ValueError,OSError):
            if not allow_absent:issue("input_missing_or_unreadable",name)
            return None
    def obj(name,allow_absent=False):
        b=raw(name,allow_absent)
        if b is None:return {},None
        try:
            d=json.loads(b)
            if not isinstance(d,dict):raise ValueError()
            return d,digest(b)
        except (ValueError,UnicodeError):issue("invalid_input_json",name);return {},digest(b)
    def publish(name,b):
        p=out/name;p.write_bytes(b);assert safe_read(p)==b
        artifacts[name]=digest(b)
    def pack(name,b):
        zipped=gzip.compress(b,mtime=0);publish(name,zipped)
        assert gzip.decompress(safe_read(out/name))==b
    start,start_ref=obj("start.json",True); final,final_ref=obj("receipt.json",True)
    plan,plan_ref=obj("cases/plan.json",True)
    if not final:incomplete.append("no_terminal_controller_receipt")
    if not start:incomplete.append("no_start_receipt")
    if not plan:incomplete.append("no_selected_case_plan")
    mode=expect or start.get("mode") or final.get("mode")
    if mode not in (*SELECTION,"spot"):raise ValueError("supply_expected_mode_if_start_missing")
    authorized=set(subprocess.check_output(["git","-C",str(repo),"ls-tree","--name-only",commit+":dev-harness"]).decode().splitlines())
    eligible={n for n in authorized if re.fullmatch(r"[a-zA-Z0-9._-]+\.e2e\.js",n)}
    selected=plan.get("selected",[]);capture=plan.get("capture",[])
    valid=lambda z:isinstance(z,list) and all(isinstance(n,str) and n in eligible for n in z)
    denied={n+".e2e.js" for n in """deepseek-live deepseek-tools desktop-bridge-live claude-binary-live
claude-compact-probe-live compact-quality-live prompt-cache-discipline-live artifacts desktop-mcp-smoke privacy-clipboard-copy privacy-mermaid-export""".split()}
    authorized_full=sorted(eligible-denied)
    authorized_full.sort(key=lambda n:not n.endswith(".static.e2e.js"))
    if len(authorized_full)!=660 or sha(enc(authorized_full))!=SELECTION["full"]:issue("current_full_selection_differs")
    if mode=="spot":
        if not explicit or not all(n in authorized_full for n in explicit):raise ValueError("supply_expected_spot_cases")
        expected_selection=sha(enc(list(explicit)))
    else:
        if explicit:raise ValueError("case_only_applies_to_spot")
        expected_selection=SELECTION[mode]
    if plan and (not valid(selected) or sha(enc(selected))!=expected_selection):
        issue("invalid_frozen_selection");selected=[]
    if not valid(capture):issue("invalid_detailed_case_selection");capture=[]
    sr7="docs/optimization-plan/evidence/semantic-retrieval-20261116/sr7-offline-packages-20261204/slim/journeys/package-journeys.json"
    prev=json.loads(subprocess.check_output(["git","-C",str(repo),"show",commit+":"+sr7]))
    ux={r["name"]+".e2e.js":r["harnessGitBlob"] for r in prev["replays"]}
    previous_blobs=dict(ux)
    for n,oid in list(ux.items()):
        actual=subprocess.check_output(["git","-C",str(repo),"rev-parse",commit+":dev-harness/"+n]).decode().strip()
        if n not in eligible:issue("packaged_case_missing")
        ux[n]=actual
    ux["agent-workspace-changes.e2e.js"]=subprocess.check_output(["git","-C",str(repo),"rev-parse",commit+":dev-harness/agent-workspace-changes.e2e.js"]).decode().strip()
    capture=set(capture)|set(ux)
    if selected:pack("selection.json.gz",enc(selected)+b"\n")
    terminal=bool(final)
    if terminal and (not plan or not start):issue("terminal_receipt_missing_prerequisite")
    for row,label in [(start,"start"),(final,"terminal")]:
        if row and (row.get("mode")!=mode or row.get("source")!=commit or row.get("selectedSha256")!=expected_selection
                    or row.get("selectedCount")!=len(selected) or row.get("fullSelectedSha256")!=SELECTION["full"]):
            issue("controller_identity_mismatch",label)
    if start and final:
        for field in ("before","controllerSha256","observerSha256","runnerSha256","nodeSha256","started","python"):
            if start.get(field)!=final.get(field):issue("controller_metadata_changed",field)
    meta=final or start
    provenance={k:meta[k] for k in ("controllerSha256","observerSha256","runnerSha256","nodeSha256") if isinstance(meta.get(k),str) and SHA.fullmatch(meta[k])}
    if meta and len(provenance)!=4:issue("incomplete_controller_identity")
    frozen_ids={k:subprocess.check_output(["git","-C",str(repo),"rev-parse",commit+":"+k]).decode().strip()
        for k in ("ruyi-workbench","ruyi-workbench/app/server.js","ruyi-workbench/semantic-runtime","dev-harness","mcp")}
    if meta and meta.get("gitBindings")!=frozen_ids:issue("recorded_git_bindings_disagree")
    expected_tools={"qualify.py","observe.cjs","focused.cjs","archive-sr8.py"}
    tool_ids=meta.get("toolsBefore",{})
    if meta and (not isinstance(tool_ids,dict) or set(tool_ids)!=expected_tools or not all(isinstance(v,str) and SHA.fullmatch(v) for v in tool_ids.values())):
        issue("invalid_frozen_tool_identities");tool_ids={}
    if meta:
        own=Path(__file__).resolve().parent
        for name in expected_tools:
            p=own/name
            if not p.is_file() or sha(safe_read(p))!=tool_ids.get(name):issue("available_tool_bytes_differ",name)
        if tool_ids.get("qualify.py")!=meta.get("controllerSha256") or tool_ids.get("observe.cjs")!=meta.get("observerSha256"):issue("controller_observer_digest_disagrees")
        runner_bytes=subprocess.check_output(["git","-C",str(repo),"show",commit+":dev-harness/run-all.js"])
        if sha(runner_bytes)!=meta.get("runnerSha256"):issue("frozen_runner_digest_disagrees")
    if terminal and (final.get("toolsAfter")!=tool_ids or start.get("toolsBefore")!=tool_ids):issue("execution_tools_changed")
    if meta and (meta.get("unitGateScheduled") is not (mode=="full") or meta.get("automaticRetry") is not (mode=="full")):issue("mode_and_stage_contract_disagree")
    provenance.update(gitBindings=frozen_ids,externalToolSha256=tool_ids)
    node_version=meta.get("nodeVersion")
    if isinstance(node_version,str) and re.fullmatch(r"v\d+\.\d+\.\d+",node_version):provenance["nodeVersion"]=node_version
    python=meta.get("python")
    if isinstance(python,dict) and isinstance(python.get("sha256"),str) and SHA.fullmatch(python["sha256"]) and re.fullmatch(r"\d+\.\d+\.\d+ (?:32|64)",str(python.get("versionAndBits"))):
        provenance["python"]={k:python[k] for k in ("sha256","versionAndBits")}
    source_tree=subprocess.check_output(["git","-C",str(repo),"rev-parse",commit+"^{tree}"]).decode().strip()
    tracked_expected=set(subprocess.check_output(["git","-C",str(repo),"ls-tree","-rz","--name-only",commit]).decode().strip("\0").split("\0"))
    snaps={}
    for stage in ("before","after"):
        b=raw(stage+"-tracked.json.gz",True); snap=meta.get(stage,{})
        if b is None:
            if terminal or (start and stage=="before"):issue("missing_tracked_snapshot",stage)
            continue
        try:
            unpacked=gzip.decompress(b);rows=json.loads(unpacked);value=digest(unpacked)
            valid_rows=all(isinstance(r,list) and len(r)==3 and isinstance(r[0],str) and isinstance(r[1],int) and r[1]>=0 and isinstance(r[2],str) and SHA.fullmatch(r[2]) for r in rows)
            matches=valid_rows and len(rows)==len(tracked_expected) and {r[0] for r in rows}==tracked_expected and snap.get("head")==commit and snap.get("tree")==source_tree and snap.get("actualContentsSha256")==value["sha256"] and snap.get("trackedCount")==len(rows)
            snaps[stage]={"raw":digest(b),"decoded":value,"count":len(rows),"matchesController":matches,"clean":snap.get("trackedClean") is True}
            if not matches and (terminal or stage=="before"):issue("tracked_snapshot_disagrees",stage)
        except (ValueError,OSError,TypeError,EOFError):issue("invalid_tracked_snapshot",stage)
    if terminal and ("before" not in snaps or "after" not in snaps or not meta.get("unchanged") or snaps["before"]["decoded"]!=snaps["after"]["decoded"] or not all(s["clean"] for s in snaps.values())):issue("frozen_input_not_verified")
    selected_counts=Counter(selected)
    compact=raw("last-run.log",True)
    occurrence_map=defaultdict(list); occurrence_status=defaultdict(list)
    if compact is not None:
        for line in compact.decode("utf-8-sig","replace").splitlines():
            hit=re.fullmatch(STATUS+r"\t(\d+)ms\t([\w.-]+\.e2e\.js)",line)
            if not hit or hit[3] not in selected_counts:continue
            name=hit[3];slot=len(occurrence_status[name])+1;occurrence_status[name].append(hit[1])
            first=len(occurrence_map[name])+1;occurrence_map[name].append((slot,None,hit[1]))
            if mode=="full" and hit[1] in ("FLAKY_PASS","FAIL"):occurrence_map[name].append((slot,first,hit[1]))
    journal=raw("cases/children.ndjson",True); seen=Counter(); attempts=[];projections={}
    consumed=Counter(); pending={}; projected=Projection(repo,commit)
    if journal is not None:
        if terminal and sha(journal)!=final.get("childLogSha256"):issue("journal_digest_mismatch")
        lines=journal.splitlines(keepends=True)
        for n,line in enumerate(lines,1):
            loc="ledger-row-"+str(n)
            try:
                row=json.loads(line)
                name=row["file"]; attempt=row["attempt"]; code=row["code"];signal=row["signal"]
                if not isinstance(name,str) or name not in selected_counts or type(attempt) is not int or attempt<=0:raise ValueError()
                if type(code) is not int and code is not None:raise ValueError()
                if signal is not None and signal not in SIGNALS:raise ValueError()
                if not safe_stamp(row["started"]) or not safe_stamp(row["finished"]):raise ValueError()
                if attempt!=seen[name]+1:raise ValueError()
                streams=row["streams"]
            except (ValueError,TypeError,KeyError,UnicodeError):
                if not terminal and n==len(lines) and not line.endswith(b"\n"):incomplete.append("trailing_uncommitted_journal_row")
                else:issue("invalid_child_journal_row",loc)
                continue
            seen[name]+=1
            retry_of=pending.pop(name,None) if mode=="full" else None
            disposition=None
            if attempt<=len(occurrence_map[name]):
                slot,retry_of,disposition=occurrence_map[name][attempt-1]
            else:
                slot=consumed[name]+int(retry_of is None)
            if retry_of is None:consumed[name]+=1
            failure=code!=0 or bool(signal) or (disposition in ("FAIL","FLAKY_PASS") and retry_of is None)
            if mode=="full" and failure and retry_of is None:pending[name]=attempt
            ident=name+"."+str(attempt)
            result={"case":name,"attempt":attempt,"scheduledOccurrence":slot,"retryOf":retry_of,"runnerScheduledVerdict":disposition,"exit":code,"signal":signal,
                    "started":row["started"],"finished":row["finished"],"streams":{}}
            if slot>selected_counts[name]:issue("too_many_unscheduled_attempts",ident)
            for stream in ("stdout","stderr"):
                fname=ident+"."+stream
                src=streams.get(stream,{}) if isinstance(streams,dict) else {}
                if not isinstance(src,dict) or src.get("file")!=fname:issue("invalid_stream_binding",fname);continue
                data=raw("cases/"+fname)
                if data is None:continue
                actual=digest(data); ok=actual["bytes"]==src.get("bytes") and actual["sha256"]==src.get("sha256")
                if not ok:issue("child_stream_digest_mismatch",fname)
                if src.get("end") is not True:
                    if terminal:issue("child_stream_eof_not_observed",fname)
                    else:incomplete.append("child_stream_without_eof")
                rows,metrics,line_count=projected.stream(data,name)
                skips=metrics.get("SKIP",0);approx=metrics.get("mention",0)
                source_lines=re.split(r"\r?\n",data.decode("utf8","replace"))
                strong=sum(bool(re.match(r"^[\s\ufeff]*(?:\[SKIP\]|SKIP(?![a-zA-Z0-9_]))",s,re.I)) for s in source_lines)
                mentions=sum(bool(re.search(r"\bskip(?:ped)?\b|跳过",s,re.I|re.ASCII)) for s in source_lines)
                if src.get("skipLines")!=strong or src.get("skipMentionLinesForReview")!=mentions:issue("child_skip_accounting_mismatch",fname)
                result["streams"][stream]={**actual,"end":src.get("end") is True,"matchesRecordedSha256":ok,"lines":line_count,"assertions":metrics,
                        "reportedSkipLines":strong,"skipMentionLinesForReview":mentions}
                if name in capture or failure or retry_of or mentions:
                    # Dynamic text is withheld; selected public labels are bound to frozen source lines.
                    projected_text="line\tstatus\tharness_source_line\tpublished_check_label\n"+"".join(f"{ln}\t{mark}\t{anchor or '-'}\t{label or '-'}\n" for ln,mark,anchor,label in rows)
                    projections[fname+".tsv"]=projected_text.encode()
            attempts.append(result)
    elif terminal and final.get("observedExecutions"):issue("missing_child_journal")
    if terminal and journal is not None and (final.get("observedExecutions")!=len(attempts) or final.get("observedUniqueCases")!=len(seen)):issue("terminal_observer_totals_disagree")
    raw_inputs={"start":start_ref,"terminal":final_ref,"plan":plan_ref,"journal":digest(journal) if journal is not None else None}
    summaries={}; runner_rows=[]; timeout_names=set()
    for filename in ("stdout.log","stderr.log","last-run.log","last-unit-run.log"):
        b=raw(filename,True)
        if b is None:
            if terminal and (filename in ("stdout.log","stderr.log") or filename in meta.get("copiedRunnerLogs",{})):issue("missing_runner_artifact",filename)
            continue
        raw_inputs[filename]=digest(b)
        if terminal:
            if filename in ("stdout.log","stderr.log"):
                v=meta.get(filename.split(".")[0],{})
                if digest(b)!={k:v.get(k) for k in ("bytes","sha256")} or v.get("end") is not True:issue("runner_stream_eof_or_digest_mismatch",filename)
            elif meta.get("copiedRunnerLogs",{}).get(filename)!=sha(b):issue("original_runner_log_digest_mismatch",filename)
        text=b.decode("utf-8-sig","replace")
        summaries[filename]=runner_summary(text)
        if filename=="stdout.log":
            for line in text.splitlines():
                timing=re.fullmatch(r"=== ([A-Za-z0-9._-]+\.e2e\.js) \(TIMEOUT\) ===",line)
                if timing and timing[1] in selected_counts:timeout_names.add(timing[1])
        if filename=="last-run.log":
            for line in text.splitlines():
                m=re.fullmatch(STATUS+r"\t(\d+)ms\t([\w.-]+\.e2e\.js)",line)
                if m and m[3] in selected_counts:runner_rows.append((m[1],int(m[2]),m[3]))
    pack("attempts.ndjson.gz",b"".join(enc(a)+b"\n" for a in attempts))
    if projections:
        fn=out/"case-log-indexes.zip"
        with zipfile.ZipFile(fn,"x") as z:
            for name,b in sorted(projections.items()):
                item=zipfile.ZipInfo(name,(1980,1,1,0,0,0));item.compress_type=zipfile.ZIP_DEFLATED
                item.external_attr=0o100644 << 16;z.writestr(item,b)
        with zipfile.ZipFile(fn) as z:
            assert z.testzip() is None and set(z.namelist())==set(projections) and all(z.read(name)==b for name,b in projections.items())
        artifacts[fn.name]=digest(fn.read_bytes())
    if runner_rows:pack("runner-cases.tsv.gz","".join(f"{status}\t{ms}ms\t{name}\n" for status,ms,name in runner_rows).encode())
    runner_exit=meta.get("runnerExitCode") if terminal else None
    if type(runner_exit) is not int and terminal:issue("invalid_runner_exit");runner_exit=None
    rollup=summaries.get("stdout.log",{}).get("cases") or summaries.get("last-run.log",{}).get("cases")
    unit=summaries.get("last-unit-run.log",{}).get("unit") or summaries.get("stdout.log",{}).get("unit") or {}
    if rollup:
        if rollup["ran"]!=sum(rollup[x] for x in ["pass","fail","knownFail"]) or rollup["flaky"]>rollup["pass"]:issue("invalid_runner_summary")
        if rollup["ran"]!=len(selected) or (runner_rows and Counter(n for _,_,n in runner_rows)!=selected_counts):issue("runner_selection_count_mismatch")
        if runner_rows:
            by_status=Counter(st for st,ms,n in runner_rows)
            if by_status["FAIL"]!=rollup["fail"] or by_status["FLAKY_PASS"]!=rollup["flaky"] or by_status["KNOWN_FAIL"]!=rollup["knownFail"] or by_status["UNEXPECTED_PASS"]!=rollup["unexpectedPass"] or by_status["PASS"]+by_status["FLAKY_PASS"]+by_status["UNEXPECTED_PASS"]!=rollup["pass"]:issue("runner_case_verdict_totals_disagree")
            if terminal and seen!=Counter({name:len(entries) for name,entries in occurrence_map.items()}):issue("runner_retry_count_and_journal_disagree")
        if terminal and consumed!=selected_counts:issue("observer_did_not_cover_all_reported_cases")
        if terminal and ((runner_exit==0 and rollup["fail"]) or (runner_exit==1 and not rollup["fail"])):issue("runner_exit_disagrees_with_fail_count")
    if terminal and runner_exit==0 and (not rollup or len(runner_rows)!=len(selected)):issue("missing_complete_runner_summary")
    lines=["runner_exit="+("unknown" if runner_exit is None else str(runner_exit)),
        "complete_runner_summary="+("present" if rollup else "absent")]
    if rollup:lines += ["runner."+k+"="+str(v) for k,v in rollup.items()]
    lines += ["unit."+k+"="+str(v) for k,v in unit.items()]
    publish("runner-summary.txt",("\n".join(lines)+"\n").encode())
    observed_unit=("unit-log-captured" if "last-unit-run.log" in raw_inputs else ("scheduled-without-unit-log" if mode=="full" else "not-run"))
    if terminal and meta.get("unitStageObserved")!=observed_unit:issue("unit_stage_record_disagrees")
    if terminal and mode!="full" and (unit or "last-unit-run.log" in raw_inputs):issue("unexpected_unrequested_unit_stage")
    done_state=("incomplete_observation" if not terminal else
                "unit_gate_failed" if unit.get("fail",0) and not rollup else
                "case_regression_failed" if rollup and rollup["fail"] else
                "runner_completed" if runner_exit==0 and rollup else "runner_stopped_before_verdict")
    if hint and not terminal:incomplete.append("interruption_reported_by_operator")
    bad=[a for a in attempts if a["exit"]!=0 or a["signal"] or (a["runnerScheduledVerdict"] in ("FLAKY_PASS","FAIL") and a["retryOf"] is None)]
    fail_kind=lambda a: ("assertion_failure_observed" if any(v.get("assertions",{}).get("FAIL") or v.get("assertions",{}).get("suiteFail") for v in a["streams"].values()) else "nonzero_exit_or_signal_without_assertion_evidence" if a["exit"]!=0 or a["signal"] else "runner_observed_failure_despite_zero_child_exit")
    output={"schema":1,"source":commit,"testedTree":source_tree,"mode":mode,"selectionSha256":sha(enc(selected)) if selected else None,
            "selected":len(selected),"provenance":provenance,"rawLocalInputs":raw_inputs,"snapshotVerification":snaps,
            "run":{"state":done_state,"unitStage":observed_unit,"automaticRetry":mode=="full","scope":"formal-complete-660" if mode=="full" else ("explicit-diagnostics-only" if mode=="spot" else "independent-13-cases-15-executions"),"runnerExitCode":runner_exit,"started":safe_stamp(meta.get("started")),"finished":safe_stamp(meta.get("finished")),
            "runnerStreamsEnded":{k:(meta.get(k,{}).get("end") is True if terminal else None) for k in ("stdout","stderr")},
            "summaries":summaries,"observedExecutions":len(attempts),"uniqueObserved":len(seen),
            "scheduledOccurrencesObserved":sum(consumed.values()),"automaticRetriesObserved":sum(a["retryOf"] is not None for a in attempts),
            "casesWithObservedTerminalRunnerTimeout":sorted(timeout_names),
            "failedAttempts":[{"case":a["case"],"attempt":a["attempt"],"class":fail_kind(a)} for a in bad],
            "casesReportingConditionalSkips":sorted({a["case"] for a in attempts if any(v["reportedSkipLines"] for v in a["streams"].values())}),
            "casesMentioningSkipForReview":sorted({a["case"] for a in attempts if any(v["skipMentionLinesForReview"] for v in a["streams"].values())}),
            "missingScheduledOccurrences":sum(max(0,n-consumed[k]) for k,n in selected_counts.items()),
            "pendingFailureWithoutObservedRetry":sorted(pending),"incompleteObservations":sorted(set(incomplete))},
            "archive":{"integrity":"failed" if issues else "verified","sourceReadbackIssues":issues,"rawChildStreamsReadAndCompared":sum(len(a["streams"]) for a in attempts),
            "projection":"Source line ordinals and optional public assertion labels are retained only when the complete label matches a literal in the frozen harness. Dynamic or unknown text is withheld; complete original local streams are bound by exact SHA-256 and length.",
            "artifacts":artifacts}}
    output["experienceCases"]={"previousPackageJourneyReceipt":sr7,"cases":[{"case":n,"harnessGitBlob":oid,
        "previousPackageHarnessGitBlob":previous_blobs.get(n),"unchangedFromPreviousPackageHarness":(oid==previous_blobs[n] if n in previous_blobs else None),
        "selected":n in selected_counts,"scope":"additional sibling-workspace workflow regression" if n=="agent-workspace-changes.e2e.js" else "named fixture in the SR7 package journey",
        "attempts":[{"attempt":a["attempt"],"scheduledOccurrence":a["scheduledOccurrence"],"retryOf":a["retryOf"],"exit":a["exit"],"signal":a["signal"],
            "stdoutIndex":n+"."+str(a["attempt"])+".stdout.tsv","stderrIndex":n+"."+str(a["attempt"])+".stderr.tsv"} for a in attempts if a["case"]==n]}
        for n,oid in sorted(ux.items())]}
    (out/"receipt.json").write_bytes(pretty(output))
    assert json.loads(safe_read(out/"receipt.json"))==output and all(digest(safe_read(out/k))==v for k,v in artifacts.items())
    return output

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--input",type=Path,required=True);ap.add_argument("--out",type=Path,required=True)
    ap.add_argument("--repo",type=Path,required=True);ap.add_argument("--expect-mode",choices=[*SELECTION,"spot"]);ap.add_argument("--commit",required=True);ap.add_argument("--case",action="append",default=[])
    ap.add_argument("--interruption-reported",action="store_true",help="Explicit operator observation, separately tracked from a natural runner exit.")
    ns=ap.parse_args()
    try:
        result=archive(ns.input,ns.out,ns.repo,ns.commit,ns.expect_mode,ns.interruption_reported,ns.case)
        print(json.dumps({"run":result["run"]["state"],"runnerExit":result["run"]["runnerExitCode"],"archive":result["archive"]["integrity"],"issues":result["archive"]["sourceReadbackIssues"]}))
        sys.exit(0 if result["archive"]["integrity"]=="verified" else 2)
    except (OSError,ValueError,KeyError,TypeError,AssertionError,subprocess.SubprocessError) as exc:
        print("Archive failed before a verified receipt was produced: "+type(exc).__name__,file=sys.stderr);sys.exit(3)
