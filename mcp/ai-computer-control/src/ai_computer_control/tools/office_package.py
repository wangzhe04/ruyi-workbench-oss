"""在已有的 .xlsx 里只改要改的那几处,别的部件一个字节都不动(excel_beautify / excel_chart 用,不含工具)。

openpyxl 存盘是把整本工作簿重写一遍,它不认得的都会没有:公式算好的结果、同一格里几种字体、形状和文本框、迷你图、
切片器、图表的样式、Power Query……连用户没让动的表也一样。文件其实是一个 zip:插图只添一个图表部件,挂到那张表的
画布上;美化只改那张表的 XML,样式往样式表后面添,原有的编号不变。
"""

import posixpath
import re
import zipfile
from copy import deepcopy

from lxml import etree
from ai_computer_control.tools import office_io

_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships"
_TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
_DRAW = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
_TYPE_DRAWING = "application/vnd.openxmlformats-officedocument.drawing+xml"
_TYPE_CHART = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml"
_TYPE_STYLES = "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"
# 工作表里各个元素的先后(CT_Worksheet)。放错了位置,Excel 会说文件坏了。
_ORDER = ("sheetPr", "dimension", "sheetViews", "sheetFormatPr", "cols", "sheetData", "sheetCalcPr", "sheetProtection",
          "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate", "customSheetViews", "mergeCells",
          "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions", "pageMargins", "pageSetup",
          "headerFooter", "rowBreaks", "colBreaks", "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing",
          "legacyDrawing", "legacyDrawingHF", "drawingHF", "picture", "oleObjects", "controls", "AlternateContent",
          "webPublishItems", "tableParts", "extLst")
_PARSER = dict(resolve_entities=False, no_network=True)


class NotEditable(ValueError):
    """这个文件的写法不能这样改。说明是给人看的。"""


def _xml(data):
    return etree.fromstring(data, etree.XMLParser(**_PARSER))


def _bytes(root) -> bytes:
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def _m(name: str) -> str:
    return f"{{{_MAIN}}}{name}"


def _place(tree, node):
    """把 node 放进工作表里它该在的位置;已经有同名的就换掉。"""
    name = etree.QName(node).localname
    old = tree.find(node.tag)
    if old is not None:
        tree.replace(old, node)
        return
    later = _ORDER[_ORDER.index(name) + 1:]
    after = next((n for n in tree if isinstance(n.tag, str) and etree.QName(n).localname in later), None)
    tree.append(node) if after is None else after.addprevious(node)


def _rels_of(part: str) -> str:
    folder, name = posixpath.split(part)
    return f"{folder}/_rels/{name}.rels" if folder else f"_rels/{name}.rels"


def _target(part: str, target: str) -> str:
    """关系里的 Target:以 / 开头的从包的根算,别的从这个部件所在的文件夹算。"""
    return posixpath.normpath(target.lstrip("/") if target.startswith("/") else posixpath.join(posixpath.dirname(part), target))


