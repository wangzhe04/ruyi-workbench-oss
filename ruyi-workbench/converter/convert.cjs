#!/usr/bin/env node
'use strict';
// Turns the encrypted data of Ruyi 3.1 (previews and candidates) into normal data, in a new folder. The old folder is
// only read. Start it with Convert-Encrypted-Data.cmd, or see README.md for the options. The program itself starts it
// with --job, gives the request on standard input and reads one JSON line per step.
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const F = require('./lib/formats.cjs'), D = require('./lib/disk.cjs'), S = require('./lib/source.cjs'), E = require('./lib/engine.cjs'), { fail } = F;

const TEXT = {
  folder_missing: '找不到这个文件夹。', folder_in_use: '如意正在使用这个文件夹。请先完全退出如意（包括托盘图标），再试一次。', lock_failed: '无法确认如意是否已经退出，没有开始转换。',
  manifest_damaged: '数据文件夹的登记文件损坏，无法判断哪一份数据有效。没有改动任何文件。', generation_missing: '登记的那一份数据不见了。没有改动任何文件。',
  key_locked: '密钥锁在原来的 Windows 账户里，这里打不开。重装系统、换电脑或重置密码后会这样。请提供以前导出的完整恢复包和它的口令。', key_file_damaged: '密钥文件损坏。请提供以前导出的完整恢复包和它的口令。',
  key_missing: '找不到密钥文件。请提供以前导出的完整恢复包和它的口令。', key_other: '密钥文件不是这份数据的。请提供以前导出的完整恢复包和它的口令。', key_helper: '暂时无法调用 Windows 的密钥保护（PowerShell 没有运行起来）。密钥没有丢，请稍后再试。', windows_only: '只能在 Windows 上打开密钥文件。',
  password_needed: '需要恢复包的口令。', password_or_package: '口令不对，或者恢复包损坏。', package_damaged: '恢复包损坏。', package_unknown: '这不是如意的完整恢复包。', package_newer: '这个恢复包来自更新的版本。', package_other_folder: '这个恢复包不属于这份数据。',
  target_not_empty: '目标文件夹已经有内容，请换一个。', target_busy: '另一次转换正在写这个文件夹。', target_in_source: '目标文件夹不能放在原数据里面。', disk_space: '磁盘空间不够。', disk_full: '磁盘写满了。没有完成的部分已经删掉，原数据没有改动。',
  unreadable: '有内容没能读出来。原数据没有改动。磁盘没有接上的话，接上再试；加上 --accept-unreadable 可以跳过它们。', written_differs: '写到磁盘上的内容核对不上，可能是磁盘有问题。没有完成。', source_changed: '转换期间原数据被别的程序改动了。没有完成，请再试一次。', start_folder: '无法登记新的数据位置。',
};
const explain = error => { const code = String(error?.code || '').replace(/^converter\./, ''), extra = error?.params?.path || (error?.params?.files || []).map(row => row.path + (row.reason ? '（' + (E.WHY[row.reason] || row.reason) + '）' : '')).join('\n  '); return (TEXT[code] || '没有完成：' + (error?.message || error)) + (extra ? '\n  ' + extra : '') + (error?.params?.required ? `\n  需要 ${size(error.params.required)}，剩余 ${size(error.params.available)}` : ''); };
const size = bytes => bytes >= 1 << 30 ? (bytes / (1 << 30)).toFixed(1) + ' GB' : Math.max(1, Math.round(bytes / (1 << 20))) + ' MB';

