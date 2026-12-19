"""Replay the provenance of the December 4 Windows packages using only repository files.

Python 3.9+. By default verify the inputs and the retained result. --write regenerates
the result only after all checks succeed. --candidate ZIP also checks a rebuilt
package against the CPU notice correction. Exit 0 confirms only the checks run.
"""
import argparse
import gzip
import hashlib
import json
import sys
import zipfile
from pathlib import Path, PureWindowsPath


HERE = Path(__file__).resolve().parent
BASE = HERE.parent
ROOT = BASE.parents[3]
SR8 = BASE / "sr8-windows-final-20261204"
RESEARCH = BASE / "s3c-embeddinggemma2-and-live-ui-reviewed-r1"
MODEL = "resources/gemma2/model/"
RUNTIME = "resources/gemma2/runtime/"
NODE = "runtime/node/"
PORTABLE = "resources/gemma2/portable-lock.json"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked(path, expected):
    data = path.read_bytes()
    require(digest(data) == expected, f"SHA-256 mismatch: {path.name}")
    return data


def tree_summary(files):
    # Same sorted UTF-8 tuple format as SR8 final-bindings/verify-final-binding.py.
    rows = (f"{p}\0{size}\0{sha}\n" for p, (size, sha) in sorted(files.items()))
    return {"files": len(files), "bytes": sum(v[0] for v in files.values()),
            "tuplesSha256": digest("".join(rows).encode())}


def file_map(rows):
    files = {}
    for name, size, sha in rows:
        require(name not in files, "duplicate file: " + name)
        files[name] = (size, sha)
    return files


def read_packages():
    acceptance = json.loads(checked(SR8 / "acceptance.json",
        "428cf5c4be2c960066efa7463a5e8f4a249ae778ae531736fed9dd608c39ac0d"))
    hashes = {r["path"]: r["sha256"] for r in acceptance["rawEvidence"]}

    def read(path):
        file = SR8 / path
        return checked(file, hashes[file.relative_to(ROOT).as_posix()])

    final = json.loads(read("final-bindings/product-binding.json"))
    slim = json.loads(read("slim/package.json"))
    full = json.loads(read("full/binding.json"))
    require(final["packageSource"] == acceptance["packagedSource"] == slim["source"] == full["sourceHead"]
            and final["productGitTree"] == acceptance["productTree"] == slim["productTree"],
            "SR8 source bindings disagree")
    sz = json.loads(gzip.decompress(read("slim/zip-readback.json.gz")))
    stage = json.loads(gzip.decompress(read("slim/stage-census.json.gz")))
    slim_files = file_map((r["path"], r["bytes"], r["sha256"]) for r in sz["rows"] if r["kind"] == "file")
    require(sz["crcReadToEof"] and sz["status"] == "PASS" and
            slim_files == file_map((r["path"], r["bytes"], r["sha256"]) for r in stage["files"]),
            "Slim ZIP readback and stage differ")
    raw_inventory = read("full/archive-inventory.jsonl.gz")
    fz = json.loads(read("full/zip-readback.json"))
    require(digest(raw_inventory) == fz["inventory"]["sha256"] and
            fz["archiveSha256"] == full["zip"]["sha256"], "Full ZIP readback binding")
    rows = map(json.loads, gzip.decompress(raw_inventory).splitlines())
    full_files = file_map((r[0], r[2], r[6]) for r in rows if r[1] == "file")

    packages = {}
    offline = {}
    for name, package, files, receipt in [
            ("slim", slim["package"], slim_files, "semantic.json"),
            ("full", full["zip"], full_files, "offline-model.json")]:
        binding = final["variants"][name]
        packages[name] = {k: package[k] for k in ("file", "bytes", "sha256", "files")}
        require(all(v == binding[k] for k, v in packages[name].items()) and
                tree_summary(files) == binding["memberCensus"], name + " package identity or census")
        for prefix in ("resources/gemma2/", NODE):
            subset = {k: v for k, v in files.items() if k.startswith(prefix)}
            require(tree_summary(subset) == binding["sharedTrees"][prefix], name + " " + prefix)
        require(files[PORTABLE][1] == binding["model"]["portableLockSha256"], name + " portable lock")
        run = json.loads(read(name + "/" + receipt))
        guard = [json.loads(line) for line in read(name + "/network-guard.ndjson").splitlines()]
        states = {p["phase"]: p["runtimeState"] for p in run["phases"]}
        require(run["result"] == "PASS" and run["model"]["fingerprint"] == binding["model"]["fingerprint"]
                and states == {"cold": "ready", "restart": "ready", "missing": "cooldown", "restored": "ready"},
                name + " model execution record")
        for p in run["phases"]:
            expected = {(c["role"], c["pid"]) for c in p["canaries"]}
            events = [e for e in guard if e["phase"] == p["phase"]]
            blocked = {(e["role"], e["pid"]) for e in events if e["event"] == "canary-blocked"}
            denied = {(e["role"], e["pid"]) for e in events if e["event"] == "denied" and e["host"] == "192.0.2.1"}
            require(expected and expected == blocked == denied and not p["otherDenied"] and
                    len(events) == 2 * len(expected), name + " network guard " + p["phase"])
        offline[name] = {"phases": states, "networkGuardEvents": len(guard)}

    shared = {p: v for p, v in slim_files.items() if p.startswith(("resources/gemma2/", NODE))}
    require(shared == {p: v for p, v in full_files.items() if p.startswith(("resources/gemma2/", NODE))}
            and len(shared) == 610, "Slim/Full Gemma and Node file sets differ")
    return final, packages, shared, {"slim": slim_files, "full": full_files}, offline


