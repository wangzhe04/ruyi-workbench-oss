# Helper scripts of the "core" line (3.4), not finished tools

- `words.cjs <repo root>`: writes the sentences of the confirmation card into the four locale files. The source of these strings.
- `show.mjs <repo root>`: prints every sentence of the card in both languages (`table.txt` is its output).
- `look.cjs <repo root> <folder for pictures> zh-CN|en-US [write]`: shows the real dialog in a headless browser with made-up facts. With `write`: a job that writes into a project.
- `noprio.cjs`: `node --require ./noprio.cjs <test>` leaves out the lowest priority. On a full computer `document-reading.test.js` never gets a turn without it.
- `reader-speed.py <old reader> <new reader>`: processor time of the document reader on 8 MB of XML.