// request: { from | package, to, works?, worksFrom?, extra?, names?, keyPackage?, password?, acceptUnreadable?, lockHeld?, purpose? }
async function run(request, { signal, onProgress, unprotect, protect } = {}) {
  if (typeof request.to !== 'string' || !path.isAbsolute(request.to)) fail('folder_missing', { path: String(request.to) });
  const parent = await fs.realpath(path.dirname(path.resolve(request.to))).catch(error => fail('folder_missing', { path: path.dirname(request.to) }, error)), target = path.join(parent, path.basename(path.resolve(request.to)));
  let release = null, unpacked = null, key = null, offered = [];
  try {
    const packed = request.package || request.keyPackage; let box = null;
    if (packed) { const text = await fs.readFile(packed, 'utf8').catch(error => fail('folder_missing', { path: packed }, error)); box = await F.openPackage(text, request.password); offered = box.keys; }
    let from = request.from;
    if (request.package) {
      // The sealed files of the package first go into a folder of their own; then it is a data folder like any other.
      // Its name says which process made it, so that the next run can remove what a killed one left.
      const start = path.basename(target) + '.package-'; for (const name of await fs.readdir(parent)) { const pid = name.startsWith(start) && /^(\d{1,10})-[a-f0-9]{8}$/.exec(name.slice(start.length))?.[1]; if (pid && !E.alive(Number(pid))) await D.removeTree(path.join(parent, name)); }
      unpacked = target + '.package-' + process.pid + '-' + crypto.randomBytes(4).toString('hex'); await fs.mkdir(unpacked);
      for (const dir of box.directories) await fs.mkdir(D.at(unpacked, dir), { recursive: true }); for (const row of box.files) await D.writeNew(D.at(unpacked, row.path), [row.data]); from = unpacked;
    } else if (!request.lockHeld) release = await D.lock(from);
    const found = await S.look(from); key = await S.unlock(found, { offered, unprotect });
    if (request.package) found.package = path.resolve(request.package);
    return { ...await E.convert({ found, key, target, works: request.works || target + '-components', keys: offered, extras: box?.extras, unprotect, protect, worksFrom: request.package ? undefined : request.worksFrom || await worksOf(request.from, found.start), extra: request.extra || [], spelled: request.names || (request.from ? [path.resolve(request.from)] : []), acceptUnreadable: request.acceptUnreadable === true, purpose: request.purpose, signal, onProgress }), signs: found.signs, wasEncrypted: !!key || found.mode === 'encrypted', app: box?.app };
  } finally { key?.clear(); for (const row of offered) row.master.fill(0); if (unpacked) await D.removeTree(unpacked).catch(() => {}); await release?.(); }
}

// The program keeps the works next to the name it was given, also when that name is a link to another disk.
async function worksOf(from, real) { const named = path.resolve(from) + '-components', other = real + '-components'; return !await D.exists(named) && await D.exists(other) ? other : named; }
// A password file as Windows programs write it: with or without a byte order mark, UTF-8 or UTF-16 ("…" > file in PowerShell).
function passwordIn(bytes) {
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le', 2) : bytes[0] === 0xfe && bytes[1] === 0xff ? Buffer.from(bytes.subarray(2)).swap16().toString('utf16le') : bytes.toString('utf8').replace(/^\uFEFF/, '');
  return text.replace(/[\r\n]+$/, '');
}

async function job() {
  const say = row => process.stdout.write(JSON.stringify(row) + '\n'), stop = new AbortController(); let text = '', last = 0, phase = '';
  process.stdin.setEncoding('utf8'); const request = await new Promise(resolve => { process.stdin.on('data', part => { text += part; const end = text.indexOf('\n'); if (end >= 0) resolve(JSON.parse(text.slice(0, end))); }); });
  process.stdin.on('end', () => stop.abort()); process.stdin.on('error', () => stop.abort());     // the program ended or cancelled
  try { const report = await run(request, { signal: stop.signal, onProgress: row => { if (Date.now() - last > 250 || row.phase !== phase) { last = Date.now(); phase = row.phase; say({ type: 'progress', ...row }); } } }); say({ type: 'done', report }); }
  catch (error) { say({ type: 'error', code: String(error?.code || 'converter.failed'), message: String(error?.message || error).slice(0, 500), params: error?.params || {} }); process.exitCode = 1; }
  process.stdin.pause(); process.stdin.unref?.();
}