def replay(inputs=None):
    final, packages, shared, all_files, offline = inputs if inputs is not None else read_packages()
    manifest = json.loads(checked(RESEARCH / "manifest.json",
        "1ebf26ffdef1b015c5d07c3c9c78654f1e80d3da07082a3a9f2458288968d799"))
    frozen = {Path(r["archive"]).name: r for r in manifest["records"]}

    def raw(name):
        r = frozen[name]
        data = gzip.decompress(checked(RESEARCH / name, r["gzipSha256"]))
        require((len(data), digest(data)) == (r["bytes"], r["sha256"]), name + " archived bytes")
        return data

    def record(name):
        return json.loads(raw(name))

    plan = record("074-asset-plan.json.gz")
    acquired = record("075-asset-receipt.json.gz")
    require(acquired["planSha256"] == frozen["074-asset-plan.json.gz"]["sha256"] and
            [x["path"] for x in plan["files"]] == [x["path"] for x in acquired["files"]],
            "model acquisition plan and receipt differ")
    model_files = file_map((MODEL + r["path"], r["actualBytes"], r["actualSha256"]) for r in acquired["files"])
    model_licenses = file_map((MODEL + r["path"], r["bytes"], r["sha256"]) for r in acquired["licenseInventory"])
    require(len(model_files) == 6 and len(model_licenses) == 3, "model assets or licences missing")

    trim = record("059-trim-lock.json.gz")
    def module_path(row):
        return RUNTIME + "node_modules/" + row["file"].replace("\\", "/").split("/node_modules/", 1)[1]
    runtime_files = file_map((module_path(r), r["bytes"], r["sha256"]) for r in trim["files"])
    require(len(runtime_files) == 586 and tree_summary(runtime_files)["bytes"] == trim["selectedBytes"],
            "trimmed CPU runtime size or count")
    runtime_licenses = file_map((RUNTIME + "licenses/" + PureWindowsPath(r["file"]).name, r["bytes"], r["sha256"])
                                for r in trim["licenses"])
    require(len(runtime_licenses) == 3, "runtime licences missing")
    expected = {**model_files, **model_licenses, **runtime_files, **runtime_licenses}
    lock_bytes = raw("060-package-lock.json.gz")
    expected[RUNTIME + "package-lock.json"] = (len(lock_bytes), digest(lock_bytes))
    npm = json.loads(lock_bytes)["packages"]
    for r in record("057-lock-receipt.json.gz")["packages"]:
        require(all(npm[r["name"]][k] == r[k] for k in ("version", "integrity", "resolved")), r["name"])
    selected = record("056-dependency-plan.json.gz")["dependencies"]
    for name, version in selected.items():
        require(npm["node_modules/" + name]["version"] == version, name + " dependency plan")
    for r in record("061-license-inventory.json.gz")["files"]:
        path = RUNTIME + "licenses/" + PureWindowsPath(r["file"]).name
        require(runtime_licenses[path] == (r["bytes"], r["sha256"]), path + " origin")

    node_dir = ROOT / "ruyi-workbench/runtime/node"
    node = json.loads((node_dir / "provenance.lock.json").read_bytes())
    for filename in ["provenance.lock.json", *[r["file"] for r in node["files"]]]:
        data = (node_dir / filename).read_bytes()
        expected[NODE + filename] = (len(data), digest(data))
    for r in node["files"]:
        require(expected[NODE + r["file"]] == (r["bytes"], r["sha256"]), r["file"])
    binary = node["binary"]
    expected[NODE + binary["file"]] = (binary["bytes"], binary["sha256"])
    sums = (node_dir / "SHASUMS256.txt").read_text(encoding="utf-8").splitlines()
    require(binary["sha256"] + "  win-x64/node.exe" in sums, "Node publisher checksum")
    for file in (ROOT / "ruyi-workbench/semantic-runtime/gemma2-source").glob("*.cjs"):
        data = file.read_bytes()
        expected["resources/gemma2/" + file.name] = (len(data), digest(data))
    # The portable lock and private npm root manifest bytes are represented in the
    # archive inventories. They have no separate verbatim source in this checkout.
    require(set(shared) - set(expected) == {PORTABLE, RUNTIME + "package.json"}, "unaccounted package file")
    for path, identity in expected.items():
        require(shared.get(path) == identity, "source-to-package mismatch: " + path)

    omitted = [PureWindowsPath(r["file"]).name for r in trim["omitted"]]
    require(all(module_path(r) not in shared for r in trim["omitted"]), "omitted accelerator included")
    notice = raw("067-NOTICE.txt.gz")
    notice_path = RUNTIME + "licenses/NOTICE.txt"
    require(shared[notice_path] == (len(notice), digest(notice)) and
            b"retains original DirectML/dxcompiler/dxil binaries" in notice, "packaged runtime NOTICE")
    gap = record("062-deployment-vc-gap-v1.json.gz")
    names = {n.casefold() for n in gap["coreHardImports"]}
    pe = {}
    for source in ("063-pe-imports-0.json.gz", "064-pe-imports-1.json.gz"):
        inspection = record(source)
        subject = inspection["subject"]
        path = module_path({"file": subject["local_path"]})
        require(shared[path][1] == subject["digest"]["sha256"], "PE import subject " + path)
        imports = inspection["normalized_result"]["imports"]
        pe[path] = sorted(i["name"] for i in imports if i["name"].casefold() in names)
    require({n.casefold() for imports in pe.values() for n in imports} == names and len(names) == 5,
            "VC hard-import record disagrees with the inspected native files")
    vc_files = {variant: sorted(p for p in files if p.split("/")[-1].casefold() in names)
                for variant, files in all_files.items()}
    require(not vc_files["slim"] and all(p.startswith("mcp/ai-computer-control/python_embed/") for p in vc_files["full"]),
            "VC runtime inventory changed")
    clean = json.loads(checked(BASE / "sr6-acceptance-20261204.json",
        "fabfc20f95c26ad759d7617a2c169a7ed27772f9c6a1d22bb71d0351d30caae7"))
    return {
        "schema": 1, "scope": "SR8 Windows x64 Slim and ordinary Full",
        "provenanceReplay": "verified", "sr1": "pending",
        "method": "Recomputed from retained ZIP inventories, publisher evidence and repository sources. "
                  "No installation, model inference, network probe or ZIP extraction was repeated.",
        "packageSource": final["packageSource"], "productTree": final["productGitTree"], "packages": packages,
        "sharedFiles": tree_summary(shared), "independentlyMatchedSourceFiles": len(expected),
        "archiveOnlyFiles": sorted(set(shared) - set(expected)),
        "portableLockSha256": shared[PORTABLE][1], "fingerprintFromSR8": final["variants"]["slim"]["model"]["fingerprint"],
        "model": {"upstream": plan["officialRepo"], "upstreamRevision": plan["officialRevision"],
                  "distribution": plan["repo"], "distributionRevision": plan["revision"],
                  "upstreamRelationship": plan["upstreamProvenance"], "license": plan["license"]["id"],
                  "assets": [{"path": p, "bytes": v[0], "sha256": v[1]} for p, v in sorted(model_files.items())]},
        "runtime": {"npmLockSha256": digest(lock_bytes), "lockedNpmDependencies": len(npm) - 1,
                    "dependencies": {p: {"version": v["version"], "license": v["license"], "url": v["resolved"]}
                                     for p, v in npm.items() if p and p.split("/", 1)[1] in
                                     {*selected, "onnxruntime-common"}},
                    "cpuFiles": tree_summary(runtime_files)},
        "licenses": {p: v[1] for p, v in sorted({**model_licenses, **runtime_licenses}.items())},
        "node": {"version": node["version"], "source": binary["url"], "sha256": binary["sha256"],
                 "signatureValidationPerformed": node["signatureValidationPerformed"]},
        "priorOfflineRuns": offline, "priorCleanHostScope": clean["scope"],
        "openFindings": {
            "runtimeNotice": {"path": notice_path, "omittedButClaimedPresent": omitted},
            "vcRuntime": {"hardImportsByBinary": pe, "matchingFilenamesAcrossPackages": vc_files,
                          "qualification": "App-local delivery or an evidenced offline prerequisite remains open. "
                                           "The Full Python files have no established ORT loader binding."}}
    }


