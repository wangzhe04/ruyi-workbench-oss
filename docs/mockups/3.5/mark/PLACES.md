# Where a mark of Ruyi appears today, and how to get one mark everywhere

Read in `<工作台仓库>` at commit `d18541db5` (3.3 integration). Paths below start at that folder unless a full path is given. Nothing was changed.

## 1. What is there today

Four different marks, plus two programs that carry no mark of ours.

| Name used below | What it is |
|---|---|
| cloud | outline cloud with a gold dot (path `M18 10h-1.26A8 8 …`, from the Feather icon set) |
| sceptre | tilted ruyi with a gold star or dot |
| trefoil | only the head of the sceptre (path `M60 62 C46 55 …`), used as a mask or avatar |
| steward | ring, disc, two eyes |

### Desktop program

| Place | File | Shows today | Note |
|---|---|---|---|
| File icon and pinned icon of `RuyiDesktop.exe` | `ruyi-workbench/desktop/ruyi.ico`, built in by `build-desktop.ps1` (`/win32icon`) | cloud | 16, 20, 24, 32, 40, 48, 64, 256 px |
| Drawing of that file | `ruyi-workbench/desktop/build-icon.ps1` | cloud | geometry typed in by hand |
| Window title bar (22 px) | `RuyiDesktop.cs`, `TitlePanel.DrawLogo` | cloud | the same geometry typed in a second time |
| Window icon in the task bar and Alt-Tab while running | `RuyiDesktop.cs`, `BuildIcon` | cloud | **draws only one 32 px picture** |
| Tray | `RuyiDesktop.cs`, `EnsureTrayIcon` and the theme change | cloud | uses the same 32 px picture, so Windows shrinks it to 16 px. A good 16 px drawing in `ruyi.ico` would never be seen here |
| Loading page | `RuyiDesktop.cs`, HTML string with an inline SVG | cloud | third copy of the geometry |
| `RuyiTower.exe` | `build-tower.ps1` has no `/win32icon`; `TowerWindow.cs` sets no `Icon` | default Windows program picture | checked on a built package |
| `Ruyi.exe` | `package.json` `build:exe`, `tools/package-offline.ps1`, made by pkg | **green Node.js hexagon** | checked on a built package |
| (unused) | `ruyi-workbench/desktop/icon-source.png` | golden cloud picture | no script or page refers to it |

### Page (`ruyi-workbench/app/public`)

| Place | File | Shows today |
|---|---|---|
| Browser tab | `index.html`, `<link rel="icon">` as data address | sceptre on a dark tile |
| Empty page, as delivered | `index.html`, `.empty-logo` | cloud |
| **The same empty page, once rebuilt by script** | `js/session-experience.js`, `buildRuyiLogo` (also first-run page and opening page) | sceptre. One place, two marks |
| Watermarks: empty page, workbench panels, usage page, tool pane | `css/tokens.css`, `--ruyi-cloud`; used in `chat-primitives.css`, `tool-pane.css`, `usage.css`, `workbench.css` | trefoil |
| Avatar beside each answer | `js/chat-render-primitives.js`, `buildMsgAvatar` | trefoil (typed in once more) |
| Steward | `index.html` `#stewardAvatar`, `css/views/steward-avatar.css`; `js/thread-head.js` copies the element | steward, seven states |
| Brand colours | `css/themes/color-schemes.css`, `--brand-qh`, `--brand-au` | #2350a8 / #6b8ff2 and gold; not the accent #2050c8 |
| `js/icons.js`, symbol `cloud` | plain interface symbol from the icon set | not the mark; leave it or remove it if unused |
| Page head | no mark (removed earlier) | the drawn head on the sheets is a proposal |

There is no web manifest and no `favicon.ico`; the server serves none.

### Documents

| Place | File | Shows today |
|---|---|---|
| READMEs | `README.md`, `README_EN.md`: `docs/branding/ruyi-mark.svg`, 72 px | sceptre |
| Brand files | `docs/branding/ruyi-mark.svg`, `ruyi-mark-small.svg`, `ruyi-tile.svg` | sceptre |
| Manuals | `ruyi-workbench/docs/manuals/*.md` | no picture of the mark |
| Screenshots | `docs/screenshots/*.png` | can contain today's marks; take them again after the change |
| Old drafts | `docs/mockups/*` | sceptre, trefoil; history, leave them |

### Other repositories

