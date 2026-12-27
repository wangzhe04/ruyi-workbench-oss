"""One-click, network-free installer for Ruyi Computer Control.

New packages carry a pre-hydrated embedded runtime.  The installer copies that
runtime atomically and verifies imports; it never asks the target machine to
compile an sdist.  A wheel-only legacy fallback remains for custom packages.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import traceback


INSTALL_DIR = os.environ.get("ACC_INSTALL_DIR") or os.path.join(
    os.environ.get("LOCALAPPDATA", "C:\\Users\\Public"), "ai-computer-control"
)
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PACKAGES_DIR = os.path.join(SCRIPT_DIR, "offline_packages")
REQUIREMENTS_FILE = os.path.join(SCRIPT_DIR, "requirements_offline.txt")
PYTHON_EMBED_DIR = os.path.join(SCRIPT_DIR, "python_embed")
PLAYWRIGHT_DIR = os.path.join(SCRIPT_DIR, "playwright_browsers")
MANIFEST_FILE = os.path.join(SCRIPT_DIR, "offline-manifest.json")
INSTALL_STATE_FILE = os.path.join(INSTALL_DIR, "install-state.json")
RUNTIME_DIR = os.path.join(INSTALL_DIR, "runtime", "python")
VENV_DIR = os.path.join(INSTALL_DIR, "venv")  # legacy/custom-package fallback
REQUIRED_FULL_IMPORTS = (
    "mcp.server.fastmcp",
    "ai_computer_control.server",
    "pyautogui",
    "playwright",
    "openpyxl",
    "xlsxwriter",
    "docx",
    "pptx",
    "pdfplumber",
    "reportlab",
    "numpy",
    "PIL",
    "pandas",
    "pypdf",
    "PyPDF2",
    "requests",
    "bs4",
    "winsdk.windows.media.ocr",
    "winsdk.windows.graphics.imaging",
    "winsdk.windows.storage.streams",
    "winsdk.windows.globalization",
)
IMPORT_PROBE = "; ".join(f"import {name}" for name in REQUIRED_FULL_IMPORTS)
PYTHON_PROBE_TIMEOUT_SECONDS = 20
COLD_RUNTIME_PROBE_TIMEOUT_SECONDS = 60
# A cold probe that times out is retried exactly once: on slow or antivirus-heavy machines the first import
# pays for scanning every freshly extracted .pyd/.dll, and the second import hits scanned/cached files.
# Every other failure kind is final on the first attempt.
COLD_RUNTIME_PROBE_ATTEMPTS = 2
_COLD_PROBE_NOTICES = {
    "verified-source": "package runtime",
    "copied-staging": "copied runtime",
    "first-activation": "installed runtime",
}
_clock = time.monotonic
ERROR_LOG = os.path.join(
    os.environ.get("LOCALAPPDATA") or os.environ.get("TEMP") or "C:\\Users\\Public",
    "Ruyi", "logs", "acc-install-latest.log",
)


class IncompletePackageError(RuntimeError):
    """The ZIP was run without full extraction, or extraction skipped a file."""


def _run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def _native_path(path):
    """Use Win32 extended paths for deep Chromium/runtime trees."""
    full = os.path.abspath(path)
    if os.name != "nt" or full.startswith("\\\\?\\"):
        return full
    if full.startswith("\\\\"):
        return "\\\\?\\UNC\\" + full[2:]
    return "\\\\?\\" + full


class _RuntimeProbeFailure(RuntimeError):
    """Fixed metadata only; never echo import stderr, command text or environment."""

    _LABELS = {
        "verified-source": "verified package runtime failed its RCC/winsdk OCR import check",
        "copied-staging": "bundled runtime failed its RCC/winsdk OCR import check after copying",
        "first-activation": "installed runtime failed its RCC/winsdk OCR import check",
    }

    def __init__(self, phase, outcome, *, attempts=1, elapsed_seconds=0):
        if phase not in self._LABELS:
            raise ValueError("invalid cold runtime probe phase")
        self.phase = phase
        self.failure_kind = outcome["kind"]
        if self.failure_kind not in {"timeout", "nonzero", "spawn", "probe_error"}:
            self.failure_kind = "probe_error"
        self.timeout_seconds = COLD_RUNTIME_PROBE_TIMEOUT_SECONDS
        self.attempts = _whole_count(attempts, minimum=1)
        # Wall-clock seconds across every attempt of this phase (whole seconds; never command text).
        self.elapsed_seconds = _whole_count(elapsed_seconds, minimum=0)
        for name in ("returncode", "errno", "winerror"):
            value = outcome.get(name)
            setattr(self, name, value if isinstance(value, int) and not isinstance(value, bool) else None)
        super().__init__(
            self._LABELS[phase]
            + f" [phase={phase}; probe={self.failure_kind}; timeout={self.timeout_seconds}s; "
            + f"attempts={self.attempts}; elapsed={self.elapsed_seconds}s; "
            + f"returncode={self.returncode}; errno={self.errno}; winerror={self.winerror}]"
        )


def _whole_count(value, *, minimum):
    # NaN and infinities fail the range test as well.
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not -1e15 < value < 1e15:
        return minimum
    return max(minimum, int(round(value)))


def _python_probe(command, require_acc=False, *, timeout_seconds=PYTHON_PROBE_TIMEOUT_SECONDS):
    code = IMPORT_PROBE if require_acc else "import sys; assert sys.version_info >= (3, 12)"
    try:
        result = subprocess.run(
            [command, "-I", "-B", "-X", "utf8", "-c", code],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=timeout_seconds,
        )
        return {"ok": result.returncode == 0,
                "kind": "ok" if result.returncode == 0 else "nonzero",
                "returncode": result.returncode, "errno": None, "winerror": None}
    except subprocess.TimeoutExpired:
        return {"ok": False, "kind": "timeout", "returncode": None, "errno": None, "winerror": None}
    except OSError as error:
        return {"ok": False, "kind": "spawn", "returncode": None,
                "errno": getattr(error, "errno", None), "winerror": getattr(error, "winerror", None)}
    except Exception:
        return {"ok": False, "kind": "probe_error", "returncode": None, "errno": None, "winerror": None}


def _python_ok(command, require_acc=False):
    # Existing installed and legacy checks retain their boolean contract and 20s budget.
    return _python_probe(command, require_acc, timeout_seconds=PYTHON_PROBE_TIMEOUT_SECONDS)["ok"]


def _require_cold_runtime(command, phase):
    if phase not in _RuntimeProbeFailure._LABELS:
        raise ValueError("invalid cold runtime probe phase")
    # The first import from a freshly extracted Full bundle can be as slow as staging. Say so before
    # waiting, so a long silent pause on first launch is not mistaken for a hang.
    print(
        f"  -> Checking {_COLD_PROBE_NOTICES[phase]} imports; the first check after extraction "
        "can take a few minutes on slow or antivirus-scanned machines...",
        flush=True,
    )
    started = _clock()
    attempts = 0
    while True:
        attempts += 1
        outcome = _python_probe(command, require_acc=True, timeout_seconds=COLD_RUNTIME_PROBE_TIMEOUT_SECONDS)
        if outcome["ok"]:
            return
        if outcome["kind"] != "timeout" or attempts >= COLD_RUNTIME_PROBE_ATTEMPTS:
            break
        print(
            f"  -> Import check exceeded {COLD_RUNTIME_PROBE_TIMEOUT_SECONDS}s (usually first-time antivirus "
            "scanning); retrying once...",
            flush=True,
        )
    raise _RuntimeProbeFailure(phase, outcome, attempts=attempts, elapsed_seconds=_clock() - started)


def verify_offline_payload():
    """Verify the builder manifest before copying executable code."""
    if not os.path.isfile(MANIFEST_FILE):
        return False  # legacy package: wheel checks below are the available guard
    print("[0/4] Verifying offline package integrity...")
    with open(MANIFEST_FILE, "r", encoding="utf-8-sig") as f:
        manifest = json.load(f)
    if manifest.get("wheelOnly") is not True or not isinstance(manifest.get("files"), list):
        raise RuntimeError("offline-manifest.json is invalid or not wheel-only")
    declared_imports = manifest.get("requiredImports")
    if declared_imports != list(REQUIRED_FULL_IMPORTS):
        raise RuntimeError(
            "offline-manifest.json does not declare the complete Full capability contract "
            "(including winsdk Windows.Media.Ocr)"
        )
    root = os.path.realpath(SCRIPT_DIR)
    files = manifest["files"]
    print(f"  -> Checking {len(files)} packaged files. This may take a moment...", flush=True)
    for index, entry in enumerate(files, 1):
        rel = str(entry.get("path") or "").replace("/", os.sep)
        full = os.path.realpath(os.path.join(root, rel))
        if os.path.commonpath([root, full]) != root:
            raise RuntimeError(f"unsafe manifest path: {rel}")
        native = _native_path(full)
        if not os.path.isfile(native) or os.path.getsize(native) != int(entry.get("bytes", -1)):
            raise IncompletePackageError(
                "offline payload is missing or truncated: "
                + rel
                + "\nThe ZIP was not fully extracted. Extract the entire package to a short path "
                + r"in your own user folder, such as %USERPROFILE%\RuyiApp; never run it inside the ZIP preview or choose Skip."
            )
        digest = hashlib.sha256()
        with open(native, "rb") as src:
            for chunk in iter(lambda: src.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest().lower() != str(entry.get("sha256") or "").lower():
            raise IncompletePackageError(
                "offline payload checksum mismatch: "
                + rel
                + "\nThe extraction or download is incomplete. Verify the release SHA256 and "
                + r"extract again to a short path in your own user folder, such as %USERPROFILE%\RuyiApp."
            )
        if index % 1000 == 0:
            print(f"     verified {index}/{len(files)} files", flush=True)
    print(f"  -> Verified {len(files)} files", flush=True)
    return True


def _payload_id():
    if not os.path.isfile(MANIFEST_FILE):
        return "legacy"
    digest = hashlib.sha256()
    with open(MANIFEST_FILE, "rb") as src:
        for chunk in iter(lambda: src.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def installed_runtime_ready():
    """Fast first-launch guard used by Ruyi's one-click launcher."""
    python_exe = os.path.join(RUNTIME_DIR, "python.exe")
    if not _python_ok(python_exe, require_acc=True):
        return None
    try:
        with open(INSTALL_STATE_FILE, "r", encoding="utf-8-sig") as f:
            state = json.load(f)
        if state.get("payloadSha256") != _payload_id():
            return None
    except Exception:
        return None
    if os.path.isdir(PLAYWRIGHT_DIR):
        installed_browsers = os.path.join(INSTALL_DIR, "playwright_browsers")
        if not os.path.isdir(installed_browsers) or not os.listdir(installed_browsers):
            return None
    return python_exe


