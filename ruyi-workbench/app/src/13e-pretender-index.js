// ============================================================================
// 第75c波(Pretender P1):Mission / Intervention 可重建物化索引、revision cursor 与 ETag。
// 权威源始终是 session head、Intervention journal、run snapshot 与 usage ledger；本文件只维护可删缓存。
// ============================================================================
// 116-5b:2 -> 3。事项卡片的形状变了(加了 displayTitle 与 brief,见 13d buildMissionCard)。
// 不升号的话,盘上那些 sourceStamp 没变过的会话【不会重建】,它们的卡片会一直缺这两个键 —— 壳层
// 那句 displayTitle || title 于是一直回落到原话,而摘要明明已经写在会话头上了。索引是纯派生物
// (durable-state 清册记的就是 fully regenerable),升号的代价只是启动后第一次读时全量重建一次。
// 117p-S2:3 -> 4。卡片又加了 turnSeq 与 lastTurn(30 号文 §8.3,五态判据的新证据)。这次【必须】
// 强制整份重建,而不只是形状升级 —— 否则存量那些已经跑完的管家线程的旧卡片永远不会再刷新
// (它们的会话文件不会再变,sourceStamp 不动),无账本线程的五态就一直卡在「交办中」。
// 117r-D1:4 -> 5。这次变的不是卡片【形状】而是卡片的【产生条件】(见下方 buildPretenderSessionSlice:
// 管家关心的线程现在也有卡片)。不升号的话,存量索引里这些会话的行就是 card:null,而它们的会话文件
// 不会再变(sourceStamp 不动),增量刷新永远不碰它们 —— 用户已经有的那些速查线程会一直不出现在看板上。
// 与 117p-S2 同一条理由:索引是纯派生物,升号的代价只是启动后第一次读时全量重建一次。
// 121-K3:5 -> 6。这次卡片的【形状】与【产生条件】一起变了:行上新增 origin/watched 两个持久字段
// (cardRevision 也把它们算进哈希),产生条件从 watched 一条线换成 threadVisible 四条并集(§4.2)。
// 不升号的话,存量索引里用户自己在 2.0 开的那些会话仍是 card:null,而它们的会话文件不会再变
// (sourceStamp 不动),增量刷新永远不碰它们 —— 本刀要修的那个症状会原样留在存量机器上。
// 性能批 P3:6 -> 7。finalize 里切片的排序从 localeCompare 换成码位序:id 带大写 / 下划线 / 连字符时两种次序不同,
// 而 missionsRevision 是按行序算的哈希 —— 不升号,盘上旧索引的修订号会与同一份事实新算出来的对不上。代价同前:升级后
// 首次读全量重建一次。
// 62: card health summaries are new persistent projection facts; old source stamps must rebuild them.
// 3.1 复审:8 -> 9。有账本卡片的 lastRun 换了选法(最早那一次 -> 最新执行,08 missionLatestRun),运行摘要多了 kind ——
// 两者都是五态 lastRunIncomplete 的输入。不升号的话,已经收工、会话文件不再变的线程会一直拿着旧卡片里那一次
// 最早的运行,被说成停工或收工的依据就是错的那一次。代价同前:升级后首次读全量重建一次。
// 3.5:9 -> 10。置顶的线程一直有卡片(165 号文 102 点)。
const PRETENDER_INDEX_SCHEMA = 10;
const PRETENDER_INDEX_DIR = '.pretender';
const PRETENDER_INDEX_FILE = 'projection-index.json';
const PRETENDER_PAGE_DEFAULT = 100;
const PRETENDER_PAGE_MAX = 200;

const pretenderIndexRuntime = {
  value: null,
  diskStamp: '',
  persisted: false,
  building: null,
  fullDirty: false,
  dirtySessions: new Set(),
  usageDirty: new Set(),
  // 121-K3(34 号文 §13.3 登记的那条竞态):上一次【真的扫过 sessions 目录】时,那个目录的 mtime,
  // 以及那次扫描完成的时刻。两个值一起用才判得出「这次扫描可信不可信」,见下面 PRETENDER_DIR_SETTLE_MS。
  sourcesDirStamp: '',
  sourcesScannedAt: 0,
  // 性能批 P2:
  //   headMtimes —— 每条会话头文件的 mtime(每次给会话算源指纹时顺手记下)。「最近 N 条」窗口从这里排,
  //     不再每次刷新都把 sessions 目录里每个头文件 stat 一遍。
  //   verifyScan / lastVerifyAt / verifyTimer —— 目录变了只比对文件名单(一次 readdir),已有文件被外部原地替换
  //     这一种由后台低频全量校验兜住(PRETENDER_VERIFY_MS 一次,不在请求路径上)。
  //   persistTimer —— 增量刷新后的落盘合并成一次延迟写(冷重建仍立即落盘)。
  headMtimes: new Map(),
  verifyScan: null,             // 后台校验在建索引链之外先扫好的 { sources, dirStamp },建索引时只做比对
  lastVerifyAt: 0,
  verifyTimer: null,
  knownMasks: new Map(),        // 会话 id -> 文件组成(1 = 会话头,2 = Intervention journal),名单比对的基准
  usageSeq: null,               // 已吸收到的用量账变更序号(00-boot usageLedgerChangesSince);null = 基准未知,下一次整份对账
  // ownMarks —— 本进程写口打脏页的累计次数;ownMarksAtScan —— 上一次看目录(名单比对或全量扫描)时的
  //   pretenderOwnWriteSeq()(脏页次数 + 01 的 sessionsDirOwnWriteSeq:会话索引、搜索索引这类不打脏页、但同样落在
  //   sessions 目录里的原子写 —— 审查轮复现过:漏掉它们时每次落盘后的下一次读都多付一遍全量扫描)。
  //   目录指纹变了、而这期间本进程一次都没写过:这次变化只可能来自外部(导入 / 手工编辑 / 夹具原地替换),
  //   当次就做一遍全量比对(121-K3 的「下一次读就看得见」逐字保住);有本进程写入时照旧只比名单。
  ownMarks: 0,
  ownMarksAtScan: 0,
  persistTimer: null,
  writers: 0,
  writeFailed: false,   // 上一次没写成。它是可重建的缓存:写不进去(磁盘满、被占着)不能让备份一直等(13ag)
  writeChain: Promise.resolve(),
  sliceBytes: new WeakMap(),
  counters: { fullSourceScans: 0, nameDiffScans: 0, sliceBuilds: 0, persists: 0 },
};
// 后台全量校验的最短间隔。程序自己的写口都会打脏页(02/08 的 markPretenderIndexDirty),MCP 子进程写会话一律回环到
// 主进程 HTTP;需要这道校验的只剩外部导入 / 手工编辑 / 测试夹具「原地替换已有会话文件」—— 30 秒内被看到。
const PRETENDER_VERIFY_MS = 30000;
const PRETENDER_PERSIST_DEBOUNCE_MS = 1000;

// 121-K3:目录 mtime 的「沉降窗口」。
// 病根不是 K0b 修的那个(空目录时建出空索引并缓存),而是它的一般形式:**投影索引一旦进了进程内存,
// buildOrLoadPretenderIndex 的 `if (!value)` 就短路掉整段「扫目录 + sameSourceMap 比对」,此后外部
// 写进 sessions 目录的会话【永远】不被发现** —— 没有人给它们打脏页(markPretenderIndexDirty 只长在
// 应用自己的写口上)。导入、多进程写入、以及本仓大量「boot 之后才 seed」的夹具都是这个形状;
// 121-K1 那次全量真红(冷列表 300 条没读满)就是它。
// 自愈判据用【目录级】指纹:一次 stat(paths.sessions) 就够(NTFS/ext4 都在增删条目时更新父目录 mtime),
// 不必为每次读都付一遍 300 条会话 × 3 次 syscall 的全量扫描。
// 但 mtime 有粒度:扫描如果发生在最后一次写的【同一毫秒附近】,这个指纹就还没稳定下来 ——
// 那正是「一边写一边读」的现场。所以只信任「扫描时刻比目录 mtime 晚至少 1 秒」的那一次指纹;
// 更年轻的指纹一律重扫。代价有界:一阵写完之后,第一次落在 1 秒之外的扫描就把指纹变成可信的,
// 此后每次读只多一次 stat。
const PRETENDER_DIR_SETTLE_MS = 1000;

