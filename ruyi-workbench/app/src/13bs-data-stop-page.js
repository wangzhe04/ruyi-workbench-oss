// The start that opens no data (01v DataSigns): the folder was saved with the withdrawn encryption, or the list that names
// the present data cannot be followed. Nothing in the folder is changed. A small server of its own shows one page that says
// what to do; it does not hold the folder, because the converter needs it. The commands print the same words.
const DataStop = (() => {
  const IDLE_MS = 10 * 60 * 1000;
  const variable = () => ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME'].find(name => process.env[name]) || '';
  // Every value in the texts is a path or the name of a variable; `at` marks it, so that the page can set it apart.
  const at = value => '\u0001' + value + '\u0002';
  function words(found) {
    const data = at(dataRoot()), install = at(externalRoot()), named = variable(), missed = missedDataRoot();
    const away = missed?.path ? [[`登记的数据位置 ${at(missed.path)} 现在打不开。如果你已经转换过，请先接好那个硬盘，再打开如意。`], [`The registered place of your data, ${at(missed.path)}, cannot be opened now. If you have converted already, connect that disk first, then open Ruyi.`]] : [[], []];
    if (found.stop === 'busy') return {
      zh: { title: '现在读不了你的数据', before: [`有一个文件打不开：${at(found.file)}`, `没有改动任何文件。数据文件夹：${data}`, ...away[0]], steps: ['数据在移动硬盘或网络硬盘上时，先接好它。否则关掉可能正开着它的程序，或者重新启动电脑。', '再打开如意。'], after: ['还是这样时，把这一页发给支持人员。'] },
      en: { title: 'Your data cannot be read now', before: [`A file cannot be opened: ${at(found.file)}`, `No file was changed. Data folder: ${data}`, ...away[1]], steps: ['If your data is on an external or network drive, connect it first. Otherwise close the program that may have the file open, or restart the computer.', 'Open Ruyi again.'], after: ['If it stays like this, send this page to the support.'] },
    };
    if (found.stop === 'encrypted') return {
      zh: { title: '这份数据要先转成普通数据', before: [`如意 ${VERSION} 没有打开这个数据文件夹，也没有改动里面的任何文件：${data}`, '它是用 3.1 测试版里的「工作数据加密」保存的。这个功能已经取消，如意不能再直接打开它。', ...away[0]],
        steps: [`打开安装文件夹 ${install}，双击 Convert-Encrypted-Data.cmd。这个页面可以开着。`, '问到数据文件夹时，填上面那个位置。数据会转到一个新文件夹，原来的只读取。',
          named ? `转换完以后，把环境变量 ${named} 改成新文件夹。然后关掉如意，再打开。` : '问「下次打开如意时就用新的数据？」时，输入 y 再按回车。然后关掉如意，再打开。'],
        after: ['换过电脑、重装过系统：需要以前导出的「完整恢复包」和它的口令。没有恢复包，这些数据谁也打不开。', '暂时不想转换：如意 3.2 还能照常打开它。'] },
      en: { title: 'This data has to be converted first', before: [`Ruyi ${VERSION} did not open this data folder and changed no file in it: ${data}`, 'It was saved with “work data encryption” of the 3.1 previews. That feature was withdrawn, and Ruyi can no longer open such data itself.', ...away[1]],
        steps: [`Open the program folder ${install} and run Convert-Encrypted-Data.cmd. This page can stay open.`, 'When it asks for the data folder, enter the place above. The data goes to a new folder; the old one is only read.',
          named ? `Afterwards set the environment variable ${named} to the new folder. Then close Ruyi and open it again.` : 'When it asks whether Ruyi should use the new data next time, type y and press Enter. Then close Ruyi and open it again.'],
        after: ['After a new computer or a new installation of Windows you need the full recovery package that you exported earlier, and its password. Without it nobody can open this data.', 'If you do not want to convert it now: Ruyi 3.2 still opens it.'] },
    };
    // A start record names this folder. When it has another name the start goes to the usual place, and older data can be there.
    const usual = dataRootSource() === 'preference' ? Object.values(defaultDataRoots()).find(dir => bootRootPreferenceFold(dir) !== bootRootPreferenceFold(dataRoot()) && lstatOrNull(dir)) : '';
    return {
      zh: { title: '如意没有打开这份数据', before: [`没有改动任何文件。数据文件夹：${data}`, `登记文件 ${at(path.join(dataRoot(), ...found.file.split('/')))} 读不出，或者它指的那一份数据不见了。请不要删除 .work-data 文件夹：你的数据可能就在里面。`, ...away[0]],
        steps: ['重新启动电脑，再打开如意。', `还是这样，而且你有备份：给这个数据文件夹换个名字，不要删除它。再打开如意，${usual ? `它会打开 ${at(usual)}，那里可能是更早的数据，不是现在这一份` : '它会从空的开始'}；在「设置 → 通用 → 权限与安全 → 备份与恢复」里恢复备份。`, '没有备份：把这一页发给支持人员。'], after: [] },
      en: { title: 'Ruyi did not open this data', before: [`No file was changed. Data folder: ${data}`, `The list ${at(path.join(dataRoot(), ...found.file.split('/')))} cannot be read, or the data that it names is gone. Do not delete the folder .work-data: your data may be in it.`, ...away[1]],
        steps: ['Restart the computer and open Ruyi again.', `If it stays like this and you have a backup: give this data folder another name, do not delete it. Open Ruyi again; ${usual ? `it opens ${at(usual)}, which may hold older data, not the present one` : 'it begins empty'}. Restore the backup under Settings → General → Permissions & safety → Backup and restore.`, 'Without a backup, send this page to the support.'], after: [] },
    };
  }
  const plain = value => value.replaceAll('\u0001', '').replaceAll('\u0002', '');
  const print = found => Object.values(words(found)).map(part => plain([part.title, ...part.before, ...part.steps.map((step, n) => `${n + 1}. ${step}`), ...part.after].join('\n'))).join('\n\n');
  // The browser says which language it prefers. Without a word about it Chinese comes first.
  const english = header => {
    const weight = tag => Math.max(0, ...String(header || '').slice(0, 512).toLowerCase().split(',').map(part => { const [name, q] = part.trim().split(/\s*;\s*q\s*=\s*/); return name === tag || name.startsWith(tag + '-') ? q === undefined ? 1 : Number(q) || 0 : 0; }));
    return weight('en') > weight('zh');
  };
  function page(found, inEnglish) {
    const both = words(found), order = inEnglish ? ['en', 'zh'] : ['zh', 'en'], safe = value => value.replace(/[&<>"]/g, sign => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]).replaceAll('\u0001', '<code>').replaceAll('\u0002', '</code>');
    const part = (lang, heading) => { const text = both[lang], rows = list => list.map(row => `<p>${safe(row)}</p>`).join(''); return `<section lang="${lang === 'zh' ? 'zh-CN' : 'en'}"><${heading}>${safe(text.title)}</${heading}>${rows(text.before)}<ol>${text.steps.map(step => `<li>${safe(step)}</li>`).join('')}</ol>${rows(text.after)}</section>`; };
    return `<!doctype html><html lang="${inEnglish ? 'en' : 'zh-CN'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${safe(both[order[0]].title)}</title><style>`
      + 'body{margin:0;font:15px/1.7 system-ui,"Segoe UI","Microsoft YaHei",sans-serif;background:#f5f6f8;color:#1d2430}main{max-width:720px;margin:6vh auto;padding:24px 28px;background:#fff;border:1px solid #d9dde5;border-radius:10px}h1{font-size:20px;margin:0 0 12px}h2{font-size:16px;margin:20px 0 8px}p{margin:8px 0}ol{margin:12px 0;padding-left:24px}li{margin:6px 0}code{font:13px Consolas,monospace;background:#eef0f4;border-radius:4px;padding:1px 5px;overflow-wrap:anywhere;user-select:all}section+section{border-top:1px solid #e3e6ec;margin-top:20px}'
      + '@media (prefers-color-scheme:dark){body{background:#11161f;color:#e6e9ef}main{background:#1a2230;border-color:#33425e}code{background:#253047}section+section{border-color:#33425e}}'
      + `</style></head><body><main>${part(order[0], 'h1')}${part(order[1], 'h2')}</main></body></html>`;
  }

  // Asked with the folder in hand, before the first write (13 startServer, 14 withSelectedWorkDataRoot). null: open it. From
  // the moment that it says stop nothing in this process makes a folder or writes a log line any more (00 ensureDirs, 04 logEvent).
  async function look() {
    let found; try { found = await DataSigns.look(dataRoot()); } catch (error) { return unreadable(error); }
    return found.stop ? stop(found) : null;
  }
  const stop = found => { leaveDataRootAlone(); return found; };
  // The list or the key file cannot be read, or the settings beside a key file. Without them nobody can tell what the folder is.
  function unreadable(error) { if (!error?.syscall) throw error; return stop({ stop: 'busy', root: dataRoot(), sign: '', file: error.path || dataRoot(), cause: String(error.code) }); }
  // The check of the list when the folder is opened (01v WorkDataManifest, 01z) is stricter than the look: it also refuses links on the way.
  // A disk that does not answer says nothing about the list: the page names the file then, whatever was being opened.
  function damaged(error) {
    const disk = [error, error?.cause].find(row => row?.syscall && !DataSigns.missing(row)); if (disk) return unreadable(disk);
    if (!/^work_data_manifest\.|^work_data_root\.(?:manifest_alias|generation_unrecognized|control_invalid)$/.test(String(error?.code || ''))) return null;
    return stop({ stop: 'damaged', root: dataRoot(), sign: 'list', file: '.work-data/active-v1.json' });
  }
  // The folder could not even be locked (13 startServer), because its drive is away. Nobody holds anything then. Only an answer about the
  // folder or one above it counts: another Ruyi that has it open, the lock itself and the folder for temporary files are told as ever.
  function away(error, roots) {
    if (error?.held || error?.ownershipRetained === true || error?.helperMayStillRun === true) return null;
    const above = (file, root) => { const rest = path.relative(file, root); return rest !== '..' && !rest.startsWith('..' + path.sep) && !path.isAbsolute(rest); };
    const disk = [error, error?.cause].find(row => row?.syscall && typeof row.path === 'string' && path.isAbsolute(row.path));
    return disk && roots.some(root => above(disk.path, root)) ? unreadable(disk) : null;
  }
  // After a start on data without a list: a line in the log if encrypted data lies beside it that no list names. It stays as it is.
  async function noteUnnamed() {
    try { const beside = sealedFilesIn('.work-data/generations'); for (const name of await DataSigns.unnamed(dataRoot())) beside.add(name.slice(0, 12) + '…'); beside.tell(); } catch { /* only a line in the log */ }
  }
  // For the commands without a page: the same words, exit code 1.
  function refusal(found) { const text = print(found); return Object.assign(new Error(text), { code: 'data_signs.' + found.stop, stack: text }); }

  async function serve(found, opts, host) {
    let idle = null; const desktop = desktopLifetimeBootstrap !== null, code = 'data_signs.' + found.stop;
    const wait = server => { clearTimeout(idle); if (!desktop) { idle = setTimeout(() => { server.close(() => process.exit(0)); server.closeAllConnections(); }, IDLE_MS); idle.unref?.(); } };
    const server = http.createServer((req, res) => {
      const reply = (status, type, body) => { res.writeHead(status, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" }); res.end(req.method === 'HEAD' ? undefined : body); };
      if (!hostAllowed(req)) return reply(403, 'text/plain', 'Forbidden');
      let pathname; try { ({ pathname } = new URL(req.url, 'http://x')); } catch { return reply(400, 'text/plain', 'Bad request'); }
      const refused = JSON.stringify({ ok: false, error: { code, params: {}, message: code } });
      if (pathname === '/health') return reply(200, 'application/json', JSON.stringify({ ok: false, version: VERSION, stopped: code }));
      if (pathname.startsWith('/api/')) return reply(503, 'application/json', refused);
      if (!['GET', 'HEAD'].includes(req.method)) return reply(405, 'text/plain', 'Method not allowed');
      wait(server);     // only the page itself: an old tab that goes on asking must not keep the process and the port
      return reply(200, 'text/html', page(found, english(req.headers['accept-language'])));
    });
    const port = await listenWithFallback(server, Number(opts?.port || process.env.PORT || DEFAULT_PORT), host); Object.assign(RUNTIME, { host, port }); wait(server);
    const shown = host.includes(':') ? `[${host}]` : host, url = `http://${shown}:${port}`; console.log(print(found) + `\n\n${url}`);
    if (typeof DesktopLifetimeHooks.capture === 'function') DesktopLifetimeHooks.capture({ server, listener: { host, port } });
    if (opts?.open && !desktop) void spawnDetachedChecked('cmd.exe', ['/c', 'start', '', url], { detached: true, windowsHide: true, stdio: 'ignore' }).then(started => { if (!started.ok) console.error(`--open: ${started.error}. ${url}`); });
    return { stopped: true, found, server, url, port, host };
  }
  return Object.freeze({ look, noteUnnamed, damaged, away, refusal, serve, page, print });
})();
Object.assign(DataStopHooks, { look: DataStop.look, noteUnnamed: DataStop.noteUnnamed, damaged: DataStop.damaged, away: DataStop.away, serve: DataStop.serve });
