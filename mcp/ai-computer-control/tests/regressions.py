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

    def test_M1(self):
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
                    before = p.read_bytes()
                    args = ["Sheet", "bar", "A1:B2", "units"] if action == "excel_chart" else []
                    out = tools[action](str(p), *args)
                    self.assertTrue(out.get("success"), out)
                    edited = Path(out["output_path"])
                    if cached:
                        self.assertNotEqual(edited, p)
                        self.assertEqual(before, p.read_bytes())
                        self.assertIn("旧价!C1", out["warning"])
                    else:
                        self.assertEqual(edited, p)
                    check = load_workbook(edited, rich_text=True)["旧价"]
                    self.assertIsInstance(check["A1"].value, CellRichText)
                    self.assertTrue(check["A1"].value[0].font.strike)
                    self.assertEqual(check["B1"].value[1].font.vertAlign, "superscript")
                    self.assertEqual(check["C1"].value, "=6*7")

    def test_M1_embedded(self):
        from openpyxl import Workbook
        p = self.root / "objects.xlsx"
        wb = Workbook()
        wb.active.append(["Qty"])
        wb.save(p)
        with ZipFile(p, "a") as z:
            z.writestr("xl/embeddings/oleObject1.bin", b"original")
        before = p.read_bytes()
        r = tools["excel_beautify"](str(p))
        self.assertTrue(r["ok"], r)
        self.assertIn("嵌入", r.get("warning", ""))
        self.assertEqual(before, p.read_bytes())

    def test_M2(self):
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

    def test_M3(self):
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

    def test_M3_pasted(self):
        from openpyxl import load_workbook
        p = self.root / "pasted.xlsx"
        r = tools["write_excel"](str(p), [["01E02", "note\x07"]], sheet_name="清单")
        self.assertTrue(r["ok"], r)
        self.assertEqual(load_workbook(p).active["A1"].value, "01E02")
        self.assertIn("清单!B1", r["warning"])

    def test_M4(self):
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
        self.assertEqual(before, p.read_bytes())

    def test_M5(self):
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

    def test_M6(self):
        for name, action, data in [("report.docm", "write_document", "draft"), ("book.XLSM", "write_excel", [[1]])]:
            with self.subTest(name):
                p = self.root / name
                p.write_bytes(b"existing")
                out = tools[action](str(p), data)
                self.assertFalse(out["ok"])
                self.assertIn(name, out["error"])
                self.assertEqual(p.read_bytes(), b"existing")


    def test_M6_existing(self):
        for name, action, data in [("report.docx", "write_document", "draft"), ("sales.xlsx", "write_excel", [[2]])]:
            with self.subTest(name):
                p = self.root / name
                p.write_bytes(b"original")
                r = tools[action](str(p), data)
                self.assertTrue(r["ok"], r)
                self.assertEqual(p.read_bytes()[:8], b"original")
                self.assertIn(name, r["warning"])
                self.assertEqual(Path(r["output_path"]).parent, self.root)

    def test_M7(self):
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
            with patch.multiple(b, _AVAILABLE=True, _browser=browser, _backend="cdp", _page=None,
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

    @staticmethod
    def process(pid):
        proc = Mock(pid=pid, info={"pid": pid, "name": "report.exe"})
        proc.name.return_value = "report.exe"
        proc.is_running.return_value = True
        return proc

    def test_M8(self):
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

    def test_S1(self):
        from ai_computer_control.tools import application, batch
        with patch.object(application.psutil, "process_iter", return_value=[self.process(41), self.process(42)]):
            for mode in ("stop", "continue"):
                with self.subTest(mode):
                    steps = [{"tool": "kill_process", "args": {"name": "report"}}, {"tool": "version_info"}]
                    r = asyncio.run(batch._run_batch(steps, mode, 0))
                    self.assertEqual((r["completed"], r["failed"], len(r["results"])), (0, 1, 1), r)
                    self.assertFalse(r["success"])
                    self.assertEqual(len(r["results"][0]["result"]["matches"]), 2)


    def test_S2(self):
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
                r = read(str(p), range=r["truncated"]["next_range"])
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

    def test_S2_gaps(self):
        from ai_computer_control.tools import office_read
        from openpyxl import Workbook
        wb = Workbook()
        p = self.root / "gaps.xlsx"
        wb.active["D1"], wb.active["A12"] = "start", "end"
        wb.save(p)
        with patch.object(office_read, "_PAGE_CELLS", 12):
            r = tools["excel_read"](str(p))
        self.assertEqual(r["range"], "A1:D3")
        self.assertEqual(r["truncated"]["next_range"], "A4:D12")

    def test_S3(self):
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

    def test_S4(self):
        p = self.root / "mixed.txt"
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

    def test_S5(self):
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
                self.assertEqual(p.read_bytes().decode(codec), "first\nsecond")
                self.assertEqual(r["bytes_written"], p.stat().st_size - len(initial))

    def test_S6(self):
        from ai_computer_control.tools import web_fetch as wf
        body = ("中文测试" * 20000).encode()
        with patch.object(wf, "_check_url", return_value=None), \
                patch.object(wf, "_fetch_once", return_value=(200, {}, body, None)):
            r = tools["fetch"]("https://example.invalid/")
            self.assertTrue(r["truncated"])
            self.assertEqual(r["content"][:4], "中文测试")

    def test_S7(self):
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
                self.assertEqual(r["tree_terminated"], not status and exited)

    def test_clipboard(self):
        from ai_computer_control.tools import clipboard
        from PIL import ImageGrab
        with patch.object(clipboard.pyperclip, "paste", side_effect=OSError("busy")), \
                patch.object(ImageGrab, "grabclipboard", side_effect=OSError("busy")):
            r = tools["get_clipboard"]()
            self.assertFalse(r["ok"], r)
            self.assertFalse(r.get("empty"))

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