def write_install_state(python_exe):
    state = {
        "schema": 1,
        "payloadSha256": _payload_id(),
        "python": python_exe.replace("\\", "/"),
    }
    with open(INSTALL_STATE_FILE, "w", encoding="utf-8", newline="\n") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)


def bundled_python(*, verified=False):
    candidate = os.path.join(PYTHON_EMBED_DIR, "python.exe")
    if not os.path.isfile(candidate):
        return None
    if verified:
        _require_cold_runtime(candidate, "verified-source")
        return candidate
    return candidate if _python_ok(candidate, require_acc=True) else None


def install_bundled_runtime(source_python):
    """Copy the hydrated runtime with rollback if activation/probing fails."""
    print("[1/4] Installing bundled Python runtime...", flush=True)
    runtime_parent = os.path.dirname(RUNTIME_DIR)
    os.makedirs(runtime_parent, exist_ok=True)
    staging = os.path.join(runtime_parent, f"python.new-{os.getpid()}-{int(time.time())}")
    backup = os.path.join(runtime_parent, "python.previous")
    unverified = os.path.join(runtime_parent, "python.unverified")
    if os.path.exists(staging):
        shutil.rmtree(staging)
    shutil.copytree(_native_path(PYTHON_EMBED_DIR), _native_path(staging))
    staging_python = os.path.join(staging, "python.exe")
    try:
        _require_cold_runtime(staging_python, "copied-staging")
    except _RuntimeProbeFailure:
        shutil.rmtree(staging, ignore_errors=True)
        raise

    # The old copy goes only once the new one stands in its place and works. A copy that lies under "previous" while the
    # runtime itself is missing comes from an installation that was cut off between the two renames: it is the old copy.
    # It is so too while the note "unverified" stands: the copy in place then never passed its check, and could not be
    # removed because a file in it was in use.
    moved_old = activated = False
    try:
        if os.path.exists(RUNTIME_DIR):
            if os.path.exists(backup) and os.path.exists(unverified):
                shutil.rmtree(RUNTIME_DIR)
            else:
                if os.path.exists(backup):
                    shutil.rmtree(backup)
                os.replace(RUNTIME_DIR, backup)
        moved_old = os.path.exists(backup)
        if moved_old:
            open(unverified, "w").close()
        os.replace(staging, RUNTIME_DIR)
        activated = True
        final_python = os.path.join(RUNTIME_DIR, "python.exe")
        _require_cold_runtime(final_python, "first-activation")
        if moved_old:
            os.remove(unverified)
            shutil.rmtree(backup, ignore_errors=True)
        print(f"  -> Runtime installed at {RUNTIME_DIR}")
        return final_python
    except Exception:
        if activated:
            shutil.rmtree(RUNTIME_DIR, ignore_errors=True)
        if moved_old and os.path.exists(backup) and not os.path.exists(RUNTIME_DIR):
            os.replace(backup, RUNTIME_DIR)
            if os.path.exists(unverified):
                os.remove(unverified)
        shutil.rmtree(staging, ignore_errors=True)
        raise


