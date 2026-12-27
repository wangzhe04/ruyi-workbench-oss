"""办公/文件「读」路径二期冒烟 —— 用真文件(临时目录里现造 docx/xlsx/pdf/pptx/GBK/UTF-16)逐项钉住:

  ① edit_file      —— 保留 CRLF 行尾,不双写 UTF-8 BOM,保留原 BOM;.bat/.ps1 仍是 CRLF(+BOM)
  ② read_file      —— 剥 UTF-8 BOM、解 UTF-16(BOM/无 BOM)、GBK 回退、二进制拒读;普通中文不再附 non_ascii 噪声
  ③ list_directory —— include_hidden=False 剪掉 .git;坏符号链接跳过并计数;total/capped 在 entries 之前;非递归也封顶
  ④ memory         —— 瞬时 OSError 不把健康库改名成 .corrupt;真解析失败才隔离
  ⑤ read_document  —— docx 保结构(标题/列表/表格顺序)+ 字符上限/续读;加密 PDF -> ok:false;扫描 PDF -> note;
                      加密 xlsx / 坏 docx 人话;空异常消息回落类型名;.pptx(标题/文字/表格/备注)
  ⑥ pdf_read_pages —— 总字符预算 + nextPage/next_pages 续读;加密 -> 明确报错;无文字层 -> OCR 提示
  ⑦ excel_read     —— 只读一次(不再非只读重开取数字格式);无 <dimension> 的表照读
  ⑧ browser        —— 模块 import json;get_text 选择器无匹配报错 + 截断;screenshot 走 encode_with_budget
  ⑩-⑱ 读出来的就是人看到的 —— 数字不粘在一起、没读的点名、停在哪说清楚(Word / PowerPoint / Excel / PDF / 网页)

Run with UTF-8:  python -X utf8 tests/smoke_office_read_v2.py
"""

import asyncio
import builtins
import io
import json
import os
import shutil
import sys
import tempfile
import time
import zipfile

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_ROOT, "src"))

_TMP = tempfile.mkdtemp(prefix="acc_smoke_office_read_v2_")
_DATA = os.path.join(_TMP, "data")
os.makedirs(_DATA, exist_ok=True)
os.environ["WCW_DATA_DIR"] = _DATA

import ai_computer_control.server as server  # noqa: E402
import ai_computer_control.tools.filesystem as fs  # noqa: E402
import ai_computer_control.tools.memory as mem  # noqa: E402
import ai_computer_control.tools.office_read as oread  # noqa: E402
import ai_computer_control.tools.browser as browser  # noqa: E402

_FNS = {t.name: t.fn for t in server.mcp._tool_manager.list_tools()}
_FAILURES: list[str] = []


def check(cond: bool, msg: str):
    print(f"  [{'ok  ' if cond else 'FAIL'}] {msg}")
    if not cond:
        _FAILURES.append(msg)


def P(*parts):
    return os.path.join(_TMP, *parts)


def wb_bytes(path, data):
    with open(path, "wb") as f:
        f.write(data)


def section_edit_file():
    print("== ① edit_file: CRLF / BOM 保真 ==")
    bat = P("a.bat")
    wb_bytes(bat, b"@echo off\r\nset A=1\r\nset B=2\r\n")
    r = _FNS["edit_file"](path=bat, old_string="set A=1", new_string="set A=9")
    check(r.get("success") is True, f".bat 单行替换成功 (got {r})")
    check(open(bat, "rb").read() == b"@echo off\r\nset A=9\r\nset B=2\r\n", "单行替换后仍是 CRLF (回归: 曾整文件变 LF)")

    r = _FNS["edit_file"](path=bat, old_string="set A=9\nset B=2", new_string="set A=1\nset B=2\nset C=3")
    check(r.get("success") is True and open(bat, "rb").read() == b"@echo off\r\nset A=1\r\nset B=2\r\nset C=3\r\n",
          "多行 old/new 用 LF 书写也能匹配 CRLF 文件,新增行同样是 CRLF")

    ps1 = P("b.ps1")
    wb_bytes(ps1, b"\xef\xbb\xbf" + "Write-Host '你好'\r\nWrite-Host 2\r\n".encode("utf-8"))
    r = _FNS["edit_file"](path=ps1, old_string="Write-Host 2", new_string="Write-Host 3")
    got = open(ps1, "rb").read()
    check(got == b"\xef\xbb\xbf" + "Write-Host '你好'\r\nWrite-Host 3\r\n".encode("utf-8"),
          f".ps1 BOM 只有一个且 CRLF 保留 (got {got[:12]!r}...)")
    check(got.count(b"\xef\xbb\xbf") == 1, "BOM 不双写 (回归: 曾变成 EF BB BF EF BB BF)")

    nobom = P("c.txt")
    wb_bytes(nobom, "无 BOM 文件\n第二行\n".encode("utf-8"))
    _FNS["edit_file"](path=nobom, old_string="第二行", new_string="第三行")
    check(open(nobom, "rb").read() == "无 BOM 文件\n第三行\n".encode("utf-8"), "无 BOM 的 LF 文件不被加 BOM、不被改行尾")

    sig = P("d.txt")
    wb_bytes(sig, b"\xef\xbb\xbf" + b"a\nb\n")
    _FNS["edit_file"](path=sig, old_string="b", new_string="c", encoding="utf-8-sig")
    check(open(sig, "rb").read() == b"\xef\xbb\xbfa\nc\n", "encoding=utf-8-sig 也只有一个 BOM")

    miss = _FNS["edit_file"](path=bat, old_string="没有这段", new_string="x")
    check("未出现" in (miss.get("error") or ""), "找不到时仍给诊断错误")

    # 混用换行:一个散落的 LF 不该让所有多行 LF old_string 失效;未改动的行保持原换行
    mx = P("mixed.txt")
    wb_bytes(mx, b"a\r\nb\r\nc\r\nd\ne\r\nf\r\n")
    r = _FNS["edit_file"](path=mx, old_string="b\nc", new_string="B\nC\nC2")
    check(r.get("success") is True and open(mx, "rb").read() == b"a\r\nB\r\nC\r\nC2\r\nd\ne\r\nf\r\n",
          f"混用换行文件: CRLF 处的多行 LF 编辑命中,new 取该处的 CRLF (got {open(mx, 'rb').read()!r})")
    r = _FNS["edit_file"](path=mx, old_string="d\ne", new_string="D\nE")
    check(r.get("success") is True and open(mx, "rb").read() == b"a\r\nB\r\nC\r\nC2\r\nD\nE\r\nf\r\n",
          "混用换行文件: LF 处的多行编辑也命中,保持 LF")
    wb_bytes(mx, b"a\r\nb\r\nc\r\nd\ne\r\nf\r\n")
    r = _FNS["edit_file"](path=mx, old_string="c\nd\ne", new_string="x")
    err = r.get("error") or ""
    check("TypeError" not in err and "CRLF 与 LF 混用" in err,
          f"跨越混用换行处的片段: 给出换行指引而不是裸 TypeError (got {err[:80]!r})")
    # 诊断路径的哨兵字符不再触发 TypeError
    wb_bytes(mx, b"hello wor\nnext")
    r = _FNS["edit_file"](path=mx, old_string="hello world", new_string="x")
    check("未出现" in (r.get("error") or "") and "TypeError" not in (r.get("error") or ""),
          f"old_string 越过文件尾的诊断不再抛 TypeError (got {(r.get('error') or '')[:80]!r})")
    wb_bytes(mx, b"alpha\nbeta\n")
    r = _FNS["edit_file"](path=mx, old_string="alpha\nbeta\ngamma", new_string="x")
    check("未出现" in (r.get("error") or "") and "TypeError" not in (r.get("error") or ""),
          "多行 old_string 越过文件尾的诊断不再抛 TypeError")


def section_read_file():
    print("\n== ② read_file: BOM / UTF-16 / GBK / 二进制 / 噪声 ==")
    f = P("bom.txt")
    wb_bytes(f, b"\xef\xbb\xbf" + "你好 BOM".encode("utf-8"))
    r = _FNS["read_file"](path=f)
    check(r.get("content") == "你好 BOM" and not r["content"].startswith("﻿"), f"UTF-8 BOM 被剥掉 (got {r.get('content')!r})")

    f = P("u16.txt")
    wb_bytes(f, "hello 世界\r\n".encode("utf-16"))  # 带 BOM
    r = _FNS["read_file"](path=f)
    check(r.get("content") == "hello 世界\r\n" and "\x00" not in r.get("content", ""),
          f"UTF-16(BOM) 正确解码 (got {r.get('content')!r}, enc={r.get('encoding_used')})")
    f = P("u16nb.txt")
    wb_bytes(f, "line one\nline two\n".encode("utf-16-le"))  # 无 BOM
    r = _FNS["read_file"](path=f)
    check(r.get("content") == "line one\nline two\n", f"无 BOM 的 UTF-16-LE 也识别 (got {r.get('content')!r})")

    # 英文/西欧 Windows(ACP=cp1252,单字节页什么字节都解得开):GBK 文件不能被静默解成 cp1252 乱码,
    # 真西文 cp1252 文件也仍按 ACP 解。CI 的 Windows runner 正是 cp1252。
    _orig_acp = fs._system_acp
    fs._system_acp = lambda: "cp1252"
    try:
        f = P("gbk_on_1252.txt")
        wb_bytes(f, "中文内容,来自记事本 ANSI".encode("gbk"))
        r = _FNS["read_file"](path=f)
        check("中文内容" in r.get("content", ""), f"ACP=cp1252 时 GBK 文件仍解成中文 (enc={r.get('encoding_used')})")
        f = P("latin_on_1252.txt")
        wb_bytes(f, "Café crème — naïve résumé\n".encode("cp1252"))
        r = _FNS["read_file"](path=f)
        check(r.get("content") == "Café crème — naïve résumé\n", f"ACP=cp1252 时西文文件仍按 cp1252 (enc={r.get('encoding_used')})")
    finally:
        fs._system_acp = _orig_acp

    f = P("gbk.txt")
    wb_bytes(f, "中文内容,来自记事本 ANSI".encode("gbk"))
    r = _FNS["read_file"](path=f)
    check("中文内容" in r.get("content", "") and "�" not in r.get("content", ""),
          f"GBK 文件回退解码无乱码 (enc={r.get('encoding_used')})")
    check(bool(r.get("encoding_fallback")), "标注了 encoding_fallback")

    f = P("bin.bin")
    wb_bytes(f, bytes([0x89, 0x50, 0x4E, 0x47, 0, 0, 0, 13]) + os.urandom(2000).replace(b"\x00", b"\x01") + b"\x00\x00")
    r = _FNS["read_file"](path=f)
    check(r.get("ok") is False and r.get("binary") is True and r.get("hint"), f"二进制拒读并给提示 (got keys {sorted(r)})")

    f = P("cn.txt")
    wb_bytes(f, ("这是一份普通的中文说明文档,里面有很多汉字和标点符号。" * 30).encode("utf-8"))
    r = _FNS["read_file"](path=f)
    check("non_ascii" not in r, f"普通中文不附 non_ascii 噪声 (got {len(json.dumps(r.get('non_ascii', {}), ensure_ascii=False))} 字节)")

    f = P("sus.txt")
    wb_bytes(f, "x = 1 + 2\nprint(（\"hi\"）)\n价格 — 10 元\n".encode("utf-8"))
    r = _FNS["read_file"](path=f)
    chars = {s["char"] for s in r.get("non_ascii", {}).get("samples", [])}
    check({" ", "—"} <= chars, f"易混字符(nbsp / em dash)仍被报告 (got {chars})")
    check("（" in chars, "紧贴 ASCII 的全角括号仍被报告")