| Place | Shows today |
|---|---|
| Component manager (`ruyi-toolbox`, `manager/`, read on branch `claude/shim-quiet-cuts`; not on the branch now checked out) | none: a `.cmd` with a console window. A `.cmd` file cannot carry an icon; a shortcut could |
| Package builder window (`ruyi-toolbox`, `tools/package-bundle.ps1`, Windows Forms) | no icon set, so the default picture |
| Motion engine (`<动作引擎仓库>`, `kimodo/package.py`, `Setup.cs`) | `Setup.exe` is compiled without `/win32icon`, so the default picture |

## 2. One source

One text file, for example `ruyi-workbench/brand/mark.json`:

- three outlines: `large` (from 32 px), `s24` (22 to 31 px), `s16` (up to 21 px), each once for the tile and once free-standing;
- the steward's outlines (ready, working, waiting) and the place of the two eyes;
- the colours: tile, free light, free dark, gold.

All delivered outlines are closed, filled paths of `M`, `C` and `Z` only: no strokes, masks or arcs. So C# needs only `GraphicsPath.AddBezier`, and any small renderer can draw them.

A script `dev-harness/brand-generate.js` (plain Node, no packages) writes everything from it:

| Output | How |
|---|---|
| `docs/branding/*.svg` | whole files |
| `index.html`: browser tab, `.empty-logo`, steward | between two marker comments |
| `css/tokens.css`: `--ruyi-cloud` | between two marker comments |
| `js/brand-mark.js` (new) | one function `buildRuyiMark(size)`; `session-experience.js` and `chat-render-primitives.js` call it instead of holding their own path |
| `desktop/BrandMark.generated.cs` (new) | the paths as arrays plus the loading-page SVG; `DrawLogo` and the loading page use it. Add it to both `csc` calls |
| `desktop/ruyi.ico` | drawn by the script: flatten the curves, average 16 × 16 samples per pixel, compress with Node's `zlib` |

`build-icon.ps1` and `icon-source.png` can then go.

Changes outside the generator:

1. `BuildIcon`: load `ruyi.ico` from the program's own resources at the size Windows asks for (`new Icon(stream, SystemInformation.SmallIconSize)` for the tray, `IconSize` for the window) and again when the screen scaling changes. The tile is the same on light and dark, so redrawing on a theme change is no longer needed.
2. `build-tower.ps1`: add `/win32icon`; `TowerWindow.cs`: set `Icon`.
3. `Ruyi.exe`: pkg has no icon option and adds its data to the end of the Node program, so changing the finished file can break it. The usual way is to put the icon into the Node base file before pkg packs it. **Not tried here.** Test it on its own: start, `doctor`, and the size and version fields.
4. Toolbox and motion engine: copy `ruyi.ico` in and write its SHA-256 beside it. `package-bundle.ps1` sets `$form.Icon`; `package.py` adds `/win32icon`.

## 3. The check that keeps them equal

`node dev-harness/brand-generate.js --check`, called from a new `brand-mark.static.e2e.js` in the fast run:

1. builds every output in memory and compares it with the files. Text is compared exactly. For the `.ico`, compare the decoded pixels, because compressed bytes can differ between Node versions;
2. fails if one of the old paths (`M18 10h-1.26`, `M60 62 C46 55`) stands anywhere in `app/public`, `desktop` or `docs/branding`, except the `cloud` symbol in `icons.js`;
3. fails if the three outline sizes are not all present in `ruyi.ico`;
4. on Windows, in the packaging script: take the icon out of `Ruyi.exe`, `RuyiDesktop.exe` and `RuyiTower.exe` and compare it with `ruyi.ico`. This is the only check that would have found the Node hexagon;
5. in the other repositories: compare the SHA-256 of their copy.

Existing tests that will go red and must be changed with it: `theme.e2e.js` (asks for `--brand-qh` **and** `--brand-au` in the empty page, and for `buildRuyiLogo`), `dom-contract.e2e.js` (`buildRuyiLogo`, `empty-logo`), `uimode-style.e2e.js` and `ui-v3-p3a.static.e2e.js` (`--ruyi-cloud`), and the four pictures in `dev-harness/visual-baselines/`. New `.js` files also touch the lists the repository keeps of its own files.

## 4. Order

1. Source, generator, check, `docs/branding`, page. 2. Desktop: icon, title bar, loading page, tray, Tower. 3. `Ruyi.exe`. 4. Steward (seven states, movement). 5. Toolbox, motion engine, screenshots.
