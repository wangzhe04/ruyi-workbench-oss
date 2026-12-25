# L1 · 青花, quiet porcelain

Laid over `../S` without touching it: open any page of S with `?look=../L1/look.css`, dark with `&theme=dark`. No place and no word was changed; `look.css` sets variables and adds the few forms named below.

**The idea.** Blue-and-white ware is a white body, one cobalt in several dilutions, and rings painted on the wheel, usually two together: one full, one fine. That pair is Ruyi's own sign here.

1. **The pair of lines says "you are here", and nothing else.** Under the open view, under the open half on the right, under 设置 while one is there, around the box in which one writes, around the first page like the rim of a plate. A row chosen in a list only gets a wash of blue. (I tried the pair upright in the row: it looked like a pause sign and is out.)
2. **A touch of gold says "it is your turn", and nothing else.** The dot in the list, above the box, at the question, beside the steward. Everything one can press is blue, so 等你 itself is ink, not blue.
3. **One cobalt, five waters.** Ink, blue, second text, lines and washes come from one hue; there is no neutral grey. The page is a paper white with a trace of warmth, which keeps the blue quiet. Red is the iron red of the kilns, for failure and for what cannot be undone.
4. **White instead of columns.** List, talk and right side are the same white, parted by one hairline. A wash lies only under your own words, results, choices and what is chosen. Only what floats has a shadow.
5. **Bold means "something here is for you", a name or a heading.** Blue words and the blue button are of normal weight; colour is enough.

## Type
| | Font | Size / line |
|---|---|---|
| Talk, box | Segoe UI Variable Text for Latin and figures, Microsoft YaHei UI for Chinese | 15 / 27 px |
| List, menus, right side | the same | 14 / 21 px in list and menus, 14 / 25 px on the right (list 13 below 1000 px wide) |
| Times, hints, words under the box | the same | 12 px |
| The one large sentence of a page; the steward's greeting; title of a paper | Song: Noto Serif SC 600 | 30 / 22 / 19 px |

- Weights 400 and 700 only, because YaHei has no more; Song never below 19 px.
- Noto Serif SC is on this machine but I did not check older ones. Without it the sentence falls back to SimSun with Cambria for Latin (`x-fallback-simsun*.png`, drawn without Cambria): thinner, still in character.
- A thin space between Chinese and Latin or figures comes from the browser (`text-autospace`), never inside a file name. Older engines simply leave it out. Figures have equal width and stand at the right.
- A table has three lines, as in a good book, and no grid.

## Signs
Gold dot: waits for you. Ring turning: runs. Brush tick: finished, not seen. Red cross: failed. Always with the word beside it.

Mark and steward are **C2**, as the maintainer decided (BRIEF.md, 13:50), recoloured to the blue of the page. The steward stands in the margin beside his last word: at rest with the gold dot when something waits, bent over a line when others work, with a red mark when something failed and nothing waits. The dot is the stand-in the brief asks for until `mark3` is there. Below 1000 px he is 22 px high and without the dot; the dots under him say it.

## Movement
| What | How long | Why |
|---|---|---|
| Colour under the pointer | 100 ms | an answer at once |
| The pair is drawn from left to right | 220 ms | shows where one has gone |
| The second line settles around the box | 200 ms | the box is listening |
| Card, line above the box, menu, right side | 200 ms, a few pixels from where they belong | shows where it came from |
| The gold dot beside the steward | 260 ms, once | something has become your turn |
| The ring | 2.4 s a turn | a potter's wheel; it must be bearable for hours |

Nothing else moves, the steward never by himself. With reduced motion only the ring turns, in 6 s.
For the builder: the pair under 管家 / 工作台 is animated only while the pointer is on it, because the drawing rebuilds the whole list on each change.

## Checked
`tools/shoot.js` makes the pictures, `tools/probe.js` measures (17 pages, both themes, 1,318 pieces of text each).
- Lowest contrast of text: 4.83 light, 4.93 dark, both at the time in the chosen row. The edge of the gold dot has 3.9 : 1 on the page, the fill alone 2.2, therefore the edge.
- Title, table, files, box, words and row keep their pixel when the box gets the focus and when the right side opens.
- No button or name is cut at 1440, 900 and 960 px (150 %).

## Weak
- Blue and white is the calmest answer and the least surprising one; the pair of lines, the gold and the Song sentence have to carry the character.
- With all columns white, list and talk are parted by a hairline only. On a poor screen that line is faint.
- Small text is still 12 px. At 14 px the menus and the right side wrap a little earlier than in S.
- The pair under a word is close to an ordinary tab underline when one sees it alone.
- In the first-start help the plate is hidden, because the text would touch its rim.
- Judged on pictures by me, not by a person after six hours.