def section_read_file_truncation():
    print("\n== ②b read_file: max_bytes 落在 UTF-8 字符中间 ==")
    f = P("cjk_long.txt")
    text = "你好世界,这是一份很长的中文文档。" * 400
    wb_bytes(f, text.encode("utf-8"))
    bad = []
    for mb in range(1000, 1007):
        r = _FNS["read_file"](path=f, max_bytes=mb)
        if r.get("encoding_used") != "utf-8" or "encoding_fallback" in r or not text.startswith(r.get("content", "x")):
            bad.append((mb, r.get("encoding_used")))
    check(not bad, f"截断点落在多字节字符中间也仍按 UTF-8 解码(不整文件退成 GBK) (bad: {bad})")
    r = _FNS["read_file"](path=f, max_bytes=1001)
    check(r.get("truncated") is True and text.startswith(r["content"]) and len(r["content"].encode("utf-8")) >= 998
          and "�" not in r["content"], "截断后内容是完整字符的前缀(无 U+FFFD)")
    g = P("gbk_long.txt")
    wb_bytes(g, ("中文内容来自记事本。" * 300).encode("gbk"))
    r = _FNS["read_file"](path=g, max_bytes=1001)
    check(r.get("encoding_fallback") and "中文内容" in r.get("content", ""), "真 GBK 文件截断时仍正常回退 GBK")
    check(fs._trim_partial_utf8("你".encode("utf-8")[:2]) == b"" and fs._trim_partial_utf8(b"ab") == b"ab"
          and fs._trim_partial_utf8("你好".encode("utf-8")) == "你好".encode("utf-8"), "_trim_partial_utf8 只丢残缺尾部")


def section_list_directory():
    print("\n== ③ list_directory ==")
    root = P("tree")
    os.makedirs(os.path.join(root, ".git", "objects"))
    os.makedirs(os.path.join(root, "src"))
    for n in (".git/config", ".git/objects/ab", "src/main.py", "README.md", ".env"):
        wb_bytes(os.path.join(root, *n.split("/")), b"x")
    made_link = True
    try:
        os.symlink(os.path.join(root, "nonexistent-target"), os.path.join(root, "src", "broken"))
    except (OSError, NotImplementedError):
        made_link = False
    r = _FNS["list_directory"](path=root, recursive=True)
    names = {e["name"].replace("\\", "/") for e in r.get("entries", [])}
    check(r.get("error") is None, f"递归列目录不因坏链接整体失败 (got {r.get('error')})")
    check(not any(n.startswith(".git") for n in names) and ".env" not in names,
          f"include_hidden=False 不列 .git/** 与隐藏文件 (got {sorted(names)})")
    check({"src", "src/main.py", "README.md"} <= names, "普通条目都在")
    if made_link:
        check(r.get("skipped") == 1, f"坏符号链接被跳过并计数 skipped=1 (got {r.get('skipped')})")
    else:
        print("  [skip] 本环境不能建符号链接(Windows 无权限),跳过坏链接断言")
    r2 = _FNS["list_directory"](path=root, recursive=True, include_hidden=True)
    names2 = {e["name"].replace("\\", "/") for e in r2.get("entries", [])}
    check(".git/config" in names2 and ".env" in names2, "include_hidden=True 时 .git 内容可见")

    keys = list(r)
    check(keys.index("total") < keys.index("entries") and [k for k in keys if k != "ok"][-1] == "entries",
          f"total 等摘要键排在 entries 之前(宿主按字符硬切时不被截没) keys={keys}")

    big = P("flat")
    os.makedirs(big)
    for i in range(1500):
        open(os.path.join(big, f"f{i:04d}.txt"), "w").close()
    r = _FNS["list_directory"](path=big)
    check(r.get("capped") is True and len(r["entries"]) == 1000 and r["total"] == 1000,
          f"非递归列目录也封顶 1000 (got total={r.get('total')}, capped={r.get('capped')})")
    keys = list(r)
    check(keys.index("capped") < keys.index("entries"), "capped 在 entries 之前")
    r = _FNS["list_directory"](path=big, limit=10)
    check(len(r["entries"]) == 10 and r.get("capped") is True, "limit 参数生效")
    r = _FNS["list_directory"](path=os.path.join(root, "src"))
    check(r.get("capped") is None, "没封顶不带 capped 键")


def section_memory():
    print("\n== ④ memory: 瞬时 OSError 不隔离健康库 ==")
    store = os.path.join(_DATA, "memory.json")
    r = _FNS["memory_save"](key="pref", content="深色主题")
    check(r.get("success") is True and os.path.exists(store), "先存一条")

    real_open = builtins.open
    state = {"left": 1}

    def flaky_open(file, mode="r", *a, **k):
        if os.path.basename(str(file)) == "memory.json" and "r" in mode and "b" not in mode and state["left"] > 0:
            state["left"] -= 1
            raise PermissionError(13, "The process cannot access the file because it is being used by another process")
        return real_open(file, mode, *a, **k)

    builtins.open = flaky_open
    try:
        r = _FNS["memory_read"](key="pref")   # 第一次读被锁,短重试后应读到
    finally:
        builtins.open = real_open
    check(r.get("found") is True and r.get("content") == "深色主题", f"瞬时锁后重试读到 (got {r})")
    check(os.path.exists(store) and not os.path.exists(store + ".corrupt"), "健康库没被改名成 .corrupt")

    state["left"] = 10_000   # 持续被锁
    builtins.open = flaky_open
    try:
        r = _FNS["memory_read"](key="pref")
        rs = _FNS["memory_save"](key="pref2", content="x")
    finally:
        builtins.open = real_open
    check(r.get("error") and "found" not in r, f"持续被锁: 返回明确错误而不是空库 (got {r})")
    check(rs.get("error"), "持续被锁时 memory_save 不会用空库覆盖")
    check(os.path.exists(store) and not os.path.exists(store + ".corrupt"), "持续被锁也不隔离")
    check(_FNS["memory_read"](key="pref").get("found") is True, "锁释放后数据完好")

    with open(store, "w", encoding="utf-8") as f:
        f.write("{not json")
    r = _FNS["memory_read"](key="pref")
    check(r.get("found") is False and os.path.exists(store + ".corrupt"), "真解析失败才隔离成 .corrupt")

    # _save: per-process tmp name, transient sharing violation retried, no orphan tmp on failure
    os.remove(store + ".corrupt") if os.path.exists(store + ".corrupt") else None
    os.remove(store) if os.path.exists(store) else None
    names = []
    real_replace = os.replace
    flaky = {"left": 2}

    def flaky_replace(src, dst):
        names.append(os.path.basename(src))
        if flaky["left"] > 0:
            flaky["left"] -= 1
            e = PermissionError(13, "sharing violation")
            e.winerror = 32
            raise e
        return real_replace(src, dst)
    os.replace = flaky_replace
    try:
        r = _FNS["memory_save"](key="retry", content="x")
    finally:
        os.replace = real_replace
    check(r.get("success") is True and len(names) == 3, f"memory_save 遇到瞬时占用(WinError 32)重试后成功 (replace 调用 {len(names)} 次, got {r})")
    check(all(str(os.getpid()) in n for n in names), f"memory 临时文件名含进程号(两个 ACC 进程不共用一个 .tmp) (got {names[:1]})")
    check(not [n for n in os.listdir(_DATA) if n.endswith(".tmp")], "成功后没有残留 .tmp")


try:
    import reportlab  # noqa: F401
    HAVE_RL = True
except Exception:
    HAVE_RL = False   # pdf-export 是可选 extra;CI 的最小安装可能没有 -> 相关断言跳过


def _make_pdf(path, pages=1, text_lines=0, encrypt=None, blank=False):
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(path, encrypt=encrypt) if encrypt else canvas.Canvas(path)
    for p in range(1, pages + 1):
        if not blank:
            c.setFont("Helvetica", 9)
            c.drawString(50, 800, f"PAGE-{p}-HEADER")
            for i in range(text_lines):
                c.drawString(50, 780 - i * 10, f"page {p} line {i} lorem ipsum dolor sit amet consectetur")
        c.showPage()
    c.save()


def section_read_document():
    print("\n== ⑤ read_document ==")
    from docx import Document

    d = Document()
    d.add_heading("第一章 概述", level=1)
    d.add_paragraph("这是正文第一段。")
    d.add_heading("1.1 背景", level=2)
    d.add_paragraph("要点甲", style="List Bullet")
    d.add_paragraph("要点乙", style="List Bullet")
    d.add_paragraph("步骤一", style="List Number")
    d.add_paragraph("步骤二", style="List Number")
    t = d.add_table(rows=3, cols=3)
    t.cell(0, 0).merge(t.cell(0, 2))
    t.cell(0, 0).text = "合并表头"
    for c, v in enumerate(("名称", "数量", "备注")):
        t.cell(1, c).text = v
    for c, v in enumerate(("苹果", "3", "含|竖线")):
        t.cell(2, c).text = v
    d.add_paragraph("表格之后的结尾段。")
    docx_path = P("struct.docx")
    d.save(docx_path)
    r = _FNS["read_document"](path=docx_path)
    c = r.get("content", "")
    check(r.get("ok") is True and "# 第一章 概述" in c and "## 1.1 背景" in c, f"标题保留为 markdown # (got {c[:80]!r})")
    check("- 要点甲" in c and "1. 步骤一" in c and "2. 步骤二" in c, "列表保留(项目符号 / 编号)")
    check(c.count("合并表头") == 1, f"合并单元格文字不重复 (count={c.count('合并表头')})")
    check("| 名称 | 数量 | 备注 |" in c and "| --- |" in c and "含\\|竖线" in c, "表格为 markdown 行,竖线被转义")
    check(c.index("- 要点乙") < c.index("合并表头") < c.index("表格之后的结尾段"), "表格在文档中的原位置(不是堆到末尾)")
    check([h["text"] for h in r.get("headings", [])] == ["第一章 概述", "1.1 背景"], "headings 大纲")
    check("non_ascii" not in r, "普通中文 docx 不附 non_ascii 噪声")

    d = Document()
    for i in range(400):
        d.add_paragraph(f"第{i:04d}段:" + "内容" * 40)
    big = P("big.docx")
    d.save(big)
    r1 = _FNS["read_document"](path=big, max_chars=5000)
    check(r1.get("truncated") is True and r1.get("next_offset") == 5000 and len(r1["content"]) == 5000
          and r1.get("total_chars", 0) > 30000, f"docx 有字符上限并给 next_offset (total={r1.get('total_chars')})")
    got, off = "", 0
    for _ in range(100):
        rr = _FNS["read_document"](path=big, max_chars=20000, offset=off)
        got += rr["content"]
        off = rr.get("next_offset")
        if off is None:
            break
    full = _FNS["read_document"](path=big, max_chars=200000)["content"]
    check(got == full and "第0399段" in got, "按 next_offset 续读拼回全文")

    # --- 加密 / 扫描 / 损坏 ---
    if HAVE_RL:
        enc = P("enc.pdf")
        _make_pdf(enc, pages=1, text_lines=3, encrypt="secret")
        r = _FNS["read_document"](path=enc)
        check(r.get("ok") is False and "加密" in (r.get("error") or ""),
              f"加密 PDF -> ok:false + 明确原因 (回归: 曾 ok:true error:'') got={r}")
        scan = P("scan.pdf")
        _make_pdf(scan, pages=2, blank=True)
        r = _FNS["read_document"](path=scan)
        check(r.get("ok") is True and "OCR" in (r.get("note") or ""),
              f"扫描件 PDF: ok 且 note 建议 OCR (got note={r.get('note')!r})")
    else:
        print("  [skip] reportlab 未装,跳过 PDF 夹具断言")

    fake = P("locked.xlsx")
    wb_bytes(fake, b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 600)
    r = _FNS["read_document"](path=fake)
    check(r.get("ok") is False and "密码" in (r.get("error") or "") and "zip" not in (r.get("error") or "").lower(),
          f"加密 xlsx(OLE 头) -> 提示密码而非 'not a zip file' (got {r.get('error')!r})")
    bad = P("bad.docx")
    wb_bytes(bad, b"this is not a zip at all")
    r = _FNS["read_document"](path=bad)
    check(r.get("ok") is False and "不是有效的 .docx" in (r.get("error") or ""), f"损坏 docx 人话 (got {r.get('error')!r})")
    check(oread.describe_read_error(Exception(), "x.docx") == "Exception", "空异常消息回落到类型名")
    r = _FNS["read_document"](path=P("x.txt"))
    check(r.get("ok") is False and "read_file" in (r.get("error") or ""), "不支持的格式给出去向提示")

    # --- pptx ---
    try:
        from pptx import Presentation
        from pptx.util import Inches
    except Exception:
        print("  [skip] python-pptx 未装,跳过 .pptx")
    else:
        prs = Presentation()
        s1 = prs.slides.add_slide(prs.slide_layouts[1])
        s1.shapes.title.text = "季度汇报"
        s1.placeholders[1].text = "第一条要点\n第二条要点"
        s1.notes_slide.notes_text_frame.text = "讲者备注:强调增长"
        s2 = prs.slides.add_slide(prs.slide_layouts[5])
        s2.shapes.title.text = "数据表"
        tb = s2.shapes.add_table(2, 2, Inches(1), Inches(2), Inches(4), Inches(1)).table
        for (r_, c_), v in {(0, 0): "指标", (0, 1): "值", (1, 0): "营收", (1, 1): "12%"}.items():
            tb.cell(r_, c_).text = v
        pp = P("deck.pptx")
        prs.save(pp)
        r = _FNS["read_document"](path=pp)
        c = r.get("content", "")
        check(r.get("ok") is True and r.get("slides") == 2 and "## Slide 1: 季度汇报" in c and "第二条要点" in c
              and "[备注] 讲者备注:强调增长" in c and "## Slide 2: 数据表" in c and "| 营收 | 12% |" in c,
              f".pptx: 标题/文字/备注/表格 (got {c!r})")
        # 一个 python-pptx 无法归类 shape_type 的形状(无 prstGeom、非 txBox)不该让整套 deck 读失败
        s3 = prs.slides.add_slide(prs.slide_layouts[6])
        tb3 = s3.shapes.add_textbox(Inches(1), Inches(1), Inches(3), Inches(1))
        tb3.text_frame.text = "无法归类的形状里的文字"
        sp = tb3._element
        if "txBox" in sp.nvSpPr.cNvSpPr.attrib:
            del sp.nvSpPr.cNvSpPr.attrib["txBox"]
        for g in sp.spPr.findall("{http://schemas.openxmlformats.org/drawingml/2006/main}prstGeom"):
            sp.spPr.remove(g)
        pp2 = P("deck_odd.pptx")
        prs.save(pp2)
        r = _FNS["read_document"](path=pp2)
        c = r.get("content", "")
        check(r.get("ok") is True and r.get("slides") == 3 and "## Slide 1: 季度汇报" in c and "无法归类的形状里的文字" in c,
              f".pptx: shape_type 抛错的形状不使整份读取失败,其余内容照读 (got {r.get('error') or c[-60:]!r})")


