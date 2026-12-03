"""Score two preregistered versions and package the original receiver receipts."""
import argparse
import gzip
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


HERE = Path(__file__).resolve().parent
ORIGINAL = HERE.parent / "sr5-independent-wire-20261202"
ARMS = ("off", "default")
CELLS = ("36-sparse", "36-dense", "128-sparse", "128-dense")


def read(path):
    return json.loads(path.read_bytes())


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def summarize(view):
    all_rows = view["overall"]
    def rate(key):
        item = all_rows[key]
        return [item["n"], item["d"]]
    result = {
        "noAnswerFalse": rate("falseSemanticInjection"),
        "nearFalse": view["byKind"]["near"]["falseSemanticInjection"]["n"],
        "crossNearFalse": view["nearCrossLanguage"]["falseSemanticInjection"]["n"],
        "offtopicFalse": view["byKind"]["offtopic"]["falseSemanticInjection"]["n"],
        "wrongPositive": rate("wrongPositiveSemanticAddition"),
        "displaced": rate("displaced"),
        "hitGainPp": all_rows["hitGainPp"],
        "fallbackDeltaPp": all_rows["fallbackGainPp"],
        "preflightP95DeltaMs": all_rows["preflightP95DeltaMs"],
        "nearFalseByDirection": {},
    }
    for direction in ("zh-zh", "zh-en", "en-zh", "en-en"):
        result["nearFalseByDirection"][direction] = view["byDirection"][direction]["falseSemanticInjection"]["n"]
    for arm in ARMS:
        metrics = all_rows[arm]
        result[arm] = {key: metrics[key] for key in ("answerableHit","noAnswerAnyWireMemory",
            "noAnswerExcludingOffBaselineFills","fallback","fallbackReasons","preflightP95Ms","sendToProviderP95Ms")}
    if "gates" in view:
        result["failedChecks"] = [k for k, passed in view["gates"].items() if not passed]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runs", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    freeze = read(HERE / "freeze.json")
    for file, digest in freeze["files"].items():
        if sha(HERE / file) != digest:
            raise ValueError(f"Preregistered file differs: {file}")
    for file, digest in freeze["scorers"].items():
        if sha(ORIGINAL / file) != digest:
            raise ValueError(f"Original scorer differs: {file}")
    summary = {"uniqueQuestions": 152, "versions": {}, "actualRequests": 0}
    all_sessions = set()
    with tempfile.TemporaryDirectory() as work, ZipFile(args.out / "requests.zip", "x", ZIP_DEFLATED) as archive:
        tmp = Path(work)
        for version, expected in freeze["packages"].items():
            runs = args.runs / version
            for cell in CELLS:
                for arm in ARMS:
                    group = runs / cell / arm
                    binding = read(group / "binding.json")
                    assert binding["inputSha256"] == freeze["files"]["inputs.json"]
                    assert binding["questionOrderSha256"] == freeze["orderSha256"]
                    assert binding["runnerSha256"] == freeze["files"]["wire-runner.cjs"]
                    assert binding["serverSha256"] == expected["app/server.js"]
                    assert binding["nodeSha256"] == expected["runtime/node/node.exe"]
                    assert binding["modelLockSha256"] == expected["resources/gemma2/portable-lock.json"]
                    assert binding["releaseEnvironmentSha256"] == freeze["repoHelpers"]["dev-harness/lib/release-checks.js"]
                    assert binding["providerHelperSha256"] == freeze["repoHelpers"]["dev-harness/lib/fake-openai-provider.js"]
                    receipts = [json.loads(line) for line in (group / "wire.jsonl").read_bytes().splitlines()]
                    sessions = {r["sessionId"] for r in receipts}
                    assert len(receipts) == len(sessions) == 152 and sessions.isdisjoint(all_sessions)
                    all_sessions.update(sessions)
                    for name in ("binding.json", "raw.jsonl", "wire.jsonl"):
                        archive.write(group / name, f"{version}/{cell}/{arm}/{name}")
            primary, pairs, other = (tmp / (version + ext) for ext in ("-scores.json","-pairs.jsonl","-recount.json"))
            subprocess.run([sys.executable, "-B", ORIGINAL/"score_sr5.py", "--inputs", HERE/"inputs.json",
                "--gold", HERE/"gold.json", "--runs", runs, "--out", primary, "--pairs", pairs], check=True)
            subprocess.run([sys.executable, "-B", ORIGINAL/"recount.py", "--gold", HERE/"gold.json",
                "--runs", runs, "--primary", primary, "--out", other], check=True)
            data, check = read(primary), read(other)
            assert check["agrees"] and data["verifiedSends"] == 1216
            summary["versions"][version] = {"passed": data["passed"],
                "anyCellNoAnswer": check["distinctInjectedInAnyCell"]["allNoAnswer"],
                "overall": summarize(data["sendWeighted"]),
                "cells": {cell: summarize(data["cells"][cell]) for cell in CELLS}}
            summary["actualRequests"] += data["verifiedSends"]
            for f in (primary, pairs, other):
                (args.out / (f.name + ".gz")).write_bytes(gzip.compress(f.read_bytes(), mtime=0))
    assert summary["actualRequests"] == len(all_sessions) == 2432
    summary["archiveSha256"] = sha(args.out / "requests.zip")
    (args.out / "summary.json").write_bytes((json.dumps(summary, ensure_ascii=False, indent=2)+"\n").encode())


if __name__ == "__main__":
    main()
