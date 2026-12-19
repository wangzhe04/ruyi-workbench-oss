"""Recompute the original timeout timelines. Run python -B historical.py to print JSON."""

from collections import defaultdict
from pathlib import Path
import gzip
import hashlib
import json
from math import ceil
from statistics import median


SOURCE = Path(__file__).resolve().parent.parent / "sr6-slim-soak-20261203"
JOURNALS = {
    "queries.jsonl.gz": "64863a78a55faf12ae93dfbe7799ac67c38552c76f78e31274276d17ad76a0a7",
    "worker.jsonl.gz": "c447c4c842f680ecb7a89e9bc1e49f33a0bddb03658c0db9ace622f844ca44d5",
}


def load(name):
    data = (SOURCE / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != JOURNALS[name]:
        raise ValueError(f"{name} differs from the original run")
    return [json.loads(line) for line in gzip.decompress(data).splitlines()]


def ms(ns):
    return round(ns / 1_000_000, 3)


def audit():
    queries = load("queries.jsonl.gz")
    events = load("worker.jsonl.gz")
    inputs = [e for e in events if e["event"] == "input"]
    by_hash = defaultdict(list)
    replies = defaultdict(list)
    for entry in inputs:
        if entry["role"] == "query":
            for digest in entry["hashes"]:
                by_hash[digest].append(entry)
    for entry in events:
        if entry["event"] == "reply" and "id" in entry:
            replies[entry["pid"], entry["id"]].append(entry)
    cases = []
    complete_tails = []
    for row in sorted(queries, key=lambda q: int(q["startMonoNs"])):
        sent, = by_hash[row["hash"]]
        reply, = replies[sent["pid"], sent["id"]]
        start = int(row["startMonoNs"])
        stop = int(row["endMonoNs"])
        written = int(sent["monoNs"])
        received = int(reply["monoNs"])
        if not start <= written <= received <= stop:
            raise ValueError("Model exchange outside HTTP interval")
        if reply["ok"]:
            if not (reply["valid"] and reply["vectorCount"] == 1 and len(reply["vectorHashes"]) == 1):
                raise ValueError("Invalid model success")
            outcome = "valid-query-vector"
        else:
            if reply["reason"] != "timeout" or reply["vectorCount"] != 0:
                raise ValueError("Unexpected model failure")
            outcome = "worker-timeout"
        state = (row["http"], row["status"], row["coverage"])
        if state == (200, "ready", "complete"):
            if not reply["ok"]:
                raise ValueError("Complete HTTP result missing a valid query vector")
            complete_tails.append(stop - received)
            continue
        if state != (200, "timeout", "partial"):
            raise ValueError("Unexpected HTTP result")
        peers = [q for q in queries if q["hash"] != row["hash"]
                 and int(q["startMonoNs"]) < stop and int(q["endMonoNs"]) > start]
        peer_hashes = {q["hash"] for q in peers}
        later = [e for e in inputs if received < int(e["monoNs"]) < stop]
        cases.append({
            "phase": row["phase"], "slot": row["slot"], "lane": row["lane"],
            "queryHash": row["hash"], "workerRequestId": sent["id"],
            "modelOutcome": outcome,
            "httpStartUtc": row["started"],
            "httpStartToWorkerInputMs": ms(written - start),
            "workerInputToReplyMs": ms(received - written),
            "workerReplyToHttpEndMs": ms(stop - received),
            "httpTotalMs": ms(stop - start),
            "overlappingHttpRequests": len(peers),
            "modelInputsBetweenReplyAndHttpEnd": [
                {"id": e["id"], "role": e["role"],
                 "matchesOverlappingRequest": all(h in peer_hashes for h in e["hashes"])}
                for e in later],
        })
    valid = [c for c in cases if c["modelOutcome"] == "valid-query-vector"]
    return {
        "sourceCommit": "0970bcb9bfdcfc9f689151d90286dfe986d65d3c",
        "sourceDirectory": SOURCE.name, "sha256": JOURNALS,
        "clock": "Cross-process monotonic intervals from the original HTTP client and worker pipe observer.",
        "httpRequests": len(queries), "timeoutPartial": len(cases),
        "distinctTimeoutSlots": len({(c["phase"], c["slot"]) for c in cases}),
        "timeoutsOverlappingAnotherHttpRequest": sum(c["overlappingHttpRequests"] > 0 for c in cases),
        "timeoutsWithValidQueryVector": len(valid),
        "timeoutsWithWorkerTimeout": len(cases) - len(valid),
        "validReplyToHttpEndRangeMs": [min(c["workerReplyToHttpEndMs"] for c in valid),
                                       max(c["workerReplyToHttpEndMs"] for c in valid)],
        "completeRequestReplyToHttpEndMs": {
            "count": len(complete_tails), "median": ms(median(complete_tails)),
            "p95": ms(sorted(complete_tails)[ceil(.95 * len(complete_tails)) - 1]),
            "max": ms(max(complete_tails)),
        },
        "interpretation": "The old HTTP and worker observers did not record which server-side check set timeout. "
                          "Time before worker input includes all prior request handling. "
                          "Time after worker reply includes all remaining processing and HTTP delivery.",
        "cases": cases,
    }


if __name__ == "__main__":
    print(json.dumps(audit(), indent=2))
