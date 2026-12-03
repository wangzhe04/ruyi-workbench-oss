"""Capture the synthetic journals and reproduce the per-request SR6 stage analysis."""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
from statistics import median

HERE = Path(__file__).resolve().parent
RUNS = ("control", "natural-a", "natural-b")
JOURNALS = ("queries", "stages", "worker", "phases")
BINDING = json.loads((HERE.parent / "sr6-slim-soak-20261203" / "package-binding.json").read_bytes())
HEX = re.compile(r"[0-9a-f]{64}")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


PACKAGE = {"serverSha256": "app/server.js", "nodeSha256": "runtime/node/node.exe",
           "workerSha256": "resources/gemma2/embeddinggemma2-live-worker.cjs",
               "portableLockSha256": "resources/gemma2/portable-lock.json"}


def validate_receipt(info, processes):
    for key, path in PACKAGE.items():
        require(info[key] == BINDING["runtimeBindings"][path], "changed packaged member " + path)
    require(info["distinctModelFingerprints"] == [BINDING["expectedModelFingerprint"]], "model fingerprint")
    require(info["serviceExit"] == {"code": 0, "signal": None}, "service exit")
    require(all(not info[k] for k in ("remainingOriginalIdentities", "remainingResidentHomes", "remainingOwnerReceipts")), "residue")
    require(len(processes) == 2 and processes[0]["pid"] == processes[1]["parent"], "process identities")


def capture(folder, target):
    raw = {key: (folder / (key + ".jsonl")).read_bytes() for key in JOURNALS}
    summary = (folder / "summary.json").read_bytes()
    info = json.loads(summary)
    validate_receipt(info, info["originals"])
    record = {key: [json.loads(line) for line in data.splitlines()] for key, data in raw.items()}
    for item in record["worker"]:
        if item["event"] == "start":
            item["homeSha256"] = sha(item.pop("home").encode())
    record["sourceSha256"] = {**{key: sha(data) for key, data in raw.items()}, "summary": sha(summary)}
    record["capture"] = {key: info[key] for key in (*PACKAGE, "distinctModelFingerprints", "stageCapture",
                         "serviceExit", "remainingOriginalIdentities", "remainingResidentHomes", "remainingOwnerReceipts")}
    record["capture"]["identities"] = [{k: p[k] for k in ("pid", "parent", "created")} for p in info["originals"]]
    archive = json.dumps(record, separators=(",", ":"), ensure_ascii=True).encode()
    require(not re.search(rb'(?i:Bearer\s+|[A-Z]:[\\/]|\\\\Users\\\\|/Users/|/home/|raincoats|"(?:token|apiKey|password|texts|vectors|commandLine|authorization)"\s*:)', archive), "unexpected raw content")
    with target.open("xb") as f:
        with gzip.GzipFile(filename="", mode="wb", compresslevel=9, fileobj=f, mtime=0) as compressed:
            compressed.write(archive)


def by_hash(rows, label):
    result = {}
    for row in rows:
        key = row["hash"]
        require(HEX.fullmatch(key) and key not in result, "invalid or duplicate " + label)
        result[key] = row
    return result


def durations(values):
    ordered = sorted(values)
    return {"n": len(values), "medianMs": round(median(ordered), 3),
            "p95Ms": round(ordered[math.ceil(.95 * len(ordered)) - 1], 3)} if ordered else {"n": 0}


def timeline(worker, info):
    starts = [r for r in worker if r["event"] == "start"]
    ends = [r for r in worker if r["event"] == "close"]
    pid = info["identities"][1]["pid"]
    require(len(starts) == len(ends) == 1 and ends[0]["code"] == 0, "worker lifetime")
    require(all(r["pid"] == pid for r in worker), "wrong worker")
    inputs, replies, matches = {}, {}, defaultdict(list)
    for row in worker:
        if row["event"] == "input":
            require(row["id"] not in inputs, "duplicate worker input")
            inputs[row["id"]] = row
        elif row["event"] == "reply" and row.get("id") is not None:
            key = row["id"]
            require(key in inputs and key not in replies, "unpaired worker reply")
            replies[key] = row
            send = inputs[key]
            require(int(send["monoNs"]) <= int(row["monoNs"]), "inverted worker interval")
            if row.get("ok"):
                require(row["fingerprint"] == BINDING["expectedModelFingerprint"] and row["valid"] and
                        row["vectorCount"] == len(send["hashes"]) == len(row["vectorHashes"]), "vector contract")
            else:
                require(row.get("ok") is False and row["vectorCount"] == 0 and not row["vectorHashes"], "failed worker reply shape")
            if send["role"] == "query":
                for digest in send["hashes"]:
                    matches[digest].append((send, row))
    require(inputs.keys() == replies.keys(), "outstanding worker input")
    return matches
