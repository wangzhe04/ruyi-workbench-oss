"""Where the Windows programs lie that this server starts itself.

``CreateProcess`` looks for a bare name in the current folder before it looks in the folders of Windows. Claude Code starts
MCP servers in the user's work folder (it has no ``cwd`` for them), so a ``powershell.exe`` or ``taskkill.exe`` lying there
was started instead of the real one. Commands that the model writes for ``run_command`` are text for a shell and stay as written.
"""

import os


def system_program(*parts: str) -> str:
    """``system_program("taskkill.exe")`` -> ``C:\\Windows\\System32\\taskkill.exe``."""
    root = os.environ.get("SystemRoot") or os.environ.get("windir") or ""
    if not (root[1:3] in (":\\", ":/")):
        root = "C:\\Windows"
    return os.path.join(root, "System32", *parts)


def windows_powershell() -> str:
    return system_program("WindowsPowerShell", "v1.0", "powershell.exe")
