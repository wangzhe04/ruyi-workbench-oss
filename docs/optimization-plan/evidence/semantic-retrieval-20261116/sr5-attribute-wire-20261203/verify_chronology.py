"""Verify UTC timestamp order across every turn and every preregistered matrix cell."""
import argparse
from datetime import datetime
import hashlib
import json
from pathlib import Path

from run_matrix import SCHEDULE


HERE = Path(__file__).resolve().parent


def instant(value):
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.utcoffset() is None:
        raise ValueError("timezone missing")
    return timestamp


def read(path):
    return json.loads(path.read_bytes())


def records(path):
    return [json.loads(s) for s in path.read_bytes().splitlines()]


def check(condition, message):
    if not condition:
        raise ValueError(message)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--runs", required=True, type=Path)
    cli.add_argument("--out", required=True, type=Path)
    args = cli.parse_args()
    freeze = HERE / "freeze.json"
    launch = read(args.runs / "launched.json")
    check(launch["frozenSha256"] == hashlib.sha256(freeze.read_bytes()).hexdigest(), "launcher used different freeze")
    last = instant(launch["launchedAtUtc"])
    check(last >= instant(read(freeze)["frozenAtUtc"]), "launch predates freeze")
    seen = set()
    timeline = []
    for i, (cell, arm) in enumerate(SCHEDULE):
        versions = ("baseline", "candidate") if i % 4 in (0, 3) else ("candidate", "baseline")
        for version in versions:
            loc = args.runs / version / cell / arm
            journal, wire = records(loc / "raw.jsonl"), records(loc / "wire.jsonl")
            check(len(journal) == 305 and journal[0]["event"] == "ready" and len(wire) == 152, "incomplete cell timeline")
            check(instant(journal[0]["at"]) >= last, "sessions overlap or cell run out of order")
            last = instant(journal[0]["at"])
            for start, receipt, result in zip(journal[1::2], wire, journal[2::2], strict=True):
                check([r["event"] for r in (start, receipt, result)] == ["started", "wire", "result"] and receipt["requestOrdinal"] == 1, "unexpected events")
                check(start["questionId"] == receipt["questionId"] == result["questionId"] and start["sessionId"] == receipt["sessionId"] == result["sessionId"], "question or session mismatch")
                check(receipt["sessionId"] not in seen, "duplicate first-send session")
                seen.add(receipt["sessionId"])
                a, b, c = [instant(row["at"]) for row in (start, receipt, result)]
                check(last <= a <= b <= c, "timestamps regress")
                last = c
            timeline.append({"version": version, "cell": cell, "arm": arm, "firstReady": journal[0]["at"],
                             "lastReturn": journal[-1]["at"], "firstRequests": len(wire)})
    check(len(seen) == 2432, "incomplete matrix")
    with args.out.open("x", encoding="utf-8", newline="\n") as out:
        out.write(json.dumps({**launch, "verifiedSessions": len(seen), "schedule": timeline}, indent=2) + "\n")
