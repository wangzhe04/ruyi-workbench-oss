"""Recompute the frozen Windows candidate's Git, ZIP and model bindings."""
import argparse
import json
import runpy
import subprocess
import tempfile
import zipfile
from pathlib import Path


HERE = Path(__file__).resolve().parent
PREVIOUS = HERE.parent / "sr8-windows-final-20261204" / "final-bindings"
SR1 = HERE.parent / "sr1-windows-provenance-20261205"
helpers = runpy.run_path(str(PREVIOUS / "verify-final-binding.py"))
git = helpers["git"]
require = helpers["require"]
tree_digest = helpers["tree_digest"]
PREFIX = "ruyi-workbench/"


def inspect_zip(archive, expected, source, repo):
    digest = helpers["hash_file"](archive)
    require(digest == expected, f"{archive.name} differs from the SR1 candidate")
    files = {}
    with zipfile.ZipFile(archive) as bundle:
        for entry in bundle.infolist():
            if entry.is_dir():
                continue
            require(entry.filename not in files, f"Duplicate member {entry.filename}")
            with bundle.open(entry) as stream:
                files[entry.filename] = (entry.file_size, helpers["hash_stream"](stream))
        lock = json.loads(bundle.read("resources/gemma2/portable-lock.json"))

    expected_app = {p.removeprefix(PREFIX) for p in source if p.startswith(PREFIX + "app/")}
    require(expected_app == {p for p in files if p.startswith("app/")}, "Application membership changed")
    copied = expected_app | {p for p in files if p.startswith(("semantic-runtime/", "runtime/node/"))
                             and PREFIX + p in source} | {"README-START-HERE.txt"}
    for name in sorted(copied):
        require(source[PREFIX + name] == files[name], f"Git bytes differ for {name}")
    require(files["resources/gemma2/runtime/licenses/NOTICE.txt"] ==
            source[PREFIX + "semantic-runtime/licenses/gemma2-cpu-NOTICE.txt"], "CPU notice differs")
    shared = {prefix: tree_digest({p: row for p, row in files.items() if p.startswith(prefix)})
              for prefix in ("app/", "resources/gemma2/", "semantic-runtime/", "runtime/node/")}
    return {"file": archive.name, "bytes": archive.stat().st_size, "sha256": digest,
            "members": tree_digest(files), "verbatimProductFiles": len(copied),
            "sharedTrees": shared, "model": helpers["inspect_model"](repo, lock, files, source)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package_directory", type=Path, help="Directory containing Ruyi-slim.zip and Ruyi-full.zip")
    args = parser.parse_args()
    repo = Path(subprocess.check_output(["git", "-C", str(HERE), "rev-parse", "--show-toplevel"],
                                        text=True).strip())
    decision = json.loads((SR1 / "maintainer-decision.json").read_bytes())
    revision = decision["source"]
    tree = git(repo, "rev-parse", revision + ":ruyi-workbench").decode().strip()
    require(tree == decision["productTree"], "Frozen product tree differs")
    paths = git(repo, "ls-tree", "-rz", "--name-only", revision, PREFIX).decode().rstrip("\0").split("\0")
    with tempfile.TemporaryDirectory() as tmp:
        source = helpers["checkout_rows"](repo, revision, paths, tmp, "true")
        require(source == helpers["checkout_rows"](repo, revision, paths, tmp, "false"),
                "Product bindings depend on Git line-ending settings")
    # The historical model inspector invokes the fingerprint contract from the checkout.
    contract = PREFIX + "semantic-runtime/gemma2-source/embeddinggemma2-live-contract.cjs"
    require(helpers["hash_file"](repo / contract) == source[contract][1], "Fingerprint contract differs")
    variants = {name: inspect_zip(args.package_directory / f"Ruyi-{name}.zip", sha, source, repo)
                for name, sha in decision["packages"].items()}
    for key in ("model", "sharedTrees"):
        require(variants["slim"][key] == variants["full"][key], f"Variants differ in {key}")
    old = json.loads((PREVIOUS / "product-binding.json").read_bytes())
    require(variants["slim"]["model"]["fingerprint"] == old["variants"]["slim"]["model"]["fingerprint"],
            "Vector space differs from the SR8 reference")
    print(json.dumps({"packageSource": revision, "productTree": tree, "checkoutProfiles": ["true", "false"],
                      "productFiles": tree_digest(source), "variants": variants}, indent=2))


if __name__ == "__main__":
    main()
