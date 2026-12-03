"""Reconcile an SR6 packaged-load receipt with its query, worker and counter journals."""
from collections import Counter
from datetime import datetime, timedelta
import gzip
import hashlib
import json
import math
from pathlib import Path
import sys


def verify(root):
    def raw(name):
        file = root / name
        if file.is_file():
            return file.read_bytes()
        return gzip.decompress((root / (name + ".gz")).read_bytes())

    read = lambda name: json.loads((root / name).read_bytes())
    rows = lambda name: [json.loads(s) for s in raw(name).splitlines()]
    summary = read("summary.json")
    queries = rows("queries.jsonl")
    samples = rows("samples.jsonl")
    wire = rows("worker.jsonl")
    service, model = summary["originals"]
    starts = [w for w in wire if w["event"] == "start"]
    closes = [w for w in wire if w["event"] == "close"]
    assert len(starts) == len(closes) == 1
    assert starts[0]["pid"] == closes[0]["pid"] == model["pid"]
    assert int(model["parent"]) == service["pid"] and starts[0]["at"] < closes[0]["at"]
    assert not summary["remainingOriginalIdentities"] and not summary["remainingResidentHomes"]
    assert summary["serviceExit"] == {"code": 0, "signal": None}
    assert len(summary["distinctModelFingerprints"]) == 1
    assert len(queries) == len({q["hash"] for q in queries})
    # Reconstruct every offered query independently of completion order.
    assert {q["hash"] for q in queries} == {
        hashlib.sha256(f"Where at the station are the raincoats kept for reservation {i}?".encode()).hexdigest()
        for i in range(1, len(queries) + 1)}
    inputs, replies = {}, {}
    for w in wire:
        assert w["pid"] == model["pid"]
        if w["event"] == "input":
            assert w["id"] not in inputs
            inputs[w["id"]] = w
        if w["event"] == "reply" and w.get("id"):
            assert w["id"] in inputs and w["id"] not in replies
            assert inputs[w["id"]]["at"] <= w["at"]
            replies[w["id"]] = w
    matched, vectors = {}, []
    for key, w in inputs.items():
        r = replies.get(key)
        if not r or not r.get("ok") or w["role"] != "query":
            continue
        assert r["fingerprint"] == summary["distinctModelFingerprints"][0] and r["valid"]
        assert len(w["hashes"]) == r["vectorCount"] == len(r["vectorHashes"])
        for h, vector_hash in zip(w["hashes"], r["vectorHashes"]):
            matched.setdefault(h, []).append((w["at"], r["at"]))
            vectors.append(vector_hash)
    report = []
    for p in summary["stats"]:
        local = [q for q in queries if q["phase"] == p["name"]]
        states = Counter(q.get("error") or "/".join(str(q.get(k) or "") for k in ("http", "status", "coverage")) for q in local)
        assert p["requests"] == len(local) and p["states"] == states
        ordered = sorted(q["ms"] for q in local)
        assert p["latencyP95Ms"] == (ordered[math.ceil(.95 * len(ordered)) - 1] if ordered else None)
        completed = [q for q in local if (q.get("http"), q.get("status"), q.get("coverage")) == (200, "ready", "complete")]
        for q in completed:
            m = matched[q["hash"]]
            assert len(m) == 1 and q["started"] <= m[0][0] <= m[0][1] <= q["ended"]
        intervals = [(datetime.fromisoformat(q["started"]), datetime.fromisoformat(q["ended"])) for q in local]
        # A wall clock can step while monotonic latency continues normally. Retain the raw UTC
        # peak and separately check overlap after excluding 10 ms at both observation edges.
        def peak_overlap(edge):
            events = [(lo + edge, 1) for lo, hi in intervals if lo + edge < hi - edge]
            events += [(hi - edge, -1) for lo, hi in intervals if lo + edge < hi - edge]
            active, peak = 0, 0
            for _, change in sorted(events):
                active += change
                peak = max(peak, active)
            assert active == 0
            return peak
        raw_peak = peak_overlap(timedelta(0))
        interior_peak = peak_overlap(timedelta(milliseconds=10))
        assert interior_peak == p["lanes"]
        hits = Counter(w["role"] for w in inputs.values() if p["begin"] <= w["at"] < p["end"])
        assert p["queryBatches"] == hits["query"] and p["documentBatches"] == hits["document"]
        assert p["lanes"] or not hits["query"]
        ss = [s for s in samples if s["phase"] == p["name"]]
        assert p["samples"] == len(ss) >= 2
        for role, identity in zip(("service", "model"), (service, model)):
            s = [frame[role] for frame in ss]
            assert all(r["pid"] == identity["pid"] and r["parent"] == identity["parent"] for r in s)
            # Win32_Process exposes microseconds; raw FILETIME has 100 ns ticks.
            assert len({r["born"] for r in s}) == 1
            assert all(0 <= int(r["born"]) - int(identity["created"]) < 10 for r in s)
            assert all(int(a["tick"]) < int(b["tick"]) for a, b in zip(s, s[1:]))
            assert p[role]["workingSetPeak"] == max(r["workingSetBytes"] for r in s)
            assert p[role]["privatePeak"] == max(r["privateCommitBytes"] for r in s)
        assert len(completed) == p["completeWithPhysicalQuery"]
        report.append(dict(phase=p["name"], requests=len(local), complete=len(completed),
                           other=len(local) - len(completed), rawUtcPeak=raw_peak, overlapWith10MsExcludedAtEachEdge=interior_peak,
                           queryBatches=hits["query"], documentBatches=hits["document"], pairedCounters=len(ss)))
    return dict(phases=report, checkedRequests=len(queries), checkedProcessSamples=len(samples),
                uniqueSuccessfulQueryVectorsIncludingWarmup=len(set(vectors)), checkedWorkerInputs=len(inputs),
                unmatchedWorkerInputs=len(inputs.keys() - replies.keys()),
                hashes={f: hashlib.sha256(raw(f)).hexdigest() for f in
                ["summary.json", "queries.jsonl", "samples.jsonl", "worker.jsonl"]})


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1])), indent=2))
