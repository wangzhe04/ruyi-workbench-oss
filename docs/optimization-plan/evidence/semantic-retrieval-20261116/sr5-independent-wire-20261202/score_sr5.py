"""Score frozen SR5 auto-send pairs using only question labels and captured results."""
import argparse
import hashlib
import json
import math
import sys
import unicodedata
from collections import Counter
from fractions import Fraction
from pathlib import Path


ARMS = ("off", "default")
CELLS = ("36-dense", "36-sparse", "128-dense", "128-sparse")
DIRECTIONS = ("zh-zh", "en-en", "zh-en", "en-zh")
KINDS = ("answerable", "near", "offtopic")


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def id_set(value, field):
    check(isinstance(value, list) and all(isinstance(x, str) and x for x in value),
          f"invalid list of IDs in {field}")
    check(len(set(value)) == len(value), f"duplicate ID in {field}")
    return set(value)


def indexed(rows):
    result = {}
    for row in rows:
        key = row["id"]
        check(isinstance(key, str) and key and key not in result, f"invalid or duplicate ID {key!r}")
        result[key] = row
    return result


def validate_design(inputs, gold):
    questions = indexed(inputs["questions"])
    check(questions.keys() == gold.keys(), "unpaired question IDs in inputs and gold")
    seen = set()
    for qid, q in questions.items():
        norm = " ".join(unicodedata.normalize("NFKC", q["text"]).casefold().split())
        check(norm and norm not in seen, f"empty or repeated normalized question at {qid}")
        seen.add(norm)
    bank_ids = {}
    check(set(inputs["libraries"]) == set(CELLS), "unexpected set of library conditions")
    for cell, entries in inputs["libraries"].items():
        bank_ids[cell] = set(indexed(entries))
        check(len(bank_ids[cell]) == int(cell.split("-")[0]), f"incorrect size in {cell}")
    common = set.intersection(*bank_ids.values())
    for qid, row in gold.items():
        kind, direction, targets = row["kind"], row["direction"], id_set(row["relevant"], qid)
        check(kind in KINDS and direction in (("zh", "en") if kind == "offtopic" else DIRECTIONS),
              f"invalid question class or direction at {qid}")
        check((kind == "answerable") == bool(targets) and targets <= common,
              f"invalid or missing target(s) at {qid}")
        near_id = row["nearMemoryId"]
        check((near_id in common) if kind == "near" else near_id is None,
              f"invalid nearMemoryId at {qid}")
    return bank_ids


def capture(row, bank, arm):
    ids = {key: id_set(row[key], key) for key in ("wireIds", "semanticIds", "baselineFillIds", "fillIds")}
    check(all(items <= bank for items in ids.values()), "record contains ID absent from this library")
    check(ids["semanticIds"] <= ids["wireIds"] and ids["fillIds"] <= ids["wireIds"],
          "semantic/final fill attribution lacks matching provider evidence")
    check(arm != "off" or not ids["semanticIds"], "off arm has semantic addition")
    check(row["status"] is None or (isinstance(row["status"], str) and row["status"]),
          "invalid observed rerank status")
    check(isinstance(row["fallback"], bool) and row["fallback"] == (row["status"] != "reranked"),
          "invalid fallback measurement")
    check(isinstance(row["warm"], bool), "unobserved warm state")
    for field in ("latencyMs", "sendToProviderMs", "sendToReturnMs"):
        value = row[field]
        check(type(value) in (int, float) and math.isfinite(value) and value >= 0,
              f"unobserved or invalid {field}")
    return row | ids


