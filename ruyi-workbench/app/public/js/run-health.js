'use strict';

// Presentation facts only: neither read failures nor run faults change business state.
export function runFaults(run, nodeStatus = node => node.status) {
  if (!run) return [];
  if (validProjectedRunHealth(run.health)) {
    const health = run.health;
    const faults = [];
    if (health.persistenceDegraded) faults.push({ kind: 'persistence' });
    if (health.idleAborted) faults.push({ kind: 'idle', nodeId: health.idleNodeId || undefined });
    if (run.live === true && health.resourceBlockedCount > 0) faults.push({ kind: 'resource', count: health.resourceBlockedCount, nodeId: health.resourceBlockedNodeId || undefined });
    return faults;
  }
  const nodes = Array.isArray(run.nodes) ? run.nodes : [];
  const faults = [];
  if (run.persistenceDegraded === true) faults.push({ kind: 'persistence' });
  const idle = nodes.find(node => node && node.idleAborted === true);
  if (run.idleAborted === true || idle) faults.push({ kind: 'idle', nodeId: idle?.id });
  const blocked = run.live === true ? nodes.filter(node => node && nodeStatus(node) === 'waiting_resource' && Array.isArray(node.resourceBlockers) && node.resourceBlockers.length) : [];
  if (blocked.length) faults.push({ kind: 'resource', count: blocked.length, nodeId: blocked[0].id });
  return faults;
}

// 助手在哪个文件夹里做的、改动进没进项目、为什么、还能做什么。只有事实，不碰状态；词条键与参数交给调用方渲染。
const FOLDER_WHY = { no_git: 'noGit', git_old: 'noGit', no_repository: 'noRepository', no_commit: 'noRepository', mid_merge: 'gitBusy', sparse: 'gitFeature', submodules: 'gitFeature', filters: 'gitFeature', links: 'gitFeature',
  too_many_files: 'tooLarge', too_large: 'tooLarge', large_ignored: 'tooLarge', python_env: 'tiedToPlace', build_tree: 'tiedToPlace', outside: 'tiedToPlace', long_paths: 'tiedToPlace', editor_project: 'editor', disk: 'disk', too_many_folders: 'disk',
  loop: 'task', declared: 'task', needs_project: 'task', shell: 'task', shared_program: 'task', privacy: 'privacy' };
