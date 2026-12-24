// 00c-program-start.js - which file is started when Ruyi starts a program by its name.
// Windows and Node look for a bare name in the START FOLDER of the child first and on PATH after that. Most children of
// Ruyi start in the user's work folder, so a git.exe or powershell.exe lying there (cloned, unpacked, downloaded, put
// into a shared folder by somebody else) was started instead of the real one, also by git_status, without a question.
// Every start therefore looks its program up here and starts an absolute path:
//   · parts of Windows (PowerShell, cmd, reg, tasklist, explorer …) come from %SystemRoot% and from nowhere else;
//   · all others from PATH, without its empty and relative entries and without entries inside the work folder;
//   · a name that is not found becomes a path that does not exist: the start fails with ENOENT as before, it is never
//     tried with the bare name again.
// Commands that the user or the model writes are text for a shell and are not touched: in cmd.exe a batch file still finds
// its neighbours. That is why the switch NoDefaultCurrentDirectoryInExePath is not set: children inherit it.
// unit/program-start.test.js; a static check there refuses a new start with a bare name.
// The module refers to nothing in the others (module-dependency-graph): it has its own requires, and 01-config tells it what came with Ruyi.
const { programToStart, programFolders, ofWorkFolder, commandInterpreter, npmLauncherTarget, programsOfRuyi, spawnDetachedChecked } = (() => {
  const files = require('node:fs'), nodePath = require('node:path'), childProcess = require('node:child_process');
  const onWindows = () => process.platform === 'win32';
  const PARTS_OF_WINDOWS = {
    powershell: ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'], explorer: ['explorer.exe'],
    cmd: ['System32', 'cmd.exe'], reg: ['System32', 'reg.exe'], where: ['System32', 'where.exe'],
    tasklist: ['System32', 'tasklist.exe'], taskkill: ['System32', 'taskkill.exe'],
  };
  // Names that everybody expects to come from the machine, never from a project.
  const COMMAND_FILE = /^(?:git|powershell|pwsh|python[\d.]*|pyw?|node|npm|npx|uvx?|cmd|bash|claude|kimi|rg)(?:\.(?:exe|com|cmd|bat))?$/i;
  const isCommandFile = name => COMMAND_FILE.test(String(name || '').replace(/[ .]+$/, ''));   // Windows drops dots and spaces at the end of a file name

  const windowsFolder = () => [process.env.SystemRoot, process.env.windir].find(dir => /^[a-z]:[\\/]/i.test(String(dir || ''))) || 'C:\\Windows';
  const absolute = dir => (onWindows() ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(dir) : nodePath.isAbsolute(dir));   // `\tools` and `C:tools` depend on where the process stands
  function programInside(file, folder) {
    if (!file || !folder) return false;
    const rel = nodePath.relative(nodePath.resolve(folder), nodePath.resolve(file));
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + nodePath.sep) && !nodePath.isAbsolute(rel));
  }
  // Is this PATH entry part of the work folder? What only an administrator can write to and what came with Ruyi is not.
  // With the home folder or a whole drive as work folder, the user's own programs all lie "inside" it: then only the folder
  // itself is left out.
  let ownFolders = [];   // the ripgrep and the Python of the package
  const inOneOf = (dir, known) => known.some(folder => folder && programInside(dir, folder));
  const ofMachineOrRuyi = dir => inOneOf(dir, [...(onWindows() ? [windowsFolder(), process.env.ProgramFiles, process.env['ProgramFiles(x86)']] : []), ...ownFolders]);
  function ofWorkFolder(dir, folder) {
    if (!programInside(dir, folder) || ofMachineOrRuyi(dir)) return false;
    const whole = nodePath.resolve(folder), { ProgramFiles, APPDATA, LOCALAPPDATA } = process.env;
    const broad = nodePath.parse(whole).root === whole || [require('node:os').homedir(), ProgramFiles, APPDATA, LOCALAPPDATA].some(known => known && programInside(known, whole));
    return !broad || nodePath.relative(whole, nodePath.resolve(dir)) === '';
  }
  // The value of PATH that the child gets. Node does the same: of `PATH` and `Path` in one environment the first one in sorted order counts.
  function pathOf(env = process.env) {
    const key = onWindows() ? Object.keys(env).sort().find(name => name.toUpperCase() === 'PATH') : 'PATH';
    return String((key && env[key]) || '');
  }
  const entriesOf = value => value.split(nodePath.delimiter).map(entry => entry.trim().replace(/^"|"$/g, ''));
  // The folders of PATH in which a program may be looked for. cwd: the start folder of the child (default: where Ruyi stands).
  function programFolders({ cwd, env } = {}) {
    const folder = cwd || process.cwd();
    return entriesOf(pathOf(env)).filter(dir => dir && absolute(dir) && !ofWorkFolder(dir, folder));
  }

  function startable(file) {
    try {
      const stat = files.statSync(file, { throwIfNoEntry: false });
      if (!stat || !stat.isFile()) return false;
      if (!onWindows()) files.accessSync(file, files.constants.X_OK);
      return true;
    } catch (error) {
      // Programs of the Microsoft Store (python.exe in WindowsApps) can be started but not opened: only the link itself can be read.
      if (!onWindows() || !['EACCES', 'EPERM', 'UNKNOWN'].includes(error && error.code)) return false;
      try { return !files.lstatSync(file).isDirectory(); } catch { return false; }
    }
  }
  const real = file => { try { return files.realpathSync.native(file); } catch { return nodePath.resolve(file); } };
  // As CreateProcess does: .com before .exe, whatever PATHEXT says. Batch files only for callers that can start them, and only
  // when there is no program of that name anywhere: a name that worked before still means the same file.
  function fileNames(name, scripts) {
    const kinds = ['.com', '.exe'], batch = ['.cmd', '.bat'];
    if (!onWindows() || [...kinds, ...batch].includes(nodePath.extname(name).toLowerCase())) return [[name]];
    const order = String(process.env.PATHEXT || '').toLowerCase().split(';');
    return [kinds.map(ext => name + ext), ...(scripts ? [batch.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(ext => name + ext)] : [])];
  }
  function find(names, folders) {
    for (const group of names) for (const dir of folders) for (const name of group) {
      const file = nodePath.join(dir, name);
      if (startable(file)) return file;
    }
    return '';
  }

  const found = new Map();   // looked up once; again when the file is gone
  // name → the absolute path to start. A path (also a relative one, `.\tool.exe`) is returned as it is: whoever wrote it said where.
  //   cwd      the start folder of the child, env its environment (default: those of Ruyi)
  //   scripts  .cmd and .bat are fine too (the caller goes through batchSafeSpawn)
  //   written  the user or the model wrote this command itself: a program that is only in the start folder may be meant,
  //            unless it has the name of a well-known command
  function programToStart(name, { cwd, env, scripts = false, written = false } = {}) {
    const asked = String(name || '');
    if (!asked || /[\\/]/.test(asked) || (onWindows() && asked.includes(':'))) return name;
    const part = onWindows() && PARTS_OF_WINDOWS[asked.toLowerCase().replace(/\.exe$/, '')];
    if (Array.isArray(part)) return nodePath.join(windowsFolder(), ...part);
    const value = pathOf(env), folder = cwd || process.cwd();
    // Other systems look on PATH only. The start folder is searched just when PATH itself names it.
    if (!onWindows() && (!value || entriesOf(value).every(absolute))) return name;
    const key = [asked, scripts, written, folder, value].join('\0'), known = found.get(key);
    if (known && startable(known)) return known;
    // An entry can also be a link that leads into the work folder: seen on the real path of what was found.
    const leadsInside = dir => !ofMachineOrRuyi(dir) && ofWorkFolder(real(dir), real(folder));
    let folders = programFolders({ cwd: folder, env }), file = '';
    while ((file = find(fileNames(asked, scripts), folders)) && leadsInside(nodePath.dirname(file))) {
      folders = folders.filter(dir => nodePath.relative(dir, nodePath.dirname(file)) !== '');
    }
    if (!file && written && !isCommandFile(asked)) file = find(fileNames(asked, scripts), [nodePath.resolve(folder)]);
    if (!file) return nodePath.join(onWindows() ? windowsFolder() : '/', 'not-found-on-PATH', asked);
    if (found.size >= 256) found.clear();
    found.set(key, file);
    return file;
  }

  // The interpreter that Node and batchSafeSpawn put in front of a command line.
  function commandInterpreter() {
    const set = String(process.env.ComSpec || '');
    return onWindows() && !absolute(set) ? programToStart('cmd.exe') : set || 'cmd.exe';
  }
  // The launchers that npm writes (cmd-shim) end in `"%_prog%" [node flags] "%dp0%\…\cli.js" %*`, with `_prog=node` when no node.exe lies
  // beside them. cmd.exe then looks for that node in the start folder first, so such a launcher is not run: Node is found the way
  // every program is and started with the same script. Launchers of any other form go through cmd.exe.
  function npmLauncherTarget(file, at) {
    let text = '';
    try { if (files.statSync(file).size <= 8192) text = files.readFileSync(file, 'utf8'); } catch { return null; }
    const call = /"%_prog%"[ \t]+((?:--[\w-]+(?:=[^\s"%]+)?[ \t]+)*)"%dp0%\\([^"%\r\n]+)"[ \t]+%\*\s*$/.exec(text);
    const sets = text.match(/^[ \t@]*SET[ \t]+.*$/gim) || [];
    if (!call || !/_prog=node"/i.test(text) || sets.some(line => !/SET[ \t]+"?(?:dp0|_prog|PATHEXT)=/i.test(line))) return null;
    const folder = nodePath.dirname(nodePath.resolve(file)), script = nodePath.join(folder, call[2]), beside = nodePath.join(folder, 'node.exe');
    if (!files.existsSync(script)) return null;
    return { command: files.existsSync(beside) ? beside : programToStart('node.exe', at), args: [...call[1].split(/[ \t]+/).filter(Boolean), script] };
  }

  // 分离式外部启动(打开文件/网址/编辑器/资源管理器)的共用入口。病根:cp.spawn 找不到程序、没权限、被策略拦
  // (ENOENT / EACCES / EPERM)时【不】同步抛出,而是稍后在 ChildProcess 上发 'error' 事件;裸写
  // spawn(...).unref() 没有监听者,这个事件就成了 uncaughtException,startServerInner 的兜底会 process.exit(1)
  // —— 一次「打开」失败(注册表里残留的默认浏览器路径、卸掉的编辑器、被 AppLocker 拦的 explorer.exe)带走整个
  // 工作台:在飞回合、MCP 子进程、待决权限全丢,而工具先前已经回了「opened」。
  // 这里先挂 'error' 监听再 unref,并以 promise 交回启动结果:'spawn' 事件 → { ok:true },'error' → { ok:false, error }。
  // 同步抛出(参数非法)照旧同步抛给调用方,与原来 try { spawn().unref() } catch 的语义一致;成功路径的参数、
  // detached/stdio/windowsHide 全由调用方原样传入,行为不变。不关心结果的调用方可以不 await(错误已被吸收)。
  function spawnDetachedChecked(command, args, options) {
    const child = childProcess.spawn(programToStart(command, options), args || [], options);
    const started = new Promise(resolve => {
      child.on('error', error => resolve({ ok: false, error: (error && error.message) || String(error), code: (error && error.code) || null }));
      child.once('spawn', () => resolve({ ok: true, pid: child.pid }));
    });
    child.unref();
    return started;
  }
  const programsOfRuyi = dirs => { ownFolders = dirs.filter(Boolean); };
  return { programToStart, programFolders, ofWorkFolder, commandInterpreter, npmLauncherTarget, programsOfRuyi, spawnDetachedChecked };
})();
