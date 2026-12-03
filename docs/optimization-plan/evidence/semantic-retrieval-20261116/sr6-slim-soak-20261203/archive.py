"""Archive this soak from a fresh Windows run. Keep the private fixture and service.log local."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from audit import audit, check, sha


JOURNAL_FIELDS = {
    "phases": {"at", "monoNs", "name", "lanes", "durationMs", "begin", "end", "beginMonoNs", "endMonoNs"},
    "samples": {"at", "monoNs", "phase", "availablePhysicalBytes", "service", "model"},
    "queries": {"at", "monoNs", "phase", "lane", "slot", "hash", "started", "ended", "startMonoNs", "endMonoNs",
                "http", "status", "coverage", "ms", "error"},
    "worker": {"at", "monoNs", "event", "pid", "id", "role", "hashes", "ok", "fingerprint", "reason",
               "vectorCount", "valid", "vectorHashes", "workerMs", "code", "signal", "home"},
}
PRIVATE = re.compile(rb'(?i:[A-Z]:[\\/]|/Users/|/home/|\bBearer\s+|"(?:token|password|authorization|commandLine|apiKey)"\s*:)'
                     rb'|gh[opusr]_[A-Za-z0-9]{35,}|github_pat_[A-Za-z0-9_]{50,}|sk-(?:proj-)?[A-Za-z0-9_-]{40,}'
                     rb'|-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----')


def formatted(value):
    return (json.dumps(value, indent=2) + "\n").encode()


def redact_home(event):
    if event["event"] == "start":
        token = event.pop("home")
        check(re.fullmatch("[0-9a-f]{24}", token), "unexpected private directory name")
        event["homeSha256"] = sha(token.encode())
    return event


def journal_bytes(stem, raw):
    result = []
    for line in raw.splitlines():
        row = json.loads(line)
        check(set(row) <= JOURNAL_FIELDS[stem], f"unexpected {stem} journal field")
        if stem == "worker":
            row = redact_home(row)
            line = json.dumps(row, separators=(",", ":")).encode()
        result.append(line)
    return b"\n".join(result) + b"\n"


def collect(experiment, package, output):
    here = Path(__file__).resolve().parent
    check(not output.exists() and not output.is_symlink(), "choose an unused output directory")
    run = experiment / "run1"
    protocol = (here / "protocol.json").read_bytes()
    binding = (here / "package-binding.json").read_bytes()
    configured = json.loads(binding)
    check(sha(protocol) == configured["protocolSha256"], "collection and analysis protocols differ")
    for name, digest in configured["runtimeBindings"].items():
        with (package / name).open("rb") as source:
            check(hashlib.file_digest(source, "sha256").hexdigest() == digest, f"package component changed: {name}")

    inputs = {f"{stem}.jsonl": run / f"{stem}.jsonl" for stem in JOURNAL_FIELDS}
    inputs["summary.json"] = run / "summary.json"
    for tag in ("before", "after"):
        name = f"registration-{tag}.json"
        inputs[name] = experiment / name

    with TemporaryDirectory(dir=output.parent, prefix=".sr6-archive-") as tmp:
        staged = Path(tmp) / "verified"
        staged.mkdir()
        (staged / "protocol.json").write_bytes(protocol)
        (staged / "package-binding.json").write_bytes(binding)
        files = {}
        for name, source in inputs.items():
            raw = source.read_bytes()
            if source.suffix == ".jsonl":
                safe = journal_bytes(source.stem, raw)
                payload = gzip.compress(safe, mtime=0)
                name += ".gz"
            elif name == "summary.json":
                summary = json.loads(raw)
                for row in summary["originals"]:
                    check(set(row) == {"pid", "parent", "created", "image"}, "unexpected process identity field")
                    check(Path(row["image"]).resolve() == (package / "runtime/node/node.exe").resolve(),
                          "original process was not the extracted Node")
                    row["image"] = "<package>/runtime/node/node.exe"
                summary["workerStarts"] = [redact_home(event) for event in summary["workerStarts"]]
                safe = payload = formatted(summary)
            else:
                safe = payload = raw
            check(not PRIVATE.search(safe), f"unexpected private data in {name}")
            (staged / name).write_bytes(payload)
            files[name] = {"sourceSha256": sha(raw), "archivedSha256": sha(payload), "uncompressedBytes": len(safe)}
            if name.endswith(".jsonl.gz"):
                files[name]["rows"] = len(safe.splitlines())
        archive = {"schema": 1, "toolSha256": {p: sha((here / p).read_bytes()) for p in ("archive.py", "audit.py")},
                   "files": files}
        (staged / "archive.json").write_bytes(formatted(archive))
        report = audit(staged)
        (staged / "audit.json").write_bytes(formatted(report))
        check(not output.exists() and not output.is_symlink(), "output directory already exists")
        staged.rename(output)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("experiment", type=Path, help="parent of run1/ and registration-{before,after}.json")
    parser.add_argument("package", type=Path, help="unchanged extracted Slim used in the run")
    parser.add_argument("output", type=Path, help="new directory in an existing parent")
    args = parser.parse_args()
    result = collect(args.experiment.resolve(), args.package.resolve(), args.output.absolute())
    print(f"Verified {result['observedRequests']['requests']} requests and {result['pairedCounters']} paired samples.")
