# Workbench 3.3: naming and offering the scan component

Toolbox session, 2026-12-25. Read from `int/3.3` 59d9112f3 through git. Paths without a folder in front are below `ruyi-workbench/`.

## State: all eight points are done
Branch **`claude/w33-scan-offer`** (`本机实测目录/w33-offer`), from `int/3.3` d436f6763, with `claude/w33-scan` merged in; commits 0851d286e and 4fcc5560a; in `int/3.3`.

Points 5 and 8: branch **`claude/w33-scan-words`** (`本机实测目录/w33-scan-words`), from `int/3.3` 93ad40681, four commits, last 13e2046ae; local. Merges without conflicts with `int/3.3` 3e3219fe1; make `facts.json`, the module graph and `server.js` again after the merge.
- `file_read` names the pages of a PDF without text and says who can read them. `scan_read` is named only while the component is switched on. A model without vision learns what to tell the user when it is not, but not because of one blank page.
- `file_search` puts scans first in the list of what was not searched, and lists PDFs whose pages are mostly scans behind a cover with words (`most_pages_have_no_text`). They used to count as searched.
- Under privacy protection a scan is refused, not returned empty. The refusal names the component, too. Most office PDFs get the same refusal for their embedded fonts, so the sentence speaks of scans only as a possibility.
- The steward has no `scan_read` and learns that a thread can read the scan.

**For the 3.4 file search (`claude/w34-file-search`):** it rewrites `searchDocuments`, so three places have to be carried over by hand: the rows `most_pages_have_no_text`, scans first in `documentsNotSearched`, and the sentence "Most likely scans". `dev-harness/unit/scan-text-hints.test.js` turns red if one is lost.

Left as it is: a PDF that is exactly half scans counts as searched without a word; the steward gets no reason when a signed scan is refused; a mixed Word or PowerPoint file with pictures of text is not named.

What came on top of the list:
- **The model did not see the component.** In the usual tool mode the table held none of its tools, so a model could take it for not installed. A request about scans now has `scan_read`, `scan_status` and `scan_text` in its table from the start (`app/src/07-autonomy.js`, beside the rule for the voice). The playbooks tell the model to search for `scan_read` before it says that there is none.
- PDFs that `file_read` refuses (over 50 MB, no Python in Slim) go to the component.
- `scan_read` takes up to 50 files, 300 pages together: one question per folder. Tried in the real code: `scan_read` asks, `scan_status` and `scan_text` do not, in plan mode `scan_read` is blocked. The same with privacy protection on.
- The sentence that recognition is "most accurate" is gone: the figures come from drawn pages.

**Order of release:** the page of the add-ons, the guides and the READMEs name the scan component and the component manager. The component has to be published before or together with Ruyi 3.3.

Not tried: a real language model running the playbooks; how the question to the user looks with 50 paths.

---

The list as it was accepted:

**Name:** 扫描件识字 / Scan text (id `scan-text`, tools `scan_read`, `scan_status`, `scan_text`, `scan_cancel`).

**What the workbench does already, without any change:** a registered component appears under Settings → Tools & integrations → Add-ons with its name, what it stores, that nothing leaves the computer, and its licences. Its tools reach the model through the tool directory. This part is generic, `audio-notes` is not named anywhere either.

**What is missing:** nobody who has a scan in front of them learns that the component exists, and nobody learns from the program or the guides that there is a component manager.

## Must be in 3.3

| # | What | Where | Size | Who else is on the file |
|---|---|---|---|---|
| 1 | **Merge `claude/w33-scan`** (5d0716168, 8f2a8c619). It is **not** in `int/3.3`. The playbook then uses the component, no longer requires desktop control, and says once what the component would give | `resources/playbooks/ocr-scan.json`, 4 locale files, 3 tests | done; merges without conflict today | locale files: nearly every open branch, but other lines |
| 2 | The guides say that scans need desktop control. Wrong as soon as 1 is in | `docs/manuals/USER-GUIDE_CN.md` 133–136, `USER-GUIDE_EN.md` 149–152 | 2 sentences each | EN: `w33-page-rest` |
| 3 | Say where components come from: component manager, link to the releases page | the empty state and the hint of the add-ons page (`settings.toolbox.empty` 5798, `settings.toolbox.pageHint` 5797), guides CN 229 / EN 253, `README.md` 407 / `README_EN.md` 401 | 4 locale files, 4 documents | `provider-settings.js` (only if the link becomes a button): `w33-old-panel`, `w33-page-rest`, `w33-removal`, `w33-slice-5`. README: many |
| 4 | **Permission of the tools.** Tools of a component count as "runs something" unless named, so reading the state and the text asks for approval as well. `scan_status` and `scan_text` only read: give them `read`, as `motion_plan` has | `app/src/07-autonomy.js` 623, table `TOOLBOX_TOOL_TIERS`, a test beside the ones for kimodo | 1 line + test | none |

`scan_read` stays as it is on my proposal: it starts work and writes text into the component's own folder. In the careful mode that means one question per file, so a folder of 30 scans asks 30 times. **Decision for you:** either accept that, or let `scan_read` take several files, which I would do in the component (toolbox, not workbench).

