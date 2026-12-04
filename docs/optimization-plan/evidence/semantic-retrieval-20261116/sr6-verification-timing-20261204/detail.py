"""Attribute SR6 verification wall time. Run python -B detail.py [trial.json.gz ...]."""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "sr6-search-stage-timing-20261203"))
import audit  # reuse the frozen HTTP, physical worker, package and lifetime checks


def ns(event):
    return int(event["monoNs"])


def ms(value):
    return round(value / 1_000_000, 6)


def split_authority(start, end, calls):
    """Split parent wall time by membership in concurrent refresh/metadata calls."""
    changes = defaultdict(Counter)
    changes[end]
    for kind, lo, hi in calls:
        audit.require(start <= lo <= hi <= end, "authority operation escaped its callback")
        changes[lo][kind] += 1
        changes[hi][kind] -= 1
    membership = {(False, False): "neither", (True, False): "refreshOnly",
                  (False, True): "metadataOnly", (True, True): "both"}
    lengths = dict.fromkeys(membership.values(), 0)
    active = Counter()
    previous = start
    for t in sorted(changes):
        refresh, metadata = active["refresh"] > 0, active["metadata"] > 0
        lengths[membership[refresh, metadata]] += t - previous
        active.update(changes[t])
        previous = t
    audit.require(sum(lengths.values()) == end-start and not any(active.values()), "authority partition")
    return lengths


def callback_spans(events):
    checks = []
    opened = {}
    span_ids = set()
    current = None
    for e in events:
        name = e["stage"]
        if name == "policy.check.begin":
            audit.require(current is None and e["phase"] in ("start", "resolved", "finish"), "nested or unknown callback")
            current = e
            calls = []
            child_failed = False
        elif name.startswith("policy.authority."):
            _, _, kind, edge = name.split(".")
            audit.require(kind in ("refresh", "metadata") and edge in ("begin", "end"), "unknown authority span")
            audit.require(current is not None and current["phase"] == e["phase"] in ("start", "finish"), "wrong authority parent")
            key = (kind, e["spanId"])
            if edge == "begin":
                span_id = e["spanId"]
                audit.require(type(span_id) is int and span_id > 0 and span_id not in span_ids, "invalid or reused authority span ID")
                span_ids.add(span_id)
                opened[key] = ns(e)
            else:
                audit.require(key in opened and type(e["ok"]) is bool, "unpaired authority end")
                audit.require(type(e["spanId"]) is int, "invalid authority span ID")
                calls.append((kind, opened.pop(key), ns(e)))
                if not e["ok"]:
                    child_failed = True
        elif name == "policy.check.end":
            audit.require(current and current["phase"] == e["phase"] and not opened and type(e["ok"]) is bool, "unpaired callback end")
            audit.require(not child_failed or not e["ok"], "authority failure did not reach parent")
            checks.append((current["phase"], ns(current), ns(e), e["ok"], calls))
            current = None
    audit.require(current is None and not opened, "unclosed callback")
    return checks


