# L2 · 晨光

**哪儿亮着，哪儿等你.** There is one lamp in the program, a small gold sun. It stands beside whatever waits for you, and its light falls on that thing and on nothing else.

`look.css` lies over the pages of S: open any of them with `?look=../L2/look.css`, and `&theme=dark` for night. `parts.html` shows type, signs, buttons, figures and colours on one page. Pictures of the states 1, 2, 3 (three of them), 5, 7 and 8 are here in light and dark; further states and other window sizes are in `more/`.

## The principles

1. **Two colours, two owners.** Blue is Ruyi: the mark, the steward, what runs, what is done, what you press. It is the blue of the mark, `#2050c8`. Gold is only light, never a button and never an ornament. It is the gold of the dot beside the steward C2.
2. **The light has rings.** Three rings round the sun, each paler than the one before, with a clear edge and no blur. In a line of the list there is room for the sun and its rim only. On the question itself, and on the first page, the rings spread.
3. **No outlines.** A thing is told from its ground by the light on it: a white sheet on a warm ground, with a brown shade. What you chose is a sheet that was taken into the light. List, talk and right side have no wall between them; the ground runs from shade into light and out again.
4. **Quiet when nothing waits.** Without a waiting thing the page is warm white with a little blue. This is the state for the six hours.
5. **At night it is the same lamp,** now the only one that burns. The dark is a warm grey, not black, and the quiet words grow lighter where the light falls.
6. **One steward on a page:** beside his last sentence, on the first page, and where nothing is there yet. Never as decoration beside work.

## Type

| | |
|---|---|
| Large sentences: 30 px pages, 20 px questions, his greeting, the title of a document | **等线 (DengXian) Bold**, line height 1.4. Rounder and airier than YaHei |
| Everything one reads | **微软雅黑 (Microsoft YaHei UI)** with Segoe UI Variable, on Windows 10 Segoe UI, for Latin and figures |
| Sizes | 16 text, 14 list, menus and buttons, 13 times and notes. Nothing below 13. The neutral look has 15, 13 and 12 |
| Line height | 1.75 text, 1.55 menus. 42 characters in a line |
| Weights | 400 and 700 only; YaHei has no others |
| Chinese beside Latin and figures | `text-autospace` adds an eighth of a square where nobody typed a space. Names of files and commands are excepted: they are shown as they are |
| Figures | all of one width, to the right in tables |
| Commands | Cascadia Mono or Consolas, the Chinese in YaHei, never NSimSun |

DengXian comes with the Chinese supplemental fonts of Windows. Where it is missing the large sentences fall back to YaHei Bold, and nothing else changes.

## Signs

| Sign | Means | |
|---|---|---|
| gold sun with a rim | waits for you | the only gold thing |
| blue ring, a third of it full | runs | one turn in 2.8 s |
| blue tick | finished, not seen | |
| red cross | failed | no light: a failure is no invitation |

Each has its own shape, so they can be told apart without colour, and each has its word beside it.

## Movement

| What | How long | Why |
|---|---|---|
| colour under the pointer | 120 ms | an answer at once |
| a pressed button gives way by 2 % | at once | the hand feels it was heard |
| menus, the card and the right side come from their own side | 220 ms | shows where it came from and where it will go |
| the light on a question comes on, once | 520 ms | the eye is led there, and then it rests |
| the ring turns | 2.8 s | slow, so it does not pull at the corner of the eye |

Nothing blinks, breathes or glows by itself. With reduced motion everything stands, and the ring takes 6 s.

## Measured

- **Contrast, measured in the pictures** (`tools/contrast.py`, rings and gradients included): 2,492 pieces of text on 40 pictures. The lowest is 4.72 in light and 5.17 in dark. Hints inside the fields are not among them.
- **Cost of a redraw** of the longest page, with layout (three rounds of 80, on a very busy computer): median 8.5 ms with the neutral look and 9.0 ms with this one; nine tenths are under 11.2 and 11.8 ms. So half a millisecond more, not nothing. No blur and no filter is used, and the only thing that moves all the time is the ring.
- **Movement, asked of the browser:** opening a waiting talk starts the light (520 ms) and the line above the box (220 ms). A redraw without a change starts nothing.
- **Room:** the box stands at the same place on all pages and does not move when the right side opens. The talk has 704 px of height instead of 716.
- Structure and words of S are untouched. No link leaves the folder.

## Small things of form that go beyond the variables

- The question lies on a lit sheet that reaches 28 px into the margin on both sides. Its words stay on the line of the talk.
- The question is 20 px large; the picture of a choice is 48 px high instead of 40.
- At the steward's the right side carries the same lit sheet instead of a tinted column.
- Signs of a guest on the right were cut off by the scrolling part in S. They show now.
- The box and its neighbours are 8 px higher; the rows of the list 34 px instead of 30.
- For Windows' high contrast every soft surface gets an edge again. Written, not tried.

## Weak points

1. The row height costs room: at 900 px about 21 rows fit in the list instead of about 24.
2. At 900 px width the list goes down to 13 px, otherwise two names would be cut off.
3. White on warm white is a small difference. On a poor or very bright screen the box and the sheets hold mostly by their shade. Text is not affected.
4. With many things waiting there are many suns in the list. At five it still holds; at ten the lamp says less.
5. The steward in "waits for you" is C2 at rest with the gold dot, as decided, until mark3 is there. It is put together in `tools/fig.js`; a new drawing replaces `fig/waits.svg` and `fig/waits-dark.svg`.
6. The light goes out without a way when a question is answered, because the drawings redraw at once. In the program it should fade in 220 ms.
7. Judged on pictures by me. Nobody has worked with it for six hours, and I saw it on no real screen.
