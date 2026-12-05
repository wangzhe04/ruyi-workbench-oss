"""Replay the final Full ACC comparison with the package's embedded Python 3.12."""
import argparse
import base64
import collections
import csv
import gzip
import hashlib
import importlib.util
import io
import json
import marshal
import posixpath
import re
import subprocess
import sys
import warnings
import zipfile
from pathlib import Path, PurePosixPath


PREFIX = "mcp/ai-computer-control/"
FINAL = "65a10231fa809d1b6592fd711d88aa4002c1f08223241549982304923b44ec6b"
OLD = Path(__file__).resolve().parents[2] / "sr8-windows-final-20261204/full/archive-inventory.jsonl.gz"
DONOR = "bd23819d2942f520fd184ba73557cf8fc8034ea48ea7f775266312027656143e"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(stream):
    return hashlib.file_digest(stream, "sha256").hexdigest()


def hash_bytes(data):
    return hashlib.sha256(data).hexdigest()


def manifest_rows(manifest):
    rows = {r["path"]: (r["bytes"], r["sha256"]) for r in manifest["files"]}
    require(len(rows) == len(manifest["files"]) == manifest["fileCount"], "manifest membership")
    return rows


def inspect_bytecode(archive, name):
    member = PurePosixPath(name)
    match = re.fullmatch(r"(.+)\.cpython-312(?:\.opt-(\d+))?\.pyc", member.name)
    require(match and member.parent.name == "__pycache__", name)
    source = str(member.parent.parent / (match[1] + ".py"))
    data = archive.read(name)
    require(data[:4] == importlib.util.MAGIC_NUMBER, name)
    code = marshal.loads(data[16:])
    rebuilt = compile(archive.read(source), code.co_filename, "exec", dont_inherit=True,
                      optimize=int(match[2] or 0))
    require(code == rebuilt, f"code object differs from compiled package source: {name}")


def inspect_wheel(archive, name, files):
    installed = PREFIX + "python_embed/Lib/site-packages/"
    with zipfile.ZipFile(io.BytesIO(archive.read(name))) as wheel:
        members = {item.filename for item in wheel.infolist() if not item.is_dir()}
        record, = [p for p in members if p.endswith(".dist-info/RECORD")]
        rows = list(csv.reader(io.StringIO(wheel.read(record).decode())))
        require({p for p, _, _ in rows} == members and len(rows) == len(members), name)
        matching, overlay = [], []
        for path, proof, size in rows:
            if path == record:
                require(not proof and not size, path)
                continue
            data = wheel.read(path)
            expected = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip("=")
            require(proof == "sha256=" + expected and int(size) == len(data), path)
            if not path.endswith(".py"):
                continue
            if files.get(installed + path) == (len(data), hash_bytes(data)):
                matching.append(path)
            else:
                require(path.startswith("ai_computer_control/"), "unexplained wheel module: " + path)
                tracked = subprocess.check_output(["git", "show", "57a29995:" + PREFIX + "src/" + path])
                require(files.get(installed + path) == (len(tracked), hash_bytes(tracked)), path)
                overlay.append(path)
        return {"members": len(members), "hashedRecordRows": len(rows)-1,
                "pythonMembersMatchInstallation": len(matching), "pythonMembersReplacedByGitSource": overlay}


def launcher(archive, name):
    blob = archive.read(name)
    with zipfile.ZipFile(io.BytesIO(blob)) as app:
        require(app.namelist() == ["__main__.py"], name)
        prologue = blob[:app.getinfo("__main__.py").header_offset]
        index = prologue.rfind(b"#!")
        require(blob.startswith(b"MZ") and index >= 0, name)
        shebang = prologue[index + 2:].strip().decode()
        return {"stubSha256": hash_bytes(prologue[:index]), "entrySha256": hash_bytes(app.read("__main__.py")),
                "absoluteBuildInterpreter": bool(re.match(r"^[A-Za-z]:[\\/]", shebang))
                and shebang.replace("\\", "/").lower().endswith("/build_offline/python_embed/python.exe")}


def inspect_install_record(archive, name, files, replacements):
    site = PREFIX + "python_embed/Lib/site-packages/"
    counts = collections.Counter()
    for rel, proof, size in csv.reader(io.StringIO(archive.read(name).decode())):
        if not proof:
            counts["noDigestInRecord"] += 1
            continue
        target = posixpath.normpath(site + rel)
        require(target.startswith(PREFIX+"python_embed/") and target in files, rel)
        stored_size, stored_hash = files[target]
        expected = base64.urlsafe_b64encode(bytes.fromhex(stored_hash)).decode().rstrip("=")
        if int(size) == stored_size and proof == "sha256=" + expected:
            counts["matched"] += 1
        else:
            require(rel in replacements and "/ai_computer_control-" in name,
                    "installed RECORD mismatch outside the Git overlay: " + rel)
            counts["wheelEntryReplacedByGitSource"] += 1
    return counts


