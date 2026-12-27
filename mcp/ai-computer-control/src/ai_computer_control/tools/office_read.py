"""结构化读表 / 分页读 PDF —— 解决「AI 盲操作」类痛点 (v1.8.0).

read_document (document.py) 的 xlsx/pdf 分支保留不动 —— 那是「把整篇拍平成一段文本」的粗读，适合小文件
快速一瞥。本模块是【增强版结构化读】:

  * excel_read      —— 结构化读表: 返回 headers/data 二维、可选公式、数字格式、多 sheet 概要，
                        read_only 防大文件卡死，max_rows 截断防上下文爆掉。
  * pdf_read_pages  —— 分页读 PDF: 只读你点名的页 (支持 '3' / '1-5' / '1,3,7-9')，逐页截断，
                        试给大纲 (outline)。解决「50 页 PDF 整读爆上下文」。

依赖纪律: openpyxl / pdfplumber 都在核心依赖树里 (requirements_offline.txt)。若某台机器缺失，工具返回
人话安装提示而非炸服务器启动 (import 守护)。pypdf 不在依赖树 —— pdf 大纲能拿到就给、拿不到就如实说明。
"""

import os
import re
from json.encoder import encode_basestring
import threading
import time
import zipfile
import zlib

from ai_computer_control.server import mcp
from ai_computer_control.tools import office_text


# load_workbook on a huge/corrupt xlsx can take minutes (it parses the whole zip + shared-strings).
# Run it in a daemon thread with a join deadline so excel_read returns a clean error instead of
# hanging to the 120s bridge kill (which would also lose warm ACC state for every other tool).
_WB_TIMEOUT_SENTINEL = object()


def _load_workbook_bounded(path, timeout=20, **kwargs):
    """load_workbook in a daemon thread. Returns (wb, None) or (None, error_str_or_'timeout')."""
    holder = {}

    def _run():
        try:
            from openpyxl import load_workbook
            holder["wb"] = load_workbook(path, **kwargs)
        except Exception as e:  # noqa: BLE001
            holder["e"] = e
    t = threading.Thread(target=_run, daemon=True)
    t.start()
    t.join(timeout=timeout)
    if t.is_alive():
        return None, "timeout"
    if "e" in holder:
        return None, f"{type(holder['e']).__name__}: {holder['e']}"
    return holder.get("wb"), None



_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
_OOXML_EXTS = (".docx", ".docm", ".xlsx", ".xlsm", ".xltx", ".xltm", ".pptx", ".pptm")


def ole_password_hint(path: str) -> str | None:
    """OOXML 扩展名却是 OLE 复合文档头(D0 CF 11 E0): 设了「打开密码」的 Office 文件就是这种封装
    (旧版 .xls/.doc/.ppt 改扩展名也是)。给人话,而不是「File is not a zip file」。"""
    if not str(path).lower().endswith(_OOXML_EXTS):
        return None
    try:
        with open(path, "rb") as f:
            head = f.read(8)
    except Exception:
        return None
    if head == _OLE_MAGIC:
        return ("文件是 OLE 复合文档而非 OOXML 压缩包:多半设置了【打开密码】(加密的 Office 文件会变成这种封装),"
                "也可能是旧版 .xls/.doc/.ppt 直接改了扩展名。请让用户解除密码保护,或另存为未加密的新版格式后重试。")
    return None


def busy_hint(path: str) -> str | None:
    """文件被别的程序占着时,各个库报的是「不是有效的文件」或一串英文。先自己开一下,说清楚。"""
    if os.path.isdir(path):
        return None
    try:
        with open(path, "rb") as f:
            f.read(1)
    except PermissionError:
        return "文件现在打不开: 正被别的程序占用,或没有权限读。请关掉正在用它的程序(Word / Excel / PowerPoint)再试,或另存一份副本。"
    except Exception:
        return None
    return None


def _exc_chain_names(e: BaseException) -> list[str]:
    names, seen, cur = [], set(), e
    while cur is not None and id(cur) not in seen:
        seen.add(id(cur))
        names.append(type(cur).__name__)
        for a in getattr(cur, "args", ()):
            if isinstance(a, BaseException):
                names.append(type(a).__name__)
        cur = cur.__cause__ or cur.__context__
    return names


def describe_read_error(e: BaseException, path: str = "") -> str:
    """把读文档时的异常翻成人话(非空!)。加密 PDF / 加密 Office / 损坏或改名的文件都给明确原因;
    空消息异常回落到类型名 —— 空 error 会被 server 归一化成 ok:true(F9)。"""
    busy = busy_hint(path) if path else None
    if busy:
        return busy
    names = _exc_chain_names(e)
    msg = str(e).strip()
    low = msg.lower()
    if any(n in ("PDFPasswordIncorrect", "PDFEncryptionError") for n in names) or ("password" in low and "pdf" in low):
        return "PDF 已加密(password-protected),需要密码才能读取。请让用户先解除密码保护,或另存为未加密的副本。"
    hint = ole_password_hint(path) if path else None
    if hint:
        return hint
    ext = os.path.splitext(str(path))[1].lower()
    if any(n in ("BadZipFile", "PackageNotFoundError") for n in names) or "not a zip file" in low:
        return f"不是有效的 {ext or 'Office'} 文件(已损坏,或是改了扩展名的其他格式如旧版 .doc/.xls)。"
    if not msg:
        return type(e).__name__
    return f"{type(e).__name__}: {msg}"


# =============================================================================================
# T1 excel_read —— 结构化读表
# =============================================================================================
def _col_letter(idx: int) -> str:
    """1-based 列号 → Excel 列字母 (1→A, 27→AA)。"""
    s = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        s = chr(65 + rem) + s
    return s


