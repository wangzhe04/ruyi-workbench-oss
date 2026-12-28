"""把 Office 部件里的字读成人看到的样子(read_document / excel_read 共用,不含工具)。

段落的规则与工作台 ruyi-workbench/resources/native-file-read.py 的 plain_paragraph 一致,改一处要两处同改:
制表位、换行、不间断连字符在文件里是空元素,只取字会把 12、30、360 连成一个数;上标的 6 会把 10 变成 106。
那边在同一处还处理域代码、样式里的上标和划掉的字;这里由 tidy() 先把整份 Word 理一遍。
"""

import re
import zipfile


def local_name(tag) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def named(node, name):
    """属性按本名取: Word 的属性带命名空间,过渡版与 Strict 版的地址不同。"""
    return next((v for k, v in node.attrib.items() if k.rsplit("}", 1)[-1] == name), None)


# 符号字体里的字在文件里只有编码,没有字。列出的是办公文档里会改变意思的那些:正负号、乘号、度、勾选框。
_SYMBOL_FONT = dict(zip(b"\xb1\xb4\xb8\xa3\xb3\xb9\xbb\xba\xb0\xa5\xb7\xd7\x2d\x44\x57\x53\x50\x61\x62\x67\x64\x65\x6c\x6d\x70\x73\x77\xa2\xb2\xd6\xe5\xae\xac",
                        "±×÷≤≥≠≈≡°∞•⋅−ΔΩΣΠαβγδελμπσω′″√∑→←"))
_BOX_FONTS = {"wingdings": dict(zip(b"\xfe\xfd\xa8\x6f\xfc\xfb\xe0\xdf\xe8", "☑☒☐☐✓✗→←➔")),
              "wingdings 2": dict(zip(b"\x52\x53\x54\xa3\x50\x4f", "☑☒☒☐✓✗"))}
_SCRIPT = {"superscript": "^", "subscript": "_"}
_FORMULA = {"f", "sSup", "sSub", "sSubSup", "sPre", "rad", "d", "m", "eqArr", "nary", "func", "limLow", "limUpp", "groupChr"}
_BREAKS = {"tab": "\t", "ptab": "\t", "noBreakHyphen": "-", "sym": "", "br": "\n", "cr": "\n"}
GONE = ("del", "moveFrom")   # 修订按全部接受后的文字读:删去的、搬走的不算


def _symbol(node) -> str:
    """<w:sym w:font="Symbol" w:char="F0B1"/> 是 ±。不认得的给 U+FFFD:看得出这里缺一个字。"""
    code, font = named(node, "char") or "", (named(node, "font") or "").lower()
    if not re.fullmatch("[0-9a-fA-F]{2,6}", code):
        return "\ufffd"
    code = int(code, 16)
    table = _SYMBOL_FONT if font == "symbol" else _BOX_FONTS.get(font)
    if 0xF000 <= code <= 0xF0FF:
        return (table or {}).get(code - 0xF000, "\ufffd")
    if table is not None:
        return table.get(code, "\ufffd")
    return chr(code) if 32 <= code < 0xD800 or 0xE000 <= code <= 0x10FFFF else "\ufffd"


