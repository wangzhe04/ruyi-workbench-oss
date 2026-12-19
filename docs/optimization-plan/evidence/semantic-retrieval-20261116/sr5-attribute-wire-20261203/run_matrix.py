"""Run the preregistered SR5 matrix serially with the frozen input and collector."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path


HERE = Path(__file__).resolve().parent
SCHEDULE = [
    ("36-sparse", "off"), ("36-sparse", "default"),
    ("128-dense", "off"), ("128-dense", "default"),
    ("36-dense", "default"), ("36-dense", "off"),
    ("128-sparse", "default"), ("128-sparse", "off"),
]


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("repo", "baseline", "candidate", "out"):
        parser.add_argument("--" + arg, required=True, type=Path)
    args = parser.parse_args()
    freeze = json.loads((HERE / "freeze.json").read_bytes())
    for name in ("inputs.json", "wire-runner.cjs", "run_matrix.py"):
        if digest(HERE / name) != freeze["files"][name]:
            raise ValueError(f"Frozen measurement file differs: {name}")
    for name, expected in freeze["repoHelpers"].items():
        if digest(args.repo / name) != expected:
            raise ValueError(f"Environment helper differs: {name}")
    packages = {"baseline": args.baseline, "candidate": args.candidate}
    for version, package in packages.items():
        for name, expected in freeze["packages"][version].items():
            if digest(package / name) != expected:
                raise ValueError(f"Packaged asset differs: {version}/{name}")
    for index, (library, arm) in enumerate(SCHEDULE):
        versions = ("baseline", "candidate") if index % 4 in (0, 3) else ("candidate", "baseline")
        for version in versions:
            print(f"Running {version} {library} {arm}", flush=True)
            package = packages[version]
            subprocess.run([
                package / "runtime/node/node.exe", HERE / "wire-runner.cjs",
                args.repo, package, HERE / "inputs.json", args.out / version, library, arm,
                freeze["packages"][version]["app/server.js"],
            ], check=True)


if __name__ == "__main__":
    main()