def measure_attempt(events):
    """Partition verify.sources through map.end for one index search invocation."""
    singular = {}
    for e in events:
        n = e["stage"]
        if n.startswith(("policy.check.", "policy.authority.")):
            continue
        if n.startswith("policy.") or n in ("verify.sources", "verify.policy", "decision.verify-incomplete"):
            audit.require(n not in singular, "duplicate verification milestone " + n)
            singular[n] = e
    seen = list(singular)
    if "verify.policy" not in singular:
        audit.require(not any(e["stage"].startswith("policy.") for e in events) and
                      "decision.verify-incomplete" not in singular, "policy result without call site")
        if "verify.sources" not in singular:
            return {"status": "no-verification"}
        decision = next((e for e in events if e["stage"] == "decision.verify-timeout"), None)
        if decision:
            delta = ns(decision) - ns(singular["verify.sources"])
            audit.require(delta >= 0, "early decision clock")
            return {"status": "before-policy", "verificationToTimeoutMs": ms(delta), "guard": decision["guard"]}
        return {"status": "before-policy"}

    required = ["verify.sources", "verify.policy", "policy.evaluate.begin", "policy.evaluate.end",
                "policy.returned", "policy.proof.begin", "policy.proof.end", "policy.map.begin", "policy.map.end"]
    checkpoints = [n for n in seen if n in required]
    audit.require(checkpoints == required[:len(checkpoints)] and len(checkpoints) >= 4, "missing or reordered policy milestone")
    for name in ("policy.evaluate.end", "policy.proof.end", "policy.map.end"):
        if name in singular:
            audit.require(type(singular[name]["ok"]) is bool, "unknown completion at " + name)
    checks = callback_spans(events)
    evaluate_start, evaluate_end = (ns(singular[k]) for k in ("policy.evaluate.begin", "policy.evaluate.end"))
    lengths = dict.fromkeys(("start", "resolved", "finish"), 0)
    counts = Counter()
    authority_parts = {}
    authority_calls = {}
    previous = evaluate_start
    for phase, lo, hi, ok, calls in checks:
        audit.require(previous <= lo <= hi <= evaluate_end, "overlapping or displaced policy callbacks")
        lengths[phase] += hi-lo
        counts[phase] += 1
        if phase != "resolved":
            authority_parts[phase] = split_authority(lo, hi, calls)
            authority_calls[phase] = dict(Counter(kind for kind, _, _ in calls))
        previous = hi
    failed = [n for n in checkpoints if n.endswith(".end") and not singular[n]["ok"]]
    if failed:
        audit.require(failed == [checkpoints[-1]], "policy continued after an exception")
        return {"status": failed[0] + "/threw", "callbackPhases": dict(counts),
                "failedCallbacks": [phase for phase, _, _, ok, _ in checks if not ok],
                "evaluatorMs": ms(evaluate_end-evaluate_start)}
    if checkpoints != required and not any(e["stage"] == "result.index" for e in events):
        return {"status": "interrupted-after/" + checkpoints[-1], "callbackPhases": dict(counts)}
    audit.require(checkpoints == required, "successful policy path missing milestones")
    audit.require(all(c[3] for c in checks) and [c[0] for c in checks] == ["start", *(["resolved"]*counts["resolved"]), "finish"],
                  "invalid callback sequence on successful return")
    completion = singular.get("policy.completion")
    audit.require(completion and seen.index("policy.evaluate.begin") < seen.index("policy.completion") < seen.index("policy.evaluate.end"),
                  "missing completion predicate")
    audit.require(checks[-1][2] <= ns(completion) <= evaluate_end and type(completion["remainingMs"]) is int,
                  "completion clock outside final check and return")
    flags = {key: completion[key] for key in ("globalComplete", "sourceUnknown", "verificationComplete", "complete")}
    audit.require(all(type(v) is bool for v in flags.values()) and type(singular["policy.returned"]["complete"]) is bool and
                  flags["complete"] == singular["policy.returned"]["complete"], "completion result changed")
    evidence_complete = flags["globalComplete"] and not flags["sourceUnknown"] and flags["verificationComplete"]
    audit.require(not flags["complete"] or evidence_complete, "inconsistent completion flags")

    def gap(a, b):
        return ns(singular[b])-ns(singular[a])

    parts = {"verificationBeforePolicyCall": gap("verify.sources", "verify.policy"),
             "callToEvaluatorEntry": gap("verify.policy", "policy.evaluate.begin"),
             "startAuthority": lengths["start"], "resolvedWindowChecks": lengths["resolved"], "finishAuthority": lengths["finish"],
             "otherEvaluation": evaluate_end - evaluate_start - sum(lengths.values()),
             "returnToCaller": gap("policy.evaluate.end", "policy.returned"),
             "candidateIndexSetup": gap("policy.returned", "policy.proof.begin"),
             "proofExtraction": gap("policy.proof.begin", "policy.proof.end"),
             "proofToMap": gap("policy.proof.end", "policy.map.begin"),
             "verdictMap": gap("policy.map.begin", "policy.map.end")}
    total = gap("verify.sources", "policy.map.end")
    audit.require(min(parts.values()) >= 0 and sum(parts.values()) == total, "verification partition")
    result = {"status": "mapped", "totalMs": ms(total), "evaluatorMs": ms(evaluate_end-evaluate_start),
              "combinedAuthorityMs": ms(lengths["start"]+lengths["finish"]), "partsMs": {k: ms(v) for k, v in parts.items()},
              "callbackCounts": {k: counts[k] for k in lengths}, "authorityCalls": authority_calls,
              "authorityPartsMs": {phase: {k: ms(v) for k, v in spans.items()} for phase, spans in authority_parts.items()},
              "completion": flags, "completionRemainingMs": completion["remainingMs"],
              "deadlineOnlyFailedCondition": evidence_complete and not flags["complete"]}
    if "decision.verify-incomplete" in singular:
        past = gap("decision.verify-incomplete", "policy.map.end")
        before = gap("policy.map.begin", "decision.verify-incomplete")
        audit.require(not flags["complete"] and min(past, before) >= 0 and before+past == parts["verdictMap"], "misplaced timeout in verdict mapping")
        result["verificationToTimeoutMs"] = ms(total-past)
        result["mapBeginToTimeoutMs"] = ms(before)
        result["timeoutToMapEndMs"] = ms(past)
    return result


