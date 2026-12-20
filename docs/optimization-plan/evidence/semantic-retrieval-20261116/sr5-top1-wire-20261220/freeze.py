"""Write freeze.json for the one-time SR5 run. Refuses to overwrite an existing freeze."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import re
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = ("gold.json", "inputs.json", "label-review.json", "launch_once.py", "protocol.md", "run_matrix.py",
         "score_matrix.py", "verify_chronology.py", "wire-runner.cjs", "freeze.py")
PACKAGE = ("app/server.js", "runtime/node/node.exe", "resources/gemma2/portable-lock.json")
HELPERS = ("dev-harness/lib/release-checks.js", "dev-harness/lib/fake-openai-provider.js")
SCORERS = ("score_sr5.py", "recount.py")
CONSUMED = ("sr5-independent-wire-20261202", "sr5-independent-wire-20261203", "sr5-attribute-wire-20261203")


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()



def words(text):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", text).lower())


def texts(folder):
    data = json.loads((folder / "inputs.json").read_bytes())
    rows = [q["text"] for q in data["questions"]]
    rows += [m[k] for library in data["libraries"].values() for m in library for k in ("name", "description")]
    return {words(row) for row in rows}


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ("repo", "baseline", "candidate"):
        cli.add_argument("--" + name, required=True, type=Path)
    for name in ("baseline-commit", "candidate-commit"):
        cli.add_argument("--" + name, required=True)
    args = cli.parse_args()
    review = json.loads((HERE / "label-review.json").read_bytes())
    if review["status"] != "independent_label_review_passed":
        raise ValueError("label review has not passed")
    for name in ("inputs", "gold"):
        if review[name + "Sha256"] != sha(HERE / (name + ".json")):
            raise ValueError("reviewed file differs: " + name)
    ids = [q["id"] for q in json.loads((HERE / "inputs.json").read_bytes())["questions"]]
    order = sorted(ids, key=lambda q: (hashlib.sha256(("sr5-wire-order-v1|" + q).encode()).hexdigest(), q))
    freeze = {
        "frozenAtUtc": datetime.now(timezone.utc).isoformat(),
        "baselineCommit": args.baseline_commit, "candidateCommit": args.candidate_commit,
        "packages": {v: {f: sha(getattr(args, v) / f) for f in PACKAGE} for v in ("baseline", "candidate")},
        "repoHelpers": {f: sha(args.repo / f) for f in HELPERS},
        "scorers": {f: sha(HERE.parent / "sr5-independent-wire-20261202" / f) for f in SCORERS},
        "files": {f: sha(HERE / f) for f in FILES},
        "orderSha256": hashlib.sha256("\n".join(order).encode()).hexdigest(),
        "normalizedTextOverlap": {d: len(texts(HERE) & texts(HERE.parent / d)) for d in CONSUMED},
    }
    with (HERE / "freeze.json").open("x", encoding="utf-8", newline="\n") as out:
        out.write(json.dumps(freeze, indent=2) + "\n")