def section_pdf_pages():
    print("\n== ⑥ pdf_read_pages ==")
    if not HAVE_RL:
        print("  [skip] reportlab 未装,跳过")
        return
    pdf = P("long.pdf")
    _make_pdf(pdf, pages=30, text_lines=60)
    r = _FNS["pdf_read_pages"](path=pdf, pages="1-30", max_chars=12000)
    total = sum(p["chars"] for p in r.get("pages", []))
    check(r.get("ok") is True and total <= 12000 and r.get("truncated") is True,
          f"总字符预算生效 (chars={total}, pages={len(r.get('pages', []))}, truncated={r.get('truncated')})")
    check(r.get("nextPage") == len(r["pages"]) + 1 and r.get("next_pages") == f"{r['nextPage']}-30",
          f"给出 nextPage / next_pages (got {r.get('nextPage')}, {r.get('next_pages')})")
    seen = [p["page"] for p in r["pages"]]
    spec, guard = r.get("next_pages"), 0
    while spec and guard < 40:
        rr = _FNS["pdf_read_pages"](path=pdf, pages=spec, max_chars=12000)
        seen += [p["page"] for p in rr["pages"]]
        spec = rr.get("next_pages")
        guard += 1
    check(seen == list(range(1, 31)), f"按 next_pages 续读恰好覆盖 1..30 各一次 (got {seen})")
    r = _FNS["pdf_read_pages"](path=pdf, pages="1-3")
    check("truncated" not in r and "next_pages" not in r, "预算够用时不带续读键")
    t0 = time.time()
    try:
        oread._parse_pages("1-999999999", 30)
        ok_raise = False
    except ValueError as ve:
        ok_raise = "越界" in str(ve)
    check(ok_raise and time.time() - t0 < 0.5, "页码范围先做边界检查再展开('1-999999999' 立刻报越界,不建巨大列表)")
    check(oread._parse_pages("3-1,2,7-8", 30) == [1, 2, 3, 7, 8] and oread._parse_pages("5", 30) == [5],
          "合法页码范围解析不变")

    enc = P("enc2.pdf")
    _make_pdf(enc, pages=1, text_lines=3, encrypt="secret")
    r = _FNS["pdf_read_pages"](path=enc)
    check(r.get("ok") is False and "加密" in (r.get("error") or ""), f"加密 PDF 明确报错 (got {r.get('error')!r})")

    scan = P("scan2.pdf")
    _make_pdf(scan, pages=2, blank=True)
    r = _FNS["pdf_read_pages"](path=scan, pages="1-2")
    check(r.get("ok") is True and r.get("no_text_pages") == [1, 2] and "ocr_image" in (r.get("note") or ""),
          f"无文字层页给 no_text_pages + OCR 提示 (got {r.get('note')!r})")


def section_excel():
    print("\n== ⑦ excel_read ==")
    import datetime
    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "销售"
    ws.append(["名称", "金额", "日期"])
    for i in range(300):
        ws.append([f"n{i}", i * 10.5, datetime.date(2024, 1, 1) + datetime.timedelta(days=i)])
    ws["B2"].number_format = "¥#,##0.00"
    ws["C2"].number_format = "yyyy-mm-dd"
    xl = P("fmt.xlsx")
    wb.save(xl)

    calls = []
    real = oread._load_workbook_bounded

    def spy(path, timeout=20, **kw):
        calls.append(dict(kw))
        return real(path, timeout=timeout, **kw)

    oread._load_workbook_bounded = spy
    try:
        r = _FNS["excel_read"](path=xl, max_rows=50)
    finally:
        oread._load_workbook_bounded = real
    check(r.get("ok") is True and r.get("number_formats") == {"B": "¥#,##0.00", "C": "yyyy-mm-dd"},
          f"数字格式读到 (got {r.get('number_formats')})")
    check(len(calls) == 1 and calls[0].get("read_only") is True,
          f"只开一次工作簿且是 read_only (回归: 曾再整本非只读重开) calls={calls}")
    check(r.get("truncated", {}).get("rows_total") == 301 and r["truncated"].get("next_range") == "A51:C301",
          f"截断信息带 next_range (got {r.get('truncated')})")

    # 无 <dimension> 的表
    nodim = P("nodim.xlsx")
    zin = zipfile.ZipFile(xl)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zo:
        import re
        for it in zin.infolist():
            data = zin.read(it.filename)
            if it.filename == "xl/worksheets/sheet1.xml":
                data = re.sub(rb"<dimension[^>]*/>", b"", data)
            zo.writestr(it, data)
    wb_bytes(nodim, out.getvalue())
    r = _FNS["excel_read"](path=nodim, max_rows=20)
    check(r.get("ok") is True and len(r.get("data", [])) == 19 and r.get("headers", [None])[0] == "名称",
          f"无 <dimension> 的表照读 (回归: 曾读成空表) rows={len(r.get('data', []))}")
    check(r["sheets"][0]["rows"] is None, "概要里未知维度报 None 而不是 0")
    check(r.get("truncated", {}).get("rows_total") == 301 and r["truncated"].get("next_start_row") == 21,
          f"没声明大小的表: 总行数是数出来的 (got {r.get('truncated')})")
    r = _FNS["excel_read"](path=nodim, max_rows=1000)
    check(len(r.get("data", [])) == 300 and r.get("truncated") is None, "读完整张表且不误报截断")

    r = _FNS["excel_read"](path=P("locked.xlsx"))
    check(r.get("ok") is False and "密码" in (r.get("error") or ""), f"加密 xlsx 提示密码 (got {r.get('error')!r})")


class _FakeEl:
    def __init__(self, text):
        self._t = text

    async def inner_text(self):
        return self._t


class _FakePage:
    url = "http://example.test/"

    def __init__(self, body="", sel=None, png=None):
        self.body, self.sel, self.png = body, sel or {}, png

    async def query_selector(self, s):
        return _FakeEl(self.sel[s]) if s in self.sel else None

    async def inner_text(self, s):
        return self.body

    async def screenshot(self, type="png"):
        return self.png

    async def title(self):
        return "T"


def section_fetch_html():
    print("\n== ⑨ fetch: HTML -> text 线性 / 标题 / Location 大小写 ==")
    import ai_computer_control.tools.web_fetch as wf
    t0 = time.time()
    text, _title = wf._html_to_text("<pre>a" + " " * 200000 + "b</pre>", "http://example.test/")
    dt = time.time() - t0
    check(dt < 2.0 and text.startswith("a") and text.endswith("b"), f"200KB 空格串的 <pre> 线性处理 (耗时 {dt:.2f}s)")
    t0 = time.time()
    wf._html_to_text("<pre>a" + " \t" * 100000 + "b</pre>", "http://example.test/")
    check(time.time() - t0 < 2.0, "空格+制表符混排同样线性")
    text, title = wf._html_to_text(
        "<html><head><title>My Site</title></head><body><svg><title>menu icon</title></svg>"
        "<p>hello</p><svg><title>close</title></svg></body></html>", "http://example.test/")
    check(title == "My Site" and text == "hello", f"内联 <svg><title> 不污染页面标题/正文 (got {title!r}, {text!r})")
    _t, title = wf._html_to_text("<title>A</title><title>B</title><p>x</p>", "http://example.test/")
    check(title == "A", "只取第一个 <title>")

    calls = []

    def fake_once(url, tmo, budget):
        calls.append(url)
        if len(calls) == 1:
            return 302, {"LOCATION": "http://example.test/next"}, b"", None
        return 200, {"content-type": "text/plain"}, b"done", None
    old = (wf._check_url, wf._fetch_once)
    wf._check_url, wf._fetch_once = (lambda u: None), fake_once
    try:
        r = _FNS["fetch"](url="http://example.test/")
    finally:
        wf._check_url, wf._fetch_once = old
    check(r.get("ok") is True and calls[-1] == "http://example.test/next", f"大写 LOCATION 头也跟随重定向 (got {r.get('error') or r.get('url')})")


def section_browser():
    print("\n== ⑧ browser 纯逻辑(playwright 未装, 用假 page) ==")
    check(hasattr(browser, "json"), "browser 模块 import 了 json (回归: 曾 NameError 被吞)")
    page = _FakePage(body="长" * 50000, sel={"#a": "hello"})

    async def ensure():
        return page

    old_av, old_ens = browser._AVAILABLE, browser._ensure_browser
    browser._AVAILABLE, browser._ensure_browser = True, ensure
    try:
        run = asyncio.run
        r = run(browser.browser_get_text(selector="#missing"))
        check(r.get("error") and "matched no element" in r["error"], f"选择器无匹配 -> 明确错误 (got {r})")
        r = run(browser.browser_get_text(selector="#a"))
        check(r.get("text") == "hello" and r.get("truncated") is False, "命中时正常返回")
        r = run(browser.browser_get_text())
        check(len(r["text"]) == 20000 and r["truncated"] is True and r["total_chars"] == 50000,
              f"get_text 默认封顶 20000 并标 truncated (got {len(r['text'])})")
        r = run(browser.browser_get_text(max_chars=100))
        check(len(r["text"]) == 100, "max_chars 参数生效")

        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (2400, 1200), (10, 120, 200)).save(buf, format="PNG")
        page.png = buf.getvalue()
        r = run(browser.browser_screenshot())
        check(r.get("width") == 1280 and r.get("scale") == round(1280 / 2400, 6) and r.get("format") == "png",
              f"screenshot 默认按 max_width=1280 缩放 (got w={r.get('width')}, scale={r.get('scale')})")
        r = run(browser.browser_screenshot(max_width=0, format="jpeg", quality=50))
        check(r.get("width") == 2400 and r.get("format") == "jpeg" and r.get("url") == "http://example.test/",
              "max_width=0 保持原尺寸, format=jpeg 生效")
    finally:
        browser._AVAILABLE, browser._ensure_browser = old_av, old_ens