async function pretenderSessionsDirStamp() {
  try { return String(Math.trunc((await fsp.stat(paths.sessions)).mtimeMs)); } catch { return '-'; }
}
function pretenderSourcesTrusted(dirStamp) {
  if (pretenderIndexRuntime.sourcesDirStamp !== dirStamp) return false;
  const mtime = Number(dirStamp);
  if (!Number.isFinite(mtime)) return false;                       // 目录读不到:永远重扫(扫一次也很便宜)
  return pretenderIndexRuntime.sourcesScannedAt - mtime >= PRETENDER_DIR_SETTLE_MS;
}
function pretenderNoteSourcesScan(dirStamp) {
  pretenderIndexRuntime.sourcesDirStamp = dirStamp;
  pretenderIndexRuntime.sourcesScannedAt = Date.now();
  pretenderIndexRuntime.ownMarksAtScan = pretenderOwnWriteSeq();
}
function pretenderOwnWriteSeq() { return pretenderIndexRuntime.ownMarks + sessionsDirOwnWriteSeq; }

function pretenderIndexPath() {
  return path.join(paths.sessions, PRETENDER_INDEX_DIR, PRETENDER_INDEX_FILE);
}

// Called by authoritative writers in earlier source modules. A dirty mark never blocks the write; the next
// read refreshes only that session slice. `usage` is separate because refreshing it requires scanning ledgers.
function markPretenderIndexDirty(sessionId, reason = 'source') {
  const sid = safeSessionId(sessionId);
  pretenderIndexRuntime.ownMarks += 1;
  if (!sid) { pretenderIndexRuntime.fullDirty = true; return; }
  pretenderIndexRuntime.dirtySessions.add(sid);
  if (reason === 'usage') pretenderIndexRuntime.usageDirty.add(sid);
}

function pretenderHash(value) {
  return crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value), 'utf8').digest('hex').slice(0, 24);
}

async function pretenderFileStamp(file) {
  try {
    const st = await fsp.stat(file);
    return `${st.size}:${Math.trunc(st.mtimeMs)}`;
  } catch { return '-'; }
}

// Derived run facts may outlive the decrypted object. Cache only their source/key identity;
// cold reuse first authenticates the underlying snapshots, and warm reads check current credentials.
const pretenderRunSourceAuth = new Map(); // sessionId -> { sourceStamp, authStamp }
async function pretenderCheckRunSourceAuth() {
  const sealed = [...pretenderRunSourceAuth].filter(([, value]) => value.authStamp);
  if (!sealed.length) return;
  const stamp = await agentRunSnapshotStamp();
  for (const [sid, value] of sealed) {
    if (value.authStamp !== stamp) {
      pretenderIndexRuntime.dirtySessions.add(sid);
    }
  }
}

async function pretenderSessionSourceStamp(sessionId) {
  const sid = safeSessionId(sessionId);
  if (!sid) return '-';
  const head = await fsp.stat(sessionPath(sid)).catch(() => null);
  if (head) pretenderIndexRuntime.headMtimes.set(sid, Math.trunc(head.mtimeMs));
  else pretenderIndexRuntime.headMtimes.delete(sid);
  const parts = [
    'h=' + (head ? `${head.size}:${Math.trunc(head.mtimeMs)}` : '-'),
    'i=' + await pretenderFileStamp(interventionFilePath(sid)),
  ];
  const dir = agentRunDir(sid);
  let files = [];
  try { files = (await fsp.readdir(dir)).filter(f => /^run_[a-f0-9]+\.json$/i.test(f)).sort(); } catch { files = []; }
  for (const file of files) parts.push('r=' + file + ':' + await pretenderFileStamp(path.join(dir, file)));
  const sourceStamp = pretenderHash(parts.join('|'));
  const known = pretenderRunSourceAuth.get(sid);
  let authStamp = known && known.sourceStamp === sourceStamp ? known.authStamp : null;
  if (authStamp && authStamp !== await agentRunSnapshotStamp()) authStamp = null;
  if (authStamp === null) {
    authStamp = '';
    for (const file of files) {
      const metadata = {};
      try { await readAgentRunSnapshot(sid, file.slice(0, -5), metadata); }
      catch (error) { if (String(error && error.code || '').startsWith('work_data') && !await sealedFileOnly(error)) throw error; /* Legacy IO/shape remains skippable, and so is one sealed snapshot in plain data. */ }
      if (metadata.authStamp) authStamp = metadata.authStamp;
    }
    pretenderRunSourceAuth.set(sid, { sourceStamp, authStamp });
  }
  return authStamp ? pretenderHash([sourceStamp, authStamp]) : sourceStamp;
}

// sessions 目录里「有会话头或有 Intervention journal」的会话 id(一次 readdir,不 stat)。
// 返回 id -> 文件组成(1 = 会话头,2 = Intervention journal)。审查轮:只比 id 的话,已有会话头的会话后来才长出
// journal(外部登记了一条待决)这一种会漏;比文件组成就能在这一次读里看见。
async function pretenderListSourceIds() {
  let files = [];
  try { files = await fsp.readdir(paths.sessions); } catch { files = []; }
  const masks = new Map();
  for (const file of files) {
    if (/^sess_[A-Za-z0-9_-]+\.json$/.test(file)) { const id = file.slice(0, -5); masks.set(id, (masks.get(id) || 0) | 1); }
    else if (/^sess_[A-Za-z0-9_-]+\.interventions\.ndjson$/.test(file)) { const id = file.slice(0, -'.interventions.ndjson'.length); masks.set(id, (masks.get(id) || 0) | 2); }
  }
  return masks;
}

async function scanPretenderSessionSources() {
  pretenderIndexRuntime.counters.fullSourceScans += 1;
  const masks = await pretenderListSourceIds();
  pretenderIndexRuntime.knownMasks = masks;
  for (const sid of [...pretenderIndexRuntime.headMtimes.keys()]) if (!masks.has(sid)) pretenderIndexRuntime.headMtimes.delete(sid);
  const ids = [...masks.keys()].sort();
  for (const sid of pretenderRunSourceAuth.keys()) if (!masks.has(sid)) pretenderRunSourceAuth.delete(sid);
  const sources = {};
  let cursor = 0;
  const workers = Array.from({ length: Math.min(16, Math.max(1, ids.length)) }, async () => {
    while (cursor < ids.length) {
      const sid = ids[cursor++];
      sources[sid] = await pretenderSessionSourceStamp(sid);
    }
  });
  await Promise.all(workers);
  return sources;
}

// 121-K3(34 号文 §4.1 第三条「最近 N 条」):任务索引窗口里那 N 个 sessionId。
// 按【会话文件 mtime】排,不按会话头里的 updatedAt —— 后者要把每个头都读出来解析一遍 JSON,
// 而这一步只是为了决定「要不要给它造卡片」,一次 readdir + 每文件一次 stat 就够
// (scanPretenderSessionSources 每条会话本来就付着更贵的 2 次 stat + 一次 readdir)。
// 两者的偏差只在「文件写过但 updatedAt 没动」这种退化情形,而那恰恰也算「最近动过」。
// N 取自配置(config.threadIndexRecent,清洗块已 clamp 到 [10,200]);读不到配置就用默认 30,
// 绝不因为配置读失败把索引缩成空(fail-open:这里是可见性窗口,不是权限门)。
async function pretenderRecentLimit() {
  const config = await readConfig().catch(() => null);
  const raw = Number(config && config.threadIndexRecent);
  return Number.isFinite(raw)
    ? Math.min(THREAD_INDEX_RECENT_MAX, Math.max(THREAD_INDEX_RECENT_MIN, Math.round(raw)))
    : THREAD_INDEX_RECENT_DEFAULT;
}
async function pretenderRecentSessionIds() {
  const limit = await pretenderRecentLimit();
  // 性能批 P2:mtime 取自 headMtimes(每次算源指纹时记下的),不再每次刷新都把全部会话头 stat 一遍。
  // 这张表在每次全量扫描、名单比对新增、脏页刷新时都会被更新,覆盖的正是 sessions 目录里现存的会话头。
  const rows = [...pretenderIndexRuntime.headMtimes.entries()];
  // 末位按 sessionId 降序兜确定性:同毫秒写入的两条会话不该因为目录枚举顺序漂移而轮流进窗口。
  rows.sort((a, b) => b[1] - a[1] || String(b[0]).localeCompare(String(a[0])));
  return new Set(rows.slice(0, limit).map(row => row[0]));
}

