"""Claim one output directory before dispatching the frozen first-send matrix."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import subprocess
import sys


HERE = Path(__file__).resolve().parent


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for opt in ("repo", "baseline", "candidate", "out"):
        cli.add_argument("--" + opt, required=True, type=Path)
    args = cli.parse_args()
    freeze = HERE / "freeze.json"
    raw = freeze.read_bytes()
    for name, digest in json.loads(raw)["files"].items():
        if hashlib.sha256((HERE / name).read_bytes()).hexdigest() != digest:
            raise ValueError("preregistered file changed: " + name)
    args.out.mkdir(parents=True, exist_ok=False)
    marker = {"frozenSha256": hashlib.sha256(raw).hexdigest(),
              "launchedAtUtc": datetime.now(timezone.utc).isoformat()}
    with (args.out / "launched.json").open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(marker, stream)
        stream.write("\n")
    subprocess.run([sys.executable, "-B", HERE / "run_matrix.py", *sys.argv[1:]], check=True)
