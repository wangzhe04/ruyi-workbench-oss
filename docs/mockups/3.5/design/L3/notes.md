# L3 · 墨

A look laid over structure S. 25 December 2026. Nothing in S and nothing in the repositories was changed. Start with `index.html`; or open any page of S with `?look=../L3/look.css&theme=dark`. All in one view: `board-dark.png`, `board-light.png`.

**The idea: 起笔重，收笔轻.** The mark C2 is one stroke: it begins full and runs out thin. Everything on the page is made the same way. A page has one large sentence, an answer begins large, a row begins dark and ends pale, the line under what is open tapers, the ring that runs fades out behind itself.
**And one drop of gold.** The page has ink, paper and nothing else, as an old ink stick has only its gold. Gold says one thing: it is your turn.

## Principles

1. **One large sentence.** 30 px bold, at most once in a talk: what is asked, what will be deleted, what failed, "你回来了。两件等你". If nothing needs you, nothing on the page is that large.
2. **An answer opens with its result.** Its first paragraph is 20 px. This holds for every answer, old and new, so nothing shrinks or grows when the talk goes on.
3. **Rank by strength of ink, not by colour or frame.** Five strengths: 焦 (large sentence, bold, first button), 浓 (text), 重 (beside it), 淡 (times), 清 (lines). In the list what needs you is darkest, what runs is dark, what is done is pale.
4. **Gold only for "your turn"**: the dot, in the dark theme also the word 等你, and the caret. Never a surface, never a button. In the light theme gold is too weak for a word, so there the word is ink.
5. **Red only for "failed", "cannot be got back" and "time is running out"**, always with its word.
6. **The stroke means: this is the one that is open or chosen.** Under 管家 or 工作台, under 过程 or 成果, under the chosen strength of thinking or option in the settings. Nowhere else.
7. **A word that acts is underlined by a thin even line**; the one first button is solid ink, in the dark solid white. Without colour the form has to say it.
8. **A table has three lines**, strong, thin, strong, as in Chinese printed books. No grid.
9. **Dark is drawn first.** Three nearly black grounds with a breath of the mark's blue: list, talk, what lies on top. White is `#f6f7fa`, text `#d6d9e1`; neither pure white nor pure black, so that letters do not glare after hours.

## Type

- Latin and figures: Segoe UI Variable Text, for the large sentence Display (Windows 11), Segoe UI (Windows 10). Chinese: Microsoft YaHei UI. Code: Cascadia Mono, Consolas, with YaHei behind them, so NSimSun never appears. No downloads.
- Sizes and line heights: 30/40, 20/32, 16/28, 14/20 (24 for reading on the right), 12/18 to 20. Two weights, 400 and 700, because YaHei has no others that count here.
- Between Chinese and Latin or figures the browser puts a small gap (`text-autospace`), never in file names, commands or what one types. An older engine leaves the gap out and nothing breaks.
- Corners 4 and 8, as Windows 11 has them. Rows 32.

## Signs

| Sign | Means |
|---|---|
| gold dot | waits for you |
| ring, open and fading | runs |
| brush tick, ink | finished, not yet seen |
| red cross | failed |
| tapering stroke under a word | open or chosen |

## Mark and steward

C2, as the maintainer decided (BRIEF.md), not the one the art director recommended. Form unchanged, colour is the ink of the page: `mono.svg` is part of C2, a one-colour steward is my step. The blue tile stays for taskbar and tray. The steward stands once, in the margin beside what he says; in windows up to 1120 px small beside his name. "Waits for you" is C2 at rest with a gold dot, until mark3 has the new drawing; then change one line in `tools/figures.js`.

## Movement

| What | How long | Why |
|---|---|---|
| pressed | 0 ms | the hand gets its answer at once |
| pointer over something | 80 ms | soft, not late |
| menu, card, line that knocks: up by 8 px; right side: from the right | 160 ms | shows where it belongs |
| stroke under 过程 / 成果 is written from left to right | 240 ms | says which word opened the side |
| ring | one turn in 1.6 s | the only thing that moves by itself |

The figure does not move. Text that arrives does not fade in. With "reduce motion" all ways are 0 and the ring turns once in 4 s.

## Checked

- Contrast of every text on the drawn pages, by script, in 27 page states and both themes: at least 4.64. Placeholders, from the values: 5.7 and more. Text in the dark 12.9, large sentence 17.
- Title, answer, table, files, box and rows keep their pixel when the right side opens, changes its half and closes, and when a question is answered: 900, 1440, 1920 px.
- Nothing is cut except one long name in the list at 900 px and at 150 %.
- The talk is higher than in the neutral look: 642 against 612 px for the finished answer, 1098 against 1046 for the long talk (5 %).

## Weak points

1. The blue is gone from the window. Who knows Ruyi by its blue meets it only in the icon. If that is too much, set `--c-accent` and `--c-on-accent` back to the blue: first button, send and switch turn blue, the rest holds.
2. The large first paragraph needs answers that begin with a short result. With five lines at 20 px it becomes loud. The instructions to the model must ask for it, or long first paragraphs must stay at 16 from their first word on.
3. In the light theme the gold dot has only 2.2 : 1 against the list; a darker gold turns brown. The bold name and the word 等你 carry the meaning there, and "finished" and "waits" differ by sign and word alone.
4. Five sizes of type; S had three to four.
5. At 100 % scaling YaHei Bold in 14 px looks a little clogged, worst in the dark. That is the font.
6. The masks and `:has()` need a current WebView2. Not tried in the program's own window, nor on Windows 10, nor by a person for six hours.

`tools/shoot.js <scratch>` makes the pictures and the checks, `tools/figures.js` writes the figures of C2 into `look.css`, `tools/sheet.py` the boards.