def _parse_a1_range(rng: str):
    """把 'B2:D10' 拆成 (min_row, min_col, max_row, max_col)，1-based。坏 range 抛 ValueError (人话)。"""
    from openpyxl.utils import range_boundaries  # (min_col, min_row, max_col, max_row)

    try:
        min_col, min_row, max_col, max_row = range_boundaries(str(rng).strip())
    except Exception:
        raise ValueError(
            f"看不懂的单元格区域 range={rng!r} —— 请用 A1 记法，例如 'A1:D20' 或单格 'B2'。"
        )
    if None in (min_col, min_row, max_col, max_row):
        raise ValueError(
            f"不完整的单元格区域 range={rng!r} —— 需要形如 'A1:D20' 的闭区间 (不支持整列 'A:A')。"
        )
    return min_row, min_col, max_row, max_col


def chart_sheets(wb) -> list[str]:
    """图表页: 只有一张图,没有单元格。"""
    return [n for n in wb.sheetnames if not hasattr(wb[n], "iter_rows")]


_MARKED = (b"vertAlign", b"strike")   # 一格里有几种写法时才需要另读: 上标、下标、划掉


def mark_raised_digits(wb, path: str) -> None:
    """格子里一部分字是上标时(10 的 6 次方),openpyxl 把两段连成 106。共享文字表里这样的几条按 10^6 重写。
    直接写在格子里的文字(inlineStr)不经过这张表,由 sheet_facts 找出来。"""
    strings = next((s for s in (getattr(w, "_shared_strings", None) for w in wb.worksheets) if s), None)
    if not strings:
        return
    import xml.etree.ElementTree as ET
    try:
        with zipfile.ZipFile(path) as z:
            name = next((n for n in z.namelist() if n.lower() == "xl/sharedstrings.xml"), None)
            raw = z.read(name) if name and z.getinfo(name).file_size <= 64 * 1024 * 1024 else b""
        if not any(word in raw for word in _MARKED) or b"<!DOCTYPE" in raw:
            return
        items = [n for n in ET.fromstring(raw) if office_text.local_name(n.tag) == "si"]
        for i, item in enumerate(items[:len(strings)]):
            if any(office_text.local_name(n.tag) in ("vertAlign", "strike") for n in item.iter()):
                strings[i] = office_text.plain_paragraph(item)
    except Exception:  # noqa: BLE001 — 读不出来就照 openpyxl 给的
        return


LAST_ROW = 1048576   # Excel 一张表最多这么多行
# 下面直接在 XML 的字节里找。同一件事有几种合法的写法: 前缀、单双引号、等号两边的空格、CDATA。
# 还有更少见的(注释、标签写在 CDATA 里、UTF-16 …)认不准,_is_odd 认出来就不数了,交给 openpyxl 从头读到尾 —— 宁可慢,不能少。
_P = rb"(?:[^\s<>/:]+:)?"


def _attr(name: bytes, value: bytes):
    return re.compile(rb"\s" + name + rb"\s*=\s*[\"']\s*" + value + rb"\s*[\"']")


_ROW_RX = re.compile(rb"<" + _P + rb"row\b([^>]*)>")
_ROW_END_RX = re.compile(rb"</" + _P + rb"$")
_COL_RX = re.compile(rb"<" + _P + rb"col\b([^>]*)>")
_CELL_RX = re.compile(rb"<" + _P + rb"c\b([^>]*)>")
_END_RX = re.compile(rb"</" + _P + rb"sheetData\s*>|<" + _P + rb"sheetData\s*/>")
_HIDDEN_RX, _REF_RX, _TEXT_RX = _attr(b"hidden", rb"(?:1|true)"), _attr(b"r", rb"([A-Za-z]+)(\d+)"), _attr(b"t", rb"str")
_NUMBER_RX, _MIN_RX, _MAX_RX = (_attr(name, rb"(\d+)") for name in (b"r", b"min", b"max"))
# 格子里有东西: 有值、有字,或者有公式(结果没存也算)。只有样式的格子不算。
_FILLED_RX = re.compile(rb"<" + _P + rb"(?:(?:v|t)(?:\s[^>]*)?(?<!/)>(?:[^<]|<!\[CDATA\[)|f\b)")
# 公式格里没有结果: <c><f>…</f></c>,或者只有一个空的 <v/>。
_UNSAVED_RX = re.compile(rb"<%bc\b([^>]*)>\s*<%bf\b(?:[^>]*/>|[^>]*>[^<]*(?:<!\[CDATA\[[^<]*)*</%bf\s*>)\s*"
                         rb"(<%bv\s*/>\s*|<%bv\s*>\s*</%bv\s*>\s*)?</%bc\s*>" % ((_P,) * 7))
_INLINE_RX = re.compile(rb"<(?:([^\s<>/:]+):)?c\b([^>]*)>\s*(<" + _P + rb"is\b[^>]*>.*?</" + _P + rb"is\s*>)", re.S)
_ODD_RX = re.compile(rb"<!(?!\[CDATA\[[^<]*\]\]>)|<\?(?!xml\s)")
_FACTS_TIME_S = 8.0
_FACTS_CHUNK = 1 << 20


def _xml_int(attrs: bytes, rx) -> int:
    m = rx.search(attrs)
    return int(m[1]) if m else 0


class _Odd(Exception):
    """合法、但在字节里认不准的写法。"""


def _check(block: bytes) -> None:
    if b"\0" in block or (b"<!" in block or b"<?" in block) and _ODD_RX.search(block):
        raise _Odd


def _check_tag(attrs: bytes, ref) -> None:
    """坐标写得认不出来,或者属性值里有 > (这时标签还没有完)。"""
    if attrs.count(b'"') % 2 or attrs.count(b"'") % 2 or b"&" in attrs or re.search(rb"\sr\s*=", attrs) and not ref.search(attrs):
        raise _Odd


def _rows_end(block: bytes) -> int:
    """最后一个写完了的行到哪里为止;一个都没有是 0。"""
    at = len(block)
    while (at := block.rfind(b"row>", 0, at)) >= 0:
        if _ROW_END_RX.search(block, max(0, at - 200), at):
            return at + 4
    return 0