def index_attempts(events):
    span_ids = [e["spanId"] for e in events if e["stage"].startswith("policy.authority.") and e["stage"].endswith(".begin")]
    audit.require(span_ids == list(range(1, len(span_ids)+1)), "missing or reordered authority span ID")
    boundaries = [i for i, e in enumerate(events) if e["stage"] == "index.scan"]
    prefix = events[:boundaries[0]] if boundaries else events
    audit.require(not any(e["stage"].startswith("policy.") for e in prefix), "unscoped policy trace")
    return [measure_attempt(events[begin:end]) for begin, end in zip(boundaries, boundaries[1:] + [len(events)])]


def summarize(measures):
    fields = defaultdict(list)
    flags = Counter()
    for row in measures:
        for key in ("totalMs", "evaluatorMs", "combinedAuthorityMs"):
            fields[key].append(row[key])
        for name, value in row["partsMs"].items():
            fields[name].append(value)
        for phase, spans in row["authorityPartsMs"].items():
            for name, value in spans.items():
                fields[phase + "." + name].append(value)
        flags[json.dumps(row["completion"], sort_keys=True)] += 1
    resolved = Counter(row["callbackCounts"]["resolved"] for row in measures)
    return {"mappedRequests": len(measures),
            "deadlineOnlyFailedCondition": sum(row["deadlineOnlyFailedCondition"] for row in measures),
            "timingMs": {k: audit.durations(v) for k, v in fields.items()},
            "resolvedCheckCount": {str(k): v for k, v in sorted(resolved.items())},
            "completionStates": [dict(json.loads(label), requests=n) for label, n in sorted(flags.items())]}