def classify(events):
    # A local slice may expire and later recover. Use only the final scoring
    # attempt, or the later branch that actually changed the returned status.
    http = next(e for e in reversed(events) if e["stage"] == "result.http")
    if http.get("status") != "timeout":
        return "non-timeout/" + str(http.get("status"))
    if http.get("reason") == "deadline" and any(e["stage"] == "decision.outer-timeout" for e in events):
        return "decision.outer-timeout"
    last_begin = max((i for i, e in enumerate(events) if e["stage"] == "score.begin"), default=0)
    attempt = events[last_begin:]
    for e in reversed(attempt):
        if e["stage"] in ("decision.verify-timeout", "decision.verify-incomplete", "decision.score-source-timeout"):
            return e["stage"] + ("/" + e["guard"] if "guard" in e else "")
    completed = [e for e in attempt if e["stage"] == "score.end"]
    if not completed or completed[-1].get("status") != "timeout":
        return "unresolved"
    for e in reversed(attempt):
        if e["stage"].startswith("decision.") or e["stage"] == "deadline.score-prepare":
            return e["stage"] + ("/" + e["role"] if "role" in e else "")
    for stage in ("runtime.reply", "encode.end", "query.joined"):
        for e in reversed(attempt):
            if e["stage"] == stage and e.get("status") in ("timeout", "soft-timeout"):
                return stage + "/" + e["status"]
    return "score.end/timeout-origin-unresolved"


def verification_timeouts(cases):
    timing = defaultdict(list)
    decisions, score_states = Counter(), Counter()
    for case in cases:
        if not case["validVectorBeforeEnd"] or case["state"] != "200/timeout/partial":
            continue
        decisions[case["branch"]] += 1
        seen = {e["stage"]: e for e in case["events"]}
        score_states[seen.get("score.end", {}).get("status", "unobserved")] += 1
        verification = seen.get("verify.sources")
        policy = seen.get("verify.policy")
        decision = seen.get("decision.verify-incomplete") or seen.get("decision.verify-timeout")
        if not verification or not decision:
            continue
        when = decision["sinceClientStartMs"]
        timing["verificationStartToDecisionMs"].append(when - verification["sinceClientStartMs"])
        timing["remainingOuterBudgetAtDecisionMs"].append(decision["outerRemainingMs"])
        timing["validVectorToHttpEndMs"].append(case["httpMs"] - case["workerReplyAfterStartMs"])
        if policy and verification["sinceClientStartMs"] <= policy["sinceClientStartMs"] <= when:
            timing["verificationStartToPolicyMs"].append(policy["sinceClientStartMs"] - verification["sinceClientStartMs"])
            timing["policyToDecisionMs"].append(when - policy["sinceClientStartMs"])
    return {"branches": dict(decisions), "lastScoreStatus": dict(score_states), "stages": {k: {"n": len(v), "min": round(min(v), 3),
            "median": round(median(v), 3), "max": round(max(v), 3)} for k, v in timing.items()}}