class Package:
    """读一个 .xlsx,记下改过和新添的部件;save 时别的原样抄过去,然后放开原文件。"""

    def __init__(self, path):
        self.original = office_io.file_version(path)
        self.zip = zipfile.ZipFile(path)
        self.names = {n.lower(): n for n in self.zip.namelist()}   # 部件名不分大小写
        if any(n.startswith("_xmlsignatures/") for n in self.names):
            self.close()
            raise NotEditable("修改会使数字签名失效，请先另存未签名的副本。 Editing invalidates the signature. Use an unsigned copy.")
        if len(self.names) != len(self.zip.namelist()):
            self.close()
            raise NotEditable("工作簿中有重名部件，请先另存副本。 Duplicate workbook parts. Save a clean copy first.")
        self.changed: dict[str, bytes] = {}

    def close(self):
        self.zip.close()

    def has(self, part):
        return part.lower() in self.names or part in self.changed

    def read(self, part) -> bytes:
        name = self.names.get(part.lower(), part)
        return self.changed[name] if name in self.changed else self.zip.read(name)

    def put(self, part, data: bytes):
        self.changed[self.names.get(part.lower(), part)] = data

    def rels(self, part):
        name = _rels_of(part)
        return _xml(self.read(name)) if self.has(name) else etree.Element(f"{{{_PKG_REL}}}Relationships", nsmap={None: _PKG_REL})

    def relate(self, part, kind: str, target: str) -> str:
        """给 part 添一条关系,返回它的编号。"""
        root = self.rels(part)
        taken = {r.get("Id") for r in root}
        rid = next(f"rId{i}" for i in range(1, len(taken) + 2) if f"rId{i}" not in taken)
        etree.SubElement(root, f"{{{_PKG_REL}}}Relationship", Id=rid, Type=f"{_REL}/{kind}", Target=f"/{target}")
        self.put(_rels_of(part), _bytes(root))
        return rid

    def free(self, pattern: str) -> str:
        n = 1
        while self.has(pattern.format(n)):
            n += 1
        return pattern.format(n)

    def add(self, part, data: bytes, content_type: str):
        types = _xml(self.read("[Content_Types].xml"))
        etree.SubElement(types, f"{{{_TYPES}}}Override", PartName=f"/{part}", ContentType=content_type)
        self.put("[Content_Types].xml", _bytes(types))
        self.put(part, data)

    def save(self, out):
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for info in self.zip.infolist():
                z.writestr(info, self.changed.get(info.filename) or self.zip.read(info), zipfile.ZIP_DEFLATED)
            old = set(self.zip.namelist())
            for name, data in self.changed.items():
                if name not in old:
                    z.writestr(name, data)
        self.close()     # Windows 上,原文件还开着就换不掉它

    # ------------------------------------------------------------------ 工作表、它的画布、样式表
    def book_part(self) -> str:
        root = _xml(self.read("_rels/.rels"))
        return next((_target("", r.get("Target")) for r in root if (r.get("Type") or "").endswith("/officeDocument")), "xl/workbook.xml")

    def sheet_part(self, title: str) -> str:
        book = self.book_part()
        tree = _xml(self.read(book))
        if etree.QName(tree).namespace != _MAIN:
            raise NotEditable("请在 Excel 里另存为普通工作簿。 Save as a standard .xlsx workbook in Excel.")
        rid = next((s.get(f"{{{_REL}}}id") for s in tree.iter(f"{{{_MAIN}}}sheet") if s.get("name") == title), None)
        rel = next((r for r in self.rels(book) if r.get("Id") == rid), None)
        if rel is None or not (rel.get("Type") or "").endswith("/worksheet"):
            raise NotEditable(f"「{title}」没有单元格。 Choose a worksheet with cells.")
        return _target(book, rel.get("Target"))

    def drawing_of(self, sheet: str):
        """(工作表的 XML, 它的画布部件名或 None)"""
        tree = _xml(self.read(sheet))
        mark = tree.find(f"{{{_MAIN}}}drawing")
        rid = mark.get(f"{{{_REL}}}id") if mark is not None else None
        rel = next((r for r in self.rels(sheet) if rid and r.get("Id") == rid), None)
        if mark is not None and (rel is None or rel.get("Type") != f"{_REL}/drawing"):
            raise NotEditable("找不到原有图形，请在 Excel 中检查。 Check the missing drawing in Excel.")
        return tree, None if rel is None else _target(sheet, rel.get("Target"))


def _chart_corners(drawing) -> set[tuple[int, int]]:
    """画布上已有的图表各自的左上角 (行, 列),从 1 数。"""
    found = set()
    for anchor in drawing:
        start = anchor.find(f"{{{_DRAW}}}from") if isinstance(anchor.tag, str) else None
        if start is not None and next(anchor.iter(f"{{{_DRAW}}}graphicFrame"), None) is not None:
            found.add(tuple(int(start.findtext(f"{{{_DRAW}}}{k}")) + 1 for k in ("row", "col")))
    return found