def plain_paragraph(node) -> str:
    """一段字(w:p / a:p / 共享文字的 si),照人看到的样子。
    · 文本框里的段落不混进来(见 boxes);图形的位置、域代码不是字;
    · 数字后面紧跟着上标的数字写成 10^6,下标写成 x1_3;字母后面的照旧(m2、H2O);
    · 划掉的数字和没划掉的隔一个空格: 199 99,不是 19999;
    · 分数写成 1/2。"""
    last = ["", ""]

    def take(piece, shift=""):
        if not piece:
            return ""
        if last[0].isdigit() and last[1] != shift and re.match(r"[-+\u2212]?\d|[-+\u2212]$" if shift.strip() else r"[-+\u2212]?\d", piece):
            piece = (shift or " ") + piece
        last[0], last[1] = piece[-1], shift
        return piece

    def inside(part, shift):
        return "".join(one(child, shift) for child in part)

    def wrapped(part):
        last[0] = ""
        value = inside(part, "")
        last[0] = ""
        return value if re.fullmatch(r"[\w.,]*", value) else f"({value})"

    def formula(part, name):
        parts = {local_name(child.tag): child for child in part}
        blocks = [child for child in part if not local_name(child.tag).endswith("Pr")]
        if name == "f" and "num" in parts and "den" in parts:
            return wrapped(parts["num"]) + "/" + wrapped(parts["den"])
        if name in ("sSup", "sSub", "sSubSup") and "e" in parts:
            return wrapped(parts["e"]) + "".join(mark + wrapped(parts[key]) for key, mark in (("sub", "_"), ("sup", "^")) if key in parts)
        if name == "rad":
            return (wrapped(parts["deg"]) if len(parts.get("deg", ())) else "") + "√" + wrapped(parts.get("e", ()))
        if name == "d":
            marks = {local_name(child.tag): named(child, "val") for child in parts.get("dPr", ())}
            return (marks.get("begChr", "(") or "") + (marks.get("sepChr") or "|").join(inside(child, "") for child in blocks) + (marks.get("endChr", ")") or "")
        between = {"eqArr": "\n", "m": "\n", "mr": "\t"}.get(name, " ")
        return between.join(filter(None, (formula(child, "mr") if local_name(child.tag) == "mr" else inside(child, "") for child in blocks)))

    def one(part, shift):
        name = local_name(part.tag)
        if name == "p" or not name:
            return ""
        if name == "t":
            return take(part.text, shift)
        if name in _BREAKS:
            return take(_BREAKS[name] or _symbol(part))
        if name == "symEx":
            return take(_symbol(part))
        if name.endswith("Pr") or name in ("instrText", "delText", "delInstrText", "rPh", "rt") or name in GONE:
            return ""
        if name == "AlternateContent":   # 同一段字写了两遍,第二遍给旧版 Office 看
            return next(filter(None, (inside(child, shift) for child in part)), "")
        if name == "r":
            for mark in (child for child in part if local_name(child.tag) == "rPr"):
                height = mark.get("baseline") or ""
                shift = (next((_SCRIPT.get(named(n, "val")) or "" for n in mark if local_name(n.tag) == "vertAlign"), "")
                         or ("^" if re.fullmatch(r"[1-9]\d*%?", height) else "_" if re.fullmatch(r"-\d+%?", height) else "")
                         or (" " if _struck(mark) else ""))
        if isinstance(part.tag, str) and "/math}" in part.tag and name in _FORMULA:
            before = last[0]
            value = formula(part, name)
            last[0], last[1] = value[-1:], "formula"   # 后面紧跟着数字时也要隔开: ½ 后面的 5 不是 25
            return (" " if before.isdigit() and value[:1].isdigit() else "") + value
        return inside(part, shift)

    return inside(node, "")   # 那边还读 node.text;python-docx 的段落元素把 .text 改成了整段的字,这里不能照抄


def _on(node) -> bool:
    return named(node, "val") not in ("0", "false", "off")


def _struck(rpr) -> bool:
    """划掉的: Word 和 Excel 是一个元素,PowerPoint 是一个属性。"""
    return any(local_name(n.tag) in ("strike", "dstrike") and _on(n) for n in rpr) or rpr.get("strike", "noStrike") not in ("noStrike", "0", "false")


# ---------------------------------------------------------------------------- 读之前先理一遍(只改内存里的这一份)
def raised_styles(styles) -> dict:
    """字符样式编号 → 上标、下标还是划掉;自己没写的看它从谁派生。"""
    own, base = {}, {}
    for style in styles.iter("{*}style"):
        if named(style, "type") == "character":
            kids = {local_name(n.tag): n for n in style}
            marks = {local_name(n.tag): n for n in kids.get("rPr", ())}
            key = named(style, "styleId")
            base[key] = named(kids["basedOn"], "val") if "basedOn" in kids else None
            if "vertAlign" in marks:
                own[key, "place"] = named(marks["vertAlign"], "val")
            if {"strike", "dstrike"} & set(marks):   # 写了就算数: 写明不划掉的,不再看它从谁派生
                own[key, "struck"] = "strike" if any(_on(marks[name]) for name in ("strike", "dstrike") if name in marks) else ""

    def said(key, what):
        for _ in range(12):
            if (key, what) in own or key not in base:
                break
            key = base[key]
        return own.get((key, what), "")
    found = {key: said(key, "place") if said(key, "place") in _SCRIPT else said(key, "struck") for key in base}
    return {key: mark for key, mark in found.items() if mark}


