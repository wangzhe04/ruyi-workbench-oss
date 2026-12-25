# The look: what makes Ruyi feel complicated and bloated

Judged on the pictures in `shots/` (3.3 line, d18541db5), both themes, by eye first, then measured. 25 December 2026.
Drawings: `look/annotated.png` (over real pictures) and `look/before-after.png` (now and quieter, light and dark). Enlarged cuts: `look/pics/z-*.png`.

**[seen]** in a picture. **[measured]** by a script (`look/tools/`). **[opinion]** mine.

## 0. The answer

1. **The frame is louder than the content.** In the light theme both side columns are pure white and the conversation is the grey part. The loudest things are a new-thread button, coloured bars at the left and your own sentence. The answer is a pale grey box on grey, in 14 px.
2. **Colour lies.** Red and green in the left list only number the tasks. In the steward's view one thread has a red dot on the left and a green dot on the right. Gold has at least seven meanings.
3. **Everything has its own outline.** The greys lie so close together (1.05 to 1.09 to 1) that no part stands out by itself, so each got a line, a corner, a pill, a shadow or a bar at its left. That is most of the bloat.

The foundation is good. The five type sizes and the colour variables are really used, and dark is calmer than light. What is missing is not a prettier style but **leaving out, and one meaning per sign.**

## 1. What the eye meets first

| Screen | First, second, third | Should be |
|---|---|---|
| Workbench `11-workbench-chat-top-1440-light` | blue button "新线程", the red and green bars, the floating cards at the lower right | the answer |
| Steward `21-steward-busy-1440-light` | three gold buttons ("展开全文" twice, "在工作台打开"), the coloured bars, the title at the right | the question that waits |
| First start `01-first-start-steward-1440-light` | the gold button "接一个模型". **Right.** The page is calm | the same |
| New thread `09-new-thread-1440-light` | the emblem, six cards with coloured emoji, the button at the left | the input box |
| Permission `13-permission-dialog-1440-light` | red "拒绝", blue "允许", the ring around the ✕. The sentence that matters ("cannot be undone") is third | what will happen, then the choice |
| Settings `60-settings-01-basic-1440-light` | a pile of long pills of equal strength | the page's subject |
| HyperLink `70-hyperlink-1440-light` | the figure. **Right.** | the same |

Share of strong colour by place [measured, workbench, light]: left column 52 %, conversation 10 %, input 18 %, right 11 %. In dark: 58 % and 10 %.

## 2. What makes it heavy, in order of weight

### 1. The frame is brighter and stronger than the talk
- Light: columns `255 255 255`, talk `243 245 249`, answer `248 250 252` [measured]. Dark has the same order: the columns are raised, the talk lies in a hole.
- Your own sentence has a gradient, a border, an inner light and a blue glow; it is as wide as the answer. It is the most decorated thing in the conversation (`look/pics/z-head.png`).
- Four bars, 204 px, before the first word. Three of them have a different ground and all have a line.
- With the right column closed the answer is about 1,010 px wide (`11-workbench-chat-no-right`): some 70 Chinese characters in a line. 38 to 45 are comfortable.

### 2. Colours that mislead
- **Left list:** colour = number of the task (four fixed hues: coral, green, violet, teal). In light, coral is `#9c493a`, next to the red for errors `#b42318`; green is `#3a9c60`, next to "fine" `#22794e`. All five threads of 官网改版 look broken.
- **The same dot means a state in the steward's right column.** 产品页翻译: red left, green right, on one screen (`look/annotated.png`, lower half).
- **Gold**, by the design of July only for permission and trust, is now: permission level, "waits for you", the steward himself, the first button in his view, the open tab, "new", money. A brown-orange close to it says "carries 3 memories". In HyperLink "failed" is also brown (`70-hyperlink-records`), elsewhere red.
- The bar "by engine" on the usage page is orange-red because of the engine's colour; it looks like an overrun.
- So the main button is blue in one view and gold in the other, while "send" stays blue in both.

