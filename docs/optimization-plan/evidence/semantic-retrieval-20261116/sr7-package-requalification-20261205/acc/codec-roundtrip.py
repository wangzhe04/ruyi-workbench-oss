"""Run with the isolated ACC installation's Python. Only synthetic local frames are used."""
import ctypes
import hashlib
import json
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np


def codec_roundtrip(folder, fourcc, suffix):
    path = folder / (fourcc + suffix)
    size = (96, 64)
    values = [32, 64, 96, 128, 160]
    writer = cv2.VideoWriter(str(path), cv2.CAP_FFMPEG, cv2.VideoWriter_fourcc(*fourcc), 10.0, size)
    if not writer.isOpened() or writer.getBackendName() != "FFMPEG":
        raise RuntimeError(f"FFmpeg could not write {fourcc}")
    try:
        for value in values:
            writer.write(np.full((size[1], size[0], 3), value, dtype=np.uint8))
    finally:
        writer.release()
    reader = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
    means = []
    try:
        if not reader.isOpened() or reader.getBackendName() != "FFMPEG":
            raise RuntimeError(f"FFmpeg could not open the written {fourcc} file")
        tag = int(reader.get(cv2.CAP_PROP_FOURCC)).to_bytes(4, "little").decode("ascii")
        if tag.upper() != fourcc:
            raise RuntimeError(f"requested {fourcc} but decoded {tag}")
        while True:
            ok, image = reader.read()
            if not ok:
                break
            if image.shape != (size[1], size[0], 3):
                raise RuntimeError(f"{fourcc} frame dimensions changed")
            means.append(round(float(image.mean()), 2))
    finally:
        reader.release()
    if len(means) != len(values) or any(abs(actual-expected) > 8 for actual, expected in zip(means, values)):
        raise RuntimeError(f"{fourcc} frames differ: {means}")
    return {"codec": fourcc, "decodedFourcc": tag, "container": suffix,
            "bytes": path.stat().st_size, "decodedFrameMeans": means}


def loaded_plugin():
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    get = kernel.GetModuleHandleW
    get.argtypes, get.restype = [ctypes.c_wchar_p], ctypes.c_void_p
    read = kernel.GetModuleFileNameW
    read.argtypes = [ctypes.c_void_p, ctypes.c_wchar_p, ctypes.c_uint32]
    read.restype = ctypes.c_uint32
    name = "opencv_videoio_ffmpeg500_64.dll"
    module = get(name)
    buffer = ctypes.create_unicode_buffer(32768)
    if not module or not 0 < read(module, buffer, len(buffer)) < len(buffer):
        raise RuntimeError("Cannot locate the loaded FFmpeg plugin")
    path = Path(buffer.value).resolve()
    if not path.is_relative_to(Path(sys.executable).resolve().parent):
        raise RuntimeError("FFmpeg DLL loaded outside the installed ACC runtime")
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != "7aabff029d1fa47cf56ede4dbbe05dc62da3208f07cd16471d4c966a33f9aa31":
        raise RuntimeError("Unexpected FFmpeg DLL")
    return {"module": name, "sha256": actual, "fromInstalledPython": True}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="sr7-acc-codecs-") as temporary:
        results = [codec_roundtrip(Path(temporary), code, ext)
                   for code, ext in [("VP80", ".webm"), ("VP90", ".webm"), ("AV01", ".mkv")]]
        print(json.dumps({"opencv": cv2.__version__, "loadedPlugin": loaded_plugin(),
                          "inputFrameMeans": [32, 64, 96, 128, 160], "videos": results}, indent=2))