## Should be in 3.3 (small, each in a sentence the model reads)

| # | What | Where | Who else |
|---|---|---|---|
| 5 | The file search names scans that it could not search, and only offers `as:"image"`. Add `scan_read` | `app/src/12-tool-dispatch.js` 2775 (`documentsHint`) | `w33-search-groups` works in this file |
| 6 | "PDF 文本汇总" sets scans aside as 疑似扫描件 and says no next step, although the guide promises one (CN 130). With the component it can read them; without it, it names the playbook 扫描件 OCR 转文字 | `resources/playbooks/pdf-summarize.json` | none |
| 7 | The skill for documents knows only OCR by desktop control | `resources/plugins/ruyi-offline/offline-toolkit/skills/document-workflow/SKILL.md` 20 | none |
| 8 | `file_read` returns "## Page 1" with nothing below it for a scan. Say it: this PDF has no text. **Not** in `native-file-read.py`: its checksum is pinned (13be). In the place that hands out the result | `app/src/12-tool-dispatch.js` around 2090 | `w33-search-groups` |

## Later (not 3.3)

- **Pictures in the chat for a model that cannot see** go through the OCR of Windows without a word (`app/src/13b-api-domain-routes.js` 1014–1032). On drawn pages that read 60 % of the key figures, the component all of them. Using the component needs waiting for a job and a visible state, so 3.4. In 3.3 at least the mark "read by the text recognition of Windows, please check figures" would be honest.
- **Card with the checks:** the card under an answer knows only motion, speech, video and asset (`public/js/chat-render-primitives.js` 117). A receipt of a scan gets no line. The model is told about stamps and doubtful places in the text of the result, so nothing is lost.
- **Knowledge library (3.4):** scans are the documents it cannot index today.

## Nothing to do
- Results: the component keeps its text in its own folder, which the workbench does not open from an answer. The playbook writes the result into the user's folder, so there is a file to open.
- Privacy protection: a component that says that nothing leaves the computer stays available, and the add-ons page says that it stores text unencrypted. The same as for `audio-notes`.
- Counts in `facts.json`: no new tool of the workbench, no new playbook.

## Sentences

| # | Chinese | English |
|---|---|---|
| 2 | 把扫描件和照片里的文字读成可编辑的文本。装上可选组件**扫描件识字**后读得最准，也能直接读扫描版 PDF；没有它，图片用桌面控制识别，扫描版 PDF 由能看图的模型转写。表格只读成一行行文字，数字请对照原件。 | Reads the text in scans and photos. The optional component **Scan text** reads it most accurately and also takes scanned PDFs. Without it, pictures go through desktop control and scanned PDFs through a model that can see. Tables come as lines of text; compare figures with the original. |
| 3, empty state | 还没有发现任何扩展组件。本地语音识别、长录音转写、扫描件识字等，用「如意组件管理器」安装，装好后会自动出现在这里。 | No add-on components found yet. Local speech recognition, long recordings, text from scans and more are installed with the Ruyi component manager and then appear here automatically. |
| 3, guides | 可选组件用「如意组件管理器」安装：从 [ruyi-toolbox 的发布页](https://github.com/wangzhe04/ruyi-toolbox/releases)下载，解压后双击「组件管理器.cmd」。装好后重新打开如意。 | Optional components are installed with the component manager: download it from the [releases of ruyi-toolbox](https://github.com/wangzhe04/ruyi-toolbox/releases), extract it and double-click `组件管理器.cmd`. Then reopen Ruyi. |
| 5 | | …or file_read them (as:"image" for a scanned PDF, or scan_read if the tool list has it; …) |
| 6 | 大部分页都没有文字（多半是扫描件）：工具清单里有 scan_read 就用它读，并注明「由扫描件识字读出，数字请核对」；没有就记为「疑似扫描件」，在总览末尾提醒我用任务「扫描件 OCR 转文字」。 | (the prompt of this playbook is Chinese only) |
| 7 | 扫描 PDF 或图片：工具清单里有 scan_read 就先用它；没有再走 OCR。 | |

The sentence about the component manager should go out only when `scan-text` is really published, otherwise 扫描件识字 is named and cannot be found.

## Tests and gates that will ask
- `dev-harness/i18n.static.e2e.js`: same keys in both languages, `public/locales` identical to `docs/i18n/locales`.
- `unit/playbook-capability-claims.test.js`: tools named in a playbook must be known; `claude/w33-scan` adds the scan tools there, 6 uses the same list.
- `dev-harness/privacy-m1/egress/manifest.json` 1009 and 1986 hold a fingerprint of `ocr-scan.json`. It is a reminder to look again; not checked whether a gate turns red.
- `server.js` has to be built again after 4, 5 and 8.

## How I would check it afterwards (toolbox session)
1. `scan-text/scripts/verify-workbench.cjs` against 3.3: tools visible, a scan read, also with privacy protection on.
2. Watch one model use the playbook, with and without the component. Nobody has done that yet.

## Order
1 and 4 first (they touch nothing others work on). 2, 3, 6 and 7 together in one small branch. 5 and 8 after `w33-search-groups` is merged. About half a day in all, most of it waiting for tests. I change nothing in the workbench before you say so.
