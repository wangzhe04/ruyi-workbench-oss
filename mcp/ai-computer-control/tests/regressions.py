"""Offline regression cases. Run with python -m unittest discover -s tests -p regressions.py."""
import asyncio
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, Mock, patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
_tmp = tempfile.TemporaryDirectory()
os.environ["WCW_DATA_DIR"] = _tmp.name

from ai_computer_control import server

tools = {tool.name: tool.fn for tool in server.mcp._tool_manager.list_tools()}


class Regression(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(dir=_tmp.name)
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def test_excel_keeps_rich_text_and_cached_values(self):
        from openpyxl import Workbook, load_workbook
        from openpyxl.cell.rich_text import CellRichText, TextBlock
        from openpyxl.cell.text import InlineFont
        for action in ("excel_beautify", "excel_chart"):
            for cached in (False, True):
                with self.subTest(action=action, cached=cached):
                    p = self.root / "sales.xlsx"
                    wb = Workbook()
                    wb.active.append(["item", "qty"])
                    wb.active.append(["pen", 2])
                    wb.active["C2"] = "=6*7"
                    ws = wb.create_sheet("旧价")
                    ws["A1"] = CellRichText(TextBlock(InlineFont(strike=True), "199"), "99")
                    ws["B1"] = CellRichText("10", TextBlock(InlineFont(vertAlign="superscript"), "6"))
                    ws["C1"] = "=6*7"
                    wb.save(p)
                    if cached:
                        with ZipFile(p) as z:
                            parts = {name: z.read(name) for name in z.namelist()}
                        with ZipFile(p, "w") as z:
                            for name, content in parts.items():
                                z.writestr(name, content.replace(b"</f><v></v>", b"</f><v>42</v>"))
                        self.assertEqual(load_workbook(p, data_only=True)["旧价"]["C1"].value, 42)
                    with ZipFile(p) as z:
                        untouched = z.read("xl/worksheets/sheet2.xml")
                    args = ["Sheet", "bar", "A1:B2", "units"] if action == "excel_chart" else []
                    out = tools[action](str(p), *args)
                    self.assertTrue(out.get("success"), out)
                    edited = Path(out["output_path"])
                    self.assertEqual(edited, p)
                    values = load_workbook(p, data_only=True)
                    self.assertEqual(values["旧价"]["C1"].value, 42 if cached else None)
                    self.assertEqual(values.active["C2"].value, 42 if cached else None)
                    target = load_workbook(p).active
                    if action == "excel_chart":
                        self.assertEqual(len(target._charts), 1)
                    else:
                        self.assertEqual(target.freeze_panes, "A2")
                    check = load_workbook(edited, rich_text=True)["旧价"]
                    self.assertIsInstance(check["A1"].value, CellRichText)
                    self.assertTrue(check["A1"].value[0].font.strike)
                    self.assertEqual(check["B1"].value[1].font.vertAlign, "superscript")
                    self.assertEqual(check["C1"].value, "=6*7")
                    with ZipFile(p) as z:
                        self.assertEqual(untouched, z.read("xl/worksheets/sheet2.xml"))

    def test_excel_keeps_embedded_parts(self):
        from openpyxl import Workbook
        p = self.root / "objects.xlsx"
        wb = Workbook()
        wb.active.append(["Qty"])
        wb.save(p)
        with ZipFile(p, "a") as z:
            z.writestr("xl/embeddings/oleObject1.bin", b"original")
        r = tools["excel_beautify"](str(p))
        self.assertTrue(r["ok"], r)
        with ZipFile(p) as z:
            self.assertIn("xl/embeddings/oleObject1.bin", z.namelist())
            self.assertEqual(z.read("xl/embeddings/oleObject1.bin"), b"original")

    def test_existing_filter_and_marks(self):
        from openpyxl import Workbook, load_workbook
        from openpyxl.styles import Font
        p = self.root / "filters.xlsx"
        wb = Workbook()
        ws = wb.active
        ws.append(["item", "status"])
        ws.append(["old", "closed"])
        ws["A2"].font = Font(strike=True)
        ws.auto_filter.ref = "B1:B2"
        ws.auto_filter.add_filter_column(0, ["closed"])
        wb.save(p)
        for _ in range(2):
            result = tools["excel_beautify"](str(p))
            self.assertTrue(result["ok"], result)
            ws = load_workbook(p).active
            self.assertEqual(ws.auto_filter.ref, "B1:B2")
            self.assertTrue(ws["A2"].font.strike)
            self.assertEqual(ws.auto_filter.filterColumn[0].filters.filter, ["closed"])

    def test_charts_and_signature(self):
        from openpyxl import Workbook, load_workbook
        p = self.root / "charts.xlsx"
        wb = Workbook()
        wb.active.append(["item", "qty"])
        wb.active.append(["pen", 2])
        wb.save(p)
        chart = tools["excel_chart"]
        args = [str(p), "Sheet", "bar", "A1:B2", "units"]
        for cell in ("H2", "H20"):
            self.assertTrue(chart(*args, target_cell=cell)["ok"])
        self.assertEqual(len(load_workbook(p).active._charts), 2)
        before = p.read_bytes()
        for cell in ("$H$2", "H0", "XFE2", "H1048577"):
            self.assertFalse(chart(*args, target_cell=cell)["ok"])
            self.assertEqual(p.read_bytes(), before)
        with ZipFile(p, "a") as z:
            z.writestr("_xmlsignatures/sig1.xml", b"signature")
        before = p.read_bytes()
        for out in (chart(*args, target_cell="E4"), tools["excel_beautify"](str(p))):
            self.assertIn("签名", out.get("error", ""))
            self.assertEqual(p.read_bytes(), before)

    def test_sparse_sheet_bounds(self):
        from openpyxl import Workbook, load_workbook
        from openpyxl.worksheet.worksheet import Worksheet
        p = self.root / "sparse.xlsx"
        wb = Workbook()
        ws = wb.active
        ws["A1"], ws["A2"] = "Qty", 15
        ws["XFD1048576"].number_format = "0.000"
        original = Worksheet.cell

        def bounded(sheet, *args, **kwargs):
            if len(sheet._cells) > 12:
                raise RuntimeError("created ten extra cells")
            return original(sheet, *args, **kwargs)

        with patch.object(Worksheet, "cell", bounded):
            for distant in (False, True):
                with self.subTest(distant=distant):
                    if distant:
                        ws["XFD1048576"] = 9
                    wb.save(p)
                    before = p.read_bytes()
                    out = tools["excel_beautify"](str(p))
                    if distant:
                        self.assertIn("Sheet!A1:XFD1048576", out.get("error", ""))
                        self.assertEqual(p.read_bytes(), before)
                    else:
                        self.assertEqual((out.get("rows"), out.get("cols")), (2, 1), out)
                        self.assertEqual(load_workbook(p).active["XFD1048576"].number_format, "0.000")

    def test_identifiers_and_cell_length(self):
        from openpyxl import load_workbook
        p = self.root / "ids.xlsx"
        out = tools["write_excel"](str(p), [["01E02", "1E10", 123456789012345678, "1E2", "004"]],
                                   headers=["SKU", "account", "ID", "量", "code"])
        self.assertTrue(out.get("success"), out)
        with self.subTest("IDs"):
            self.assertEqual([c.value for c in load_workbook(p).active[2]],
                             ["01E02", "1E10", "123456789012345678", 100, "004"])
        before = p.read_bytes()
        long = "x" * 32767 + "END"
        for headers, data, cell in [(["a", long], [], "B1"), (["a"], [[long]], "A2")]:
            with self.subTest(cell):
                r = tools["write_excel"](str(p), data, headers=headers, sheet_name="备注")
                self.assertIn("备注!" + cell, r.get("error", ""))
                self.assertEqual(p.read_bytes(), before)

    def test_quantities_and_formulas(self):
        from openpyxl import load_workbook
        p = self.root / "orders.xlsx"
        out = tools["write_excel"](str(p), [["=ROW()", "2024", "1E2", "200", "30%", "3100", 1]],
                                   headers=["Serial", "Year", "Paid", "Account balance", "Rate", "账户余额", 123456789012345678])
        self.assertTrue(out["ok"], out)
        ws = load_workbook(p).active
        self.assertEqual(ws["G1"].value, "123456789012345678")
        self.assertEqual(ws["A2"].data_type, "f")
        self.assertEqual([c.value for c in ws[2]], ["=ROW()", 2024, 100, 200, .3, 3100, 1])

    def test_financial_numbers_and_signed_ids(self):
        from openpyxl import load_workbook
        p = self.root / "annual.xlsx"
        signed = "+123456789012"
        r = tools["write_excel"](str(p), [["1200", "30%", signed, "15", "80"], ["300"], ["=SUM(A2:A3)"]],
                                 headers=["年度收入", "手机占比 (%)", "userid", "年度数量", "流水金额"])
        self.assertTrue(r["ok"], r)
        ws = load_workbook(p).active
        with self.subTest("amounts"):
            self.assertEqual([c.value for c in ws["A"][1:]], [1200, 300, "=SUM(A2:A3)"])
            self.assertEqual(ws["A4"].data_type, "f")
            self.assertEqual(ws["A2"].number_format, "¥#,##0.00")
            self.assertEqual(ws["E2"].value, 80)
        with self.subTest("percentage"):
            self.assertEqual(ws["B2"].value, .3)
        with self.subTest("signed id"):
            self.assertEqual(ws["C2"].value, signed)
        with self.subTest("quantity"):
            self.assertEqual(ws["D2"].value, 15)

    def test_pasted_control_characters(self):
        from openpyxl import load_workbook
        p = self.root / "pasted.xlsx"
        r = tools["write_excel"](str(p), [["01E02", "note\x07"]], sheet_name="清单")
        self.assertTrue(r["ok"], r)
        self.assertEqual(load_workbook(p).active["A1"].value, "01E02")
        self.assertIn("清单!B1", r["warning"])

    def test_word_blank_cells_and_overflow(self):
        from docx import Document
        p = self.root / "prices.docx"
        r = tools["write_document"](str(p), "TABLE: Name | | Price\n|| 2 | 50 |\n| Joy | 3 | 60 |")
        self.assertTrue(r.get("success"), r)
        rows = [[c.text for c in row.cells] for row in Document(p).tables[0].rows]
        with self.subTest("blank"):
            self.assertEqual(rows, [["Name", "", "Price"], ["", "2", "50"], ["Joy", "3", "60"]])
        before = p.read_bytes()
        r = tools["write_document"](str(p), "TABLE: Name | Qty\n| J | 2 | 50 |")
        self.assertFalse(r["ok"])
        self.assertIn("第 2 行", r["error"])
        self.assertEqual(before, p.read_bytes())

    def test_word_legacy_paths_and_markdown_escapes(self):
        from docx import Document
        p = self.root / "paths.docx"
        content = ("TABLE: Path | Count\n|C:\\|42|\n||D:\\|\n|E:\\||\n\n"
                   "| Key | Count |\n| --- | --- |\n| A\\|B | 7 |")
        r = tools["write_document"](str(p), content)
        self.assertTrue(r["ok"], r)
        legacy, markdown = Document(p).tables
        self.assertEqual([[c.text for c in row.cells] for row in legacy.rows[1:]],
                         [["C:\\", "42"], ["", "D:\\"], ["E:\\", ""]])
        self.assertEqual([c.text for c in markdown.rows[1].cells], ["A|B", "7"])

    def test_word_omitted_cells(self):
        from docx import Document
        from docx.oxml import OxmlElement
        from docx.oxml.ns import qn
        from ai_computer_control.tools.office_text import table_rows
        p = self.root / "invoice.docx"
        doc = Document()
        table = doc.add_table(rows=2, cols=4)
        for cell, value in zip(table.rows[0].cells, ["Name", "Qty", "Price", "Tax"]):
            cell.text = value
        row = table.rows[1]
        row.cells[1].text, row.cells[2].text = "2", "50"
        for tag, pos in (("gridBefore", 0), ("gridAfter", -1)):
            row._tr.remove(row._tr.tc_lst[pos])
            mark = OxmlElement("w:" + tag)
            mark.set(qn("w:val"), "1")
            row._tr.get_or_add_trPr().append(mark)
        doc.save(p)
        self.assertIn("|  | 2 | 50 |  |", tools["read_document"](str(p))["content"])
        self.assertEqual(table_rows(table._tbl)[1], ["", "2", "50", ""])

    def test_macro_extensions(self):
        for name, action, data in [("report.docm", "write_document", "draft"), ("book.XLSM", "write_excel", [[1]])]:
            with self.subTest(name):
                p = self.root / name
                p.write_bytes(b"existing")
                out = tools[action](str(p), data)
                self.assertFalse(out["ok"])
                self.assertIn(name, out["error"])
                self.assertEqual(p.read_bytes(), b"existing")


    def test_existing_office_file(self):
        for name, action, data in [("report.docx", "write_document", "draft"), ("sales.xlsx", "write_excel", [[2]])]:
            with self.subTest(name):
                p = self.root / name
                p.write_bytes(b"original")
                r = tools[action](str(p), data)
                self.assertFalse(r["ok"], r)
                self.assertEqual(p.read_bytes(), b"original")
                self.assertIn(name, r["error"])
                self.assertEqual(r["code"], "file_exists")

    def test_save_conflicts_and_interruption(self):
        from ai_computer_control.tools import office_io
        p = self.root / "race.xlsx"

        def write(tmp):
            Path(tmp).write_bytes(b"late")
            p.write_bytes(b"first")

        with self.assertRaises(FileExistsError):
            office_io.atomic_save(p, write, new=True)
        self.assertEqual(p.read_bytes(), b"first")
        version = office_io.file_version(p)
        p.write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "File changed"):
            office_io.atomic_save(p, lambda tmp: Path(tmp).write_bytes(b"late"), original=version)
        if os.name == "nt":
            with office_io.editing(p):
                with self.assertRaises((ValueError, PermissionError)):
                    office_io.atomic_save(p, lambda tmp: Path(tmp).write_bytes(b"late"), original=office_io.file_version(p))

        def abort(tmp):
            Path(tmp).write_bytes(b"partial")
            raise InterruptedError()

        with self.assertRaises(InterruptedError):
            office_io.atomic_save(p, abort, new=True)
        self.assertEqual(p.read_bytes(), b"changed")
        self.assertEqual(set(self.root.iterdir()), {p})

    def test_detach_keeps_preexisting_tabs(self):
        from ai_computer_control.tools import browser as b

        async def scenario(open_tab):
            draft, owned = Mock(), Mock()
            for page in (draft, owned):
                page.is_closed.return_value = False
                page.url = "about:blank"
                page.title = AsyncMock(return_value="tab")
                page.bring_to_front, page.goto, page.close = AsyncMock(), AsyncMock(), AsyncMock()
            browser = Mock(contexts=[SimpleNamespace(pages=[draft])])
            browser.new_page = AsyncMock(return_value=owned)
            pw = SimpleNamespace(stop=AsyncMock())
            with patch.multiple(b, _AVAILABLE=True, _browser=browser, _backend="cdp", _page=None, _cdp_pages=[], create=True,
                                _playwright=pw, _is_workbench_page=AsyncMock(return_value=False)):
                self.assertIs(await b._ensure_browser(), draft)
                if open_tab:
                    r = await tools["browser_open"]("https://example.invalid/", mode="cdp")
                    self.assertTrue(r["ok"], r)
                    self.assertTrue((await tools["browser_switch_tab"](0))["ok"])
                self.assertTrue((await tools["browser_close"]())["ok"])
                draft.close.assert_not_awaited()
                if open_tab:
                    owned.close.assert_awaited_once()
                pw.stop.assert_awaited_once()

        for create in (False, True):
            with self.subTest(create):
                asyncio.run(scenario(create))

    def test_detach_after_tab_failure(self):
        from ai_computer_control.tools import browser as b
        owned = [Mock(is_closed=Mock(return_value=False), close=AsyncMock()) for _ in range(2)]
        owned[0].close.side_effect = RuntimeError("closed elsewhere")
        pw, browser = AsyncMock(), Mock()
        with patch.multiple(b, _AVAILABLE=True, _browser=browser, _backend="cdp", _cdp_pages=owned.copy(), create=True,
                            _playwright=pw, _page=Mock()):
            r = asyncio.run(tools["browser_close"]())
            self.assertFalse(r["ok"])
            self.assertEqual(r["tabs_closed"], 1)
            owned[1].close.assert_awaited_once()
            browser.close.assert_not_called()
            pw.stop.assert_awaited_once()
            self.assertIsNone(b._browser)

    @staticmethod
    def process(pid):
        proc = Mock(pid=pid, info={"pid": pid, "name": "report.exe"})
        proc.name.return_value = "report.exe"
        proc.is_running.return_value = True
        return proc

    def test_process_name_and_graceful_close(self):
        from ai_computer_control.tools import application as app
        import psutil
        proc = self.process(41)
        proc.wait.side_effect = psutil.TimeoutExpired(1)
        gui, process = Mock(), Mock()
        gui.EnumWindows.side_effect = lambda fn, arg: [fn(hwnd, arg) for hwnd in (1, 2)]
        gui.GetWindow.return_value = 0
        process.GetWindowThreadProcessId.side_effect = lambda hwnd: (9, 40 + hwnd)
        with patch.object(app.psutil, "process_iter", return_value=[proc]), patch.object(app.psutil, "Process", return_value=proc), \
                patch.dict(sys.modules, win32gui=gui, win32process=process), patch.object(app, "os", SimpleNamespace(name="nt", path=os.path)):
            with self.subTest("exact"):
                r = tools["kill_process"](name="report.v2", force=True)
                self.assertIn("No killable", r.get("error", ""))
                proc.kill.assert_not_called()
            proc.reset_mock()
            for args in ({"pid": 41}, {"name": "REPORT.exe"}):
                with self.subTest(args):
                    gui.reset_mock()
                    r = tools["kill_process"](**args)
                    proc.terminate.assert_not_called()
                    proc.kill.assert_not_called()
                    gui.PostMessage.assert_called_once_with(1, 16, 0, 0)
                    self.assertFalse(r["ok"])
                    self.assertEqual(r["running"][0]["pid"], 41)
            self.assertTrue(tools["kill_process"](name="REPORT", force=True)["ok"])
            proc.kill.assert_called_once()

    def test_batch_stops_for_confirmation(self):
        from ai_computer_control.tools import application, batch
        with patch.object(application.psutil, "process_iter", return_value=[self.process(41), self.process(42)]):
            for mode in ("stop", "continue"):
                with self.subTest(mode):
                    steps = [{"tool": "kill_process", "args": {"name": "report"}}, {"tool": "version_info"}]
                    r = asyncio.run(batch._run_batch(steps, mode, 0))
                    self.assertEqual((r["completed"], r["failed"], len(r["results"])), (0, 1, 1), r)
                    self.assertFalse(r["success"])
                    self.assertEqual(len(r["results"][0]["result"]["matches"]), 2)


    def test_wide_and_long_pages(self):
        from openpyxl import Workbook
        import json
        wb = Workbook()
        p = self.root / "wide.xlsx"
        ws = wb.active
        ws["A1"], ws["A2"], ws["XFD3"] = "Qty", 15, 77
        wb.save(p)
        read = tools["excel_read"]
        with self.subTest("later"):
            r = read(str(p), max_rows=2)
            self.assertEqual(len(r["headers"]), 1)
            self.assertEqual(r["range"], "A1:A2")
            self.assertEqual(r["truncated"]["next_range"], "A3:XFD3")
        with self.subTest("wide"):
            r = read(str(p), range="A3:XFD3")
            self.assertLess(len(json.dumps(r)), 60000)
            for _ in range(16):
                if not r["truncated"]:
                    break
                t = r["truncated"]
                self.assertNotIn("next_range", t)     # one row: only the columns still come
                r = read(str(p), range=t["next_columns"])
            self.assertEqual(r["headers"][-1], 77)
        with self.subTest("escaped text"):
            ws["A1"], ws["A2"] = "\\" * 18000, "\\" * 18000
            wb.save(p)
            r = read(str(p), range="A1:A2")
            self.assertLess(len(json.dumps(r)), 60000)
        with self.subTest("long"):
            for row in range(1, 6):
                ws.cell(row, 1, None).value = "x" * 20000
            wb.save(p)
            r = read(str(p), range="A1:A5")
            self.assertLess(len(json.dumps(r)), 60000)
            self.assertEqual(r["truncated"]["next_start_row"], len(r["data"]) + 2)

    def test_single_cell_text_pages(self):
        import json
        from openpyxl import Workbook
        p = self.root / "text.xlsx"
        wb = Workbook()
        text = "中" * 16000
        long = "中" * 18000 + '\\"' * 5000 + "END"
        wb.active.append([text, long, "right"])
        wb.active.append([0, 1, 2])
        wb.save(p)
        read = tools["excel_read"]
        with self.subTest("fits"):
            r = read(str(p), range="A1")
            self.assertTrue(r["ok"], r.get("error"))
            self.assertEqual(r["headers"], [text])
            self.assertIsNone(r["truncated"])
        with self.subTest("continued"):
            r = read(str(p), range="B1:C2")
            self.assertTrue(r["ok"], r.get("error"))
            self.assertEqual(r["truncated"]["next_columns"], "C1:C1")
            self.assertEqual(r["truncated"]["next_range"], "B2:C2")
            parts = []
            for _ in range(5):
                self.assertLess(len(json.dumps(r, ensure_ascii=False)), 24000)
                parts.append(r["headers"][0])
                cursor = r["truncated"].get("next_cell")
                if not cursor:
                    break
                self.assertEqual(cursor, {"sheet": "Sheet", "range": "B1", "cell_offset": sum(map(len, parts)),
                                          "resume_range": "B1:C2"})
                r = read(str(p), **cursor)
            self.assertEqual("".join(parts), long)
            self.assertEqual(r["truncated"]["next_columns"], "C1:C1")
            self.assertEqual(r["truncated"]["next_range"], "B2:C2")
            self.assertNotIn("next_cell", r["truncated"])
            self.assertEqual(read(str(p), sheet=r["sheet"], range=r["truncated"]["next_columns"])["headers"], ["right"])
            rest = read(str(p), sheet=r["sheet"], range=r["truncated"]["next_range"])
            self.assertEqual(rest["headers"], [1, 2])
            self.assertIsNone(rest["truncated"])
        for area, offset in [("B1", -1), ("B1", len(long)), ("B1:C2", 1), ("A2", 1)]:
            with self.subTest(area=area, offset=offset):
                self.assertFalse(read(str(p), range=area, cell_offset=offset)["ok"])

    def test_long_cell_continuation_keeps_its_sheet(self):
        from openpyxl import Workbook
        p = self.root / "sheets.xlsx"
        wb = Workbook()
        wb.active["B1"] = "主" * 32767
        wb.create_sheet("Notes")["B1"] = "中" * 32767
        wb.save(p)
        read = tools["excel_read"]
        r = read(str(p), sheet="Notes", range="B1")
        self.assertTrue(r["ok"], r.get("error"))
        parts = []
        for _ in range(4):
            parts.append(r["headers"][0])
            cursor = (r["truncated"] or {}).get("next_cell")
            if not cursor:
                break
            self.assertEqual(cursor["sheet"], "Notes")
            r = read(str(p), **cursor)
        self.assertEqual("".join(parts), "中" * 32767)
        self.assertIsNone(r["truncated"])

    def test_quantity_headers_stay_numeric(self):
        from openpyxl import load_workbook
        p = self.root / "months.xlsx"
        out = tools["write_excel"](str(p), [["2026-01", "1200", "350"], ["2026-02", "80", "5"]],
                                   headers=["月份", "手机销量", "流水笔数"])
        self.assertTrue(out["ok"], out)
        ws = load_workbook(p).active
        self.assertEqual([c.value for c in ws["B"][1:]], [1200, 80])
        self.assertEqual([c.value for c in ws["C"][1:]], [350, 5])

    def test_identifier_columns_keep_only_what_numbers_lose(self):
        from openpyxl import load_workbook
        p = self.root / "codes.xlsx"
        out = tools["write_excel"](str(p), [["1200", "004", "13800138000", "01E02", "123456789012", "1E10"]],
                                   headers=["SKU", "编号", "手机号码", "货号", "流水号", "code"])
        self.assertTrue(out["ok"], out)
        self.assertEqual([c.value for c in load_workbook(p).active[2]],
                         [1200, "004", 13800138000, "01E02", "123456789012", "1E10"])

    def test_legacy_table_pipe_message(self):
        p = self.root / "pipes.docx"
        r = tools["write_document"](str(p), "TABLE: Item | Note\n| A | x \\| y |")
        self.assertFalse(r["ok"])
        self.assertIn("第 2 行", r["error"])
        self.assertNotIn("escape pipes", r["error"])
        r = tools["write_document"](str(p), "| Item | Note |\n| --- | --- |\n| A | x | y |")
        self.assertIn("escape pipes", r["error"])

    def test_batch_confirmation_keeps_its_message(self):
        from ai_computer_control.tools import batch
        msg = {"ok": False, "needs_confirm": True, "matches": [{"handle": 11, "title": "报告 2"}],
               "message": "2 windows match '报告'. Retry with handle=<handle> from 'matches'."}
        steps = [{"tool": "close_window", "args": {"title": "报告"}}, {"tool": "version_info"}]
        with patch.object(batch, "_tool_map", return_value={"close_window": object()}), \
                patch.object(batch, "_invoke", AsyncMock(return_value=msg)):
            r = asyncio.run(batch._run_batch(steps, "continue", 0))
        self.assertEqual((r["completed"], r["failed"], len(r["results"])), (0, 1, 1), r)
        self.assertIn("2 windows match", r["error"])
        self.assertNotIn("click", r["error"])

    def test_windowless_process_needs_force(self):
        from ai_computer_control.tools import application as app
        proc = self.process(41)
        gui, process = Mock(), Mock()
        gui.EnumWindows.side_effect = lambda fn, arg: [fn(hwnd, arg) for hwnd in (1, 2)]
        gui.IsWindowVisible.return_value = False
        process.GetWindowThreadProcessId.side_effect = lambda hwnd: (9, 40 + hwnd)
        with patch.object(app.psutil, "Process", return_value=proc), patch.dict(sys.modules, win32gui=gui, win32process=process), \
                patch.object(app, "os", SimpleNamespace(name="nt", path=os.path)):
            r = tools["kill_process"](pid=41)
        gui.PostMessage.assert_not_called()
        proc.wait.assert_not_called()
        proc.terminate.assert_not_called()
        self.assertFalse(r["ok"])
        self.assertNotIn("needs_confirm", r)
        self.assertEqual(r["windowless"][0]["pid"], 41)
        self.assertIn("force=true", r["error"])

    def test_render_samples_replaces_its_own_files(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location(
            "render_samples_test", Path(__file__).resolve().parents[1] / "scripts" / "render_samples.py")
        rs = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(rs)
        for make in (rs._docx, rs._xlsx):
            for _ in range(2):
                path = make("business", str(self.root))
                self.assertGreater(os.path.getsize(path), 0)

    def test_empty_rows_count_toward_page_size(self):
        from ai_computer_control.tools import office_read
        from openpyxl import Workbook
        wb = Workbook()
        p = self.root / "gaps.xlsx"
        wb.active["D1"], wb.active["A12"] = "start", "end"
        wb.save(p)
        with patch.object(office_read, "_PAGE_CELLS", 12, create=True):
            r = tools["excel_read"](str(p))
        self.assertEqual(r["range"], "A1:D3")
        self.assertEqual(r["truncated"]["next_range"], "A4:D12")

    def test_split_row_and_following_rows(self):
        from ai_computer_control.tools import office_read
        from openpyxl import Workbook
        wb = Workbook()
        p = self.root / "parts.xlsx"
        wb.active.append(["=1+2", "z" * 60])
        wb.active.append(["end", 7])
        wb.save(p)
        read = tools["excel_read"]
        with patch.object(office_read, "_PAGE_CHARS", 70, create=True):
            r = read(str(p), include_formulas=True)
            self.assertEqual(r["formulas"], {"A1": "=1+2"})
            self.assertIsInstance(r["truncated"], dict)
            self.assertEqual(read(str(p), range=r["truncated"]["next_columns"])["headers"], ["z" * 60])
            self.assertEqual(read(str(p), range=r["truncated"]["next_range"])["headers"], ["end", 7])
            self.assertFalse(read(str(p), range="B2:A1")["ok"])

    def test_formula_types_and_failure(self):
        from openpyxl import Workbook
        from openpyxl.worksheet.formula import ArrayFormula, DataTableFormula
        from ai_computer_control.tools import office_read as reader
        p = self.root / "formulas.xlsx"
        wb = Workbook()
        ws = wb.active
        ws.append(["= 12", "=1+2", ArrayFormula("C1", "=B1*2"), DataTableFormula("D1", r1="A1")])
        ws["A1"].data_type = "s"
        wb.save(p)
        read = tools["excel_read"]
        with self.subTest("types"):
            r = read(str(p), include_formulas=True)
            self.assertNotIn("A1", r["formulas"])
            self.assertEqual(r["formulas"]["B1"], "=1+2")
            self.assertEqual(r["formulas"]["C1"], "=B1*2")
            self.assertIn("D1", r["warning"])
        load = reader._load_workbook_bounded

        def failed(*args, **kwargs):
            return load(*args, **kwargs) if kwargs["data_only"] else (None, "timeout")

        with patch.object(reader, "_load_workbook_bounded", failed):
            r = read(str(p), include_formulas=True)
            self.assertIsNone(r["formulas"])
            self.assertIn("Sheet!A1", r["warning"])

    def test_mixed_line_endings(self):
        p = self.root / "mixed.txt"
        p.write_bytes(b"X\r\nY\nZ")
        self.assertTrue(tools["edit_file"](str(p), "X\r\nY\nZ", "A\r\nB\nC")["ok"])
        self.assertEqual(p.read_bytes(), b"A\r\nB\nC")
        for all_matches in (False, True):
            with self.subTest(all_matches):
                source = b"X\r\nY\r\nX\nY\n"
                p.write_bytes(source)
                r = tools["edit_file"](str(p), "X\nY", "A\nB", replace_all=all_matches)
                if all_matches:
                    self.assertEqual(r["replacements"], 2)
                    self.assertEqual(p.read_bytes(), b"A\r\nB\r\nA\nB\n")
                else:
                    self.assertFalse(r["ok"])
                    self.assertEqual(p.read_bytes(), source)

    def test_append_byte_order(self):
        p = self.root / "append.txt"
        for enc in ("utf-8-sig", "utf-16", "utf-32", "utf-16-be", "utf-32-be"):
            with self.subTest(enc):
                initial = "first\n".encode(enc)
                if enc.endswith("-be"):
                    initial = ("\ufefffirst\n").encode(enc)
                p.write_bytes(initial)
                codec = enc.removesuffix("-be")
                r = tools["write_file"](str(p), "second", encoding=codec, append=True)
                self.assertTrue(r["ok"], r)
                self.assertEqual(p.read_bytes(), initial + "second".encode(enc if enc.endswith("-be") else
                                 {"utf-8-sig": "utf-8", "utf-16": "utf-16-le", "utf-32": "utf-32-le"}[enc]))
                self.assertEqual(p.read_bytes().decode(codec), "first\nsecond")
                self.assertEqual(r["bytes_written"], p.stat().st_size - len(initial))

    def test_truncated_utf8(self):
        from ai_computer_control.tools import web_fetch as wf
        body = ("中文测试" * 20000).encode()
        with patch.object(wf, "_check_url", return_value=None), \
                patch.object(wf, "_fetch_once", return_value=(200, {}, body, None)):
            r = tools["fetch"]("https://example.invalid/")
            self.assertTrue(r["truncated"])
            self.assertEqual(r["content"][:4], "中文测试")

    def test_command_timeout_cleanup(self):
        from ai_computer_control.tools import shell
        import subprocess
        for status, exited in [(1, False), (1, True), (0, False), (0, True)]:
            with self.subTest(status=status, exited=exited):
                child = Mock(pid=91)
                child.poll.return_value = None
                timeout = subprocess.TimeoutExpired("fake", 1)
                child.wait.side_effect = [timeout, 1 if exited else timeout]
                with patch.object(shell, "os", SimpleNamespace(name="nt", SEEK_END=os.SEEK_END, SEEK_SET=os.SEEK_SET)), \
                        patch.object(shell, "system_program", return_value="taskkill.exe"), \
                        patch.object(subprocess, "CREATE_NEW_PROCESS_GROUP", 512, create=True), \
                        patch.object(subprocess, "Popen", return_value=child), \
                        patch.object(subprocess, "run", return_value=SimpleNamespace(returncode=status)):
                    r = tools["run_command"]("echo fake", timeout=1, encoding="utf-8")
                self.assertTrue(r.get("timed_out"), r)
                if status or not exited:
                    self.assertNotIn("tree terminated", r["error"])
                    self.assertIn("91", r["warning"])
                self.assertIs(r.get("tree_terminated"), not status and exited)

    def test_clipboard(self):
        from ai_computer_control.tools import clipboard
        from PIL import ImageGrab
        with patch.object(clipboard.pyperclip, "paste", side_effect=OSError("busy")), \
                patch.object(ImageGrab, "grabclipboard", side_effect=OSError("busy")):
            r = tools["get_clipboard"]()
            self.assertFalse(r["ok"], r)
            self.assertFalse(r.get("empty"))
        with patch.object(clipboard.pyperclip, "paste", return_value=""), \
                patch.object(ImageGrab, "grabclipboard", side_effect=OSError("busy")):
            self.assertFalse(tools["get_clipboard"]()["ok"])

    def test_collision_stops_batch(self):
        from ai_computer_control.tools import batch
        p = self.root / "sales.xlsx"
        p.write_bytes(b"original")
        steps = [{"tool": "write_excel", "args": {"path": str(p), "data": [[1]]}},
                 {"tool": "excel_beautify", "args": {"path": str(p)}}]
        r = asyncio.run(batch._run_batch(steps, "continue", 0))
        self.assertEqual(len(r["results"]), 1)
        self.assertEqual(r["failed"], 1)
        self.assertEqual(p.read_bytes(), b"original")

    def test_text_collision_stops_batch(self):
        from ai_computer_control.tools import batch, filesystem
        p = self.root / "report.txt"
        steps = [{"tool": "write_file", "args": {"path": str(p), "content": "new"}},
                 {"tool": "edit_file", "args": {"path": str(p), "old_string": "original", "new_string": "changed"}}]
        publish = filesystem.replace_with_retry

        def race(*args, **kwargs):
            p.write_bytes(b"original")
            return publish(*args, **kwargs)

        for when in ("publication", "initial"):
            with self.subTest(when), patch.object(filesystem, "replace_with_retry", race):
                if when == "initial":
                    p.write_bytes(b"original")
                r = asyncio.run(batch._run_batch(steps, "continue", 0))
                self.assertEqual(len(r["results"]), 1)
                self.assertEqual(r["failed"], 1)
                self.assertEqual(r["results"][0]["result"]["code"], "file_exists")
                self.assertEqual(p.read_bytes(), b"original")
                self.assertEqual(set(self.root.iterdir()), {p})

    def test_record(self):
        from ai_computer_control.tools.record import _events_to_steps
        events = [(0, "key", {"key": "ctrlleft"}), (.1, "click", {"x": 5, "y": 8, "button": "left"}),
                  (.2, "keyup", {"key": "ctrlleft"})]
        steps = _events_to_steps(events)
        self.assertEqual([s["tool"] for s in steps], ["key_down", "mouse_click", "key_up"])
        self.assertEqual(steps[0]["args"]["key"], "ctrlleft")
        self.assertEqual(steps[0]["args"], steps[-1]["args"])



if __name__ == "__main__":
    unittest.main()
