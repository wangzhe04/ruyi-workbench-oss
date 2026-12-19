"""Build the pinned OpenCV and FFmpeg corresponding-source ZIP for ordinary Full."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import tarfile
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen
import zipfile


HERE = Path(__file__).resolve().parent
LOCK = "opencv-ffmpeg-sidecar-inputs.json"
GUIDE = "opencv-ffmpeg-sidecar-build.md"
OUTPUT = "opencv-windows-ffmpeg-source-sidecar.zip"
MANIFEST = "SOURCE-MANIFEST.json"
CHUNK = 1024 * 1024


def canonical_json(value):
    return (json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")


def identity(data):
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def digest_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_file(path, pin):
    if path.stat().st_size != pin["bytes"] or digest_file(path) != pin["sha256"]:
        raise ValueError(f"File does not match the pinned length and SHA-256: {pin['path']}")


def cache_file(cache, pin, fetch):
    path = cache / pin["path"]
    if path.exists():
        verify_file(path, pin)
        return path
    if not fetch:
        raise FileNotFoundError(f"Missing offline input: {pin['path']}")
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as temp:
        candidate = Path(temp) / "download"
        for attempt in range(3):
            try:
                with urlopen(pin["url"], timeout=90) as response, candidate.open("wb") as dest:
                    if not response.geturl().startswith("https://"):
                        raise ValueError(f"Download did not use HTTPS: {pin['path']}")
                    count = 0
                    while chunk := response.read(CHUNK):
                        count += len(chunk)
                        if count > pin["bytes"]:
                            raise ValueError(f"Oversized download: {pin['path']}")
                        dest.write(chunk)
                verify_file(candidate, pin)
                break
            except (URLError, TimeoutError, ConnectionError):
                if attempt == 2:
                    raise
                time.sleep(2 ** attempt)
        os.replace(candidate, path)
    return path


def zip_info(name, byte_count):
    info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.create_system = 3
    info.compress_type = zipfile.ZIP_STORED
    mode = 0o100755 if name.endswith(".sh") else 0o100644
    info.external_attr = mode << 16
    info.file_size = byte_count
    return info


def write_bytes(archive, rows, name, data):
    archive.writestr(zip_info(name, len(data)), data)
    rows.append({"path": name, **identity(data)})


def write_input(archive, rows, name, source, pin):
    size = pin["bytes"]
    digest = hashlib.sha256()
    with source.open("rb") as src, archive.open(zip_info(name, size), "w") as dest:
        while chunk := src.read(CHUNK):
            dest.write(chunk)
            digest.update(chunk)
    info = archive.getinfo(name)
    if info.file_size != size or digest.hexdigest() != pin["sha256"]:
        raise ValueError(f"Input changed during archiving: {name}")
    rows.append({"path": name, "bytes": size, "sha256": pin["sha256"]})


def source_pins(pins):
    files = {}
    for pin in pins:
        name = pin["path"]
        parts = PurePosixPath(name).parts
        if (not parts or name.startswith("/") or "\\" in name or ":" in name
                or ".." in parts or "/".join(parts) != name or name.casefold() in files):
            raise ValueError(f"Unsafe or duplicate source path: {name}")
        if not pin["url"].startswith("https://"):
            raise ValueError(f"Invalid source URL: {name}")
        files[name.casefold()] = pin
    return sorted(files.values(), key=lambda pin: pin["path"])


def write_notices(archive, rows, member, notices):
    # Read only ordinary files with the exact listed names from the hash-verified
    # archive bytes already in the ZIP. Do not unpack the tar onto the filesystem.
    remaining = set(notices)
    payloads = {}
    with archive.open(member) as src, tarfile.open(fileobj=src, mode="r|*") as tar:
        for info in tar:
            if info.name not in remaining:
                continue
            if not info.isfile() or info.size > CHUNK:
                raise ValueError(f"Invalid notice: {member}/{info.name}")
            with tar.extractfile(info) as notice:
                payloads[info.name] = notice.read()
            remaining.remove(info.name)
    if remaining:
        raise ValueError(f"Missing notices in {member}: {sorted(remaining)}")
    for name, payload in sorted(payloads.items()):
        write_bytes(archive, rows, f"notices/{member}/{name}", payload)


def build(cache, output, fetch):
    materials = {name: (HERE / name).read_text(encoding="utf-8").encode("utf-8")
                 for name in (Path(__file__).name, LOCK, GUIDE)}
    lock = json.loads(materials[LOCK])
    inputs = source_pins(lock["upstreamFiles"])
    containers = source_pins(lock["noticeContainers"])
    output.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    final = output / OUTPUT
    with tempfile.TemporaryDirectory(dir=output) as temp:
        pending = Path(temp) / OUTPUT
        rows = []
        with zipfile.ZipFile(pending, "w", allowZip64=False) as archive:
            for name, data in sorted(materials.items()):
                write_bytes(archive, rows, name, data)
            for pin in inputs:
                source = cache_file(cache, pin, fetch)
                write_input(archive, rows, pin["path"], source, pin)
            for member, notices in sorted(lock["extractedNotices"].items()):
                write_notices(archive, rows, member, notices)
            for container in containers:
                verified = cache_file(cache, container, fetch)
                with zipfile.ZipFile(verified) as vendor:
                    for item in container["members"]:
                        info = vendor.getinfo(item["member"])
                        if info.file_size != item["bytes"] or info.file_size > CHUNK:
                            raise ValueError(f"Invalid vendor notice size: {item['member']}")
                        payload = vendor.read(info)
                        if identity(payload)["sha256"] != item["sha256"]:
                            raise ValueError(f"Invalid vendor notice: {item['member']}")
                        write_bytes(archive, rows, item["path"], payload)
            manifest = canonical_json({"schema": 1, "profile": lock["profile"],
                                       "files": sorted(rows, key=lambda row: row["path"])})
            archive.writestr(zip_info(MANIFEST, len(manifest)), manifest)
        result = {"path": OUTPUT, "bytes": pending.stat().st_size, "sha256": digest_file(pending),
                  "sourceContentLockSha256": hashlib.sha256(manifest).hexdigest(),
                  "upstreamFiles": len(inputs) + len(containers), "packagedUpstreamFiles": len(inputs),
                  "noticeContainers": len(containers), "archiveEntries": len(rows) + 1}
        if final.exists():
            if final.stat().st_size != result["bytes"] or digest_file(final) != result["sha256"]:
                raise FileExistsError(f"Output contains a different {OUTPUT}")
        else:
            os.replace(pending, final)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path, help="directory containing the pinned inputs")
    parser.add_argument("--output-dir", required=True, type=Path, help="destination for the finished ZIP")
    parser.add_argument("--fetch", action="store_true", help="fetch missing inputs from their pinned URLs")
    args = parser.parse_args()
    print(json.dumps(build(args.cache, args.output_dir, args.fetch)))
