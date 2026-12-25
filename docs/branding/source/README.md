# The one source of the mark and of the steward

Everything that shows the mark of Ruyi or the figure of the steward is written from this folder by one command:

```bash
node dev-harness/brand-generate.js           # write every copy again
node dev-harness/brand-generate.js --check   # say which copy differs from the source (also in brand-mark.static.e2e.js)
```

| File | What it holds |
|---|---|
| `mark.json` | the mark C2: outlines as data (alone: 16, 20, 28, 256; white on the tile: 16, 20, 24, 32, 256) and the colours |
| `steward-kit.js`, `steward-figure.js` | the steward C2: hair, eyes and signs of the eight states as numbers, and the small geometry kit that turns them into outlines. "Waits for you" is form A in there (甲, it looks up at a gold dot); B and C are the two forms that were not chosen |
| `construction/mark_construction.py` | how the outlines of the mark were constructed (Python with numpy; not needed to build). It draws them again and compares them with `mark.json` |

What is written: `docs/branding/*.svg`, `docs/branding/steward/*.svg`, the tab icon, the mark and the resting figure in
`index.html`, `js/brand-mark.js`, `js/steward-figure.js`, the steward glyph in `js/icons.js`, `--ruyi-cloud` in `tokens.css`,
`--brand-qh` and `--brand-au` in `color-schemes.css`, the loading page in `RuyiDesktop.cs`, and `desktop/ruyi.ico`,
from which the window, its title line, the task bar, the tray and the programs take their picture.

Rules
- Small sizes have drawings of their own. Never shrink the large one.
- The mark is blue, or white on the blue tile, or one colour. Gold belongs to one thing only: the steward waits for you.
- The steward is a figure. No ring, disc or frame around it.