def tidy(root, raised: dict) -> bool:
    """· 文本框在文件里写了两遍,第二遍(Fallback)给旧版 Office 看: 同一段字只留一遍,只写在第二遍里的留下;
    · 域套着域时,里面那个的结果是外面那个的代码: { = { NUMPAGES } - 1 } 显示 11,不是 1211;
    · 上标、划掉写在字符样式里的,写到那几个字自己身上。
    返回: 有没有该显示一个字、却没有存结果的域(见 _drop_field_codes)。"""
    lost = False
    if next(root.iter("{*}AlternateContent"), None) is not None:
        for extra in _written_twice(root):
            extra.getparent().remove(extra)
    if next(root.iter("{*}fldChar"), None) is not None:
        lost = _drop_field_codes(root)
    for ref in list(root.iter("{*}rStyle")) if raised else ():
        rpr, mark = ref.getparent(), raised.get(named(ref, "val"))
        said = {local_name(n.tag) for n in rpr}
        ns = ref.tag[:ref.tag.index("}") + 1]
        if mark == "strike" and not {"strike", "dstrike"} & said:
            rpr.append(rpr.makeelement(ns + "strike", {}))
        elif mark in _SCRIPT and "vertAlign" not in said:
            rpr.append(rpr.makeelement(ns + "vertAlign", {ns + "val": mark}))
    return lost


def _written_twice(root) -> list:
    found, todo = [], [(root, 0)]
    words = lambda p: "".join(t.text or "" for t in p.iter("{*}t"))
    while todo:
        node, depth = todo.pop()
        if local_name(node.tag) == "AlternateContent":
            depth += 1
            if depth > 4:   # 正常的文件不会一层套一层
                continue
            first = {words(p) for child in node if local_name(child.tag) == "Choice" for p in child.iter("{*}p")}
            found += [p for child in node if first and local_name(child.tag) == "Fallback" for p in child.iter("{*}p") if words(p) in first]
        todo.extend((child, depth) for child in node if isinstance(child.tag, str))
    return list(dict.fromkeys(found))


def _drop_field_codes(story) -> bool:
    """去掉域代码里的字。没有写完的域(坏文件)不动: 宁可多给,不把后面的正文当成代码。文本框自成一篇。
    SYMBOL 和 EQ 域常常不存结果,Word 当场画出来(± 或分数): 放一个 U+FFFD,看得出缺一个字,两边的数字也不连在一起。返回有没有这样的。"""
    fields, gone = [], []   # 每个还没结束的域: [过了 separate 没有, 它的代码里的字, 代码, 有没有结果]
    lost = [False]

    def walk(node):
        for child in node:
            name = local_name(child.tag)
            if not name or name in GONE or name.endswith("Pr"):
                continue
            if name == "txbxContent":
                lost[0] = _drop_field_codes(child) or lost[0]
            elif name == "instrText" and fields:
                fields[-1][2] += "" if fields[-1][0] else child.text or ""
            elif name == "fldChar":
                kind = named(child, "fldCharType")
                if kind == "begin":
                    fields.append([False, [], "", False])
                elif fields and kind == "separate":
                    fields[-1][0] = True
                    gone.extend(fields[-1][1])
                elif fields and kind == "end":
                    done, code, words, shown = fields.pop()
                    gone.extend(() if done else code)
                    if not shown and re.match(r"\s*(?:EQ|SYMBOL)\b", words, re.I):
                        blank = node.makeelement(child.tag[:child.tag.index("}") + 1] + "t", {})
                        blank.text = "\ufffd"
                        child.addnext(blank)
                        for outer in fields:
                            outer[1].append(blank) if not outer[0] else None
                        lost[0] = lost[0] or all(outer[0] for outer in fields)
            elif name in _BREAKS or name in ("t", "symEx"):
                for field in fields:
                    if field[0]:
                        field[3] = field[3] or name != "t" or bool((child.text or "").strip())
                    else:
                        field[1].append(child)
            else:
                walk(child)
    walk(story)
    for part in dict.fromkeys(gone):
        part.getparent().remove(part)
    return lost[0]


def blocks(parent, *want):
    """parent 里的段落、表格、行或格(按本名点名),按文档顺序。内容控件、插入的和搬来的、新旧两份写法都往里找。"""
    for child in parent:
        name = local_name(child.tag)
        if name in want:
            yield child
        elif name in ("sdt", "sdtContent", "customXml", "smartTag", "ins", "moveTo"):
            yield from blocks(child, *want)
        elif name == "AlternateContent":   # 写了两遍的已经由 tidy 去掉一遍
            for way in child:
                yield from blocks(way, *want)


