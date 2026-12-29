// 00c-program-start.js - which file is started when Ruyi starts a program by its name.
// Windows and Node look for a bare name in the START FOLDER of the child first and on PATH after that. Most children of
// Ruyi start in the user's work folder, so a git.exe or powershell.exe lying there (cloned, unpacked, downloaded, put
// into a shared folder by somebody else) was started instead of the real one, also by git_status, without a question.
// Every start therefore looks its program up here and starts an absolute path:
//   · parts of Windows (PowerShell, cmd, reg, tasklist, explorer …) come from %SystemRoot% and from nowhere else;
//   · all others from PATH, without its empty and relative entries and without entries inside a work folder;
//   · a name that is not found becomes a path that does not exist: the start fails with ENOENT as before, it is never
//     tried with the bare name again.
// Work folders are the folder of the conversation (inWorkFolder: 12 toolCall runs every tool in it) and the start folder of
// the child. A start that belongs to no conversation, or whose answer is remembered for all of them, leaves out every work
// folder of the settings. What the user wrote into the settings of ONE connector is not a work folder: foldersOfConnector.
// Commands that the user or the model writes are text for a shell and are not touched: in cmd.exe a batch file still finds
// its neighbours. That is why the switch NoDefaultCurrentDirectoryInExePath is not set: children inherit it.
// unit/program-start.test.js; a static check there refuses a new start with a bare name.
// The module refers to nothing in the others (module-dependency-graph): it has its own requires, and 01-config tells it what came with Ruyi.
const {
  programToStart, programFolders, passedOver, missingProgram, workFolders, ofWorkFolder, inWorkFolder, workFoldersOfSettings, foldersOfConnector,
  commandInterpreter, launcherTarget, takenFromStartFolder, programsOfRuyi, spawnDetachedChecked, tooDeepToStart,
} = (() => {
  const files = require('node:fs'), nodePath = require('node:path'), childProcess = require('node:child_process');
  const onWindows = () => process.platform === 'win32';
  const PARTS_OF_WINDOWS = {
    powershell: ['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'], explorer: ['explorer.exe'],
    cmd: ['System32', 'cmd.exe'], reg: ['System32', 'reg.exe'], where: ['System32', 'where.exe'],
    tasklist: ['System32', 'tasklist.exe'], taskkill: ['System32', 'taskkill.exe'], rundll32: ['System32', 'rundll32.exe'],
  };
  // Names that everybody expects to come from the machine, never from a project.
  const COMMAND_FILE = /^(?:git|powershell|pwsh|python[\d.]*|pyw?|node|npm|npx|uvx?|cmd|bash|claude|kimi|rg)(?:\.(?:exe|com|cmd|bat))?$/i;
  const isCommandFile = name => COMMAND_FILE.test(String(name || '').replace(/[ .]+$/, ''));   // Windows drops dots and spaces at the end of a file name

  const windowsFolder = () => [process.env.SystemRoot, process.env.windir].find(dir => /^[a-z]:[\\/]/i.test(String(dir || ''))) || 'C:\\Windows';
  const absolute = dir => (onWindows() ? /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(dir) : nodePath.isAbsolute(dir));   // `\tools` and `C:tools` depend on where the process stands
  const same = (one, two) => nodePath.relative(one, two) === '';
  function programInside(file, folder) {
    if (!file || !folder) return false;
    const rel = nodePath.relative(nodePath.resolve(folder), nodePath.resolve(file));
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + nodePath.sep) && !nodePath.isAbsolute(rel));
  }
  const real = file => { try { return files.realpathSync.native(file); } catch { return nodePath.resolve(file); } };
  const isFile = file => { try { return files.statSync(file).isFile(); } catch { return false; } };

  // ── work folders ──────────────────────────────────────────────────────────────────────────────────────────────────
  const conversation = new (require('node:async_hooks').AsyncLocalStorage)();
  const inWorkFolder = (folder, work) => (folder ? conversation.run(String(folder), work) : work());
  let ofSettings = [];
  function workFoldersOfSettings(config) {
    const { workspaces, recentWorkspaces, defaultWorkspace } = config && typeof config === 'object' ? config : {}, list = rows => (Array.isArray(rows) ? rows : []);
    if (!workspaces && !recentWorkspaces && !defaultWorkspace) return;   // the defaults alone say nothing
    ofSettings = [...list(workspaces).map(row => row && row.path), ...list(recentWorkspaces), defaultWorkspace]
      .map(dir => (typeof dir === 'string' ? dir.trim() : '')).filter(dir => dir && absolute(dir));
  }
  //   cwd         the start folder of the child; own: folders that count as the user's word for this program (foldersOfConnector)
  //   everywhere  the answer is kept for all conversations: no folder of any of them may give it
  function workFolders({ cwd, own, everywhere } = {}) {
    const folder = conversation.getStore();
    return [...new Set([(own || []).some(dir => cwd && same(dir, cwd)) ? '' : cwd, cwd && folder ? '' : process.cwd(), folder, ...(everywhere || !folder ? ofSettings : [])].filter(Boolean))];
  }
  // The home folder or a whole drive as work folder: the user's own programs all lie "inside" it. Then only the folder itself is
  // left out. Profiles are moved to other drives with junctions, so every folder counts as it is written and as where it leads.
  function broad(folder) {
    const known = [require('node:os').homedir(), process.env.ProgramFiles, process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).flatMap(dir => [dir, real(dir)]);
    return [nodePath.resolve(folder), real(folder)].some(whole => nodePath.parse(whole).root === whole || known.some(dir => programInside(dir, whole)));
  }
  // What only an administrator can write to and what came with Ruyi is never part of a work folder.
  let ownFolders = [];   // the ripgrep and the Python of the package
  const ofMachineOrRuyi = dir => [...(onWindows() ? [windowsFolder(), process.env.ProgramFiles, process.env['ProgramFiles(x86)']] : []), ...ownFolders].some(folder => folder && programInside(dir, folder));
  // → dir => does this folder of PATH belong to one of the work folders, itself or through a link?
  function belongsTo(folders) {
    const rows = folders.map(folder => ({ written: nodePath.resolve(folder), leads: real(folder), broad: broad(folder) }));
    const part = (dir, form) => !ofMachineOrRuyi(dir) && rows.some(row => (row.broad ? same(dir, row[form]) : programInside(dir, row[form])));
    return dir => part(dir, 'written') || (!ofMachineOrRuyi(dir) && part(real(dir), 'leads'));
  }
  const ofWorkFolder = (dir, at) => belongsTo(workFolders(at))(dir);
  // The folders that the user named for one connector: the entries of the PATH in its own settings, and its start folder. A start
  // folder that is a work folder (or the home folder, or a drive) is not the connector's own.
  function foldersOfConnector(cwd, env) {
    const named = entriesOf(pathOf(env || {})).filter(dir => dir && absolute(dir));
    const works = () => workFolders({ everywhere: true }).some(folder => same(real(folder), real(cwd)));
    return cwd && !broad(cwd) && !works() ? [nodePath.resolve(cwd), ...named] : named;
  }

  // ── PATH ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  // The value that the child gets. Node does the same: of `PATH` and `Path` in one environment the first one in sorted order counts.
  function valueOf(name, env = process.env) {
    const key = onWindows() ? Object.keys(env).sort().find(key => key.toUpperCase() === name) : name;
    return String((key && env[key]) || '');
  }
  const pathOf = env => valueOf('PATH', env);
  const entriesOf = value => value.split(nodePath.delimiter).map(entry => entry.trim().replace(/^"|"$/g, ''));
  // The folders in which a program may be looked for, in their order; each is judged only when it is reached.
  function* programFolders(at = {}) {
    const { cwd, own = [], env } = at, outside = belongsTo(workFolders(at)), allowed = dir => own.some(folder => same(folder, dir));
    if (onWindows() && cwd && allowed(nodePath.resolve(cwd))) yield nodePath.resolve(cwd);
    for (const dir of entriesOf(pathOf(env))) if (dir && absolute(dir) && (allowed(dir) || !outside(dir))) yield dir;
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
  // As CreateProcess does: .com before .exe, whatever PATHEXT says. Batch files only for callers that can start them, and only
  // when there is no program of that name anywhere: a name that worked before still means the same file.
  function fileNames(name, scripts) {
    const kinds = ['.com', '.exe'], batch = ['.cmd', '.bat'];
    if (!onWindows() || [...kinds, ...batch].includes(nodePath.extname(name).toLowerCase())) return [[name]];
    const order = String(process.env.PATHEXT || '').toLowerCase().split(';');
    return [kinds.map(ext => name + ext), ...(scripts ? [batch.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(ext => name + ext)] : [])];
  }
  function find(names, folders) {
    for (const group of names) for (const dir of folders()) for (const name of group) {
      const file = nodePath.join(dir, name);
      if (startable(file)) return file;
    }
    return '';
  }

  const NOT_FOUND = 'not-found-on-PATH';
  const found = new Map();   // looked up once; again when the file is gone
  // name → the absolute path to start. A path (also a relative one, `.\tool.exe`) is returned as it is: whoever wrote it said where.
  //   cwd, own, everywhere   see workFolders; env: the environment of the child (default: that of Ruyi)
  //   scripts  .cmd and .bat are fine too (the caller goes through batchSafeSpawn)
  //   written  the user or the model wrote this command itself: a program that is only in the start folder may be meant,
  //            unless it has the name of a well-known command
  function programToStart(name, at = {}) {
    const asked = String(name || ''), { cwd, env, own = [], scripts = false, written = false } = at;
    if (!asked || /[\\/]/.test(asked) || (onWindows() && asked.includes(':'))) return name;
    const part = onWindows() && PARTS_OF_WINDOWS[asked.toLowerCase().replace(/\.exe$/, '')];
    if (Array.isArray(part)) return nodePath.join(windowsFolder(), ...part);
    const value = pathOf(env);
    // Other systems look on PATH only. The start folder is searched just when PATH itself names it.
    if (!onWindows() && (!value || entriesOf(value).every(absolute))) return name;
    const key = [asked, scripts, written, cwd, ...workFolders(at), '', ...own, '', value].join('\0'), known = found.get(key);
    if (known && startable(known)) return known;
    let file = find(fileNames(asked, scripts), () => programFolders(at));
    if (!file && written && !isCommandFile(asked)) file = find(fileNames(asked, scripts), () => [nodePath.resolve(cwd || process.cwd())]);
    // Without .cmd: Node refuses to start a batch file (EINVAL), and what is to be said is that nothing is there (ENOENT).
    if (!file) return nodePath.join(onWindows() ? windowsFolder() : '/', NOT_FOUND, asked.replace(/\.(?:cmd|bat)$/i, ''));
    if (found.size >= 256) found.clear();
    found.set(key, file);
    return file;
  }
  // The name that was asked for when programToStart found nothing, for a message in plain words.
  const missingProgram = file => (nodePath.basename(nodePath.dirname(String(file || ''))) === NOT_FOUND ? nodePath.basename(file) : '');
  // The program of that name which comes first (with `written` also in the start folder) and was passed over because its folder belongs
  // to a work folder: the virtual environment of the project, for example. '' when Windows would have come to `file` too.
  function passedOver(name, file, at = {}) {
    if (!onWindows()) return '';
    const dirs = [at.written && at.cwd, ...entriesOf(pathOf(at.env))].filter(dir => dir && absolute(dir)), end = dirs.findIndex(dir => same(dir, nodePath.dirname(String(file || '.')))), belongs = belongsTo(workFolders(at));
    return find(fileNames(name, false), () => (end < 0 ? dirs : dirs.slice(0, end)).filter(belongs));
  }

  // ── batch files ───────────────────────────────────────────────────────────────────────────────────────────────────
  // The interpreter that Node and batchSafeSpawn put in front of a command line.
  function commandInterpreter() {
    const set = String(process.env.ComSpec || '');
    return onWindows() && !absolute(set) ? programToStart('cmd.exe') : set || 'cmd.exe';
  }
  // cmd.exe looks for every bare name in the start folder first, so a launcher that says `node …\cli.js` starts the node.exe of the work
  // folder. Package managers write launchers in a few fixed forms: npm since version 7 (`"%_prog%" "%dp0%\…"`), older npm, pnpm and
  // corepack (`node "%~dp0\…"`), yarn (one line that calls another launcher). Those are not run: the interpreter they name is looked
  // up like every program and started with the same script. → { command, args, env } or null for every other form.
  const PREPARES = /^(?:$|rem\b.*|::.*|:\w+|echo off|goto \w+|setlocal|endlocal|exit \/b(?: %errorlevel%)?|call :find_dp0|\)(?: else \()?|if exist "[^"%]*" \(|if not defined NODE_PATH \(|set "?dp0=[^"%]*"?|set "?PATHEXT=%PATHEXT:;\.JS;=;%"?)$/i;
  const CALLS = /^(?:endlocal & goto #_undefined_# 2>nul \|\| title %comspec% & )?(?:call )?("[^"]+"|[a-z][\w.-]*)((?:\s+(?:--[\w-]+(?:=[^\s"%]+)?|"[^"%]+"))*)\s+%\*$/i;
  const INSIDE_CMD = /^(?:assoc|break|call|cd|chdir|cls|color|copy|date|del|dir|do|echo|else|endlocal|erase|exit|for|ftype|goto|if|in|md|mkdir|mklink|move|not|path|pause|popd|prompt|pushd|rd|rem|ren|rename|rmdir|set|setlocal|shift|start|time|title|type|ver|verify|vol)$/i;
  function textOfLauncher(file) {
    try { return files.statSync(file).size <= 65536 ? files.readFileSync(file, 'utf8') : ''; } catch { return ''; }
  }
  const hereIn = folder => text => text.replace(/%~dp0\\?|%dp0%\\?/gi, () => folder.replace(/\\?$/, '\\'));
  function launcherTarget(file, { env } = {}) {
    const folder = nodePath.dirname(nodePath.resolve(file)), here = hereIn(folder), calls = [], nodePaths = [], fixed = [];
    let prog = '';
    for (const line of textOfLauncher(file).split(/\r?\n/).map(raw => here(raw.trim().replace(/^@/, '')))) {
      const set = /^set "?(_prog|NODE_PATH)=([^"]*?)"?$/i.exec(line), call = CALLS.exec(line);
      if (set && set[1].toLowerCase() === '_prog') { if (absolute(set[2])) fixed.push(set[2]); else prog = set[2]; }
      else if (set) nodePaths.push(set[2]);
      else if (call && !PREPARES.test(line)) calls.push({ program: call[1] === '"%_prog%"' ? prog : call[1].replace(/"/g, ''), args: (call[2].match(/"[^"]+"|\S+/g) || []).map(arg => arg.replace(/"/g, '')) });
      else if (!PREPARES.test(line)) return null;
    }
    const names = calls.map(call => call.program).filter(program => !absolute(program)), name = names[0] || '', beside = nodePath.join(folder, name + '.exe');
    const { program, args } = calls[calls.length - 1] || {}, script = (args || []).find(arg => !arg.startsWith('--'));
    if (!program || program.includes('%') || calls.some(call => JSON.stringify(call.args) !== JSON.stringify(args))) return null;
    // One line that calls another launcher.
    if (!names.length) return calls.length === 1 && !nodePaths.length && /\.(?:cmd|bat)$/i.test(program) && isFile(program) ? { command: nodePath.normalize(program), args, env: {} } : null;
    if (names.length > 1 || INSIDE_CMD.test(name) || [...fixed, ...calls.map(call => call.program).filter(absolute)].some(one => !same(one, beside)) || !script || !absolute(script) || !isFile(script)) return null;
    // pnpm tells the program where its packages are: one value for an environment without NODE_PATH, one that is put in front of it.
    const before = valueOf('NODE_PATH', env), value = (nodePaths.find(one => /%NODE_PATH%/i.test(one) === !!before) ?? nodePaths[0] ?? '').replace(/%NODE_PATH%/gi, () => before);
    return value.includes('%') ? null : { command: isFile(beside) ? beside : name, args: args.map(arg => (absolute(arg) ? nodePath.normalize(arg) : arg)), env: value ? { NODE_PATH: value } : {} };
  }
  // Every other batch file goes through cmd.exe. Does it call a program by its bare name that lies in the start folder? → { name, file } or null.
  // Not asked for a batch file that lies there itself (its neighbours are meant) and in a connector's own folder.
  function takenFromStartFolder(file, { cwd, env, own = [] } = {}) {
    const folder = nodePath.resolve(cwd || process.cwd());
    if (!onWindows() || own.some(dir => same(dir, folder)) || same(nodePath.dirname(nodePath.resolve(file)), folder)) return null;
    const endings = ['', ...new Set(['.com', '.exe', '.bat', '.cmd', ...valueOf('PATHEXT', env).toLowerCase().split(';').filter(Boolean)])];
    for (const name of namesCalledIn(nodePath.resolve(file))) for (const ending of endings) {
      if ((ending || nodePath.extname(name)) && isFile(nodePath.join(folder, name + ending))) return { name, file: nodePath.join(folder, name + ending) };
    }
    return null;
  }
  // The places of a batch file where a command stands, and well-known commands in `SET NODE_EXE=node`; also in the batch files it calls by a path.
  // At such a place a redirection, `start` with its title and options and `cmd /c` may come before the program.
  const PLACE = /^[ \t@]*|[(&|'`][ \t@]*|\b(?:call|do|else)[ \t@]+|\bif[ \t]+(?:\/i[ \t]+)?(?:not[ \t]+)?(?:exist[ \t]+(?:"[^"\r\n]*"|\S+)|defined[ \t]+\S+|errorlevel[ \t]+\d+|\S+[ \t]*==[ \t]*\S+)[ \t@]+/;
  const OPTION = /[ \t]+(?:\/d[ \t]+(?:"[^"\r\n]*"|[^\s"\/]\S*)|\/[^\s\/"]+)/.source;   // of start; the first words in quotes are its title
  const BEFORE = /\d?[<>]{1,2}[ \t]*(?:&\d|"[^"\r\n]*"|[^\s"&|<>()]+)[ \t]+|"?(?:cmd(?:\.exe)?|%comspec%)"?(?:[ \t]*\/[^\s\/"]+)+[ \t]+"?/;
  const COMMAND_STANDS = new RegExp(`(?<=(?:${PLACE.source})(?:${BEFORE.source}|start(?:${OPTION})*(?:[ \\t]+"[^"\\r\\n]*"(?:${OPTION})*[ \\t]+|[ \\t]+(?!")))*)"?([a-z][\\w.+-]*)"?(?=[\\s&|)'<>]|$)`, 'gim');
  function namesCalledIn(file, depth = 0) {
    const folder = nodePath.dirname(file), text = hereIn(folder)(textOfLauncher(file).replace(/^[ \t@]*(?:rem\b|::).*$/gim, '').replace(/\^(?=\w)/g, ''));
    const commands = [...text.matchAll(COMMAND_STANDS)].map(match => match[1]).filter(name => !INSIDE_CMD.test(name));
    const words = [...text.matchAll(/\bset[ \t]+"?[^=\r\n"]+=([a-z][\w.+-]*)(?=["\s&|)]|$)/gim)].map(match => match[1]).filter(isCommandFile);
    const inner = depth < 3 ? [...text.matchAll(/"([a-z]:[^"%]*\.(?:cmd|bat))"|(?<![\w"])([a-z]:\\[^\s"%&|<>()]*\.(?:cmd|bat))\b/gi)].flatMap(match => namesCalledIn(nodePath.normalize(match[1] || match[2]), depth + 1)) : [];
    // A launcher that asks for the program beside it takes that one: npx.cmd in the folder of Node.
    const beside = name => text.toLowerCase().includes('\\' + name.toLowerCase() + '.exe"') && isFile(nodePath.join(folder, name + '.exe'));
    return [...new Set([...words, ...commands])].filter(name => !beside(name)).concat(inner);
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
  // Windows starts nothing in a folder whose path has more than 258 characters, with the switch for long paths or without it, and answers
  // ENOENT, as if the program were missing. Reading and writing files there works. → the sentence that says so, or ''.
  function tooDeepToStart(folder) {
    const length = onWindows() && folder ? nodePath.resolve(String(folder)).length : 0;
    return length <= 258 ? '' : `工作文件夹的完整路径有 ${length} 个字符，Windows 不能在那里启动程序（最多 258 个）。请把它移到短一些的位置，或改用上一级文件夹；里面的文件照样能读写。`
      + ` / The full path of the work folder has ${length} characters, and Windows starts no program in it (258 at most). Move it to a shorter place or use a folder above it; its files can still be read and written.`;
  }
  const programsOfRuyi = dirs => { ownFolders = dirs.filter(Boolean); };
  return {
    programToStart, programFolders, passedOver, missingProgram, workFolders, ofWorkFolder, inWorkFolder, workFoldersOfSettings, foldersOfConnector,
    commandInterpreter, launcherTarget, takenFromStartFolder, programsOfRuyi, spawnDetachedChecked, tooDeepToStart,
  };
})();
