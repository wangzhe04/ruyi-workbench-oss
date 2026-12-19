"""Reproduce SR8 product bindings with Python 3.10+, Node.js, Git, and both Windows ZIPs."""
import argparse
import gzip
import hashlib
import json
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path

BASELINE = "2392f25dfa880db15398c612313b14ca99d722b9"
BASE = "docs/optimization-plan/evidence/semantic-retrieval-20261116/"
SR7 = BASE + "sr7-offline-packages-20261204/"
PREFIX = "ruyi-workbench/"
DELETIONS = {
    PREFIX + "app/src/01u-work-data-transition.js": "0aa09851784c0ed06295649146d2b05d10081f44",
    PREFIX + "semantic-runtime/licenses/minilm-Apache-2.0.txt": "3a47b2a347028798ebe9b23e74184b6d88bc663e",
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def hash_stream(stream):
    digest = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(block)
    return digest.hexdigest()


def hash_file(path):
    with path.open("rb") as stream:
        return hash_stream(stream)


def write(path, value):
    path.write_bytes((json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode())


def tree_digest(items):
    digest = hashlib.sha256()
    for name, (size, sha) in sorted(items.items()):
        digest.update(f"{name}\0{size}\0{sha}\n".encode())
    return {"files": len(items), "bytes": sum(v[0] for v in items.values()), "tuplesSha256": digest.hexdigest()}


def git(repo, *args, **kwargs):
    return subprocess.check_output(["git", "-C", str(repo), *args], **kwargs)


def baseline(repo, path):
    return git(repo, "show", f"{BASELINE}:{path}")


def checkout_rows(repo, revision, paths, out, autocrlf):
    # Read attributes from the frozen tree in a separate index and worktree.
    # Check out only product paths. The actual repository and its index stay intact.
    with tempfile.TemporaryDirectory(prefix="sr8-checkout-", dir=out) as tmp:
        work = Path(tmp) / "worktree"
        work.mkdir()
        gitdir = git(repo, "rev-parse", "--absolute-git-dir").decode().strip()
        env = dict(os.environ, GIT_DIR=gitdir, GIT_WORK_TREE=str(work), GIT_INDEX_FILE=str(Path(tmp) / "index"))
        options = ["-c", "core.autocrlf=" + autocrlf]
        git(work, *options, "read-tree", revision, env=env)
        names = [p + "\0" for p in [".gitattributes", *paths]]
        git(work, *options, "checkout-index", "--stdin", "-z", env=env, input="".join(names).encode())
        return {name: ((work / name).stat().st_size, hash_file(work / name)) for name in paths}


def known_inventory(repo, variant):
    if variant == "full":
        data = gzip.decompress(baseline(repo, SR7 + "full/archive-inventory.jsonl.gz")).splitlines()
        return {row[0]: (row[2], row[6]) for row in map(json.loads, data) if row[1] == "file"}
    data = json.loads(gzip.decompress(baseline(repo, SR7 + "slim/zip-readback.json.gz")))
    return {r["path"]: (r["bytes"], r["sha256"]) for r in data["rows"] if r["kind"] == "file"}


def inspect_model(repo, lock, files, source):
    for key, root in [("assets", lock["assetsRoot"]), ("runtimeInventory", lock["runtimeRoot"] + "/node_modules")]:
        for row in lock[key]:
            name = root + "/" + row["path"]
            require(files[name] == (row["bytes"], row["sha256"]), name)
    for row in [*lock["sourceBindings"], *lock["licenseBindings"], lock["node"]]:
        require(files[row["file"]] == (row["bytes"], row["sha256"]), row["file"])
    for row in lock["sourceBindings"]:
        name = PREFIX + "semantic-runtime/gemma2-source/" + row["file"].split("/")[-1]
        require(source[name] == files[row["file"]], name)
    package_lock = lock["runtimeRoot"] + "/package-lock.json"
    require(files[package_lock][1] == lock["packageLockSha256"], package_lock)
    contract = repo / (PREFIX + "semantic-runtime/gemma2-source/embeddinggemma2-live-contract.cjs")
    fingerprint = subprocess.check_output([
        "node", "-e", "const lock = JSON.parse(require('node:fs').readFileSync(0,'utf8')); "
        "process.stdout.write(require(process.argv[1]).fingerprint(lock));", str(contract)
    ], input=json.dumps(lock).encode()).decode()
    return {
        "fingerprint": fingerprint, "id": lock["spec"]["id"], "dimensions": lock["spec"]["dimensions"],
        "portableLockSha256": files["resources/gemma2/portable-lock.json"][1],
        "modelAssetsVerified": len(lock["assets"]), "runtimeMembersVerified": len(lock["runtimeInventory"]),
        "workerSourceFilesVerified": len(lock["sourceBindings"]), "licenseFilesVerified": len(lock["licenseBindings"]),
        "weightSha256": files[lock["assetsRoot"] + "/onnx/model_q4.onnx_data"][1],
        "weightBytes": files[lock["assetsRoot"] + "/onnx/model_q4.onnx_data"][0], "node": lock["node"],
    }


def inspect_package(repo, variant, path, sr7, source, allowed_changes, expected_digest):
    expected = {"file": path.name, "bytes": path.stat().st_size, "sha256": hash_file(path),
                "files": sr7["variants"][variant]["files"]}
    require(expected["sha256"] == expected_digest, variant + " ZIP differs from the tested package")
    with zipfile.ZipFile(path) as archive:
        files = {}
        for member in archive.infolist():
            if member.is_dir():
                continue
            require(member.filename not in files, "Duplicate ZIP file " + member.filename)
            with archive.open(member) as stream:
                files[member.filename] = (member.file_size, hash_stream(stream))
        lock = json.loads(archive.read("resources/gemma2/portable-lock.json"))
    previous = known_inventory(repo, variant)
    require(previous.keys() == files.keys() and len(files) == expected["files"], variant + " member census")
    changed = [p for p in sorted(files) if files[p] != previous[p]]
    require(set(changed) <= allowed_changes, variant + " contains changes outside the frozen product delta: " + str(changed))
    require("app/server.js" in changed and "Ruyi.exe" in changed, variant + " runtime was not rebuilt")
    require("app/public/js/provider-settings.js" in changed, variant + " provider preset correction is absent")
    model = inspect_model(repo, lock, files, source)
    require(model["fingerprint"] == sr7["semantic"][variant]["fingerprint"], variant + " model fingerprint")
    shared = {}
    for root in ["app/", "resources/gemma2/", "semantic-runtime/", "runtime/node/"]:
        shared[root] = tree_digest({p: v for p, v in files.items() if p.startswith(root)})
    # Package scripts can generate profile-specific files. Compare source counterparts
    # kept verbatim by both variants, then separately verify any generated files via
    # their per-variant census and the outer ZIP identity above.
    require({p.removeprefix(PREFIX) for p in source if p.startswith(PREFIX + "app/")} ==
            {p for p in files if p.startswith("app/")}, "Packaged application differs in membership")
    source_matches = []
    for p in files:
        if p.startswith(("app/", "semantic-runtime/", "runtime/node/")) and PREFIX + p in source:
            require(files[p] == source[PREFIX + p], p)
            source_matches.append(p)
    report = dict(expected, memberCensus=tree_digest(files), exeSha256=files["Ruyi.exe"][1],
                  serverSha256=files["app/server.js"][1], sharedTrees=shared, model=model,
                  sourceMatchedInAppSemanticAndNode=len(source_matches),
                  changedFromSR7=[{"path":p,"previous":{"bytes":previous[p][0],"sha256":previous[p][1]},
                                   "current":{"bytes":files[p][0],"sha256":files[p][1]}} for p in changed],
                  unchangedFromSR7=len(files)-len(changed))
    if variant == "full":
        sidecar = sr7["ordinaryFullSourceArchive"]
        name = "resources/media-runtime-sources/" + sidecar["file"]
        require(files[name] == (sidecar["bytes"], sidecar["sha256"]), name)
        report["sourceAttachmentSha256"] = files[name][1]
    return report


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ["repo", "slim", "full", "out"]:
        cli.add_argument("--" + name, required=True, type=Path)
    for name in ["product-commit", "test-commit", "slim-sha256", "full-sha256"]:
        cli.add_argument("--" + name, required=True)
    args = cli.parse_args()
    repo, out = args.repo.resolve(), args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    product_revision = git(repo, "rev-parse", args.product_commit).decode().strip()
    test_revision = git(repo, "rev-parse", args.test_commit).decode().strip()
    names = git(repo, "ls-tree", "-rz", "--name-only", product_revision, PREFIX).decode().rstrip("\0").split("\0")
    source = checkout_rows(repo, product_revision, names, out, "true")
    require(source == checkout_rows(repo, product_revision, names, out, "false"), "Checkout hash depends on core.autocrlf")
    for path in names:
        require(hash_file(repo / path) == source[path][1], "Current checkout differs from candidate at " + path)
    previous = json.loads(baseline(repo, BASE + "release-gates.json"))["bindings"]
    old = {r["path"]: r["sha256"] for r in previous}
    require(old.keys() - source.keys() == DELETIONS.keys(), "Unexpected removed legacy binding")
    for path, rev in DELETIONS.items():
        deleted = git(repo, "diff-tree", "--no-commit-id", "--name-status", "-r", rev, "--", path).decode().strip()
        require(deleted == "D\t" + path, "Missing retirement record for " + path)
    sr7 = json.loads(baseline(repo, SR7 + "acceptance.json"))
    product_tree = git(repo, "rev-parse", product_revision + ":ruyi-workbench").decode().strip()
    require(product_tree == git(repo, "rev-parse", test_revision + ":ruyi-workbench").decode().strip(),
            "Package and final regression test source differ")
    delta = git(repo, "diff", "--name-only", sr7["source"], product_revision, "--", PREFIX).decode().splitlines()
    allowed_changes = {p.removeprefix(PREFIX) for p in delta} | {"Ruyi.exe", "RuyiDesktop.exe"}
    variants = {v: inspect_package(repo, v, getattr(args, v), sr7, source, allowed_changes, getattr(args,v+"_sha256"))
                for v in ["slim", "full"]}
    require(variants["slim"]["sharedTrees"] == variants["full"]["sharedTrees"], "Shared components differ between variants")
    require(variants["slim"]["model"] == variants["full"]["model"], "Model identity differs between variants")
    bindings = [{"path": p, "sha256": source[p][1]} for p in sorted(source)]
    changed = sorted(p for p in old.keys() & source.keys() if old[p] != source[p][1])
    report = {
        "schema": 1, "frozen": test_revision, "packageSource": product_revision, "previousPackageSource": sr7["source"], "productGitTree": product_tree,
        "harnessGitTree": git(repo, "rev-parse", test_revision + ":dev-harness").decode().strip(),
        "sourceCheckout": tree_digest(source), "checkoutProfilesVerified": ["core.autocrlf=true", "core.autocrlf=false"],
        "sourceScope": "Every Git-tracked file under ruyi-workbench/ at the frozen commit, after Git applies its checked-in attributes.",
        "legacy": {"total": len(previous), "retained": len(old.keys() & source.keys()), "retainedWithUpdatedHash": len(changed),
                   "additions": len(source.keys() - old.keys()),
                   "removed": [{"path": p, "previousSha256": old[p], "deletedBy": rev} for p, rev in DELETIONS.items()]},
        "variants": variants,
    }
    write(out / "release-bindings.json", bindings)
    write(out / "product-binding.json", report)


if __name__ == "__main__":
    main()
