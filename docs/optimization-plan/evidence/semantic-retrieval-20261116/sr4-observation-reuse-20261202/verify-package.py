"""Recompute the archived Slim and source binding report from a checkout and both ZIP files."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

repo, baseline, candidate, extracted = map(Path, sys.argv[1:5])
revision = sys.argv[5]
if len(revision) != 40:
    raise ValueError("use a full Git commit id")

def digest_file(file):
    with file.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()

def zip_inventory(file):
    with zipfile.ZipFile(file) as archive:
        records = {}
        for member in archive.infolist():
            if member.is_dir():
                continue
            name = member.filename
            assert name not in records and not name.startswith(("/", "\\")) and not ({"..", "."} & set(name.split("/")))
            with archive.open(member) as handle:
                records[name] = [member.file_size, hashlib.file_digest(handle, "sha256").hexdigest()]
        return records

def summary(records):
    encoded = json.dumps(sorted(records.items()), separators=(",",":"), ensure_ascii=False).encode()
    return {"files":len(records), "bytes":sum(size for size, _ in records.values()), "inventorySha256":hashlib.sha256(encoded).hexdigest()}

old = zip_inventory(baseline)
new = zip_inventory(candidate)
assert old.keys() == new.keys()
emitted = {f.relative_to(extracted).as_posix() for f in extracted.rglob("*") if f.is_file()}
assert emitted == set(new)
for name, (size, digest) in new.items():
    f = extracted / name
    assert f.stat().st_size == size and digest_file(f) == digest, name

source_names = [k for k in new if k.startswith(("app/src/","app/public/")) or k == "app/server.js"]
raw_tree = subprocess.check_output(["git", "-C", str(repo), "ls-tree", "-rz", revision, "--",
                                    "ruyi-workbench/app/src", "ruyi-workbench/app/public", "ruyi-workbench/app/server.js"])
tree = {}
for item in raw_tree.rstrip(b"\0").split(b"\0"):
    info, name = item.split(b"\t", 1)
    mode, kind, oid = info.split()
    assert kind == b"blob"
    tree[name.decode().removeprefix("ruyi-workbench/")] = oid.decode()
assert set(source_names) == set(tree)
for name in source_names:
    data = (repo / "ruyi-workbench" / name).read_bytes()
    git_key = hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
    assert git_key == tree[name] and hashlib.sha256(data).hexdigest() == new[name][1], name
model = {k:v for k,v in new.items() if k.startswith("resources/gemma2/")}
assert all(old[k] == v for k,v in model.items())
result = {
    "candidateCommit":revision, "baselineZipSha256":digest_file(baseline), "candidateZipSha256":digest_file(candidate),
    "baselineZipBytes":baseline.stat().st_size, "candidateZipBytes":candidate.stat().st_size,
    "verifiedExtractedInventory":summary(new), "verifiedGitSourceInventory":summary({k:new[k] for k in source_names}),
    "sourceFiles":{"app/src":sum(k.startswith("app/src/") for k in source_names), "app/public":sum(k.startswith("app/public/") for k in source_names), "app/server.js":new["app/server.js"][1]},
    "unchangedBundledModelAndRuntime":summary(model), "unchangedBundledNodeSha256":new["runtime/node/node.exe"][1],
    "modelLockSha256":new["resources/gemma2/portable-lock.json"][1],
    "changedFromBaseline":[{"path":k,"previous":old[k][1],"candidate":new[k][1]} for k in sorted(new) if old[k] != new[k]],
}
assert old["runtime/node/node.exe"] == new["runtime/node/node.exe"]
print(json.dumps(result,ensure_ascii=False,indent=2))