async function pretenderUsageSourceStamp() {
  let files = [];
  try { files = (await fsp.readdir(paths.usage)).filter(f => /^\d{4}-\d{2}\.jsonl$/.test(f)).sort(); } catch { files = []; }
  const parts = [];
  for (const file of files) parts.push(file + ':' + await pretenderFileStamp(path.join(paths.usage, file)));
  return pretenderHash(parts.join('|'));
}

function emptyMissionUsage() {
  return { inTok: 0, outTok: 0, cachedInTok: 0, turns: 0, subagentTurns: 0, costsByCurrency: {} };
}

function addMissionUsageRow(usage, row) {
  usage.inTok += Number(row && row.inTok) || 0;
  usage.outTok += Number(row && row.outTok) || 0;
  usage.cachedInTok += Number(row && row.cachedInTok) || 0;
  usage.turns += 1;
  if (row && row.kind === 'subagent') usage.subagentTurns += 1;
  const cost = Number(row && row.cost);
  const currency = row && typeof row.currency === 'string' ? row.currency : '';
  if (row && row.costTrusted !== false && currency && Number.isFinite(cost)) {
    usage.costsByCurrency[currency] = (usage.costsByCurrency[currency] || 0) + cost;
  }
}

function finishMissionUsage(usage) {
  for (const key of Object.keys(usage.costsByCurrency)) usage.costsByCurrency[key] = Math.round(usage.costsByCurrency[key] * 1e6) / 1e6;
  return usage;
}

// sessionIds(可选):只聚合这几条会话 —— 每轮对话后的增量刷新只需要被打了 usage 脏页的那几条(性能批 P1)。
async function buildMissionUsageMap(sessionIds = null) {
  const map = new Map();
  await forEachUsageRow(0, row => {
    const sid = String(row && row.sessionId || '');
    if (!sid) return;
    let usage = map.get(sid);
    if (!usage) map.set(sid, usage = emptyMissionUsage());
    addMissionUsageRow(usage, row);
  }, sessionIds ? { sessionIds } : {});
  for (const usage of map.values()) finishMissionUsage(usage);
  return map;
}

async function buildPretenderSessionSlice(sessionId, sourceStamp, usage, recentIds) {
  const sid = safeSessionId(sessionId);
  if (!sid) return null;
  pretenderIndexRuntime.counters.sliceBuilds += 1;
  // M3-2c: 唯一解密读口。逐会话隔离 —— 单个坏头不能把整次索引重建打 reject;孤儿会话(无头文件)用
  // readSessionHeadText 直接拿 ENOENT,不走 resilient 那 80ms 退避。
  let head = null;
  try { head = safeJsonParse(await readSessionHeadText(sid), null); } catch (error) { if (STORAGE_READ_TRANSIENT.has(String(error?.code))) return undefined; if (String(error?.code || '').startsWith('work_data') && !await sealedFileOnly(error)) throw error; head = null; }   // 3.3:明文数据里的一个密文头只让这一条没有卡片
  // 决定记录里有密文行:这一条标成「记录不完整」(degraded,也就不会去压实它),其余会话照常。
  // undefined:文件这一刻被别的程序占着。不当成「没有这条线程」「没有待决」记下来,调用方留着旧的那一片,下一轮再读。
  let ivMeta = await readInterventionsWithMeta(sid, { strict: true }).catch(async error => { if (STORAGE_READ_TRANSIENT.has(String(error?.code)) || error?.code === 'intervention.state_unavailable') return undefined; if (await sealedFileOnly(error)) return { interventions: [], rowCount: 0, corruptLines: 1, degraded: true, bytes: 0 }; throw error; });
  if (!ivMeta) return undefined;
  if ((!head || !head.id) && ivMeta.bytes === 0) return null;
  // External/legacy journals also get bounded maintenance on a rebuild. Never compact degraded authority.
  if (!ivMeta.degraded && interventionJournalWorthCompacting(ivMeta)) {   // 判据与 02 自己的周期压实同一个(修前这里也是 ×3,永不触发)
    await compactInterventionJournal(sid).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; });
    ivMeta = await readInterventionsWithMeta(sid);
    sourceStamp = await pretenderSessionSourceStamp(sid);
  }
  const kind = head && head.id ? sessionKind(head) : 'orphan';
  const missionId = (head && sessionMissionId(head)) || sid;
  // ── 卡片的产生条件(121-K3,34 号文 §4.2「索引口径」)────────────────────────────────────
  // 117r-D1 把它从「只给 mission 造」放宽到「mission ∪ 管家关心的线程」,理由写在那一版注释里
  // (管家开的速查线程当时在看板上根本不存在)。但那一版仍是【一个判据管两件事】:
  // 「管家要不要动手」同时当成了「它要不要出现在索引里」,于是用户自己在 2.0 里开的普通会话
  // (missionId === sessionId、无 stewardQuick、无 launchedBy)永远不进 /api/missions ——
  // §1.3 数过的那条病根,而它当时被写成「刻意的,理由是噪音」。
  //
  // K3 把一个判据拆成两个(判据本体都在 06i,这里只消费,不新造):
  //   · watched = stewardWatchedThread —— 管家要不要为它动手(收件箱第四源用的还是这一条);
  //   · visible = threadVisible —— 它要不要进索引。四条并集:在途 ∪ 今天有动静 ∪ 最近 N 条 ∪ watched。
  // 噪音不再靠「把整类线程挡在门外」治,靠【窗口】治(§4.2):几百条旧会话既不在途、今天也没动静、
  // 又排不进最近 N 条,自然不进索引;进了索引的旧线程在界面上也只落「更早」组。
  //   · inFlight 是「五态非 done/stopped」的机器事实那一半:此刻有活回合,或挂着未决。
  //     两者都是这里现成的(activeChildren 与刚读出来的 ivMeta),不为它多读一次盘。
  //   · recentIds 由调用方一次算好整份(pretenderRecentSessionIds),每条会话只做一次 Set 查询。
  // 注:orphan(只有 Intervention journal、没有会话头)天然为 false —— 两个判据的第一行都挡住
  // head 为空的情况,不必在这里再写一道。
  const watched = stewardWatchedThread(head, sid, missionId);
  const origin = threadOriginOf(head);
  const inFlight = activeChildren.has(sid)
    || (Array.isArray(ivMeta.interventions) && ivMeta.interventions.some(iv => iv && iv.status === 'pending'));
  const carded = kind === 'mission' || threadVisible(head, {
    now: Date.now(),
    watched,
    inFlight,
    recent: recentIds instanceof Set ? recentIds.has(sid) || head?.pinned === true : false,
  });
const runs = carded ? await listAgentRuns(sid).catch(error => { if (String(error && error.code || '').startsWith('work_data')) throw error; return []; }) : [];
  const card = carded
    ? await buildMissionCard(head, runs, { interventions: ivMeta.interventions, persistent: true })
    : null;
  const usageFact = usage || emptyMissionUsage();
  const changeSeq = Math.max(0, Number(head && head.mission && head.mission.changeSeq) || 0);
  // 121-K3:origin/watched 进哈希。它们是【持久】字段(跟着切片落盘),不进哈希的话
  // 「用户按下交给管家盯」这种只改 stewardWatch 的写会拿不到新 ETag,左栏画的还是旧标。
  const cardRevision = pretenderHash({ missionId, changeSeq, card, origin, watched });
  const missionRevision = pretenderHash({ cardRevision, usage: usageFact });
  // Health is part of the semantic projection, but physical row/byte counts are not (compaction must keep
  // revision stable). A newly corrupt authority line therefore invalidates ETags even when valid facts match.
  const interventionRevision = pretenderHash({ interventions: ivMeta.interventions, degraded: ivMeta.degraded, corruptLines: ivMeta.corruptLines });
  return {
    sessionId: sid,
    missionId,
    kind,
    // 121-K3(§4.1):来源三值与「管家盯着没有」。两个都是从会话头派生的持久事实,行上直接带着 ——
    // 消费者(左栏、总览、收件箱)零改动即能画来源图形与「交给管家盯」的开关态。
    origin,
    watched,
    changeSeq,
    sourceStamp,
    indexedAt: nowIso(),
    card,
    usage: usageFact,
    interventions: ivMeta.interventions,
    integrity: { degraded: ivMeta.degraded, corruptLines: ivMeta.corruptLines, journalRows: ivMeta.rowCount, journalBytes: ivMeta.bytes },
    cardRevision,
    missionRevision,
    interventionRevision,
    revision: pretenderHash([missionRevision, interventionRevision]),
  };
}