def add_chart(package, title: str, chart, row: int, col: int):
    """把 openpyxl 做好的 chart 挂到工作表 title 上,左上角在第 row 行第 col 列。那里已经有图时不叠上去。"""
    from openpyxl.drawing.spreadsheet_drawing import SpreadsheetDrawing
    from openpyxl.utils import get_column_letter
    from openpyxl.xml.functions import tostring

    cell = f"{get_column_letter(col)}{row}"
    sheet = package.sheet_part(title)
    tree, drawing = package.drawing_of(sheet)
    root = None if drawing is None else _xml(package.read(drawing))
    if root is not None and (row, col) in _chart_corners(root):
        raise NotEditable(f"锚点 {cell} 已有图表。 Chart already present. Choose another target_cell.")
    part = package.free("xl/charts/chart{}.xml")
    package.add(part, tostring(chart._write()), _TYPE_CHART)
    chart.anchor = cell
    canvas = SpreadsheetDrawing()
    canvas.charts.append(chart)
    fresh = _xml(tostring(canvas._write()))
    if drawing is None:
        drawing = package.free("xl/drawings/drawing{}.xml")
        package.add(drawing, _bytes(fresh), _TYPE_DRAWING)
        rid = package.relate(sheet, "drawing", drawing)
        _place(tree, etree.Element(_m("drawing"), {f"{{{_REL}}}id": rid}, nsmap={"r": _REL}))
        package.put(sheet, _bytes(tree))
        root = fresh
    else:
        root.append(fresh[0])
    frame = root[-1]
    rid = package.relate(drawing, "chart", part)
    for ref in frame.iter("{http://schemas.openxmlformats.org/drawingml/2006/chart}chart"):
        ref.set(f"{{{_REL}}}id", rid)
    ids = [int(n.get("id") or 0) for n in root.iter(f"{{{_DRAW}}}cNvPr")]
    own = next(frame.iter(f"{{{_DRAW}}}cNvPr"))
    own.set("id", str(max(ids) + 1))
    own.set("name", f"Chart {max(ids) + 1}")
    package.put(drawing, _bytes(root))


# ---------------------------------------------------------------------------- 只改一张表的样子
class Styles:
    """样式表:只往后面添,原有的编号不变,所以别的表一格都不用改。同样的不添第二份(再美化一遍也不会越积越多)。"""

    def __init__(self, package):
        from openpyxl import Workbook
        from openpyxl.styles.stylesheet import write_stylesheet
        from openpyxl.xml.functions import tostring

        self.package, book = package, package.book_part()
        self.part = next((_target(book, r.get("Target")) for r in package.rels(book) if (r.get("Type") or "").endswith("/styles")), None)
        if self.part is None:   # 有的程序不写样式表
            self.part = package.free("xl/styles{}.xml")
            package.add(self.part, tostring(write_stylesheet(Workbook())), _TYPE_STYLES)
            package.relate(book, "styles", self.part)
        self.root = _xml(package.read(self.part))
        self.seen: dict = {}
        self.made: dict = {}

    def _index(self, group: str, node) -> int:
        """node 在这一组里的编号;没有就添在最后。"""
        box = self.root.find(_m(group))
        if box is None:
            raise NotEditable(f"样式表缺少 {group}，请用 Excel 重新保存。 Incomplete styles. Save in Excel first.")
        key = lambda n: (n.tag, tuple(sorted(n.attrib.items())), (n.text or "").strip(), tuple(key(c) for c in n))
        if group not in self.seen:
            self.seen[group] = {}
            for i, child in enumerate(box):
                self.seen[group].setdefault(key(child), i)
        at = self.seen[group].setdefault(key(node), len(box))
        if at == len(box):
            box.append(node)
            box.set("count", str(len(box)))
        return at

    def look(self, font, fill, border, alignment) -> tuple:
        """openpyxl 的样式对象 -> 样式表里的编号(给 cell 用)。"""
        from openpyxl.xml.functions import tostring
        nodes = [_xml(tostring(thing.to_tree(name))) for thing, name in ((font, "font"), (fill, "fill"), (border, "border"), (alignment, "alignment"))]
        for node in nodes:
            for part in node.iter():
                part.tag = _m(part.tag)      # openpyxl 的样式对象写出来不带命名空间
        return (*(self._index(g, n) for g, n in zip(("fonts", "fills", "borders"), nodes)), nodes[3])

    def cell(self, old: int, look: tuple) -> str:
        """原来的格式换上 look 的字体、底色、边框、对齐;数字格式和锁定照旧。"""
        key = old, look[:3], id(look[3])
        if key not in self.made:
            formats = self.root.find(_m("cellXfs"))
            xf = deepcopy(formats[old])
            fonts = self.root.find(_m("fonts"))
            marks = [n for n in fonts[int(xf.get("fontId", "0"))] if n.tag in (_m("strike"), _m("vertAlign"))]
            if marks:
                font = deepcopy(fonts[look[0]])
                font.extend(map(deepcopy, marks))
                look = (self._index("fonts", font), *look[1:])
            for name, value in zip(("Font", "Fill", "Border"), look):
                xf.set(f"{name.lower()}Id", str(value))
                xf.set(f"apply{name}", "1")
            xf.set("applyAlignment", "1")
            gone = xf.find(_m("alignment"))
            if gone is not None:
                xf.remove(gone)
            xf.insert(0, deepcopy(look[3]))
            self.made[key] = str(self._index("cellXfs", xf))
        return self.made[key]

    def store(self):
        self.package.put(self.part, _bytes(self.root))