def profile_run(record, mode):
    clients = by_hash(record["queries"], "client query")
    # Warmup can legitimately send the same query more than once before the fixture settles.
    measured = [r for r in record["stages"] if r["hash"] in clients]
    traces = by_hash(measured, "service trace")
    require(clients.keys() == traces.keys(), "trace coverage")
    info = record["capture"]
    validate_receipt(info, info["identities"])
    require(info["stageCapture"]["measuredRequests"] == len(clients), "measured request count")
    matches = timeline(record["worker"], info)
    times, states, slot_keys = defaultdict(list), Counter(), set()
    examples, controls = [], []
    verified = 0
    spans = (("http.begin", "score.begin"), ("verify.sources", "verify.coverage"),
             ("verify.coverage", "verify.policy"), ("verify.policy", "result.index"),
             ("result.index", "result.http"))
    phases = {p["name"]: p for p in record["phases"]}
    phase_outcomes = {name: Counter() for name in phases}
    expected = ([(1, 5000), (1, 5000)] if mode == "control" else
                [(1, 60000), (2, 240000), (4, 120000)] if mode != "long" else
                [(n, 120000) for _ in range(6) for n in (0, 1, 2, 4, 0)])
    require([(p["lanes"], p["durationMs"]) for p in phases.values()] == expected, "phase plan")
    require(len(phases) == len(record["phases"]), "duplicate phase")
    slots = 2 if mode == "control" else sum(n * ms // 1000 for n, ms in expected)
    for key, client in clients.items():
        trace = traces[key]
        events = trace["events"]
        names = [e["stage"] for e in events]
        start, end = int(client["startMonoNs"]), int(client["endMonoNs"])
        clock = [int(e["monoNs"]) for e in events]
        require(clock == sorted(clock) and start <= clock[0] <= end and
                names[0] == "http.begin" and names[-1] == "http.finish" and not trace["closedEarly"], "service clock")
        require(trace["http"] == client["http"], "HTTP mismatch")
        phase = phases[client["phase"]]
        require(int(phase["beginMonoNs"]) <= start < end <= int(phase["endMonoNs"]), "phase interval")
        slot = (client["phase"], client["lane"], client["slot"])
        require(slot not in slot_keys and 0 <= slot[1] < phase["lanes"] and 0 <= slot[2] < phase["durationMs"] // 1000, "slot")
        slot_keys.add(slot)
        positions = defaultdict(list)
        for event in events:
            positions[event["stage"]].append(event)
        require(len(positions["request.budget"]) == 1 and positions["request.budget"][0]["budgetMs"] == 15000, "outer budget")
        require(all(int(e["monoNs"]) <= end for e in events if e["stage"] != "http.finish"), "stage after client finish")
        require(positions["result.http"] and positions["result.http"][-1].get("status") == client["status"], "status mismatch")
        injected = [n for n in names if n.startswith("control.")]
        if injected:
            require(injected == ["control.verify-wait.begin", "control.verify-wait.end"], "control marker")
            controls.append(key)
        state = f'{client["http"]}/{client["status"]}/{client["coverage"]}'
        states[state] += 1
        phase_outcomes[client["phase"]][state] += 1
        times["client HTTP"].append((end - start) / 1e6)
        pairs = matches.get(key, [])
        require(len(pairs) <= 1, "query hash reused in worker")
        send = reply = None
        valid = False
        if pairs:
            send, reply = pairs[0]
            wire_start, wire_end = int(send["monoNs"]), int(reply["monoNs"])
            require(wire_start >= start, "premature wire input")
            valid = reply.get("ok") is True and wire_end <= end
            service_sends = [e for e in positions["runtime.send"] if str(e.get("id")) == str(send["id"]) and e.get("role") == "query"]
            require(len(service_sends) == 1 and int(service_sends[0]["monoNs"]) <= wire_start, "service/worker ID or clock mismatch")
            if valid:
                verified += 1
                for name, a, b in (("client start to query input", start, wire_start),
                                   ("query input to valid vector", wire_start, wire_end),
                                   ("valid vector to client end", wire_end, end)):
                    times[name].append((b - a) / 1e6)
        if state == "200/ready/complete":
            require(valid, "complete status missing timely query vector")
        else:
            checkpoints = {"request.budget", "query.accepted", "score.end", "verify.sources", "verify.coverage",
                           "verify.policy", "result.index", "result.http"}
            selected = [e for e in events if e["stage"] in checkpoints or
                        e["stage"].startswith(("deadline.", "decision.", "control."))]
            # Complete timestamped service traces remain in the compressed journals.
            details = [{k: v for k, v in e.items() if k != "monoNs"} |
                       {"sinceClientStartMs": round((int(e["monoNs"]) - start) / 1e6, 3)} for e in selected]
            examples.append({"hash": key, "phase": client["phase"], "lane": client["lane"], "slot": client["slot"],
                             "state": state, "httpMs": round((end - start) / 1e6, 3),
                             "workerId": send["id"] if send else None,
                             "wireReply": ("valid" if reply.get("ok") else reply.get("reason", "error")) if reply else None,
                             "runtimeReplies": [{k: e.get(k) for k in ("role", "status", "remainingMs")} for e in positions["runtime.reply"]], "validVectorBeforeEnd": valid,
                             "inputAfterStartMs": round((wire_start - start) / 1e6, 3) if send else None,
                             "workerReplyAfterStartMs": round((wire_end - start) / 1e6, 3) if reply else None,
                             "branch": classify(events), "events": details})
        for a, b in spans:
            if len(positions[a]) == len(positions[b]) == 1:
                delta = int(positions[b][0]["monoNs"]) - int(positions[a][0]["monoNs"])
                if delta >= 0:
                    times[a + " to " + b].append(delta / 1e6)
    if mode == "control":
        require(controls == [info["stageCapture"]["positiveControlHash"]] and len(examples) == 1 and
                examples[0]["hash"] == controls[0] and examples[0]["validVectorBeforeEnd"] and
                examples[0]["branch"] == "decision.verify-timeout/verify", "positive control")
    else:
        require(not controls and "positiveControlHash" not in info["stageCapture"], "natural workload changed")
    require(len(clients) > 0 and len(clients) <= slots, "offered slots")
    for key, phase in phases.items():
        require((sum(phase_outcomes[key].values()) > 0) == (phase["lanes"] > 0), "empty active phase or idle requests")
    first, last = record["phases"][0], record["phases"][-1]
    elapsed = (int(last["endMonoNs"]) - int(first["beginMonoNs"])) / 1e9
    return {"elapsedPhaseSeconds": round(elapsed, 3), "phases": {name: dict(outcomes) for name, outcomes in phase_outcomes.items()},
            "requests": len(clients), "nominalSlots": slots, "unissuedSlots": slots - len(clients),
            "states": dict(states), "timelyValidVectors": verified,
            "timingMs": {name: durations(v) for name, v in times.items()}, "injectedRequests": len(controls),
            "partialBranches": dict(Counter(e["branch"] for e in examples)),
            "validVectorTimeouts": verification_timeouts(examples),
            "partialWithValidVector": sum(e["validVectorBeforeEnd"] and e["state"] == "200/timeout/partial" for e in examples), "partials": examples}


def collect_identity(record, bindings, identities):
    summary = record["capture"]
    receipt = summary["stageCapture"]
    tools = (receipt["runnerSha256"], receipt["probeSha256"])
    require(all(HEX.fullmatch(d) for d in tools), "instrumentation digest")
    bindings.add(tools)
    for process in summary["identities"]:
        identity = (process["pid"], process["created"])
        require(identity not in identities, "reused original process")
        identities.add(identity)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture", nargs=2, type=Path, metavar=("RAW_FOLDER", "NEW_GZIP"))
    parser.add_argument("--dir", type=Path, default=HERE)
    args = parser.parse_args()
    if args.capture:
        capture(*args.capture)
        return
    reads, bindings, identities = {}, set(), set()
    for mode in RUNS:
        with gzip.open(args.dir / (mode + ".json.gz"), "rb") as f:
            record = json.load(f)
            reads[mode] = profile_run(record, mode)
            collect_identity(record, bindings, identities)
    if not any(reads[mode]["partialWithValidVector"] for mode in RUNS if mode != "control"):
        with gzip.open(args.dir / "long.json.gz", "rb") as f:
            record = json.load(f)
            reads["long"] = profile_run(record, "long")
            collect_identity(record, bindings, identities)
    else:
        require(not (args.dir / "long.json.gz").exists(), "unplanned long run")
    require(len(bindings) == 1, "instrumentation changed across trials")
    print(json.dumps(reads, indent=2))


if __name__ == "__main__":
    main()