const FILE_WHY = { links: 'link', nested_repo: 'newRepository', folder_there: 'folder', two_versions: 'twoVersions', submodules: 'repository', large_ignored: 'large', python_env: 'tied', build_tree: 'tied' };
const FOLDER_KEPT = ['partial', 'conflict', 'blocked', 'stopped', 'failed', 'error', 'ready'];
// 只有用户看着名单点了头才合的几类。
const FILE_ASKS = ['user_work', 'database', 'no_undo'];
const AGAIN = ['exists', 'folder_there', 'together', 'both_changed', 'in_use', 'read_only', 'half_written', 'write_failed', 'busy', 'changing', ...FILE_ASKS];
const someFiles = list => list.slice(0, 5).join('、') + (list.length > 5 ? ' …' : '');
const localDay = value => { const day = new Date(value); return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map(part => String(part).padStart(2, '0')).join('-'); };
export function helperFolder(node, live = false) {
  const iso = node?.isolation, row = (key, params) => ({ key: 'workflow.isolation.' + key, params });
  if (iso?.mode !== 'worktree') return node?.sharedReason ? { state: 'shared', why: 'workflow.isolation.why.' + (FOLDER_WHY[node.sharedReason] || 'other'), lines: [], files: [], actions: [] } : null;
  const settled = !['queued', 'running', 'waiting_resource', 'paused'].includes(node.status), old = iso.v !== 2;
  // 运行中断时记录停在半路：文件夹还在，改动没合。
  const state = settled && ['running', 'merging', 'resolving'].includes(iso.status) ? 'stopped' : String(iso.status || 'running');
  const summary = Array.isArray(iso.changeSummary) ? iso.changeSummary : [], merged = iso.mergedCount || 0, inProject = ['merged', 'partial'].includes(state);
  const said = state === 'running' && !iso.auto ? 'runningAsk' : state === 'stopped' && iso.changed === undefined ? 'interrupted' : state === 'blocked' && !iso.blocked?.path ? 'blockedNow'
    : state === 'conflict' && iso.conflicts?.some(file => iso.marked?.includes(file)) ? 'conflictMarked' : state === 'error' && ['redirected', 'unreachable'].includes(iso.gitState) ? iso.gitState : state;
  const lines = [row(said, { count: inProject ? merged : iso.changed ?? summary.length, error: iso.error || '' })];
  if (merged && !inProject) lines.push(row('mergedBefore', { count: merged }));
  if (iso.mergedOver && inProject) lines.push(row('mergedOver'));
  if (settled) {
    // 「可以撤销」只对真留了底的说。
    const lost = iso.noUndo || [], over = (iso.overWork || []).filter(file => !lost.includes(file)), unsure = !!iso.checkpointWarn && !lost.length;
    if (over.length) lines.push(row(unsure ? 'overWorkOnly' : 'overWork', { count: over.length, files: someFiles(over) }));
    if (lost.length) lines.push(row('noUndo', { count: lost.length, files: someFiles(lost) }));
    if (unsure) lines.push(row('undoUnsure'));
    if (iso.repos?.length) lines.push(row('repos', { count: iso.repos.length, files: someFiles(iso.repos) }));
    if (iso.branchNow && merged) lines.push(row('branchNow', { from: iso.branch, to: iso.branchNow }));
  }
  for (const key of ['ownCommits', 'installed', 'outputsLeft']) if (iso[key] && settled) lines.push(row(key));
  for (const key of ['stoppedCommands', 'stashLeft']) if (iso[key] && settled) lines.push(row(key, { count: iso[key] }));
  const missed = state === 'partial' ? iso.notMerged || [] : state === 'blocked' ? [...(iso.blocked?.path ? [iso.blocked] : []), ...(iso.notMerged || []).filter(item => item.reason === 'half_written')] : [];
  const why = reason => 'workflow.isolation.file.' + (FILE_WHY[reason] || reason), kept = settled && !!iso.path && FOLDER_KEPT.includes(state);
  const asks = kept ? (state === 'partial' ? missed : iso.withheld || []).filter(item => FILE_ASKS.includes(item.reason)).map(item => ({ path: item.path, why: why(item.reason) })) : [];
  if (kept && iso.keptUntil) lines.push(row('keptUntil', { date: localDay(iso.keptUntil) }));
  const files = missed.length ? missed.map(item => ({ text: item.path, why: why(item.reason) }))
    : ['conflict', 'resolving'].includes(state) ? (iso.conflicts || []).map(text => ({ text })) : FOLDER_KEPT.includes(state) ? summary.map(text => ({ text })) : [];
  // 要点头的那几个，哪种状态下都列出来：摘要里已经有的在原行后面说明，没有的补一行。
  for (const ask of asks) {
    const shown = files.find(file => file.text === ask.path || /^[A-Z] /.test(file.text) && file.text.slice(2) === ask.path);
    if (!shown) files.push({ text: ask.path, why: ask.why }); else shown.why ||= ask.why;
  }
  // 再合一次也合不进去的（受保护的位置、链接……）不给这颗按钮。
  const again = state !== 'partial' || missed.some(item => AGAIN.includes(item.reason));
  const actions = !settled || !FOLDER_KEPT.includes(state) ? [] : old ? (state === 'ready' && iso.commit && !live ? ['apply'] : []) : iso.path ? [...(again ? ['apply'] : []), 'open', 'discard'] : [];
  // rest：除了要点头的，还有没有别的可合；没有的话，不点头就什么也不用做。
  return { state, lines, files, actions, asks, rest: state !== 'partial' || missed.some(item => AGAIN.includes(item.reason) && !FILE_ASKS.includes(item.reason)), first: state === 'ready' };
}

