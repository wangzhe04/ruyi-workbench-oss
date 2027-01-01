// 第26波b: buildMissionPromptSection(mission, engine) —— <mission-ledger> 围栏,注入目标/里程碑进度/约束,
// 让模型每回合都知道「整体目标是什么、还差哪几步」。fits-or-drop 语义(≤1200,超则整段丢,防截断毁闭合围栏);
// 伪造围栏中和(同 memory/skill fence);内容为「当前任务状态」参考,不得覆盖守则。两引擎共用(对称)。
//
// 116g 边界(27 号文 §3.1「事项跨会话升格」):本文件里的 `session.mission` 是【会话内任务账本】——
// 它记的是**这一条线程自己的里程碑**(goal / milestones / until-done 预算 / 停滞标记 / 结果章),
// 由模型经 mission_update 推进,由 runMissionDriver 消费。它**不再是事项级权威**:事项(跨会话容器)
// 的目标、验收项、预算唯一归属在 `<data>/missions/<missionId>.json`(见 02-session-store.js 的
// 「事项容器」一节),事项级聚合状态唯一定义在 06i 的 aggregateMissionState。两者同名不同物,
// 谁都不回写谁 —— 116g 对本文件是零改动,这段注释是给下一个人的路标。
const MISSION_DIGEST_CAP = 1200;
function buildMissionPromptSection(mission, engine, config) {
  if (!mission || !mission.goal || !Array.isArray(mission.milestones) || !mission.milestones.length) return '';
  const fence = t => neutralizeFenceTag(t == null ? '' : t, 'mission-ledger').replace(/\s+/g, ' ').trim(); // P2-8: 单一事实源见 00-boot.js
  const tool = engine === 'claude' ? 'mission_update' : 'mission_update';
  const doneN = mission.milestones.filter(m => m.status === 'done').length;
  const lines = [];
  lines.push(getPromptPack(config && config.locale).mission.header);
  lines.push(getPromptPack(config && config.locale).mission.goal(fence(mission.goal).slice(0, 400)));
  lines.push(getPromptPack(config && config.locale).mission.progress(doneN, mission.milestones.length));
  for (const m of mission.milestones) {
    const mark = m.status === 'done' ? '✓' : m.status === 'blocked' ? '✗' : '·';
    lines.push(getPromptPack(config && config.locale).mission.milestone(mark, fence(m.id), fence(m.desc).slice(0, 160), m.status === 'blocked'));
  }
  if (mission.constraints && mission.constraints.length) lines.push(getPromptPack(config && config.locale).mission.constraints(mission.constraints.map(c => fence(c).slice(0, 120)).join(';').slice(0, 300)));
  lines.push(getPromptPack(config && config.locale).mission.guide(tool));
  const OPEN = '\n<mission-ledger>\n', CLOSE = '\n</mission-ledger>';
  let text = lines.join('\n');
  const budget = MISSION_DIGEST_CAP - OPEN.length - CLOSE.length;
  if (text.length > budget) return ''; // fits-or-drop:超预算整段丢,绝不中途截断(毁闭合围栏)
  return OPEN + text + CLOSE;
}


// ============================================================================
// 第26波b(AUTONOMY-PLAN §26b):until-done 驱动器 —— 一次用户回合后,若会话有 until-done 账本,服务端在【同一个
// HTTP 响应流】上自动续跑,直到:①全部里程碑 done(mission_complete);②预算耗尽(archive-pause,非报错);
// ③停滞(digest K 轮不变 → 降 supervised + mission_stuck 卡片)。红线:驱动器不放宽任何权限(exec 弹窗照旧等人/
// 超时,权限门在各引擎内部,驱动器够不着也不试图绕);自动回合全额记账(runOpenAiTurn 内 appendUsageLedger 照常)。
// The run broke off with an error or a stop that passed by the driver, or before it had begun: nobody drives this task any more, and
// with `until-done` left in its ledger the thread would show as running for good. Only the head is written. The conversation in the
// hands of the broken turn may hold half of a turn, which 13br keepWords puts in order from the disk.
async function pauseMissionAfterBreak({ session, config, emit, stopped }) {
  const m = session.mission;
  if (m?.autoMode !== 'until-done' || sessionObjectIsStale(session)) return;
  m.autoMode = 'supervised'; m.updatedAt = nowIso();
  await disarmMissionInHead(session.id, m.createdAt);
  logEvent({ kind: 'mission_driver_stopped', sessionId: session.id, reason: stopped ? 'not_alive' : 'broke_off' });
  emit({ type: 'mission', mission: m, ...(stopped ? {} : { state: 'stuck', reason: missionPausedByPreparation(config) }) });
}
const missionPausedByPreparation = config => getPromptPack(config?.locale) === PROMPT_EN
  ? 'Automatic progress paused: the last turn did not start. The reason stands in the thread. Resume when it is dealt with.'
  : '自动推进已暂停：上一轮没有开始，原因写在对话里。处理好之后再继续。';
