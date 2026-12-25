# Tables from scans: two blind tests for 3.4 (toolbox session, 2026-12-25)

**Both blind tests miss the line. Tables should stay lines of text in 3.4.** The grid is solved on drawn pages, and no plain figure was wrong without a warning. What is still wrong unnoticed are single dashes, the character "一", a signature, a date and the words of a stamp.

**The line, fixed before:** no cell wrong without a warning, and at least 95 % of the cells right in the tables that are read.

| | December 24, 30 pages | First test, 30 new pages | Second test, 30 other new pages | Both new tests |
|---|---|---|---|---|
| Closed tables read | 14 of 35 | 31 of 34 | 33 of 35 | **64 of 69** |
| Rows and columns right in the tables read | 13 of 14 | 31 of 31 | 33 of 33 | **64 of 64** |
| Cells right in the tables read | 97.4 % of 1,397 | 95.9 % of 2,275 | 97.9 % of 2,705 | **97.0 % of 4,980** |
| Wrong cells without a warning (line: none) | 37 of 37 | 2 of 94 | 6 of 57 | **8 of 151** |
| Plain figures wrong without a warning | 6 of 535 | 0 of 1,127 | 0 of 848 | **0 of 1,975** |
| Open tables read although they should be refused | 0 of 5 | 0 of 5 | 0 of 5 | **0 of 10** |
| Right cells with an unnecessary warning | 0 | 9 % | 11 % | 10 % |

## The eight cells
| Test | On the page | Read as |
|---|---|---|
| 1 | the date 7/7 | 717 |
| 1 | a signature in an empty cell | NN |
| 2 | 一 (one), twice | a dash |
| 2 | a dash, three times | nothing |
| 2 | 应付合计 under a stamp | 应付合计现金收讫, with the words of the stamp |

The two cells with 一 come from the correction after the first test: a single stroke alone in a cell was taken for a dash. The helper had named this risk before the second run.

## How it was done
- One helper drew both sets and froze them with digests. The helper who wrote the program never saw a set before it was read, and neither did I.
- The code was frozen as well: 82b68e6 for the first test, 6ee6e18 for the second (branch `claude/scan-tables-2`, folder `本机实测目录/tb34-tables`, not pushed). Each set was read once.
- Two fields that the scorer only prints were missing in the new output. I made them optional after the first run; the counting did not change.
- Pages, truth, readings and counts: `本机实测目录/tb34/tables`.

## What I recommend
1. **3.4:** no promise about tables. Scan text goes on giving lines of text and says so.
2. **Next round, about three hours of helpers:** mark every single stroke instead of deciding, mark ink in a cell that was read as empty, mark every cell that a stamp touches. Then a third set of pages.
3. **Before any promise: real scans from the user.** Everything here is drawn.

**Time:** about 20 s a page on the full computer. Text alone takes 5 to 9 s there.