def read_arm(path, cell, arm, question_hashes, bank):
    result = {}
    started = {}
    ready_events = 0
    sessions = set()
    size, density = cell.split("-")
    with path.open(encoding="utf-8-sig") as stream:
        for lineno, line in enumerate(stream, 1):
            if not line.strip():
                continue
            try:
                row = json.loads(line)
                if row["event"] == "ready":
                    check(len(started) == len(result), "new process during an unfinished send")
                    check(row["materializedAdditionSwitch"] is (arm == "default"), "unexpected effective switch")
                    check(row["storedAdditionSwitch"] is (None if arm == "default" else False),
                          "unexpected stored switch")
                    ready_events += 1
                    continue
                check(row["event"] in ("started", "result"), f"unexpected event {row['event']!r}")
                qid = row["questionId"]
                check(ready_events and qid in question_hashes, f"unready or unknown question ID {qid!r}")
                check(row["bankSize"] == int(size) and row["ruleDensity"] == density and row["arm"] == arm
                      and row["libraryId"] == cell, "event assigned to wrong condition")
                if row["event"] == "started":
                    check(qid not in started and qid not in result, f"duplicate or late start for {qid!r}")
                    check(row["querySha256"] == question_hashes[qid], "query hash differs from frozen input")
                    session = row["sessionId"]
                    check(isinstance(session, str) and session and session not in sessions, "reused/missing session")
                    sessions.add(session)
                    started[qid] = session
                    continue
                check(qid in started and qid not in result, f"missing start or duplicate result for {qid!r}")
                check(row["sessionId"] == started[qid], "session differs from started event")
                check(row["wireIds"] == [line["id"] for line in row["wireLines"]], "provider line/ID mismatch")
                retained = id_set(row["retainedSemanticIds"], "retainedSemanticIds")
                preflight = id_set(row["preflightIds"], "preflightIds")
                check(set(row["semanticIds"]) == (retained & preflight & set(row["wireIds"])),
                      "inconsistent semantic attribution across merge/preflight/wire")
                result[qid] = capture(row, bank, arm)
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(f"{path} line {lineno}: {exc}") from exc
    missing = set(question_hashes) - result.keys()
    check(not missing, f"{path}: {len(missing)} missing result(s); first IDs {sorted(missing)[:8]}")
    return result, ready_events


def verify_receipts(path, result, question_hashes):
    seen = set()
    expected_fields = ("questionId", "libraryId", "bankSize", "ruleDensity", "arm", "sessionId",
                       "requestSha256", "requestBytes", "wireLines", "wireSections", "knownLinksAnywhere")
    with path.open(encoding="utf-8-sig") as stream:
        for line in stream:
            if not line.strip():
                continue
            wire = json.loads(line)
            qid = wire["questionId"]
            check(wire["event"] == "wire" and qid in result and qid not in seen,
                  f"{path}: unexpected/duplicate receipt for {qid!r}")
            check(wire["questionOrdinal"] == len(seen) + 1 and wire["requestOrdinal"] == 1,
                  f"{path}: missing/repeated/out-of-order receipt for {qid!r}")
            check(wire["querySha256"] == question_hashes[qid], f"{path}: wrong question for {qid!r}")
            check(all(wire[key] == result[qid][key] for key in expected_fields)
                  and wire["wireIds"] == [ln["id"] for ln in result[qid]["wireLines"]],
                  f"{path}: provider receipt differs from result for {qid!r}")
            seen.add(qid)
    check(seen == result.keys(), f"{path}: missing {len(result) - len(seen)} receipt(s)")


def compare(q, off, default):
    targets = set(q["relevant"])
    base, test = off["wireIds"], default["wireIds"]
    raw_new = test - base
    semantic = raw_new & default["semanticIds"]
    base_hit, test_hit = targets & base, targets & test
    return {
        "id": q["id"], "kind": q["kind"], "direction": q["direction"],
        "hitOff": bool(base_hit), "hitDefault": bool(test_hit),
        "recovered": bool(test_hit and not base_hit), "displaced": bool(base_hit and not test_hit),
        "lostTargetIds": sorted(base_hit - test_hit), "rawNewIds": sorted(raw_new),
        "semanticNewIds": sorted(semantic), "unattributedNewIds": sorted(raw_new - semantic),
        "directSemanticIds": sorted(default["semanticIds"]),
        "directWrongSemanticIds": sorted(default["semanticIds"] - targets),
        "wrongNew": bool(semantic - targets), "rawWrongNew": bool(raw_new - targets),
        "sameWireSemanticIds": sorted(base & default["semanticIds"]),
        "off": off, "default": default,
    }


def rate(n, d):
    return {"n": n, "d": d, "pct": round(100 * n / d, 4) if d else None}


def frequency(rows, predicate):
    return rate(sum(bool(predicate(row)) for row in rows), len(rows))


def p95(values):
    return sorted(values)[math.ceil(0.95 * len(values)) - 1] if values else None


def delta(a, b):
    return None if a is None or b is None else a - b