def _inline_text(prefix: bytes | None, xml: bytes) -> str:
    import xml.etree.ElementTree as ET
    names = b' xmlns:%b="x"' % prefix if prefix else b""
    try:
        return office_text.plain_paragraph(ET.fromstring(b"<x" + names + b">" + xml + b"</x>")[0])
    except SyntaxError as e:   # 不是 UTF-8,或用了在外面声明的前缀
        raise _Odd from e


def sheet_facts(ws, last: int, first: int = 1, cols: tuple = (1, 1 << 14)) -> dict:
    """openpyxl 的只读方式不说的几件事,直接从这张表的 XML 里数:
    · last_row / last_col: 有东西的最后一行(声明的大小会骗人,只有行高或样式的行不算)和最靠右的一列;
    · hidden_rows / hidden_columns;  · first..last 行里没有存结果的公式格、写着上标或划掉的字的格子(raised)。
    边解压边看,不把整张表放进内存。stopped: 没数完的原因 —— "time" 到了时限,"broken" 文件在半路断了,
    "odd" 写法认不准;这时 last_row 只是数到的地方。"""
    from openpyxl.utils import column_index_from_string

    out = {"last_row": 0, "last_col": 0, "hidden_rows": None, "hidden_columns": [], "unsaved_formulas": None, "raised": {}, "stopped": "broken"}
    hidden, hidden_cols, widest, unsaved, count, number = [], [], set(), [], 0, 0
    col_of = lambda ref: column_index_from_string(ref.decode())

    def width_of(block, at, end):   # 慢办法: 一格一格数,没写坐标的排在前一格后面
        col = most = 0
        for attrs in _CELL_RX.findall(block, at, end):
            _check_tag(attrs, _REF_RX)
            ref = _REF_RX.search(attrs)
            col = col_of(ref[1]) if ref else col + 1
            most = max(most, col)
        return most
    inside = lambda ref: first <= int(ref[2]) <= last and cols[0] <= col_of(ref[1]) <= cols[1]
    t0 = time.monotonic()
    try:
        with ws._get_source() as src:
            rest = b""
            while True:
                chunk = src.read(_FACTS_CHUNK)
                block = rest + chunk
                ended = _END_RX.search(block)
                cut = ended.end() if ended else _rows_end(block)   # 只看完整的行,剩下的留给下一块
                if b"\0" in chunk:
                    raise _Odd
                late = time.monotonic() - t0 > _FACTS_TIME_S
                if chunk and not cut and not late:
                    rest = block
                    continue
                block, rest = block[:cut], block[cut:]
                _check(block)
                wanted = number < last
                for attrs in _COL_RX.findall(block) if not number else ():   # 列的说明写在所有行前面
                    if _HIDDEN_RX.search(attrs):
                        hidden_cols.append((_xml_int(attrs, _MIN_RX), _xml_int(attrs, _MAX_RX)))
                rows = []                  # (第几行, 开头, 格子从哪里起)
                for m in _ROW_RX.finditer(block):
                    _check_tag(m[1], _NUMBER_RX)
                    before, number = number, _xml_int(m[1], _NUMBER_RX) or number + 1
                    if number <= before:   # 行号倒着走
                        raise _Odd
                    rows.append((number, m.start(), m.end()))
                    if b"hidden" in m[1] and _HIDDEN_RX.search(m[1]):
                        hidden.append(number)
                end, found = len(block), False
                for n, start, at in reversed(rows):
                    if not found and _FILLED_RX.search(block, at, end):
                        out["last_row"], found = n, True
                    if found:
                        ref = _REF_RX.match(block, max(block.rfind(b' r="', at, end), block.rfind(b" r='", at, end), 0))
                        if ref and ref.start() >= at and _CELL_RX.match(block, block.rfind(b"<", at, ref.start())) and not _CELL_RX.search(block, ref.end(), end):
                            widest.add(ref[1])
                        else:
                            out["last_col"] = max(out["last_col"], width_of(block, at, end))
                    end = start
                for m in _UNSAVED_RX.finditer(block) if wanted else ():
                    ref = _REF_RX.search(m[1])
                    if not ref:            # 没写坐标: 说不出是哪一格
                        raise _Odd
                    if not (m[2] and _TEXT_RX.search(m[1])) and inside(ref):   # t="str": 结果就是一段空文字,存了
                        count += 1
                        if len(unsaved) < 10:
                            unsaved.append((ref[1] + ref[2]).decode())
                for m in _INLINE_RX.finditer(block) if wanted and any(word in block for word in _MARKED) else ():
                    ref = _REF_RX.search(m[2])
                    if not ref and any(word in m[3] for word in _MARKED):
                        raise _Odd
                    if ref and inside(ref) and any(word in m[3] for word in _MARKED):
                        out["raised"][int(ref[2]), col_of(ref[1])] = _inline_text(m[1], m[3])
                if ended:
                    out["stopped"] = None
                if ended or not chunk:
                    break
                if late:
                    out["stopped"] = "time"
                    break
    except _Odd:
        out["stopped"] = "odd"
        ws.reset_dimensions()
        try:                       # 有多少列要从头读到尾才知道;有多少行由读的那一遍自己走到头
            for n, row in enumerate(ws.iter_rows(values_only=True), 1):
                out["last_col"] = max(out["last_col"], len(row))
                out["last_row"] = n if any(v is not None for v in row) else out["last_row"]
                if time.monotonic() - t0 > _FACTS_TIME_S:
                    break
        except Exception:  # noqa: BLE001 — 写法少见,又在半路断了
            out["stopped"] = "broken"
    except Exception:  # noqa: BLE001 — 数不出来不影响读表: 当作半路断了
        out["stopped"] = "broken"
    out["last_col"] = max([out["last_col"], *map(col_of, widest)])
    if not out["stopped"]:   # 数据之外的隐藏行列(常见: 用不到的全藏起来)不必说
        hidden = [n for n in hidden if n <= out["last_row"]]
        hidden_cols = [(a, b) for a, b in hidden_cols if a <= out["last_col"]]
    out["hidden_columns"] = [_col_letter(a) if a == b else f"{_col_letter(a)}:{_col_letter(b)}" for a, b in hidden_cols]
    if hidden:
        spans = _compress_pages(hidden).split(",")
        out["hidden_rows"] = {"count": len(hidden), "rows": ",".join(spans[:20] + ["…"] * (len(spans) > 20))}
    if count:
        out["unsaved_formulas"] = {"count": count, "cells": unsaved}
    return out