def profile(record, mode):
    base = audit.profile_run(record, mode)
    partials = {r["hash"]: r for r in base["partials"]}
    clients = audit.by_hash(record["queries"], "HTTP query")
    traces = audit.by_hash([r for r in record["stages"] if r["hash"] in clients], "measured service trace")
    grouped = defaultdict(list)
    coverage = defaultdict(Counter)
    earlier = Counter()
    examples = []
    for key, client in clients.items():
        partial = partials.get(key)
        if not partial:
            group = "complete"
        elif partial["validVectorBeforeEnd"] and partial["state"] == "200/timeout/partial":
            scores = [e["status"] for e in partial["events"] if e["stage"] == "score.end"]
            group = "validVectorReadyScoreTimeout" if scores and scores[-1] == "ready" else "validVectorOtherScoreTimeout"
        else:
            group = "otherPartial"
        attempts = index_attempts(traces[key]["events"])
        earlier.update(row["status"] for row in attempts[:-1])
        last = attempts[-1] if attempts else {"status": "no-index-attempt"}
        if group == "complete":
            audit.require(last["status"] == "mapped" and last["completion"]["complete"], "complete fixture result lacks verified policy return")
        coverage[group][last["status"]] += 1
        if last["status"] == "mapped":
            grouped[group].append(last)
        if partial:
            examples.append({"hash": key, "phase": client["phase"], "slot": client["slot"], "lane": client["lane"],
                             "state": partial["state"], "branch": partial["branch"], "validVectorBeforeEnd": partial["validVectorBeforeEnd"],
                             "lastScoreStatus": next((e["status"] for e in reversed(partial["events"]) if e["stage"] == "score.end"), None),
                             "group": group, "indexAttempts": len(attempts), "finalAttempt": last})
    audit.require(sum(n for c in coverage.values() for n in c.values()) == base["requests"], "incomplete outcome partition")
    target = [case for case in examples if case["group"] == "validVectorReadyScoreTimeout"]
    return {"requests": base["requests"], "states": base["states"], "readyScoreTimeouts": len(target),
            "readyScoreTimeoutSlots": len({(case["phase"], case["slot"]) for case in target}), "nominalSlots": base["nominalSlots"],
            "unissuedSlots": base["unissuedSlots"], "httpMs": base["timingMs"]["client HTTP"], "injectedRequests": base["injectedRequests"],
            "earlierIndexAttempts": dict(earlier), "finalAttemptCoverage": {k: dict(v) for k, v in coverage.items()},
            "groups": {k: summarize(grouped[k]) for k in coverage}, "partials": examples}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", nargs="*", type=Path)
    parser.add_argument("--capture", nargs=2, type=Path, metavar=("RAW_FOLDER", "NEW_GZIP"))
    args = parser.parse_args()
    if args.capture:
        if args.archives:
            parser.error("--capture and positional archives cannot be combined")
        audit.capture(*args.capture)
        return
    files = args.archives or sorted(HERE.glob("*.json.gz"))
    audit.require(files, "no trial archives supplied")
    results, bindings, identities = {}, set(), set()
    for path in files:
        with gzip.open(path, "rb") as f:
            record = json.load(f)
        first = record["phases"][0]["name"]
        mode = "control" if first == "control-baseline" else "long" if first == "cycle-1-idle-before" else "natural"
        key = path.name.removesuffix(".json.gz")
        audit.require(key not in results, "duplicate trial label")
        results[key] = profile(record, mode)
        audit.collect_identity(record, bindings, identities)
    frozen = json.loads((HERE / "binding.json").read_bytes())["instrumentationSha256"]
    audit.require(bindings == {(frozen["sr6-packaged-load.cjs"], frozen["sr6-search-stage-trace.cjs"])}, "trace tool revision mismatch")
    audit.require(hashlib.sha256((HERE / "protocol.json").read_bytes()).hexdigest() == frozen["protocol.json"], "protocol digest")
    if not args.archives:
        expected = {"control", "natural-a"}
        audit.require(expected <= results.keys(), "missing required trial")
        short = results["natural-a"]
        if short["readyScoreTimeouts"] < 3 or short["readyScoreTimeoutSlots"] < 2:
            expected.add("long")
        audit.require(results.keys() == expected, "trial set differs from protocol")
        audit.require(results["control"]["injectedRequests"] == 1 and all(
            not results[name]["injectedRequests"] for name in expected - {"control"}), "mislabeled control")
        audit.require(short["nominalSlots"] == 1020 and ("long" not in expected or results["long"]["nominalSlots"] == 5040),
                      "swapped short/long trial")

    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