def tally(rows):
    pos = [r for r in rows if r["kind"] == "answerable"]
    neg = [r for r in rows if r["kind"] != "answerable"]
    out = {
        "sendPairs": len(rows), "distinctQuestions": len({r["id"] for r in rows}),
        "answerable": len(pos), "noAnswer": len(neg),
        "recovered": frequency(pos, lambda r: r["recovered"]),
        "displaced": frequency(pos, lambda r: r["displaced"]),
        "displacedAmongBaselineHits": frequency([r for r in pos if r["hitOff"]], lambda r: r["displaced"]),
        "lostTargetCount": sum(len(r["lostTargetIds"]) for r in pos),
        "turnsLosingAnyTarget": frequency(pos, lambda r: r["lostTargetIds"]),
        "wrongPositiveSemanticAddition": frequency(pos, lambda r: r["wrongNew"]),
        "wrongPositiveDirectSemantic": frequency(pos, lambda r: r["directWrongSemanticIds"]),
        "wrongPositiveAnyNewWireId": frequency(pos, lambda r: r["rawWrongNew"]),
        "falseSemanticInjection": frequency(neg, lambda r: r["semanticNewIds"]),
        "falseDirectSemantic": frequency(neg, lambda r: r["directSemanticIds"]),
        "falseAnyNewWireId": frequency(neg, lambda r: r["rawNewIds"]),
        "unattributedNewWireId": frequency(rows, lambda r: r["unattributedNewIds"]),
        "acceptedAlreadyInOffWire": frequency(rows, lambda r: r["sameWireSemanticIds"]),
    }
    for arm, hit in zip(ARMS, ("hitOff", "hitDefault")):
        warm = [r[arm] for r in rows if r[arm]["warm"]]
        out[arm] = {
            "answerableHit": frequency(pos, lambda r: r[hit]),
            "noAnswerAnyWireMemory": frequency(neg, lambda r: r[arm]["wireIds"]),
            "noAnswerExcludingOffBaselineFills": frequency(neg, lambda r: r[arm]["wireIds"] - r["off"]["baselineFillIds"]),
            "fallback": frequency(rows, lambda r: r[arm]["fallback"]),
            "fallbackReasons": dict(Counter((r[arm].get("fallbackReason") or r[arm]["status"] or "no-status")
                                            for r in rows if r[arm]["fallback"])),
            "warmCount": len(warm),
            "preflightP95Ms": p95([r["latencyMs"] for r in warm]),
            "sendToProviderP95Ms": p95([r["sendToProviderMs"] for r in warm]),
            "sendToReturnP95Ms": p95([r["sendToReturnMs"] for r in warm]),
        }
    out["hitGainPp"] = rate(out["default"]["answerableHit"]["n"] - out["off"]["answerableHit"]["n"], len(pos))["pct"]
    out["fallbackGainPp"] = rate(out["default"]["fallback"]["n"] - out["off"]["fallback"]["n"], len(rows))["pct"]
    out["preflightP95DeltaMs"] = delta(out["default"]["preflightP95Ms"], out["off"]["preflightP95Ms"])
    return out


def breakdown(rows):
    return {
        "overall": tally(rows),
        "byKind": {k: tally([r for r in rows if r["kind"] == k]) for k in KINDS},
        "byDirection": {d: tally([r for r in rows if r["direction"] == d])
                        for d in (*DIRECTIONS, "zh", "en")},
        "nearCrossLanguage": tally([r for r in rows if r["kind"] == "near" and r["direction"] in ("zh-en", "en-zh")]),
    }