# ------------------------------------------------------------------ ⑩ 读出来的就是人看到的
_W = ('xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" '
      'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"')
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_WML = "application/vnd.openxmlformats-officedocument.wordprocessingml."


def _zip(path, parts):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name, data)
    return path


def _word(name, body, more=None):
    """手写一份 docx。more: {'header1': '<w:p>…'} —— 页眉、脚注、批注、编号这些部件的内容。"""
    kinds = {"header": "header", "footer": "footer", "footnotes": "footnotes", "endnotes": "endnotes",
             "comments": "comments", "numbering": "numbering", "styles": "styles"}
    tags = {"header": "hdr", "footer": "ftr"}
    parts, types, rels = {}, "", ""
    for i, (part, xml) in enumerate((more or {}).items()):
        kind = kinds[part.rstrip("0123456789")]
        tag = tags.get(kind, kind)
        parts[f"word/{part}.xml"] = f"<w:{tag} {_W}>{xml}</w:{tag}>"
        types += f'<Override PartName="/word/{part}.xml" ContentType="{_WML}{kind}+xml"/>'
        rels += f'<Relationship Id="p{i}" Type="{_REL}/{kind}" Target="{part}.xml"/>'
    return _zip(P(name), {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                               '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                               '<Default Extension="xml" ContentType="application/xml"/>'
                               f'<Override PartName="/word/document.xml" ContentType="{_WML}document.main+xml"/>{types}</Types>',
        "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                       f'<Relationship Id="d" Type="{_REL}/officeDocument" Target="word/document.xml"/></Relationships>',
        "word/_rels/document.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{rels}</Relationships>',
        "word/document.xml": f"<w:document {_W}><w:body>{body}<w:sectPr/></w:body></w:document>", **parts})


def _r(text, props="", tag="t"):
    return f'<w:r>{f"<w:rPr>{props}</w:rPr>" if props else ""}<w:{tag} xml:space="preserve">{text}</w:{tag}></w:r>'


def _p(*inside, props=""):
    return f'<w:p>{f"<w:pPr>{props}</w:pPr>" if props else ""}{"".join(inside)}</w:p>'


def _raise(text, how="superscript"):
    return _r(text, f'<w:vertAlign w:val="{how}"/>')


def _box(inside):
    return f"<w:r><w:pict><w:txbxContent>{inside}</w:txbxContent></w:pict></w:r>"


def _sdt(inside):
    return f"<w:sdt><w:sdtPr/><w:sdtContent>{inside}</w:sdtContent></w:sdt>"


def _tr(*cells):
    return "<w:tr>" + "".join(f"<w:tc>{c}</w:tc>" for c in cells) + "</w:tr>"


_HALF = "<m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>"


def _fld(kind, inside=""):
    return f'<w:r><w:fldChar w:fldCharType="{kind}">{inside}</w:fldChar></w:r>'


_WHO = 'w:id="1" w:author="甲" w:date="2025-01-01T00:00:00Z"'


def section_word_text():
    print("\n== ⑩ read_document .docx: 读出来的就是人看到的 ==")
    rows = [  # 段落里写着什么 -> 人看到什么
        (_p(_r("金额 "), _sdt(_r("5000")), _r(" 元")), "金额 5000 元"),
        (_p(_r("合计 "), '<w:fldSimple w:instr=" =SUM(ABOVE) ">' + _r("777") + "</w:fldSimple>", _r(" 元")), "合计 777 元"),
        (_p(_r("签于 "), '<w:smartTag w:uri="x" w:element="date">' + _r("2025-03-01") + "</w:smartTag>"), "签于 2025-03-01"),
        (_p(_r("见 "), '<w:hyperlink w:anchor="a">' + _r("附件一") + "</w:hyperlink>"), "见 附件一"),
        (_p(_r("第 "), _r(" PAGE ", tag="instrText"), _r("7"), _r(" 页")), "第 7 页"),
        (_p(_r("面积 10"), _raise("6"), _r(" m"), _raise("2")), "面积 10^6 m2"),
        (_p(_r("销售额 1200"), _raise("3"), _r("0 元")), "销售额 1200^3 0 元"),
        (_p(_r("H"), _raise("2", "subscript"), _r("O, x1"), _raise("3", "subscript")), "H2O, x1_3"),
        (_p(_r("甲 12"), "<w:r><w:tab/></w:r>", _r("30"), "<w:r><w:tab/></w:r>", _r("360")), "甲 12\t30\t360"),
        (_p(_r("2024"), "<w:r><w:noBreakHyphen/></w:r>", _r("2025")), "2024-2025"),
        (_p(_r("5"), '<w:r><w:sym w:font="Symbol" w:char="F0B1"/></w:r>', _r("3 mm")), "5±3 mm"),
        (_p(_r("占 "), "<m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>"), "占 1/2"),
        (_p(_HALF, _r("5 kg")), "1/2 5 kg"),
        (_p(_r("3"), _HALF, _r(" 杯")), "3 1/2 杯"),
        (_p("<m:oMath><m:sSup><m:e><m:r><m:t>10</m:t></m:r></m:e><m:sup><m:r><m:t>6</m:t></m:r></m:sup></m:sSup></m:oMath>", _r("30 个")), "10^6 30 个"),
        (_p(_r("约 10"), _raise("-"), _raise("6")), "约 10^-6"),
        (_p('<m:oMath><m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d></m:oMath>'), "{x"),
        (_p(_r("原价 "), _r("199", "<w:strike/>"), _r("99")), "原价 199 99"),
        (_p(_r("没划掉 1"), _r("99", '<w:strike w:val="0"/>')), "没划掉 199"),
        # 域套着域: 里面那个的结果是外面那个的代码,不是字
        (_p(_r("共 "), _fld("begin"), _r(" = ", tag="instrText"), _fld("begin"), _r("NUMPAGES", tag="instrText"), _fld("separate"), _r("12"), _fld("end"),
            _r(" - 1 ", tag="instrText"), _fld("separate"), _r("11"), _fld("end"), _r(" 页")), "共 11 页"),
        (_p(_r("坏的域 "), _fld("begin"), _r("后面的字照读")), "坏的域 后面的字照读"),
        (_p(_r("建于 "), _fld("begin"), _r(" DATE ", tag="instrText"), _fld("end"), _r("年")), "建于 年"),
        (_p(_r("合计 360"), _box(_p(_r("框里 30")) + _p(_r("框里二")))), "合计 360\n框里 30\n框里二"),
        (_p("<w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:txbxContent>" + _p(_r("只写一遍")) + "</w:txbxContent></mc:Choice>"
            "<mc:Fallback><w:pict><w:txbxContent>" + _p(_r("只写一遍")) + "</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>"), "只写一遍"),
        (_sdt(_p(_r("整段控件"))), "整段控件"),
    ]
    r = _FNS["read_document"](path=_word("text.docx", "".join(x for x, _ in rows)))
    got = [ln for ln in r.get("content", "").split("\n") if ln]
    want = [ln for _, t in rows for ln in t.split("\n")]
    for w, g in zip(want, got + [None] * len(want)):
        check(w == g, f"{w!r} (got {g!r})")
    check(len(got) == len(want) and "not_read" not in r and "note" not in r, f"没有多出来的行,也没有多余的提醒 (got {r.get('not_read')}, {r.get('note')})")

    table = "<w:tbl>" + _tr(_p(_r("名称")), _p(_r("数量"))) + _sdt(_tr(_p(_r("控件行")), _p(_r("9")))) \
        + "<w:tr><w:tc>" + _p(_r("甲")) + "</w:tc>" + _sdt("<w:tc>" + _sdt(_p(_r("8"))) + "</w:tc>") + "</w:tr>" \
        + _tr(_p(_r("嵌套")), "<w:tbl>" + _tr(_p(_r("12")), _p(_r("30"))) + _tr(_p(_r("5")), _p(_r("6"))) + "</w:tbl>" + _p()) \
        + "<w:tr><w:tc><w:tcPr><w:gridSpan w:val=\"2\"/></w:tcPr>" + _p(_r("10"), _raise("6")) + "</w:tc></w:tr></w:tbl>"
    c = _FNS["read_document"](path=_word("table.docx", table)).get("content", "")
    for line in ("| 控件行 | 9 |", "| 甲 | 8 |", "| 嵌套 | 12 \\| 30; 5 \\| 6 |", "| 10^6 |  |"):
        check(line in c, f"表格: {line} (got {c!r})")

    # 修订: 按全部接受后的文字读,不给一个既不是旧价也不是新价的价钱
    ins, dele = f"<w:ins {_WHO}>", f"<w:del {_WHO}>"
    body = _p(_r("单价 "), dele + _r("100", tag="delText") + "</w:del>", ins + _r("120") + "</w:ins>", _r(" 元")) \
        + _p(f"<w:moveFrom {_WHO}>" + _r("搬走的") + "</w:moveFrom>") + _p(f"<w:moveTo {_WHO}>" + _r("搬来的") + "</w:moveTo>") \
        + "<w:tbl>" + _tr(_p(_r("留下"))) + f"<w:tr><w:trPr><w:del {_WHO}/></w:trPr><w:tc>" + _p(dele + _r("删掉的行", tag="delText") + "</w:del>") + "</w:tc></w:tr></w:tbl>"
    r = _FNS["read_document"](path=_word("track.docx", body))
    c = r.get("content", "")
    check("单价 120 元" in c and "100" not in c, f"修订: 新价 120,不给空价也不给旧价 (got {c!r})")
    check("搬来的" in c and "搬走的" not in c and "| 留下 |" in c and "|  |" not in c, "搬动过的字只出现一次,删掉的行不在")
    check(r.get("not_read") == ["tracked-changes"] and "修订" in (r.get("note") or "") and "接受" in r["note"], f"说明有修订 (got {r.get('not_read')}, {r.get('note')!r})")

    r = _FNS["read_document"](path=_word("cell.docx", f"<w:tbl><w:tr><w:tc>{_p(_r('留下'))}</w:tc><w:tc><w:tcPr><w:cellDel {_WHO}/></w:tcPr>{_p(_r('删掉的格'))}</w:tc></w:tr></w:tbl>"))
    check("删掉的格" not in r["content"] and r.get("not_read") == ["tracked-changes"], f"删掉的格子也是修订 (got {r['content']!r}, {r.get('not_read')})")

    # 上标写在字符样式里;旧写法里多出来的字也要
    styles = ('<w:style w:type="character" w:styleId="Up"><w:name w:val="Up"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>'
              '<w:style w:type="character" w:styleId="Up2"><w:name w:val="Up2"/><w:basedOn w:val="Up"/></w:style>'
              '<w:style w:type="character" w:styleId="Gone"><w:name w:val="Gone"/><w:rPr><w:strike/></w:rPr></w:style>'
              '<w:style w:type="character" w:styleId="Back"><w:name w:val="Back"/><w:basedOn w:val="Gone"/><w:rPr><w:strike w:val="0"/></w:rPr></w:style>')
    body = _p(_r("约 10"), _r("6", '<w:rStyle w:val="Up"/>')) + _p(_r("约 10"), _r("7", '<w:rStyle w:val="Up2"/>')) \
        + _p(_r("约 1"), _r("08", '<w:rStyle w:val="Up"/><w:vertAlign w:val="baseline"/>')) + _p(_r("199", '<w:rStyle w:val="Gone"/>'), _r("99")) + _p(_r("2", '<w:rStyle w:val="Back"/>'), _r("50")) \
        + _p('<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:txbxContent>' + _p(_r("金额 5")) + "</w:txbxContent></mc:Choice><mc:Fallback><w:pict><w:txbxContent>"
             + _p(_r("金额 5")) + _p(_r("只在旧写法里")) + "</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>")
    r = _FNS["read_document"](path=_word("styles.docx", body, {"styles": styles}))
    got = [ln for ln in r["content"].split("\n") if ln]
    check(got == ["约 10^6", "约 10^7", "约 108", "199 99", "250", "金额 5", "只在旧写法里"], f"样式里的上标和划掉;同一段字只写一遍 (got {got})")

    # 符号域和公式域没有存结果: 看得出这里缺一个字
    code = lambda text, *result: _fld("begin") + _r(text, tag="instrText") + "".join(result) + _fld("end")
    r = _FNS["read_document"](path=_word("eq.docx", _p(_r("5"), code("SYMBOL 177"), _r("3 mm")) + _p(_r("3 "), code(r" eq \\f(1,2) ", _fld("separate")), _r(" kg"))
                                          + _p(_r("共 "), code(" = ", code("SYMBOL 177"), _fld("separate"), _r("11")), _r(" 页")) + _p(_r("有 "), code("SYMBOL 177", _fld("separate"), _r("±")), _r(" 的"))
                                          + _p(_r("6"), code("SYMBOL 177", _fld("separate"), _r("")), _r("4 mm"))))
    got = [ln for ln in r["content"].split("\n") if ln]
    check(got == ["5\ufffd3 mm", "3 \ufffd kg", "共 11 页", "有 ± 的", "6\ufffd4 mm"] and r.get("not_read") == ["fields"] and "域" in (r.get("note") or ""), f"没有结果的符号域、公式域 (got {got}, {r.get('not_read')}, {r.get('note')!r})")

    # 旧式表单: 下拉框选了什么、勾没勾,只写在域的说明里
    r = _FNS["read_document"](path=_word("form.docx", _p(_r("付款方式: "), _fld("begin", '<w:ffData><w:ddList><w:result w:val="1"/><w:listEntry w:val="现金"/><w:listEntry w:val="转账"/></w:ddList></w:ffData>'),
                                                                 _r("FORMDROPDOWN", tag="instrText"), _fld("end"))))
    check(r.get("not_read") == ["form"] and "表单" in (r.get("note") or ""), f"旧式表单的值点名 (got {r.get('not_read')}, {r.get('note')!r})")

    if os.name == "nt":
        import ctypes
        shutil.copy(P("form.docx"), P("form.xlsx"))
        for tool, name in (("read_document", "form.docx"), ("excel_read", "form.xlsx")):
            held = ctypes.windll.kernel32.CreateFileW(P(name), 0x80000000, 0, None, 3, 0, None)   # 不与别人共享地打开
            try:
                err = _FNS[tool](path=P(name)).get("error") or ""
                check("占用" in err and "损坏" not in err, f"{tool}: 别的程序占着的文件不说它坏了 (got {err!r})")
            finally:
                ctypes.windll.kernel32.CloseHandle(held)

    # 正文之外: 页眉页脚、脚注尾注、批注各有自己的标题
    r = _FNS["read_document"](path=_word("around.docx", _p(_r("正文 300 元")), {
        "header1": _p(_r("合同号 2025-77")), "header2": _p(_r("合同号 2025-77")), "footer1": _p(_r("保密")),
        "footnotes": '<w:footnote w:type="separator" w:id="-1">' + _p(_r("分隔")) + '</w:footnote><w:footnote w:id="2">' + _p(_r("不含税")) + "</w:footnote>",
        "endnotes": '<w:endnote w:id="2">' + _p(_r("尾注一")) + "</w:endnote>",
        "comments": f"<w:comment {_WHO}>" + _p(_r("价钱待定")) + "</w:comment>" + f"<w:comment {_WHO}>" + _p(_r("同意")) + "</w:comment>" + f"<w:comment {_WHO}>" + _p(_r("同意")) + "</w:comment>"}))
    c = r.get("content", "")
    check(c.startswith("正文 300 元") and c.count("合同号 2025-77") == 1 and "分隔" not in c, f"正文在前,同样的页眉只写一遍 (got {c!r})")
    for title, text in (("=== 页眉 ===", "合同号 2025-77"), ("=== 页脚 ===", "保密"), ("=== 脚注 ===", "- 不含税"), ("=== 尾注 ===", "- 尾注一"), ("=== 批注", "- 甲: 价钱待定")):
        check(title in c and text in c[c.index(title):], f"{title} {text}")
    check(c.count("- 甲: 同意") == 2, "同样的两条批注是两条")
    check("not_read" not in r, "都读了就不说没读")
    r = _FNS["read_document"](path=_zip_more(P("around.docx"), P("broken.docx"), {"word/footnotes.xml": "<w:footnotes"}))
    check(r.get("ok") is True and "正文 300 元" in r["content"] and "没有读出来" in r["content"], f"脚注坏了: 正文照读,并说一声 (got {r.get('error') or r['content']!r})")
    r = _FNS["read_document"](path=_zip_more(P("around.docx"), P("charts.docx"), {"word/charts/chart1.xml": "<c/>", "word/embeddings/oleObject1.bin": "x"}))
    check(r.get("not_read") == ["charts", "embedded-objects"] and "图表" in (r.get("note") or ""), f"图表和嵌入的文件点名 (got {r.get('not_read')}, {r.get('note')!r})")


