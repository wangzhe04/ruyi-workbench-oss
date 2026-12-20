"""Repeat the consumed SR5 question set on a later build. A regression check, never a new acceptance run.

The frozen files in this folder accept only the build they were frozen for and must not change. This script copies them
to a new directory, freezes the copy for the two given packages, runs the same 2,432 sends and scores them with the same
two scorers. Packages are extracted Ruyi packages (or directories with the same app/, runtime/ and resources/ layout).

    python -X utf8 -B regression.py --repo <checkout> --baseline <package> --baseline-commit <commit>
        --candidate <package> --candidate-commit <commit> --out <new directory>

--prepare-only stops after freezing the copy. Exit code 0: the candidate passed every limit in all four libraries.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
SCORERS = "sr5-independent-wire-20261202"


def prepare(out):
    """Copy the frozen tools and what they read from neighbouring folders. Returns the working copy of this folder."""
    work = out / "evidence" / HERE.name
    work.mkdir(parents=True)
    frozen = json.loads((HERE / "freeze.json").read_bytes())
    for name in frozen["files"]:
        shutil.copyfile(HERE / name, work / name)
    for folder in frozen["normalizedTextOverlap"]:
        target = work.parent / folder
        target.mkdir()
        for name in ("inputs.json", *(frozen["scorers"] if folder == SCORERS else ())):
            shutil.copyfile(HERE.parent / folder / name, target / name)
    return work, frozen


def build_digest(repo, commit, package):
    """Return the package's server digest after checking that it is the build committed there."""
    actual = hashlib.sha256((package / "app/server.js").read_bytes()).hexdigest()
    committed = subprocess.run(["git", "-C", repo, "show", commit + ":ruyi-workbench/app/server.js"],
                               check=True, stdout=subprocess.PIPE).stdout
    if hashlib.sha256(committed).hexdigest() != actual:
        raise SystemExit(f"{package} does not contain the server.js of commit {commit}")
    return actual


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("repo", "baseline", "candidate", "out"):
        cli.add_argument("--" + name, required=True, type=lambda value: Path(value).resolve())
    for name in ("baseline-commit", "candidate-commit"):
        cli.add_argument("--" + name, required=True)
    cli.add_argument("--prepare-only", action="store_true")
    args = cli.parse_args()
    servers = {version: build_digest(args.repo, getattr(args, version + "_commit"), getattr(args, version))
               for version in ("baseline", "candidate")}
    if servers["baseline"] == servers["candidate"]:
        raise SystemExit("Baseline and candidate are the same build")
    args.out.mkdir()
    work, frozen = prepare(args.out)

    def step(script, *options):
        print("==", script, flush=True)
        subprocess.run([sys.executable, "-X", "utf8", "-B", work / script, *options], check=True)

    packages = ["--repo", args.repo, "--baseline", args.baseline, "--candidate", args.candidate]
    step("freeze.py", *packages, "--baseline-commit", args.baseline_commit, "--candidate-commit", args.candidate_commit)
    copy = json.loads((work / "freeze.json").read_bytes())
    for key in ("files", "scorers", "repoHelpers", "orderSha256"):
        if copy[key] != frozen[key]:
            raise SystemExit("Differs from the original run: " + key)
    if args.prepare_only:
        print("Prepared", work)
        raise SystemExit(0)
    runs = args.out / "receipts"
    step("launch_once.py", *packages, "--out", runs)
    step("verify_chronology.py", "--runs", runs, "--out", args.out / "chronology.json")
    step("score_matrix.py", "--runs", runs, "--out", args.out / "scored")
    result = json.loads((args.out / "scored" / "summary.json").read_bytes())["versions"]
    for version, data in result.items():
        print(version, servers[version], "passed" if data["passed"] else "FAILED",
              {cell: view["failedChecks"] for cell, view in data["cells"].items() if view["failedChecks"]})
    raise SystemExit(0 if result["candidate"]["passed"] else 1)