def stream_sha256(file):
    sha = hashlib.sha256()
    for chunk in iter(lambda: file.read(1024 * 1024), b""):
        sha.update(chunk)
    return sha.hexdigest()


def check_candidate(path, shared, license_names):
    notice_path = RUNTIME + "licenses/NOTICE.txt"
    product = ROOT / "ruyi-workbench"
    notice = (product / "semantic-runtime/licenses/gemma2-cpu-NOTICE.txt").read_bytes()
    expected = dict(shared)
    expected[notice_path] = (len(notice), digest(notice))
    expected[PORTABLE] = (85361, "c7ab57218a00fec9696f7bdfddfac127ae8c0ee384db01a67945e671458465f5")
    require(b"Microsoft Visual C++ v14 x64 runtime" in notice and
            {p for p in shared if shared[p] != expected[p]} == {PORTABLE, notice_path}, "CPU notice revision")

    with path.open("rb") as file, zipfile.ZipFile(file) as archive:
        files = {}
        seen = set()
        for entry in archive.infolist():
            name = entry.filename.removesuffix("/")
            require("\\" not in name and ":" not in name and
                    all(part and part not in (".", "..") and not part.endswith((" ", ".")) for part in name.split("/")),
                    "ambiguous Windows ZIP path: " + name)
            require(name.casefold() not in seen, "duplicate Windows ZIP member: " + name)
            seen.add(name.casefold())
            if not entry.is_dir():
                files[name] = entry
        require({p for p in files if p.casefold().startswith(("resources/gemma2/", NODE))} == set(shared),
                "candidate Gemma/Node member set differs from SR8")
        for name, (size, sha) in expected.items():
            entry = files[name]
            require(entry.file_size == size, "candidate member length: " + name)
            with archive.open(entry) as member:
                require(stream_sha256(member) == sha, "candidate member SHA-256: " + name)
        lock = json.loads(archive.read(PORTABLE))
        licenses = file_map((r["file"], r["bytes"], r["sha256"]) for r in lock["licenseBindings"])
        require(licenses == {p: expected[p] for p in license_names}
                and lock["payload"]["extraLicenseBytes"] == sum(v[0] for v in licenses.values())
                and lock["payload"]["vcRuntimeOfflineRedistribution"] == "EXTERNAL_PREREQUISITE_NOT_BUNDLED",
                "portable lock licence bindings or VC prerequisite")
        for name in ("README-START-HERE.txt", "app/server.js", "app/src/06hb-semantic-runtime.js",
                     "semantic-runtime/gemma2-profile-validation.cjs", "semantic-runtime/gemma2-provider.cjs",
                     "semantic-runtime/gemma2-resident-homes.cjs"):
            require(archive.read(name) == (product / name).read_bytes(), "candidate product source: " + name)
        require({"Ruyi.exe", "RuyiDesktop.exe", "Start-Workbench.cmd"} <= files.keys(), "candidate entry points")
        file.seek(0)
        return {"archive": path.name, "sha256": stream_sha256(file), "bytes": file.tell(),
                "files": len(files), "sharedFiles": len(shared), "unchangedSharedFiles": len(shared) - 2,
                "portableLockSha256": expected[PORTABLE][1], "runtimeNoticeSha256": expected[notice_path][1]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write", action="store_true", help="regenerate result.json after verifying the inputs")
    mode.add_argument("--candidate", type=Path, metavar="ZIP", help="also verify the corrected candidate's shared files and host sources")
    args = parser.parse_args()
    try:
        inputs = read_packages()
        audit = replay(inputs)
        result = (json.dumps(audit, ensure_ascii=False, indent=2) + "\n").encode()
        target = HERE / "result.json"
        if args.write:
            target.write_bytes(result)
        else:
            require(target.read_bytes() == result, "retained result.json differs from the replay")
        print("SR1 provenance replay verified for 610 shared members; SR1 pending.")
        if args.candidate:
            print(json.dumps(check_candidate(args.candidate, inputs[2], audit["licenses"]), indent=2))
    except (OSError, ValueError, KeyError, IndexError, zipfile.BadZipFile) as error:
        sys.exit(f"SR1 provenance replay failed: {error}")