// executionOwner: the run that this driver belongs to. What it writes is dropped as soon as another one has the conversation (02 saveSession).
async function runMissionDriver({ session, config, provider, emit, runTurn, getLastTokens, getLastResult, isAlive, ownsSession, executionOwner }) {
  const save = () => saveSession(session, executionOwner ? { executionOwner } : undefined);
  // A task keeps its object (m), whatever the driver hears of it (02i): another object in its place is a later task, and if that one is to be
  // driven too, the loop begins anew with it. Before a round, and before the word "complete", what there is has to be written down. false: it
  // is not, so nobody knows whether the task was stopped or is another one by now, and the driver ends here.
  const putDown = async m => {
    const error = await whileSessionHeld(() => saveSession(session, { ...(executionOwner ? { executionOwner } : {}), throwIfTurnSuperseded: true, throwIfStale: true })).then(() => null, failure => failure);
    const overtaken = ['SESSION_TURN_SUPERSEDED', 'SESSION_STALE_SAVE'].includes(error?.code) || sessionSaveIsTombstoned(session) || typeof ownsSession === 'function' && !ownsSession();
    if (!error && !overtaken) return true;
    logEvent({ kind: 'mission_driver_stopped', sessionId: session.id, reason: overtaken ? 'overtaken' : 'not_saved' });
    if (overtaken) return false;
    m.autoMode = 'supervised'; m.updatedAt = nowIso(); await disarmMissionInHead(session.id, m.createdAt);
    emit({ type: 'mission', mission: m, state: 'stuck', reason: getPromptPack(config?.locale) === PROMPT_EN
      ? 'Automatic progress paused: the conversation cannot be written at the moment. Resume when its file is free again.' : '自动推进已暂停：对话文件现在写不进去。等它空出来再继续。' });
    return false;
  };
  const rest = async m => { m.autoMode = 'supervised'; m.updatedAt = nowIso(); await save().catch(() => disarmMissionInHead(session.id, m.createdAt)); return session.mission === m; };
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace);
  const allDone = () => (session.mission.milestones.length > 0 && session.mission.milestones.every(m => m.status === 'done'));
  // 每轮:跑机器验收(自动标 done)→ 判完成/预算/停滞 → 决定停或续。
  for (let guard = 0; guard < 100; guard++) {   // guard 只是死循环兜底,真正上限是 maxAutoTurns
    const m = session.mission;
    if (!m || m.autoMode !== 'until-done') return;
    const alive = isAlive();
    const result = getLastResult?.();
    // 配置/鉴权失败无法通过原样重发推进。与主动停止共用归属和撤回检查，保留已有进度和预算。
    // 准备时就出错的一轮(09 endUnprepared)也一样:再发几遍只会用用户的名义多出几轮同样的错。
    // 回答没存进对话的那一回合(10b)也停:页面刚说了它没存上,不能自己又往下做。
    const unsaved = result?.errorClass === 'may_have_executed:answer_not_saved';
    const unprepared = /^launch_error\b/.test(result?.errorClass || '');
    const blocked = alive && result?.ok === false && (unsaved || (unprepared || result.errorClass === 'provider_misconfigured') && !allDone());
    if (!alive || blocked) {
      // hunt2-steward ⑤:收手时把 autoMode 从 until-done 降成 supervised(与预算耗尽/停滞两条出口同一个落点)。
      // 修前原样返回,账本上还写着 until-done,而再也没有驱动器在跑 —— 线程五态按 autoMode 判「在跑」,
      // 于是这条线程在看板上永远是 running,「继续」按钮也因 already_running 灰着。
      // 只在这条会话【仍归本回合】时落盘(ownsSession 由 10 的 runSessionTurn 给,判据是它自己的
      // turnSettlers 条目还在):被同来源的新回合 superseded 时,新回合手里那份才是权威,这里整份存盘会
      // 盖掉它刚写的消息。陈旧(撤回之后)的对象同理不存。
      const owned = typeof ownsSession === 'function' ? ownsSession() : true;
      if (owned && !result?.superseded && !sessionObjectIsStale(session)) {
        m.autoMode = 'supervised'; m.updatedAt = nowIso();
        // 正文还被占着时整份存不上,而会话头写得了:至少把「不再自动推进」写进去,不然线程会一直显示在跑,「继续」也按不了。
        await save().catch(() => disarmMissionInHead(session.id, m.createdAt));
        logEvent({ kind: 'mission_driver_stopped', sessionId: session.id, reason: blocked ? result.errorClass : 'not_alive' });
        if (blocked) {
          const reason = unprepared ? missionPausedByPreparation(config) : unsaved ? (getPromptPack(config?.locale) === PROMPT_EN
            ? 'Automatic progress paused: the last answer could not be saved. Check what was done, then resume.'
            : '自动推进已暂停：上一个回答没能存进对话。请先核对做到了哪里，再继续。') : getPromptPack(config?.locale) === PROMPT_EN
            ? 'Automatic progress paused. Check the provider URL, model and API key in Settings, then resume.'
            : '自动推进已暂停。请在设置中检查模型服务商的地址、模型和密钥，修正后再继续。';
          emit({ type: 'mission', mission: m, state: 'stuck', reason });
        } else emit({ type: 'mission', mission: m });
      }
      return;
    }
    // 128b(Brief §4.2 第 17 条):撤回只停得住 activeChildren 里的回合 —— 撤回落在两个回合之间时,驱动器手里这份对象是
    // 撤回之前读出来的,它接着起的回合、每一次存盘都会被撤回闸静默丢掉,却照样烧 token。陈旧就收手、记一条原因。
    if (sessionObjectIsStale(session)) { logEvent({ kind: 'mission_driver_stopped', sessionId: session.id, reason: 'rewound' }); return; }

    // ① 机器验收:pass 的 pending/blocked 里程碑标 done(证据落 evidence)。
    let checkedAny = false;
    for (const ms of m.milestones) {
      if (ms.status === 'done') continue;
      if (session.mission !== m || m.autoMode !== 'until-done' || !isAlive()) break;   // a check can take minutes
      const asked = JSON.stringify(ms.check), r = await evaluateMissionCheck(ms.check, cwd);
      // 124-P1:跑过就落章(02 的 recordMissionCheckResult 是全仓唯一写入口)。驱动器语义一个字不变 ——
      // 标 done 的条件仍然只有 r.pass,落章只是把「机器真的跑过、结果是什么」如实记下来给界面。
      if (r && JSON.stringify(ms.check) === asked) { checkedAny = true; recordMissionCheckResult(ms, r); if (r.pass) { ms.status = 'done'; ms.evidence = String(r.detail || '机器验收通过').slice(0, MISSION_MAX_TEXT); } }
    }
    if (checkedAny) { m.updatedAt = nowIso(); await save().catch(() => {}); emit({ type: 'mission', mission: m }); }
    if (session.mission !== m || m.autoMode !== 'until-done' || !isAlive()) continue;   // stopped, paused, replaced or overtaken in the meantime: the top of the loop knows what to do

    // ② 全部完成 → 收尾。
    if (allDone()) {
      // 第97波对抗复审(B3):机器验收把最后一个里程碑标 done 的路径,模型本轮可能没调 mission_update
      // (无 __missionFinalizeHow),09 回合收尾不会盖 complete 章 → 这里补盖,收工卡才有验收报告。
      // 若 09 已盖(result 存在)maybeFinalizeMission 会直接返回 false,不重复。
      try { if (await maybeFinalizeMission(session, 'driver')) { /* 章已盖,emit 由下方统一发 */ } } catch { /* 盖章失败不阻断收尾 */ }
      if (session.mission !== m || m.autoMode !== 'until-done' || !allDone()) continue;   // the result took a while
      m.autoMode = 'off'; m.updatedAt = nowIso();
      if (!await putDown(m)) return;
      if (session.mission !== m || m.result?.status === 'stopped' || !allDone()) continue;   // somebody added a milestone, or another check: the end was taken back with the save, and the "off" with it
      emit({ type: 'mission', mission: m, state: 'complete' }); return;
    }

    // ③ 预算:自动续跑回合数 / token 上限。达上限 → 存档暂停(autoMode→supervised,保留进度,非报错)。
    if (m.spent.autoTurns >= m.budget.maxAutoTurns || (m.budget.maxTokens > 0 && m.spent.tokens >= m.budget.maxTokens)) {
      // 对抗轮 P2(#6): 只在【转入】耗尽时落一次审计账 —— 用户经 action:'update' 把 autoMode 重设回 until-done 后,
      // 预算仍是耗尽态(applyMissionUpdate 不改 budget/spent),驱动器每次再入都会立刻再命中本判定;若每次都 logEvent,
      // budgetExhausted 分子随再武装无限 +1 而分母(started)恒为 1,超支率可 >100%。budgetExhaustedAt 已置 = 本轮耗尽
      // 已记过,不重复落账(下次 start 全新任务时 normalizeMission prev=null 会清掉它,新任务的耗尽正常重记)。
      const firstExhaust = !m.budgetExhaustedAt;
      m.budgetExhaustedAt = m.budgetExhaustedAt || nowIso(); if (!await rest(m)) continue;
      if (firstExhaust) logEvent({ kind: 'mission_budget_exhausted', sessionId: session.id, autoTurns: m.spent.autoTurns, maxAutoTurns: m.budget.maxAutoTurns, tokens: m.spent.tokens, maxTokens: m.budget.maxTokens });
      emit({ type: 'mission', mission: m, state: 'budget_exhausted', reason: `自动推进预算已用尽(${m.spent.autoTurns}/${m.budget.maxAutoTurns} 回合),已暂停等待你的指示` });
      return;
    }

    // ④ 停滞:进度指纹连续 K 轮不变 → 降 supervised + 卡片(交给用户;可选一次重规划由用户触发)。
    const digest = missionProgressDigest(m);
    if (digest === m.stall.lastDigest) m.stall.sameCount = (Number(m.stall.sameCount) || 0) + 1;
    else { m.stall.lastDigest = digest; m.stall.sameCount = 0; }
    if (m.stall.sameCount >= MISSION_STALL_LIMIT) {
      if (!await rest(m)) continue;
      emit({ type: 'mission', mission: m, state: 'stuck', reason: `连续 ${m.stall.sameCount} 个回合无进展,已暂停。你可以补充信息、手动调整里程碑,或结束任务。` });
      return;
    }

    // ⑤ 先存盘,也就听到这期间有没有人动过任务,再说下一轮做什么。这一轮的账随它自己的第一存落盘:没开成的不算。
    if (!await putDown(m)) return;
    if (session.mission !== m || m.autoMode !== 'until-done' || !isAlive() || allDone()) continue;
    m.spent.autoTurns += 1;
    // 续跑:构造推进消息(列出未完成里程碑),自动发起下一回合(全额记账,标 driverAuto)。
    // 对抗轮 P3: goal/desc 可被模型经 mission_update 写入 —— 扁平化空白后再拼进这条自动 user 消息,
    // 避免 desc 里的换行+指令伪装成额外的用户指令(与 digest 的 fence 纪律一致)。
    const flat = s => String(s || '').replace(/\s+/g, ' ').trim();
    const pending = m.milestones.filter(ms => ms.status !== 'done');
    const contMsg = '请继续推进当前任务(Mission)。目标:' + flat(m.goal).slice(0, 300) + '\n未完成的里程碑:\n' +
      pending.map(ms => '- [' + flat(ms.id).slice(0, 64) + '] ' + flat(ms.desc).slice(0, 200)).join('\n') +
      '\n聚焦下一个里程碑,完成后用 mission_update 工具把它标 done 并附证据。若某步确实无法推进,请说明原因。';
    emit({ type: 'mission', mission: m, state: 'continue', autoTurn: m.spent.autoTurns });
    if (executionOwner) executionOwner.ending = false;   // from here on there is a round again that can be called off (02 settleTurnForMission)
    await runTurn(contMsg, true);   // driverAuto=true
    if (getLastTokens && session.mission?.createdAt === m.createdAt) { try { session.mission.spent.tokens += Number(getLastTokens()) || 0; } catch {} }
  }
}
