"""Recount SR5 from provider memory sections and merge/preflight traces; use after the run."""
import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path


ARMS = ("off", "default")
CELLS = ("36-sparse", "128-dense", "36-dense", "128-sparse")
DIRECTIONS = ("zh-zh", "zh-en", "en-zh", "en-en")
LINK = re.compile(r"^- .*? \[([A-Za-z0-9_-]+)\]\((global|project)\):")


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def load(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def lines(path):
    with path.open(encoding="utf-8-sig") as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)


def read_arm(root, cell, arm, order):
    directory = root / cell / arm
    starts, results, samples = {}, {}, {}
    for row in lines(directory / "raw.jsonl"):
        event = row["event"]
        if event == "ready":
            require(row["materializedAdditionSwitch"] is (arm == "default"), "wrong switch")
            continue
        q = row["questionId"]
        require(row["libraryId"] == cell and row["arm"] == arm, f"wrong cell for {q}")
        if event == "started":
            require(q not in starts, f"duplicate start {q}")
            starts[q] = row
        else:
            require(event == "result" and q in starts and q not in results, f"invalid event {event} for {q}")
            results[q] = row
    require(list(starts) == list(results) == order, f"incomplete or misordered {cell}/{arm}")
    require(len({r["sessionId"] for r in starts.values()}) == len(order), "session reused")
    for pos, receipt in enumerate(lines(directory / "wire.jsonl"), 1):
        q = receipt["questionId"]
        require(pos <= len(order) and q == order[pos-1] and receipt["event"] == "wire"
                and receipt["requestOrdinal"] == 1 and receipt["questionOrdinal"] == pos, f"receipt order {q}")
        row, start = results[q], starts[q]
        require(receipt["libraryId"] == cell and receipt["arm"] == arm and
                receipt["sessionId"] == row["sessionId"] == start["sessionId"] and
                receipt["requestSha256"] == row["requestSha256"] and
                receipt["querySha256"] == start["querySha256"], f"receipt binding {q}")
        extracted = []
        for section in receipt["wireSections"]:
            for line in section["text"].split("\n"):
                line = line.removesuffix("\r")
                match = LINK.match(line)
                if match:
                    extracted.append(dict(id=match[1], scope=match[2], role=section["role"], text=line))
        ordered_ids = [item["id"] for item in extracted]
        sent = set(ordered_ids)
        require(extracted == receipt["wireLines"] and ordered_ids == receipt["wireIds"]
                and len(sent) == len(ordered_ids) and sent == set(receipt["knownLinksAnywhere"]), f"wire lines {q}")
        retained, preflight = set(row["retainedSemanticIds"]), set(row["preflightIds"])
        require(sent <= preflight and (arm != "off" or not retained), f"unexpected attribution {q}")
        ms = row["latencyMs"]
        require(row["warm"] is True and type(ms) in (int, float) and math.isfinite(ms) and ms >= 0,
                f"missing warm preflight time {q}")
        require(set(row["fillIds"]) <= sent, f"fill absent from provider receipt {q}")
        samples[q] = dict(sent=sent, semantic=retained & preflight & sent, baseline=set(row["baselineFillIds"]),
                          fill=set(row["fillIds"]), ms=ms, fallback=row["status"] != "reranked")
    require(len(samples) == len(order), f"missing provider receipt {cell}/{arm}")
    return samples