function validatePretenderIndex(value) {
  if (!value || value.schemaVersion !== PRETENDER_INDEX_SCHEMA || !Array.isArray(value.sessions)) return false;
  if (!value.sources || typeof value.sources !== 'object' || typeof value.usageStamp !== 'string') return false;
  return value.sessions.every(row => row && typeof row.sessionId === 'string' && typeof row.revision === 'string');
}

function pretenderIndexStore(onSealed, onMode, onCredential) {
  let usedStamp = "";
  return WorkDataStore.createText({file:pretenderIndexPath, purpose:'search-index', schema:1, scopeId:'global', recordId:'pretender-index',
    chunked:true,maxPlaintextBytes:256*1024*1024,
    keys:{snapshot:async()=>{
      const lease=await WorkDataStore.acquireSnapshot();
      usedStamp=lease.instanceId+':'+crypto.createHash('sha256').update(lease.key).digest('hex');
      if (onCredential) onCredential(usedStamp);
      if(pretenderIndexRuntime.workDataAuthStamp && usedStamp!==pretenderIndexRuntime.workDataAuthStamp) {try { await lease.release(); } catch { /* preserve changed authority */ } throw Object.assign(new Error('work_data_key.changed'),{code:'work_data_key.changed',apiCode:'work_data_key.changed',statusCode:503});}
      return lease;
    },unlock:()=>WorkDataStore.requireKeys().unlock(),instance:()=>WorkDataStore.requireKeys().instance()},
    enabled:async()=>{const enabled=(await readConfig()).workDataEncryptionV1===true;if(onMode)onMode(enabled);return enabled;},writeJson:atomicWriteJson,
    validateSealedText:text=>{const value=JSON.parse(text);if(!validatePretenderIndex(value))return false;if(onSealed)onSealed(usedStamp);return true;},
  });
}
async function pretenderCheckIndexAuth() {
  let enabled;
  try {enabled=(await readConfig()).workDataEncryptionV1===true;}
  catch {throw Object.assign(new Error('work_data_store.switch_unavailable'),{code:'work_data_store.switch_unavailable',apiCode:'work_data_store.switch_unavailable',statusCode:503});}
  if (!enabled && !pretenderIndexRuntime.workDataAuthRequired) { pretenderIndexRuntime.workDataAuthStamp = ''; return; }
  const lease=await WorkDataStore.acquireSnapshot();
  let failed = false;
  try {
    const stamp=lease.instanceId+':'+crypto.createHash('sha256').update(lease.key).digest('hex');
    if(pretenderIndexRuntime.workDataAuthStamp && pretenderIndexRuntime.workDataAuthStamp!==stamp) pretenderIndexRuntime.value=null;
    pretenderIndexRuntime.workDataAuthStamp=stamp;
  }
  catch (error) { failed = true; throw error; }
  finally {try { await lease.release(); } catch { if (!failed) throw Object.assign(new Error('work_data_store.snapshot_release'), {code:'work_data_store.snapshot_release',apiCode:'work_data_store.snapshot_release',statusCode:503}); }}
}

async function readPretenderIndexDisk() {
  try {
    const value = safeJsonParse(await pretenderIndexStore(stamp => { pretenderIndexRuntime.workDataAuthRequired = true; pretenderIndexRuntime.workDataAuthStamp = stamp; }).read(), null);
    return validatePretenderIndex(value) ? value : null;
  } catch (error) {
    if (!String(error?.code || '').startsWith('work_data')) return null;
    if (!await sealedFileOnly(error)) throw error;
    await fsp.unlink(pretenderIndexPath()).catch(() => {});   // 明文数据里的密文缓存读不开、写侧又不许盖掉密文:删掉重建(同 02 readSessionIndex)
    return null;
  }
}

function sameSourceMap(a, b) {
  const ak = Object.keys(a || {}).sort(), bk = Object.keys(b || {}).sort();
  return ak.length === bk.length && ak.every((key, i) => key === bk[i] && a[key] === b[key]);
}

// 性能批 P2:大小估算按切片缓存(增量刷新之间没变的切片对象原样复用),不再每次 finalize 都把整份索引 stringify 一遍。
function pretenderSliceBytes(row) {
  let bytes = pretenderIndexRuntime.sliceBytes.get(row);
  if (bytes === undefined) { bytes = Buffer.byteLength(JSON.stringify(row), 'utf8') + 1; pretenderIndexRuntime.sliceBytes.set(row, bytes); }
  return bytes;
}
// 性能批 P3:热路径排序按码位比(localeCompare 走 ICU 排序规则,慢一个数量级;id 与 ISO 时间戳要的就是码位序)。
function pretenderCompareCodeUnits(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }

function finalizePretenderIndex(sessions, sources, usageStamp, buildReason) {
  sessions.sort((a, b) => pretenderCompareCodeUnits(String(a.sessionId), String(b.sessionId)));
  const missionRows = sessions.filter(row => row.card);
  const missionsRevision = pretenderHash(missionRows.map(row => [row.missionId, row.cardRevision || row.missionRevision]));
  // 只进 ETag、不进分页游标:列表行上的费用来自切片用量,用量变了要换 ETag,但不该让翻到一半的分页 409(审查轮)。
  const missionsUsageRevision = pretenderHash(missionRows.map(row => row.missionRevision || ''));
  const interventionsRevision = pretenderHash(sessions.map(row => [row.sessionId, row.interventionRevision]));
  const revision = pretenderHash([missionsRevision, interventionsRevision]);
  const degradedSessions = sessions.filter(row => row.integrity && row.integrity.degraded).map(row => row.sessionId);
  const value = {
    schemaVersion: PRETENDER_INDEX_SCHEMA,
    revision,
    missionsRevision,
    missionsUsageRevision,
    interventionsRevision,
    builtAt: nowIso(),
    buildReason,
    sources,
    usageStamp,
    sessions,
    degraded: { active: degradedSessions.length > 0, sessions: degradedSessions },
  };
  let sliceBytes = 0;
  for (const row of sessions) sliceBytes += pretenderSliceBytes(row);
  value.estimatedBytes = sliceBytes + Buffer.byteLength(JSON.stringify({ ...value, sessions: [] }), 'utf8');
  return value;
}

