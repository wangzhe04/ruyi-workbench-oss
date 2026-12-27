#!/usr/bin/env node
'use strict';
// The text of every document of a folder of make-corpus.py, read once with the real reader, for measure.cjs and ask-model.cjs:
//   node make-texts.cjs <corpus> <new texts.ndjson> --python <python.exe with pdfplumber>
// One line { path, text, headings } per document, or { path, why } if it could not be read. 6,000 documents take some minutes.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const [corpus, out, flag, python] = process.argv.slice(2);
if (!out || flag !== '--python' || !python || fs.existsSync(out)) { console.error('make-texts.cjs <corpus> <new texts.ndjson> --python <python.exe>'); process.exit(1); }
const folder = path.join(path.resolve(corpus), 'files'), helper = path.resolve(__dirname, '../../ruyi-workbench/resources/native-file-read.py');
const files = fs.readdirSync(folder, { recursive: true }).map(String).filter(name => /\.(?:docx|pptx|xlsx|pdf)$/i.test(name)).sort();
for (let i = 0; i < files.length; i += 200) {
  const batch = files.slice(i, i + 200), run = cp.spawnSync(python, ['-I', '-B', '-X', 'utf8', helper, '--search', JSON.stringify({ seconds: 600 })], { windowsHide: true, maxBuffer: 1 << 30, input: JSON.stringify(batch.map(name => [path.join(folder, name), 1])) });
  const rows = new Map(run.stdout.toString('utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)).map(row => [row.path, row]));
  fs.appendFileSync(out, batch.map(name => { const row = rows.get(path.join(folder, name)); return JSON.stringify({ path: name.replaceAll('\\', '/'), ...(typeof row?.text === 'string' ? { text: row.text, headings: row.headings || [] } : { why: row?.code || 'not_read' }) }) + '\n'; }).join(''));
  console.log(`${Math.min(i + 200, files.length)} of ${files.length}`);
}