def _zip_more(src, dst, more, drop=()):
    with zipfile.ZipFile(src) as z:
        return _zip(dst, {**{n: z.read(n) for n in z.namelist() if n not in drop}, **more})


def section_word_numbers():
    print("\n== ⑪ read_document .docx: 自动编号不编造 ==")

    def level(fmt, text, n=0, start=1, more=""):
        return f'<w:lvl w:ilvl="{n}"><w:start w:val="{start}"/><w:numFmt w:val="{fmt}"/>{more}<w:lvlText w:val="{text}"/></w:lvl>'
    numbering = '<w:abstractNum w:abstractNumId="0">' + level("decimal", "%1.") + '</w:abstractNum><w:abstractNum w:abstractNumId="1">' \
        + level("chineseCounting", "第%1条") + '</w:abstractNum><w:abstractNum w:abstractNumId="2">' + level("bullet", "•") \
        + '</w:abstractNum><w:abstractNum w:abstractNumId="3">' + level("decimal", "(%1)", start=5) + level("decimal", "%1.%2", 1) + "</w:abstractNum>" \
        + "".join(f'<w:num w:numId="{n}"><w:abstractNumId w:val="{a}"/>{o}</w:num>' for n, a, o in (
            (1, 0, ""), (2, 1, ""), (3, 2, ""), (4, 3, ""), (5, 0, '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride>')))

    def item(text, num, n=0):
        return _p(_r(text), props=f'<w:numPr><w:ilvl w:val="{n}"/><w:numId w:val="{num}"/></w:numPr>')
    read = lambda name, body: _FNS["read_document"](path=_word(name, body, {"numbering": numbering}))
    r = read("num.docx", item("一", 1) + item("二", 1) + _p(_r("中间的话")) + item("三", 1) + item("甲", 5) + item("乙", 5) + item("点", 3) + item("五", 4) + item("五一", 4, 1) + item("六", 4))
    lines = [ln for ln in r.get("content", "").split("\n") if ln]
    check(lines == ["1. 一", "2. 二", "中间的话", "3. 三", "4. 甲", "5. 乙", "- 点", "(5) 五", "  - 五一", "(6) 六"], f"隔了一段话接着数,从几开始看文件 (got {lines})")
    check("自动编号" in (r.get("note") or "") and "1 " in r["note"], f"数不准的那一段说出来 (got {r.get('note')!r})")
    r = read("num2.docx", item("总则", 2) + item("价款", 2))
    check("- 总则" in r["content"] and "1." not in r["content"] and "自动编号" in (r.get("note") or ""), f"中文编号不冒充数字 (got {r['content']!r})")
    # 同一个模板的两个编号交叉着用: Word 怎么接着数看不准
    r = read("num3.docx", item("一", 1) + item("甲", 5) + item("又", 1))
    check(all(ln.startswith("- ") for ln in r["content"].split("\n") if ln), f"交叉的编号不猜 (got {r['content']!r})")
    # 有修订时少了哪一段说不准
    r = read("num4.docx", item("一", 1) + _p(f"<w:ins {_WHO}>" + _r("新") + "</w:ins>") + item("二", 1))
    check("- 一" in r["content"] and "- 二" in r["content"] and "1." not in r["content"], "有修订时不给编号")
    # 标题 2 从标题 1 派生,样式里只写了第几级: Word 显示 1、1.1、1.2、2
    styles = '<w:style w:type="paragraph" w:styleId="H1"><w:name w:val="heading 1"/><w:pPr><w:numPr><w:numId w:val="4"/></w:numPr></w:pPr></w:style>' \
             '<w:style w:type="paragraph" w:styleId="H2"><w:name w:val="heading 2"/><w:basedOn w:val="H1"/><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr></w:style>'
    head = lambda n, text: _p(_r(text), props=f'<w:pStyle w:val="H{n}"/>')
    r = _FNS["read_document"](path=_word("heads.docx", head(1, "甲") + head(2, "甲一") + head(2, "甲二") + head(1, "乙"), {"numbering": numbering, "styles": styles}))
    lines = [ln for ln in r["content"].split("\n") if ln]
    check(lines == ["# (5) 甲", "## 甲一", "## 甲二", "# (6) 乙"] and "2 段" in (r.get("note") or ""), f"标题 2 不占标题 1 的号 (got {lines}, {r.get('note')!r})")
    linked = numbering.replace('<w:lvlText w:val="%1.%2"/>', '<w:pStyle w:val="H1"/><w:lvlText w:val="%1.%2"/>')
    r = _FNS["read_document"](path=_word("heads2.docx", head(1, "甲") + head(1, "乙"), {"numbering": linked, "styles": styles}))
    check("(5)" not in r["content"] and "2 段" in (r.get("note") or ""), f"样式挂在第二级上: 不当第一级数 (got {r['content']!r})")
    # 编号写在另一个样式里(numStyleLink)、这一处改写了写法、在合并掉的格子里: 说不准就不给;项目符号不算编号
    extra = '<w:abstractNum w:abstractNumId="7"><w:numStyleLink w:val="Dots"/></w:abstractNum><w:abstractNum w:abstractNumId="8"><w:numStyleLink w:val="Steps"/></w:abstractNum>'
    links = numbering.replace('<w:num w:numId="1">', extra + '<w:num w:numId="1">', 1) + '<w:num w:numId="7"><w:abstractNumId w:val="7"/></w:num><w:num w:numId="8"><w:abstractNumId w:val="8"/></w:num>' \
        + '<w:num w:numId="9"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0">' + level("bullet", "•") + '</w:lvlOverride></w:num>' \
        + '<w:num w:numId="10"><w:abstractNumId w:val="2"/><w:lvlOverride w:ilvl="0">' + level("decimal", "%1.") + "</w:lvlOverride></w:num>"
    styles = "".join(f'<w:style w:type="numbering" w:styleId="{n}"><w:name w:val="{n}"/><w:pPr><w:numPr><w:numId w:val="{i}"/></w:numPr></w:pPr></w:style>' for n, i in (("Dots", 3), ("Steps", 1)))
    for num, want in ((7, None), (8, "1 段"), (9, None), (10, "1 段")):
        r = _FNS["read_document"](path=_word(f"link{num}.docx", item("甲", num), {"numbering": links, "styles": styles}))
        check(r["content"] == "- 甲" and (want in (r.get("note") or "") if want else "note" not in r), f"编号 {num}: {'数不准,说一声' if want else '项目符号,不说'} (got {r['content']!r}, {r.get('note')!r})")
    merged = lambda text, more="": f"<w:tr><w:tc><w:tcPr><w:vMerge{more}/></w:tcPr>{item(text, 1)}</w:tc></w:tr>"
    r = read("merged.docx", "<w:tbl>" + merged("一", ' w:val="restart"') + merged("") + "</w:tbl>" + item("二", 1))
    check("2." not in r["content"] and "3." not in r["content"] and "自动编号" in (r.get("note") or ""), f"合并掉的格子里有编号: 后面的数不准 (got {r['content']!r}, {r.get('note')!r})")
    # 文本框、页眉、批注里的编号也说一声
    r = read("num6.docx", _p(_r("正文"), _box(item("框里", 1))) + item("一", 5))
    check("框里" in r["content"] and "- 一" in r["content"] and "2 段" in (r.get("note") or ""), f"文本框里的编号 (got {r['content']!r}, {r.get('note')!r})")
    r = _FNS["read_document"](path=_word("num7.docx", _p(_r("正文")), {"numbering": numbering, "header1": item("页眉里", 1), "comments": f"<w:comment {_WHO}>" + item("批注里", 1) + "</w:comment>"}))
    check("2 段" in (r.get("note") or ""), f"页眉和批注里的编号 (got {r.get('note')!r})")
    r = read("num5.docx", _p(_r("概述"), props='<w:pStyle w:val="Heading1"/><w:numPr><w:numId w:val="2"/></w:numPr>') + _p(_r("不编号"), props='<w:numPr><w:numId w:val="0"/></w:numPr>'))
    check("自动编号" in (r.get("note") or "") and "- 不编号" not in r["content"] and "不编号" in r["content"], f"标题的编号也说一声;关掉编号的段落就是普通段落 (got {r['content']!r}, {r.get('note')!r})")


