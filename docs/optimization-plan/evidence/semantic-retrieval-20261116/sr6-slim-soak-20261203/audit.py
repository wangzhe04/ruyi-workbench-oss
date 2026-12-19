"""Recalculate the SR6 soak from its archived journals. Run: python -B audit.py"""
from collections import Counter, defaultdict
from datetime import datetime
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
from statistics import median
import sys


ROLES = ("service", "model")
MEMORY = ("privateCommitBytes", "workingSetBytes")
RECORDS = ("phases", "samples", "queries", "worker")
PACKAGE_FILES = {
    "serverSha256": "app/server.js",
    "nodeSha256": "runtime/node/node.exe",
    "portableLockSha256": "resources/gemma2/portable-lock.json",
    "workerSha256": "resources/gemma2/embeddinggemma2-live-worker.cjs",
}
NS = 1_000_000_000


def check(ok, label):
    if not ok:
        raise ValueError(label)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def utc(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def percentile(values, fraction):
    return sorted(values)[math.ceil(len(values) * fraction) - 1] if values else None


def request_state(row):
    if row.get("error"):
        return row["error"]
    return "/".join("" if row.get(k) is None else str(row[k]) for k in ("http", "status", "coverage"))


def worker_requests(wire, summary, before):
    service, model = summary["originals"]
    start, = [w for w in wire if w["event"] == "start"]
    close, = [w for w in wire if w["event"] == "close"]
    check(start == wire[0] and close == wire[-1], "worker lifetime does not span the journal")
    check(all(int(a["monoNs"]) <= int(b["monoNs"]) for a, b in zip(wire, wire[1:])), "worker clock regressed")
    check(start["homeSha256"] == before["ownerHomeTokenSha256"], "worker home differs from registration")
    check(summary["workerStarts"] == [start] and summary["workerCloses"] == [close], "worker lifetime mismatch")
    check(int(model["parent"]) == service["pid"] != model["pid"], "worker parent mismatch")
    fp, = summary["distinctModelFingerprints"]
    check(re.fullmatch(r"sha256:[a-f0-9]{64}", fp), "unexpected fingerprint")
    inputs, replies = {}, {}
    for event in wire:
        check(event["pid"] == model["pid"], "worker PID changed")
        key = event.get("id")
        if event["event"] == "input":
            check(key and key not in inputs and event["role"] in ("query", "document"), "unexpected input")
            inputs[key] = event
        elif event["event"] == "reply" and key:
            check(key in inputs and key not in replies, "unmatched or duplicate worker reply")
            check(int(inputs[key]["monoNs"]) <= int(event["monoNs"]), "worker reply precedes input")
            replies[key] = event
    physical = defaultdict(list)
    for key, reply in replies.items():
        if not reply.get("ok"):
            continue
        req = inputs[key]
        check(reply["fingerprint"] == fp and reply["valid"], "invalid model fingerprint or vector")
        count = reply["vectorCount"]
        check(len(req["hashes"]) == count == len(reply["vectorHashes"]) > 0, "invalid vector count")
        check(all(re.fullmatch(r"[0-9a-f]{64}", h) for h in reply["vectorHashes"]), "invalid vector hash")
        if req["role"] == "query":
            for h in req["hashes"]:
                physical[h].append((int(req["monoNs"]), int(reply["monoNs"])))
    return list(inputs.values()), physical, len(inputs.keys() - replies.keys())


def http_results(rows, physical):
    states = Counter(request_state(q) for q in rows)
    full = matched = 0
    for q in rows:
        start, end = int(q["startMonoNs"]), int(q["endMonoNs"])
        check(start <= end and math.isfinite(q["ms"]) and q["ms"] >= 0, "invalid HTTP duration")
        windows = physical[q["hash"]]
        within = len(windows) == 1 and start <= windows[0][0] <= windows[0][1] <= end
        matched += within
        if request_state(q) == "200/ready/complete":
            check(within, "complete HTTP response lacks one original in-window query vector")
            full += 1
    return {"requests": len(rows), "states": dict(sorted(states.items())),
            "completeWithPhysicalQuery": full, "anyStatusWithPhysicalQuery": matched,
            "p95Ms": percentile([q["ms"] for q in rows], 0.95)}


def check_cadence(rows, phase):
    # The controller assigns a lane's next slot only after its last response. Missed slots are not retries.
    start, end = int(phase["beginMonoNs"]), int(phase["endMonoNs"])
    lanes = phase["lanes"]
    last = {}
    lags, differences = [], []
    events = []
    for q in sorted(rows, key=lambda q: int(q["startMonoNs"])):
        lane, slot = q["lane"], q["slot"]
        began, ended = int(q["startMonoNs"]), int(q["endMonoNs"])
        check(0 <= lane < lanes and 0 <= slot < 120, "request outside scheduled lane slots")
        prev_slot, prev_end = last.get(lane, (-1, start))
        check(prev_slot < slot and start <= prev_end <= began <= ended <= end, "overlapping lane or repeated slot")
        last[lane] = slot, ended
        lag = (began - start) / 1_000_000 - 1000 * slot
        # setTimeout uses whole milliseconds, and its origin is read just after phase begin.
        check(lag >= -2 and (began - start) / NS < 120.002, "query issued before its slot or after phase horizon")
        lags.append(lag)
        differences.append(abs(q["ms"] - (ended - began) / 1_000_000))
        if ended > began:
            events.extend(((began, 1), (ended, -1)))
    active = peak = 0
    for _, change in sorted(events):
        active += change
        peak = max(peak, active)
    check(peak <= lanes and (not lanes or len(last) == lanes), "offered lane count mismatch")
    return {"unissuedSlots": lanes * 120 - len(rows), "peakConcurrentHTTP": peak,
            "minSlotStartLagMs": round(min(lags), 3) if lags else None,
            "maxSlotStartLagMs": round(max(lags), 3) if lags else None,
            "maxLatencyClockDifferenceMs": round(max(differences), 3) if differences else None}


def check_samples(frames, originals, before):
    prior = None
    for f in frames:
        for role, identity in zip(ROLES, originals):
            row = f[role]
            check(row and row["pid"] == identity["pid"] == before[role]["pid"], f"{role} PID")
            check(row["parent"] == identity["parent"] and int(row["born"]) == int(before[role]["creationFileTime"]),
                  f"{role} parent or kernel creation time")
            check(0 <= int(row["born"]) - int(identity["created"]) < 10, f"{role} CIM creation time")
            check(row["frequency"] == 10_000_000 and all(row[k] > 0 for k in MEMORY), f"{role} counters")
            if prior:
                check(int(prior[role]["tick"]) < int(row["tick"]), "non-advancing native sample tick")
                for counter in ("userTime100ns", "kernelTime100ns"):
                    check(row[counter] >= prior[role][counter], f"decreasing {role} CPU counter")
        check(f["service"]["tick"] == f["model"]["tick"], "two process samples are not simultaneous")
        prior = f


def memory_points(frames, fn):
    return {role: {k: fn(f[role][k] for f in frames) for k in MEMORY} for role in ROLES}


def covering_gaps(times, begin, end):
    # Include both uncovered edges of the collection interval.
    marks = [begin, *times, end]
    return [b - a for a, b in zip(marks, marks[1:])]


def audit(root):
    def read(name):
        return json.loads((root / name).read_bytes())

    def journal(stem):
        return [json.loads(line) for line in gzip.decompress((root / (stem + ".jsonl.gz")).read_bytes()).splitlines()]

    inventory = read("archive.json")
    check(inventory["schema"] == 1, "unknown archive schema")
    archives = inventory["files"]
    expected = {stem + ".jsonl.gz" for stem in RECORDS} | {"summary.json", "registration-before.json", "registration-after.json"}
    check(archives.keys() == expected, "unexpected evidence inventory")
    for name, entry in archives.items():
        check(sha((root / name).read_bytes()) == entry["archivedSha256"], f"{name} archive digest mismatch")

    protocol = read("protocol.json")
    bindings = read("package-binding.json")
    summary = read("summary.json")
    before, after = read("registration-before.json"), read("registration-after.json")
    check(protocol["artifact"] == bindings["slimZipSha256"], "unexpected package")
    check(sha((root / "protocol.json").read_bytes()) == bindings["protocolSha256"], "protocol digest mismatch")
    check(all(summary[k] == bindings["runtimeBindings"][p] for k, p in PACKAGE_FILES.items()), "runtime binding mismatch")
    check(all(o["image"] == "<package>/runtime/node/node.exe" for o in summary["originals"]), "unexpected process image")
    check(summary["distinctModelFingerprints"] == [bindings["expectedModelFingerprint"]], "unexpected model fingerprint")
    phases, samples, queries, wire = [journal(name) for name in RECORDS]
    check(before["privateHomeCount"] == before["ownerReceiptCount"] == 1, "missing original home registration")
    check(after["privateHomeCount"] == after["ownerReceiptCount"] == 0, "unfinished directory or registry cleanup")
    check(all(before[k] == after[k] for k in ("homeParent", "registryParent")), "parent directory identity changed")
    check(summary["serviceExit"] == {"code": 0, "signal": None}, "service did not exit normally")
    for k in ("remainingOriginalIdentities", "remainingResidentHomes", "remainingOwnerReceipts"):
        check(summary[k] == [], f"{k} after shutdown")
    inputs, physical, unmatched = worker_requests(wire, summary, before)
    check_samples(samples, summary["originals"], before)
    issued = {q["hash"] for q in queries}
    expected = {sha(f"Where at the station are the raincoats kept for reservation {i}?".encode())
                for i in range(1, len(queries) + 1)}
    check(len(issued) == len(queries) and issued == expected, "duplicate or missing synthetic query")
    schedule = [(f"cycle-{cycle}-{name}", lanes) for cycle in range(1, protocol["cycles"] + 1)
                for name, lanes in protocol["phaseLanes"].items()]
    check([(p["name"], p["lanes"]) for p in phases] == schedule, "unexpected phase sequence")
    names = {name for name, _ in schedule}
    check(all(r["phase"] in names for r in queries + samples), "unassigned HTTP request or process sample")
    check(len(summary["stats"]) == len(phases), "missing recorded phase statistics")
    start, close = wire[0], wire[-1]
    check(int(start["monoNs"]) <= int(phases[0]["beginMonoNs"]) <= int(phases[-1]["endMonoNs"]) <= int(close["monoNs"]),
          "original worker did not span all phases")

    check(utc(start["at"]) <= utc(before["at"]) <= utc(close["at"]) <= utc(after["at"]), "registration check timing")
    global_gaps = covering_gaps([utc(f["at"]) for f in samples], utc(phases[0]["begin"]), utc(phases[-1]["end"]))
    report, recoveries = [], []
    peaks = memory_points(samples, max)
    flags = []
    last_end = None
    for p, recorded in zip(phases, summary["stats"]):
        name = p["name"]
        check(all(recorded[k] == p[k] for k in ("name", "beginMonoNs", "endMonoNs", "begin", "end", "durationMs", "lanes")),
              f"{name} controller phase journal mismatch")
        begin, end = int(p["beginMonoNs"]), int(p["endMonoNs"])
        elapsed = (end - begin) / NS
        check(p["durationMs"] == 120_000 and elapsed >= 119.99, f"{name} phase duration")
        check(last_end is None or last_end <= begin, "overlapping phases")
        last_end = end
        local = [q for q in queries if q["phase"] == name]
        frames = [s for s in samples if s["phase"] == name]
        check(frames and len(frames) == recorded["samples"], f"{name} missing counter frames")
        check(all(begin <= int(frame["monoNs"]) <= end for frame in frames), f"{name} counter assigned to wrong phase")
        search = http_results(local, physical)
        for k in ("requests", "states", "completeWithPhysicalQuery"):
            check(recorded[k] == search[k], f"{name} request count/status mismatch: {k}")
        check(recorded["latencyP95Ms"] == search["p95Ms"], f"{name} p95 mismatch")
        activity = Counter(i["role"] for i in inputs if begin <= int(i["monoNs"]) < end)
        check(recorded["documentBatches"] == activity["document"] and recorded["queryBatches"] == activity["query"],
              f"{name} model activity mismatch")
        peak = memory_points(frames, max)
        for role in ROLES:
            check(peak[role]["workingSetBytes"] == recorded[role]["workingSetPeak"] and
                  peak[role]["privateCommitBytes"] == recorded[role]["privatePeak"], f"{name} {role} peak mismatch")
        times = [utc(f["at"]) for f in frames]
        gaps = covering_gaps(times, utc(p["begin"]), utc(p["end"]))
        max_gap = max(gaps)
        if max_gap > 15:
            flags.append(name)
        report.append({"phase": name, "lanes": p["lanes"], "elapsedSeconds": round(elapsed, 4),
                       **search, **check_cadence(local, p), "queryBatches": activity["query"],
                       "documentBatches": activity["document"], "pairedCounters": len(frames),
                       "firstSampleOffsetSeconds": round(gaps[0], 4), "lastSampleToEndSeconds": round(gaps[-1], 4),
                       "maxGapSeconds": round(max_gap, 4)})
        if name.endswith("-idle-after"):
            tail = [f for f, t in zip(frames, times) if 60 <= t - utc(p["begin"]) < 120]
            check(tail, f"{name} has no samples in its recovery comparison interval")
            recoveries.append({"phase": name, "tailSamples": len(tail), **memory_points(tail, median)})
    change = {role: {k: recoveries[-1][role][k] - recoveries[0][role][k] for k in MEMORY} for role in ROLES}
    total = http_results(queries, physical)
    by_lanes = {}
    for lanes in (1, 2, 4):
        selected = {p["name"] for p in phases if p["lanes"] == lanes}
        by_lanes[str(lanes)] = http_results([q for q in queries if q["phase"] in selected], physical)
    return {"elapsedSeconds": round((int(phases[-1]["endMonoNs"]) - int(phases[0]["beginMonoNs"])) / NS, 4),
            "observedRequests": total, "byConfiguredLanes": by_lanes,
            "totalUnissuedSlots": sum(p["unissuedSlots"] for p in report), "workerInputsWithoutReply": unmatched,
            "pairedCounters": len(samples), "maxGlobalCounterGapSeconds": round(max(global_gaps), 4),
            "globalCounterGapsOver15Seconds": sum(g > 15 for g in global_gaps), "phasesWithGapOver15Seconds": flags,
            "recoveryInputBatches": {key: sum(p[key] for p in report if p["phase"].endswith("-idle-after"))
                                     for key in ("documentBatches", "queryBatches")},
            "observedPeaksBytes": peaks, "idleRecoveryTailMediansBytes": recoveries,
            "cycleSixMinusOneBytes": change, "phases": report,
            "lifetime": {"modelStarts": len(summary["workerStarts"]), "modelCloses": len(summary["workerCloses"]),
                         "serviceExit": summary["serviceExit"], "workerExit": {k: close[k] for k in ("code", "signal")},
                         "originalProcessesRemaining": 0,
                         "originalModelHomesRemaining": after["privateHomeCount"], "ownerReceiptsRemaining": after["ownerReceiptCount"]}}


if __name__ == "__main__":
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
    print(json.dumps(audit(root), indent=2))