def boxes(node):
    """这一段里的文本框(写了两遍的已经由 tidy 去掉一遍)。"""
    if next(node.iter("{*}txbxContent"), None) is None:
        return
    for child in node:
        name = local_name(child.tag)
        if name == "txbxContent":
            yield child
        elif name and name not in GONE:
            yield from boxes(child)


def paragraph_lines(p) -> list[str]:
    """一段字,后面跟着它带着的文本框,各自成行。"""
    return [plain_paragraph(p)] + [line for box in boxes(p) for line in lines_of(box)]


def lines_of(parent) -> list[str]:
    """不分结构的一串字:页眉、脚注、批注、文本框里用。空行不要。"""
    out = []
    for block in blocks(parent, "p", "tbl"):
        if local_name(block.tag) == "p":
            out += paragraph_lines(block)
        else:
            out += [" | ".join(row) for row in table_rows(block) if any(row)]
    return [line for line in out if line.strip()]


def cell_text(tc, label=lambda p: "") -> str:
    """一个单元格;里面套着的表写成「12 | 30; 5 | 6」。label: 这一段的自动编号。"""
    out = []
    for block in blocks(tc, "p", "tbl"):
        if local_name(block.tag) == "p":
            first, *more = paragraph_lines(block)
            out += [label(block) + first, *more]
        else:
            out.append("; ".join(" | ".join(cell.replace("\n", " ") for cell in row) for row in table_rows(block, label)))
    return "\n".join(out).strip()


def table_rows(tbl, label=lambda p: "") -> list[list[str]]:
    """Word 表 → 一行行的字。合并的格子只在头一格写字,别的留空;删掉的行(修订)不算。"""
    rows = []
    for tr in blocks(tbl, "tr"):
        props = {local_name(n.tag): n for pr in tr if local_name(pr.tag) == "trPr" for n in pr}
        if "del" in props:
            continue

        def omitted(key):
            value = named(props[key], "val") if key in props else None
            return [""] * (min(int(value), 1000) if (value or "").isdigit() else 0)

        row = omitted("gridBefore")
        for tc in blocks(tr, "tc"):
            pr = {local_name(n.tag): n for part in tc if local_name(part.tag) == "tcPr" for n in part}
            below = "vMerge" in pr and named(pr["vMerge"], "val") in (None, "continue")
            span = named(pr["gridSpan"], "val") if "gridSpan" in pr else None
            row += ["" if below or "cellDel" in pr else cell_text(tc, label)]
            row += [""] * (min(int(span), 1000) - 1 if (span or "").isdigit() else 0)
        rows.append(row + omitted("gridAfter"))
    return rows


def has_tracked_changes(root) -> bool:
    """w: 才是修订: DrawingML 的 <a:moveTo> 是画路径。"""
    return any(isinstance(n.tag, str) and "wordprocessingml" in n.tag 
               for n in root.iter("{*}ins", "{*}del", "{*}moveFrom", "{*}moveTo", "{*}cellIns", "{*}cellDel", "{*}cellMerge"))


def has_old_form(root) -> bool:
    """旧式表单的下拉框和勾选框: 选了什么只写在域的说明里,正文里没有字。"""
    return next(root.iter("{*}ddList", "{*}checkBox"), None) is not None


# ---------------------------------------------------------------------------- 没读的点名
# 与工作台 native-file-read.py 的 notRead 用同样的词;charts 是这里多出来的一个。
_LAYERS = {"charts": "图表", "drawings": "SmartArt 或图形里的字", "comments": "批注", "embedded-objects": "嵌入的文件",
           "macros": "宏", "activex": "ActiveX 控件", "glossary": "自动图文集", "fields": "没有存结果的符号域或公式域(正文里是 \ufffd)", "form": "表单里填的、勾选的内容"}