def section_powerpoint_text():
    print("\n== ⑫ read_document .pptx: 换行 / 域 / 上标 / 隐藏页 / 图表 ==")
    try:
        from pptx import Presentation
        from pptx.chart.data import CategoryChartData
        from pptx.enum.chart import XL_CHART_TYPE
        from pptx.util import Inches
        from lxml import etree
    except Exception:
        print("  [skip] python-pptx 未装")
        return
    ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    prs = Presentation()
    s = prs.slides.add_slide(prs.slide_layouts[6])

    def fill(frame, xml):
        for e in etree.fromstring(f"<x {ns}>{xml}</x>"):
            frame.paragraphs[0]._p.append(e)
    run = lambda t, props="": f"<a:r>{props}<a:t>{t}</a:t></a:r>"
    for i, xml in enumerate((run("12") + "<a:br/>" + run("30"), run("第 ") + '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:t>7</a:t></a:fld>' + run(" 页"),
                             run("约 10") + run("6", '<a:rPr baseline="30000"/>') + run(" 个"),
                             run("199", '<a:rPr strike="sngStrike"/>') + run("99") + run("1", '<a:rPr strike="noStrike"/>'))):
        fill(s.shapes.add_textbox(Inches(1), Inches(1 + i * 0.5), Inches(4), Inches(0.4)).text_frame, xml)
    cell = s.shapes.add_table(1, 1, Inches(1), Inches(4), Inches(2), Inches(1)).table.cell(0, 0)
    fill(cell.text_frame, run("10") + run("3", '<a:rPr baseline="30000"/>'))
    data = CategoryChartData()
    data.categories = ["Q1"]
    data.add_series("s", (10,))
    s.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(5), Inches(3), Inches(2), data)
    h = prs.slides.add_slide(prs.slide_layouts[5])
    h.shapes.title.text = "备用"
    h._element.set("show", "0")
    fill(h.notes_slide.notes_text_frame, run("12") + "<a:br/>" + run("30"))
    # 带公式的文本框 PowerPoint 存成两份(新旧两种写法),python-pptx 看不见它
    s.shapes._spTree.append(etree.fromstring(
        f'<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" {ns}>'
        + "".join(f"<mc:{k}><p:sp><p:txBody><a:p>{run('公式旁边的字')}</a:p></p:txBody></p:sp></mc:{k}>" for k in ("Choice", "Fallback")) + "</mc:AlternateContent>"))
    pp = P("truth.pptx")
    prs.save(pp)
    r = _FNS["read_document"](path=pp)
    c = r.get("content", "")
    check("12\n30" in c and "1230" not in c, f"换行是换行,不把 12 和 30 连成 1230 (got {c!r})")
    check("第 7 页" in c, "域里的字照读")
    check("约 10^6 个" in c and "| 10^3 |" in c, "上标写成 ^")
    check("199 991" in c, f"划掉的旧价不粘在新价上 (got {c!r})")
    check("## Slide 2: 备用 (hidden)" in c and r.get("hidden_slides") == [2], f"隐藏的页标出来 (got {r.get('hidden_slides')})")
    check("[备注] 12\n[备注] 30" in c, "备注里的换行")
    check("[图表]" in c and r.get("not_read") == ["charts"] and "图表" in (r.get("note") or ""), f"图表点名,它自己的数据表不另说 (got {r.get('not_read')}, {r.get('note')!r})")
    check(c.count("公式旁边的字") == 1, "存成新旧两份的形状读一遍")


def _book(name, chart=True):
    import openpyxl
    from openpyxl.chart import BarChart, Reference
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "明细"
    ws.append(["名称", "金额", "合计"])
    for i in range(1, 700):
        ws.append([f"n{i}", i, None])
    ws["C2"], ws["C3"] = "=B2*2", "=B3*2"
    for n in (4, 5, 9):
        ws.row_dimensions[n].hidden = True
    ws.column_dimensions["B"].hidden = True
    if chart:
        bars = BarChart()
        bars.add_data(Reference(ws, min_col=2, min_row=1, max_row=3))
        wb.create_chartsheet("图").add_chart(bars)
    old = wb.create_sheet("旧价")
    old.sheet_state = "hidden"
    old["A1"] = "旧价 100"
    wb.save(P(name))
    return P(name)