def audit(package, donor):
    with package.open("rb") as stream:
        require(digest(stream) == FINAL, "unexpected Windows Full")
    with gzip.open(OLD, "rt", encoding="utf8") as stream:
        previous = {r[0]: (r[2], r[6]) for r in map(json.loads, stream) if r[1] == "file"}
    donor_rows = {}
    if donor:
        data = donor.read_bytes()
        require(hash_bytes(data) == DONOR, "unexpected input manifest")
        donor_rows = manifest_rows(json.loads(data))
    with zipfile.ZipFile(package) as archive:
        files = {}
        for item in archive.infolist():
            if item.is_dir():
                continue
            require(item.filename not in files, item.filename)
            with archive.open(item) as stream:
                files[item.filename] = (item.file_size, digest(stream))
        changed = sorted(p for p in files.keys() & previous if files[p] != previous[p])
        added, removed = sorted(files.keys()-previous.keys()), sorted(previous.keys()-files.keys())
        require(len(files) == 18670 and len(changed) == 4926 and len(added) == len(removed) == 1, "SR8 delta")
        groups, wheels, scripts, records = collections.Counter(), {}, {}, []
        for name in [*added, *changed]:
            if not name.startswith(PREFIX):
                continue
            rel = name.removeprefix(PREFIX)
            if rel == "installer/install.py":
                raw = subprocess.check_output(["git", "show", "57a29995:" + name])
                require((len(raw), hash_bytes(raw)) == files[name] == previous[PREFIX+"install.py"], rel)
                group = "Git installer source"
            elif rel == "offline-manifest.json":
                group = "generated release manifest"
            else:
                if donor:
                    require(donor_rows.get(rel) == files[name], "not from pinned donor manifest: " + rel)
                if rel.endswith(".pyc"):
                    inspect_bytecode(archive, name)
                    group = "checked Python code object"
                elif rel.endswith(".whl"):
                    wheels[rel] = {"oldSha256": previous[name][1], "newSha256": files[name][1],
                                   **inspect_wheel(archive, name, files)}
                    group = "checked wheel"
                elif rel.startswith("python_embed/Scripts/") and rel.endswith(".exe"):
                    scripts[rel] = launcher(archive, name)
                    group = "Python console EXE"
                elif rel.endswith(".dist-info/RECORD"):
                    records.append(name)
                    group = "Python distribution RECORD"
                elif rel.startswith("python_embed/Scripts/"):
                    require(rel == "python_embed/Scripts/automation.py", rel)
                    utility, = [p for p in files if p.startswith(PREFIX+"offline_packages/uiautomation-")]
                    with zipfile.ZipFile(io.BytesIO(archive.read(utility))) as wheel:
                        script, = [p for p in wheel.namelist() if p.endswith(".data/scripts/automation.py")]
                        old_head, body = wheel.read(script).split(b"\n", 1)
                        new_head, installed = archive.read(name).split(b"\n", 1)
                        require(old_head.strip() == b"#!python" and installed == body
                                and re.match(rb"^#![A-Za-z]:[\\/]", new_head), rel)
                    group = "Python script"
                else:
                    require(rel.startswith("playwright_browsers/.links/") and name in added, rel)
                    group = "Playwright browser cache link"
            groups[group] += 1
        replacements = {p for row in wheels.values() for p in row["pythonMembersReplacedByGitSource"]}
        installed_records = {p.removeprefix(PREFIX): inspect_install_record(archive, p, files, replacements)
                             for p in records}
        stub = PREFIX + "python_embed/Lib/site-packages/pip/_vendor/distlib/t64.exe"
        require(len(scripts) == 22 and files[stub] == previous[stub] and
                all(v["stubSha256"] == files[stub][1] and v["absoluteBuildInterpreter"]
                    for v in scripts.values()), "console launcher envelope")
        require(removed[0].startswith(PREFIX+"playwright_browsers/.links/"), removed[0])
        manifest = manifest_rows(json.loads(archive.read(PREFIX+"offline-manifest.json")))
        require(len(manifest) == 17595 and all(files[PREFIX+p] == v for p,v in manifest.items()), "ACC manifest")
        artifacts = json.loads(archive.read("resources/media-runtime-dependencies.json"))["artifacts"]
        require(len(artifacts) == 4987 and all(files[PREFIX+r["path"]] == (r["bytes"],r["sha256"])
                                               for r in artifacts), "media dependency inventory")
        native = "python_embed/Lib/site-packages/cv2/"
        cvwheel, = [p for p in files if p.startswith(PREFIX+"offline_packages/opencv_python_headless-")]
        binaries = {}
        with zipfile.ZipFile(io.BytesIO(archive.read(cvwheel))) as wheel:
            for member in ["cv2.pyd", "opencv_videoio_ffmpeg500_64.dll"]:
                key = PREFIX + native + member
                with wheel.open("cv2/" + member) as stream:
                    require(files[key] == previous[key] and digest(stream) == files[key][1], member)
                binaries[member] = files[key]
        require(files[cvwheel] == previous[cvwheel], "OpenCV wheel")
        binaries[PurePosixPath(cvwheel).name] = files[cvwheel]
    return {"packageSha256": FINAL, "oldSr8ZipSha256": "5d2a2cc2b838ff0df98048c376b10f7327137e438c364451d944f24e6d14fe93",
            "zipFilesChecked": len(files), "changedSamePath": len(changed),
            "unchangedSamePath": len(files)-len(changed)-len(added), "added": added, "removed": removed,
            "nonAccChanges": [p for p in changed if not p.startswith(PREFIX)],
            "changedAndAddedAcc": groups, "releaseManifestVerified": len(manifest), "mediaManifestVerified": len(artifacts),
            "donorManifestVerified": DONOR if donor else None, "wheelInspections": wheels,
            "changedConsoleLaunchers": scripts, "changedInstalledRecords": installed_records,
            "nativeInventoryMatchedOldAndWheel": binaries}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--donor-manifest", type=Path)
    args = parser.parse_args()
    require(sys.version_info[:2] == (3, 12), "use the verified bundled Python 3.12")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", (SyntaxWarning, DeprecationWarning))
        result = audit(args.zip, args.donor_manifest)
    print(json.dumps(result, ensure_ascii=False, indent=2))