// 所有写盘串在一条链上(审查轮:冷重建的立即写与延迟写交错时,旧的那份可能最后落地)。
function writePretenderIndexFile(value) {
  const run = pretenderIndexRuntime.writeChain.then(() => writePretenderIndexFileNow(value));
  pretenderIndexRuntime.writeChain = run.catch(() => false);
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.track) WorkDataMaintenanceHooks.track(run, 'pretender-index');
  return run;
}
async function writePretenderIndexFileNow(value) {
  const file = pretenderIndexPath();
  // writers:改名落盘到记下新 diskStamp 之间,盘上那份与 diskStamp 对不上是我们自己造成的,别当成「用户动了缓存」。
  pretenderIndexRuntime.writers += 1;
  let sealedWrite = false, authStamp = '';
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    // 性能批 P2:紧凑 JSON(索引是可删缓存、没人读它;atomicWriteJson 缺省的两格缩进让 7 MB 的索引多出四成字节与序列化时间)
    await pretenderIndexStore(null, enabled => { sealedWrite = enabled; }, stamp => { authStamp = stamp; }).write(JSON.stringify(value));
    pretenderIndexRuntime.workDataAuthRequired = sealedWrite;
    pretenderIndexRuntime.workDataAuthStamp = sealedWrite ? authStamp : '';
    pretenderIndexRuntime.counters.persists += 1;
    pretenderIndexRuntime.writeFailed = false;
    pretenderIndexRuntime.diskStamp = await pretenderFileStamp(file);
    return true;
  } catch {
    pretenderIndexRuntime.writeFailed = true;
    // A custom cleanup may fail after publication. Drop the warm projection on
    // any failed sealed write: the next request must inspect/authenticate disk.
    if (sealedWrite) { pretenderIndexRuntime.value = null; pretenderIndexRuntime.workDataAuthStamp = ''; }
    // Cache write failure never compromises authority or blocks reads. Keep the current in-memory projection.
    pretenderIndexRuntime.diskStamp = await pretenderFileStamp(file);
    return false;
  } finally { pretenderIndexRuntime.writers -= 1; }
}
// 冷重建(索引缺失/损坏/显式重建)立即落盘 —— 「坏索引读一次就原子重建回盘上」是既有承诺。
async function persistPretenderIndex(value) {
  pretenderIndexRuntime.persisted = await writePretenderIndexFile(value);
}
// 增量刷新(脏页、目录变化、用量变化)的落盘合并成一次延迟写,不放在请求路径上。进程退出时没写的那一份丢了也无妨:
// 索引是纯派生物,下次启动按源指纹只刷变了的那几片。
function schedulePretenderPersist() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
  if (pretenderIndexRuntime.persistTimer) return;
  pretenderIndexRuntime.persistTimer = setTimeout(() => {
    pretenderIndexRuntime.persistTimer = null;
    void (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.fresh ? WorkDataMaintenanceHooks.fresh('projection-persist', () => flushPretenderPersist()) : flushPretenderPersist()).catch(() => {});
  }, PRETENDER_PERSIST_DEBOUNCE_MS);
  if (pretenderIndexRuntime.persistTimer.unref) pretenderIndexRuntime.persistTimer.unref();
}
async function flushPretenderPersist() {
  while (pretenderIndexRuntime.building) await pretenderIndexRuntime.building.catch(() => {});
  const value = pretenderIndexRuntime.value;
  if (!value || pretenderIndexRuntime.persisted) return;
  // 数据目录已经被删了(清数据、测试收尾)就别再把它建回来(审查轮)
  if (!fs.existsSync(paths.sessions)) return;
  const ok = await writePretenderIndexFile(value);
  if (pretenderIndexRuntime.value === value) pretenderIndexRuntime.persisted = ok;
  else schedulePretenderPersist();   // 写的期间又刷新过:下一拍再写最新那一份
}
// 后台低频全量校验:到点先在链外扫好,再走一次 getPretenderProjectionIndex 做比对。
// 全量扫描(逐条 stat)在建索引链之外先做 —— 扫描期间来的请求不必排在它后面(审查轮);建索引时只拿结果做比对。
async function pretenderRunVerify() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('projection-verify')) return WorkDataMaintenanceHooks.run('projection-verify', () => pretenderRunVerify(...arguments));
  pretenderIndexRuntime.lastVerifyAt = Date.now();
  if (!fs.existsSync(paths.sessions)) return null;
  const dirStamp = await pretenderSessionsDirStamp();
  const sources = await scanPretenderSessionSources();
  pretenderIndexRuntime.verifyScan = { sources, dirStamp };
  return getPretenderProjectionIndexShared();   // 自己这次构建不再武装下一轮:没人读时后台校验就停下,不空转
}
function pretenderScheduleVerify() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.accepting && !WorkDataMaintenanceHooks.accepting()) return;
  if (pretenderIndexRuntime.verifyTimer || pretenderIndexRuntime.verifyScan) return;
  const wait = Math.max(0, pretenderIndexRuntime.lastVerifyAt + PRETENDER_VERIFY_MS - Date.now());
  pretenderIndexRuntime.verifyTimer = setTimeout(() => {
    pretenderIndexRuntime.verifyTimer = null;
    void (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.fresh ? WorkDataMaintenanceHooks.fresh('projection-verify', () => pretenderRunVerify()) : pretenderRunVerify()).catch(() => {});
  }, wait);
  if (pretenderIndexRuntime.verifyTimer.unref) pretenderIndexRuntime.verifyTimer.unref();
}

async function rebuildPretenderIndexFull(reason, knownSources) {
  const sources = knownSources || await scanPretenderSessionSources();
  const usageMap = await buildMissionUsageMap();
  const recentIds = await pretenderRecentSessionIds();   // 121-K3:整份算一次,每条会话只做一次 Set 查询
  let ids = Object.keys(sources).sort(), cursor = 0;
  const sessions = [];
  const workers = Array.from({ length: Math.min(12, Math.max(1, ids.length)) }, async () => {
    while (cursor < ids.length) {
      const sid = ids[cursor++];
      const slice = await buildPretenderSessionSlice(sid, sources[sid], usageMap.get(sid), recentIds);
      if (slice) { sources[sid] = slice.sourceStamp; sessions.push(slice); } else delete sources[sid];   // 不留它的指纹,下一轮会再读一次
    }
  });
  await Promise.all(workers);
  return finalizePretenderIndex(sessions, sources, await pretenderUsageSourceStamp(), reason);
}

async function refreshPretenderIndexSlices(base, dirtyIds, usageIds, reason) {
  const sources = { ...(base.sources || {}) };
  const rows = new Map(base.sessions.map(row => [row.sessionId, row]));
  const usageMap = usageIds.size ? await buildMissionUsageMap(usageIds) : null;
  // 先给这几条会话算源指纹(顺手更新 headMtimes),再排「最近 N 条」窗口 —— 121-K3:一条刚被写过的会话恰恰最可能
  // 【刚刚】挤进最近 N 条,拿旧窗口判它等于让新会话晚一整轮才上索引。
  // 性能批 P2:与全量重建同样按 12 路并发池跑(修前逐条串行 —— 启动后外部一次物化几百条会话时,这里一条一条等 IO)。
  // 每条会话只动自己那一格,行序由 finalize 统一排序,并发不改变结果。
  const ids = [...dirtyIds];
  const pool = async work => {
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(12, Math.max(1, ids.length)) }, async () => {
      while (cursor < ids.length) await work(ids[cursor++]);
    }));
  };
  const stamps = new Map();
  await pool(async sid => { stamps.set(sid, await pretenderSessionSourceStamp(sid)); });
  const recentIds = await pretenderRecentSessionIds();
  // 前面的删掉了,后面的补进窗口:它们自己没变过,也要造卡片。修前「清理历史」之后左栏是空的。
  for (const row of rows.values()) if (!row.card && recentIds.has(row.sessionId) && !stamps.has(row.sessionId)) { ids.push(row.sessionId); stamps.set(row.sessionId, await pretenderSessionSourceStamp(row.sessionId)); }
  await pool(async sid => {
    const stamp = stamps.get(sid);
    if (!fs.existsSync(sessionPath(sid)) && !fs.existsSync(interventionFilePath(sid))) { delete sources[sid]; rows.delete(sid); return; }
    sources[sid] = stamp;
    const previous = rows.get(sid);
    const usage = usageIds.has(sid) ? usageMap.get(sid) : (previous && previous.usage);
    const slice = await buildPretenderSessionSlice(sid, stamp, usage, recentIds);
    if (slice) { sources[sid] = slice.sourceStamp; rows.set(sid, slice); } else { delete sources[sid]; if (slice === null) rows.delete(sid); }
  });
  const usageStamp = usageIds.size ? await pretenderUsageSourceStamp() : base.usageStamp;
  return finalizePretenderIndex([...rows.values()], sources, usageStamp, reason);
}

