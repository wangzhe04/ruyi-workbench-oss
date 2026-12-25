// 05a-cli-live-rights.js - 3.3:Claude Code / Kimi Code 的回合跑到一半,用户改了权限档或关了「允许执行命令」「允许桌面控制」:告诉正在跑的那个进程。
// 它们的档位和关掉的工具是启动参数,修前一直管到这个回合结束,而线程上早就显示着新的那一档。
// Claude Code(交互模式,stdin 开着)认两条控制消息:set_permission_mode 与 apply_flag_settings;Kimi 认 ACP 的 mode 设置。
// 本机 Claude Code 2.1.202 配本地假端点实测:下一个工具调用起就按新的走。
// 进程不认、没有回话、或根本递不进去(legacy 模式 stdin 已关)时不装作改成了:onMissed 让页面说清楚,要立刻停就按「停止」。

// host:{ events, log, id } —— 事件总线、日志、编号都由调用方给,本模块不依赖别的模块。
// began / wanted():{ mode, off } —— 起进程时用的,和此刻该用的(off = 该拒的工具名)。apply(next, before, ask) 按 ask 里标着的递过去,回 { mode, off }:各自确认了没有。
// 档位和开关分开记,只记确认过的:一样没接住、另一样接住了,不能把没接住的也当成改好了。没确认的那一样,它此刻是什么样说不准,
// 下一次改动时不管看着变没变都再递一遍;同一个样子只说一次「没接住」。
function followCliRights(host, { began, wanted, apply, onMissed, onTaken = () => {} }) {
  let current = began, missed = {}, told = '', chain = Promise.resolve(), closed = false;
  const look = async () => {
    const next = closed ? current : await wanted(), before = current;
    const ask = { mode: missed.mode || next.mode !== before.mode, off: missed.off || JSON.stringify(next.off) !== JSON.stringify(before.off) };
    if (closed || !ask.mode && !ask.off) return;
    const taken = await Promise.resolve(apply(next, before, ask)).catch(() => ({}));
    if (closed) return;
    missed = { mode: taken.mode !== true, off: taken.off !== true };
    current = { mode: missed.mode ? before.mode : next.mode, off: missed.off ? before.off : next.off };
    if (ask.mode && !missed.mode) onTaken(next, before);
    const line = missed.mode || missed.off ? JSON.stringify(next) : '';
    if (line && line !== told) onMissed(next, missed);
    told = line;
  };
  const check = () => { chain = chain.then(look).catch(error => host.log({ kind: 'cli_rights_failed', error: String(error && error.message || error).slice(0, 200) })); return chain; };
  const leave = host.events.subscribe(name => { if (['session.permission_mode', 'session.desktop_tools', 'config.written'].includes(name)) check(); });
  check();   // 从解析档位到进程起来隔着好几步,这中间改的也要补上
  return () => { closed = true; leave(); };
}

const CLAUDE_CONTROL_WAIT_MS = 10000;
// Claude Code 的控制消息:一问一答,按 request_id 对上。hear(evt) 认得就返回 true。
function claudeControl(host, write) {
  const waiting = new Map();
  const settle = (id, ok) => { const entry = waiting.get(id); if (!entry) return; waiting.delete(id); clearTimeout(entry.timer); entry.resolve(ok); };
  return {
    ask: request => new Promise(resolve => {
      const id = host.id('ctl'), timer = setTimeout(settle, CLAUDE_CONTROL_WAIT_MS, id, false);
      if (timer.unref) timer.unref();
      waiting.set(id, { resolve, timer });
      if (write({ type: 'control_request', request_id: id, request }) === false) settle(id, false);
    }),
    hear: evt => {
      if (!evt || evt.type !== 'control_response') return false;
      settle(String(evt.response && evt.response.request_id || ''), Boolean(evt.response && evt.response.subtype === 'success'));
      return true;
    },
    close: () => { for (const id of [...waiting.keys()]) settle(id, false); },
  };
}
// { hear, close }:一个 Claude Code 进程(主回合或工作流节点)跟着此刻的权限走。
function followClaudeRights(host, { began, wanted, write, onMissed, onTaken }) {
  const control = claudeControl(host, write);
  const apply = async (next, _before, ask) => ({
    mode: !ask.mode || await control.ask({ subtype: 'set_permission_mode', mode: next.mode }),
    off: !ask.off || await control.ask({ subtype: 'apply_flag_settings', settings: { permissions: { deny: next.off } } }),
  });
  const leave = followCliRights(host, { began, wanted, apply, onMissed, onTaken });
  return { hear: control.hear, close: () => { leave(); control.close(); } };
}
