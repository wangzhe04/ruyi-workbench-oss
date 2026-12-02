"""Synthetic-only scorer checks. No evaluation corpus or product output is an input."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from score_sr5 import ARMS, CELLS, DIRECTIONS, breakdown, capture, compare, gate_checks, indexed, read_arm, score, tally, validate_design, verify_receipts


def gold(qid, kind="answerable", direction="en-en", targets=("m0", "m1")):
    return {"id": qid, "kind": kind, "direction": direction,
            "relevant": list(targets) if kind == "answerable" else [],
            "nearMemoryId": "m2" if kind == "near" else None}


def raw(qid, arm, wire=(), sem=(), fill=(), final_fill=(), ms=1, fallback=False, warm=True):
    return {"event": "result", "questionId": qid, "bankSize": 36, "libraryId": "36-dense", "ruleDensity": "dense", "arm": arm,
            "sessionId": f"{arm}/{qid}", "wireLines": [{"id": i} for i in wire],
            "wireSections": [], "knownLinksAnywhere": list(wire), "requestBytes": 10, "requestSha256": "x"*64,
            "preflightIds": list(wire), "retainedSemanticIds": list(sem),
            "wireIds": list(wire), "semanticIds": list(sem), "baselineFillIds": list(fill),
            "fillIds": list(final_fill), "latencyMs": ms, "sendToProviderMs": ms + 2,
            "sendToReturnMs": ms + 3, "status": "timeout" if fallback else "reranked",
            "fallback": fallback, "warm": warm}


BANK = {f"m{i}" for i in range(36)}


def ready(arm):
    return {"event": "ready", "materializedAdditionSwitch": arm == "default",
            "storedAdditionSwitch": None if arm == "default" else False}


def started(result):
    qid = result["questionId"]
    return {k: result[k] for k in ("sessionId", "questionId", "bankSize", "libraryId", "ruleDensity", "arm")} | {
        "event": "started", "querySha256": hashlib.sha256(("example " + qid).encode()).hexdigest()}


def pair(label, off, default):
    return compare(label, capture(off, BANK, "off"), capture(default, BANK, "default"))


def composition():
    result = []
    for d in DIRECTIONS:
        result.extend(gold(f"{d}/a/{i}", direction=d) for i in range(20))
        result.extend(gold(f"{d}/n/{i}", "near", d) for i in range(12))
    for lang in ("zh", "en"):
        result.extend(gold(f"{lang}/o/{i}", "offtopic", lang) for i in range(12))
    return result


class ScoreTests(unittest.TestCase):
    def test_semantic_attribution_and_raw_whole_path(self):
        label = gold("q", "near")
        closed = raw("q", "off", ["m0"], fill=["m0"], final_fill=["m0"])
        opened = raw("q", "default", ["m0", "m1"], ["m0"], fill=["m0"])
        r = pair(label, closed, opened)
        self.assertEqual(r["semanticNewIds"], [])
        self.assertEqual(r["sameWireSemanticIds"], ["m0"])
        self.assertEqual(r["unattributedNewIds"], ["m1"])
        s = tally([r])
        self.assertEqual(s["falseSemanticInjection"]["n"], 0)
        self.assertEqual(s["falseDirectSemantic"]["n"], 1)
        self.assertEqual(s["falseAnyNewWireId"]["n"], 1)
        for arm in ARMS:
            self.assertEqual(s[arm]["noAnswerAnyWireMemory"]["n"], 1)
        self.assertEqual(s["off"]["noAnswerExcludingOffBaselineFills"]["n"], 0)
        self.assertEqual(s["default"]["noAnswerExcludingOffBaselineFills"]["n"], 1)
        opened["semanticIds"] = ["m1"]
        self.assertEqual(tally([pair(label, closed, opened)])["falseSemanticInjection"]["pct"], 100)

    def test_multitarget_loss_denominators_and_net_gain(self):
        q = gold("q")
        r1 = pair(q, raw("q", "off", ["m0", "m1"]), raw("q", "default", ["m1", "m2"], ["m2"]))
        r2 = pair(q, raw("q", "off", ["m1"]), raw("q", "default"))
        r3 = pair(q, raw("q", "off"), raw("q", "default", ["m0"], ["m0"]))
        r4 = pair(gold("z", "near"), raw("z", "off"), raw("z", "default"))
        s = tally([r1, r2, r3, r4])
        self.assertEqual(s["displaced"], {"n": 1, "d": 3, "pct": 33.3333})
        self.assertEqual(s["displacedAmongBaselineHits"]["d"], 2)
        self.assertEqual(s["recovered"]["n"], 1)
        self.assertEqual(s["hitGainPp"], 0)
        self.assertEqual(s["lostTargetCount"], 2)
        self.assertEqual(s["wrongPositiveSemanticAddition"]["d"], 3)
        self.assertEqual(s["wrongPositiveSemanticAddition"]["n"], 1)
        same_wrong = pair(q, raw("q", "off", ["m2"]), raw("q", "default", ["m2"], ["m2"]))
        self.assertEqual(tally([same_wrong])["wrongPositiveDirectSemantic"]["n"], 1)
        self.assertEqual(tally([same_wrong])["wrongPositiveSemanticAddition"]["n"], 0)

    def test_missing_and_invalid_observations_rejected(self):
        for field, value in (("semanticIds", None), ("latencyMs", None), ("latencyMs", True),
                             ("latencyMs", float("nan")), ("wireIds", ["m0", "m0"]), ("wireIds", ["unknown"]),
                             ("semanticIds", ["m1"]), ("status", ""), ("warm", 0), ("fallback", True)):
            with self.subTest(field=field, value=value), self.assertRaises(ValueError):
                capture(raw("q", "default") | {field: value}, BANK, "default")
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "raw.jsonl"
            result = raw("q", "off")
            start = started(result)
            for records in ([], [result], [start, result, result], [start, start, result],
                            [start, result, start], [start, ready("off"), result],
                            [start | {"querySha256": "wrong"}, result], [start, result | {"sessionId": "wrong"}],
                            [start, result | {"wireLines": [{"id": "m0"}]}],
                            [start, result | {"event": "error"}]):
                path.write_text("\n".join(json.dumps(r) for r in [ready("off"), *records]), encoding="utf-8")
                with self.assertRaises(ValueError):
                    read_arm(path, "36-dense", "off", {"q": start["querySha256"]}, BANK)

    def test_latency_uses_difference_of_absolute_nearest_rank_p95(self):
        q = gold("x")
        rows = [pair(q, raw("x", "off", ms=2 if i == 0 else 50),
                     raw("x", "default", ms=50 if i == 0 else 49)) for i in range(16)]
        s = tally(rows)
        self.assertEqual(s["preflightP95DeltaMs"], 0)
        self.assertEqual(s["default"]["preflightP95Ms"], 50)
        rows[-1]["default"]["warm"] = False
        self.assertFalse(gate_checks(breakdown(rows), 128)["warmPreflightP95"])

    def test_exact_thresholds_and_strata(self):
        labels = composition()
        def simulate(cross_errors, extra_fallbacks, added_positives=12):
            rows = []
            pos = cross = 0
            for i, q in enumerate(labels):
                sem = []
                if q["kind"] == "answerable":
                    if pos < added_positives:
                        sem = ["m0"]
                    pos += 1
                if q["kind"] == "near" and q["direction"] in ("zh-en", "en-zh"):
                    if cross < cross_errors:
                        sem = ["m2"]
                    cross += 1
                rows.append(pair(q, raw(q["id"], "off"), raw(q["id"], "default", sem, sem, fallback=i < extra_fallbacks)))
            return gate_checks(breakdown(rows), 128)
        self.assertTrue(all(simulate(7, 3).values()))
        self.assertFalse(simulate(8, 3)["nearTotal"])
        self.assertTrue(simulate(8, 3)["nearCross"])  # 8 / 24 exactly one-third
        self.assertFalse(simulate(9, 3)["nearCross"])
        self.assertFalse(simulate(0, 4)["fallback"])
        self.assertFalse(simulate(0, 3, added_positives=11)["hitGain"])

    def test_end_to_end_repeated_queries_across_conditions(self):
        labels = composition()
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            inputs = {"libraries": {cell: [{"id": f"m{i}"} for i in range(int(cell.split("-")[0]))] for cell in CELLS},
                      "questions": [{"id": q["id"], "text": "example " + q["id"]} for q in labels]}
            (root / "inputs").write_text(json.dumps(inputs), encoding="utf-8")
            (root / "gold").write_text(json.dumps({"rows": labels}), encoding="utf-8")
            for cell in CELLS:
                size, density = cell.split("-")
                for arm in ARMS:
                    folder = root / cell / arm
                    folder.mkdir(parents=True)
                    lines = [json.dumps(ready(arm))]
                    receipts = []
                    for index, q in enumerate(labels, 1):
                        sem = ["m0"] if q["kind"] == "answerable" and arm == "default" else []
                        record = raw(q["id"], arm, sem, sem) | {"bankSize": int(size), "libraryId": cell, "ruleDensity": density}
                        lines.append(json.dumps(started(record)))
                        lines.append(json.dumps(record))
                        receipts.append(json.dumps(record | {"event": "wire", "requestOrdinal": 1, "questionOrdinal": index,
                                                             "querySha256": started(record)["querySha256"]}))
                    (folder / "raw.jsonl").write_text("\n".join(lines), encoding="utf-8")
                    (folder / "wire.jsonl").write_text("\n".join(receipts), encoding="utf-8")
            s = score(root / "inputs", root / "gold", root, root / "pairs")
            self.assertTrue(s["passed"])
            self.assertEqual(s["independentQuestions"], 152)
            self.assertEqual(s["verifiedSends"], 1216)
            self.assertEqual(s["sendWeighted"]["overall"]["noAnswer"], 288)
            self.assertEqual(s["byRuleDensity"]["dense"]["overall"]["answerable"], 160)
            self.assertEqual(s["byBankSize"]["36"]["byDirection"]["zh-en"]["noAnswer"], 24)
            self.assertEqual(len((root / "pairs").read_text().splitlines()), 608)
            hashes = {q["id"]: started(raw(q["id"], arm))["querySha256"] for q in labels}
            captured, _ = read_arm(folder / "raw.jsonl", cell, arm, hashes, BANK)
            for altered in (receipts[:-1], receipts + receipts[-1:], [receipts[0].replace('"requestBytes": 10', '"requestBytes": 12'), *receipts[1:]]):
                (folder / "wire.jsonl").write_text("\n".join(altered), encoding="utf-8")
                with self.assertRaises(ValueError):
                    verify_receipts(folder / "wire.jsonl", captured, hashes)
            inputs["questions"][0]["text"] = inputs["questions"][1]["text"].upper()
            with self.assertRaises(ValueError):
                validate_design(inputs, indexed(labels))


if __name__ == "__main__":
    unittest.main()