// 按下“合进项目”时发什么。要用户同意的那几个点名问过才带上。ask 答 'all'(连它们一起)、'rest'(只合别的)，别的回答都是什么也不做(null)。
// 一次只问看得全的那么多，剩下的还在卡片上。
export async function mergeChoice(folder, ask) {
  const asks = folder.asks.slice(0, 20);
  if (!asks.length) return {};
  const said = await ask(asks, folder.rest);
  return said === 'all' ? { include: asks.map(item => item.path) } : said === 'rest' && folder.rest ? {} : null;
}

export function validProjectedRunHealth(health) {
  return !!health && typeof health.persistenceDegraded === 'boolean' && typeof health.idleAborted === 'boolean'
    && typeof health.idleNodeId === 'string' && typeof health.resourceBlockedNodeId === 'string'
    && Number.isSafeInteger(health.resourceBlockedCount) && health.resourceBlockedCount >= 0;
}

// undefined means not observed. Only an explicit null is authoritative idle.
export function validExecutionSnapshot(value) {
  return value === null || (!!value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.serverInstanceId === 'string' && !!value.serverInstanceId.trim()
    && typeof value.driverRunId === 'string' && !!value.driverRunId.trim());
}

export function validExecutionObservation(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.serverInstanceId === 'string' && !!value.serverInstanceId.trim()
    && (value.lastDriverRunId === null || (typeof value.lastDriverRunId === 'string' && !!value.lastDriverRunId.trim()))
    && Number.isSafeInteger(value.evictionGeneration) && value.evictionGeneration >= 0;
}

export function readQualitySignature(quality) {
  if (!quality) return '';
  const failed = Object.entries(quality.perRun || {}).filter(([, row]) => row.state !== 'ok');
  return JSON.stringify([quality.state, quality.state === 'failed' ? quality.lastSuccessAt : 0, failed]);
}

export function hasReadFailure(quality) {
  return quality?.state === 'failed' || Object.values(quality?.perRun || {}).some(row => row.state !== 'ok');
}

export function hasReadNotice(quality) {
  return quality?.state === 'loading' || quality?.state === 'restarting' || hasReadFailure(quality);
}

const identified = row => row && typeof row === 'object' && typeof row.id === 'string' && !!row.id.trim() && typeof row.status === 'string' && !!row.status.trim();
const objects = rows => Array.isArray(rows) && rows.every(row => row && typeof row === 'object' && !Array.isArray(row));
const flagsValid = row => ['live', 'paused', 'persistenceDegraded', 'idleAborted'].every(key => row[key] === undefined || typeof row[key] === 'boolean');
export function validRunSnapshot(run, id) {
  if (!identified(run) || (id && run.id !== id) || !flagsValid(run) || !Array.isArray(run.nodes) || !run.nodes.every(identified)) return false;
  // These collections are optional on historical snapshots, but malformed rows must not reach renderers.
  if (['taskPool', 'messages'].some(key => run[key] !== undefined && !objects(run[key]))) return false;
  return run.nodes.every(node => ['progressLog', 'resourceBlockers'].every(key => node[key] === undefined || objects(node[key])));
}

export function validRunList(value, full) {
  return value?.ok === true && Array.isArray(value.runs) && value.runs.every(row => full ? validRunSnapshot(row) : identified(row) && flagsValid(row) && typeof row.live === 'boolean' && Number.isSafeInteger(row.eventSeq) && row.eventSeq >= 0);
}

export function validRunEvents(value) {
  return value?.ok === true && Array.isArray(value.events) && value.events.every(row => {
    if (!row || !Number.isSafeInteger(row.seq) || row.seq <= 0 || typeof row.type !== 'string' || !row.type) return false;
    if (['node_start', 'node_progress'].includes(row.type) && (typeof row.nodeId !== 'string' || !row.nodeId)) return false;
    return row.type !== 'node_progress' || (row.data && typeof row.data.text === 'string');
  });
}