def _until_torn(rows, facts: dict):
    """文件在半路断了的表: 断之前的行照给(note 里说断在哪),不整张报错。别的表出错照常报。"""
    try:
        yield from rows
    except Exception:  # noqa: BLE001 — 各种 XML / 解压错误
        if facts["stopped"] != "broken":
            raise


def first_rows(ws, facts: dict, cap: int) -> tuple[list[list], bool]:
    """从第一行起最多 cap 行的值,到有东西的最后一行为止;第二个值: 后面还有没有。"""
    ws.reset_dimensions()   # 声明的大小不可信
    end = LAST_ROW if facts["stopped"] else facts["last_row"]
    rows = [list(row) for row in _until_torn(ws.iter_rows(max_row=min(end, cap + 1), values_only=True), facts)] if end else []
    for (row, col), text in facts["raised"].items():
        if row <= len(rows) and col <= len(rows[row - 1]):
            rows[row - 1][col - 1] = text
    more = len(rows) > cap
    rows = rows[:cap]
    while not more and rows and not any(v is not None for v in rows[-1]):
        rows.pop()
    return rows, more


def sheet_note(facts: dict, charts: list[str]) -> str:
    """{表名: sheet_facts} + 图表页 -> 一两句话。"""
    said = []
    if charts:
        said.append("、".join(f"「{n}」" for n in charts[:10]) + "是图表页,没有单元格,没有读。")
    if any(f["hidden_rows"] or f["hidden_columns"] for f in facts.values()):
        said.append("隐藏的行列也在内容里,见 hidden_rows / hidden_columns。")
    bare = {n: f["unsaved_formulas"] for n, f in facts.items() if f["unsaved_formulas"]}
    if bare:
        cells = ", ".join(c if len(facts) == 1 else f"{n}!{c}" for n, u in bare.items() for c in u["cells"][:3])
        said.append(f"有 {sum(u['count'] for u in bare.values())} 个公式格在文件里没有存结果({cells} …),这里给的是空,不是 0:"
                    "用 excel_read 的 include_formulas=true 看公式,或请用户在 Excel 里打开存一次。")
    big = [n for n, f in facts.items() if f["stopped"] in ("time", "odd")]
    if big:
        said.append("、".join(f"「{n}」" for n in big[:10]) + "没有数完(太大,或写法少见): 总行数不知道,后面的行可能更宽,隐藏的行、没存结果的公式和格子里的上标可能还有。")
    said += [f"「{n}」在文件里第 {f['last_row']} 行之后就断了(文件坏了),后面原来还有没有行不知道。" for n, f in list(facts.items())[:20] if f["stopped"] == "broken"]
    return " ".join(said)


# Reserve space for metadata. Count escaped UTF-8 to leave extra room for CJK text.
_PAGE_CELLS = 8000
_PAGE_CHARS = 48000


def _cell_chunk(text: str) -> str:
    """Keep 2,000 of the workbench's 24,000 UTF-16 units for metadata on dense pages."""
    remaining = min(22000, _PAGE_CHARS - 8)
    for i, ch in enumerate(text):
        remaining -= len(encode_basestring(ch)) - 2 + (ord(ch) > 0xffff)
        if remaining < 0:
            return text[:i]
    return text


