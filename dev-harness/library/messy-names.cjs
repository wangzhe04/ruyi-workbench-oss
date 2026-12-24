#!/usr/bin/env node
'use strict';
// The same documents under names that say nothing, as in a download folder: node messy-names.cjs <corpus> <work> <new corpus> <new work>
// In the first run company, partner and year stood in every path, and plain file search found its way by the names. This only
// describes how much of its result came from there. It does not change the decision of the gate, which was laid down before.
// No document is read again: the files are linked, the texts and the index get the new names.
const fs = require('node:fs'), path = require('node:path'), { open } = require('./build-index.cjs');
const FOLDERS = ['桌面备份', '桌面备份/新建文件夹', '下载', '下载/2', '微信文件', '微信文件/旧', 'Downloads', 'Downloads/old', 'Desktop copy', 'Desktop copy/misc', 'USB', 'USB/New folder', '杂项', '杂项/整理中', 'Temp', 'attachments'];
const NAMES = [(n) => `新建文档 (${n})`, (n) => `文档${n}`, (n) => `Document${n}`, (n) => `New document (${n})`, (n) => `最终版 (${n})`, (n) => `final_${n}`, (n) => `copy of copy ${n}`, (n) => `附件${n}`, (n) => `attachment-${n}`, (n) => `扫描_${String(n).padStart(5, '0')}`, (n) => `scan ${n}`, (n) => `未命名${n}`];
(async () => {
  const [corpus, work, to, target] = process.argv.slice(2).map(name => path.resolve(name)); fs.mkdirSync(path.join(to, 'files'), { recursive: true }); fs.mkdirSync(target, { recursive: true });
  let state = 34; const random = n => { state = Math.imul(state ^ state >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 | 0; return (state >>> 0) % n; };
  const rows = fs.readFileSync(path.join(work, 'texts.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)), order = rows.map((row, n) => [random(1e9), n]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, n]) => n);
  for (const file of ['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm']) fs.rmSync(path.join(target, file), { force: true }); const library = await open(path.join(target, 'index.sqlite')); let batch = []; const names = {};
  for (const [at, n] of order.entries()) {
    const row = rows[n], name = `${FOLDERS[random(FOLDERS.length)]}/${NAMES[random(NAMES.length)](at + 1)}${path.extname(row.path)}`, from = path.join(corpus, 'files', ...row.path.split('/')), file = path.join(to, 'files', ...name.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.rmSync(file, { force: true }); fs.linkSync(from, file);
    names[row.path] = name; row.path = name; const stat = fs.statSync(file); batch.push({ path: name, size: stat.size, mtime: stat.mtimeMs, changed: stat.mtime.toISOString().slice(0, 10), text: row.text, why: row.why, notRead: row.notRead, headings: row.headings }); if (batch.length === 500) { await library.ask('put', { rows: batch }); batch = []; }
  }
  if (batch.length) await library.ask('put', { rows: batch }); fs.writeFileSync(path.join(target, 'texts.ndjson'), rows.map(row => JSON.stringify(row) + '\n').join(''));
  // 24 questions: 4 each with the same words, other words, the other language; 12 whose answer is not there.
  const all = JSON.parse(fs.readFileSync(path.join(corpus, 'questions.json'), 'utf8')), picked = Object.entries({ same: 4, other: 4, cross: 4, near: 12 }).flatMap(([group, count]) => { const own = all.filter(row => row.group === group); return Array.from({ length: count }, (_, n) => own[Math.floor((n + 0.5) * own.length / count)]); });
  fs.writeFileSync(path.join(to, 'questions.json'), JSON.stringify(picked.map(row => ({ ...row, file: names[row.file.replace(/^files\//, '')] || '' })), null, 1)); console.log(JSON.stringify(await library.ask('stats')), picked.length); await library.end();
})();