export function appendReadHealth(host, quality, { el, t, locale }) {
  if (!hasReadNotice(quality)) return;
  const box = el('div', 'workflow-read-health');
  box.setAttribute('role', 'status');
  const append = (key, row, id = '') => {
    const line = el('div', 'workflow-read-line');
    line.appendChild(el('span', '', t(key, { id })));
    if (row?.lastSuccessAt) line.appendChild(el('span', 'workflow-health-time', t('workflow.health.lastRead', { time: new Date(row.lastSuccessAt).toLocaleString(locale) })));
    box.appendChild(line);
  };
  if (quality.state === 'loading') append('workflow.health.loading', quality);
  if (quality.state === 'restarting') append('workflow.health.restarting', quality);
  if (quality.state === 'failed') append(quality.lastSuccessAt ? 'workflow.health.listStale' : 'workflow.health.listUnavailable', quality);
  for (const [id, row] of Object.entries(quality.perRun || {})) {
    if (row.state !== 'ok') append(row.state === 'unavailable' ? 'workflow.health.detailUnavailable' : 'workflow.health.detailStale', row, row.digest?.title || id);
  }
  host.appendChild(box);
}

export function appendResourceReadHealth(host, resources, { el, t, locale }) {
  const pending = Object.entries(resources || {}).filter(([, row]) => row.state !== 'ok');
  if (!pending.length) return;
  const box = el('div', 'workflow-read-health'); box.setAttribute('role', 'status');
  // 头一次在读不是出了问题：不画那块黄色虚线框（修前换一条线程就先闪三行黄字再收起来）。读不到、停在旧数据才用它。
  if (pending.every(([, row]) => row.state === 'loading')) box.classList.add('is-loading');
  for (const [source, row] of pending) {
    const key = row.state === 'loading' ? 'loading' : row.state === 'restarting' ? 'restarting' : row.lastSuccessAt ? 'stale' : 'unavailable';
    const line = el('div', 'workflow-read-line');
    line.appendChild(el('span', '', t('stewardShell.health.read.' + key, { source: t('stewardShell.health.source.' + source) })));
    if (row.lastSuccessAt) line.appendChild(el('span', 'workflow-health-time', t('workflow.health.lastRead', { time: new Date(row.lastSuccessAt).toLocaleString(locale) })));
    box.appendChild(line);
  }
  box.title = box.textContent;   // 图标栏里这块收成一颗点,悬停仍说得出在读什么
  host.appendChild(box);
}

export function appendRunFaults(host, run, { el, t, nodeStatus, onView }) {
  const faults = runFaults(run, nodeStatus);
  if (!faults.length) return;
  const box = el('div', 'workflow-run-health'); box.setAttribute('role', 'status');
  for (const fault of faults) {
    const line = el('div', 'workflow-health-line'); line.dataset.healthKind = fault.kind;
    line.appendChild(el('span', '', t('workflow.health.' + fault.kind, { count: fault.count })));
    if (fault.nodeId && onView) {
      const view = el('button', 'mini', t('workflow.health.viewMember'));
      view.dataset.healthNode = fault.nodeId; view.dataset.fk = `health:${fault.kind}:${fault.nodeId}`;
      view.onclick = () => onView(fault.nodeId);
      line.appendChild(view);
    }
    box.appendChild(line);
  }
  host.appendChild(box);
}

export function appendRunBlockingReasons(host, run, { el, t }) {
  for (const kind of ['workspace_file_conflict', 'permission_denied']) {
    const nodes = (run.nodes || []).filter(node => node.status === 'failed' && node.errorClass === kind);
    if (!nodes.length) continue;
    const line = el('div', 'ar-blocking-reason', t('workflow.blockingReason.' + kind, { count: nodes.length }));
    line.dataset.reason = kind;
    host.appendChild(line);
  }
}
