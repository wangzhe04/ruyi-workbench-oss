#!/usr/bin/env node
'use strict';
// By hand: how long do backup and restore of 2 GB in 50,000 files take, and how much memory do they need?
//   node dev-harness/data-backup-scale.js <empty work folder> [files] [megabytes] [password]
// It makes the data itself, compares the restored folder byte for byte and removes everything it made.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { loadDataBackup } = require('./lib/data-backup-modules'), { DataBackup, DataRestore, DataFolders } = loadDataBackup(['DataRestore']);
const [, , folder, count = '50000', megabytes = '2048', password] = process.argv;
if (!folder) { console.error('usage: data-backup-scale.js <empty work folder> [files] [megabytes] [password]'); process.exit(1); }
const root = path.resolve(folder), base = path.join(root, 'data'), files = Number(count), total = Number(megabytes) * 1048576;
if (fs.existsSync(root) && fs.readdirSync(root).length) { console.error('the work folder is not empty: ' + root); process.exit(1); }

let peak = 0, phase = 'start'; const base0 = process.memoryUsage().rss, watch = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 50), lag = []; let last = performance.now();
const beat = setInterval(() => { const now = performance.now(); lag.push(now - last - 20); last = now; }, 20);
const time = async (name, work) => { const from = performance.now(); peak = 0; lag.length = 0; last = from; const value = await work(), seconds = (performance.now() - from) / 1000, sorted = lag.slice().sort((a, b) => a - b); console.log(JSON.stringify({ step: name, seconds: +seconds.toFixed(1), peakMB: Math.round(peak / 1048576), startMB: Math.round(base0 / 1048576), longestStallMs: Math.round(sorted.at(-1) || 0), stall99Ms: Math.round(sorted[Math.floor(sorted.length * 0.99)] || 0) })); return value; };
// 90% small texts, 8% middle, 2% large and incompressible (pictures, recordings).
async function make() {
  const words = Array.from({ length: 4096 }, () => crypto.randomBytes(3).toString('hex')).join(' "内容": '), noise = crypto.randomBytes(8 * 1048576), large = Math.round(files * 0.02), middle = Math.round(files * 0.08), small = files - large - middle;
  const middleSize = 100 * 1024, smallSize = 8 * 1024, largeSize = Math.max(1024, Math.floor((total - middle * middleSize - small * smallSize) / large)); let n = 0;
  await DataFolders.each(Array.from({ length: files }, (_, i) => i), 32, async i => {
    const big = i < large, mid = !big && i < large + middle, size = big ? largeSize : mid ? middleSize : Math.floor(smallSize * (0.5 + (i % 100) / 100)), dir = path.join(base, big ? 'uploads' : mid ? 'checkpoints' : 'sessions', 'ordner ' + String(i % 500));
    await fs.promises.mkdir(dir, { recursive: true }); const at = (i * 7919) % 100000, body = big ? Buffer.concat([Buffer.from(String(i)), ...Array.from({ length: Math.ceil(size / 4194304) }, (_, n) => noise.subarray(at + n, at + n + Math.min(4194304, size - n * 4194304)))]) : Buffer.from(i + words.slice(at % 30000).repeat(Math.ceil(size / 20000) + 1)).subarray(0, size); await fs.promises.writeFile(path.join(dir, `datei ${i}.${big ? 'bin' : 'json'}`), body); n++;
  });
  fs.writeFileSync(path.join(base, 'config.json'), '{}'); return n;
}
async function same(a, b) { const x = await DataFolders.list(a), y = await DataFolders.list(b); y.files.delete('data-origin-v1.json'); if (x.files.size !== y.files.size) return false; let ok = true; await DataFolders.each(x.files.keys(), 16, async rel => { if (!ok) return; const [one, two] = await Promise.all([DataFolders.hashFile(DataFolders.at(a, rel)), DataFolders.hashFile(DataFolders.at(b, rel)).catch(() => ({}))]); if (one.sha256 !== two.sha256) ok = false; }); return ok; }
(async () => {
  fs.mkdirSync(base, { recursive: true }); await time('make data', make); const seen = await DataFolders.list(base); console.log(JSON.stringify({ files: seen.files.size, MB: Math.round(seen.bytes / 1048576) }));
  const where = async () => ({ start: base, active: base, works: base + '-components', mode: 'plain', receipts: [] }); let closedAt = 0, closed = 0; const lease = { idle: async () => { closedAt = performance.now(); }, resume() { closed += performance.now() - closedAt; } };
  const ctx = { signal: new AbortController().signal, phase(name) { phase = name; }, total() {}, progress() {} }, host = { where, version: 'scale', now: Date.now, alive: () => false, secrets: async () => null, maintenance: { status: () => ({ busy: {} }), accepting: () => true, begin: () => lease }, locks: { vaultOpens: async () => true, botsOpen: async () => true } };
  const made = await time('backup, read back', () => DataBackup.create(host).run({ directory: path.join(root, 'out'), password }, ctx)); console.log(JSON.stringify({ backupMB: Math.round(made.size / 1048576), files: made.files, interfaceClosedSeconds: +(closed / 1000).toFixed(1) }));
  const back = await time('restore, read back', () => DataRestore.create(host).run({ file: made.file, password, target: path.join(root, 'restored') }, ctx)); console.log(JSON.stringify({ identical: await same(base, back.target) }));
  clearInterval(watch); clearInterval(beat); await DataFolders.removeTree(root);
})().catch(error => { console.error('FAILED in ' + phase, error); process.exitCode = 1; clearInterval(watch); clearInterval(beat); });