async function defaults() {
  const explicit = process.env.RUYI_HOME || process.env.WIN_CLAUDE_WORKBENCH_HOME, usual = explicit ? path.resolve(explicit) : path.join(os.homedir(), '.ruyi-workbench'); let start = usual;
  if (!explicit) try { const record = JSON.parse(await fs.readFile(path.join(os.homedir(), '.ruyi', 'boot-root-v1.json'), 'utf8')); if (record.base && await D.isDirectory(record.base)) start = record.base; } catch { /* the usual place */ }
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, ''); return { explicit, start, target: usual + '-plain-' + day };
}
async function interactive(argv) {
  const option = name => { const at = argv.indexOf(name); return at < 0 ? undefined : argv[at + 1]; }, has = name => argv.includes(name), place = await defaults();
  const readline = require('node:readline'), io = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY }); let hide = false;
  const write = io._writeToOutput?.bind(io); if (write) io._writeToOutput = value => { if (!hide || /[\r\n]/.test(value)) write(value); };
  const ask = (question, secret) => new Promise(resolve => { io.question(question, answer => { hide = false; if (secret) console.log(''); resolve(secret ? answer : answer.trim()); }); hide = !!secret; });     // a password can begin or end with a space
  const quiet = has('--yes'); let password = option('--password-file') ? passwordIn(await fs.readFile(option('--password-file'))) : undefined;
  try {
    console.log('如意工作台 · 把加密的数据转成普通数据\n原来的文件夹只读取，不会改动。\n');
    // Windows puts quotes around a path that is pulled into the window. Whoever has only an old recovery package names that.
    let packed = option('--package'), from = option('--from') || (packed ? undefined : quiet ? place.start : (await ask(`数据文件夹，或者旧的恢复包文件（直接回车 = ${place.start}）：`)).replace(/^"|"$/g, '') || place.start);
    if (!packed && from && (await fs.stat(from).catch(() => null))?.isFile()) { packed = from; from = undefined; }
    let to = option('--to') || (quiet ? place.target : await ask(`转换到哪个新文件夹（直接回车 = ${place.target}）：`) || place.target);
    let keyPackage = option('--key-package'), accept = has('--accept-unreadable'), report; to = to.replace(/^"|"$/g, ''); from = from && path.resolve(from); to = path.resolve(to); let shown = '';
    for (;;) try {
      if (!quiet && (packed || keyPackage) && !password) password = await ask('恢复包口令（输入时不显示）：', true);
      report = await run({ from, package: packed && path.resolve(packed), to, keyPackage: keyPackage && path.resolve(keyPackage), password, acceptUnreadable: accept, purpose: 'convert' }, { onProgress: row => {
        const line = { listing: '正在查看…', converting: `正在转换 ${row.files || 0}/${row.totalFiles || 0} 个文件`, checking: `正在核对 ${row.files || 0}/${row.totalFiles || 0} 个文件` }[row.phase] || ''; if (line !== shown && process.stdout.isTTY) process.stdout.write('\r' + (shown = line) + '        '); } }); break;
    } catch (error) {
      console.log('\n' + explain(error)); const code = String(error.code || ''); if (quiet) throw error;
      if (/key_(?:locked|file_damaged|missing|other)$|package_other_folder$/.test(code) && !packed) { keyPackage = (await ask('完整恢复包文件（直接回车 = 放弃）：')).replace(/^"|"$/g, ''); password = undefined; if (keyPackage) continue; }
      if (/password_or_package$/.test(code)) { password = undefined; continue; }
      if (/unreadable$/.test(code) && /^(?:y|是)/i.test(await ask('跳过这些内容，继续转换？（y/N）：'))) { accept = true; continue; }
      throw error;
    }
    if (report.locked.length) console.log(`\n保存的${report.locked.includes('vault') ? '模型' : '机器人'}密钥在这个 Windows 账户里打不开，已经另放，请以后在如意里重新填写。`);
    const missing = [...report.unreadable, ...report.gaps], more = missing.length > 20 ? `\n  …还有 ${missing.length - 20} 项，见说明` : '';
    console.log(`\n${report.complete ? '转换完成，已逐个核对' : '转换做完了，但有缺口'}：${report.files} 个文件，${size(report.bytes)}。\n新的数据：${report.target}\n说明：${path.join(report.target, E.REPORT)}`);
    if (missing.length) console.log('没能完整带过来的：' + missing.slice(0, 20).map(row => `\n  ${row.path}（${E.WHY[row.reason || row.kind] || row.reason || row.kind}）`).join('') + more);
    if (packed) console.log('旧的恢复包里本来就没有 HyperLink 记录、代理的工作副本和组件做出的作品。'); else if (report.noWorks) console.log(`旁边没有组件作品的文件夹（${report.noWorks}）。用过配音这类组件的话，请确认它没有放在别处。`);
    console.log(E.LIMITS); const keep = report.complete ? '原来的文件夹还在，确认没有问题以后可以自己删除。' : '请留着原来的文件夹：没能带过来的内容和唯一的密钥都在那里。';
    if (place.explicit) console.log(`你用环境变量指定了数据位置，请把它改成：${report.target}`);
    else if (has('--switch') || !quiet && (report.complete ? /^(?:$|y|是)/i : /^(?:y|是)/i).test(await ask(`下次打开如意时就用新的数据？（${report.complete ? 'Y/n' : 'y/N'}）：`))) { await D.setStartFolder(report.target, report.digest); console.log('好了。现在可以打开如意。'); }
    console.log(keep); return report.complete ? 0 : 2;
  } catch (error) { if (quiet) console.error(explain(error)); return 1; } finally { io.close(); }
}
if (require.main === module) { if (process.argv.includes('--job')) void job(); else interactive(process.argv.slice(2)).then(code => { process.exitCode = code; }, error => { console.error(explain(error)); process.exitCode = 1; }); }
module.exports = { run, explain, TEXT };