def find_system_python():
    """Find a Python >=3.12 for the wheel-only legacy fallback."""
    for argv in (["python"], ["python3"], ["py", "-3"]):
        try:
            result = subprocess.run(
                argv + ["-c", "import sys; raise SystemExit(0 if sys.version_info >= (3,12) else 1)"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10,
            )
            if result.returncode == 0:
                return argv
        except Exception:
            pass
    return None


def _resolve_real_python(venv_python_path):
    """Resolve Microsoft Store venv redirects while retaining a usable fallback."""
    if os.path.exists(venv_python_path):
        try:
            probe = subprocess.run(
                [venv_python_path, "-c", "import sys; print(sys.executable)"],
                capture_output=True, text=True, timeout=10,
            )
            real = probe.stdout.strip() if probe.returncode == 0 else ""
            if real and os.path.exists(real):
                return real
        except Exception:
            pass
    return venv_python_path


def create_legacy_venv(python_argv):
    print("[1/4] Creating fallback virtual environment...")
    if os.path.exists(VENV_DIR):
        shutil.rmtree(VENV_DIR)
    _run(python_argv + ["-m", "venv", VENV_DIR])
    venv_python = os.path.join(VENV_DIR, "Scripts", "python.exe")
    real_python = _resolve_real_python(venv_python)
    if not _python_ok(real_python):
        raise RuntimeError("created virtual environment is not runnable")
    return real_python


def install_from_wheel_cache(venv_python):
    """Legacy fallback, intentionally refusing every source distribution."""
    print("[2/4] Installing from wheel-only cache (offline)...")
    if not os.path.isdir(PACKAGES_DIR) or not os.path.isfile(REQUIREMENTS_FILE):
        raise RuntimeError("offline wheel cache or requirements_offline.txt is missing")
    non_wheels = sorted(
        name for name in os.listdir(PACKAGES_DIR)
        if os.path.isfile(os.path.join(PACKAGES_DIR, name)) and not name.lower().endswith(".whl")
    )
    if non_wheels:
        raise RuntimeError(
            "this offline package contains source archives and cannot install safely without a compiler: "
            + ", ".join(non_wheels)
            + ". Rebuild it with installer/build_offline_package.py."
        )
    _run([
        venv_python, "-m", "pip", "install", "--no-index",
        "--find-links", PACKAGES_DIR, "--only-binary=:all:",
        "-r", REQUIREMENTS_FILE, "ai-computer-control",
    ])
    _run([venv_python, "-m", "pip", "check"])
    if not _python_ok(venv_python, require_acc=True):
        raise RuntimeError("RCC/winsdk OCR import check failed after wheel installation")
    print("  -> Wheel-only installation verified")


def install_playwright_payload():
    print("[3/4] Installing Playwright browser payload...", flush=True)
    target = os.path.join(INSTALL_DIR, "playwright_browsers")
    if os.path.isdir(PLAYWRIGHT_DIR):
        if os.path.exists(target):
            shutil.rmtree(target)
        shutil.copytree(_native_path(PLAYWRIGHT_DIR), _native_path(target))
        print(f"  -> Browser payload installed at {target}")
    else:
        print("  -> Browser payload absent; browser tools will be unavailable")


def _replace_text(path, text):
    """Write beside the file, flush, then rename: a write that breaks off leaves the old file as it was."""
    beside = f"{path}.ruyi-{os.getpid()}.tmp"
    try:
        with open(beside, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(beside, path)
    except BaseException:
        if os.path.exists(beside):
            os.remove(beside)
        raise


def register_claude_desktop(server, explicit):
    """Enter RCC in Claude Desktop's settings, and write only what changes.

    An entry that is there is kept up to date. A missing one is added by an explicit installation, or by --ensure when this
    path was never entered before; after that it is missing because the user removed it, and it stays away.
    """
    claude_dir = os.path.join(os.environ.get("APPDATA", ""), "Claude")
    if not os.path.isdir(claude_dir):
        return
    # realpath: a settings file kept elsewhere through a link stays a link.
    claude_config = os.path.realpath(os.path.join(claude_dir, "claude_desktop_config.json"))
    entered_file = os.path.join(INSTALL_DIR, "claude-desktop-entered.json")
    try:
        try:
            with open(claude_config, "r", encoding="utf-8-sig") as f:
                existing = json.load(f)
        except FileNotFoundError:
            existing = {}
        servers = existing.setdefault("mcpServers", {}) if isinstance(existing, dict) else None
        if not isinstance(servers, dict):
            raise ValueError("unexpected content")
    except (OSError, ValueError, RecursionError) as exc:
        print(f"  -> Claude Desktop config left as it is, because it cannot be read: {claude_config} ({exc})")
        return
    try:
        entered = None
        if os.path.isfile(entered_file):
            with open(entered_file, "r", encoding="utf-8") as f:
                entered = json.load(f)
    except (OSError, ValueError):
        pass
    entry = {"command": server["command"]}
    current = servers.get("ai-computer-control")
    if "ai-computer-control" not in servers and not explicit and entered == entry:
        print("  -> Claude Desktop config: the entry was removed and stays removed; run install.bat to add it again")
        return
    try:
        if current == server:
            print("  -> Claude Desktop config is up to date")
        else:
            servers["ai-computer-control"] = server
            _replace_text(claude_config, json.dumps(existing, ensure_ascii=False, indent=2))
            print(f"  -> Claude Desktop config updated: {claude_config}")
        if entered != entry:
            _replace_text(entered_file, json.dumps(entry, ensure_ascii=False))
    except (OSError, ValueError) as exc:
        print(f"  -> Claude Desktop config not changed: {claude_config} ({exc})")


def configure_mcp(python_exe):
    print("[4/4] Writing MCP configuration...", flush=True)
    os.makedirs(INSTALL_DIR, exist_ok=True)
    browser_path = os.path.join(INSTALL_DIR, "playwright_browsers")
    server = {
        "command": python_exe.replace("\\", "/"),
        "args": ["-X", "utf8", "-m", "ai_computer_control.server"],
        "env": {"PLAYWRIGHT_BROWSERS_PATH": browser_path.replace("\\", "/"), "PYTHONUTF8": "1"},
    }
    config = {"mcpServers": {"ai-computer-control": server}}
    config_path = os.path.join(INSTALL_DIR, "mcp_config.json")
    with open(config_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(config, f, ensure_ascii=False, indent=2)

    register_claude_desktop(server, explicit="--ensure" not in sys.argv[1:])

    start_bat = os.path.join(INSTALL_DIR, "start_server.bat")
    with open(start_bat, "w", encoding="utf-8", newline="\r\n") as f:
        f.write(
            "@echo off\nchcp 65001 >nul 2>&1\n"
            f'set "PLAYWRIGHT_BROWSERS_PATH={browser_path}"\n'
            "set PYTHONUTF8=1\n"
            f'"{python_exe}" -X utf8 -m ai_computer_control.server\n'
        )
    print(f"  -> MCP config saved to {config_path}")


def main():
    print("=" * 60)
    print("Ruyi Computer Control (formerly ai-computer-control) - Verified Offline Installer")
    print("=" * 60)
    print(f"Install directory: {INSTALL_DIR}\n")
    os.makedirs(INSTALL_DIR, exist_ok=True)

    if "--ensure" in sys.argv[1:]:
        ready_python = installed_runtime_ready()
        if ready_python:
            print("  -> Matching RCC runtime is already installed; refreshing MCP registration")
            configure_mcp(ready_python)
            print("RCC is ready.")
            return

    verified_manifest = verify_offline_payload()
    embedded = bundled_python(verified=verified_manifest)
    if embedded:
        python_exe = install_bundled_runtime(embedded)
    else:
        if verified_manifest:
            raise RuntimeError(
                "verified Full package does not contain a usable hydrated Python runtime "
                "with winsdk Windows.Media.Ocr"
            )
        print("  -> Legacy package detected; using wheel-only system-Python fallback")
        system_python = find_system_python()
        if not system_python:
            raise RuntimeError("no Python >=3.12 found and bundled runtime is unavailable")
        python_exe = create_legacy_venv(system_python)
        install_from_wheel_cache(python_exe)

    install_playwright_payload()
    configure_mcp(python_exe)
    write_install_state(python_exe)
    print("\n" + "=" * 60)
    print("Installation complete; RCC and winsdk Windows.Media.Ocr imports verified.")
    print("=" * 60)
    print(f"Runtime: {python_exe}")
    print("Restart Ruyi/Claude Desktop to reconnect RCC.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        try:
            os.makedirs(os.path.dirname(ERROR_LOG), exist_ok=True)
            with open(ERROR_LOG, "w", encoding="utf-8", newline="\n") as log:
                log.write("Ruyi Computer Control installation failed\n")
                log.write(f"Package root: {SCRIPT_DIR}\n")
                log.write(f"Install directory: {INSTALL_DIR}\n\n")
                log.write(traceback.format_exc())
        except Exception:
            pass
        print(f"\nERROR: {exc}", file=sys.stderr, flush=True)
        print(f"Package root: {SCRIPT_DIR}", file=sys.stderr, flush=True)
        print(f"Diagnostic log: {ERROR_LOG}", file=sys.stderr, flush=True)
        if isinstance(exc, OSError) and getattr(exc, "winerror", None) in {3, 5, 206}:
            print(
                "Recovery: fully extract the ZIP to %USERPROFILE%\\RuyiApp and retry. "
                "If access is denied, close old Ruyi/RCC processes first.",
                file=sys.stderr,
                flush=True,
            )
        elif isinstance(exc, _RuntimeProbeFailure) and exc.failure_kind == "timeout":
            print(
                "Recovery: the import check ran out of time, usually while antivirus software scans the "
                "freshly extracted runtime. Run Start-Workbench.cmd (or install.bat) again; later checks "
                "are much faster.",
                file=sys.stderr,
                flush=True,
            )
        sys.exit(1)