### 3. Boxes, lines and pills
- 43 to 67 framed or shadowed areas in a workbench chat, 3 deep [camera's count].
- Example, right column, memory: frame around tabs > white tab; blue frame > four white frames with numbers; field; frame around a filter; blue card with bar, two pills, four buttons (`look/pics/z-tabs.png`).
- Bars at the left were to mean "belongs to this task" only (September plan). Today: task colour, blue ("he said last", active settings page), gold (question), red (error), grey (note), green (step done). 30 such lines in the styles [measured].
- Opened steps: four to five lines beside each other at the left (`19-steps-open`), and a copy button floating over each box.
- Tables in answers have a full grid and numbers at the left. Numbers belong at the right.

### 4. Too many equal small things
- Buttons that stand beside each other have the same weight: 打开, 在资源管理器中定位, 查看改动, 撤销, 撤销整轮. Memory card: 移出核心, ☆, 编辑, 删除.
- 17 different heights between 13 and 98 px among about 100 controls on one screen [measured].
- Two shapes for one job: round and square buttons side by side in the welcome guide ("上一步", "下一步"), in the crew view and the change card.
- Text begins at 82 different distances from the left edge on one workbench screen, 124 with code [measured]. Nothing lines up between the head, the message and the input box (282, 293, 354, 369, 301 px).

### 5. Type: small, bold and partly of the nineties
- **Chinese in code, paths, commands and file names is drawn in NSimSun**, a thin old bitmap face [measured: 29 characters in one block]. The mono list names no Chinese font. In 事项待决 the whole command is in it (`look/pics/z-simsun.png`). This alone makes the program look old, and a very small change repairs it.
- **Answers are 14 px, the input box is 15.** The rules in `tokens.css` say 15 for messages.
- Of 812 uses of the five sizes, 407 are 12 px and 271 are 13 px [measured]. Four fifths of the program is set small.
- Eight weights are used (400 to 750). Microsoft YaHei has two that count here, so in Chinese they are the same bold; at 500 the Latin letters turn bold and the Chinese do not (`look/pics/weights.png`, upper left corner).
- In the left list every title is bold, in the steward's talk every first sentence. When all is bold nothing is.

### 6. Many signs for one thing, several faces for Ruyi
- **Faces** (`look/pics/z-faces.png`): blue ball with eyes, gold ball with eyes, a white shape that reads as a **heart** on a blue tile, the sceptre with a gold dot, a letter "R", a large pale heart in the crew view, a ring with a square. The program's own icon is a cloud. The cloud head of the ruyi, turned with the point down, is a heart; nobody will see a ruyi in it.
- **Icons:** a good set of 74 thin line icons exists, but beside it stand 53 different typed signs (▤ ◇ ± ◉ ∿ ◷ ※ ☆ ▸ ▾ ✕) and 25 emoji [measured in the page's code; some only appear in rare places]. The tabs at the right are typed signs, and "Agent 工作流" has none and breaks into two lines. Emoji change with each version of Windows.
- Triangles for "open" come in four kinds: tiny ▸, black ▶, thin ⌄, and the triangle of the browser.

### 7. Glass one does not see, or sees as dirt
- In light the glass columns are plain white: the blur works and shows nothing. In dialogs it shows as grey stains: behind 事项待决 the bars of a chart shine through (`look/pics/z-ghosts.png`, contrast raised; faint in the original).
- 19 blurs, 37 gradients, 163 shadow rules of which 32 are single inventions [measured]. The floating pill throws a grey cloud of some 60 px on a white page.

### 8. The words
- Good: plain, warm, short in many places ("旧扫描件要删 23 个文件，这步得你点头").
- Heavy: words of the workshop on everyday pages. "LRU 只调度席位", "Chat Completions", "22-S0 基线", "核心候补", "迭代 2/100", "Provider". English beside Chinese in one row.
- Titles that say nothing: "工作区 项目与进度 / 查看文件、交付物和 Ruyi 的工作记录" stands above seven tabs that say the same.

## 3. Does it look like one program?

Mostly, thanks to colour and type variables. These seams show:

| Part | Its own habit |
|---|---|
| Workbench | blue, round pills, underlined tabs, typed icons |
| Steward | gold, tabs with a gold line, ball with a face, all first lines bold |
| Settings | cards in cards; browser tick boxes on some pages, sliding switches on others; browser triangles; long pill fields for a two-word choice |
| HyperLink | the newest and best: calm, one figure, clear first button. But a third form of tabs, a fourth form of switch, joined buttons |
| Crew | dotted ground, hearts, green cards, capital figures |
| Dialogs | glass, ring on the ✕, footers to the left in one and to the right in another |

**How old it feels, and why** [opinion]: like 2021 to 2023. Pill for everything, glass, glow, blue-violet gradient, emoji cards on the start page, "statistics" tiles with big numbers. NSimSun and the bare browser selects look older still. Nothing in it is specially Ruyi except the blue and the words.

## 4. Defined and really used [measured in the style sheets]

| Thing | Defined | Uses | Through the variable | Past it |
|---|---|---:|---:|---|
| Type size | 5 | 828 | **98 %** | 16 |
| Colour | two themes | - | nearly all | 3 fixed values; but 272 mixtures made on the spot |
| Corner | 4 | 522 | 62 % | 199, among them 23 different values |
| Space | 4 8 12 16 20 24 64 | 2,109 | **28 %** | 1,522 (282 of them only 0), 267 different values; 6, 2, 10, 5, 3, 7, 9 px are common |
| Shadow | 3 + 6 | 163 | 72 % | 46, 32 different |
| Line height | 3 | 197 | **3 %** | 191, 20 values |
| Weight | none | about 227 | - | 8 values |

(`cost.md` counts space differently, 1,169 raw pixel values; the direction is the same.)

So colour and size are under control; **space, line height and weight never were.** The screen looks restless because of these three, not because of the palette.

## 5. Weak eyes and keyboard [measured]

| What | Contrast | Needed |
|---|---:|---:|
| Light: gold text (permission level, costs) | 3.1 to 3.6 | 4.5 |
| Light: orange in code / red in code | 3.2 / 4.2 | 4.5 |
| Dark: **blue as text** (open tab, chosen folder, links, "去看", "继续修改", "工作区") | 2.8 to 3.6 | 4.5 |
| Grey small text, both themes | 4.5 to 6.9 | passes |
| **Focus ring alone** (3 px, a quarter of the blue) | light 1.5, dark 1.3 | 3 |

- Dark already has a lighter blue (`--link` `#8fadf7`, 7.6). It is only not used for these texts.
- The normal outline is switched off, so for buttons the pale ring is the only sign of the keyboard. At the same time the ring is **too loud where nobody asked**: a halo around the ✕ of each dialog, a double frame around the whole manual, cut off at the question box (`look/pics/z-focus.png`, `z-right.png`).
- The keyboard walks through 18 invisible stops in folded tasks of the left list.
- Titles in the left list are 17 px high to hit, some arrows 18 px wide.
- State is told by colour alone in the steward's row of threads.

## 6. Principles of a quieter Ruyi

The idea: **porcelain.** White body, one blue, a drawn line, much empty glaze. The blue is precious because there is little of it.

1. **The talk is the lightest sheet, the frame steps back.** Light: talk white, columns one step grey. Dark: talk one step lighter than the columns. No line between answer and page.
2. **One blue, one place.** At most one filled blue thing in each column. Blue = do this, chosen, waits for you. No second accent; gold only in the emblem. No gradient, no glow.
3. **One sign, one meaning, everywhere:** filled blue dot = waits for you; ring = running; red word = failed (a word, never only a colour); nothing = done. Tasks are told apart by name and order, not by colour.
4. **Space instead of frames.** A frame only for what one types into, and for a thing that lies above the page. Never a frame in a frame. No bars at the left.
5. **Type carries the order.** Sizes 12 / 13 / 15 / 18; reading text 15 with 1.75 line height, at most 680 px wide. Two weights: 400 and 600. Bold only for a title or for what needs you. "Microsoft YaHei UI" in rows and buttons, "Microsoft YaHei" for reading, and a Chinese font in the mono list: `"Cascadia Mono", Consolas, "Microsoft YaHei", monospace`.
6. **One scale of space:** 4 8 12 16 24 40. Each column has one left edge for text. Three heights: 28, 32, 40.
7. **One shape:** corners 8 for controls, 12 for surfaces, a circle only for dots and send. One kind of button with three strengths: filled, quiet, only words.
8. **One set of icons, one face.** The 74 line icons; no typed signs, no emoji in the frame. The emblem and the steward are one figure, and it stands once on a screen.
9. **Shadow only for what floats, no blur.** One shadow in light; in dark a lighter surface and a hair line.
10. **A focus one can see and that stays away otherwise:** 2 px full blue with 2 px distance, only after the keyboard.

A starting set, checked (contrast on talk / on column):

| | Light | Dark |
|---|---|---|
| Talk / column | `#ffffff` / `#f3f5f9` | `#121926` / `#0e141f` |
| Text | `#1b2436` 15.5 / 14.2 | `#e4e9f2` 14.5 / 15.1 |
| Second text | `#55627b` 6.1 / 5.6 | `#94a3ba` 6.9 / 7.2 |
| Blue (text and button) | `#2050c8` 6.9 / 6.3 | `#8fadf7`, dark letters on it 8.0 / 8.3 |
| Red | `#b42318` 6.6 / 6.0 | `#f08a84` 7.3 / 7.6 |

`look/before-after.png` shows left column, answer, right column and input drawn with these. It is a sketch of the look, not of the structure; the state "密钥不对" in it is assumed. My doubt about it: the dark columns may be too black for a long day, and the ring for "running" needs a slightly larger form.

## 7. Cheap first steps, in this order

1. Chinese font in the mono list; answers at 15 px. (two lines)
2. Dark: `--link` for blue text. Light: no gold text. Focus as a real outline.
3. Task colours away; state signs instead. This is the largest single gain for a new user.
4. Your own sentence plain, answer without a box, talk white, columns grey.
5. One filled button per column; "展开全文" becomes words.
6. Typed signs and emoji out, heart tile out.
7. Weights to two, then space area by area, together with the structure.

`cost.md` says that colour, corners and shadows sit in few places, while space is the laborious part.

## 8. Keep

The blue. The dark ground and its fine lines. Sober ink instead of black. Five type sizes that are really used. HyperLink's big stage. The calm first page. The command palette (`44-command-palette`): **the best list in the program, one line, one word at the right, no frames. The left list should look like it.** The plain sentences of the steward. The question cards with a reason below each choice.

## 9. Not checked

- Real eyes: no user saw this. The order "what one sees first" is my judgement, supported by the share of colour.
- Pictures are without the smoothing of a real Windows screen and at 100 %. At 125 and 150 % small type looks better; NSimSun does too.
- Contrast was scanned on four screens in both themes, not on settings, dialogs, HyperLink. Text on gradients was left out.
- English surface, high-contrast mode, colour blindness, movement: not looked at.
- Whether a failed thread has a sign of its own in the left list: not seen in any picture, not proven.
