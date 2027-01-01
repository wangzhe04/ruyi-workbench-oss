// 01d-win-cmdline.js - 架构还债批 3·B: 从 01-config.js 搬出的 Windows 命令行包装与整行长度预算(batchSafeSpawn / cmd8191 防线;搬家时零行为变更,其后 quoteWinArg 补了 CRT 层反斜杠转义)。
// Node >=18.20/20.12/22/24 refuse to spawn a .cmd/.bat with shell:false and throw "spawn EINVAL"
// (CVE-2024-27980). The intranet `claude` is almost always claude.cmd, so route batch launchers
// through cmd.exe with verbatim, manually-quoted args (the cross-spawn-proven pattern).
function isBatchLauncher(command) {
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(String(command || ''));
}
// 一个实参要过【两层】解析,两层都得对(只顾一层是历史上的两类事故):
//   ① cmd.exe(/d /s /c "整行" 与 .cmd 垫片里的 %*):只认 `"` 切换引号态 —— 引号态里 ^ & | < > ( ) 都是字面量。
//      所以每个 `"` 必须成对地出现(写成 `""`,一进一出,引号态不被带歪),元字符才始终被护在引号里。
//   ② 目标进程的 C 运行时(Node/Python/MSVCRT 2008+ 同规则):按 `2N 个反斜杠 + "` → N 个反斜杠并翻转引号态、
//      `2N+1 个反斜杠 + "` → N 个反斜杠 + 字面 `"`;引号态内的 `""` → 一个字面 `"`;其余反斜杠原样。
// 只做 `"`→`""` 过得了 ① 却过不了 ②:参数里本来就有「反斜杠 + 引号」(JSON.stringify 的 `\"`,--agents 里角色 prompt
// 带双引号时必现)时,`\""` 在 ② 眼里是「转义引号 + 一个落单引号」—— 落单的那个把引号态关掉,后面的空格把参数劈开;
// 含空格且以 `\` 结尾的路径(`C:\My Docs\`)同理,收尾的 `\"` 被当成转义引号吞掉。修法按 ② 的规则补反斜杠:
// 每个 `"` 前面那一串反斜杠、以及结尾引号前面那一串反斜杠都加倍;`"` 仍写成 `""`(① 不变)。
// %、! 在 cmd 里即使在引号内也会展开,这里没有通用的转义,保持原状(只在判据里触发加引号)。
// 动态文本实参里的 % ! 由下面的 neutralizeCmdTextArgs 在 batchSafeSpawn 里先换成全角(安全走查 W5)。
function quoteWinArg(a) {
  a = String(a);
  if (a === '') return '""';
  if (!/[\s"^&|<>()%!]/.test(a)) return a;
  let out = '"', backslashes = 0;   // 逐字符一遍过(反斜杠串先攒着,看到后一个字符再定怎么写),不用回溯正则
  for (const ch of a) {
    if (ch === '\\') { backslashes++; continue; }
    out += ch === '"' ? '\\'.repeat(backslashes * 2) + '""' : '\\'.repeat(backslashes) + ch;
    backslashes = 0;
  }
  return out + '\\'.repeat(backslashes * 2) + '"';
}
// 安全走查 W5:%、! 在 cmd.exe 里【即使在双引号内】也会展开(%VAR%、%CMDCMDLINE%、延迟展开的 !VAR!),quoteWinArg 无从转义。
// 展开结果里可以带出一个裸 `"`,把引号态翻掉,后面的 & | 就成了命令分隔符 —— 即 `%CMDCMDLINE:~-1%&calc&` 一类的注入。
// 经 .cmd 垫片起 CLI 时,命令行上那些【给模型看的动态文本】(项目角色的 prompt / description 经 --agents JSON、用户 append 与
// 技能/记忆/账本摘要经 --append-system-prompt、角色的工具清单与模型名)里的 % 与 ! 换成全角 ％ ！:它们只是提示/名字文本,换字无害,
// 换完 cmd 眼里就没有可展开的字符了。路径类实参(--add-dir / --mcp-config / --resume …)必须保真,不在此列。
// 只处理「值紧跟在这些旗标后面」的形态(`--flag value` 与 `--flag=value`);其余实参原样不动。纯函数,返回新数组。
const CMD_TEXT_VALUE_FLAGS = new Set([
  '--append-system-prompt', '--system-prompt', '--agents', '--prompt',
  '--allowed-tools', '--allowedTools', '--disallowed-tools', '--disallowedTools', '--tools', '--model', '--effort',
]);
function neutralizeCmdMetaChars(value) {
  // Literal line breaks terminate .cmd input even inside its quoted %* expansion.
  // Dynamic model text uses spaces on this batch-only path; JSON escaped \n and native executables keep their bytes.
  return String(value).replace(/\r\n|[\r\n]/g, ' ').replace(/%/g, '％').replace(/!/g, '！');
}
function neutralizeCmdTextArgs(args) {
  const out = Array.isArray(args) ? args.slice() : [];
  for (let i = 0; i < out.length; i++) {
    const a = out[i];
    if (typeof a !== 'string') continue;
    if (CMD_TEXT_VALUE_FLAGS.has(a)) {
      if (i + 1 < out.length && typeof out[i + 1] === 'string') { out[i + 1] = neutralizeCmdMetaChars(out[i + 1]); i += 1; }
      continue;
    }
    const eq = a.indexOf('=');
    if (eq > 2 && a.startsWith('--') && CMD_TEXT_VALUE_FLAGS.has(a.slice(0, eq))) out[i] = a.slice(0, eq + 1) + neutralizeCmdMetaChars(a.slice(eq + 1));
  }
  return out;
}
// The line that cmd.exe gets for a launcher; the outer quotes are stripped by /s. The launcher always stands in quotes: without them
// cmd.exe ends its path at a comma, a semicolon or an equals sign.
function batchCommandLine(file, args) {
  const launcher = quoteWinArg(file);
  return '"' + [launcher.startsWith('"') ? launcher : '"' + launcher + '"', ...neutralizeCmdTextArgs(args).map(quoteWinArg)].join(' ') + '"';
}
// Returns { command, args, opts } ready for cp.spawn/spawnSync — transparently wrapping .cmd/.bat.
// at: { cwd, env, … } of the start (00c programToStart, workFolders). The launchers of package managers are not run: what they
// start is started (00c launcherTarget). env in the answer: what such a launcher sets for its program (see launchOptions).
// Throws when cmd.exe would take a program out of the start folder that the launcher calls by its bare name.
function batchSafeSpawn(command, args, at = {}, depth = 0) {
  const file = programToStart(command, { ...at, scripts: true });
  if (!isBatchLauncher(file)) return { command: file, args, opts: {} };
  const target = depth < 4 ? launcherTarget(file, at) : null;
  if (target) {
    const next = batchSafeSpawn(target.command, [...target.args, ...(args || [])], { ...at, written: false }, depth + 1);
    return { ...next, env: { ...target.env, ...next.env } };
  }
  const taken = takenFromStartFolder(file, at);
  if (taken) {
    throw Object.assign(new Error(`没有启动 ${file}:它只按名字调用 ${taken.name},而工作文件夹里正好有 ${taken.file},Windows 会先启动那一个。`
      + '不是你放的就删掉它;是你自己的,就给它改名,或者在设置里直接填要启动的程序的完整路径。'), { code: 'program_in_work_folder' });
  }
  return { command: commandInterpreter(), args: ['/d', '/s', '/c', batchCommandLine(file, args)], opts: { windowsVerbatimArguments: true } };
}
// The options of a prepared start, spread last into those of cp.spawn. env: the environment that the child gets anyway.
function launchOptions(prepared, env = process.env) {
  return { ...prepared.opts, ...(Object.keys(prepared.env || {}).length ? { env: { ...env, ...prepared.env } } : {}) };
}
// Is a batch file what starts under this name? cmd.exe always starts, so an exit code only says something when it is 0.
function startsBatchFile(command, at = {}) {
  return isBatchLauncher(programToStart(command, { ...at, scripts: true }));
}

// ============================================================================
// cmd8191 防线(技能索引把 Claude CLI 命令行顶爆事故的根治): Windows 上 .cmd/.bat 启动器(claude.cmd)经
// cmd.exe /d /s /c 执行,cmd 对整条命令行有 8191 字符硬上限 —— 超限直接报「命令行太长。」退出码 1,claude
// 进程根本没启动。历史上 --append-system-prompt 钳 8000、--agents 钳 6000,两个各自合理的局部钳制相加
// (14000)远超整行预算 —— 局部钳制 ≠ 全局不变量。这里的防线把不变量收拢到一个汇合点:组装完 args 后用与
// batchSafeSpawn【严格同构】的构造核算整行长度,超限走确定性降级阶梯(见 runClaudeTurn 组装段)。
const CMD_EXE_LINE_LIMIT = 8191;          // cmd.exe /c 命令行硬上限(文档值)
const CMD_LINE_SAFE_BUDGET = 7900;        // 整行(含 comspec 路径与 /d /s /c 前缀)安全预算,留本地化/引号余量
const DIRECT_SPAWN_LINE_BUDGET = 32000;   // 直启(.exe/node)走 CreateProcess,上限 32767
const CMD_LINE_QUOTE_MARGIN = 48;         // quoteWinArg 引号翻倍等二阶效应的预留
// Off-by-default 测试缝: 强制预算值并让长度核算一律走 cmd 公式(即使启动器不是 .cmd)——e2e 借此在
// WCW_FAKE_CLAUDE(node 直启)下精确演练降级阶梯,无需真实 cmd.exe。
function cmdLineBudgetSeam() {
  const v = Number(process.env.WCW_CLAUDE_CMDLINE_BUDGET);
  return Number.isFinite(v) && v > 200 ? Math.floor(v) : 0;
}
// 本次 spawn 适用的整行字符预算;0 = 不设防(非 Windows: execve 上限 ~2MB,无 cmd 路径,保持行为逐字节不变)。
function cmdLineBudgetFor(command) {
  const seam = cmdLineBudgetSeam();
  if (seam) return Math.min(seam, CMD_EXE_LINE_LIMIT);
  if (process.platform !== 'win32') return 0;
  // cmd.exe itself: what batchSafeSpawn starts for a launcher that it cannot see through.
  return isBatchLauncher(command) || /(?:^|[\\/])cmd(?:\.exe)?$/i.test(command) ? CMD_LINE_SAFE_BUDGET : DIRECT_SPAWN_LINE_BUDGET;
}
// --add-dir for the folders of a thread (03ab). It can have many, and a line that is too long starts nothing: they get at most half of it, or the
// instructions for the model would have no place. The model knows of the others all the same; Claude Code asks before it goes there, and Ruyi answers as for the rest.
function addDirArgs(dirs, budget) {
  const args = [];
  let used = 0;
  for (const dir of dirs) {
    used += dir.length + 14;
    if (budget > 0 && used > budget / 2) break;
    args.push('--add-dir', dir);
  }
  return args;
}
// 与 batchSafeSpawn 用同一个 batchCommandLine 构造整行(e2e 有断言)。核算的就是 cmd.exe
// 实际解析的那一整行: "<comspec>" /d /s /c "<quoted join>"。测试缝开启时一律走 cmd 公式(模拟包装)。
function spawnCmdLineLength(command, args) {
  if (isBatchLauncher(command) || cmdLineBudgetSeam()) {
    return `${commandInterpreter()} /d /s /c ${batchCommandLine(programToStart(command, { scripts: true }), args)}`.length;
  }
  // 直启粗估(Node 自行 quoting): 只用于 32K 量级的宽松判断,无需精确。
  return String(command).length + args.reduce((n, a) => n + String(a).length + 3, 1);
}