// 性能批 P2:账本变了(上次落盘之后又跑过回合)只重算每片的用量事实,不再把每条会话从盘上整份重建 ——
// 修前这是启动时最常见的一种「全量重建」(退出前最后几轮的用量还没随索引落盘)。
// 与 buildPretenderSessionSlice 里同一套算法:missionRevision = hash({cardRevision, usage}),revision = hash([missionRevision, interventionRevision])。
// sessionIds(可选):只对这几条会话重算(用量账变更日志说只有它们变了)。一片都没变就原样返回 base。
async function refreshPretenderUsageFacts(base, reason, sessionIds = null) {
  const usageMap = await buildMissionUsageMap(sessionIds);
  let changed = false;
  const sessions = base.sessions.map(row => {
    if (sessionIds && !sessionIds.has(row.sessionId)) return row;
    const usage = usageMap.get(row.sessionId) || emptyMissionUsage();
    if (JSON.stringify(usage) === JSON.stringify(row.usage)) return row;
    changed = true;
    const missionRevision = pretenderHash({ cardRevision: row.cardRevision, usage });
    return { ...row, usage, missionRevision, revision: pretenderHash([missionRevision, row.interventionRevision]) };
  });
  const usageStamp = await pretenderUsageSourceStamp();
  if (!changed && usageStamp === base.usageStamp) return base;
  return finalizePretenderIndex(sessions, { ...(base.sources || {}) }, usageStamp, reason);
}

function pretenderChangedSourceIds(before, after) {
  const ids = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return new Set([...ids].filter(id => (before || {})[id] !== (after || {})[id]));
}

async function buildOrLoadPretenderIndex() {
  await pretenderCheckIndexAuth();
  await pretenderCheckRunSourceAuth();
  const indexFile = pretenderIndexPath();
  const currentDiskStamp = await pretenderFileStamp(indexFile);
  // User deleted/replaced/corrupted the cache while the process was live: discard memory and prove rebuild.
  // 性能批 P2:判据是「盘上那份不再是我们最后一次写 / 读到的那份」(diskStamp),不再要求 persisted —— 增量刷新改成
  // 延迟落盘之后,等写的那一秒里用户删了缓存,照样丢内存、从权威源重建(修前每次刷新都立即落盘,persisted 恒真)。
  if (pretenderIndexRuntime.value && pretenderIndexRuntime.writers === 0 && pretenderIndexRuntime.diskStamp
    && currentDiskStamp !== pretenderIndexRuntime.diskStamp) {
    pretenderIndexRuntime.value = null;
  }

  // ── 121-K3(§13.3):目录级自愈 ───────────────────────────────────────────────────────
  // 下面那句 `if (!value)` 是热路径的命根子(不能每次读都全量扫目录),但它同时也是 §13.3 那条
  // 竞态的病根:索引进了内存之后,外部写进 sessions 目录的会话【永远】不被发现。
  // 这里用一次 stat 把两件事都照顾到:目录指纹没变且已经沉降 -> 什么都不做(热路径逐字不变);
  // 指纹变了、或者变得太新(还在一边写一边读的窗口里)-> 看一眼目录,真有差异才按差异刷【那几片】。
  // 性能批 P2:「看一眼」从「每条会话 2 次 stat + 1 次 readdir」降成【一次 readdir 比对名单】—— 目录 mtime 在
  // 本进程每次原子落盘会话头时都会变,修前每次落盘后的下一次读都付一整遍全量扫描(2000 条会话约 300 ms)。
  // 新出现 / 消失的会话、已有会话新长出(或没了)journal,照旧在这一次读里就刷好(K3 的保证不变,比的是每条会话的
  // 文件组成);只有「外部原地替换 / 改写已有文件」这一种(名单与组成都不变),由后台全量校验兜住 —— 目录变过之后
  // 最多 PRETENDER_VERIFY_MS 看见。本进程自己的写口本来就打脏页,MCP 子进程写会话回环到主进程,都不靠这一步。
  // 例外(全量回归复现过,steward-thread-order ③):目录指纹变了、这期间本进程却一次脏页都没打 —— 变化只可能是外部的,
  // 名单比对看不见原地替换,就当次做一遍全量比对(与修前同价,只落在「纯外部改动」这一种上;本进程落盘后的读仍只比名单)。
  const dirStamp = await pretenderSessionsDirStamp();
  const verifyScan = pretenderIndexRuntime.verifyScan;
  pretenderIndexRuntime.verifyScan = null;
  if (pretenderIndexRuntime.value && verifyScan) {
    const base = pretenderIndexRuntime.value;
    pretenderNoteSourcesScan(verifyScan.dirStamp);
    if (!sameSourceMap(base.sources, verifyScan.sources)) {
      pretenderIndexRuntime.value = await refreshPretenderIndexSlices(base, pretenderChangedSourceIds(base.sources, verifyScan.sources), new Set(), 'sources_verify');
      pretenderIndexRuntime.persisted = false;
    }
  } else if (pretenderIndexRuntime.value && pretenderIndexRuntime.sourcesDirStamp !== dirStamp
    && pretenderOwnWriteSeq() === pretenderIndexRuntime.ownMarksAtScan) {
    const base = pretenderIndexRuntime.value;
    const sources = await scanPretenderSessionSources();
    pretenderNoteSourcesScan(dirStamp);
    pretenderIndexRuntime.lastVerifyAt = Date.now();
    if (!sameSourceMap(base.sources, sources)) {
      pretenderIndexRuntime.value = await refreshPretenderIndexSlices(base, pretenderChangedSourceIds(base.sources, sources), new Set(), 'sources_dir_changed');
      pretenderIndexRuntime.persisted = false;
    }
  } else if (pretenderIndexRuntime.value && !pretenderSourcesTrusted(dirStamp)) {
    const base = pretenderIndexRuntime.value;
    pretenderIndexRuntime.counters.nameDiffScans += 1;
    const masks = await pretenderListSourceIds();
    pretenderNoteSourcesScan(dirStamp);
    const known = pretenderIndexRuntime.knownMasks;
    const changed = new Set();
    for (const [id, mask] of masks) if (known.get(id) !== mask) changed.add(id);
    for (const id of known.keys()) if (!masks.has(id)) changed.add(id);
    // 索引里有、名单基准里没有的(不该发生,防御):也按名单对一遍
    for (const id of Object.keys(base.sources || {})) if (!masks.has(id)) changed.add(id);
    pretenderIndexRuntime.knownMasks = masks;
    if (changed.size) {
      pretenderIndexRuntime.value = await refreshPretenderIndexSlices(base, changed, new Set(), 'sources_dir_changed');
      pretenderIndexRuntime.persisted = false;   // 变过就得重新落盘(下面统一那一处写)
    }
  }

  let value = pretenderIndexRuntime.value;
  let cold = false;
  if (!value) {
    const disk = await readPretenderIndexDisk();
    const sources = await scanPretenderSessionSources();
    pretenderNoteSourcesScan(dirStamp);
    pretenderIndexRuntime.lastVerifyAt = Date.now();
    // 用量基准:先取变更序号、再算源指纹 —— 两者之间追加进来的行会让指纹对不上,走整份对账,不会漏。
    const usageBaseline = await usageLedgerChangesSince(Number.MAX_SAFE_INTEGER);
    pretenderIndexRuntime.usageSeq = usageBaseline.seq;
    const usageStamp = await pretenderUsageSourceStamp();
    if (!disk) {
      // 121-K0b(病根在此):原来的空目录守卫只长在 warmPretenderProjectionIndex 里,只护 boot 那一次
      // 预热。13i 的收件箱 tick 与其他任何调用方一样直接走 getPretenderProjectionIndex -> 这里,不经过
      // warm。当索引文件从未建过(currentDiskStamp === '-',即真·首次)且 sessions 目录此刻确实一份
      // sess_* 都没有(scanPretenderSessionSources 的 sources 为空)时,不能走下面的 rebuildPretenderIndexFull:
      // 那会把一份空索引落盘(persistPretenderIndex)并存进 pretenderIndexRuntime.value——下一次
      // 调用会发现 diskStamp 没变就直接信任这份【已缓存为已建】的空索引,永远不再重新发现
      // (`if (!value)` 短路)。管家默认开着(121-K0)之后,服务起来的第一拍收件箱 tick 就会撞上这个
      // 窗口——外部导入/多进程写入/本仓大量夹具都在 boot 之后才把会话物化到盘上。
      // 修法:直接 return 一份不落盘、不缓存为已建的空索引,下一次调用(不论隔多久)重新 scanPretenderSessionSources
      // 发现磁盘上的真会话。disk 索引已存在时(currentDiskStamp !== '-',对应下面 corrupt_index 分支)不受影响——
      // 那是「索引文件在但读不出来」,与「索引从未建过」是两回事,仍应立即重建并落盘。
      if (currentDiskStamp === '-' && Object.keys(sources).length === 0) {
        return finalizePretenderIndex([], sources, usageStamp, 'empty_sessions_dir');
      }
      value = await rebuildPretenderIndexFull(currentDiskStamp === '-' ? 'missing_index' : 'corrupt_index', sources);
      cold = true;
    } else {
      value = disk;
      if (!sameSourceMap(disk.sources, sources)) value = await refreshPretenderIndexSlices(disk, pretenderChangedSourceIds(disk.sources, sources), new Set(), 'source_changed');
      if (value.usageStamp !== usageStamp) value = await refreshPretenderUsageFacts(value, 'usage_source_changed');
      if (value === disk) {
        pretenderIndexRuntime.diskStamp = currentDiskStamp;
        pretenderIndexRuntime.persisted = true;
      }
    }
  }

  // 用量账变了哪些会话(00-boot 的变更日志,本进程追加与外部写进来的一视同仁):只重算那几片的用量事实。
  // 修前索引一旦进了内存,外部写账【永远】看不见(只在启动读盘那一次比 usageStamp)。冷重建刚从整份账算过,跳过。
  if (value && !cold) {
    const change = await usageLedgerChangesSince(pretenderIndexRuntime.usageSeq);
    if (change.all) value = await refreshPretenderUsageFacts(value, 'usage_source_changed');
    else if (change.sessionIds.size) value = await refreshPretenderUsageFacts(value, 'usage_source_changed', change.sessionIds);
    pretenderIndexRuntime.usageSeq = change.seq;
  }

  const recentLimit = await pretenderRecentLimit(), forceFull = pretenderIndexRuntime.fullDirty || (pretenderIndexRuntime.recentLimit ?? recentLimit) !== recentLimit;   // 设置里那个数改过:整份重来
  pretenderIndexRuntime.fullDirty = false; pretenderIndexRuntime.recentLimit = recentLimit;
  const dirtyIds = new Set(pretenderIndexRuntime.dirtySessions);
  const usageIds = new Set(pretenderIndexRuntime.usageDirty);
  pretenderIndexRuntime.dirtySessions.clear();
  pretenderIndexRuntime.usageDirty.clear();
  if (forceFull) {
    pretenderIndexRuntime.usageSeq = (await usageLedgerChangesSince(Number.MAX_SAFE_INTEGER)).seq;   // 基准先取,再整份算
    value = await rebuildPretenderIndexFull('explicit_rebuild');
    cold = true;
  }
  else if (dirtyIds.size) value = await refreshPretenderIndexSlices(value, dirtyIds, usageIds, usageIds.size ? 'usage_dirty' : 'source_dirty');

  if (value !== pretenderIndexRuntime.value || !pretenderIndexRuntime.persisted) {
    if (cold) await persistPretenderIndex(value);
    else { pretenderIndexRuntime.persisted = false; schedulePretenderPersist(); }
  }
  pretenderIndexRuntime.value = value;
  return value;
}