@mcp.tool()
def excel_read(
    path: str,
    sheet: str | None = None,
    range: str | None = None,
    include_formulas: bool = False,
    max_rows: int = 200,
    cell_offset: int = 0,
    resume_range: str | None = None,
) -> dict:
    """结构化读取 Excel (.xlsx):二维 data + 表头 + 可选公式/数字格式。

    比 read_document 的粗读(整篇拍平成文本)更适合表格。多 sheet 时缺省返回「各 sheet 概要 + active sheet 的
    数据」,再用 sheet= 精读某张。

    Args:
        path: .xlsx 文件路径。
        sheet: 工作表名;缺省读活动表,并在 sheets 里给出全部表的概要。
        range: A1 记法区域 ('A1:D50' / 单格 'B2');缺省从 A1 读到数据末尾 (受 max_rows 限)。
        include_formulas: True 时额外回读公式 (如 {'D2':'=SUM(B2:C2)'}),稍慢;缺省只给算好的值。
        max_rows: 默认最多 200 行。过宽或过长也会分页，按 truncated 里的 next_columns（同一行余下的列）和 next_range（后面的行）续读。
        cell_offset: 单格文本的起始字符位置，从 0 开始。按 truncated.next_cell 续读同一格（带 sheet、resume_range），拼接 headers[0]。

    Returns:
        dict with ok, path, sheet (实际读的表), sheets [{name, rows, cols}], headers (读入的第一行,data 不含它),
        data [[...]] (字符串/数字/None), truncated {rows_returned, rows_total, note} | None,
        formulas {'A1':'=...'} | None (仅真有公式的格), number_formats {'B':'¥#,##0.00'} | None (非通用格式的列),
        range (实际读取的 A1 区域)。缺 openpyxl / 文件不存在 / 坏 range / 坏 sheet 名 -> {'error': 人话说明}。
        有才给: hidden_rows {count, rows:'4-6'} / hidden_columns (隐藏的也在 data 里), unsaved_formulas {count, cells}
        (文件里没存结果的公式格, data 里是 None, 不是 0), not_read (图表 / 批注等没读的), note; sheets 里 hidden / chart 标记。
    """
    if not str(path).lower().endswith((".xlsx", ".xlsm", ".xltx", ".xltm")):
        return {"error": f"excel_read 只读 .xlsx 系列，收到 {path!r}。CSV/老 .xls 不支持。"}
    if not os.path.exists(path):
        return {"error": f"文件不存在: {path}"}

    try:
        from openpyxl import load_workbook
    except Exception:
        return {"error": "结构化读表需要 openpyxl。离线包已含，可运行 installer 重装；或 pip install openpyxl"}

    try:
        mr = max(1, int(max_rows))
    except Exception:
        mr = 200

    ole = busy_hint(path) or ole_password_hint(path)
    if ole:
        return {"error": ole}

    try:
        # read_only=True: 流式读，防大文件把内存/时间吃爆 (用户明确要求)。data_only=True: 取算好的值。
        wb, wb_err = _load_workbook_bounded(path, timeout=20, read_only=True, data_only=True)
        if wb_err == "timeout":
            return {"error": "打开工作簿超时 (>20s) -- 文件可能过大或损坏；可用 pdf_read_pages 风格按区读取，或减小范围"}
        if wb is None:
            return {"error": f"打不开工作簿 (可能损坏或非 xlsx): {wb_err}"}
    except Exception as e:
        return {"error": f"打不开工作簿 (可能损坏或非 xlsx): {describe_read_error(e, path)}"}

    try:
        # 全表概要 (维度) —— 多 sheet 时让 AI 一眼看清有哪些表、各多大。
        # 没写 <dimension> 的工作表(部分生成器)read_only 下 max_row/max_column 是 None: 报 None(未知),
        # 不要报 0 —— 0 会让模型以为是空表。
        mark_raised_digits(wb, path)
        charts = chart_sheets(wb)
        sheets_summary = []
        for nm in wb.sheetnames:
            w = wb[nm]
            size = (w.max_row, w.max_column) if nm not in charts else (0, 0)
            sheets_summary.append({
                "name": nm,
                "rows": int(size[0]) if size[0] else (0 if nm in charts else None),
                "cols": int(size[1]) if size[1] else (0 if nm in charts else None),
                **({"chart": True} if nm in charts else {}),
                **({"hidden": True} if w.sheet_state != "visible" else {}),
            })

        # 选表: 显式 sheet= 优先，否则活动表。
        if sheet is not None:
            if sheet not in wb.sheetnames:
                return {"error": f"没有名为 {sheet!r} 的工作表。可选: {wb.sheetnames}"}
            if sheet in charts:
                return {"error": f"{sheet!r} 是图表页,只有一张图,没有单元格。可读的: {[n for n in wb.sheetnames if n not in charts]}"}
            ws = wb[sheet]
            active_name = sheet
        else:
            ws = wb.active
            if ws is None or ws.title in charts:   # 活动页是图表: 读第一张看得见的表
                ws = next((w for w in wb.worksheets if w.sheet_state == "visible"), None) or next(iter(wb.worksheets), None)
            if ws is None:
                return {"error": "这个工作簿里只有图表页,没有带单元格的工作表。"}
            active_name = ws.title

        declared_cols = min(int(ws.max_column or 0), 1 << 14)
        # 区域: 显式 range= 优先，否则整表 (A1 起)。
        if range is not None:
            try:
                min_row, min_col, max_row, max_col = _parse_a1_range(range)
            except ValueError as ve:
                return {"error": str(ve)}
            if not (1 <= min_col <= max_col <= 16384 and 1 <= min_row <= max_row and min_row <= LAST_ROW):
                return {"error": "区域无效，请按左上到右下填写。 Use a range from top left to bottom right."}
            max_row = min(max_row, LAST_ROW)
            facts = sheet_facts(ws, min(max_row, min_row + mr - 1), min_row, (min_col, max_col))
        else:
            # 声明的维度不可信(缺失、比真正的数据小、比真正的数据大得多): 不按它读,到有东西的最后一行为止。
            min_row, min_col, max_row, max_col = 1, 1, LAST_ROW, None
            facts = sheet_facts(ws, mr)
        if cell_offset and (cell_offset < 0 or min_row != max_row or min_col != max_col):
            return {"error": "cell_offset 需非负并指定单格。 Use a nonnegative offset and a single cell."}
        ws.reset_dimensions()
        if not facts["stopped"]:
            max_row = min(max_row, facts["last_row"])

        # 读值: 一遍 read_only 迭代同时取 值 + 数字格式(read_only 的 ReadOnlyCell 自带 number_format,
        # 不必再整本非只读重开 —— 那一遍在 5 万行表上就是 3 秒)。多看一行,才知道后面还有没有。
        row_cap = min(mr, _PAGE_CELLS)
        right = max_col or max(facts["last_col"], declared_cols if facts["stopped"] else 0, min_col)
        if max_col is not None:
            max_col = min(max_col, min_col + _PAGE_CELLS - 1)
        extra = 0
        split_col = None
        next_cell = None
        it = ws.iter_rows(min_row=min_row, max_row=min(max_row, min_row + mr), min_col=min_col,
                          max_col=max_col, values_only=False) if max_row >= min_row else ()

        data = []
        col_formats: dict[int, str] = {}   # 绝对列号 -> 首个非 General 格式(跳过表头行)
        more = False
        width = 0
        for ridx, row in enumerate(_until_torn(it, facts)):
            # A missing row may be an empty tuple. It still takes width cells after padding.
            minimum = width * (ridx + 1)
            if ridx >= row_cap or minimum > _PAGE_CELLS or minimum * 6 + extra + 2 > _PAGE_CHARS:
                more = True
                break
            vals = []
            row_extra = 2  # brackets
            formats = {}
            for cidx, cell in enumerate(row):
                col = min_col + cidx
                before_cell = row_extra
                v = facts["raised"].get((min_row + ridx, col), cell.value)
                if cell_offset:
                    if not isinstance(v, str) or cell_offset >= len(v):
                        return {"error": "cell_offset 超出文本范围。 Offset outside cell text."}
                    v = v[cell_offset:]
                nf = cell.number_format if ridx or row_cap == 1 else None
                if nf and nf != "General" and col not in col_formats:
                    formats[col] = nf
                    row_extra += len(encode_basestring(nf).encode("utf-8")) + 10
                if isinstance(v, str):
                    row_extra += max(0, len(encode_basestring(v).encode("utf-8")) - 4)
                elif v is not None:
                    row_extra += max(0, len(str(v)) - 2)
                cells = max(width, cidx + 1) * (ridx + 1)
                if not ridx and not cidx and isinstance(v, str) and 6 + row_extra > _PAGE_CHARS:
                    # UTF-8 overcounts CJK. Give this cell the whole page before splitting it.
                    part = _cell_chunk(v)
                    if len(part) < len(v):
                        next_cell = {"sheet": active_name, "range": f"{_col_letter(col)}{min_row}", "cell_offset": cell_offset + len(part)}
                        if resume_range:
                            next_cell["resume_range"] = resume_range
                        if include_formulas:
                            next_cell["include_formulas"] = True
                    v, row_extra = part, _PAGE_CHARS - 6
                elif cells > _PAGE_CELLS or cells * 6 + extra + row_extra > _PAGE_CHARS:
                    if ridx:
                        more = True  # retry this whole row on the next page
                    else:
                        if not vals:
                            return {"error": f"{active_name}!{_col_letter(col)}{min_row} 内容过长，请在 Excel 中查看。 Cell too long. Open it in Excel."}
                        split_col = col
                        right = max(right, min_col + len(row) - 1)
                        row_extra = before_cell
                        formats.pop(col, None)
                    break
                vals.append(v)
            if more:
                break
            if not ridx and max_col is not None and max_col < right and split_col is None:
                split_col = max_col + 1
            col_formats.update(formats)
            extra += row_extra
            width = max(width, len(vals))
            data.append(vals)
            if split_col:
                more = max_row > min_row
                break
        while facts["stopped"] and not more and data and not any(v is not None for v in data[-1]):
            data.pop()             # 没数完时不知道哪一行是头: 末尾的空行不算
        # A later row's width belongs to the continuation, never to this page.
        max_col = min_col + max(width, 1) - 1
        right = max(right, max_col)
        if next_cell and "resume_range" not in next_cell and (right > min_col or max_row > min_row):
            next_cell["resume_range"] = f"{_col_letter(min_col)}{min_row}:{_col_letter(right)}{max_row}"
        for r_ in data:            # 各行长短不一: 补齐成矩形
            if len(r_) < width:
                r_.extend([None] * (width - len(r_)))
        n_read = len(data)
        hard_max_row = min_row + max(n_read, 1) - 1
        rows_total = n_read if not more else max_row - min_row + 1 if not facts["stopped"] else None
        mine = next(s for s in sheets_summary if s["name"] == active_name)
        if mine["rows"] and (not facts["stopped"] or facts["last_row"] > mine["rows"]):   # 声明得不对: 概要也改成真的
            mine["rows"], mine["cols"] = facts["last_row"], facts["last_col"]

        headers = [("" if v is None else v) for v in data[0]] if data else []
        body = data[1:] if len(data) > 1 else []
        number_formats = {_col_letter(c): f for c, f in sorted(col_formats.items())}

        later = None   # what the request that carried the long cell still covers, named again once that cell is complete
        if resume_range and cell_offset and not next_cell:
            try:
                r1, c1, r2, c2 = _parse_a1_range(resume_range)
            except ValueError:
                r1, c1 = 0, 0
            if (r1, c1) == (min_row, min_col) and (r2 > r1 or c2 > c1):
                later = (f"{_col_letter(c1 + 1)}{r1}:{_col_letter(c2)}{r1}" if c1 < c2 else "",
                         f"{_col_letter(c1)}{r1 + 1}:{_col_letter(c2)}{r2}" if r2 > r1 else "")

        truncated = None
        if more or split_col or next_cell or later:
            next_row = min_row + n_read
            truncated = {"rows_returned": n_read, "rows_total": rows_total,
                         "next_start_row": next_row if more or later and later[1] else min_row}
            if more:
                truncated["next_range"] = f"{_col_letter(min_col)}{next_row}:{_col_letter(right)}{max_row}"
            if split_col:
                truncated["next_columns"] = f"{_col_letter(split_col)}{min_row}:{_col_letter(right)}{min_row}"
            if later:
                if later[0]:
                    truncated["next_columns"] = later[0]
                if later[1]:
                    truncated["next_range"] = later[1]
            if next_cell:
                truncated["next_cell"] = next_cell
            follow = " 和 ".join(key for key in ("next_cell", "next_columns", "next_range") if key in truncated)
            truncated["note"] = f"{active_name}!{_col_letter(max_col)}{hard_max_row} 已到本次读取上限，请按 {follow} 续读。 Read the remaining ranges."
            if (split_col or n_read < mr) and facts["unsaved_formulas"]:
                facts["unsaved_formulas"] = sheet_facts(ws, hard_max_row, min_row, (min_col, max_col))["unsaved_formulas"]

        out = {
            "ok": True,
            "path": os.path.abspath(path),
            "sheet": active_name,
            "sheets": sheets_summary,
            "headers": headers,
            "range": f"{_col_letter(min_col)}{min_row}:{_col_letter(max_col)}{hard_max_row}",
            "truncated": truncated,
            "number_formats": number_formats or None,
            "formulas": None,
        }

        for key in ("hidden_rows", "hidden_columns", "unsaved_formulas"):
            if facts[key]:
                out[key] = facts[key]
        unread, broken = office_text.unread_parts(path)
        if unread:
            out["not_read"] = unread
        note = " ".join(filter(None, [sheet_note({active_name: facts}, charts),
                                      office_text.unread_note([w for w in unread if w != "charts" or not charts], broken)]))
        if note:
            out["note"] = note

        # include_formulas: 单独开一次 data_only=False (values 变成公式串)，只挑真有公式的格。
        if include_formulas:
            formulas, warning = _read_formulas(path, active_name, min_row, min_col, hard_max_row, max_col,
                                               _PAGE_CHARS - extra - width * n_read * 6)
            out["formulas"] = formulas
            if warning:
                out["warning"] = warning
        out["data"] = body   # 数据放最后: 宿主切长结果时切不掉前面的提醒
        return out
    except Exception as e:
        return {"error": f"读表失败: {describe_read_error(e, path)}"}
    finally:
        wb.close()