def unread_parts(path) -> tuple[list[str], list[str]]:
    """看部件名认出没有读的那几层: (机器词, 坏了读不出来的部件)。图表自带的数据表就是图表的一部分,不另说。"""
    found, broken = set(), []
    with zipfile.ZipFile(path) as z:
        names = z.namelist()

        def data(name):
            try:
                return z.read(name)
            except Exception:  # noqa: BLE001 — 一个部件坏了不连累正文
                broken.append(name)
                return b""
        of_charts = {base for n in names if re.search(r"/charts/_rels/.*\.rels$", n, re.I)
                     for base in re.findall(r"embeddings/([^\"'/]+)[\"']", data(n).decode("utf-8", "replace"))}
        for name in names:
            low = name.lower()
            base = low.rsplit("/", 1)[-1]
            if low.endswith("/"):
                continue
            if base == "vbaproject.bin":
                found.add("macros")
            elif "/embeddings/" in low:
                if name.rsplit("/", 1)[-1] not in of_charts:
                    found.add("embedded-objects")
            elif re.fullmatch(r"(?:ppt|xl)/(?:.*/)?comments?\d*\.xml|ppt/comments/.*\.xml|xl/threadedcomments/.*\.xml", low):
                found.add("comments")
            elif "/activex/" in low:
                found.add("activex")
            elif low == "word/glossary/document.xml":
                found.add("glossary")
            elif re.fullmatch(r"(?:word|ppt|xl)/charts/chart(?:ex)?\d*\.xml|xl/chartsheets/.*\.xml", low):
                found.add("charts")
            elif re.fullmatch(r"(?:word|ppt|xl)/diagrams/data\d*\.xml|xl/drawings/drawing\d*\.xml", low) and (re.search(rb"<(?:[^\s<>/:]+:)?t(?:\s[^>]*)?>\s*(?:[^<\s]|<!\[CDATA\[)", data(name)) or name in broken):
                found.add("drawings")
    return sorted(found), broken


def unread_note(words, broken=()) -> str:
    said = [_LAYERS[w] for w in words if w in _LAYERS]
    return " ".join(filter(None, [f"文件里还有{'、'.join(said)},没有读。" if said else "",
                                  f"这几个部件坏了,读不出来: {', '.join(broken[:5])}{' …' if len(broken) > 5 else ''}。" if broken else ""]))