// 测试直调(unit/pretender-index-incremental):计数、立即走一次后台校验、立即落盘。不改任何行为。
const pretenderIndexTestHooks = {
  stats: () => ({ ...pretenderIndexRuntime.counters, persisted: pretenderIndexRuntime.persisted, verifyArmed: Boolean(pretenderIndexRuntime.verifyTimer) }),
  verifyNow: () => pretenderRunVerify(),
  flushPersist: () => flushPretenderPersist(),
};

// 审查轮:后台校验由【每一次真实读取】武装(PRETENDER_VERIFY_MS 一轮),不再只在「目录变过」之后武装一次 ——
// 修前原地改写已有文件(目录 mtime 不动)永远不会被看见,校验跑过一次之后也不再重来。
// 校验自己触发的那次构建走 getPretenderProjectionIndexShared,不武装:页面关了、没人读,后台就不再扫。
async function getPretenderProjectionIndex() {
  const index = await getPretenderProjectionIndexShared();
  if (pretenderIndexRuntime.value) pretenderScheduleVerify();
  return index;
}
async function getPretenderProjectionIndexShared() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('projection')) return WorkDataMaintenanceHooks.run('projection', () => getPretenderProjectionIndexShared(...arguments));
  if (pretenderIndexRuntime.building) return pretenderIndexRuntime.building;
  const current = buildOrLoadPretenderIndex();
  pretenderIndexRuntime.building = current;
  try { return await current; }
  catch (error) {
    if (String(error && error.code || '').startsWith('work_data')) pretenderIndexRuntime.value = null;
    throw error;
  }
  finally { if (pretenderIndexRuntime.building === current) pretenderIndexRuntime.building = null; }
}

// Wave 80: warm an existing projection as soon as the local service is listening. The empty-directory
// guard here just skips the boot-time warm call entirely when there is nothing to warm yet (cheap early
// return, no index built, no disk touched) — it does not need to protect every caller against trusting an
// empty index. 121-K0b moved that protection to the root (buildOrLoadPretenderIndex above): every caller of
// getPretenderProjectionIndex, not only this boot-time warmer, now gets an unpersisted/uncached empty
// projection when sessions haven't materialized yet, so this function's own check is now redundant-but-
// harmless (kept for its boot-time short-circuit, not for correctness).
async function warmPretenderProjectionIndex() {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('projection-warm')) return WorkDataMaintenanceHooks.run('projection-warm', () => warmPretenderProjectionIndex(...arguments));
  let files = [];
  try { files = await fsp.readdir(paths.sessions); } catch { return null; }
  if (!files.some(file => /^sess_[A-Za-z0-9_-]+(?:\.json|\.interventions\.ndjson)$/.test(file))) return null;
  return getPretenderProjectionIndex();
}

function encodePretenderCursor(kind, revision, offset, limit) {
  return Buffer.from(JSON.stringify({ v: 1, k: kind, r: revision, o: offset, l: limit }), 'utf8').toString('base64url');
}

function decodePretenderCursor(raw) {
  try {
    const value = JSON.parse(Buffer.from(String(raw || ''), 'base64url').toString('utf8'));
    if (!value || value.v !== 1 || typeof value.k !== 'string' || typeof value.r !== 'string' || !Number.isInteger(value.o) || value.o < 0) return null;
    return value;
  } catch { return null; }
}

function paginatePretenderProjection(req, kind, revision, items) {
  const query = new URL(req.url, 'http://127.0.0.1').searchParams;
  const requestedLimit = Number(query.get('limit'));
  let limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.floor(requestedLimit) : PRETENDER_PAGE_DEFAULT;
  limit = Math.max(1, Math.min(PRETENDER_PAGE_MAX, limit));
  let offset = 0;
  const rawCursor = query.get('cursor');
  if (rawCursor) {
    const cursor = decodePretenderCursor(rawCursor);
    if (!cursor || cursor.k !== kind) return { response: apiFailure('projection.invalid_cursor', { kind }, 'invalid pagination cursor', 400) };
    if (cursor.r !== revision) {
      return { response: apiFailure('projection.snapshot_changed', { cursorRevision: cursor.r, projectionRevision: revision, restartCursor: null }, 'projection changed; restart pagination', 409) };
    }
    offset = cursor.o;
    if (!query.has('limit') && Number.isInteger(cursor.l)) limit = Math.max(1, Math.min(PRETENDER_PAGE_MAX, cursor.l));
  }
  const pageItems = items.slice(offset, offset + limit);
  const nextOffset = offset + pageItems.length;
  const nextCursor = nextOffset < items.length ? encodePretenderCursor(kind, revision, nextOffset, limit) : null;
  return {
    items: pageItems,
    page: { limit, offset, count: pageItems.length, total: items.length, nextCursor, projectionRevision: revision },
  };
}

function pretenderEtag(kind, revision, page) {
  const suffix = page ? `-${page.offset}-${page.limit}` : '';
  return `W/\"${kind}-${revision}${suffix}\"`;
}