def _read_formulas(path, sheet_name, min_row, min_col, max_row, max_col, budget):
    """Only actual formula cells count. A data table has metadata but no expression text."""
    out, warning, wb = {}, None, None
    first = f"{_col_letter(min_col)}{min_row}"
    failed = f"{sheet_name}!{first} 起的公式未能读取，请缩小范围。 Could not read formulas. Try a smaller range."
    try:
        wb, _ = _load_workbook_bounded(path, timeout=20, read_only=True, data_only=False)
        if wb is None:
            return None, failed
        ws = wb[sheet_name]
        ws.reset_dimensions()
        for row in ws.iter_rows(min_row=min_row, max_row=max_row, min_col=min_col, max_col=max_col):
            for cell in row:
                if cell.data_type != "f":
                    continue
                value = cell.value
                formula = value if isinstance(value, str) else getattr(value, "text", None)
                if not formula:
                    warning = warning or f"{sheet_name}!{cell.coordinate} 没有可读表达式。 Check this formula in Excel."
                    continue
                budget -= len(encode_basestring(formula).encode("utf-8")) + len(cell.coordinate) + 6
                if budget < 0:
                    return out, f"{sheet_name}!{cell.coordinate} 起的公式超出本次上限，请缩小范围。 Read formulas from this cell in a smaller range."
                out[cell.coordinate] = formula
        return out, warning
    except Exception:
        return None, failed
    finally:
        if wb is not None:
            wb.close()


