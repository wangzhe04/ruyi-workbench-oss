// 几个代理共用一个开着的程序、设备、端口或测试数据库:谁在用、谁在等、何时换人。设计见 docs/architecture/agent-shared-resources.md。
//
// 08 / 09 的每次工具调用都走同一个口:use = await enter(call) 轮到了才回来(轮不到就抛拒绝结果),拿到自己的工具租约之后
// use.begin(),结束时 use.leave(result)。认不出要用什么的调用原样执行,不多花一步。
//   占用就是 06g 租约表里的一条(lease.hold),所以等待环检测、停止、让出名额都照旧生效;调用进行中另有它自己的那条租约压着,
//   因此占用被收回也不会打断正在跑的一次调用。名字一律写成 shared:<名字>[/部分],整个和它的部分互斥,两个不同的部分互不相干。
//
// 两个给子工作区(代理有自己的文件夹)接的口:
//   1. call.beforeHold = async ({ name, signal, onEvent, actor }) => 拒绝结果 { ok:false, … } | { note } | null。在 08 的 enterShared 里给。
//      只有连接器和动作引擎的调用才叫(它们操作的是真正的项目;命令在代理自己的文件夹里跑,不叫)。叫它的时候已经轮到这个代理、
//      别人都进不来,把改动合回项目就在这时做。占用期间每次调用前都会叫,因为代理可能在两次测试之间又改了文件;没有新改动时要立刻返回。
//      回 ok:false 或者抛错,这次调用就不发出,刚轮到的马上让给下一个;note 随这次调用的结果交给模型。接 12b:
//        beforeHold: subWorkspace && (async on => { const r = await subWorkspace.mergeNow(on); return r.ok ? r : { ok: false, code: 'sub_workspace_' + r.status, executed: false, error: r.note }; })
//   2. projectRoot:代理的文件夹是哪个项目的副本。runSubAgent 有同名参数(09 给),名字和 .ruyi/workspace.json 都按它算。
//      连接器锁哪个文件夹由 06g inferToolResources 的第 7 个参数 projectRoot 决定:给了就锁真正的项目。
Object.assign(SharedResources, (() => {
  const setting = (name, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? n : fallback; };
  const IDLE_MS = setting('WCW_SHARED_IDLE_MS', 60000);    // 有人等时,这么久没再用就归还
  const TURN_MS = setting('WCW_SHARED_TURN_MS', 600000);   // 连续用满这么久,下一次调用前换人
  const limits = { IDLE_MS, TURN_MS, WAIT_MS: setting('WCW_SHARED_WAIT_MS', 300000) };   // WAIT_MS:一次调用最多等这么久
  const clock = { now: () => Date.now(), later: (fn, wait) => { const timer = setTimeout(fn, wait); timer.unref?.(); return timer; }, cancel: timer => clearTimeout(timer) };

  // ── 常见的只开一份的程序:这张表是数据,加一行就多认一个 ──
  // words 对连接器的 id;commands 对命令里的程序名;once 说明这条命令跑完就结束(不必在两次命令之间占着);
  // part 从命令里认出是哪个项目 / 哪台设备,不同的互不等待;free 是不碰设备状态的查询。
  const PROGRAMS = [
    { name: 'unreal', words: ['unreal', 'unrealengine', 'unrealeditor', 'ue4', 'ue5'], commands: ['UnrealEditor', 'UnrealEditor-Cmd', 'UE4Editor', 'UE4Editor-Cmd', 'RunUAT'],
      once: words => /-cmd$|^runuat$/i.test(programName(words[0])) || words.some(w => /^-(?:unattended|nullrhi|run=)/i.test(w)),
      part: words => fileStem(words.find(w => /\.uproject$/i.test(w))) },
    { name: 'unity', words: ['unity', 'unity3d', 'unityeditor'], commands: ['Unity'],
      once: words => words.some(w => /^-batchmode$/i.test(w)), part: words => fileStem(valueAfter(words, /^-projectpath$/i)) },
    { name: 'godot', words: ['godot'] },
    { name: 'blender-editor', words: ['blender'] },   // 只指连着的那个界面;后台跑的 blender 命令可以同时开几个
    { name: 'adb', words: ['adb', 'android', 'scrcpy', 'appium'], commands: ['adb'], device: true,
      part: words => valueAfter(words, /^-s$/), free: words => /^(?:devices|version|help|start-server|logcat|wait-for-device)$/.test(words.find((w, i) => i && !w.startsWith('-') && words[i - 1] !== '-s') || '') },
    ...['photoshop', 'illustrator', 'indesign', 'aftereffects', 'premiere', 'maya', '3dsmax', 'houdini', 'cinema4d', 'davinci', 'sketchup', 'freecad', 'autocad', 'solidworks', 'fusion360', 'revit', 'rhino']
      .map(name => ({ name, words: [name] })),
  ];
  // 名字里带程序名、其实只是查资料或管文件的连接器,不算。
  const NOT_THE_PROGRAM = new Set('doc docs documentation manual reference wiki forum forums search help api catalog assets store marketplace news issues'.split(' '));
  const MACHINE_WIDE = new Set(PROGRAMS.map(p => p.name));

  // ── 名字 ──
  // 名字前面的 ~ 是它归谁:~ 全机通用,~<12 位> 只归那个项目。写进键里,换到代理自己的文件夹再认一遍也不会变。
  const NAME = /^(?:(~|~[0-9a-f]{12}):)?([a-z0-9][a-z0-9._-]{0,63}(?:\/[a-z0-9][a-z0-9._-]{0,63})?)$/;
  const slug = value => String(value || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 64);
  const digest = value => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
  const slugOr = value => slug(value) || 'x' + digest(value);
  const folded = root => { const full = path.resolve(root || process.cwd()); return process.platform === 'win32' ? full.toLowerCase() : full; };
  const connectorNames = new Set();   // 用户设成「一次一个」的连接器
  const rememberConnectors = config => { for (const server of config?.externalMcpServers || []) if (server?.oneAtATime === true) connectorNames.add(slugOr(server.id)); };
  // 模型现取的名字可能带空格或写成中文。认不出就会悄悄少一道限制,所以换成合规的写法,页面上照原样显示。
  const LOOSE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u;
  // 内置和设置里的名字全机通用。其余(项目文件的、模型现取的)只在这个项目里算数,两个项目各有一个 test-db 不必互等。
  function spec(target, mode, cwd) {
    const said = String(target || '').trim(), hit = NAME.exec(said.toLowerCase()) || LOOSE.test(said) && NAME.exec(/[^\x00-\x7f]/.test(said) ? 'x' + digest(said.toLowerCase()) : slug(said));
    if (!hit) return null;
    const name = hit[2], base = name.split('/')[0], known = MACHINE_WIDE.has(base) || connectorNames.has(base), here = '~' + digest(folded(cwd));
    const rowsOf = scope => [...projects.values()].flatMap(p => scope === '~' || p.scope === scope ? p.entries : []).filter(row => row.name === base && (scope !== '~' || row.machine));
    const scope = known || rowsOf(hit[1] || here).some(row => row.machine) ? '~' : hit[1] || here;
    // 只开一份的程序,项目文件说能开几份也不算:它只能多加限制。
    const rows = known ? [] : rowsOf(scope), copies = rows.length ? Math.min(...rows.map(row => row.copies)) : 1;
    return { type: 'shared', target: name, scope, copies, mode: mode === 'read' && !known ? 'read' : 'write', key: `shared:${scope}:${name}`, label: 'shared:' + (NAME.test(said.toLowerCase()) ? name : said) };
  }

  // ── 项目文件 .ruyi/workspace.json ──
  // 可能来自陌生人的仓库:只读、限大小、坏了就当没有,里面的内容从不执行。readWorkspaceFile 回整份解析好的对象,别的功能也用它。
  const FILE_MAX = 64 * 1024, ENTRY_MAX = 32, LIST_MAX = 16;
  const projects = new Map();   // folded root -> { scope, stamp, data, entries, problem, told }
  async function readWorkspaceFile(root) {
    return (await loadProject(root))?.data ?? null;
  }
  async function loadProject(root) {
    const key = folded(root), file = path.join(path.resolve(root || process.cwd()), '.ruyi', 'workspace.json'), known = projects.get(key);
    let stat;
    // 网络盘不答应时沿用上一次读到的,不让一条命令陪着卡住。
    try { stat = await withinTime(fsp.stat(file)); } catch (error) { if (error?.code) projects.delete(key); return projects.get(key) || null; }
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    if (known?.stamp === stamp) return known;
    const next = { scope: '~' + digest(key), stamp, data: null, entries: [], problem: '', told: false };
    try {
      if (!stat.isFile()) throw new Error('not a file');
      if (stat.size > FILE_MAX) throw new Error(`larger than ${FILE_MAX / 1024} KB`);
      const text = (await withinTime(fsp.readFile(file, 'utf8'))).replace(/^\uFEFF/, '');
      let data;
      try { data = JSON.parse(text); } catch (error) { throw new Error('not valid JSON ' + (/\(line \d+ column \d+\)/.exec(error.message)?.[0] || '')); }   // 只说在哪里,不带出文件内容
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a JSON object');
      next.data = data;
      Object.assign(next, sharedEntries(data.shared));
    } catch (error) {
      if (error?.late) return known || null;   // 磁盘一时没答应,不等于文件坏了
      next.problem = String(error?.message || error).trim().slice(0, 160);
    }
    if (projects.size >= 64 && !projects.has(key)) projects.delete(projects.keys().next().value);
    projects.set(key, next);
    return next;
  }
  function withinTime(promise) {
    let timer;
    return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(reject, 2000, Object.assign(new Error('no answer'), { late: true })); })]).finally(() => clearTimeout(timer));
  }
  function sharedEntries(list) {
    if (list === undefined) return { entries: [] };
    if (!Array.isArray(list)) return { entries: [], problem: '"shared" is not a list' };
    const bad = [], entries = [];
    list.slice(0, ENTRY_MAX).forEach((row, index) => {
      const texts = (value, max) => value === undefined ? [] : Array.isArray(value) && value.length <= LIST_MAX && value.every(x => typeof x === 'string' && x.trim() && x.length <= max) ? value.map(x => x.trim()) : null;
      const commands = texts(row?.commands, 200), connectors = texts(row?.connectors, 64), copies = row?.copies === undefined ? 1 : row.copies;
      const name = typeof row?.name === 'string' && NAME.exec(row.name.trim().toLowerCase());
      if (!name || name[1] || name[2].includes('/') || !commands || !connectors || !Number.isInteger(copies) || copies < 1 || copies > 64
        || [row.hold, row.machine].some(flag => flag !== undefined && typeof flag !== 'boolean')) { bad.push(index + 1); return; }
      entries.push({ name: name[2], commands: commands.map(text => statements(text)[0]).filter(Boolean), connectors: connectors.map(id => id.toLowerCase()),
        copies, hold: row.hold ?? connectors.length > 0, machine: row.machine === true });
    });
    const problem = [bad.length && `"shared" item ${bad.join(', ')} is not valid`, list.length > ENTRY_MAX && `only the first ${ENTRY_MAX} items count`].filter(Boolean).join('; ');
    return { entries, problem };
  }
  // 坏了的地方说一次就够:同一份内容不再重复。
  function tellProblem(project, onEvent) {
    if (!project?.problem || project.told) return;
    project.told = true;
    try { logEvent({ kind: 'workspace_file_problem', problem: project.problem }); } catch { /* 记不下不影响调用 */ }
    try { onEvent?.({ type: 'stderr', text: `[.ruyi/workspace.json] ${project.problem}` }); } catch { /* 没人在看 */ }
  }

  // ── 从命令文字里认程序 ──
  // 拆成一条条简单命令,每条是一串去了引号的词。认注释、管道、& 与 Start-Process、cmd /c、存在变量里的路径。
  // 只看「被执行的那个词」,所以提到程序名的文件、目录、注释和字符串都不算。认不出就当没有,从不因此拒绝命令。
  const TEXT_MAX = 20000;
  function statements(text, depth = 0) {
    const src = String(text || '').slice(0, TEXT_MAX), out = [], vars = new Map();
    let words = [], word = null;
    const endWord = () => { if (word !== null) words.push(word); word = null; };
    const endStatement = () => { endWord(); if (words.length) out.push(...unwrap(words, vars, depth)); words = []; };
    for (let i = 0; i < src.length; i++) {
      const c = src[i], next = src[i + 1];
      if (c === '<' && next === '#') { const end = src.indexOf('#>', i); i = end < 0 ? src.length : end + 1; continue; }
      if (c === '#' && word === null) { while (i + 1 < src.length && src[i + 1] !== '\n') i++; continue; }
      if (c === '@' && (next === '"' || next === "'") && word === null) {   // PowerShell 的多行字符串
        const end = src.indexOf('\n' + next + '@', i); word = src.slice(i + 2, end < 0 ? src.length : end); i = end < 0 ? src.length : end + 2; continue;
      }
      if (c === '"' || c === "'") {
        word ??= '';
        for (i++; i < src.length; i++) {
          if (src[i] === '`' && c === '"') { word += src[++i] ?? ''; continue; }
          if (src[i] === '\\' && src[i + 1] === c && c === '"' && /[^\s;|)}]/.test(src[i + 2] || ' ')) { word += c; i++; continue; }
          if (src[i] === c) { if (src[i + 1] === c) { word += c; i++; continue; } break; }
          word += src[i];
        }
        continue;
      }
      if ((c === '`' || c === '^' || c === '\\') && /^\r?\n/.test(src.slice(i + 1, i + 3))) { i += next === '\r' ? 2 : 1; continue; }
      if (c === '\n' || ';|(){}'.includes(c)) { endStatement(); continue; }
      if (c === '&') { if (words.length || word !== null) endStatement(); continue; }
      if (/\s/.test(c)) { endWord(); continue; }
      word = (word ?? '') + c;
    }
    endStatement();
    return out;
  }
  const RUNNERS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', '!', 'try', 'sudo', 'nohup', 'time', 'call', 'exec', 'env', 'command', 'npx', 'bunx']);
  const START_VALUES = /^-(?:argumentlist|args|workingdirectory|windowstyle|verb|credential|redirectstandard\w+)$/i;
  function unwrap(words, vars, depth) {
    for (let guard = 0; words.length && guard < 12; guard++) {
      const set = /^(\$(?:env:)?\w+)=(.*)$/s.exec(words[0]) || /^([A-Za-z_]\w*)=(.*)$/s.exec(words[0]);
      const spaced = !set && /^\$(?:env:)?\w+$/.test(words[0]) && words[1] === '=';
      if (set || spaced) {   // 变量:只有一个词就是存起来(没有运行),后面还有词才是命令
        const value = spaced ? words[2] : set[2], name = (spaced ? words[0] : set[1]).replace(/^\$?/, '$').toLowerCase();
        if (value !== undefined) vars.set(name, value);
        words = words.slice(spaced ? 2 : 1);
        if (spaced ? words.length < 2 : set[1][0] === '$' && !words.length) return [];
        if (!spaced && set[2] && set[1][0] === '$') words = [set[2], ...words];
        continue;
      }
      const stored = vars.get(words[0].replace(/[{}]/g, '').toLowerCase());
      if (stored) { words = [stored, ...words.slice(1)]; vars = new Map(); continue; }
      const head = programName(words[0]).toLowerCase(), rest = words.slice(1);
      if (RUNNERS.has(head)) { words = rest; continue; }
      if (head === 'timeout' && /^\d/.test(rest[0] || '')) { words = rest.slice(1); continue; }
      if (head === 'start-process' || head === 'saps' || head === 'start') {
        const at = rest.findIndex(w => /^-file(?:path)?$/i.test(w));
        let first = at >= 0 ? at + 1 : rest.findIndex((w, i) => w && !/^[-/]/.test(w) && !START_VALUES.test(rest[i - 1] || ''));
        if (head === 'start' && at < 0 && /\s/.test(rest[first] || '') && !/[\\/.]/.test(rest[first]) && rest[first + 1]) first++;   // start "窗口标题" 程序
        const args = rest.findIndex(w => /^-(?:argumentlist|args)$/i.test(w));
        words = rest[first] ? [rest[first], ...rest.slice(first + 1), ...(args >= 0 && args < first ? rest.slice(args + 1, first) : [])].flatMap((w, i) => i ? w.split(/[,\s]+/).filter(Boolean) : [w]) : [];
        continue;
      }
      if (/^(?:cmd|powershell|pwsh|bash|sh|zsh|wsl)$/.test(head)) {
        const at = rest.findIndex(w => /^(?:[/-]c|\/k|-command|-lc|-file|-f)$/i.test(w)), inner = rest.slice(at + 1);
        if (at < 0 && head !== 'wsl' || !inner.length) return [words];
        if (inner.length === 1 && /\s/.test(inner[0]) && !/^[^;|&\n]*\.(?:exe|cmd|bat|ps1|com)$/i.test(inner[0])) return depth < 3 ? statements(inner[0], depth + 1) : [];
        words = inner; continue;
      }
      return [words];
    }
    return [];
  }
  function programName(word) { return path.win32.basename(String(word || '').trim()).replace(/\.(?:exe|cmd|bat|ps1|com|sh)$/i, ''); }
  function fileStem(file) { return file ? path.win32.basename(String(file).replace(/[\\/]+$/, '')).replace(/\.\w+$/, '') : ''; }
  function valueAfter(words, flag) { const at = words.findIndex(w => flag.test(w)); return at < 0 ? '' : words[at + 1] || ''; }
  // Python / Node 脚本:只认直接交给启动函数的字符串(subprocess.run([...])、spawn('...')),别处的字符串一律不管。
  function scriptStatements(code) {
    const src = String(code || '').slice(0, TEXT_MAX).replace(/^\s*(?:#|\/\/).*$/gm, ''), out = [], vars = new Map();
    for (const m of src.matchAll(/(?:^|[\s;])(?:const |let |var )?([A-Za-z_]\w*)\s*=\s*r?(["'])([^"'\n]+)\2/g)) vars.set(m[1], m[3]);
    const item = /^[\s,[\]]*(?:r?(["'`])((?:(?!\1).)*)\1|([A-Za-z_]\w*))/s;
    for (const m of src.matchAll(/\b(?:run|Popen|call|check_call|check_output|system|startfile|spawn|spawnSync|exec|execSync|execFile|execFileSync)\s*\(/g)) {
      const words = [];
      for (let at = m.index + m[0].length, hit; words.length < 24 && (hit = item.exec(src.slice(at, at + 2000))); at += hit[0].length) {
        const value = hit[1] ? hit[2] : vars.get(hit[3]);
        if (value === undefined || hit[1] && /^\s*[:=]/.test(src.slice(at + hit[0].length, at + hit[0].length + 2))) break;
        words.push(value.replace(/\\\\/g, '\\'));
      }
      if (words.length === 1 && /\s/.test(words[0]) && !/^[^;|&\n]*\.(?:exe|cmd|bat)$/i.test(words[0])) out.push(...statements(words[0]));
      else if (words.length) out.push(words);
    }
    return out;
  }
  const sameWord = (a, b) => a.toLowerCase() === b.toLowerCase();
  const startsWith = (words, wanted) => sameWord(programName(words[0]), programName(wanted[0])) && wanted.slice(1).every((w, i) => words[i + 1] !== undefined && sameWord(words[i + 1], w));

  // ── 一次调用要用什么 ──
  const COMMAND_TOOLS = new Set(['powershell_run', 'script_run', 'shell_start', 'shell_send']);
  function commandOf(name, input, bridge) {
    if (bridge ? String(bridge.toolName).toLowerCase() !== 'run_command' : !COMMAND_TOOLS.has(name)) return null;
    const text = String(input.command ?? input.input ?? input.code ?? input.script ?? '');
    if (!text.trim()) return null;
    const script = name === 'script_run' && !/^(?:powershell|ps1|)$/i.test(String(input.language || ''));
    return { text, found: script ? scriptStatements(text) : statements(text), background: name === 'shell_start' || name === 'shell_send' };
  }
  const full = (name, part) => slug(part) && !/[$%]/.test(part) ? `${name}/${slug(part)}` : name;   // 写成变量的认不出是哪一个,当作整个
  function commandNeeds(found, project) {
    const needs = [];
    for (const words of found) {
      for (const program of PROGRAMS) {
        if (!program.commands?.some(name => sameWord(programName(words[0]), name)) || program.free?.(words)) continue;
        needs.push({ name: full(program.name, program.part?.(words)), hold: !program.once?.(words) });
      }
      for (const entry of project?.entries || []) if (entry.commands.some(wanted => startsWith(words, wanted))) needs.push({ name: entry.name, hold: entry.hold });
    }
    return needs;
  }
  function programOfConnector(id) {
    const words = String(id || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().replace(/mcp|server|connector|bridge|plugin/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
    if (words.some(w => NOT_THE_PROGRAM.has(w))) return null;
    const names = new Set([...words, ...words.map((w, i) => w + (words[i + 1] || ''))]);
    return PROGRAMS.find(program => program.words.some(w => names.has(w))) || null;
  }
  // 设置里写了「否」就听用户的;「是」与自动、项目文件都只会多出要排队的名字。
  function connectorNeeds(id, input, config, project) {
    const own = (config?.externalMcpServers || []).find(s => s?.id === id);
    if (own?.oneAtATime === false) return [];
    const needs = [], program = programOfConnector(id);
    if (program) needs.push({ name: full(program.name, program.device && ['serial', 'device', 'deviceId', 'device_id', 'udid'].map(k => input[k]).find(v => typeof v === 'string')), hold: true });
    else if (own?.oneAtATime === true) needs.push({ name: slugOr(id), hold: true });
    for (const entry of project?.entries || []) if (entry.connectors.includes(String(id).toLowerCase())) needs.push({ name: entry.name, hold: entry.hold });
    return needs;
  }
  async function needsOf(call) {
    const input = call.args && typeof call.args === 'object' ? call.args : {}, bridge = call.bridge, root = call.projectRoot || call.cwd;
    rememberConnectors(call.config);
    const command = commandOf(call.name, input, bridge), connector = bridge && bridge.serverId !== 'ai-computer-control' && !bridge.toolbox;
    if (command || connector) {
      const project = await loadProject(root), needs = connector ? connectorNeeds(bridge.serverId, input, call.config, project) : [];
      tellProblem(project, call.onEvent);
      if (!command) return { connector, needs: specsOf(needs, root) };
      return { command: { ...command, root: folded(root) }, connector: needs.length > 0, needs: specsOf([...needs, ...commandNeeds(command.found, project), ...learnedNeeds(folded(root), command)], root) };
    }
    // 组件的哪个调用会去开本机的程序,由它的 HyperLink 模块说(04k programs)。
    const opens = bridge ? await RuyiHyperLink.programs(bridge.serverId, bridge.toolName, input, call.config) : null;
    if (opens?.touch) return { needs: [], touch: true };
    if (opens?.connector) return { connector: true, needs: specsOf(opens.needs.map(need => ({ name: full(need.program, fileStem(need.file)), hold: true })), root) };
    return { needs: [] };
  }
  function specsOf(rows, root) {
    const byKey = new Map();
    for (const row of rows) {
      const found = row.spec || spec(row.name, 'write', root);
      if (!found) continue;
      const known = byKey.get(found.key);
      if (known) { known.hold ||= row.hold; if (found.mode === 'write') known.spec = found; } else byKey.set(found.key, { spec: found, hold: row.hold === true });
    }
    // 已经要整个了,就不必再要它的一部分。
    return [...byKey.values()].filter(a => ![...byKey.values()].some(b => b !== a && a.spec.scope === b.spec.scope && a.spec.target.startsWith(b.spec.target + '/')));
  }

  // ── 占用与归还 ──
  const owner = group => String(group).replace(/^(turn:.+):\d+$/, '$1');   // 同一个对话的前后两轮是同一个使用者
  const holds = () => [...resourceLeases].filter(([, lease]) => lease.hold?.idleMs !== undefined);
  const covers = (held, wanted) => held.type === 'shared' && held.scope === wanted.scope && (wanted.target + '/').startsWith(held.target + '/') && (held.mode === 'write' || wanted.mode === 'read');
  const holdsOf = (group, wanted) => holds().filter(([, lease]) => lease.group === group && (!wanted || covers(lease.resources[0], wanted)));
  const shellBusy = id => SharedResources.shellBusy?.(id) === true;
  // 闲着:没有调用在进行(含停止后还没收尾的那次),它启动的后台命令也都结束了。
  const idle = ([token, lease]) => !lease.hold.uses && ![...lease.hold.shells].some(shellBusy)
    && ![...resourceLeases].some(([other, row]) => other !== token && row.group === lease.group && !row.lifetime && !row.closing && row.resources.some(r => agentResourcesConflict(r, lease.resources[0])));
  const wanted = ([, lease]) => resourceWaiters.some(w => w.group !== lease.group && contendedResources(w.group, w.resources).some(r => agentResourcesConflict(r, lease.resources[0])));
  const due = ([, lease]) => lease.hold.usedAt + lease.hold.idleMs;
  let timer = null;
  function arm() {
    if (timer) clock.cancel(timer);
    timer = null;
    const now = clock.now(), waits = holds().filter(wanted).map(row => idle(row) ? due(row) - now : Math.min(IDLE_MS, 5000));
    if (waits.length) timer = clock.later(sweep, Math.max(0, Math.min(...waits)));
  }
  function sweep() {
    timer = null;
    for (const row of holds()) if (wanted(row) && idle(row) && due(row) <= clock.now()) releaseResourceLease(row[0]);
    arm();
  }
  // 06g 在每次要 shared: 资源之前叫一次:别人闲置到期的先收回;要是等下去会成环,就先交出自己闲着而别人在等的。
  function makeRoom(group, specs) {
    const tight = contendedResources(group, specs);
    if (!tight.length) return;
    const giveUp = which => { for (const row of holds()) if (idle(row) && which(row)) releaseResourceLease(row[0]); };
    const inTheWay = ([, lease]) => lease.group !== group && tight.some(r => agentResourcesConflict(r, lease.resources[0]));
    giveUp(row => inTheWay(row) && due(row) <= clock.now());
    if (wouldDeadlock(group, specs, true)) giveUp(row => row[1].group === group && wanted(row));
    // 自己让不出来(节点声明了整段占用),就由另一边让:它反正也在等,站着不动。
    if (wouldDeadlock(group, specs, true)) giveUp(row => inTheWay(row) && resourceWaiters.some(w => w.group === row[1].group));
  }
  // 代理结束、失败或被停止:全部归还。它若还有一次停不下来的调用,那次调用自己的租约会压到真正结束。
  function release(group) { for (const [token] of holdsOf(group)) releaseResourceLease(token); }

  const nodeOf = group => /^(run[^:]*):(.+)$/.exec(String(group)) || [];
  function holderText(group, mine) {
    const [, run, node] = nodeOf(group), [, myRun] = nodeOf(mine);
    return run && run === myRun ? `agent "${node.slice(0, 64)}"` : 'another agent or conversation';
  }
  function notReady(call, asked, error, waitedMs) {
    const blocker = resourceBlockers(call.group, asked)[0], name = ((contendedResources(call.group, asked)[0] || asked[0]).label).replace('shared:', '');
    const why = error.code === 'RESOURCE_DEADLOCK' ? 'You and that agent would wait for each other.' : `Ruyi waited ${Math.max(1, Math.round(waitedMs / 60000))} min for it.`;
    // 与 06g 的拒绝同一个 code:照提示再要一次不算死循环。
    return { ok: false, code: 'resource_busy', executed: false, retryable: true, resourceTypes: ['shared'], resource: name,
      error: `"${name}" is in use by ${blocker ? holderText(blocker.group, call.group) : 'another agent'}. ${why} This call was not made and nothing was changed.`,
      hint: 'Only one agent at a time can use it. Do the parts of the task that do not need it, then call this again. If it is still busy then, say what is left and why. Do not start a second copy, end processes or work around it.' };
  }

  const newHold = uses => ({ since: clock.now(), usedAt: clock.now(), idleMs: 0, uses, shells: new Set() });
  async function take(call, needs) {
    const { group } = call, now = clock.now();
    for (const need of needs) for (const row of holdsOf(group, need.spec)) if (now - row[1].hold.since >= TURN_MS && idle(row) && wanted(row)) releaseResourceLease(row[0]);
    // 节点声明了整段占用的也在这里:它自己的调用不必再排一次。
    const leaseFor = need => [...resourceLeases.values()].find(lease => lease.group === group && lease.lifetime && lease.resources.some(r => covers(r, need.spec)));
    const taken = needs.some(need => !leaseFor(need));
    let waited = false;
    if (taken) {
      // 已经占着的也一并写上:排队要几分钟,那一样在这期间可能到点归还,到时要重新领齐,不能少拿一样就往下走。
      const asked = needs.map(need => need.spec), waitId = makeId('wait');
      let shown;
      const emit = (state, blockers) => { try { shown ||= [contendedResources(group, asked, resourceWaiters), asked].find(row => row.length).map(r => r.label); call.onEvent?.({ type: 'agent_resource', state, waitId, ...call.actor, resources: shown, blockers }); } catch { /* 没人在看 */ } };
      let token;
      try {
        token = await acquireResourceLease(group, asked, call.signal, blockers => { waited = true; emit('waiting', blockers); }, limits.WAIT_MS, call.slot, { lifetime: true, hold: true });
        if (waited) emit('acquired');
      } catch (error) {
        if (waited) emit('released');
        if (error?.code !== 'RESOURCE_TIMEOUT' && error?.code !== 'RESOURCE_DEADLOCK') throw error;
        return { refusal: notReady(call, asked, error, clock.now() - now) };
      }
      // 一次领齐,之后各记各的:有的用完就还,有的占一段时间。这里没有 await,别人插不进来。
      const lease = resourceLeases.get(token);
      resourceLeases.delete(token);
      for (const need of needs) if (!leaseFor(need)) resourceLeases.set(makeId('lease'), { ...lease, resources: [need.spec], hold: newHold(0) });
    }
    const mine = needs.map(need => holdsOf(group, need.spec)[0]).filter(Boolean);
    needs.forEach(need => { const row = holdsOf(group, need.spec)[0]; if (row && need.hold) row[1].hold.idleMs = IDLE_MS; });
    for (const [, lease] of mine) lease.hold.uses++;
    const back = () => {
      for (const row of mine) {
        const { hold } = row[1];
        hold.uses--; hold.usedAt = clock.now();
        if (!hold.idleMs && idle(row)) releaseResourceLease(row[0]);
      }
      arm();
    };
    // 没有用上:刚轮到的马上还回去,别占着一分钟。
    const cancel = () => { if (taken) for (const [, lease] of mine) lease.hold.idleMs = 0; back(); };
    if (call.signal?.aborted) { cancel(); throw Object.assign(new Error('resource wait aborted'), { name: 'AbortError' }); }
    return { waited, back, cancel };
  }

  // 刚才用它的是别人:告诉新的使用者一次。只对会以为打开的还是自己内容的人说 —— 它以前用过、刚排过队,或者前一个是同一批活里的代理;
  // 隔了很久也不必说。一个对话单独干活时,前面别的对话用过什么与它无关,一个字也不多。
  const RECENT_USE_MS = 30 * 60000;
  const lastUsers = new Map();   // key -> { spec, owner, at, users }
  function handOver(call, needs, waited) {
    const names = [], me = owner(call.group), run = nodeOf(me)[1];
    for (const { spec: used, hold } of needs) {
      if (!hold || used.copies > 1) continue;
      const before = [...lastUsers.values()].filter(row => agentResourcesConflict(row.spec, used));
      const users = [...new Set(before.flatMap(row => row.users))];
      if (before.some(row => row.owner !== me && clock.now() - row.at < RECENT_USE_MS && (waited || users.includes(me) || run && nodeOf(row.owner)[1] === run))) names.push(used.label.replace('shared:', ''));
      for (const row of before) lastUsers.delete(row.spec.key);
      if (lastUsers.size >= 256) lastUsers.delete(lastUsers.keys().next().value);
      lastUsers.set(used.key, { spec: used, owner: me, at: clock.now(), users: [...users.filter(user => user !== me), me].slice(-32) });
    }
    return names.length ? `Another agent used "${names.join('", "')}" before this call, so what is open there may have changed. Check what is open before you go on, and repeat this step if it ran on something else.` : '';
  }

  // ── 从失败里学到的 ──
  // 端口被占、数据库被锁、已有实例在运行,而且当时别的代理也在跑命令:多半不是代码的错。这条命令以后和那时重叠的命令错开。只记在内存里。
  const CLASHES = [
    { kind: 'port', test: /EADDRINUSE|address already in use|only one usage of each socket address|port\s+\d{2,5}\s+is\s+(?:already\s+)?(?:in use|being used|allocated|occupied)|端口[^\n]{0,20}被?占用/i, what: 'A network port was already in use' },
    { kind: 'database', test: /database (?:table )?is locked|SQLITE_BUSY|is being accessed by other users|数据库[^\n]{0,10}被?锁/i, what: 'The database was locked' },
    { kind: 'instance', test: /another instance[^\n]{0,80}running|another \w+ instance is running|instance[^\n]{0,20} is already running|multiple unity instances cannot open|已有[^\n]{0,20}实例[^\n]{0,10}运行/i, what: 'Another instance was already running' },
  ];
  const RECENT_MAX = 64, LEARNED_MAX = 32;
  // 只看同一个项目:别的项目里恰好在跑的命令多半不相干,拉它们来互等只会白白变慢。
  const recent = [];             // 正在跑和刚跑完的命令 { group, owner, root, marks, start, end, shell }
  const learned = new Map();     // folded root -> Map(mark -> [spec])
  const PLUMBING = /^(?:cd|chdir|pushd|popd|set-location|sl|echo|write-\w+|start-sleep|sleep|exit|return|export|set|get-content|gc|cat|type|ls|dir|get-childitem|select-object|select-string|out-\w+|tee|tail|head|grep|findstr|where-object|foreach-object|test-path|mkdir|new-item|remove-item|rm|git|foreach|for|function|param|\$.*|=|\d+)$/i;
  function marksOf(command) {
    const marks = command.found.filter(words => !PLUMBING.test(programName(words[0]))).map(words => {
      const inline = words.findIndex(w => /^-(?:e|c|-eval)$/.test(w));
      return [programName(words[0]), ...(inline > 0 ? [digest(words.slice(inline).join(' '))] : words.slice(1).filter(w => !/^[-/]/.test(w)).slice(0, 2).map(w => path.win32.basename(w)))].join(' ').toLowerCase().slice(0, 160);
    });
    return marks.length ? [...new Set(marks)].slice(0, 8) : [digest(command.text.replace(/\s+/g, ' ').trim())];
  }
  function learnedNeeds(root, command) {
    const known = learned.get(root);
    return known ? marksOf(command).flatMap(mark => known.get(mark) || []).map(row => ({ spec: row })) : [];
  }
  function learn(root, marks, row) {
    if (!learned.has(root)) { if (learned.size >= LEARNED_MAX) learned.delete(learned.keys().next().value); learned.set(root, new Map()); }
    const known = learned.get(root);
    for (const mark of marks) {
      const rows = (known.get(mark) || []).filter(old => old.key !== row.key || old.mode === 'write' && row.mode === 'read');
      if (!rows.some(old => old.key === row.key)) rows.push(row);
      known.delete(mark); known.set(mark, rows.slice(-4));
      if (known.size > LEARNED_MAX) known.delete(known.keys().next().value);
    }
  }
  function started(call, command) {
    const row = { group: call.group, owner: owner(call.group), root: command.root, marks: marksOf(command), start: clock.now(), end: 0, shell: '', told: false };
    while (recent.length >= RECENT_MAX) recent.splice(Math.max(0, recent.findIndex(old => old.end && !shellBusy(old.shell))), 1);
    recent.push(row);
    return row;
  }
  const failed = result => !!result && typeof result === 'object' && (result.ok === false || Number(result.exitCode ?? result.returncode ?? result.exit_code) > 0);
  function outputOf(value, depth = 0) {
    if (typeof value === 'string') return value.slice(-TEXT_MAX);
    return value && typeof value === 'object' && depth < 3 ? Object.values(value).slice(0, 40).map(v => outputOf(v, depth + 1)).filter(Boolean).join('\n') : '';
  }
  function clashNote(row, result) {
    if (row.told || !failed(result)) return '';
    const output = outputOf(result), clash = CLASHES.find(c => c.test.test(output));
    if (!clash) return '';
    const others = recent.filter(old => old !== row && old.owner !== row.owner && old.root === row.root && (old.shell ? shellBusy(old.shell) : !old.end || old.end >= row.start));
    if (!others.length) {   // 没有别人也撞上:之前归给别的命令的那条不对,不再让它等
      for (const mark of row.marks) learned.get(row.root)?.delete(mark);
      return '';
    }
    row.told = true;
    const together = others.filter(old => !old.shell);
    const said = `${clash.what} while a command of another agent was running, so this may not be a fault in your work.`;
    if (!together.length) return `${said} That command still runs in the background; use another port or data folder, or wait until it ends.`;
    const line = output.slice(output.search(clash.test)).split('\n')[0], port = clash.kind === 'port' && /(?:port\s+|:)(\d{2,5})\b/i.exec(line)?.[1];
    const name = spec(port ? 'port-' + port : `one-at-a-time-${clash.kind}`, 'write', row.root);
    learn(row.root, row.marks, name);
    for (const old of together) {
      const theirs = { ...name, mode: 'read' };   // 与它重叠过的命令彼此之间照旧并行
      learn(old.root, old.marks, theirs);
      // 它还在跑:从现在起就算它在用,重试的那条才会等它跑完,而不是马上再撞一次。
      if (!old.end && !old.lease) resourceLeases.set(old.lease = makeId('lease'), { group: old.group, resources: [theirs], acquiredAt: nowIso(), lifetime: true, hold: newHold(1) });
    }
    return `${said} From now on Ruyi runs the two one after the other. Run it again.`;
  }

  // ── 入口 ──
  // call = { group, name, args, bridge, config, cwd, projectRoot, signal, slot, actor, onEvent, recheck, beforeHold }
  // 回 { specs, begin, leave }。specs 要并进这次调用自己的工具租约:停止之后还没收尾的调用靠它压着,别人才不会提前进来。
  const NOTHING = { specs: [], begin() {}, leave: result => result };
  const refuse = answer => { throw Object.assign(new Error(answer.error || 'shared resource busy'), { code: 'resource_busy', resourceBusy: answer }); };
  async function enter(call) {
    if (!call.bridge && call.name === 'shell_poll') {   // 后台命令的失败要到查看输出时才知道
      const row = recent.findLast(old => old.shell && old.shell === String(call.args?.shellId || ''));
      return row ? { ...NOTHING, leave: result => withNote(result, clashNote(row, result)) } : NOTHING;
    }
    if (!call.bridge && !COMMAND_TOOLS.has(call.name)) return NOTHING;
    let plan;
    // 认要用什么这一步自己出了错,就当没认出来:调用照旧执行,和没有这个功能时一样。
    try { plan = await needsOf(call); } catch (error) { logEvent({ kind: 'shared_resource_plan_failed', error: String(error?.message || error).slice(0, 200) }); return NOTHING; }
    if (plan.touch) {   // 占用者查自己那次编辑器操作的进度,算继续在用;别人查进度不受影响
      const mine = holdsOf(call.group).filter(([, lease]) => /^unreal(?:\/|$)/.test(lease.resources[0].target));
      for (const [, lease] of mine) lease.hold.uses++;
      return { ...NOTHING, leave: result => { for (const [, lease] of mine) { lease.hold.uses--; lease.hold.usedAt = clock.now(); } arm(); return result; } };
    }
    if (!plan.needs.length && !plan.command) return NOTHING;
    const held = plan.needs.length ? await take(call, plan.needs) : null;
    let merged = null;
    try {
      if (held?.refusal) refuse(held.refusal);
      if (held?.waited) await call.recheck?.();   // 等的时候权限可能改了
      if (held && plan.connector && call.beforeHold) merged = await call.beforeHold({ name: plan.needs[0].spec.target, signal: call.signal, onEvent: call.onEvent, actor: call.actor });
      if (merged?.ok === false) refuse(merged);
    } catch (error) { held?.cancel?.(); throw error; }
    let row = null, begun = false, left = false;
    return {
      specs: plan.needs.map(need => need.spec),
      begin() { begun = true; if (plan.command) row = started(call, plan.command); },
      leave(result) {
        if (left) return result;
        left = true;
        const notes = begun ? [merged?.note, handOver(call, plan.needs, held?.waited)] : [];
        if (row) {
          row.end = clock.now();
          if (row.lease) releaseResourceLease(row.lease);
          const shell = plan.command.background && result?.running && String(result.shellId || call.args?.shellId || '');
          if (shell) { row.shell = shell; for (const need of plan.needs) for (const [, lease] of holdsOf(call.group, need.spec)) lease.hold.shells.add(shell); }
          notes.push(clashNote(row, result));
        }
        held?.back?.();
        return withNote(result, notes.filter(Boolean).join(' '));
      },
    };
  }
  function withNote(result, note) {
    if (!note) return result;
    if (!result || typeof result !== 'object' || Array.isArray(result)) return { ok: true, result, sharedNote: note };
    if (Object.isFrozen(result)) return { ...result, sharedNote: note };
    result.sharedNote = note;
    return result;
  }
  // 这一轮接着的连接器里有没有「只开一份的程序」;有才给模型加那句分工提示。
  function programsOf(route, config, root) {
    rememberConnectors(config);
    const project = projects.get(folded(root)), names = new Set();
    for (const id of new Set(Object.values(route || {}).filter(r => r && !r.toolbox && r.serverId !== 'ai-computer-control').map(r => r.serverId))) {
      for (const need of connectorNeeds(id, {}, config, project)) if (need.hold) names.add(need.name);
    }
    return [...names].sort().slice(0, 6);
  }

  return { spec, makeRoom, arm, enter, release, readWorkspaceFile, loadProject, programsOf, programOfConnector, statements, scriptStatements, commandNeeds, sharedEntries, clock, limits };
})());