// ETag includes volatile overlay state, while pagination cursors deliberately carry only the persistent
// projection revision. A run/turn heartbeat therefore refreshes conditional reads without invalidating pages.
function pretenderLiveOverlayRevision(sessionId = '') {
  const sid = String(sessionId || '');
  const rows = [];
  const sessionIds = sid ? [sid] : (pretenderIndexRuntime.value && Array.isArray(pretenderIndexRuntime.value.sessions) ? pretenderIndexRuntime.value.sessions : []).map(row => row.sessionId);
  for (const id of sessionIds) rows.push(['execution', id, sessionExecutionSnapshot(id), stewardThreadTurnQueued(id)]);
  // 121-K3:活回合这一行带上 liveTail 摘要的三个值。修前它只有 ['turn', id] —— 一个回合从起跑到
  // 收工整段时间里 ETag 一动不动,而卡片上的「正在调什么」每几百毫秒就变一次,兜底轮询于是永远
  // 拿 304、永远画着第一帧。overlayMissionCard 往卡片里放了什么,这里就得跟着算什么。
  for (const [id, reg] of activeChildren) {
    if (sid && id !== sid) continue;
    const tail = (reg && reg.liveTail && typeof reg.liveTail === 'object') ? reg.liveTail : null;
    rows.push(['turn', id, tail ? String(tail.tool || '') : '', tail ? String(tail.updatedAt || '') : '',
      tail ? Math.max(0, Number(tail.iterations) || 0) : 0]);
  }
  // 同理:在场(§4.3 的 seatedBy)也进卡片,也就必须进这份 revision —— 用户从 X 换坐到 Y,
  // 两行卡片的 seatedBy 都变了,ETag 不动的话左栏要等到下一次会话头写盘才更新。
  try {
    const presence = typeof EventStreamHooks.presenceSnapshot === 'function' ? EventStreamHooks.presenceSnapshot() : [];
    for (const row of (Array.isArray(presence) ? presence : [])) {
      const seated = String((row && row.sessionId) || '');
      if (!seated || (row && row.lens) !== 'classic') continue;
      if (sid && seated !== sid) continue;
      rows.push(['seat', seated]);
    }
  } catch { /* 在场读不到就当没人坐着 —— 与 overlayMissionCard 同一条 fail-open */ }
  for (const runtime of activeAgentRuns.values()) {
    const run = runtime && runtime.run;
    if (!run || (sid && run.sessionId !== sid)) continue;
    rows.push(['run', run.sessionId, run.id, run.status, Number(run.eventSeq) || 0, run.updatedAt || '', Boolean(runtime.paused), agentRunHealth(run, true)]);
  }
  rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return pretenderHash(rows);
}

function pretenderNotModified(req, etag) {
  return String(req.headers['if-none-match'] || '').split(',').map(v => v.trim()).includes(etag);
}

function pretenderIndexMeta(index) {
  return {
    projectionRevision: index.revision,
    builtAt: index.builtAt,
    estimatedBytes: index.estimatedBytes,
    persisted: pretenderIndexRuntime.persisted,
    degraded: index.degraded,
  };
}

// overlayAt:批量调用方(GET /api/missions、聚合装配)传入同一个「叠加时刻」,省掉逐行 nowIso();不传则各取各的(其余调用方不变)。
function overlayMissionCard(slice, overlayAt) {
  const card = slice && slice.card;
  if (!card) return null;
  const liveRuns = [];
  for (const runtime of activeAgentRuns.values()) if (runtime && runtime.run && runtime.run.sessionId === slice.sessionId) liveRuns.push(runtime.run);
  liveRuns.sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')));
  // A more recent paused team must not hide an older team still doing work.
  const eligible = run => card.status === 'none' || run.kind !== 'thread_relay';
  const latestLive = liveRuns.findLast(run => eligible(run) && !activeAgentRuns.get(run.id)?.paused)
    || liveRuns.findLast(eligible);
  const activeTurn = activeChildren.has(slice.sessionId);
  // hunt3:回合排在 13n 仲裁器里(还没进 activeChildren)—— 五态 queued 证据键,与 activeTurn 同一条「只活在叠加层」纪律。
  const queued = stewardThreadTurnQueued(slice.sessionId);
  // 117l D4(§11.9):「它在问你」只活在叠加层 —— 待决的死活与活回合都是此刻的事实,写进持久卡片
  // 就会在下一次重建前一直说谎(与 activeTurn / lastRun 同一条纪律)。判据单点同样是 06i 的 stewardAsksYou。
  // 117m-A2:判据单点从 stewardAsksYou 换成 stewardAsksYouForThread —— 后者认【四类待决】
  // (question > permission > plan > pool),而这里修前只挑 question,于是挂着 permission 的线程
  // 在看板行永远拿不到 asksYou(用户第六轮走查⑥:标着「需要你」的行上一枚 pill 都没有)。
  // 抽取待决行的那一段一并搬进 06i:两个调用面(13g 与本处)现在喂的是同一个入参形状。
  const pending = (Array.isArray(slice.interventions) ? slice.interventions : [])
    .filter(iv => iv && iv.status === 'pending');
  const asksYou = stewardAsksYouForThread({
    pending,
    activeTurn,
    lastAssistantText: String(card.lastSay || ''),
  });
  // 121-K3(§4.2「行加 liveTail 摘要」/ §5「左栏在跑组每行的第二行」):正在调什么工具、第几次、
  // 什么时候有的输出。**摘要不带正文** —— `text`/`full` 一个字都不进来(§6.1 的红线:观察面不承载
  // 工具输出正文;要正文的面走 GET /api/sessions/:id 的 liveTail,那里有自己的预算与门)。
  // 没有活回合就是 null,不编一个空壳出来让消费者分不清「没在跑」与「在跑但还没输出」。
  const liveReg = activeTurn ? activeChildren.get(slice.sessionId) : null;
  const liveTailReg = (liveReg && liveReg.liveTail && typeof liveReg.liveTail === 'object') ? liveReg.liveTail : null;
  const liveTail = liveTailReg ? {
    tool: String(liveTailReg.tool || ''),
    updatedAt: String(liveTailReg.updatedAt || ''),
    iterations: Math.max(0, Number(liveTailReg.iterations) || 0),
  } : null;
  // 121-K3(§4.3/§4.5):用户此刻是不是就坐在这条线程前面。事实源是 13r 的在场快照(SSE 连接自报的
  // lens/sessionId),经 00-boot 的延迟绑定命名空间取 —— 13e 拼在 13r 之前,直引 13r 的符号是前向边。
  // 钩子没填充(13r 还没加载 / 事件流关着)或抛错,一律当「没人坐着」:在场信号缺席时管家照旧行事,
  // 这是 fail-open,因为它管的是【打扰纪律】不是权限。
  let seatedBy = null;
  try {
    const presence = typeof EventStreamHooks.presenceSnapshot === 'function' ? EventStreamHooks.presenceSnapshot() : [];
    if (Array.isArray(presence) && presence.some(row => row && row.lens === 'classic' && String(row.sessionId || '') === slice.sessionId)) {
      seatedBy = 'user';
    }
  } catch { seatedBy = null; }
  return {
    ...card,
    // 121-K3:两个持久字段随卡片一起下发(切片上有,卡片上没有 —— 消费者读的是卡片)。
    origin: String(slice.origin || 'user'),
    watched: slice.watched === true,
    liveTail,
    seatedBy,
    activeTurn,
    execution: sessionExecutionSnapshot(slice.sessionId),
    queued,
    asksYou,
    runCount: Math.max(Number(card.runCount) || 0, liveRuns.length),
    lastRun: latestLive ? missionRunDigest(latestLive, true) : card.lastRun,
    healthRuns: [...new Map([
      ...(Array.isArray(card.healthRuns) ? card.healthRuns : []).map(run => [run.id, run]),
      ...liveRuns.map(run => [run.id, missionRunDigest(run, true)]),
    ]).values()],
    freshness: {
      persistentRevision: slice.cardRevision || slice.missionRevision,
      indexedAt: slice.indexedAt,
      liveOverlay: activeTurn || queued || liveRuns.length > 0,
      overlayAt: overlayAt || nowIso(),
    },
  };
}