# =============================================================================================
# T2 pdf_read_pages —— 分页读 PDF
# =============================================================================================
def _parse_pages(spec: str, total: int) -> list[int]:
    """'3' / '1-5' / '1,3,7-9' → 有序去重的 1-based 页号列表。越界/坏格式抛 ValueError (人话)。"""
    spec = str(spec).strip()
    if not spec:
        raise ValueError("pages 不能为空 —— 例如 '3' / '1-5' / '1,3,7-9'。")
    pages: list[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            lo_s, _, hi_s = part.partition("-")
            try:
                lo, hi = int(lo_s), int(hi_s)
            except ValueError:
                raise ValueError(f"看不懂的页码段 {part!r} —— 例如 '1-5'。")
            if lo > hi:
                lo, hi = hi, lo
            # bounds-check BEFORE expanding: '1-999999999' must not build a multi-GB list
            bad_bounds = [b for b in (lo, hi) if b < 1 or b > total]
            if bad_bounds:
                raise ValueError(
                    f"页码越界: {sorted(set(bad_bounds))} —— 本 PDF 共 {total} 页 (有效页码 1..{total})。"
                )
            pages.extend(range(lo, hi + 1))
        else:
            try:
                pages.append(int(part))
            except ValueError:
                raise ValueError(f"看不懂的页码 {part!r} —— 例如 '3'。")
    if not pages:
        raise ValueError(f"pages={spec!r} 没解析出任何页码。")
    bad = sorted({p for p in pages if p < 1 or p > total})
    if bad:
        raise ValueError(
            f"页码越界: {bad} —— 本 PDF 共 {total} 页 (有效页码 1..{total})。"
        )
    # 去重保序。
    seen, ordered = set(), []
    for p in pages:
        if p not in seen:
            seen.add(p)
            ordered.append(p)
    return ordered


def _pdf_outline(path: str) -> list[dict]:
    """尽力取 PDF 大纲/书签 [{title, page}]。pdfplumber 拿不到大纲，试 pypdf；pypdf 不在依赖树则返回 []。"""
    try:
        import pypdf  # 不在依赖树 —— 装了就用，没装就静默回 []。
    except Exception:
        return []
    try:
        reader = pypdf.PdfReader(path)
        out = []

        def _walk(items):
            for it in items:
                if isinstance(it, list):
                    _walk(it)
                    continue
                try:
                    title = str(getattr(it, "title", "") or "")
                    pageno = reader.get_destination_page_number(it) + 1  # 0-based → 1-based
                    out.append({"title": title, "page": int(pageno)})
                except Exception:
                    continue

        _walk(reader.outline or [])
        return out
    except Exception:
        return []


def _compress_pages(pages: list[int]) -> str:
    """[17,18,19,25] -> '17-19,25' (续读用的 pages 规格)。"""
    out, i = [], 0
    while i < len(pages):
        j = i
        while j + 1 < len(pages) and pages[j + 1] == pages[j] + 1:
            j += 1
        out.append(str(pages[i]) if i == j else f"{pages[i]}-{pages[j]}")
        i = j + 1
    return ",".join(out)


_PDF_TIME_BUDGET_S = 15.0


def no_text_note(pages: list[int]) -> str:
    return (f"第 {_compress_pages(pages)} 页没有文字层(多半是扫描件/图片 PDF)。"
            "可把该页导出/截图为图片后用 ocr_image 做 OCR 识别(或对屏幕上打开的 PDF 用 ocr_screen)。")


def pdf_page_layers(page) -> set[str]:
    """这一页上 extract_text 不给的字: 表单里填的、贴在页面上的文字和便签。词与工作台 native-file-read.py 相同。"""
    try:
        kinds = [(getattr(a["data"].get("Subtype"), "name", ""), a["data"].get("Contents") or a["data"].get("RC")) for a in page.annots]
    except Exception:  # noqa: BLE001 — 一条坏了整页都读不出来: 不影响正文,但要说
        return {"annotations-unreadable"}
    named = {"Widget": "form", "FileAttachment": "embedded-files"}
    return {named.get(kind, "comments") for kind, text in kinds if kind in named or text and kind not in ("Link", "Popup")}


def pdf_layers_note(layers: dict) -> str:
    """{机器词: [页]} -> 一句话。"""
    names = {"form": "表单,填在里面和勾选的内容没有读", "comments": "批注、便签或贴在页面上的文字,没有读",
             "embedded-files": "附带的文件,没有读", "annotations-unreadable": "批注或表单坏了,读不出来"}
    return " ".join(f"第 {_compress_pages(pages)} 页有{names[word]}。" for word, pages in sorted(layers.items()))


@mcp.tool()
def pdf_read_pages(path: str, pages: str = "1-5", max_chars_per_page: int = 4000,
                   max_chars: int = 30000) -> dict:
    """分页读取 PDF:只读你点名的页,避免「50 页 PDF 整读爆上下文」。

    比 read_document(整本拍平成一段文本)更精确:逐页截断、总量有预算,并尽力给出大纲,可先看目录再选页。

    Args:
        path: .pdf 文件路径。
        pages: 1-based 页码规格:'3' / '1-5' / '1,3,7-9'。默认 '1-5'。
        max_chars_per_page: 每页文本上限,默认 4000;超出截断并 truncated=True。
        max_chars: 本次调用总字符预算,默认 30000(另有约 15 秒时间预算);用尽即停,返回 next_pages / nextPage。

    Returns:
        dict with ok, path, total_pages, outline [{title, page}] (书签大纲,需 pypdf 且有书签), outline_note,
        pages [{page, text, chars, total_chars (这一页真有多长), truncated}], truncated: True (有页被切,见 cut_pages:
        调大 max_chars_per_page 再读那几页;或预算用尽、仍有请求页没读,连同 next_pages / nextPage / stopped_by),
        next_pages (如 '17-100',直接作为下次的 pages 参数), note / no_text_pages (无文字层的扫描件/图片页,建议 OCR),
        not_read (form 填好的表单 / comments 批注 / embedded-files 附件: 有但没读)。加密 PDF -> error 说明需要密码。越界页码 / 坏 pages 格式 / 缺 pdfplumber /
        文件不存在 -> {'error': 人话说明}。
    """
    if not str(path).lower().endswith(".pdf"):
        return {"error": f"pdf_read_pages 只读 .pdf，收到 {path!r}。"}
    if not os.path.exists(path):
        return {"error": f"文件不存在: {path}"}

    try:
        import pdfplumber
    except Exception:
        return {"error": "分页读 PDF 需要 pdfplumber。离线包已含，可运行 installer 重装；或 pip install pdfplumber"}

    try:
        cap = max(1, int(max_chars_per_page))
    except Exception:
        cap = 4000
    try:
        budget = max(1, int(max_chars))
    except Exception:
        budget = 30000

    try:
        import time
        t0 = time.monotonic()
        with pdfplumber.open(path) as pdf:
            total = len(pdf.pages)
            try:
                want = _parse_pages(pages, total)
            except ValueError as ve:
                return {"error": str(ve)}

            out_pages = []
            layers: dict = {}
            used = 0
            stopped_by = None
            remaining: list[int] = []
            for idx, pno in enumerate(want):
                if out_pages and used >= budget:
                    stopped_by, remaining = "max_chars", want[idx:]
                    break
                if out_pages and time.monotonic() - t0 > _PDF_TIME_BUDGET_S:
                    stopped_by, remaining = "time", want[idx:]
                    break
                page = pdf.pages[pno - 1]  # 1-based → 0-based
                text = page.extract_text() or ""
                truncated, total_chars = False, len(text)
                room = budget - used
                if out_pages and min(len(text), cap) > room:
                    # 这一页装不下剩余预算: 整页留给下一次调用(不切半页)。
                    stopped_by, remaining = "max_chars", want[idx:]
                    break
                lim = min(cap, budget)   # 首页即便超预算也只给预算内的部分(保证有进展)
                if len(text) > lim:
                    text = text[:lim]
                    truncated = True
                used += len(text)
                for word in pdf_page_layers(page):
                    layers.setdefault(word, []).append(pno)
                out_pages.append({
                    "page": pno,
                    "text": text,
                    "chars": len(text),
                    "total_chars": total_chars,
                    "truncated": truncated,
                })

        outline = _pdf_outline(path)
        outline_note = None
        if not outline:
            outline_note = "未读到大纲 (PDF 无书签，或未安装 pypdf —— 离线依赖清单含 pypdf，装好后可读大纲)。"

        out = {
            "ok": True,
            "path": os.path.abspath(path),
            "total_pages": total,
            "outline": outline,
            "outline_note": outline_note,
        }
        no_text = [p["page"] for p in out_pages if not p["text"].strip()]
        cut = [p for p in out_pages if p["truncated"]]
        said = []
        if cut:
            longest = max(p["total_chars"] for p in cut)
            out["truncated"] = True
            out["cut_pages"] = [p["page"] for p in cut]
            said.append(f"第 {_compress_pages(out['cut_pages'])} 页没有给全(最长的一页有 {longest} 字符):用 pages=\"{_compress_pages(out['cut_pages'])}\"、"
                        f"max_chars_per_page={longest}" + (f"、max_chars={longest}" if longest > budget else "") + " 再读。")
        if no_text:
            out["no_text_pages"] = no_text
            said.append(no_text_note(no_text))
        if layers:
            out["not_read"] = sorted(layers)
            said.append(pdf_layers_note(layers))
        if said:
            out["note"] = " ".join(said)
        if stopped_by:
            out["truncated"] = True
            out["stopped_by"] = stopped_by
            out["next_pages"] = _compress_pages(remaining)
            out["nextPage"] = remaining[0]
        out["pages"] = out_pages   # 正文放最后: 宿主切长结果时切不掉前面的提醒
        return out
    except Exception as e:
        msg = describe_read_error(e, path)
        return {"error": msg if msg.startswith("PDF 已加密") else f"读 PDF 失败: {msg}"}
