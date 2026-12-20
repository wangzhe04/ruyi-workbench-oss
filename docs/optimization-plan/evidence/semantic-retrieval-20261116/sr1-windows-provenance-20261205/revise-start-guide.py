"""Amend the start guide in exactly one pinned SR1 ZIP and verify the extracted result.

Python 3.11+. Run once per variant. Source ZIP, extraction and output are separate.
The final ZIP and result are created only after a complete independent member readback.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import tempfile
import zipfile
import zlib


README = "README-START-HERE.txt"
OLD_GUIDE = "0dd778c31eec64961e8b168e16693e72262425bd599d535a81ab9879e9255563"
NEW_GUIDE = "ae71f9c883097751c9443c6ec0aa666f0884aa773633095e874963bb42f4f011"
# Source ZIP identities and file-tuple digests come from each first SR1 package readback.
INPUTS = {
    "slim": (254888601, "9f7e827b10fece72eb550a22979096ff94b27e77276697ac3d0ab633040c7870",
             "134fce413cda4b9bc330926c096a81c16bf669223f995bf0c3426de3bed2c826"),
    "full": (1171483844, "add3bfdf55ad769366036c0e09ce41472dbf50c7d6e88fe45fecc51ce5c4e025",
             "355627d8986471ca0c531afe2cdecbd782d68ba1b6b4023f7797da18a8037c92"),
}


def require(test, message):
    if not test:
        raise ValueError(message)


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def tuples_hash(files):
    sha = hashlib.sha256()
    for path, (size, digest) in sorted(files.items()):
        sha.update(f"{path}\0{size}\0{digest}\n".encode())
    return sha.hexdigest()


def readback(archive, extract=None):
    files = {}
    directories = set()
    seen = set()
    with zipfile.ZipFile(archive) as zip_file:
        for info in zip_file.infolist():
            name = info.filename.rstrip("/")
            parts = PurePosixPath(name).parts
            require(parts and "/".join(parts) == name and not name.startswith("/")
                    and ".." not in parts and "\\" not in name and ":" not in name,
                    "unsafe or noncanonical ZIP path: " + name)
            require(name.casefold() not in seen, "duplicate Windows ZIP path: " + name)
            seen.add(name.casefold())
            if info.is_dir():
                directories.add(name)
                if extract:
                    (extract / name).mkdir(parents=True, exist_ok=True)
                continue
            with zip_file.open(info) as stream:
                if extract:
                    target = extract / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    with target.open("xb") as out:
                        shutil.copyfileobj(stream, out, 1 << 20)
                    require(target.stat().st_size == info.file_size, "extraction size: " + name)
                    sha = file_hash(target)
                else:
                    sha = hashlib.file_digest(stream, "sha256").hexdigest()
                files[name] = (info.file_size, sha)
        require(README in files and "Start-Workbench.cmd" in files, "missing root entry points")
    return files, directories


def revise(variant, source, readme, output, extract):
    size, expected_hash, expected_tuples = INPUTS[variant]
    require(source.stat().st_size == size and file_hash(source) == expected_hash, "unexpected input ZIP")
    guide = readme.read_bytes()
    require(hashlib.sha256(guide).hexdigest() == NEW_GUIDE and len(guide.decode("utf-8").splitlines()) == 10,
            "unexpected replacement guide")
    require(not output.exists() and not extract.exists(), "use a fresh output ZIP and extraction directory")
    original, directories = readback(source)
    require(tuples_hash(original) == expected_tuples and original[README][1] == OLD_GUIDE,
            "input member readback differs from the SR1 receipt")
    output.parent.mkdir(parents=True, exist_ok=True)
    extract.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(dir=output.parent) as stage:
        pending = Path(stage) / output.name
        with zipfile.ZipFile(source) as old, zipfile.ZipFile(pending, "x") as new:
            new.comment = old.comment
            for info in old.infolist():
                # Preserve each entry's original timestamp, permissions, compression
                # method and extra fields. zipfile regenerates the ZIP headers and CRC.
                entry = copy.copy(info)
                if info.filename == README:
                    new.writestr(entry, guide)
                else:
                    with old.open(info) as src, new.open(entry, "w") as dest:
                        shutil.copyfileobj(src, dest, 1 << 20)
        updated, final_dirs = readback(pending, extract)
        require(directories == final_dirs and original.keys() == updated.keys(), "member name or directory set changed")
        changed = [name for name in original if original[name] != updated[name]]
        require(changed == [README] and updated[README] == (len(guide), NEW_GUIDE)
                and (extract / README).read_bytes() == guide, "README must be the only changed file")
        final_hash = file_hash(pending)
        final_size = pending.stat().st_size
        os.link(pending, output)  # atomic publish; refuses an existing destination
    return {
        "variant": variant, "archive": output.name,
        "input": {"bytes": size, "sha256": expected_hash, "fileTuplesSha256": expected_tuples},
        "final": {"bytes": final_size, "sha256": final_hash, "fileTuplesSha256": tuples_hash(updated)},
        "readback": {"files": len(updated), "directories": len(directories), "expandedBytes": sum(v[0] for v in updated.values()),
                     "unchangedFiles": len(updated) - 1, "memberNamesAndDirectorySetMatch": True,
                     "crcReadToEofForBothArchives": True, "extractedFilesChecked": len(updated),
                     "rootLauncherAndGuide": True, "allPathsCanonicalAndWindowsDistinct": True},
        "change": {"path": README, "beforeBytes": original[README][0], "beforeSha256": OLD_GUIDE,
                   "afterBytes": len(guide), "afterSha256": NEW_GUIDE, "lines": 10},
        "zipWriter": {"module": "Python zipfile", "zlib": zlib.ZLIB_RUNTIME_VERSION},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("variant", choices=INPUTS)
    parser.add_argument("source", type=Path)
    parser.add_argument("readme", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("extract", type=Path)
    parser.add_argument("result", type=Path)
    args = parser.parse_args()
    require(not args.result.exists(), "use a fresh result path")
    value = revise(args.variant, args.source, args.readme, args.output, args.extract)
    with args.result.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(value, stream, indent=2)
        stream.write("\n")
    print(json.dumps(value))