class Sheet:
    """一张表的 XML,按行列号找格子。"""

    def __init__(self, package, title: str):
        from openpyxl.utils import coordinate_to_tuple, get_column_letter
        self.package, self.title, self.letter = package, title, get_column_letter
        self.part = package.sheet_part(title)
        self.tree = _xml(package.read(self.part))
        self.data = self.tree.find(_m("sheetData"))
        self.rows: dict[int, tuple] = {}     # 行号 -> (row 元素, {列号: c 元素})
        self.last_row = self.last_col = 0    # 有内容的最后一行、最后一列
        at = 0
        for row in self.data if self.data is not None else ():
            if row.tag != _m("row"):
                continue
            at = int(row.get("r") or at + 1)
            cells, col = {}, 0
            for c in row.iterchildren(_m("c")):     # 行号、格子的位置都可以省着不写
                col = coordinate_to_tuple(c.get("r"))[1] if c.get("r") else col + 1
                cells[col] = c
                if any(n.tag in (_m("is"), _m("v"), _m("f")) for n in c):
                    self.last_row, self.last_col = max(self.last_row, at), max(self.last_col, col)
            self.rows[at] = (row, cells)

    def dress(self, first: int, last_col: int, last_row: int, styles: Styles, look_of):
        """给一整块格子(从第一列起)换样子;look_of(行, 列) 给出 Styles.look 的结果。空着的格子也要有边框。"""
        letters = [self.letter(i) for i in range(1, last_col + 1)]
        before = None
        for at in sorted(set(self.rows) | set(range(first, last_row + 1))):
            if first <= at <= last_row:
                if at not in self.rows:
                    row = etree.Element(_m("row"), r=str(at))
                    self.data.insert(0, row) if before is None else before.addnext(row)
                    self.rows[at] = (row, {})
                row, cells = self.rows[at]
                row.set("r", str(at))
                row.attrib.pop("spans", None)
                last = None
                for col in range(1, last_col + 1):
                    c = cells.get(col)
                    if c is None:
                        c = cells[col] = etree.Element(_m("c"))
                        row.insert(0, c) if last is None else last.addnext(c)
                    c.set("r", f"{letters[col - 1]}{at}")
                    c.set("s", styles.cell(int(c.get("s") or 0), look_of(at, col)))
                    last = c
                for col, c in cells.items():
                    c.set("r", f"{self.letter(col)}{at}")
            before = self.rows[at][0]
        size = self.tree.find(_m("dimension"))
        if size is not None:
            from openpyxl.utils import range_boundaries
            box = range_boundaries(size.get("ref") or "A1")
            size.set("ref", f"A{min(box[1] or 1, first)}:{self.letter(max(box[2] or 1, last_col))}{max(box[3] or 1, last_row)}")

    def widths(self, wanted: list[float]):
        """从第一列起各列多宽。隐藏的还是隐藏,别的列不动。"""
        old = self.tree.find(_m("cols"))
        kept = [(int(c.get("min")), int(c.get("max")), dict(c.attrib)) for c in (old if old is not None else ()) if c.tag == _m("col")]
        box = etree.Element(_m("cols"))
        for i, width in enumerate(wanted, 1):
            have = next((a for lo, hi, a in kept if lo <= i <= hi), {})
            have = {k: v for k, v in have.items() if k != "bestFit"}
            etree.SubElement(box, _m("col"), {**have, "min": str(i), "max": str(i), "width": f"{width:g}", "customWidth": "1"})
        for lo, hi, a in kept:
            if hi > len(wanted):
                etree.SubElement(box, _m("col"), {**a, "min": str(max(lo, len(wanted) + 1))})
        _place(self.tree, box)

    def freeze(self, row: int):
        """第 row 行(含)以上不动。"""
        views = self.tree.find(_m("sheetViews"))
        if views is None:
            views = etree.Element(_m("sheetViews"))
            etree.SubElement(views, _m("sheetView"), workbookViewId="0")
            _place(self.tree, views)
        view = views[0]
        for child in list(view):
            if child.tag in (_m("pane"), _m("selection")):
                view.remove(child)
        corner = f"A{row + 1}"
        view.insert(0, etree.Element(_m("pane"), ySplit=str(row), topLeftCell=corner, activePane="bottomLeft", state="frozen"))
        view.insert(1, etree.Element(_m("selection"), pane="bottomLeft", activeCell=corner, sqref=corner))

    def tables(self) -> list[tuple]:
        """表上「套用表格格式」的那些区域: (首列, 首行, 末列, 末行)。"""
        from openpyxl.utils import range_boundaries
        found = []
        for rel in self.package.rels(self.part):
            if (rel.get("Type") or "").endswith("/table"):
                found.append(range_boundaries(_xml(self.package.read(_target(self.part, rel.get("Target")))).get("ref")))
        return found

    def filter(self, ref: str):
        """给 ref 加上筛选按钮;原来已经设好的筛选条件留着。"""
        node = self.tree.find(_m("autoFilter"))
        if node is not None:
            return  # Moving a filtered range would apply the criteria to different data.
        node = etree.Element(_m("autoFilter"))
        _place(self.tree, node)
        node.set("ref", ref)
        book = self.package.book_part()
        root = _xml(self.package.read(book))
        place = [s.get("name") for s in root.iter(_m("sheet"))].index(self.title)
        first, last = ref.split(":")
        quoted = "'" + self.title.replace("'", "''") + "'"
        text = quoted + "!" + ":".join(re.sub(r"([A-Z]+)(\d+)", r"$\1$\2", x) for x in (first, last))
        names = root.find(_m("definedNames"))
        if names is None:
            names = etree.Element(_m("definedNames"))
            before = [n for n in root if isinstance(n.tag, str) and etree.QName(n).localname in ("sheets", "functionGroups", "externalReferences")]
            before[-1].addnext(names)
        name = next((n for n in names if n.get("name") == "_xlnm._FilterDatabase" and n.get("localSheetId") == str(place)), None)
        if name is None:
            name = etree.SubElement(names, _m("definedName"), name="_xlnm._FilterDatabase", localSheetId=str(place), hidden="1")
        name.text = text
        self.package.put(book, _bytes(root))

    def store(self):
        self.package.put(self.part, _bytes(self.tree))
