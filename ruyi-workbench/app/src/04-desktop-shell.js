const DesktopShell = ((fsModule, fspModule, pathModule, osModule, cpModule, killTreeFn, batchSpawnFn, spawnDetachedFn, decodeConsoleTextFn) => {
  const fs = fsModule;
  const fsp = fspModule;
  const path = pathModule;
  const os = osModule;
  const cp = cpModule;
  const killChildTree = killTreeFn;
  const batchSafeSpawn = batchSpawnFn;
  // 分离式启动带 'error' 监听(见 00-boot spawnDetachedChecked):explorer.exe 起不来时不再是 uncaughtException。
  const spawnDetachedChecked = spawnDetachedFn;
  // v1.0.1 编码修复:Windows 子进程(powershell/cmd/git/python…)在中文系统默认按 OEM 代码页(GBK/cp936)
  // 输出,而非 UTF-8。此前 runProcess 按 UTF-8 逐块 toString → 中文全乱码(GBK 字节 c2a6c9bd… 被读成「¦ɽ」)。
  // 修法:累积原始字节,收尾时智能解码——先按 UTF-8 解;若出现替换符(�,说明不是合法 UTF-8),退回 GBK。
  // 我们自己以 UTF-8 输出的工具不受影响(合法 UTF-8 无替换符,原样保留),GBK 原生命令输出也能正确还原。
  // 2026-09 起改为【按行】判定(00-boot decodeConsoleText):修前整段只要有一处不是合法 UTF-8 就整段按 GBK 解,
  // 混排输出(git 的 UTF-8 + 系统命令的 GBK)里总有一半是乱码。
  // 2026-10 补【源头】一层:Node 侧解码只能还原「有损但可逆」的 GBK;en-US 等非中文代码页的机器上,PowerShell 按控制台代码页
  // (OEM 437 / ANSI 1252)编码,中文在源头就变成 `?`,信息已丢。曾有注释称 [Console]::OutputEncoding 那类 PS 方案「在无窗口
  // spawn 下会静默失效」—— 在 en-US 机器上实测【不成立】:windowsHide 起的子进程有自己的隐藏控制台,脚本头设置后中文输出 /
  // 文件名 / cmd /c dir / Write-Host / stderr 全部正确。所以 withQuietProgress(见下)给脚本头加 UTF-8 输出编码前导
  // (00-boot PS_UTF8_OUTPUT_PREAMBLE,含共享控制台副作用的调查结论),Node 侧按行解码保留为兜底
  // (中文系统上设置失败、原生命令自己写 GBK 等;源头已是 UTF-8 时被 UTF-8 优先分支正确接住)。
  function decodeBestEffort(buf) {
    return decodeConsoleTextFn(buf);
  }
  // ---------------------------------------------------------------------------------------------------
  // 执行结果整形(NE-1)。模型最终只看得到序列化 JSON 的前 ~60K 字符(10 truncateToolResult 平切),而修前 runProcess
  // 把 stdout 放在 stderr/退出码/超时标记之前、单流最多 2MB:输出一过 60K,错误文本、timedOut、尾部(构建报错所在)整块丢失。
  // 修法是在【源头】整形:每条流 头+尾(中间明确写「已省略 N 字符」),键序 ok/code/timedOut/interrupted/error/stderr 在前、
  // stdout 在后,`\r` 覆盖式进度条折叠成最终一行、ANSI 控制序列剥掉。只对 options.shape===true 的调用方(powershell_run /
  // script_run)生效 —— 其余内部调用方(MCP 登记、迁移中心、校验命令)要解析完整 stdout,不能被截。
  // ---------------------------------------------------------------------------------------------------
  const EXEC_TIMEOUT_DEFAULT = 60000;
  const EXEC_TIMEOUT_MIN = 1000;
  const EXEC_TIMEOUT_MAX = 30 * 60 * 1000;
  // NE-5:非数字 / NaN / 非正数 → 默认;其余夹到 [1s, 30min]。修前 `Number('abc')` = NaN → setTimeout(NaN) 约 1ms 就把进程杀了。
  function normalizeExecTimeout(raw, fallback = EXEC_TIMEOUT_DEFAULT) {
    const n = typeof raw === 'string' ? (raw.trim() === '' ? NaN : Number(raw)) : raw;
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return fallback;
    return Math.min(EXEC_TIMEOUT_MAX, Math.max(EXEC_TIMEOUT_MIN, n));
  }
  const EXEC_STDOUT_HEAD = 8000, EXEC_STDOUT_TAIL = 24000;
  const EXEC_STDERR_HEAD = 4000, EXEC_STDERR_TAIL = 8000;
  const EXEC_JSON_BUDGET = 44000;            // 两条流序列化后的合计上限(远低于 60K 的模型硬顶;换行/引号转义会让 JSON 比原文长)
  const EXEC_HEAD_RAW_BYTES = 64 * 1024;     // 尾部滚动缓冲丢弃旧块后,开头另存这么多原始字节供「头」使用
  const EXEC_EXIT_GRACE_MS = 500;            // NE-4:主进程 exit 后等管道排空的静默宽限
  const EXEC_EXIT_GRACE_MAX_MS = 3000;       // 宽限的总上限(后台孙进程一直往管道写也不无限续期)
  const omitMarker = n => `\n[...已省略 ${n} 字符...]\n`;
  // ANSI CSI/OSC 剥掉;`\r\n` 归一为 `\n`;行内 `\r` 覆盖(pip/curl/winget/git clone 的进度条)只留最后一段非空文本。
  function condenseTerminalText(input) {
    let t = String(input == null ? '' : input);
    if (!t) return t;
    if (t.indexOf('\u001b') !== -1) t = t.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '');
    if (t.indexOf('\r') === -1) return t;
    t = t.replace(/\r\n/g, '\n');
    if (t.indexOf('\r') === -1) return t;
    return t.split('\n').map(line => {
      if (line.indexOf('\r') === -1) return line;
      const segs = line.split('\r');
      for (let i = segs.length - 1; i >= 0; i -= 1) if (segs[i] !== '') return segs[i];
      return '';
    }).join('\n');
  }
  // 头 n 字符,尽量收在整行边界(半行以上才回退),不劈开代理对。
  function cutHead(text, n) {
    if (text.length <= n) return text;
    let end = n;
    const nl = text.lastIndexOf('\n', n - 1);
    if (nl >= n * 0.5) end = nl + 1;
    else if (/[\ud800-\udbff]/.test(text[end - 1] || '')) end -= 1;
    return text.slice(0, end);
  }
  function cutTail(text, n) {
    if (text.length <= n) return text;
    let start = text.length - n;
    const nl = text.indexOf('\n', start);
    if (nl !== -1 && nl - start <= n * 0.5) start = nl + 1;
    else if (/[\udc00-\udfff]/.test(text[start] || '')) start += 1;
    return text.slice(start);
  }
  // 单段文本头+尾。够短原样返回;否则 头 + 省略标记 + 尾,omitted = 被省略的字符数。
  function headTailText(text, headN, tailN) {
    const s = String(text == null ? '' : text);
    if (s.length <= headN + tailN) return { text: s, omitted: 0 };
    const h = cutHead(s, headN);
    const t = cutTail(s, tailN);
    const omitted = Math.max(0, s.length - h.length - t.length);
    return { text: h + omitMarker(omitted) + t, omitted };
  }
  // src: { full } —— 整段都在;或 { head, tail, gapBytes } —— 滚动缓冲丢过旧块,开头/末尾各一段,中间 gapBytes 字节没了。
  function shapeOneStream(src, headN, tailN) {
    if (src.full !== undefined) {
      const r = headTailText(src.full, headN, tailN);
      return { text: r.text, omitted: r.omitted };
    }
    const h = cutHead(src.head, headN);
    const t = cutTail(src.tail, tailN);
    const omitted = src.gapBytes + (src.head.length - h.length) + (src.tail.length - t.length);
    return { text: h + omitMarker(omitted) + t, omitted };
  }
  // jsonBudget:调用方按回合实际生效窗口缩过的合计上限(12 toolBudgetFor(ctx)(EXEC_JSON_BUDGET);只会更小)。头/尾配额
  // 从同一个比例起步,收敛下限也按它缩 —— 缺省(MCP 子进程、内部调用)与修前逐字一致。
  function shapeExecStreams(outSrc, errSrc, jsonBudget = EXEC_JSON_BUDGET) {
    const limit = Math.max(1000, Math.min(EXEC_JSON_BUDGET, Math.floor(Number(jsonBudget) || EXEC_JSON_BUDGET)));
    const start = limit / EXEC_JSON_BUDGET;
    let scale = start;
    let o; let e;
    for (;;) {
      o = shapeOneStream(outSrc, Math.floor(EXEC_STDOUT_HEAD * scale), Math.floor(EXEC_STDOUT_TAIL * scale));
      e = shapeOneStream(errSrc, Math.floor(EXEC_STDERR_HEAD * scale), Math.floor(EXEC_STDERR_TAIL * scale));
      if (scale <= 0.1 * start || JSON.stringify(o.text).length + JSON.stringify(e.text).length <= limit) break;
      scale *= 0.7;
    }
    return { stdout: o.text, stdoutOmitted: o.omitted, stderr: e.text, stderrOmitted: e.omitted };
  }

  function runProcess(command, args, options = {}) {
    return new Promise(resolve => {
      const start = Date.now();
      const timeoutMs = normalizeExecTimeout(options.timeoutMs);
      const shape = options.shape === true;
      const CAP = shape ? 1_000_000 : options.folderResults ? 24_000_000 : 2_000_000; // 字节上限(超出从最旧块丢弃,保留尾部;整形模式另存开头,见 EXEC_HEAD_RAW_BYTES)
      // 每条流一个状态:chunks 是滚动尾部,total 累计字节,dropped 被丢弃的旧块字节,head 开头原始字节(仅整形模式用)。
      const mkStream = () => ({ chunks: [], len: 0, total: 0, dropped: 0, head: Buffer.alloc(0), truncated: false });
      const outS = mkStream();
      const errS = mkStream();
      let timedOut = false;
      let interrupted = false;
      const collect = (st, d) => {
        st.chunks.push(d);
        st.len += d.length;
        st.total += d.length;
        if (shape && st.head.length < EXEC_HEAD_RAW_BYTES) st.head = Buffer.concat([st.head, d.subarray(0, EXEC_HEAD_RAW_BYTES - st.head.length)]);
        while (st.len > CAP && st.chunks.length > 1) { const old = st.chunks.shift(); st.len -= old.length; st.dropped += old.length; st.truncated = true; } // 审计 P0:CAP 截断需告知模型
      };
      const rawText = st => decodeBestEffort(Buffer.concat(st.chunks));
      const streamSrc = st => {
        if (!st.dropped) return { full: condenseTerminalText(rawText(st)) };
        if (st.dropped <= st.head.length) return { full: condenseTerminalText(decodeBestEffort(Buffer.concat([st.head.subarray(0, st.dropped), ...st.chunks]))) };
        return { head: condenseTerminalText(decodeBestEffort(st.head)), tail: condenseTerminalText(rawText(st)), gapBytes: st.dropped - st.head.length };
      };
      // Transparently wrap .cmd/.bat targets (e.g. claude.cmd) so they don't throw "spawn EINVAL".
      const cwd = options.cwd || process.cwd(), env = { ...process.env, ...(options.env || {}) };
      const s = options.shell ? { command, args, opts: {} } : batchSafeSpawn(command, args, { cwd, env });
      const child = cp.spawn(s.command, s.args, {
        cwd, env,
        windowsHide: true,
        // shell:true 时 Node 自己挑解释器(%ComSpec%,没有就是裸的 cmd.exe):换成 00c 找到的那一个。
        shell: options.shell === true && process.platform === 'win32' ? commandInterpreter() : options.shell || false,
        // NE-3:一次性运行不给子进程一根永不关闭的 stdin 管道 —— 读 stdin / 弹提示(Read-Host、pause、input()、git commit 缺 -m)
        // 的程序会一直等到超时。'ignore' 让它们立刻读到 EOF / 得到错误;极少数要喂 stdin 的调用方传 options.stdin==='pipe'。
        stdio: options.stdin === 'pipe' ? 'pipe' : ['ignore', 'pipe', 'pipe'],
        ...launchOptions(s, env),
      });
      let killGraceTimer = null;
      let exitTimer = null;
      let exitAt = 0;
      let exitInfo = null;
      const signal = options.signal;
      let abortHandler = null;
      const isBudgetKill = () => Boolean(signal && signal.reason === 'tool_time_budget');
      const abortSuffix = () => isBudgetKill() ? '\n[已触发工具时间预算硬上限;进程树已回收]' : '\n[interrupted by user steer; process tree killed]';
      // 可执行文件本身找不到(ENOENT 且工作目录是存在的 —— 目录不存在时 Node 报的也是 ENOENT,那是另一回事):
      // 带上 commandNotFound 标记,让调用方(12 的 powershell 系工具)把裸的「spawn powershell.exe ENOENT」换成人话,
      // 而不是各自去解析 stderr 文案。
      const commandMissing = extra => !!(extra && extra.spawnError && extra.spawnError.code === 'ENOENT' && !(options.cwd && !fs.existsSync(options.cwd)));
      // 收尾载荷。code = 退出码;extra.spawnError / extra.exitNote / extra.forceFail 见各调用点。
      const compose = (code, extra = {}) => {
        const ok = !extra.forceFail && code === 0 && !timedOut && !interrupted;
        const suffix = extra.errorText ? extra.errorText : interrupted ? abortSuffix() : (timedOut ? '\n[timed out; process tree killed]' : '');
        const budgetKilled = interrupted && isBudgetKill();
        if (!shape) {
          const stdout = decodeBestEffort(Buffer.concat(outS.chunks));
          const stderr = decodeBestEffort(Buffer.concat(errS.chunks)) + suffix;
          return { ok, code, stdout, stderr, elapsedMs: Date.now() - start, timedOut, interrupted, ...(budgetKilled ? { budgetKilled: true } : {}), ...(extra.exitNote ? { note: extra.exitNote } : {}), ...(commandMissing(extra) ? { commandNotFound: true } : {}) };
        }
        const sh = shapeExecStreams(streamSrc(outS), streamSrc(errS), typeof options.budget === 'function' ? options.budget(EXEC_JSON_BUDGET) : EXEC_JSON_BUDGET);
        const payload = { ok, code, timedOut, interrupted };
        if (budgetKilled) payload.budgetKilled = true;
        if (!ok) {
          let error; let hint;
          if (extra.spawnError) {
            const cwdMissing = extra.spawnError.code === 'ENOENT' && options.cwd && !fs.existsSync(options.cwd);
            if (cwdMissing) { error = `工作目录不存在: ${options.cwd}`; hint = '确认 cwd 是已存在的目录(Windows 用完整盘符路径),或省略 cwd 用线程工作目录'; }
            else {
              error = `无法启动进程 ${command}: ${extra.spawnError.message || extra.spawnError}`;
              if (extra.spawnError.code === 'ENOENT') hint = `找不到可执行文件 ${command};确认已安装并在 PATH 上`;
            }
          } else if (interrupted) {
            error = budgetKilled ? '已触发工具时间预算硬上限,进程树已回收' : '被用户插话中断,进程树已回收';
          } else if (timedOut) {
            error = `命令超过 ${timeoutMs}ms 仍未结束,已终止(进程树已回收);stdout/stderr 是已产生的部分输出`;
            hint = '长任务请用 shell_start({command}) 后台运行并用 shell_poll 取结果;或加大 timeoutMs(上限 1800000)';
          } else {
            error = code == null ? '进程被信号终止' : `进程以退出码 ${code} 结束`;
          }
          payload.error = error;
          if (hint) payload.hint = hint;
        }
        if (sh.stdoutOmitted || sh.stderrOmitted) {
          const h = '输出过长,只保留开头和结尾(中间已省略);要看完整内容请把命令输出重定向到文件后用 file_read 分段读,或先过滤(Select-String / Select-Object -Last N)';
          payload.hint = payload.hint ? payload.hint + ';' + h : h;
        }
        if (extra.exitNote) payload.note = extra.exitNote;
        if (commandMissing(extra)) payload.commandNotFound = true;
        payload.stderr = sh.stderr + suffix;
        if (sh.stderrOmitted) payload.stderrOmitted = sh.stderrOmitted;
        payload.stdout = sh.stdout;
        if (sh.stdoutOmitted) payload.stdoutOmitted = sh.stdoutOmitted;
        payload.elapsedMs = Date.now() - start;
        return payload;
      };
      // 审计 P2: 单次结算门 —— close/error/exit 宽限/超时兜底四条路径共用,防重复 resolve。
      let settled = false;
      const finish = payload => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (killGraceTimer) clearTimeout(killGraceTimer);
        if (exitTimer) clearTimeout(exitTimer);
        if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
        if (outS.truncated) payload.stdoutTruncated = true;
        if (errS.truncated) payload.stderrTruncated = true;
        resolve(payload);
      };
      const timer = setTimeout(() => {
        timedOut = true;
        // 审计 P2: 超时用 killChildTree 整树杀(128i 起按创建时间认子孙,不再 taskkill /T) —— child.kill('SIGTERM') 在 Windows 上只杀直接子
        // 进程,claude.cmd→node、shell→子命令等孙进程会遗孤泄漏,且其继承的 stdio 句柄不关 → 'close' 迟迟不触发,
        // promise 悬挂到远超 timeoutMs。killChildTree 内含 SIGKILL 兜底。
        killChildTree(child.pid);
        // 二次兜底:即便整树已杀,若仍有句柄让 'close' 不触发,3s 后硬 resolve,绝不让工具调用无限悬挂。
        killGraceTimer = setTimeout(() => finish(compose(-1, { forceFail: true })), 3000);
        if (killGraceTimer.unref) killGraceTimer.unref();
      }, timeoutMs);
      // 106 #13a-t: 中断原因感知 —— 仅新原因 'tool_time_budget' 走专用文案与 budgetKilled 标记;
      // 既有 'user_steer' / 'turn_stopped' 等一切旧原因文案逐字节不变。
      abortHandler = () => {
        if (settled) return;
        interrupted = true;
        killChildTree(child.pid);
        // Keep the normal close event as the primary settlement path, but never make steering wait on a
        // descendant that retained stdio handles after the tree kill.
        killGraceTimer = setTimeout(() => finish(compose(-1, { forceFail: true })), 1000);
        if (killGraceTimer.unref) killGraceTimer.unref();
      };
      if (signal) {
        signal.addEventListener('abort', abortHandler, { once: true });
        if (signal.aborted) abortHandler();
      }
      // NE-4:主进程 exit 后管道被一个脱离的孙进程(gradle/adb/docker daemon、Start-Process)继续占着 → 'close' 迟迟不来,
      // 工具调用被拖到孙进程退出(实测 8s+,甚至撞 timeoutMs 被判超时并杀树)。exit 后给一小段静默宽限排空管道(期间仍有数据就顺延,
      // 总共不超过 EXEC_EXIT_GRACE_MAX_MS),之后销毁我们这一侧的流并按已捕获的输出结算,note 如实说明。
      const settleAfterExit = () => {
        if (settled) return;
        try { if (child.stdout) child.stdout.destroy(); if (child.stderr) child.stderr.destroy(); } catch { /* already closed */ }
        finish(compose(exitInfo ? exitInfo.code : null, { exitNote: '进程已退出,但有后台子进程仍占着输出管道;已按退出时已收到的输出返回(之后写入的输出不含在内)' }));
      };
      const armExitTimer = () => {
        if (exitTimer) clearTimeout(exitTimer);
        exitTimer = setTimeout(settleAfterExit, EXEC_EXIT_GRACE_MS);
      };
      const onData = st => d => {
        collect(st, d);
        if (exitAt && !settled && Date.now() - exitAt < EXEC_EXIT_GRACE_MAX_MS) armExitTimer();
      };
      child.stdout?.on('data', onData(outS));
      child.stderr?.on('data', onData(errS));
      child.on('error', error => finish(compose(-1, { forceFail: true, spawnError: error, errorText: error.message })));
      child.on('exit', code => {
        exitInfo = { code: code === undefined ? null : code };
        exitAt = Date.now();
        armExitTimer();
      });
      child.on('close', code => finish(compose(code)));
    });
  }

  // v1.0.1 编码修复(输入侧):无控制台 spawn(用户双击运行时的真实场景)的 powershell.exe 解析 `-Command`
  // 参数里的中文会损坏(实测「娄山关」→「|???」——输入阶段就丢字,非输出解码问题)。改用带 BOM 的 UTF-8
  // 临时 .ps1 + `-File`:BOM 让 PS 无视控制台代码页、权威按 UTF-8 读脚本,中文 100% 正确进入。输出侧的 GBK
  // 乱码由 runProcess 的 decodeBestEffort 兜底(先 UTF-8、有替换符退 GBK)。两侧合起来彻底解决中文乱码。
  // NE-15:Windows PowerShell 5.1 在有进度条时 Invoke-WebRequest / Expand-Archive 慢一个数量级,无头运行又没人看进度 —— 脚本头静音。
  // 写在【第一行同一行】不加换行(报错行号不漂);脚本里有 param()/using/#requires/[CmdletBinding] 时它们必须是第一条语句,不加。
  // 2026-10:同一处再加 UTF-8 输出编码前导(PS_UTF8_OUTPUT_PREAMBLE,放在 $ProgressPreference 之前,同样同一行不换行),
  // 给 powershell_run / script_run(PowerShell)/ runPowerShell 的内部调用方(截图、SendKeys 等)统一修源头编码;
  // 豁免规则与静音进度条共用同一条 —— 豁免的脚本两样都不加(仍靠 Node 侧按行解码兜底)。
  // 2026-12(移植 0c8604d3 的 A 片):豁免只看脚本【首部】(空白 / BOM / <# #> 块注释 / # 行注释 / #requires)之后的第一个 token,
  // 不再用「任意行首」的多行正则 —— 函数体里缩进的 `param($x)` 曾让整个脚本丢掉 UTF-8 前导,非 65001 代码页的机器上中文输出成乱码。
  function scriptStart(text) {
    // 只扫描首部 trivia,不解析 PowerShell 主体:函数 / 字符串 / 帮助正文里的 param 等不是脚本参数块。
    // PowerShell 的 <# #> 块注释【不嵌套】(5.1 实测:`<# a <# b #>` 在第一个 #> 处就结束),这里同口径;
    // 若按嵌套算,`<# a <# b #>\nparam($x)\n#>` 里真正的根 param 会被当成注释正文,前导一加脚本就坏。
    let at = 0;
    while (at < text.length) {
      if (/\s/.test(text[at])) { at++; continue; } // 包括首部 BOM,不移动或删除原文。
      if (text.startsWith('<#', at)) {
        const close = text.indexOf('#>', at + 2);
        if (close < 0) return text.length; // 未闭合首部注释:无法安全找到首 token。
        at = close + 2;
        continue;
      }
      if (text[at] === '#') {
        if (/^#requires(?:\s|$)/i.test(text.slice(at, at + 10))) return text.length;
        while (at < text.length && text[at] !== '\r' && text[at] !== '\n') at++;
        continue;
      }
      break;
    }
    return at;
  }
  function withQuietProgress(command) {
    const text = String(command == null ? '' : command), at = scriptStart(text);
    const first = /(?:param\s*\(|using\s)/iy;
    first.lastIndex = at;
    if (at === text.length || first.test(text)) return text;
    // 首 token 为 [ 时可能是任意脚本属性(不只 CmdletBinding),与类型表达式有歧义:沿用旧判据(行首 param( / [CmdletBinding 等),
    // 另加一条 —— 一串 `[…]` 属性后(可同一行,中间可有空白 / 注释)紧跟 param( 也是根参数块。旧判据只看行首,
    // `[OutputType([string])] param(...)`、`<# h #> [CmdletBinding()] Param(...)` 这种同一行写法会被加上前导,PowerShell 直接报解析错。
    // 两条都只放宽「不动」一侧:旧判据不动的脚本仍不动,不会因此给任何脚本新加前导。
    if (text[at] === '[' && (attributesThenParam(at) || /^\s*(?:param\s*\(|using\s|#requires|\[CmdletBinding)/im.test(text))) return text;
    // 用户自带的 BOM 留在最前(调用方写文件时再统一剥掉、只写一个);前导本身不加换行,报错行号仍与原脚本一致。
    const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    return bom + PS_UTF8_OUTPUT_PREAMBLE + "$ProgressPreference='SilentlyContinue'; " + text.slice(bom.length);

    // 从 i(一个 `[`)起跳过一串属性:方括号配平,引号串整段跳过(PowerShell 也认弯引号;'' / "" 与 ` 为转义),
    // 属性之间与之后的空白、<# #> 块注释、# 行注释照跳。返回 true = 不动脚本:其后紧跟 param(,或引号 / 括号 / 注释没闭合(无法安全分类)。
    function attributesThenParam(i) {
      const SINGLE = '\'\u2018\u2019\u201A\u201B', DOUBLE = '"\u201C\u201D\u201E';
      while (text[i] === '[') {
        let depth = 0;
        do {
          const ch = text[i];
          const quotes = SINGLE.includes(ch) ? SINGLE : DOUBLE.includes(ch) ? DOUBLE : '';
          if (quotes) {
            for (i++; ; i++) {
              if (i >= text.length) return true;
              if (quotes === DOUBLE && text[i] === '`') { i++; continue; }
              if (quotes.includes(text[i])) {
                if (i + 1 < text.length && quotes.includes(text[i + 1])) { i++; continue; }
                break;
              }
            }
          } else if (ch === '[') depth++;
          else if (ch === ']') depth--;
          i++;
        } while (depth > 0 && i < text.length);
        if (depth > 0) return true;
        for (;;) {
          if (i < text.length && /\s/.test(text[i])) { i++; continue; }
          if (text.startsWith('<#', i)) {
            const close = text.indexOf('#>', i + 2);
            if (close < 0) return true;
            i = close + 2;
            continue;
          }
          if (text[i] === '#') {
            while (i < text.length && text[i] !== '\r' && text[i] !== '\n') i++;
            continue;
          }
          break;
        }
      }
      const param = /param\s*\(/iy;
      param.lastIndex = i;
      return param.test(text);
    }
  }
  // `-File` 下脚本正常走到底就是退出码 0,哪怕最后一条原生命令(node test.js、cmd /c …)失败了 —— 测试没过也报 ok:true。
  // 末尾补一句:最后一条语句本身就是原生命令(不是 if、赋值;后面接 cmdlet 的管道算)且失败,就带着它的退出码退出。
  // 只看 $? 和 $LASTEXITCODE 不够 —— 两个值可能来自不同的语句:前面查过的 findstr 留下 1,后面一条静默的 cmdlet 让 $? 变假。
  // npm / npx 这类命令其实是 .ps1 脚本(ExternalScript),失败时同样用 exit 报码 —— 一并算,否则测试没过也报成功。
  // robocopy 小于 8 是成功。判断不了(严格模式、语法特殊)就照旧当成功。
  // 前面空一行,免得接到以反引号续行结尾的脚本上。
  // 最后一条语句的命令根本不存在(拼错、没安装)也是失败:退出码 1。报错位置必须在这条语句里 —— 前面 try/catch 处理过的不算。
  const nativeExit = background => (background ? 'if(-not $? -or $global:LASTEXITCODE)' : 'if(-not $?)') + '{&{try{Set-StrictMode -Off;$x=$Error[0];'
    + '$s=[Management.Automation.Language.Parser]::ParseFile($PSCommandPath,[ref]$null,[ref]$null).EndBlock.Statements;'
    + '$l=$s[$s.Count-2];if($l -isnot [Management.Automation.Language.TryStatementAst] -and $x.FullyQualifiedErrorId -eq "CommandNotFoundException"){'
    + '$i=$x.InvocationInfo;$b=$l.Extent;if($i.ScriptLineNumber -gt $b.StartLineNumber -or ($i.ScriptLineNumber -eq $b.StartLineNumber -and $i.OffsetInLine -ge $b.StartColumnNumber)){exit 1}};'
    + '$e=$global:LASTEXITCODE;if($e){'
    // Background output can follow the program. Stop at an explicit status check or the most recent program.
    + (background ? 'for($j=$s.Count-2;$j -ge 0;$j--){$l=$s[$j];if($l -isnot [Management.Automation.Language.PipelineAst] -and $l.Find({param($v) $v -is [Management.Automation.Language.VariableExpressionAst] -and $v.VariablePath.UserPath -in "LASTEXITCODE","global:LASTEXITCODE","?"},$false)){return};' : '')
    + (background ? 'if($l -is [Management.Automation.Language.AssignmentStatementAst]){$l=$l.Right};' : '')
    + 'foreach($c in $l.PipelineElements){if($c -isnot [Management.Automation.Language.CommandAst]){continue};$n=[string]$c.GetCommandName();'
    + 'if(-not $n){$n=[string](Get-Variable $c.CommandElements[0].VariablePath.UserPath -ValueOnly)};'
    + 'if((Get-Command $n -ErrorAction Stop).CommandType -match "Application|ExternalScript"){if($n -match "robocopy(\\.exe)?$" -and $e -gt 0 -and $e -lt 8){return};exit $e}}'
    + (background ? '}' : '') + '}}catch{}}}';
  const stopsEarly = command => /\|\s*select(?:-object)?\b[^|;{}'"#\r\n]*\s-(?:fi|fir|firs|first|index)\s/i.test(String(command || ''));
  // stop:后台命令(11 shellStart)用 —— 一步出错就停,退出码 1。没有人在看它,照样往下走的话「复制没成;'备份完成'」报成功,「换文件夹没成;删文件」删错地方。
  // 只管 PowerShell 自己的命令:$ErrorActionPreference='Stop' 会让原生程序的一句警告(带 2>&1 时)也算出错。脚本自己写了出错怎么办的,听它的。
  const STOP_ON_ERROR = "$PSDefaultParameterValues['*:ErrorAction']='Stop'; ";
  const backgroundStart = text => '$global:LASTEXITCODE=0; ' + (/^\$(?:(?:local|script|private|global):)?ErrorActionPreference\s*=/i.test(text.slice(scriptStart(text))) ? '' : STOP_ON_ERROR);
  // Parse the file in the invoking scope. Declarations precede the first executable statement.
  const backgroundHeader = (text, file) => withQuietProgress(text) === text ? '$global:LASTEXITCODE=0; if(-not (& {'
    + "$s=[Management.Automation.Language.Parser]::ParseFile([Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('" + file + "')),[ref]$null,[ref]$null).EndBlock.Statements[0];"
    + "$s -is [Management.Automation.Language.AssignmentStatementAst] -and $s.Operator -eq 'Equals' -and $s.Left.VariablePath.UserPath -match '^(?:(?:local|script|private|global):)?ErrorActionPreference$'"
    + '})){' + STOP_ON_ERROR + '};' + PS_UTF8_OUTPUT_PREAMBLE : '';
  function withNativeExitCode(command, stop = false) {
    const text = String(command == null ? '' : command), body = withQuietProgress(text);
    if (!stop && body === text) return body;
    return (stop && body !== text ? backgroundStart(text) + body.replace(/^\uFEFF/, '') : body) + '\n\n' + nativeExit(stop);
  }
  // 提示类命令在非交互模式里只是一条普通错误,后面的语句照跑、退出码照样是 0:不点破,模型会当成已经问到了。
  // 只认 PowerShell 自己的错误编号 / 整句,命令打印出「NonInteractive」几个字不算。powershell_run 与 script_run 共用。
  function noteUnanswered(result) {
    if (result.ok && /FullyQualifiedErrorId\s*:\s*InvalidOperation,Microsoft\.PowerShell\.Commands\.ReadHostCommand|PowerShell (?:is in NonInteractive mode|处于非交互模式)/i.test((result.stderr || '').replace(/\r?\n\s*/g, ''))) {
      result.warning = '有命令在等人输入(如 Read-Host),这里没有人能回答,它没有拿到值';
      result.hint = '把值直接写进命令;真要一问一答,用 shell_start 运行程序,再用 shell_send 输入';
    } else if (result.ok) {
      // 出错的命令后面还有别的语句时,退出码照样是 0。把 PowerShell 自己报的错点出来;原生程序往 stderr 写字(NativeCommandError)不算。
      const ids = [...(result.stderr || '').matchAll(/FullyQualifiedErrorId\s*:\s*([^\s,]+)/g)].map(m => m[1]).filter(id => id !== 'NativeCommandError' && id !== 'NativeCommandErrorMessage');
      if (ids.includes('CommandNotFoundException')) result.warning = '有命令不存在(拼错或没有安装),没有执行;退出码 0 只说明后面的语句跑完了。见 stderr';
      else if (ids.length) result.warning = '有命令报错;退出码 0 不代表都成功了。见 stderr';
    }
    return result;
  }
  // opts.shape:powershell_run 用 —— 结果按 runProcess 的整形模式(头+尾、键序、error/hint)返回;桌面截图等内部调用方要完整 stdout,不传。
  // NE-3:-NonInteractive —— Read-Host / pause / -Confirm 这类提示立刻抛错(模型能读到),不再挂到超时。
  async function runPowerShell(command, cwd, timeoutMs, signal, opts = {}) {
    const tmpFile = path.join(os.tmpdir(), `ruyi-ps-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`);
    // UTF-8 BOM + 命令 → PS -File 权威按 UTF-8 读;只写一次 BOM —— 用户脚本自带的 BOM 若留在前导之后,会被 PS 当成首个命令名的一部分(`\uFEFFWrite-Output` 无法识别)。
    await fsp.writeFile(tmpFile, '\uFEFF' + withNativeExitCode(command).replace(/^\uFEFF/, ''), 'utf8');
    try {
      const result = await runProcess('powershell.exe', [
        '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpFile,
      ], { cwd: cwd || os.homedir(), timeoutMs, signal, shape: !!(opts && opts.shape), ...(opts && typeof opts.budget === 'function' ? { budget: opts.budget } : {}),
        // 只看不改的命令不排队(06g),可能正挨着别人的 git 提交在跑:不让它为了刷新索引去占 git 的锁。
        ...(CommandLooks.looks(command) ? { env: CommandLooks.environment(process.env) } : {}) });
      // 「程序 | Select-Object -First N」:拿够 N 行后 PowerShell 会停掉前面的程序,退出码成了 4294967295。光报这个数字,模型只当脚本坏了。
      if (opts && opts.shape && result.code === 4294967295 && !result.timedOut && !result.interrupted && stopsEarly(command)) {
        result.error = '前面的程序多半是被 Select-Object -First 提前停掉的(拿够行数就停),不是它自己报错;它可能没有跑完';
        result.hint = [result.hint, '要让它跑完并拿到真实退出码:先 $out = 程序 …,再 $out | Select-Object -First N'].filter(Boolean).join('；');
      }
      return opts && opts.shape ? noteUnanswered(result) : result;
    } finally {
      fsp.unlink(tmpFile).catch(() => {});
    }
  }

  // v1.0.2 返修三:reveal-in-explorer WITH foreground.  真机诊断(把关人亲验):/api/file/reveal 直接
  // cp.spawn('explorer.exe','/select,…') 从【后台服务进程】启动时,资源管理器窗口开在浏览器【后面】—— Windows
  // 前台锁不让后台进程抢占前台(实测:server 端点调用后 revfg 窗口数 +1 但前台仍是 chrome)。用户遂报「弹不出来」。
  // 修:改由 PowerShell 助手打开/定位后,用 AttachThreadInput+SetForegroundWindow 把窗口提到最前(从前台锁绕行的
  // 标准手法,已实测 claude→explorer 生效)。安全:目标路径经【环境变量 RUYI_REVEAL_PATH】传入,绝不拼进脚本文本
  // → 零命令注入;脚本纯 ASCII + BOM 临时文件(v1.0.1 编码教训)。windowsHide 只作用于 powershell 自身(消除其
  // 控制台闪窗),它 Start-Process 出来的 explorer 是独立进程、照常显示并被提前台(与 office_open 的 cmd/c start 同理)。
  // mode:'select'=定位并选中 | 'open'=用默认程序打开(server 已对可执行/脚本降级为 select,见 buildRevealSpawn)。
  const REVEAL_PS_SCRIPT = [
    "$target = $env:RUYI_REVEAL_PATH",
    "if (-not $target) { exit 2 }",
    "$mode = $env:RUYI_REVEAL_MODE; if (-not $mode) { $mode = 'select' }",
    "if ($mode -eq 'open') { Start-Process -FilePath $target; exit 0 }",
    "Add-Type -TypeDefinition @\"",
    "using System;",
    "using System.Runtime.InteropServices;",
    "public class RuyiFg {",
    "  [DllImport(\"user32.dll\")] static extern bool SetForegroundWindow(IntPtr h);",
    "  [DllImport(\"user32.dll\")] static extern IntPtr GetForegroundWindow();",
    "  [DllImport(\"user32.dll\")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);",
    "  [DllImport(\"user32.dll\")] static extern bool AttachThreadInput(uint a, uint b, bool f);",
    "  [DllImport(\"user32.dll\")] static extern bool BringWindowToTop(IntPtr h);",
    "  [DllImport(\"user32.dll\")] static extern bool ShowWindow(IntPtr h, int n);",
    "  [DllImport(\"kernel32.dll\")] static extern uint GetCurrentThreadId();",
    "  public static void Force(long hw) {",
    "    IntPtr h = new IntPtr(hw);",
    "    if (h == IntPtr.Zero) return;",
    "    ShowWindow(h, 9);", // SW_RESTORE
    "    IntPtr fg = GetForegroundWindow();",
    "    uint pidA; uint tA = GetWindowThreadProcessId(fg, out pidA);",
    "    uint me = GetCurrentThreadId();",
    "    if (tA != me) AttachThreadInput(me, tA, true);",
    "    BringWindowToTop(h); SetForegroundWindow(h);",
    "    if (tA != me) AttachThreadInput(me, tA, false);",
    "  }",
    "}",
    "\"@",
    "Start-Process -FilePath (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('/select,' + $target)",
    "Start-Sleep -Milliseconds 500",
    "$folder = (Split-Path -Parent $target).TrimEnd('\\')",
    "$sh = New-Object -ComObject Shell.Application",
    "foreach ($w in @($sh.Windows())) {",
    "  $u = $null; try { $u = $w.LocationURL } catch {}",
    "  if ($u) { try { if (([Uri]$u).LocalPath.TrimEnd('\\') -ieq $folder) { [RuyiFg]::Force([int64]$w.HWND); break } } catch {} }",
    "}",
    "exit 0",
  ].join('\r\n');
  // Fire-and-forget reveal. Writes the BOM'd ASCII script to a temp .ps1 and spawns powershell with the target
  // path in the environment (never in the argv/script text). Never throws to the caller — best-effort; the HTTP
  // handler returns ok as soon as the spawn is initiated (matching prior behavior; the window appears ~1s later).
  function revealInExplorer(absPath, mode) {
    const tmpFile = path.join(os.tmpdir(), `ruyi-reveal-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`);
    try {
      fs.writeFileSync(tmpFile, '﻿' + REVEAL_PS_SCRIPT, 'utf8'); // sync so the file exists before spawn reads it
      const child = cp.spawn(programToStart('powershell.exe'), ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmpFile], {
        stdio: 'ignore', windowsHide: true, // hides PS console only; Start-Process'd explorer still shows + foregrounds
        env: { ...process.env, RUYI_REVEAL_PATH: absPath, RUYI_REVEAL_MODE: (mode === 'open' ? 'open' : 'select') },
      });
      const cleanup = () => { fsp.unlink(tmpFile).catch(() => {}); };
      child.on('exit', cleanup);
      child.on('error', () => { // powershell missing → fall back to a plain (possibly-behind) explorer open
        cleanup();
        try { spawnDetachedChecked('explorer.exe', mode === 'open' ? [absPath] : ['/select,' + absPath], { detached: true, stdio: 'ignore' }); } catch { /* give up */ }
      });
      child.unref();
      return true;
    } catch (e) {
      fsp.unlink(tmpFile).catch(() => {});
      // Synchronous spawn failure → last-ditch direct explorer (opens, may be behind the browser).
      try { spawnDetachedChecked('explorer.exe', mode === 'open' ? [absPath] : ['/select,' + absPath], { detached: true, stdio: 'ignore' }); return true; } catch { return false; }
    }
  }

  // v0.9-S3 (C3): pop the native Windows folder picker. The dialog REQUIRES a Single-Threaded Apartment —
  // `powershell -STA` (COM / WinForms deadlock or misbehave under the default MTA). Returns { ok:true, path } on
  // selection, { ok:true, cancelled:true } on cancel, or { ok:false, error, hint } when unavailable (non-Windows,
  // or WinForms can't load). 120s timeout: the user is interacting with a modal dialog, so this must outlast a
  // normal tool. STDOUT = "OK<TAB><path>" or "CANCEL" (the sentinel disambiguates cancel from an empty selection).
  //
  // 3.0 收口(用户:「选择路径的那个界面太古老了」):对话框本体换成 Vista 起的「通用项目对话框」(IFileOpenDialog +
  // FOS_PICKFOLDERS)—— 与资源管理器同一套界面:地址栏可直接粘贴 / 输入路径、左侧快速访问与「此电脑」、搜索、最近位置,
  // 并从【当前工作文件夹】打开(调用方经 opts.initialDir 传)。修前是 WinForms FolderBrowserDialog:Windows PowerShell 跑在
  // .NET Framework 上,它仍是 SHBrowseForFolder 那棵 XP 时代的树 —— 不能粘贴路径、不能搜索,深目录要一层层点开。
  // COM 接口由 Add-Type 现编(约 1 秒);Add-Type 用不了(受约束语言模式 / 组策略禁编译)或 COM 起不来时退回老对话框,
  // 行为与修前一致,所以最坏情况只是「还是老样子」。
  // 编码与注入:脚本纯 ASCII、整段走 -EncodedCommand(不经任何引号转义);标题与起始目录一律经环境变量传入(folderPickerEnv),
  // 不拼进脚本文本。起始目录只认本机盘符绝对路径 —— UNC(\\主机\共享)不传:让对话框一打开就去连别人的 SMB 不是选择器该做的事。
  // v1.0.2 返修:无 owner 的 ShowDialog() 常被压在浏览器窗口后面 —— 用户以为「点了没反应」。造一个隐形 TopMost owner form,
  // 对话框随 owner 置顶到最前(新老两种对话框都挂在它上面)。
  // v1.0.2 返修·致命修复:成功行用 'OK' + [char]9 拼 TAB(单引号字符串里的 `t 不转义,修前选好的路径被当「取消」丢掉)。
  // 2026-10:前导 PS_UTF8_OUTPUT_PREAMBLE(纯 ASCII,见 00-boot)—— 非中文代码页(en-US)的机器上选到中文路径不被写成 `?`。
  const folderPickerCS = multiple => [
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class RuyiFolderPicker {',
    '  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] private class FileOpenDialogCoClass { }',
    multiple ? '  [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]'
      : '  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    multiple ? '  private interface IFileOpenDialog {' : '  private interface IFileDialog {',
    '    [PreserveSig] int Show(IntPtr parent);',
    '    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);',
    '    void SetFileTypeIndex(uint iFileType);',
    '    void GetFileTypeIndex(out uint piFileType);',
    '    void Advise(IntPtr pfde, out uint pdwCookie);',
    '    void Unadvise(uint dwCookie);',
    '    void SetOptions(uint fos);',
    '    void GetOptions(out uint pfos);',
    '    void SetDefaultFolder(IShellItem psi);',
    '    void SetFolder(IShellItem psi);',
    '    void GetFolder(out IShellItem ppsi);',
    '    void GetCurrentSelection(out IShellItem ppsi);',
    '    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);',
    '    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);',
    '    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);',
    '    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);',
    '    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);',
    '    void GetResult(out IShellItem ppsi);',
    // The remaining six IFileDialog slots precede GetResults in the IFileOpenDialog vtable.
    ...(multiple ? [
      '    void AddPlace(IShellItem item, uint pos);',
      '    void SetDefaultExtension(IntPtr ext);',
      '    void Close(int hr);',
      '    void SetClientGuid(ref Guid id);',
      '    void ClearClientData();',
      '    void SetFilter(IntPtr filter);',
      '    void GetResults(out IShellItemArray items);',
      '  }',
      '  [ComImport, Guid("b63ea76d-1f85-456f-a19c-48159efa858b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
      '  private interface IShellItemArray {',
      '    void BindToHandler(IntPtr ctx, ref Guid bhid, ref Guid iid, out IntPtr result);',
      '    void GetPropertyStore(int flags, ref Guid iid, out IntPtr result);',
      '    void GetPropertyDescriptionList(IntPtr key, ref Guid iid, out IntPtr result);',
      '    void GetAttributes(uint flags, uint mask, out uint attrs);',
      '    void GetCount(out uint count);',
      '    void GetItemAt(uint index, out IShellItem item);',
    ] : []),
    '  }',
    '  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
    '  private interface IShellItem {',
    '    void BindToHandler(IntPtr pbc, [In] ref Guid bhid, [In] ref Guid riid, out IntPtr ppv);',
    '    void GetParent(out IShellItem ppsi);',
    '    void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);',
    '  }',
    '  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]',
    '  private static extern void SHCreateItemFromParsingName([MarshalAs(UnmanagedType.LPWStr)] string pszPath, IntPtr pbc, [In] ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IShellItem ppv);',
    '  // FOS_NOCHANGEDIR | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST',
    '  private const uint FOS_FLAGS = 0x8 | 0x20 | 0x40 | 0x800;',
    '  private const uint SIGDN_FILESYSPATH = 0x80058000;',
    '  private const int HR_CANCELLED = unchecked((int)0x800704C7);',
    ...(multiple ? [
      '  private const uint FOS_ALLOWMULTISELECT = 0x200;',
      '  public static string[] Pick(IntPtr owner, string title, string initialDir) {',
      '    IFileOpenDialog dlg = (IFileOpenDialog)new FileOpenDialogCoClass();',
    ] : [
      '  public static string Pick(IntPtr owner, string title, string initialDir) {',
      '    IFileDialog dlg = (IFileDialog)new FileOpenDialogCoClass();',
    ]),
    '    try {',
    multiple ? '      uint opts; dlg.GetOptions(out opts); dlg.SetOptions(opts | FOS_FLAGS | FOS_ALLOWMULTISELECT);'
      : '      uint opts; dlg.GetOptions(out opts); dlg.SetOptions(opts | FOS_FLAGS);',
    '      if (!String.IsNullOrEmpty(title)) dlg.SetTitle(title);',
    '      if (!String.IsNullOrEmpty(initialDir)) {',
    '        try { Guid iid = typeof(IShellItem).GUID; IShellItem start; SHCreateItemFromParsingName(initialDir, IntPtr.Zero, ref iid, out start); if (start != null) dlg.SetFolder(start); } catch { }',
    '      }',
    '      int hr = dlg.Show(owner);',
    '      if (hr == HR_CANCELLED) return null;',
    '      if (hr != 0) Marshal.ThrowExceptionForHR(hr);',
    ...(multiple ? [
      '      IShellItemArray items; dlg.GetResults(out items);',
      '      try {',
      '        uint count; items.GetCount(out count); string[] paths = new string[count];',
      '        for (uint i = 0; i < count; ++i) {',
      '          IShellItem item; items.GetItemAt(i, out item);',
      '          try { item.GetDisplayName(SIGDN_FILESYSPATH, out paths[i]); } finally { Marshal.ReleaseComObject(item); }',
      '        }',
      '        return paths;',
      '      } finally { Marshal.ReleaseComObject(items); }',
    ] : [
      '      IShellItem item; dlg.GetResult(out item);',
      '      string picked; item.GetDisplayName(SIGDN_FILESYSPATH, out picked);',
      '      return picked;',
    ]),
    '    } finally { Marshal.ReleaseComObject(dlg); }',
    '  }',
    '}',
  ].join('\n');
  const folderPickerScript = multiple => [
    "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'",
    PS_UTF8_OUTPUT_PREAMBLE,
    'Add-Type -AssemblyName System.Windows.Forms',
    '$title = $env:RUYI_PICK_TITLE; $initial = $env:RUYI_PICK_INITIAL',
    'if ($initial -and -not [System.IO.Directory]::Exists($initial)) { $initial = $null }',
    '$f = New-Object System.Windows.Forms.Form',
    "$f.TopMost = $true; $f.ShowInTaskbar = $false; $f.FormBorderStyle = 'None'; $f.Opacity = 0",
    "$f.StartPosition = 'CenterScreen'; $f.Show(); $f.Activate()",
    '$picked = $null; $modern = $false',
    "try { Add-Type -TypeDefinition @'",
    folderPickerCS(multiple),
    "'@",
    '  $modern = $true } catch { $modern = $false }',
    'if ($modern) {',
    '  try { $picked = [RuyiFolderPicker]::Pick($f.Handle, $title, $initial) } catch { $modern = $false }',
    '}',
    'if (-not $modern) {',
    '  $d = New-Object System.Windows.Forms.FolderBrowserDialog',
    '  if ($title) { $d.Description = $title }',
    '  if ($initial) { $d.SelectedPath = $initial }',
    "  if ($d.ShowDialog($f) -eq 'OK') { $picked = $d.SelectedPath }",
    '}',
    '$f.Close()',
    multiple ? "if ($picked) { Write-Output ('MULTI' + [char]9 + (ConvertTo-Json -InputObject @($picked) -Compress)) } else { Write-Output 'CANCEL' }"
      : "if ($picked) { Write-Output ('OK' + [char]9 + $picked) } else { Write-Output 'CANCEL' }",
  ].join('\n');
  const FOLDER_PICKER_PS_SCRIPT = folderPickerScript(false), MULTI_FOLDER_SCRIPT = folderPickerScript(true);
  function parsePickedFolders(output) {
    const text = String(output || '').trim();
    if (text.startsWith('MULTI\t')) {
      try {
        const paths = JSON.parse(text.slice(6));
        if (Array.isArray(paths) && paths.length && paths.every(p => typeof p === 'string' && path.isAbsolute(p) && !p.includes('\0'))) return { ok: true, paths };
      } catch { /* a partial response grants nothing */ }
      return { ok: false, error: 'Invalid folder picker result' };
    }
    return { ok: true, cancelled: true };
  }
  // 标题 / 起始目录 → 环境变量(纯函数,单测直调)。控制字符剥掉、长度封顶;起始目录只认 `C:\…` / `C:/…` 形的本机盘符绝对路径。
  function folderPickerEnv(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);
    const env = {};
    const title = clip(o.title, 120);
    if (title) env.RUYI_PICK_TITLE = title;
    const dir = clip(o.initialDir, 1024);
    if (/^[A-Za-z]:[\\/]/.test(dir)) env.RUYI_PICK_INITIAL = path.win32.normalize(dir);
    return env;
  }
  async function pickFolder(opts) {
    if (process.platform !== 'win32') {
      return { ok: false, error: '原生文件夹选择器仅支持 Windows', hint: '请在文件夹输入框中直接粘贴完整路径' };
    }
    let result;
    try {
      // -STA is the load-bearing flag (COM/WinForms apartment). runProcess sets windowsHide:true, which only hides
      // the PowerShell console — the modal dialog is owned by the STA message loop and still shows.
      result = await runProcess('powershell.exe', [
        '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA',
        '-EncodedCommand', Buffer.from(opts?.multiple === true ? MULTI_FOLDER_SCRIPT : FOLDER_PICKER_PS_SCRIPT, 'utf16le').toString('base64'),
      ], { cwd: os.homedir(), timeoutMs: 120000, env: folderPickerEnv(opts), folderResults: opts?.multiple === true });
    } catch (e) {
      return { ok: false, error: '无法启动文件夹选择器: ' + (e && e.message || e), hint: '请在文件夹输入框中直接粘贴完整路径' };
    }
    const out = String((result && result.stdout) || '').trim();
    // WinForms load failure surfaces on stderr with a non-zero exit → treat as unavailable.
    if (result && result.ok === false && !out) {
      return { ok: false, error: String(result.stderr || '选择器不可用').slice(0, 400), hint: '请在文件夹输入框中直接粘贴完整路径' };
    }
    if (opts?.multiple === true) return parsePickedFolders(result.stdout);
    if (/^CANCEL$/m.test(out) || out === '') return { ok: true, cancelled: true };
    const m = out.match(/^OK\t(.+)$/m);
    if (m && m[1].trim()) return { ok: true, path: path.resolve(m[1].trim()) };
    // Unexpected shape → treat as cancel rather than inventing a path.
    return { ok: true, cancelled: true };
  }

  // 第53波 EC-B(53d):原生文件选择器(OpenFileDialog,选 overlay zip 等单文件)。同 pickFolder 的 TopMost owner
  // 模式(无 owner 的 ShowDialog 会被压浏览器后面);filter 如 "Zip 包 (*.zip)|*.zip|所有文件|*.*"。
  async function pickFile(filter) {
    if (process.platform !== 'win32') {
      return { ok: false, error: '原生文件选择器仅支持 Windows', hint: '请直接粘贴完整路径' };
    }
    const safeFilter = String(filter || 'All files|*.*').replace(/'/g, '');
    const script = PS_UTF8_OUTPUT_PREAMBLE + "Add-Type -AssemblyName System.Windows.Forms; " // 前导同 pickFolder(中文文件路径不被写成 ?)
      + "$f = New-Object System.Windows.Forms.Form; $f.TopMost = $true; $f.ShowInTaskbar = $false; "
      + "$f.FormBorderStyle = 'None'; $f.Opacity = 0; "
      + "$f.StartPosition = 'CenterScreen'; $f.Show(); $f.Activate(); "
      + "$d = New-Object System.Windows.Forms.OpenFileDialog; "
      + "$d.Filter = '" + safeFilter + "'; "
      + "if ($d.ShowDialog($f) -eq 'OK') { Write-Output ('OK' + [char]9 + $d.FileName) } else { Write-Output 'CANCEL' }; "
      + "$f.Close()";
    let result;
    try {
      result = await runProcess('powershell.exe', [
        '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-Command', script,
      ], { cwd: os.homedir(), timeoutMs: 120000 });
    } catch (e) {
      return { ok: false, error: '无法启动文件选择器: ' + (e && e.message || e), hint: '请直接粘贴完整路径' };
    }
    const out = String((result && result.stdout) || '').trim();
    if (result && result.ok === false && !out) {
      return { ok: false, error: String(result.stderr || '选择器不可用').slice(0, 400), hint: '请直接粘贴完整路径' };
    }
    if (/^CANCEL$/m.test(out) || out === '') return { ok: true, cancelled: true };
    const m = out.match(/^OK	(.+)$/m);
    if (m && m[1].trim()) return { ok: true, path: path.resolve(m[1].trim()) };
    return { ok: true, cancelled: true };
  }
  return Object.freeze({ decodeBestEffort, runProcess, runPowerShell, noteUnanswered, withNativeExitCode, backgroundHeader, revealInExplorer, pickFolder, pickFile, folderPickerEnv, FOLDER_PICKER_PS_SCRIPT, MULTI_FOLDER_SCRIPT, parsePickedFolders });
})(fs, fsp, path, os, cp, killChildTree, batchSafeSpawn, spawnDetachedChecked, decodeConsoleText);
ShellScriptHooks.withNativeExitCode = DesktopShell.withNativeExitCode;
ShellScriptHooks.backgroundHeader = DesktopShell.backgroundHeader;