# ---------------------------------------------------------------------------- Word 的自动编号
class ListNumbers:
    """段落 → 它在 Word 里显示的编号。只给数得准的:十进制、第一级、没有修订、同一模板的编号没有交叉着用。
    数不准的不编:调用方写「- 」,最后用 note 说有几处没显示。"""

    def __init__(self, doc, tracked: bool):
        self.missing = 0
        self._labels: dict = {}      # 段落元素 -> 编号文字;None = 有编号但数不准
        self._styles, self._default, self._levels, self._nums, self._borrowed = {}, None, {}, {}, {}
        try:
            self._load(doc)
            self._count(doc.element.body, tracked)
        except Exception:  # noqa: BLE001 — 编号表坏了: 有编号的段落一律当数不准
            self._labels = {n.getparent().getparent(): None for n in doc.element.body.iter("{*}numPr")}

    def _load(self, doc):
        for style in doc.styles.element.iter("{*}style"):
            if named(style, "type") == "paragraph":
                kids = {local_name(n.tag): n for n in style}
                self._styles[named(style, "styleId")] = (*self._num_pr(kids.get("pPr")), named(kids["basedOn"], "val") if "basedOn" in kids else None)
                if named(style, "default") in ("1", "true"):
                    self._default = named(style, "styleId")
        try:
            table = doc.part.numbering_part.element
        except Exception:  # noqa: BLE001 — 没有编号表
            return
        for a in table.iter("{*}abstractNum"):
            self._levels[named(a, "abstractNumId")] = {named(lv, "ilvl"): {local_name(n.tag): named(n, "val") for n in lv} for lv in a if local_name(lv.tag) == "lvl"}
        for num in table.iter("{*}num"):
            kids = {local_name(n.tag): n for n in num}
            overrides = {named(o, "ilvl"): {local_name(n.tag): named(n, "val") for n in [*o, *(f for lv in o for f in lv if local_name(f.tag) == "numFmt")]}
                         for o in num if local_name(o.tag) == "lvlOverride"}
            if "abstractNumId" in kids:
                self._nums[named(num, "numId")] = (named(kids["abstractNumId"], "val"), overrides)
        # 自己不写、指着另一个样式的模板: 只借来认是不是项目符号,编号怎么接着数说不准。
        styles = {named(st, "styleId"): self._num_pr(next((n for n in st if local_name(n.tag) == "pPr"), None))[0] for st in doc.styles.element.iter("{*}style") if named(st, "type") == "numbering"}
        for a in table.iter("{*}abstractNum"):
            link = next((named(n, "val") for n in a if local_name(n.tag) == "numStyleLink"), None)
            if styles.get(link) in self._nums:
                self._borrowed[named(a, "abstractNumId")] = self._levels.get(self._nums[styles[link]][0], {})

    def _place(self, p):
        """(编号, 模板, 第几级, 这一级的写法, 起始值的改写);没有编号或者是项目符号时是 None。第几级说不清时写 "?"。
        编号和级数各自往上找: 标题 2 可以只写「第二级」,编号跟着它派生自的标题 1。"""
        pr = next((n for n in p if local_name(n.tag) == "pPr"), None)
        num_id, level = self._num_pr(pr)
        style = next((named(n, "val") for n in (pr if pr is not None else ()) if local_name(n.tag) == "pStyle"), self._default)
        chain = []
        while style in self._styles and style not in chain and len(chain) < 12:
            chain.append(style)
            from_num, from_level, style = self._styles[style]
            num_id, level = num_id or from_num, level or from_level
        if num_id in (None, "0") or num_id not in self._nums:
            return None
        abstract, overrides = self._nums[num_id]
        levels = self._levels.get(abstract, {})
        linked = next((k for name in chain for k, lv in levels.items() if lv.get("pStyle") == name), None)   # 样式挂在哪一级上
        if level is None:
            level = linked or "0"
        elif linked not in (None, level) and self._num_pr(pr)[1] is None:   # 样式里写的和挂的不是一级
            level = "?"
        shape = levels.get(level, {})
        drawn = overrides.get(level, {}).get("numFmt") or shape.get("numFmt") or self._borrowed.get(abstract, {}).get(level, {}).get("numFmt")
        return None if drawn in ("bullet", "none") else (num_id, abstract, level, shape, overrides)

    def _count(self, body, tracked):
        seen: dict = {}              # 模板 -> 用过的编号(按先后)
        found, unsure = [], set()
        for p in body.iter("{*}p"):
            place = self._place(p) if isinstance(p.tag, str) and "wordprocessingml" in p.tag else None
            if place is None:
                continue
            num_id, abstract, level, shape, overrides = place
            order = seen.setdefault(abstract, [])
            if num_id not in order:
                if level != "0" or order and "startOverride" not in overrides.get("0", {}):
                    unsure.add(abstract)
                order.append(num_id)
            elif order[-1] != num_id or level == "?":
                unsure.add(abstract)
            pr = next((n for n in p if local_name(n.tag) == "pPr"), ())
            marks = {local_name(n.tag) for n in pr} | {local_name(n.tag) for r in pr if local_name(r.tag) == "rPr" for n in r}
            boxed = any(local_name(a.tag) == "txbxContent" for a in p.iterancestors())
            merged = any(local_name(n.tag) == "vMerge" and named(n, "val") in (None, "continue")   # 被合并掉的格子: 看不见,占不占号说不准
                         for tc in p.iterancestors("{*}tc") for pr_ in tc if local_name(pr_.tag) == "tcPr" for n in pr_)
            if "lvl" in overrides.get(level, {}) or {"vanish", "sectPr"} & marks or boxed or merged:
                unsure.add(abstract)
            if boxed:
                self.missing += 1    # 文本框里的字不经过 of()
            else:
                found.append((p, place))
        at: dict = {}
        for p, (num_id, abstract, level, shape, overrides) in found:
            text, start = shape.get("lvlText") or "", overrides.get("0", {}).get("startOverride") or shape.get("start") or ""
            if tracked or abstract in unsure or level != "0" or shape.get("numFmt") != "decimal" or re.findall(r"%\d", text) != ["%1"] or not start.isdigit():
                self._labels[p] = None
                continue
            at[num_id] = at.get(num_id, int(start) - 1) + 1
            self._labels[p] = text.replace("%1", str(at[num_id])) + " "

    @staticmethod
    def _num_pr(pr):
        """(编号, 第几级);没写的是 None。"""
        num = next((n for n in (pr if pr is not None else ()) if local_name(n.tag) == "numPr"), ())
        kids = {local_name(n.tag): named(n, "val") for n in num}
        return kids.get("numId"), kids.get("ilvl")

    def of(self, p) -> str:
        """这一段的编号文字;有编号却数不准的记一笔,给空串。"""
        label = self._labels.get(p, "")
        if label is None:
            self.missing += 1
        return label or ""

    def beside(self, root) -> None:
        """页眉、脚注、批注里的编号: 不数,记下有几段。"""
        self.missing += sum(self._place(p) is not None for p in root.iter("{*}p"))

    def note(self) -> str:
        return f"有 {self.missing} 段的自动编号没有显示(Word 里看得到,这里数不准,不编造)。" if self.missing else ""