def p95(rows, arm):
    times = sorted(r[arm]["ms"] for r in rows)
    return times[(95 * len(times) + 99) // 100 - 1] if times else None


def counts(rows):
    pos = [r for r in rows if r["kind"] == "answerable"]
    neg = [r for r in rows if r["kind"] != "answerable"]
    def count(items, predicate):
        return [sum(bool(predicate(r)) for r in items), len(items)]
    def hits(r, arm):
        return r["target"] & r[arm]["sent"]
    metrics = {
        "falseSemanticInjection": count(neg, lambda r: r["newSem"]),
        "wrongPositiveSemanticAddition": count(pos, lambda r: r["newSem"] - r["target"]),
        "recovered": count(pos, lambda r: hits(r, "default") and not hits(r, "off")),
        "displaced": count(pos, lambda r: hits(r, "off") and not hits(r, "default")),
        "lostTargetCount": sum(len(hits(r, "off") - hits(r, "default")) for r in pos),
    }
    for arm in ARMS:
        metrics[f"{arm}.answerableHit"] = count(pos, lambda r: hits(r, arm))
        metrics[f"{arm}.noAnswerAnyWireMemory"] = count(neg, lambda r: r[arm]["sent"])
        metrics[f"{arm}.noAnswerExcludingOffBaselineFills"] = count(neg, lambda r: r[arm]["sent"] - r["off"]["baseline"])
        metrics[f"{arm}.fallback"] = count(rows, lambda r: r[arm]["fallback"])
        metrics[f"{arm}.preflightP95Ms"] = p95(rows, arm)
    metrics["hitGainPp"] = (round(100 * (metrics["default.answerableHit"][0] - metrics["off.answerableHit"][0])
                                  / len(pos), 4) if pos else None)
    return metrics


def fill_check(rows):
    neg = [r for r in rows if r["kind"] != "answerable"]
    out = {"noAnswerPairs": len(neg), "offFillSetsDiffer": sum(r["off"]["baseline"] != r["off"]["fill"] for r in neg)}
    for arm in ARMS:
        initial = {i for i, r in enumerate(neg) if r[arm]["sent"] - r["off"]["baseline"]}
        sent = {i for i, r in enumerate(neg) if r[arm]["sent"] - r["off"]["fill"]}
        out[arm] = dict(excludingInitial=len(initial), excludingSent=len(sent),
                        becamePositive=len(sent - initial), becameNegative=len(initial - sent))
    return out


def recount(gold_path, runs, primary_path):
    labels = load(gold_path)["rows"]
    keyed = {q["id"]: q for q in labels}
    order = sorted(keyed, key=lambda q: hashlib.sha256(("sr5-wire-order-v1|" + q).encode()).digest())
    require(len(order) == len(labels) == 152, "expected 152 distinct questions")
    primary = load(primary_path)
    differences, cells, all_rows = [], {}, []

    def compare(where, actual, expected):
        if actual != expected:
            differences.append(dict(field=where, recount=actual, primary=expected))

    def verify(rows, official, where):
        result = counts(rows)
        for field, actual in result.items():
            value = official
            for key in field.split("."):
                value = value[key]
            if isinstance(actual, list):
                value = [value["n"], value["d"]]
            compare(f"{where}.{field}", actual, value)
        return result

    for cell in CELLS:
        off, default = (read_arm(runs, cell, arm, order) for arm in ARMS)
        rows = [dict(id=q, kind=keyed[q]["kind"], direction=keyed[q]["direction"], target=set(keyed[q]["relevant"]),
                     off=off[q], default=default[q], newSem=default[q]["semantic"] - off[q]["sent"]) for q in order]
        all_rows.extend(rows)
        ref = primary["cells"][cell]
        metrics = verify(rows, ref["overall"], cell)
        near, unrelated = ([r for r in rows if r["kind"] == k] for k in ("near", "offtopic"))
        strata = {}
        for d in DIRECTIONS:
            by_d = [r for r in rows if r["direction"] == d]
            m = verify(by_d, ref["byDirection"][d], f"{cell}.{d}")
            require(m["off.answerableHit"][1] == 20 and m["falseSemanticInjection"][1] == 12,
                    f"incorrect directional quotas {d}")
            strata[d] = dict(hitOff=m["off.answerableHit"], hitDefault=m["default.answerableHit"],
                             nearFalse=m["falseSemanticInjection"])
        negative = {}
        for key, group, view in (("near", near, ref["byKind"]["near"]),
                                 ("offtopic", unrelated, ref["byKind"]["offtopic"]),
                                 ("nearCross", [r for r in near if r["direction"] in ("zh-en", "en-zh")],
                                  ref["nearCrossLanguage"])):
            negative[key] = verify(group, view, f"{cell}.{key}")["falseSemanticInjection"]
        require(negative["near"][1] == 48 and negative["offtopic"][1] == 24, "incorrect negative quotas")
        latency_delta = metrics["default.preflightP95Ms"] - metrics["off.preflightP95Ms"]
        compare(f"{cell}.preflightP95DeltaMs", latency_delta, ref["overall"]["preflightP95DeltaMs"])
        gates = dict(frozenComposition=len(near) == 48 and len(unrelated) == 24 and metrics["off.answerableHit"][1] == 80,
                     offtopicQuota=len(unrelated) >= 20, nearTotal=negative["near"][0] <= 7,
                     nearCross=negative["nearCross"][0] <= 8, offtopicFalseTurns=negative["offtopic"][0] <= 1,
                     wrongPositiveAddition=metrics["wrongPositiveSemanticAddition"][0] <= 4,
                     hitGain=metrics["default.answerableHit"][0] - metrics["off.answerableHit"][0] >= 12,
                     displaced=metrics["displaced"][0] == 0,
                     fallback=metrics["default.fallback"][0] - metrics["off.fallback"][0] <= 3)
        for d, s in strata.items():
            gates["quota-" + d] = s["hitOff"][1] == 20 and s["nearFalse"][1] == 12
            gates["noHitLoss-" + d] = s["hitDefault"][0] >= s["hitOff"][0]
            if d in ("zh-zh", "en-en"):
                gates["near-" + d] = s["nearFalse"][0] <= 3
        if cell.startswith("128-"):
            gates["warmPreflightP95"] = latency_delta <= 20
        compare(f"{cell}.gates", gates, ref["gates"])
        passed = all(gates.values())
        compare(f"{cell}.passed", passed, ref["passed"])
        cells[cell] = dict(metrics=metrics, negatives=negative, directions=strata,
                           preflightP95DeltaMs=latency_delta, fillCheck=fill_check(rows), passed=passed,
                           failedGates=[g for g, ok in gates.items() if not ok])
    totals = verify(all_rows, primary["sendWeighted"]["overall"], "sendWeighted")
    pairs, sends = len(all_rows), 2 * len(all_rows)
    compare("passed", all(c["passed"] for c in cells.values()), primary["passed"])
    for field, actual in (("independentQuestions", len(order)), ("verifiedPairs", pairs), ("verifiedSends", sends)):
        compare(field, actual, primary[field])
    distinct = {}
    for kind in ("near", "offtopic", "allNoAnswer"):
        neg = [r for r in all_rows if r["kind"] != "answerable" and (kind == "allNoAnswer" or r["kind"] == kind)]
        distinct[kind] = [len({r["id"] for r in neg if r["newSem"]}), len({r["id"] for r in neg})]
    return dict(agrees=not differences, differences=differences, uniqueQuestions=len(order), pairedTurns=pairs,
                sends=sends, format="Counts are [numerator, denominator].", cells=cells, pooled=totals,
                pooledFillCheck=fill_check(all_rows), distinctInjectedInAnyCell=distinct)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("gold", "runs", "primary", "out"):
        parser.add_argument("--" + name, type=Path, required=name != "out")
    args = parser.parse_args()
    report = recount(args.gold, args.runs, args.primary)
    payload = json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    if args.out:
        with args.out.open("x", encoding="utf-8") as stream:
            stream.write(payload)
    else:
        sys.stdout.write(payload)
    return 0 if report["agrees"] else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError) as error:
        print(f"Unscorable: {error}", file=sys.stderr)
        sys.exit(2)