def section_excel_truth():
    print("\n== ⑬ excel_read / read_document .xlsx: 图表页 / 隐藏 / 没存的公式 / 声明的大小 / 停在哪 ==")
    xl = _book("truth.xlsx")
    r = _FNS["excel_read"](path=xl, max_rows=6)
    check(r.get("ok") is True and r.get("sheet") == "明细", f"有图表页的工作簿照读 (got {r.get('error')})")
    sheets = {s["name"]: s for s in r.get("sheets", [])}
    check(sheets.get("图", {}).get("chart") is True and sheets.get("旧价", {}).get("hidden") is True and "hidden" not in sheets.get("明细", {"hidden": 1}), f"图表页和隐藏的表标出来 (got {r.get('sheets')})")
    check(r.get("not_read") == ["charts"] and "「图」" in (r.get("note") or ""), f"图表页点名 (got {r.get('not_read')}, {r.get('note')!r})")
    check(r.get("hidden_rows") == {"count": 3, "rows": "4-5,9"} and r.get("hidden_columns") == ["B"], f"隐藏的行列 (got {r.get('hidden_rows')}, {r.get('hidden_columns')})")
    check(r.get("unsaved_formulas") == {"count": 2, "cells": ["C2", "C3"]} and "公式" in (r.get("note") or ""), f"没存结果的公式点名 (got {r.get('unsaved_formulas')})")
    check("unsaved_formulas" not in _FNS["excel_read"](path=xl, range="A5:C6"), "只说这次读到的格子")
    check("图表页" in (_FNS["excel_read"](path=xl, sheet="图").get("error") or ""), "点名要图表页: 说清它没有单元格")
    clean = P("clean.xlsx")
    import openpyxl
    wb = openpyxl.Workbook()
    wb.active.append(["a", 1])
    wb.save(clean)
    r = _FNS["excel_read"](path=clean)
    check(not {"hidden_rows", "hidden_columns", "unsaved_formulas", "not_read", "note"} & set(r), f"没有这些就不多说 (got {sorted(r)})")

    import re
    small = P("small.xlsx")
    xl = _book("plain.xlsx", chart=False)
    with zipfile.ZipFile(xl) as z:
        sheet = re.sub(rb'<dimension ref="[^"]*"', b'<dimension ref="A1:B10"', z.read("xl/worksheets/sheet1.xml"))
        old = re.sub(rb'<c r="A1".*?</c>', b'<c r="A1" t="s"><v>0</v></c>', z.read("xl/worksheets/sheet2.xml"))
        types = z.read("[Content_Types].xml").replace(b"</Types>", b'<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
    _zip_more(xl, small, {"xl/worksheets/sheet1.xml": sheet, "xl/worksheets/sheet2.xml": old, "[Content_Types].xml": types,
                          "xl/sharedStrings.xml": '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>6</t></r></si></sst>'})
    r = _FNS["excel_read"](path=small, max_rows=1000)
    check(len(r.get("data", [])) == 699 and len(r["data"][0]) == 3 and r.get("truncated") is None, f"声明 10 行、其实 700 行: 全都读到 (got {len(r.get('data', []))} 行)")
    r = _FNS["excel_read"](path=small)
    check(r["truncated"].get("rows_total") == 700 and r["truncated"].get("next_range") == "A201:C700" and r["sheets"][0]["rows"] == 700, f"总行数是真的 (got {r['truncated']}, {r['sheets'][0]})")
    r = _FNS["excel_read"](path=small, sheet="旧价")
    check(r.get("headers") == ["10^6"], f"格子里的上标 (got {r.get('headers')})")

    r = _FNS["read_document"](path=small, max_chars=200000)
    c = r.get("content", "")
    check("truncated" not in r and r.get("cut_sheets") == [{"sheet": "明细", "rows_returned": 500, "rows_total": 700, "next_range": "A501:C700"}], f"停在 500 / 700 行 (got {r.get('cut_sheets')})")
    check("500" in (r.get("note") or "") and "700" in r["note"] and 'range="A501:C700"' in r["note"], f"note 说停在哪、怎么接着读 (got {r.get('note')!r})")
    check(list(r).index("note") < list(r).index("content"), "提醒在正文前面,长正文盖不住它")
    check("=== Sheet: 旧价 (hidden) ===" in c and "n499 | 499" in c and "n500 |" not in c, "隐藏的表标出来")
    check("「图」" in (_FNS["read_document"](path=P("truth.xlsx")).get("note") or ""), "图表页点名")
    check(r.get("hidden_rows") == {"明细": {"count": 3, "rows": "4-5,9"}} and r.get("unsaved_formulas") == {"明细": {"count": 2, "cells": ["C2", "C3"]}}, f"隐藏行和没存的公式按表说 (got {r.get('hidden_rows')}, {r.get('unsaved_formulas')})")


def _sheet(name, rows, before="", after="</sheetData></worksheet>", src="plain.xlsx", more=None):
    """把 src 的第一张表换成手写的几行。"""
    xml = f'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">{before}<sheetData>{rows}{after}'
    _zip_more(P(src), P(name), {"xl/worksheets/sheet1.xml": xml, **(more or {})})
    return P(name)


def _walk(path, **args):
    """照 next_range 一直读到底: (读到的行数, 走了几步)。"""
    rows, args = 0, dict(args)
    for step in range(1, 30):
        r = _FNS["excel_read"](path=path, **args)
        rows += len(r["data"]) + (1 if r["headers"] else 0)
        if not r["truncated"]:
            return rows, step
        args["range"] = r["truncated"]["next_range"]
    return rows, "没有尽头"


def section_excel_ends():
    print("\n== ⑯ Excel: 停在哪、哪里是头 ==")
    import openpyxl
    plain = P("plain.xlsx") if os.path.exists(P("plain.xlsx")) else _book("plain.xlsx", chart=False)
    old = oread._FACTS_TIME_S, getattr(oread, "_FACTS_CHUNK", 0)
    oread._FACTS_TIME_S, oread._FACTS_CHUNK = -1.0, 4000   # 表太大,到时限只看了开头一小块
    try:
        r = _FNS["excel_read"](path=plain)
        check(r["truncated"]["rows_total"] is None and r["truncated"]["next_range"] == "A201:C1048576", f"总行数不知道: 续读一直给到表的尽头 (got {r['truncated']})")
        check(_walk(plain) == (700, 4), f"照着读能读全 700 行,也停得下来 (got {_walk(plain)})")
        r = _FNS["read_document"](path=plain, max_chars=200000)
        nxt = r["cut_sheets"][0]
        check(nxt["next_range"] == "A501:C1048576" and _walk(plain, sheet="明细", range=nxt["next_range"])[0] == 200, f"read_document 指的路也读得全 (got {nxt})")
        check("没有数完" in (r.get("note") or ""), f"没数完说一声 (got {r.get('note')!r})")
    finally:
        oread._FACTS_TIME_S, oread._FACTS_CHUNK = old
    # 写在格子里的字看着像坐标、行号倒着走、表后面还有别的数据: 一列、一行都不少,也不多
    text = lambda ref, t: f'<c r="{ref}" t="inlineStr"><is><t>{t}</t></is></c>'
    wide = _sheet("lookalike.xlsx", '<row r="1">' + text("A1", "甲") + '</row><row r="2">' + text("A2", "乙") + '</row><row r="3">' + text("A3", "丙") + '</row><row r="4">' + text("A4", "丁") + text("Z4", 'see r="B1" there') + '</row>')
    r = _FNS["excel_read"](path=wide, max_rows=2)
    check(r["truncated"]["next_range"] == "A3:Z4", f"像坐标的字不当坐标 (got {r['truncated']})")
    back = _FNS["excel_read"](path=_sheet("backwards.xlsx", '<row r="1">' + text("A1", "甲") + '</row><row r="9">' + text("A9", "九") + '</row><row r="4">' + text("A4", "四") + '</row>'))
    check("九" in str(back["data"]), f"行号倒着走: 读得到的都给 (got {back['data']})")
    tall = _FNS["excel_read"](path=_sheet("dropdown.xlsx", '<row r="1">' + text("A1", "甲") + '</row><row r="2">' + text("A2", "乙") + '</row>' + "".join(f'<row r="{i}" ht="20" customHeight="1"/>' for i in range(3, 31)),
                                          after='</sheetData><extLst><ext xmlns:xm="x"><xm:f>Lists!$A$1:$A$3</xm:f></ext></extLst></worksheet>'))
    check(len(tall["data"]) == 1 and tall["truncated"] is None, f"表后面的下拉清单不算行 (got {len(tall['data'])})")
    check(_walk(plain, range="A1:C5000") == (700, 4), f"范围给大了也停得下来 (got {_walk(plain, range='A1:C5000')})")
    r = _FNS["excel_read"](path=plain, range="A900:C5000")
    check(r["data"] == [] and r["truncated"] is None, f"范围在数据之后: 没有就是没有 (got {r['truncated']})")
    r = _FNS["excel_read"](path=plain, range="A1:C10", max_rows=4)
    check(r["truncated"]["rows_total"] == 10 and r["truncated"]["next_range"] == "A5:C10", f"范围比数据小: 按范围算 (got {r['truncated']})")
    r = _FNS["read_document"](path=plain, max_chars=3000)
    seen = r["content"]
    while r.get("next_offset"):
        r = _FNS["read_document"](path=plain, max_chars=3000, offset=r["next_offset"])
        seen += r["content"]
    check("n499 | 499" in seen and "truncated" not in r and r.get("cut_sheets"), f"最后一段不再说 truncated,停在哪看 cut_sheets (got {r.get('truncated')})")

    cell = lambda n: f'<row r="{n}"><c r="A{n}"><v>{n}</v></c></row>'
    ten = "".join(cell(n) for n in range(1, 11))
    f = _sheet("heights.xlsx", ten + "".join(f'<row r="{n}" ht="20" customHeight="1" hidden="1"><c r="A{n}" s="0"/></row>' for n in range(11, 601)), '<dimension ref="A1:Z5000"/>')
    r = _FNS["excel_read"](path=f)
    check(len(r["data"]) == 9 and r["truncated"] is None and r["sheets"][0]["rows"] == 10 and "hidden_rows" not in r and r["range"] == "A1:A10",
          f"只有行高、没有字的行不算 (got {len(r['data'])}, {r['truncated']}, {r['sheets'][0]}, {r.get('hidden_rows')}, {r['range']})")
    c = _FNS["read_document"](path=f)["content"].split("=== Sheet: 旧价")[0]
    check(c.rstrip("\n").endswith("\n10"), f"read_document 也停在第 10 行 (got {c[-30:]!r})")
    r = _FNS["excel_read"](path=_sheet("gaps.xlsx", cell(1) + '<row r="2" ht="9"/>' + '<row r="4"><c r="B4"><f>A1*2</f></c></row><row r="9" ht="9"/>'))
    check(r["data"] == [[None, None], [None, None], [None, None]] and r["unsaved_formulas"]["cells"] == ["B4"], f"中间的空行留着,没存结果的公式也算有东西 (got {r['data']})")

    # 同一张表的各种写法,都合法: 一行都不能少
    xml = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ann 1</t></is></c></row>' \
          '<row r="5" hidden="1"><c r="B5"><v>5</v></c></row><row r="6"><c r="A6"><v>6</v></c></row><row r="9" ht="9"><c r="A9" t="inlineStr"><is><t>Ann 9</t></is></c><c r="E9"><v>9</v></c></row></sheetData></worksheet>'
    prefixed = lambda name: re.sub(r"<(/?)(\w)", rf"<\1{name}:\2", xml).replace("xmlns=", f"xmlns:{name}=")
    import re
    ways = {"平常": xml, "单引号": xml.replace('"', "'"), "等号前后有空格": re.sub(r'(\w)="', r'\1 = "', xml), "属性前换行": re.sub(r' (\w+)="', r'\n\t\1="', xml),
            "前缀": prefixed("x"), "带横线的前缀": prefixed("my-x"), "CDATA": re.sub(r"<(t|v)>(.*?)</", r"<\1><![CDATA[\2]]></", xml),
            "CDATA 里写着标签": xml.replace("<t>Ann 1</t>", "<t><![CDATA[Ann 1]]></t>").replace("<t>Ann 9</t>", "<t><![CDATA[Ann 9]]></t>").replace('<v>6</v>', "<v>6</v><!-- </sheetData> -->"),
            "没有坐标": re.sub(r'<c r="\w+"', "<c", xml).replace("<c><v>9</v></c>", "<c/><c/><c/><c><v>9</v></c>").replace("<c><v>5</v>", "<c/><c><v>5</v>"),
            "属性里有大于号": xml.replace('ht="9"', 'ht="9" x="&gt;>" ').replace('<row r="9" ht="9" x="&gt;>" >', '<row x=">" r="9">'),
            "结束标签有空格": xml.replace("</row>", "</row >").replace("</sheetData>", "</sheetData >"), "UTF-16": '<?xml version="1.0" encoding="UTF-16"?>' + xml}
    base = None
    for way, text in ways.items():
        f = P("way.xlsx")
        _zip_more(P("plain.xlsx"), f, {"xl/worksheets/sheet1.xml": text.encode("utf-16" if way == "UTF-16" else "utf-8")})
        r = _FNS["excel_read"](path=f)
        cut = _FNS["excel_read"](path=f, max_rows=2)["truncated"] or {}
        doc = _FNS["read_document"](path=f)["content"].split("=== Sheet: 旧价")[0]
        got = (r["headers"], r["data"], _walk(f, max_rows=2)[0], (cut.get("next_range") or "")[:4], doc)
        base = base or got
        check(got == base and len(got[1]) == 8 and got[1][-1][-1] == 9 and got[3] == "A3:E" and (cut["rows_total"] == 9 and r.get("hidden_rows") or "没有数完" in (r.get("note") or "")),
              f"{way}: 行和列一样多,数不了就说 (got {got[:4]}, {cut.get('rows_total')}, {r.get('note')!r})")
        old, small = getattr(oread, "_FACTS_CHUNK", 0), []
        try:
            for oread._FACTS_CHUNK in (29, 200):
                small.append(_FNS["excel_read"](path=f))
        finally:
            oread._FACTS_CHUNK = old
        same = lambda x: [x[key] for key in ("headers", "data", "range", "truncated", "sheets")]
        check(all(same(x) == same(r) for x in small), f"{way}: 分块读的结果一样")
    for more in ('<c><f>A1*2</f></c>', '<c t="inlineStr"><is><r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>6</t></r></is></c>'):
        r = _FNS["excel_read"](path=_sheet("norefs.xlsx", f"<row><c><v>1</v></c>{more}</row>"))
        check(r["headers"][0] == 1 and "没有数完" in (r.get("note") or ""), f"没写坐标的格子里有没存结果的公式或上标: 说一声 (got {r['headers']}, {r.get('note')!r})")
    f = _sheet("odd_torn.xlsx", "<!-- x -->" + "".join(cell(n) for n in range(1, 4)), '<dimension ref="A1:A10"/>', after='<row r="4"><c r="A4"><v>4')
    r = _FNS["excel_read"](path=f)
    check(r.get("ok") is True and len(r["data"]) == 2 and "第 3 行" in r["note"], f"写法少见又断了: 断之前的照给 (got {r.get('error')}, {r.get('data')}, {r.get('note')!r})")
    f = _sheet("torn7.xlsx", "".join(cell(n) for n in range(1, 7)), '<dimension ref="A1:A10"/>', after='<row r="7"><c r="A7"><v>7</v></c><c r="B7"><v>1')
    r = _FNS["excel_read"](path=f)
    check(len(r["data"]) == 5 and "第 6 行" in r["note"], f"断在第 7 行里面: 给到第 6 行,也说第 6 行 (got {len(r['data'])}, {r.get('note')!r})")

    f = _sheet("torn.xlsx", "".join(cell(n) for n in range(1, 7)), '<dimension ref="A1:A10"/>', after='<row r="7"><c r="A7"><v>')
    r = _FNS["excel_read"](path=f, max_rows=4)
    check(r["truncated"]["rows_total"] is None and r["truncated"]["next_range"] == "A5:A1048576" and "第 6 行" in (r.get("note") or ""),
          f"表在文件里断了: 不说一共 6 行 (got {r['truncated']}, {r.get('note')!r})")
    r = _FNS["excel_read"](path=f)
    check(r.get("ok") is True and len(r["data"]) == 5 and "第 6 行" in r["note"], f"断之前的行照给,并说断在哪 (got {r.get('error')}, {r.get('data')})")
    r = _FNS["read_document"](path=f)
    check(r.get("ok") is True and "\n6" in r["content"] and "旧价 100" in r["content"] and "第 6 行" in r["note"], f"read_document 也是,别的表不受连累 (got {r.get('error')})")
    r = _FNS["excel_read"](path=_sheet("many_hidden.xlsx", "".join(f'<row r="{n}"{" hidden=%s1%s" % (chr(34), chr(34)) if n % 2 else ""}><c r="A{n}"><v>1</v></c></row>' for n in range(1, 101))))
    check(r["hidden_rows"]["count"] == 50 and r["hidden_rows"]["rows"].endswith(",…"), f"隐藏的行没有列全就说没有列全 (got {r['hidden_rows']})")

    wide = _sheet("wide.xlsx", "".join(f'<row r="{n}"{" hidden=%s1%s" % (chr(34), chr(34)) if n == 7 else ""}><c r="A{n}"><v>1</v></c>{"<c r=%sE250%s><f>A1</f></c>" % (chr(34), chr(34)) if n == 250 else ""}</row>' for n in range(1, 301)),
                  '<cols><col min="4" max="4" hidden="1"/><col min="9" max="16384" hidden="1"/></cols>')
    r = _FNS["excel_read"](path=wide)
    check(r["truncated"]["next_range"] == "A201:E300" and r["hidden_columns"] == ["D"], f"后面有更宽的行: 续读的范围盖得住 (got {r['truncated']['next_range']}, {r.get('hidden_columns')})")
    old, seen = getattr(oread, "_FACTS_CHUNK", 0), []
    try:
        for size in (37, 700, 1 << 20):   # 一次读多少不影响数出来的东西
            oread._FACTS_CHUNK = size
            seen.append({k: v for k, v in _FNS["excel_read"](path=wide, max_rows=300).items()})
    finally:
        oread._FACTS_CHUNK = old
    check(seen[0] == seen[1] == seen[2] and seen[0]["unsaved_formulas"] == {"count": 1, "cells": ["E250"]} and seen[0]["hidden_rows"]["rows"] == "7", f"分块读的结果一样 (got {[(s['hidden_rows'], s.get('unsaved_formulas'), s['range']) for s in seen]})")

    inline = '<c r="{}" t="inlineStr"><is>{}</is></c>'
    up = '<r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>6</t></r>'
    struck = '<r><rPr><strike/></rPr><t>199</t></r><r><t>99</t></r>'
    f = _sheet("inline.xlsx", '<row r="1">' + inline.format("A1", up) + inline.format("B1", struck) + "</row>" + '<row r="2">' + inline.format("B2", up) + "</row>")
    r = _FNS["excel_read"](path=f)
    check(r["headers"] == ["10^6", "199 99"] and r["data"] == [[None, "10^6"]], f"直接写在格子里的上标和划掉 (got {r['headers']}, {r['data']})")
    check(_FNS["excel_read"](path=f, range="B2:B2")["headers"] == ["10^6"] and "10^6 | 199 99\n | 10^6" in _FNS["read_document"](path=f)["content"], "按范围读、read_document 也一样")

    # 图形那一份坏了: 格子照读,坏的点名
    draw = "xl/drawings/drawing1.xml"
    broken = _sheet("broken.xlsx", ten, more={draw: "<a:t>SHAPETEXT</a:t>" * 50})
    raw = open(broken, "rb").read()
    with zipfile.ZipFile(broken) as z:
        at = z.getinfo(draw).header_offset + 30 + len(draw)
    wb_bytes(broken, raw[:at] + b"\xff" * 12 + raw[at + 12:])
    for tool in ("excel_read", "read_document"):
        r = _FNS[tool](path=broken)
        check(r.get("ok") is True and r.get("not_read") == ["drawings"] and draw in (r.get("note") or "") and "坏" in r["note"], f"{tool}: 图形坏了不连累格子 (got {r.get('error')}, {r.get('not_read')}, {r.get('note')!r})")


def _raw_pdf(name, pages):
    """手写一份 PDF。pages: 每页一串批注字典(原样的字节)。"""
    objs = [b"<</Type/Catalog/Pages 2 0 R>>", b"", b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>"]
    kids = []
    for n, annots in enumerate(pages, 1):
        text = b"BT /F1 12 Tf 50 700 Td (page %d) Tj ET" % n
        objs.append(b"<</Length %d>>\nstream\n%s\nendstream" % (len(text), text))
        objs.append(b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 800]/Resources<</Font<</F1 3 0 R>>>>/Contents %d 0 R/Annots[%s]>>" % (len(objs), b" ".join(annots)))
        kids.append(b"%d 0 R" % len(objs))
    objs[1] = b"<</Type/Pages/Count %d/Kids[%s]>>" % (len(kids), b" ".join(kids))
    out, at = b"%PDF-1.4\n", []
    for i, obj in enumerate(objs, 1):
        at.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, obj)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % a for a in at)
    wb_bytes(P(name), out + b"trailer\n<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref))
    return P(name)


def section_pdf_notes():
    print("\n== ⑱ PDF: 批注 / 超过 80 页 ==")
    note = lambda kind, more: b"<</Type/Annot/Subtype/%s/Rect[10 10 60 30]%s>>" % (kind, more)
    kinds = [("comments", note(b"Highlight", b"/Contents(why?)")), ("comments", note(b"Stamp", b"/Contents(PAID)")), ("comments", note(b"FreeText", b"/RC(<p>77</p>)")),
             ("embedded-files", note(b"FileAttachment", b"/Contents(a.xlsx)")), (None, note(b"Highlight", b"")), (None, note(b"Link", b"/Contents(x)")),
             ("annotations-unreadable", b"<</Type/Annot/Subtype/Text/Rect[]/Contents(x)>>" + note(b"Widget", b"/FT/Tx/T(a)/V(5000)")),
             ("annotations-unreadable", note(b"Text", b"/Contents(" + "批注x".encode("gbk") + b")") + note(b"Widget", b"/FT/Tx/T(a)/V(5000)"))]
    f = _raw_pdf("notes.pdf", [[xml] for _, xml in kinds])
    for n, (word, _) in enumerate(kinds, 1):
        r = _FNS["pdf_read_pages"](path=f, pages=str(n))
        check(r["pages"][0]["text"] == f"page {n}" and r.get("not_read") == ([word] if word else None) and (not word or f"第 {n} 页" in r["note"]), f"第 {n} 页: {word} (got {r.get('not_read')}, {r.get('note')!r})")
    r = _FNS["read_document"](path=f)
    check(r.get("not_read") == ["annotations-unreadable", "comments", "embedded-files"], f"read_document 也点名 (got {r.get('not_read')})")

    f = _raw_pdf("many.pdf", [[]] * 90)
    r, seen = _FNS["read_document"](path=f, max_chars=1000), ""
    for _ in range(10):
        seen += r["content"]
        if not r.get("truncated"):
            break
        r = _FNS["read_document"](path=f, max_chars=1000, offset=r.get("next_offset") or 0)
    check(seen.count("--- Page 1 ---") == 1 and "--- Page 80 ---" in seen and "truncated" not in r and r.get("next_pages") == "81-90" and "80" in r["note"],
          f"超过 80 页: 读得完,剩下的页写在 next_pages (got {r.get('truncated')}, {r.get('next_pages')}, {r.get('note')!r})")


def section_pdf_form():
    print("\n== ⑰ PDF: 填好的表单 ==")
    if not HAVE_RL:
        print("  [skip] reportlab 未装,跳过")
        return
    from reportlab.pdfgen import canvas
    f = P("form.pdf")
    c = canvas.Canvas(f)
    c.drawString(50, 700, "Amount:")
    c.acroForm.textfield(name="amount", value="5000", x=120, y=690, width=100, height=20)
    c.showPage()
    c.drawString(50, 700, "no form here")
    c.showPage()
    c.freeTextAnnotation("PAID 77", DA="/Helv 10 Tf 0 g", Rect=[50, 650, 150, 670])
    c.drawString(50, 700, "a note beside")
    c.save()
    r = _FNS["pdf_read_pages"](path=f, pages="1-2")
    check(r.get("not_read") == ["form"] and "第 1 页" in (r.get("note") or "") and "表单" in r["note"], f"填在表单里的 5000 没读到就说 (got {r.get('not_read')}, {r.get('note')!r})")
    check("not_read" not in _FNS["pdf_read_pages"](path=f, pages="2"), "没有表单的页不说")
    r = _FNS["pdf_read_pages"](path=f, pages="3")
    check(r.get("not_read") == ["comments"] and "PAID" not in r["pages"][0]["text"], f"贴在页面上的文字 (got {r.get('not_read')}, {r['pages'][0]['text']!r})")
    r = _FNS["read_document"](path=f)
    check(r.get("not_read") == ["comments", "form"] and "表单" in (r.get("note") or ""), f"read_document 也说 (got {r.get('not_read')})")


def section_pdf_truth():
    print("\n== ⑭ PDF: 切掉的页 / 没有文字的页 ==")
    if not HAVE_RL:
        print("  [skip] reportlab 未装,跳过")
        return
    from reportlab.pdfgen import canvas
    f = P("cut.pdf")
    c = canvas.Canvas(f)
    for lines in (100, 3, 0, 3):
        c.setFont("Helvetica", 6)
        for i in range(lines):
            c.drawString(50, 800 - i * 7, f"line {i} " + "x" * 70)
        c.showPage()
    c.save()
    r = _FNS["pdf_read_pages"](path=f, pages="1-4")
    first = r["pages"][0]
    check(r.get("truncated") is True and r.get("cut_pages") == [1] and "next_pages" not in r, f"有一页被切就在最上面说 (got {r.get('truncated')}, {r.get('cut_pages')})")
    check(first["chars"] == 4000 and first.get("total_chars", 0) > 7000 and r["pages"][1].get("total_chars") == r["pages"][1]["chars"], f"这一页真有多长 (got {first.get('total_chars')})")
    check("max_chars_per_page" in (r.get("note") or "") and "第 3 页没有文字层" in r["note"], f"怎么读全,哪页没有文字 (got {r.get('note')!r})")
    check(list(r).index("truncated") < list(r).index("pages"), "提醒在正文前面")
    r = _FNS["pdf_read_pages"](path=f, pages="1", max_chars_per_page=20000)
    check("truncated" not in r and "cut_pages" not in r and r["pages"][0]["chars"] == first["total_chars"], "照提示调大就读全")
    r = _FNS["read_document"](path=f, max_chars=200000)
    check(r.get("no_text_pages") == [3] and "第 3 页没有文字层" in (r.get("note") or ""), f"read_document 也点名没有文字的页 (got {r.get('no_text_pages')}, {r.get('note')!r})")


def section_fetch_numbers():
    print("\n== ⑮ fetch: 上标和划掉的字不粘在数字上 ==")
    import ai_computer_control.tools.web_fetch as wf
    for html, want in (
            ("<p>area 10<sup>6</sup> m<sup>2</sup></p>", "area 10^6 m2"),
            ('<p>sales 1200<sup><a href="#fn3">3</a></sup> yuan</p>', "sales 1200^3 yuan"),
            ('<p>sales 1200<sup><a href="/n/3">3</a></sup> yuan</p>', "sales 1200[3](https://x.test/n/3) yuan"),
            ("<p>10<sup>-6</sup>, x1<sub>3</sub>, H<sub>2</sub>O</p>", "10^-6, x1_3, H2O"),
            ("<p>10<sup>-</sup><sup>6</sup></p>", "10^-6"),
            ("<p>10<sup>6</sup>30</p>", "10^6 30"),
            ("<p>price <del>199</del><ins>99</ins></p>", "price 199 99"),
            ("<p><s>199</s><b>99</b> <strike>5</strike>6</p>", "199 99 5 6"),
            ("<p><b>1</b><i>99</i> 1<wbr>200</p>", "199 1200"),
            ("<pre>10<sup>6</sup></pre>", "10^6"),
            ("<p>1<sup>a</p><p>2<b>3</b></p>", "1a\n\n23")):
        got = wf._html_to_text(f"<html><body>{html}</body></html>", "https://x.test/")[0]
        check(got == want, f"{html} -> {want!r} (got {got!r})")


def main() -> int:
    try:
        for sec in (section_edit_file, section_read_file, section_list_directory, section_memory,
                    section_read_document, section_pdf_pages, section_excel, section_browser,
                    section_read_file_truncation, section_fetch_html, section_word_text, section_word_numbers,
                    section_powerpoint_text, section_excel_truth, section_excel_ends, section_pdf_truth, section_pdf_form, section_pdf_notes,
                    section_fetch_numbers):
            try:
                sec()
            except Exception as e:  # 一节崩了不遮住其它节的结果
                check(False, f"{sec.__name__} 抛异常: {type(e).__name__}: {e}")
    finally:
        shutil.rmtree(_TMP, ignore_errors=True)
    print()
    if _FAILURES:
        print(f"OFFICE READ V2 SMOKE: FAIL ({len(_FAILURES)})")
        for m in _FAILURES:
            print("  -", m)
        return 1
    print("OFFICE READ V2 SMOKE: ALL PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())
