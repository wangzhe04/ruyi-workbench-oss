# L4 · 青墨

青花 and 墨 in one look, with a little more air. 25 December 2026. It lies over `../S`, which was not changed; nothing in the repositories was changed.
Look at `../board-look4.png` (青花, 墨 and 青墨 side by side) and click through `../sample2.html` (青墨 is the first of four looks there).

## Principles
1. **One blue, two meanings.** `#1d48b4` (dark `#8fb0f7`) says "this takes you on" (the first button, the words 回答, 去看, 用 Word 打开) or "you are here" (the pair of lines under a word, the wash behind the open row). It is never used for a state: ring and tick are ink. Only the mark and the steward also wear it. Secondary things to press (搜索, 撤销, 设置) are grey words, as in S.
2. **What one reads is ink, in four strengths**: large sentence, text, beside it, times. A row begins dark and ends pale.
3. **An answer begins with one large sentence** (20 px, normal weight, full ink), but only if the first sentence fits on one line: at most 30 characters, a Latin letter or figure counts half. A word like 好。 takes the next sentence with it. Longer first sentences stay in the normal size.
4. **What is asked of you is larger still** (24 px, bold), so on a page with a question the question wins, not the answer above it.
5. **Gold only for "your turn"**, red only for "failed" and "cannot be got back".
6. **White porcelain, no frames.** The list and the right side are one breath cooler than the talk, with a hairline; in the dark three grounds and no line. A table has three lines.
7. **Headings are sans-serif.** From the pictures of 青花 at 22 and 30 px: 宋体 looks thinner than the ink beside it, and on a Windows without Noto Serif SC it falls back to SimSun, thinner again.

## What comes from which
| 青花 | 墨 | New |
|---|---|---|
| white ground, the blue, the pair of lines, the rings on the first page, the gold dot with its edge, the brush tick (now ink), the double line around the box | ink in strengths, the large first sentence, the fading ring, table lines, the three dark grounds, sans-serif headings, steps of 4 px | the limit for the first sentence, 38 characters a line, all distances, the words left out; no blue row in the list while the steward is open and nothing stands beside him |

## Numbers, at 1440 × 900
| | 青花 | 墨 | 青墨 |
|---|---|---|---|
| Characters on the screen, 做完一件 with the result open | 527 | 527 | 506 |
| the same, result closed | 371 | 371 | 358 |
| 回来看管家 | 339 | 339 | 332 |
| 首次打开 | 132 | 132 | 132 |
| Reading text, size / line | 15 / 27 (1.8) | 16 / 28 (1.75) | 16 / 29 (1.81) |
| Characters in a full line | 45 | 42 | 38 |
| Characters if the talk were full of text (calculated) | about 1190 | about 1070 | about 930 |
| Row in the list | 32 | 32 | 36 |
| Threads visible in the list (this example has 11) | 11 | 11 | 11, with room for about 2 more |
| Row of a table in the talk | 33 | 36 | 35 |

A character is a Chinese character, or one Latin word or number (`../../tools/measure.js`). Between paragraphs there are 20 px (S: 12). So the air comes mostly from distance and shorter lines (13 to 22 % less text on a full page); only 2 to 4 % comes from words left out.
In windows lower than 800 px, rows and buttons go back to 32 px so that the list does not lose lines.

## Words left out
All of them by `look.css` alone, in its last block but one; delete a line there and the words are back.
| Words | Where | Why |
|---|---|---|
| the folder, "销售周报" | beside the title of the thread (window wider than 1000 px) | the group in the list names it |
| the time of a quiet thread, "08:30", "昨天", "周二" | list | comes when one points at the row or reaches it by keyboard |
| "等了 12 分钟" | line above the box | stands in the list behind 还有 N 件; "还剩 28 秒" stays |
| "你离开了 3 小时" | above "你回来了" | nearly the same thing twice. The length of the absence is lost: say if it is missed |
| "两页，新做的" | list of files on the right, workbench only | stands beside the same name in the talk |
| "撤销" in each line | files of the last answer | comes when one points at the line; 全部撤销 stays. On a touch screen it always shows |

## What the program has to do
Put the first sentence into `<span class="lead">` and the rest of the paragraph into `<span class="rest">`, by the rule in principle 3. `sample2.html` does it (function `leads`). The pages of S do not, so there every answer begins in the normal size.

## Checked
- 17 states in both themes, 2,316 pieces of text: none under 4.5 : 1, no button or name cut.
- Clicked in `sample2.html`: changing the look, dark, 打开, 过程, answering another thread from the card. No errors.
- Looked at by eye in four rounds at 1440 px, once at 900 px. Windows at 125 and 150 % and English were not looked at.

## Weak
- The words on the screen are hardly fewer. If it still feels full, the next step is the structure (做了 6 步, 2 件在跑, 管家可代批), not the look.
- The finished answer with table and two files just fills the 900 px (one pixel over). Longer answers scroll earlier than before.
- 撤销 in a line is now found only by pointing at it, which is less friendly to newcomers.
- The first sentence is cut at the first 。！？ by a simple rule; what a model writes in lists or headings has not been tried.
- In the narrow window the steward is 24 px high and his look upward can hardly be seen; the gold dot says it.
- Light, the list and the talk are parted by a hairline and a very slight tone; on a poor screen that is faint.

## Files
`tools/look-src.css` is the source; `node tools/build.js` writes `look.css`, `pic/` and `../sample2.html` (reads `../sample.html` only, so run it again if that one changes). `tools/shoot.js`, `tools/check.js`, `tools/board.js` make the pictures, the checks and the board. `board-src/` holds the pictures the board uses.
