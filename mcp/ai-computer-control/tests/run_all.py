#!/usr/bin/env python
"""Unified entry for all ACC smoke tests (zero-dependency, stdlib only).

第46波46d: 11 个 smoke_*.py 此前无统一入口(E6),发版靠人肉逐跑。本脚本逐个以子进程跑
(与手工 `python tests/smoke_xx.py` 完全同构),汇总通过/失败,任一失败退出码 1。
刻意不用 pytest:ACC 主打离线部署,stdlib 方案零安装即可在任何环境(含离线包)跑,
门禁语义不打折。需要 pytest 生态时可平行再包一层,本入口是事实源。

用法:
    python -X utf8 tests/run_all.py           # 全量
    python -X utf8 tests/run_all.py --ci      # CI 子集(无显示依赖的件)
    python -X utf8 tests/run_all.py smoke_registry smoke_stdio   # 指定件
"""
import os
import subprocess
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(_HERE)
_VENV_PY = os.path.join(_ROOT, ".venv", "Scripts", "python.exe")
# 优先用仓库 venv(依赖已装),不在则用当前解释器(离线包/CI setup-python 场景)。
PYTHON = _VENV_PY if os.path.exists(_VENV_PY) else sys.executable

# CI(windows runner, 无真实显示会话)只跑确认无显示依赖的件;本地全量。
# 判定依据:import pyautogui 即需要显示会话(windows runner 有虚拟桌面,pyautogui 可用,
# 但 OCR/UIA 依赖具体窗口/字体渲染,实测后再放行)。smoke_registry/stdio/async_contracts
# 经本地与 CI 双验证为纯协议/注册表面,稳定。
# smoke_action_tools: 纯逻辑(假 win32/UIA/pyautogui),不依赖真实显示会话:动作类工具的边界/等待/批量图片/路由判定。
# smoke_fetch_transport / smoke_office_read_v2: 本机回环 http.server + 临时目录现造文件,无显示依赖、
# 各约 3-10 秒;可选依赖(reportlab/python-pptx)缺失时相关断言自行跳过。
# smoke_desktop_edges / smoke_fetch_pinning: 纯逻辑(假 win32/pyautogui/WinRT、本机回环 server + 打桩 DNS),无显示依赖;
# desktop_edges 末尾的真 PowerShell / 真大小写不敏感卷断言只在 Windows 上跑。
# smoke_stop_key / smoke_stop_key_together: 停止键与唯一的输入出口、几个进程共用的停止记录,Windows 函数全是假的(不发事件、不注册热键、不开窗)。
# smoke_front: 打字时窗口被换掉就停手。窗口是假的,按键不出进程;只有一项用本进程自己的、从不显示的窗口问一遍真 Windows。
# smoke_changes: 按下控件后「变了就回」。程序是假的,快慢由测试定;最后一项用本进程自己的、从不显示的窗口听一遍真 Windows 的通知。
# smoke_ui_step: 一次做完一步。程序、窗口、控件都是假的;真窗口的那一份是 smoke_ui_windows(要 uiautomation 和桌面,只在本机跑)。
# smoke_ui_steps: 一次几步,步步核对。同样用假程序,没有窗口、不碰键鼠。
# smoke_right_target: 做的事只落在本来要做的那个控件和窗口上,答完以后什么也不再动。程序和窗口都是假的,按键和点击不出进程。
# smoke_screens / smoke_screens_tools: 几块屏幕的坐标、编号与核对,屏幕、指针、截图、窗口全是假的;只有 smoke_screens 的最后一项只读地看一眼真屏幕。
# smoke_behind: 只发给一个窗口的按键和点击,以及不抢前台的截图。窗口是假的,不向真窗口发消息。
# smoke_quiet: 让一个程序在别的窗口后面启动。对着假窗口跑;只起一个没有窗口的小 Python。
# smoke_unreal: 虚幻编辑器的两个工具。对面是本机回环上的假引擎,不需要装虚幻。
CI_SUBSET = ("smoke_registry", "smoke_stdio", "smoke_async_contracts", "smoke_toolsets", "smoke_descriptions",
             "smoke_envelope", "smoke_action_tools", "smoke_fetch_transport", "smoke_office_read_v2",
             "smoke_desktop_edges", "smoke_fetch_pinning", "smoke_stop_key", "smoke_stop_key_together", "smoke_screens",
             "smoke_screens_tools", "smoke_front", "smoke_changes", "smoke_ui_step", "smoke_ui_steps", "smoke_right_target",
             "smoke_hand_over", "smoke_whose_window", "smoke_lent_screen", "smoke_behind", "smoke_quiet", "smoke_unreal", "regressions")

TIMEOUT_S = 300


def discover():
    names = []
    for f in sorted(os.listdir(_HERE)):
        if f == "regressions.py" or (f.startswith("smoke_") and f.endswith(".py")):
            names.append(f[:-3])
    return names


def run_one(name):
    script = os.path.join(_HERE, name + ".py")
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    t0 = time.time()
    try:
        r = subprocess.run(
            [PYTHON, "-X", "utf8", script],
            cwd=_ROOT, env=env, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=TIMEOUT_S,
        )
        return name, r.returncode == 0, time.time() - t0, (r.stdout or "") + (r.stderr or "")
    except subprocess.TimeoutExpired as e:
        out = (e.stdout or "") if isinstance(e.stdout, str) else ""
        return name, False, time.time() - t0, out + "\n[TIMEOUT >%ds]" % TIMEOUT_S


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("-")]
    ci_mode = "--ci" in sys.argv
    if argv:
        names = argv
    elif ci_mode:
        names = [n for n in discover() if n in CI_SUBSET]
    else:
        names = discover()
    print("# ACC smoke runner (stdlib, zero-dep)")
    print("# python: %s" % PYTHON)
    print("# pieces: %d%s" % (len(names), " (CI subset)" if ci_mode else ""))
    fails = []
    for i, n in enumerate(names, 1):
        print("(%d/%d) %s ... " % (i, len(names), n), end="", flush=True)
        name, ok, ms, out = run_one(n)
        print("%s (%.1fs)" % ("PASS" if ok else "FAIL", ms))
        if not ok:
            fails.append((name, out))
    print("\n# summary: %d pass / %d fail / %d ran" % (len(names) - len(fails), len(fails), len(names)))
    for name, out in fails:
        tail = "\n".join((out or "").splitlines()[-25:])
        print("\n=== %s FAIL tail ===\n%s" % (name, tail))
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
