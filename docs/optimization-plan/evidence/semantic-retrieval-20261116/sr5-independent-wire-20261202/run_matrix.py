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
    for arg in ("repo", "package", "out"):
        parser.add_argument("--" + arg, required=True, type=Path)
    args = parser.parse_args()
    freeze = json.loads((HERE / "freeze.json").read_bytes())
    for name in ("inputs.json", "wire-runner.cjs", "run_matrix.py"):
        if digest(HERE / name) != freeze["files"][name]:
            raise ValueError(f"Frozen measurement file differs: {name}")
    for name, expected in freeze["repoHelpers"].items():
        if digest(args.repo / name) != expected:
            raise ValueError(f"Environment helper differs: {name}")
    for name, expected in freeze["packageFiles"].items():
        if digest(args.package / name) != expected:
            raise ValueError(f"Packaged asset differs: {name}")
    args.out.mkdir(parents=True, exist_ok=True)
    for library, arm in SCHEDULE:
        print(f"Running {library} {arm}", flush=True)
        subprocess.run([
            args.package / "runtime/node/node.exe", HERE / "wire-runner.cjs",
            args.repo, args.package, HERE / "inputs.json", args.out, library, arm,
        ], check=True)


if __name__ == "__main__":
    main()