def gate_checks(view, size):
    all_rows, by_kind, dirs = view["overall"], view["byKind"], view["byDirection"]
    positive, near, off_topic = (by_kind[k] for k in KINDS)
    def within(measure, frac):
        return measure["d"] > 0 and Fraction(measure["n"], measure["d"]) <= frac
    pos = all_rows["answerable"]
    total = all_rows["sendPairs"]
    gained = all_rows["default"]["answerableHit"]["n"] - all_rows["off"]["answerableHit"]["n"]
    more_fallbacks = all_rows["default"]["fallback"]["n"] - all_rows["off"]["fallback"]["n"]
    tests = {
        "frozenComposition": [by_kind[k]["sendPairs"] for k in KINDS] == [80, 48, 24],
        "offtopicQuota": off_topic["noAnswer"] >= 20,
        "nearTotal": within(near["falseSemanticInjection"], Fraction(15, 100)),
        "nearCross": within(view["nearCrossLanguage"]["falseSemanticInjection"], Fraction(1, 3)),
        "offtopicFalseTurns": off_topic["falseSemanticInjection"]["n"] <= 1,
        "wrongPositiveAddition": within(positive["wrongPositiveSemanticAddition"], Fraction(5, 100)),
        "hitGain": pos > 0 and Fraction(gained, pos) >= Fraction(15, 100),
        "displaced": positive["displaced"]["n"] == 0,
        "fallback": total > 0 and Fraction(more_fallbacks, total) <= Fraction(2, 100),
    }
    for d in DIRECTIONS:
        v = dirs[d]
        tests[f"quota-{d}"] = v["answerable"] >= 16 and v["noAnswer"] >= 10
        tests[f"noHitLoss-{d}"] = v["default"]["answerableHit"]["n"] >= v["off"]["answerableHit"]["n"]
        if d in ("zh-zh", "en-en"):
            tests[f"near-{d}"] = within(v["falseSemanticInjection"], Fraction(1, 4))
    if size == 128:
        tests["warmPreflightP95"] = (
            total > 0 and all(all_rows[arm]["warmCount"] == total for arm in ARMS)
            and all_rows["preflightP95DeltaMs"] <= 20)
    return tests


def score(inputs_path, gold_path, runs, evidence_path=None):
    gold = indexed(read_json(gold_path)["rows"])
    inputs = read_json(inputs_path)
    banks = validate_design(inputs, gold)
    question_hashes = {q["id"]: hashlib.sha256(q["text"].encode("utf-8")).hexdigest() for q in inputs["questions"]}
    hashes = {"inputs": sha(inputs_path), "gold": sha(gold_path), "scorer": sha(Path(__file__))}
    cells = {}
    rows = []
    for cell in CELLS:
        captured = {}
        ready = {}
        for arm in ARMS:
            path = runs / cell / arm / "raw.jsonl"
            captured[arm], ready[arm] = read_arm(path, cell, arm, question_hashes, banks[cell])
            hashes[f"{cell}/{arm}"] = sha(path)
            receipts = path.with_name("wire.jsonl")
            verify_receipts(receipts, captured[arm], question_hashes)
            hashes[f"{cell}/{arm}/wire"] = sha(receipts)
        paired = [compare(q, captured["off"][key], captured["default"][key]) | {"cell": cell}
                  for key, q in gold.items()]
        view = breakdown(paired)
        checks = gate_checks(view, int(cell.split("-")[0]))
        cells[cell] = view | {"gates": checks, "passed": all(checks.values()), "readyEvents": ready}
        rows.extend(paired)
    if evidence_path:
        with evidence_path.open("x", encoding="utf-8") as f:
            for r in rows:
                public = {k: v for k, v in r.items() if k not in ARMS}
                f.write(json.dumps(public, ensure_ascii=False) + "\n")
    discrepancies = [r for r in rows if r["unattributedNewIds"]]
    return {
        "verifiedPairs": len(rows), "verifiedSends": len(rows) * 2,
        "independentQuestions": len(gold), "hashes": hashes,
        "passed": all(c["passed"] for c in cells.values()), "cells": cells,
        "sendWeighted": breakdown(rows),
        "byBankSize": {s: breakdown([r for r in rows if r["cell"].startswith(s + "-")]) for s in ("36", "128")},
        "byRuleDensity": {d: breakdown([r for r in rows if r["cell"].endswith("-" + d)]) for d in ("dense", "sparse")},
        "unattributedNewIdPairCount": len(discrepancies),
        "unattributedNewIdPairs": [{"cell": r["cell"], "id": r["id"], "new": r["unattributedNewIds"]} for r in discrepancies],
    }


def main():
    args = argparse.ArgumentParser(description=__doc__)
    for name in ("inputs", "gold", "runs", "out"):
        args.add_argument("--" + name, type=Path, required=True)
    args.add_argument("--pairs", type=Path, help="Optional per-question-per-cell audit JSONL")
    a = args.parse_args()
    try:
        check(not a.out.exists(), "use a fresh output path")
        result = score(a.inputs, a.gold, a.runs, a.pairs)
        with a.out.open("x", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2, allow_nan=False)
            f.write("\n")
        print(f"Scored {result['verifiedPairs']} complete pairs for {result['independentQuestions']} independent questions; passed={result['passed']}")
    except (KeyError, TypeError, ValueError, OSError) as exc:
        print(f"Unscorable: {exc}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
