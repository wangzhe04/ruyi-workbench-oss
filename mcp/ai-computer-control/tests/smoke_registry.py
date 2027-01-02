"""Registration smoke test: import the server and assert the FastMCP tool registry looks right.

Run with UTF-8 to avoid Windows GBK console failures:
    python -X utf8 tests/smoke_registry.py
or  set PYTHONIOENCODING=utf-8 && python tests/smoke_registry.py

Exits non-zero on any failed assertion.
"""

import os
import sys

# Make `src/` importable when run from the repo root without installing.
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))

import ai_computer_control.server as server  # noqa: E402

# Tools that MUST be present (baseline + v1.3 additions).
_EXPECTED = {
    # baseline / earlier iterations
    "screenshot", "mouse_click", "type_text", "press_key", "hotkey", "get_clipboard",
    "set_clipboard", "list_windows", "focus_window", "launch_application", "kill_process",
    "read_file", "write_file", "delete_file", "move_file", "copy_file", "run_command",
    "get_system_info", "list_monitors", "get_dpi_info", "get_pixel_color", "batch_actions",
    "macro_run", "ui_inspect", "ui_find", "ui_invoke", "ocr_screen", "ocr_click",
    "find_template", "mouse_drag", "mouse_scroll",
    # v1.3
    "diagnostics", "version_info", "safety_info", "audit_tail", "window_screenshot",
    "ocr_find_text", "vision_click", "wait_for_pixel", "scroll_at",
    # v1.4
    "observe", "act_and_verify", "record_start", "record_stop", "macro_list",
    # v1.5
    "write_pdf",
    # v1.6 Office 模板驱动
    "excel_beautify", "excel_chart", "write_pptx", "chart_image",
    # v1.8 补齐盲操作痛点: 结构化读表 / 分页读 PDF / 图片信息+缩放
    "excel_read", "pdf_read_pages", "image_info", "image_resize",
    # v1.9 生态工具首批: 局部编辑 / 网页抓取(SSRF) / 持久记忆 x4 / 链式思考
    "edit_file", "fetch", "memory_save", "memory_read", "memory_list", "memory_delete",
    "sequential_thinking",
    # v1.9.1 CJK OCR 硬化: 列出已装 OCR 语言包(确认 zh-Hans 是否就位)
    "ocr_available_languages",
    # find, act, wait and answer with what changed
    "ui_step",
    # a few of them in one call, each checked before the next
    "ui_steps",
}


def _unknown_names(folder) -> list:
    import ast
    import importlib
    asked = set()
    for where, _, files in os.walk(folder):
        for file in files:
            if file.endswith(".py"):
                with open(os.path.join(where, file), encoding="utf-8") as fh:
                    asked.update((x.value.id, x.attr, file) for x in ast.walk(ast.parse(fh.read()))
                                 if isinstance(x, ast.Attribute) and isinstance(x.value, ast.Name) and x.value.id.startswith("win32"))
    assert any(module == "win32gui" for module, _, _ in asked)   # it does look
    return sorted(f"{module}.{name} ({file})" for module, name, file in asked if not hasattr(importlib.import_module(module), name))


def main() -> int:
    tools = server.mcp._tool_manager.list_tools()
    names = {t.name for t in tools}

    print(f"server VERSION = {server.VERSION}")
    print(f"registered tool count = {len(names)}")

    failures = []

    # 1) version bumped
    if server.VERSION != "1.11.0":
        failures.append(f"VERSION expected 1.11.0, got {server.VERSION}")

    # 1b) the package's own __version__ and pyproject.toml say the same thing (__version__ once lagged at 1.8.3)
    import re
    import ai_computer_control
    if ai_computer_control.__version__ != server.VERSION:
        failures.append(f"__version__ {ai_computer_control.__version__!r} != server.VERSION {server.VERSION!r}")
    try:
        with open(os.path.join(_ROOT, "pyproject.toml"), encoding="utf-8") as fh:
            pyproject_version = (re.search(r'(?m)^version = "([^"]+)"', fh.read()) or [None, None])[1]
    except OSError:
        pyproject_version = None  # standalone copy without pyproject: nothing to compare
    if pyproject_version is not None and pyproject_version != server.VERSION:
        failures.append(f"pyproject version {pyproject_version!r} != server.VERSION {server.VERSION!r}")

    # 2) exact count (v1.5 was 89; +4 v1.6 Office tools = 93; v1.7 upgrades existing, no new = 93;
    #    v1.8 adds 4 read/image tools = 97; v1.8.1 adds browser tab list/switch = 99;
    #    v1.8.2 adds browser_backend_status = 100; v1.8.3 fixes existing, no new = 100;
    #    v1.9 adds 7 eco tools (edit_file/fetch/memory x4/sequential_thinking) = 107;
    #    v1.9.1 adds ocr_available_languages (CJK OCR hardening) = 108;
    #    ui_step (one whole step in one call) = 109; ui_steps (a few of them, each checked) = 110.)
    if len(names) != 110:
        failures.append(f"tool count {len(names)} != expected 110 (the last one added is ui_steps)")

    # 3) all expected tools present
    missing = sorted(_EXPECTED - names)
    if missing:
        failures.append(f"missing expected tools: {missing}")

    # 4) every tool has a non-empty description (F9)
    no_desc = sorted(t.name for t in tools if not (t.description or "").strip())
    if no_desc:
        failures.append(f"tools missing description: {no_desc}")

    # 4b) what the code asks of pywin32 is there. The tests use invented windows, and those once knew an IsZoomed that win32gui does not have:
    #     maximize_window said it had failed each time, and move_window left a maximized window maximized.
    unknown = _unknown_names(os.path.join(_ROOT, "src"))
    if unknown:
        failures.append(f"pywin32 has no such name: {unknown}")

    # 5) no duplicate names
    if len(names) != len(tools):
        failures.append("duplicate tool names detected")

    if failures:
        print("\nFAILURES:")
        for f in failures:
            print("  -", f)
        return 1

    print("\nOK: all registry assertions passed.")
    print("v1.4 new tools present:", sorted(n for n in names if n in {
        "observe", "act_and_verify", "record_start", "record_stop", "macro_list"}))
    print("v1.5 new tools present:", sorted(n for n in names if n in {"write_pdf"}))
    print("v1.6 new tools present:", sorted(n for n in names if n in {
        "excel_beautify", "excel_chart", "write_pptx", "chart_image"}))
    print("v1.8 new tools present:", sorted(n for n in names if n in {
        "excel_read", "pdf_read_pages", "image_info", "image_resize"}))
    print("v1.9 new tools present:", sorted(n for n in names if n in {
        "edit_file", "fetch", "memory_save", "memory_read", "memory_list", "memory_delete",
        "sequential_thinking"}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
