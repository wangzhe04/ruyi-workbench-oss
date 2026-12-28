'use strict';

// EC-D 第59波：会话产物与变更历史领域。
//
// 这两个视图共享「从当前会话读取文件结果、按轮次组织、预览或回撤」的边界。
// 文件预览、工具调用和确认弹层仍由组合根注入，避免本模块反向依赖 app.js。
import { state } from './state.js';
import { $, el, fileBasename, fmtBytes, checkpointPath, toast, toastKeptCopies, undoRecoveryMessage } from './util.js';
import { api, apiErrText as fallbackApiErrText } from './net.js';
import { getLocale, t, tCount, hasTranslation } from './i18n.js';
import { confirmDanger, revertTurnOptions } from './confirm-panel.js';
import { lineDiff, ranges, wordDiff } from './line-diff.js';

export const ARTIFACT_KIND_ICON = {
  img: '🖼',
  md: '📝',
  csv: '📊',
  txt: '📄',
  html: '🌐',
  xlsx: '📊',
  docx: '📄',
  pdf: '📕',
  other: '📎',
};

const CHANGE_TEXTISH_EXT = new Set([
  'txt', 'log', 'md', 'markdown', 'csv', 'tsv', 'json', 'js', 'ts', 'jsx', 'tsx',
  'py', 'css', 'html', 'htm', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'sh',
  'ps1', 'bat', 'cmd', 'sql', 'java', 'c', 'h', 'cpp', 'go', 'rs', 'rb', 'php',
  'toml',
]);

export function isTextishPath(pathValue) {
  const match = String(pathValue || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? CHANGE_TEXTISH_EXT.has(match[1]) : true;
}

export function collectSessionArtifacts(session) {
  const byPath = new Map();
  for (const message of ((session && session.messages) || [])) {
    const summary = message && message.turnSummary;
    if (!Array.isArray(summary?.artifacts) || !summary.artifacts.length) continue;
    const { sourcePath } = summarySources(summary, message.toolCalls);
    const changes = summaryChanges(summary.filesChanged, sourcePath);
    for (const artifact of summary.artifacts) {
      if (!artifact || !artifact.path) continue;
      const path = sourcePath(String(artifact.path)), key = summaryPathKey(path);
      // A reverted replacement leaves the original file, even if its output was marked removed.
      const change = changes.get(key);
      if (artifact.reverted) {
        if (!change?.reverted || !['modify', 'delete'].includes(change.op)) byPath.delete(key);
        continue;
      }
      if (change?.reverted) continue;
      byPath.set(key, {
        path,
        kind: artifact.kind || 'other',
        turnSeq: Number(summary.turnSeq) || 0,
      });
    }
  }
  const byTurn = new Map();
  for (const artifact of byPath.values()) {
    if (!byTurn.has(artifact.turnSeq)) byTurn.set(artifact.turnSeq, []);
    byTurn.get(artifact.turnSeq).push(artifact);
  }
  return [...byTurn.entries()]
    .sort((left, right) => right[0] - left[0])
    .map(([turnSeq, items]) => ({ turnSeq, items }));
}

// 交付物:模型常用 PowerShell/脚本生成视频、接触表、报告,这些不经 file_write,turnSummary.artifacts 里没有。
// 页面手上有的数据是每轮助手回复正文(content)与会话工作目录;正文里点名的文件(绝对路径或文件名)
// 只在工作目录/所在目录的实际列表里确有其物时才算产物 —— 模型说「已导出」不等于文件在。
const DELIVERED_EXT = /\.(mp4|mov|webm|png|jpe?g|gif|webp|svg|md|csv|xlsx|docx|pptx|pdf|html|wav|mp3)$/i;
const MENTION_ABS = /[A-Za-z]:[\\/][^\s"'`<>|*?()\[\]，。；、]+?\.(?:mp4|mov|webm|png|jpe?g|gif|webp|svg|md|csv|xlsx|docx|pptx|pdf|html|wav|mp3)(?![A-Za-z0-9])/gi;
const MENTION_NAME = /(?<![\w\\/:.-])[\w.\-\u4e00-\u9fff]{1,120}\.(?:mp4|mov|webm|png|jpe?g|gif|webp|svg|md|csv|xlsx|docx|pptx|pdf|html|wav|mp3)(?![A-Za-z0-9])/gi;
// `资料/门店业绩分析.xlsx`、reports\q3.pdf:相对工作目录、带文件夹的写法。反引号里的整段按原样取(文件名可以有空格)。
const MENTION_REL = /(?<![\w\\/:.\-\u4e00-\u9fff])(?:\.[\\/])?(?:[\w.\-\u4e00-\u9fff]{1,80}[\\/]){1,8}[\w.\-\u4e00-\u9fff]{1,120}\.(?:mp4|mov|webm|png|jpe?g|gif|webp|svg|md|csv|xlsx|docx|pptx|pdf|html|wav|mp3)(?![A-Za-z0-9])/gi;
const MENTION_QUOTED = /`([^`\r\n]{1,300})`/g;
const isAbsoluteRef = value => /^[A-Za-z]:[\\/]/.test(value);
// 相对写法接到工作目录上;带 .. 的、像网址的不认。绝对路径原样返回。
function resolveMention(ref, cwd) {
  const value = String(ref || '').trim();
  if (isAbsoluteRef(value)) return value;
  const clean = value.replace(/^\.[\\/]/, '').replace(/\//g, '\\');
  if (!cwd || !clean || /^\\|:|(?:^|\\)\.\.(?:\\|$)/.test(clean)) return '';
  return String(cwd).replace(/[\\/]+$/, '') + '\\' + clean;
}
export const pathKey = checkpointPath;

export function summaryPath(value, workspace = '') {
  const root = /^(?:[a-z]:\/|\/\/[^/]+\/[^/]+(?:\/|$)|\/)/i;
  const windowsRoot = /^(?:[a-z]:[\\/]|(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+)/i;
  const windowsPath = raw => raw.replace(/\\/g,'/').replace(/^\/\/\?\/UNC\//i,'//').replace(/^\/\/\?\/(?=[a-z]:\/)/i,'');
  const raw = String(value || ''), base = String(workspace || '');
  const cwd = windowsRoot.test(base) ? windowsPath(base) : base;
  // Backslashes are legal in POSIX filenames. Normalize them only with evidence
  // that the stored path (or its recorded working directory) is Windows.
  let full = windowsRoot.test(raw) || (!raw.startsWith('/') && windowsRoot.test(base)) ? windowsPath(raw) : raw;
  if (!root.test(full) && !/^[a-z]:/i.test(full) && root.test(cwd)) full = cwd.replace(/\/+$/,'') + '/' + full;
  const prefix = full.match(root)?.[0] || '';
  const parts = [];
  for (const part of full.slice(prefix.length).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else if (part !== '..' || !prefix) parts.push(part);
  }
  return prefix + parts.join('/');
}
export function summaryPathKey(value, workspace = '') {
  const key = summaryPath(value,workspace);
  return /^[a-z]:\/|^\/\//i.test(key) ? key.toLowerCase() : key;
}

export const absolute = value => /^(?:[a-z]:[\\/]|\/|\\\\)/i.test(String(value));

export const hasEntry = file => (typeof file.entrySeq === 'number' || /^\d+$/.test(file.entrySeq)) &&
  Number.isSafeInteger(Number(file.entrySeq)) && Number(file.entrySeq) >= 0;

// A relative tool argument and its absolute checkpoint can describe different operations.
// Choose the checkpoint before deciding whether rollback removed the file.
export function summaryChanges(changes, sourcePath) {
  const rows = new Map();
  for (const file of Array.isArray(changes) ? changes : []) {
    if (!file?.path) continue;
    const key = summaryPathKey(sourcePath(file.path)), previous = rows.get(key);
    if (!previous || (!hasEntry(previous) && (hasEntry(file) || absolute(file.path) || !absolute(previous.path))) ||
        (hasEntry(file) && Number(file.entrySeq) >= Number(previous.entrySeq))) rows.set(key, file);
  }
  return rows;
}

export function summarySources(s, toolCalls = []) {
  const workspace = absolute(s.cwd) ? s.cwd : '';
  const changes = Array.isArray(s.filesChanged) ? s.filesChanged : [];
  const artifacts = Array.isArray(s.artifacts) ? s.artifacts : [];
  // Older turns have no recorded working directory. A paired native result can
  // disambiguate an alias, but only for an absolute path already in this summary.
  const recorded = new Map(), aliases = new Map();
  if (!workspace && [...changes,...artifacts].some(f => f?.path && !absolute(f.path))) {
    for (const f of [...changes,...artifacts]) {
      if (f?.path && absolute(f.path)) recorded.set(summaryPathKey(f.path),f.path);
    }
    for (const call of Array.isArray(toolCalls) ? toolCalls : []) {
      const inputPath = call?.input?.path;
      if (!['file_write','file_edit','file_delete'].includes(call?.name) || !inputPath || absolute(inputPath)) continue;
      let result = call.result;
      if (typeof result === 'string') { try { result = JSON.parse(result); } catch { continue; } }
      if (!result?.ok || !absolute(result.path)) continue;
      const key = summaryPathKey(inputPath), target = summaryPathKey(result.path);
      if (!aliases.has(key)) aliases.set(key,target);
      else if (aliases.get(key) !== target) aliases.set(key,null);
    }
  }
  const sourcePath = value => absolute(value) ? value : workspace ? summaryPath(value,workspace) : recorded.get(aliases.get(summaryPathKey(value))) || value;
  return { workspace, sourcePath };
}

const dirOf = value => String(value || '').replace(/[\\/][^\\/]*$/, '');
export function artifactKindOf(pathValue) {
  const ext = (String(pathValue || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  if (/^(png|jpe?g|gif|bmp|webp|svg|ico|tiff?)$/.test(ext)) return 'img';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'xlsx' || ext === 'xls') return 'xlsx';
  if (ext === 'docx' || ext === 'doc') return 'docx';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (ext === 'txt' || ext === 'log' || ext === 'json') return 'txt';
  return 'other';
}
// 每轮助手回复里点名的、可能是交付物的文件:[{ turnSeq, ref }],ref 是绝对路径、相对工作目录的路径或裸文件名。
export function mentionedDeliverables(session) {
  const seen = new Set();
  const out = [];
  for (const message of ((session && session.messages) || [])) {
    if (!message || message.role !== 'assistant' || typeof message.content !== 'string') continue;
    const turnSeq = Number(message.turnSummary && message.turnSummary.turnSeq != null ? message.turnSummary.turnSeq : message.turnSeq) || 0;
    const text = message.content.slice(0, 60000), { sourcePath } = summarySources(message.turnSummary || {}, message.toolCalls);
    const undone = new Set((message.turnSummary?.filesChanged || []).filter(file => file?.reverted && file.path).map(file => pathKey(sourcePath(file.path))));
    const abs = text.match(MENTION_ABS) || [];
    const rest = text.replace(MENTION_ABS, ' ');
    const quoted = [...text.matchAll(MENTION_QUOTED)].map(match => match[1].trim());
    for (const ref of [...abs, ...quoted, ...(rest.match(MENTION_REL) || []), ...(rest.match(MENTION_NAME) || [])]) {
      if (!DELIVERED_EXT.test(ref)) continue;
      const key = turnSeq + '|' + pathKey(ref);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ turnSeq, ref, ...(undone.size ? { undone } : {}), ...(message.turnSummary?.cwd ? { cwd: String(message.turnSummary.cwd) } : {}) });
    }
  }
  return out;
}
// listings: Map(目录键 -> Set(完整路径键) | null);null = 读不出来,不拿它下结论。
// 纯函数:去掉已不存在的产物、并入点名且确有其物的交付物(同一路径保留最新一轮)。
export function resolveArtifactGroups(groups, mentions, listings, cwd) {
  const byPath = new Map();
  for (const group of groups) {
    for (const item of group.items) {
      const listing = listings.get(pathKey(dirOf(item.path)));
      if (listing && !listing.has(pathKey(item.path))) continue;
      byPath.set(pathKey(item.path), { ...item, turnSeq: group.turnSeq });
    }
  }
  for (const { turnSeq, ref, cwd: at, undone } of mentions) {
    const full = resolveMention(ref, at || cwd);
    if (!full || !listings.get(pathKey(dirOf(full)))?.has(pathKey(full))) continue;
    const key = pathKey(full);
    const prior = byPath.get(key);
    if (undone?.has(key) || prior?.turnSeq >= turnSeq) continue;
    byPath.set(key, { path: full, kind: artifactKindOf(full), turnSeq });
  }
  const byTurn = new Map();
  for (const item of byPath.values()) {
    if (!byTurn.has(item.turnSeq)) byTurn.set(item.turnSeq, []);
    byTurn.get(item.turnSeq).push(item);
  }
  return [...byTurn.entries()].sort((left, right) => right[0] - left[0]).map(([turnSeq, items]) => ({ turnSeq, items }));
}

function longLineParts(text, from, to, start, end) {
  const parts = [];
  for (const [a, b, changed] of [[from, start, false], [start, end, true], [end, to, false]]) {
    const lo = Math.max(from, a), hi = Math.min(to, b);
    if (hi > lo) parts.push(changed ? { text:text.slice(lo, hi), changed:true } : { text:text.slice(lo, hi) });
  }
  return parts;
}

function longLineView(text, other) {
  const limit = Math.min(text.length, other.length);
  let start = 0, suffix = 0;
  while (start < limit && text[start] === other[start]) start++;
  while (suffix < limit - start && text[text.length - 1 - suffix] === other[other.length - 1 - suffix]) suffix++;
  const end = text.length - suffix, from = Math.max(0, start - 100);
  return { from, parts:longLineParts(text, from, Math.min(text.length, from + 200), start, end),
    full: () => longLineParts(text, 0, text.length, start, end) };
}

function appendDiffText(node, text, parts, budget, view = {}) {
  node.textContent = '';
  node.classList.remove('cdiff-cut');
  if (text.length > 4096) {
    node.classList.add('cdiff-long');
    node.tabIndex = view.full ? -1 : 0;
  }
  if (!parts) { node.textContent = text; return; }
  const target = view.full ? el('button', 'cdiff-long-open') : node;
  if (view.full) {
    target.type = 'button';
    target.append(el('span', 'cdiff-equal', t('changes.equalBefore', { n:view.from })), ' ');
  }
  const trailing = text.trimEnd().length;
  let offset = view.from || 0;
  for (const part of parts) {
    if (!part.changed && !part.whitespace) target.append(part.text);
    else {
      const mark = el(part.changed ? 'mark' : 'span');
      let from = 0;
      for (let i = 0; i < part.text.length; i++) {
        if (budget.nodes <= 0) break;
        const char = part.text[i];
        if (char !== '\t' && !(char === ' ' && offset+i >= trailing)) continue;
        budget.nodes--;
        if (from < i) mark.append(part.text.slice(from,i));
        const space = el('span', 'cdiff-space', char);
        space.dataset.symbol = char === '\t' ? '→' : '·';
        mark.append(space);
        from = i+1;
      }
      if (from < part.text.length) mark.append(part.text.slice(from));
      target.append(mark);
    }
    offset += part.text.length;
  }
  if (view.full) {
    node.classList.add('cdiff-cut');
    node.append(target);
  }
}

function paintLineDiff(box, { before, after, beforeState, afterState }) {
  const diff = lineDiff(before || '', after || '');
  const summary = el('div', 'cdiff-note muted');
  const notes = [];
  if (diff.edits.length) summary.append(el('span', 'cdiff-delta', t('changes.lineDelta', { added: diff.addedTotal, removed: diff.removedTotal })));
  else if (beforeState === 'missing' && afterState === 'file') notes.push(t('changes.emptyCreated'));
  else if (beforeState === 'file' && afterState === 'missing') notes.push(t('changes.emptyDeleted'));
  if (diff.timedOut) notes.push(t('changes.diffLimit'));
  if (diff.eol) notes.push(diff.eolFrom && diff.eolTo
    ? t('changes.eolDirection', { from:diff.eolFrom, to:diff.eolTo }) : t('changes.eol'));
  if (diff.eof) notes.push(diff.eof > 0 ? t('changes.eofAdded') : t('changes.eofRemoved'));
  if (notes.length) summary.append((diff.edits.length ? ' ' : '') + notes.join(' '));
  else if (!diff.edits.length) summary.textContent = t('common.noChange');
  summary.setAttribute('role', 'status');
  box.append(summary);
  if (!diff.edits.length && !diff.eof) return;

  const body = el('div', 'cdiff-body');
  body.tabIndex = 0;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-label', t('changes.viewDiff'));
  body.setAttribute('aria-live', 'off');
  body.style.setProperty('--digits', String(Math.max(diff.left.length, diff.right.length)).length + 'ch');
  const blocks = ranges(diff);
  const pairs = new Map();
  // Bound extra work for dense token edits separately from the line search.
  let budget;
  function resetInlineBudget() {
    budget = { ms:20, nodes:4000 };
  }
  function focusFirst(node) {
    if (node.tagName !== 'BUTTON') node.tabIndex = -1;
    node.focus();
  }
  function row(block, i) {
    const { kind, a, b } = block;
    const line = el('div', 'cdiff-line ' + kind);
    const gutter = el('span', 'cdiff-gutter');
    gutter.setAttribute('aria-hidden', 'true');
    gutter.append(el('span'));
    if (kind !== 'add') gutter.dataset.old = String(a+i+1);
    if (kind !== 'del') gutter.dataset.new = String(b+i+1);
    if (kind !== 'ctx') line.setAttribute('role', kind === 'add' ? 'insertion' : 'deletion');
    const content = el('span', 'cdiff-text');
    const added = kind === 'add';
    const text = added ? diff.right[b+i] : diff.left[a+i];
    let parts, longView;
    if (kind !== 'ctx' && !(diff.timedOut && a === diff.edits.at(-1).a)) {
      if (i >= block.pairs) {
        if (text.length <= 4096 && /\t| $/.test(text)) parts = [{ text, whitespace:true }];
      } else if (Math.max(diff.left[a+i].length, diff.right[b+i].length) > 4096) {
        longView = longLineView(text, added ? diff.left[a+i] : diff.right[b+i]);
        parts = longView.parts;
      } else if (pairs.has(a+i)) {
        parts = pairs.get(a+i);
        pairs.delete(a+i);
      } else {
        const start = performance.now();
        const pair = budget.ms > 0 && budget.nodes > 0 ? wordDiff(diff.left[a+i], diff.right[b+i]) : null;
        budget.ms -= performance.now() - start;
        if (pair) budget.nodes -= pair[0].length + pair[1].length;
        // The two sides have independent "more" buttons. Either side can be opened first.
        parts = pair?.[added ? 1 : 0];
        pairs.set(a+i, pair?.[added ? 0 : 1]);
      }
    }
    appendDiffText(content, text, parts, budget, longView);
    if (longView) line.onclick = () => {
      line.onclick = null;
      resetInlineBudget();
      appendDiffText(content, text, longView.full(), budget);
      focusFirst(line);
    };
    line.append(gutter, content);
    return line;
  }

  // Keep the first paint bounded both for a single rewrite and for many small changes.
  function show(block, limit) {
    const folded = block.kind === 'fold';
    const button = el('button', folded ? 'cdiff-fold' : 'cdiff-more');
    button.type = 'button';
    let shown = 0;
    const fill = count => {
      const end = Math.min(block.count, shown+count);
      let first;
      for (; shown < end; shown++) {
        const line = row(block, shown);
        first ||= line;
        button.before(line);
      }
      const left = block.count-shown;
      if (!left) button.remove();
      else button.textContent = folded ? tCount('changes.unchanged', left) : tCount('changes.moreLines', left);
      return first;
    };
    body.append(button);
    if (folded) block.kind = 'ctx';
    fill(folded ? 0 : limit);
    button.onclick = () => {
      resetInlineBudget();
      focusFirst(fill(folded ? 1000 : 400));
    };
    return shown || 1;
  }
  function page(first) {
    resetInlineBudget();
    let remaining = 800;
    if (first) remaining -= show(first, 400);
    for (;;) {
      const { value:block, done } = blocks.next();
      if (done) return;
      if (remaining <= 0) {
        const more = el('button', 'cdiff-more', t('changes.moreBlocks'));
        more.type = 'button';
        more.onclick = () => {
          more.remove();
          const start = body.children.length;
          page(block);
          focusFirst(body.children[start]);
        };
        body.append(more);
        return;
      }
      remaining -= show(block, Math.min(400,remaining));
    }
  }
  page();
  box.append(body);
}

// 目录实况:一层 file_list,每个目录一发(最多 10 个),读不出来记 null。
async function readDirListings(dirs) {
  const listings = new Map();
  await Promise.all([...new Map(dirs.filter(Boolean).map(dir => [pathKey(dir), dir])).values()].slice(0, 10).map(async dir => {
    try {
      const response = await api('/api/tools/file_list', {
        method: 'POST',
        body: JSON.stringify({ root: dir, recursive: false, absolute: true, maxFiles: 2000 }),
      });
      const result = response && response.result;
      listings.set(pathKey(dir), result && result.ok && Array.isArray(result.files) && result.truncated !== true
        ? new Set(result.files.map(file => pathKey(file.path))) : null);
    } catch { listings.set(pathKey(dir), null); }
  }));
  return listings;
}

// 一条线程的产物，按回合分组：回合摘要里记着的，加上回复里点名、且确实在那儿的。换过文件夹的线程，每一轮的相对写法
// 按【那一轮】的文件夹认（turnSummary.cwd），没记的老回合按现在这个。
export async function artifactGroupsOf(session) {
  const cwd = session && session.cwd, groups = collectSessionArtifacts(session), mentions = mentionedDeliverables(session);
  if (!groups.length && !mentions.length) return groups;
  try {
    const dirs = [cwd, ...groups.flatMap(group => group.items.map(item => dirOf(item.path))),
      ...mentions.slice().reverse().map(m => dirOf(resolveMention(m.ref, m.cwd || cwd)))];
    return resolveArtifactGroups(groups, mentions, await readDirListings(dirs), cwd);
  } catch { return groups; /* 读不出目录就按会话记录原样显示 */ }
}

function changeToolLabel(entry) {
  const tool = String(entry && entry.tool || '').replace(/^.+?__/, '');
  // t() 对缺键回的是真值 `[key]`,`t(k) || tool` 永远走不到回落 —— 先问 hasTranslation,没有译文就显示工具原名。
  return tool ? (hasTranslation('changes.tool.' + tool) ? t('changes.tool.' + tool) : tool) : '';
}

function changeSizeTransition(entry) {
  const beforeBytes = Number(entry && entry.bytes);
  const currentBytes = Number(entry && entry.currentBytes);
  const before = Number.isFinite(beforeBytes) && beforeBytes > 0 ? fmtBytes(beforeBytes) : null;
  const current = Number.isFinite(currentBytes) && currentBytes >= 0 ? fmtBytes(currentBytes) : null;
  if (entry && entry.op === 'create') {
    return current ? t('changes.sizeCreateSized', { size: current }) : t('changes.sizeCreate');
  }
  if (entry && entry.op === 'delete') {
    return before ? t('changes.sizeDelete', { size: before }) : t('changes.sizeDeleted');
  }
  if (before && current) return `${before} → ${current}`;
  return before ? t('changes.sizeBefore', { size: before }) : '';
}

function changeKindIcon(pathValue) {
  const match = String(pathValue || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const extension = match ? match[1] : '';
  if (/^(png|jpe?g|gif|bmp|webp|svg|ico|tiff?)$/.test(extension)) return ARTIFACT_KIND_ICON.img;
  if (extension === 'md' || extension === 'markdown') return ARTIFACT_KIND_ICON.md;
  if (extension === 'csv' || extension === 'tsv') return ARTIFACT_KIND_ICON.csv;
  if (extension === 'xlsx' || extension === 'xls') return ARTIFACT_KIND_ICON.xlsx;
  if (extension === 'docx' || extension === 'doc') return ARTIFACT_KIND_ICON.docx;
  if (extension === 'pdf') return ARTIFACT_KIND_ICON.pdf;
  if (extension === 'html' || extension === 'htm') return ARTIFACT_KIND_ICON.html;
  if (/^(txt|log|json|js|ts|py|md|css|xml|yml|yaml|ini|cfg|conf)$/.test(extension)) {
    return ARTIFACT_KIND_ICON.txt;
  }
  return ARTIFACT_KIND_ICON.other;
}

// ── 两个视图 ────────────────────────────────────────────────────────────────
// 155 号文 3.2：同一条线程在工作台右栏和管家右栏里打开的是【同一份】产物与改动。每一处摆放各要一个视图：自己的节点、
// 自己的线程。这里不看工作台此刻开着谁 —— 管家视角里那一条屏幕上根本没有。
//   list／preview  取节点的函数（节点可能还没进页面）
//   thread         { id(), session(), reload?(), compose?() }：编号、手上的会话、要不要先取一份新的、预览里写话写进谁的输入框
// 换了线程之后才回来的那一发一律作废（seq ＋ 编号两道）。
// 每个视图有三个口：paint／load 整页重画（预览收起来）；follow 是线程往前走了一步：内容没变就什么都不动，变了只换那几行，
// 打开着的预览留着；clear 是换了线程：上一条的东西当场拿走（正在放的片子也停）。

// 换线程时预览要真的拿掉，不能只藏起来：里面的播放器离开页面才会停。
function emptyPreview(box) {
  if (!box) return;
  box.replaceChildren();
  box.classList.add('hidden');
}
function noteInto(list, cls, text) {
  if (list) list.replaceChildren(...(text ? [el('div', cls, text)] : []));
}

function createArtifactsView({ renderFilePreviewInto, renewFilePreview, runTool }, { list: listOf, preview: previewOf, thread }) {
  let seq = 0, painted = { id: '', content: '' }, excerpt;
  async function refresh() { await reload(); await paint(); }
  async function renew() { await reload(); if (!await follow()) await renewFilePreview(previewOf()); }
  async function reload() {
    if (!thread.id() || !thread.reload) return;
    try { await thread.reload(); } catch { /* 拉取失败静默沿用旧数据，不清空已有产物。 */ }
  }
  const paint = () => draw(false);
  const follow = () => draw(true);
  async function draw(quiet) {
    const list = listOf();
    if (!list) return;
    const mine = ++seq, sessionId = thread.id(), session = thread.session();
    const groups = await artifactGroupsOf(session);
    if (mine !== seq || thread.id() !== sessionId) return;
    const content = JSON.stringify([getLocale(), groups]), same = painted.id === sessionId;
    if (quiet && same && content === painted.content) return;
    if (!quiet || !same) { emptyPreview(previewOf()); excerpt = null; }
    else void renewFilePreview(previewOf());   // 名单变了（又写过一次）：开着的预览也重读一次
    painted = { id: sessionId, content };
    list.textContent = '';
    if (!groups.some(group => group.items.length)) {
      list.appendChild(el('div', 'artifacts-empty', t('tool.artifacts.empty')));
      return true;
    }
    for (const group of groups) {
      list.appendChild(el('div', 'artifacts-turn-head', t('tool.artifacts.turn', { turn: group.turnSeq })));
      for (const artifact of group.items) list.appendChild(artifactRow(artifact, sessionId));
    }
    return true;
  }
  function artifactRow(artifact, sessionId) {
    const row = el('div', 'artifact-row');
    row.append(
      el('span', 'artifact-icon', ARTIFACT_KIND_ICON[artifact.kind] || ARTIFACT_KIND_ICON.other),
      el('span', 'artifact-name', fileBasename(artifact.path)),
    );
    row.querySelector('.artifact-name').title = artifact.path;
    const actions = el('span', 'artifact-actions');
    const preview = el('button', 'mini', t('common.preview'));
    preview.onclick = () => {
      excerpt?.node.remove();
      excerpt = { path: artifact.path, row, node: el('span', 'artifact-excerpt') };
      return renderFilePreviewInto(previewOf(), artifact.path, {
        sessionId, thread: thread.compose?.(),
        onSummary(text) {
          if (excerpt?.path !== artifact.path || thread.id() !== sessionId) return;
          // 预览就开在清单下面：开着的时候行下不再抄一遍，收起时才写这一小段（一段正文，没有表格）。
          const box = previewOf();
          excerpt.node.textContent = box && !box.classList.contains('hidden') ? '' : text;
          if (excerpt.node.textContent) excerpt.row.appendChild(excerpt.node);
          else excerpt.node.remove();
        },
      });
    };
    const open = el('button', 'mini', t('common.open'));
    open.onclick = () => runTool('office_open', { path: artifact.path });
    actions.append(preview, open);
    row.appendChild(actions);
    if (excerpt?.path === artifact.path) {
      excerpt.row = row;
      if (excerpt.node.textContent) row.appendChild(excerpt.node);
    }
    return row;
  }
  function clear(text = '') {
    seq += 1;
    excerpt = null;
    painted = { id: '', content: '' };
    noteInto(listOf(), 'artifacts-empty', text);
    emptyPreview(previewOf());
  }
  return Object.freeze({ refresh, renew, paint, follow, clear });
}

// Restoring saved contents leaves an edited file. Undoing its replacement leaves a deletion.
export function remainingOperation(op, row) {
  if (op === 'delete' && (row.op === 'delete' || row.op === 'modify')) return 'modify';
  if (op === 'modify' && row.op === 'create') return 'delete';
  return op;
}

// Match the saved summary and retire the old message prefix stamp.
export function sessionAfterRollback(session, turnSeq, { reverted = [], failed = [] }) {
  const rows = [...reverted, ...failed.filter(row => row.partial)];
  const byPath = new Map(rows.map(row => [summaryPathKey(row.path), row]));
  const messages = (session.messages || []).map(message => {
    const summary = message?.turnSummary;
    if (!summary || Number(summary.turnSeq) !== Number(turnSeq)) return message;
    const { sourcePath } = summarySources(summary, message.toolCalls);
    const key = file => summaryPathKey(sourcePath(file?.path));
    const next = { ...summary };
    if (Array.isArray(summary.filesChanged)) next.filesChanged = summary.filesChanged.map(file => {
      const row = file?.path && !file.reverted && byPath.get(key(file));
      if (!row || file.partlyReverted || row.partial && file.entrySeq == null) return file;
      if (!row.partial) return { ...file, reverted: true };
      if (Number.isSafeInteger(row.remainingEntrySeq)) {
        const op = remainingOperation(file.op, row);
        return { ...file, ...(op !== file.op && { op }), entrySeq: row.remainingEntrySeq };
      }
      if (!file.editOnly) return file;
      const partial = { ...file, partlyReverted: true };
      delete partial.entrySeq;
      return partial;
    });
    // Entries unwind in reverse order. Undoing a replacement ends by restoring the original.
    if (Array.isArray(summary.artifacts)) next.artifacts = summary.artifacts.map(file => {
      const row = file?.path && byPath.get(key(file));
      return row?.op === 'create' && !row.partial ? { ...file, reverted: true } : file;
    });
    return { ...message, turnSummary: next };
  });
  return { ...session, messages };
}

function createChangesView(services, { list: listOf, preview: previewOf, thread }) {
  const { apiErrText, rollbackTurn, onRollback, buildModal, runTool, diffs } = services;
  let seq = 0, painted = { id: '', content: '' }, compared = null;   // compared：就地画着的那一处对比
  // 这一屏还是不是这条线程的：按下撤销、恢复的那一刻都要再问一次。确认框里那一下除外：框上写着是哪个文件，它归打开它的那条线程。
  const still = sessionId => thread.id() === sessionId;
  const say = text => { painted = { id: '', content: '' }; noteInto(listOf(), 'changes-empty', text); };
  function clear(text = '') {
    seq += 1;
    say(text);
    emptyPreview(previewOf());
  }

  const load = () => fetchInto(false);
  const follow = () => fetchInto(true);
  async function fetchInto(quiet) {
    if (!listOf()) return;
    const mine = ++seq, sessionId = thread.id();
    if (!sessionId) { say(t('changes.emptyHint')); return; }
    if (!quiet || painted.id !== sessionId) say(t('common.loading'));
    let entries = [];
    try {
      const result = await api('/api/checkpoints?sessionId=' + encodeURIComponent(sessionId));
      entries = result && Array.isArray(result.entries) ? result.entries : [];
    } catch (error) {
      if (mine === seq && still(sessionId)) say(t('changes.loadFailed') + apiErrText(error));
      return;
    }
    if (mine === seq && still(sessionId)) render(entries, sessionId, quiet);
  }

  // 开着的对比说的是那一次改动。同一个文件后来又改过：在上面说一声，不当成现在的样子。
  function changedSince(entries) {
    const box = previewOf(), later = compared && (entries || []).some(entry => entry && String(entry.path) === String(compared.path)
      && (Number(entry.turnSeq) - Number(compared.turnSeq) || Number(entry.entrySeq) - Number(compared.entrySeq)) > 0);
    if (!later || !box || box.classList.contains('hidden') || !box.querySelector('.cdiff-head') || box.querySelector('.cdiff-since')) return;
    box.querySelector('.cdiff-head').after(el('div', 'cdiff-note cdiff-since muted', t('changes.changedSince')));
  }

  function render(entries, sessionId = thread.id(), quiet = false) {
    const list = listOf();
    if (!list) return;
    const content = JSON.stringify([getLocale(), entries]), same = painted.id === sessionId;
    if (quiet && same && content === painted.content) return;
    if (!quiet || !same) emptyPreview(previewOf());
    else changedSince(entries);
    painted = { id: sessionId, content };
    list.textContent = '';
    const valid = (entries || []).filter(entry => entry && entry.path);
    if (!valid.length) {
      list.appendChild(el('div', 'changes-empty', t('changes.emptyHint')));
      return;
    }
    const byTurn = new Map();
    for (const entry of valid) {
      const turnSeq = Number(entry.turnSeq) || 0;
      if (!byTurn.has(turnSeq)) byTurn.set(turnSeq, []);
      byTurn.get(turnSeq).push(entry);
    }
    const rounds = [...byTurn.entries()].sort((left, right) => right[0] - left[0]);
    for (const [turnSeq, items] of rounds) {
      items.sort((left, right) => Number(right.entrySeq) - Number(left.entrySeq));
      list.append(roundCard(turnSeq, items, sessionId));
    }
  }

  function roundCard(turnSeq, items, sessionId) {
    const card = el('div', 'change-card');
    const head = el('div', 'change-card-head');
    head.append(el('span', 'change-round-title', t('changes.roundTitle', { n: turnSeq })));
    head.append(el('span', 'change-round-count muted', tCount('changes.roundCount', items.length)));
    const roundActions = el('span', 'change-round-actions');
    if (items.some(entry => !entry.skipped && !entry.unclear)) {
      const undoAll = el('button', 'mini change-undo-all', t('changes.revertTurn'));
      undoAll.onclick = async () => { if (!still(sessionId) || !await confirmDanger(revertTurnOptions(items)) || !still(sessionId)) return; await rollbackTurn(turnSeq, undefined, undoAll, t('changes.turnLabel'), sessionId); if (still(sessionId)) load(); };
      roundActions.append(undoAll);
    }
    if (items.some(entry => !entry.skipped && isTextishPath(entry.path))) {
      const nativeDiff = el('button', 'mini change-open-turn', t('changes.openTurnExternalDiff'));
      nativeDiff.onclick = () => diffs.openExternal({ turnSeq }, nativeDiff, sessionId);
      roundActions.append(nativeDiff);
    }
    if (roundActions.childNodes.length) head.append(roundActions);
    card.append(head);
    const body = el('div', 'change-card-body');
    for (const entry of items) {
      const pathValue = String(entry.path);
      const operation = ['create', 'modify', 'delete'].includes(entry.op) ? entry.op : 'unknown';
      const row = el('div', 'change-row' + (entry.skipped ? ' skipped' : ''));
      const rowHead = el('div', 'change-row-head');
      rowHead.append(el('span', 'change-op ' + operation, t(hasTranslation('changes.op.' + operation) ? 'changes.op.' + operation : 'changes.op.modify')));
      rowHead.append(el('span', 'change-icon', changeKindIcon(pathValue)));
      const name = el('span', 'change-name', fileBasename(pathValue));
      name.title = pathValue;
      rowHead.append(name);
      if (entry.skipped) {
        rowHead.append(el('span', 'change-skip', t('changes.skippedLabel')));
      } else {
        const undo = el('button', 'mini change-undo', t('changes.revert'));
        undo.title = t('changes.revertTitle');
        undo.onclick = () => { if (still(sessionId)) confirmRollbackEntry(entry, pathValue, undo, sessionId); };
        rowHead.append(undo);
      }
      row.append(rowHead);
      const meta = el('div', 'change-row-meta muted');
      const tool = changeToolLabel(entry);
      if (tool) meta.append(el('span', 'change-tool', tool));
      const size = changeSizeTransition(entry);
      if (size) meta.append(el('span', 'change-size', size));
      if (!entry.skipped) {
        if (isTextishPath(pathValue)) {
          const view = el('button', 'link-mini change-view', t('changes.viewDiff'));
          view.onclick = () => { compared = entry; diffs.open(entry, sessionId, previewOf(), still); };
          const nativeDiff = el('button', 'link-mini change-native-diff', t('changes.openExternalDiff'));
          nativeDiff.onclick = () => diffs.openExternal(entry, nativeDiff, sessionId);
          meta.append(view, nativeDiff);
        } else if (entry.op !== 'delete') {
          const open = el('button', 'link-mini change-view', t('common.open'));
          open.onclick = () => runTool('office_open', { path: pathValue });
          meta.append(open);
        }
      }
      row.append(meta);
      body.append(row);
    }
    card.append(body);
    return card;
  }

  function confirmRollbackEntry(entry, fullPath, button, sessionId) {
    const turnSeq = Number(entry.turnSeq);
    const entrySeq = Number(entry.entrySeq);
    const body = el('div', 'confirm-body');
    // 按 op 说实话：撤销「新建」＝删除这个文件，撤销「删除」＝把它找回来；只有「修改」才是恢复到改动前。
    const bodyText = entry.unclear ? t('changes.revert.confirm.unclear', { path: fileBasename(fullPath) }) : entry.op === 'create' ? t(entry.tool === 'turn_baseline' ? 'changes.revert.confirm.createKept' : 'changes.revert.confirm.create', { path: fileBasename(fullPath) })
      : entry.op === 'delete' ? t('changes.revert.confirm.delete', { path: fileBasename(fullPath) })
      : t('changes.confirmRollbackBody', { path: fileBasename(fullPath), turn: turnSeq || 0 });
    body.append(el('p', '', bodyText));
    const foot = el('div', 'confirm-foot');
    const cancel = el('button', '', t('common.cancel'));
    const confirm = el('button', 'primary', t('changes.revert'));
    foot.append(cancel, confirm);
    const modal = buildModal(t('changes.confirmRollbackTitle'), body, foot);
    cancel.onclick = () => modal.close();
    confirm.onclick = async () => {
      modal.close();
      await rollbackChangeEntry(turnSeq, entrySeq, fullPath, button, sessionId);
    };
  }

  async function rollbackChangeEntry(turnSeq, entrySeq, fullPath, button, sessionId) {
    if (!sessionId) {
      toast(t('toast.noSession'), 'err');
      return;
    }
    if (button) {
      button.disabled = true;
      button.textContent = t('changes.reverting');
    }
    try {
      const result = await api('/api/checkpoints/rollback', {
        method: 'POST',
        body: JSON.stringify({ sessionId, turnSeq, entrySeq }),
      });
      if (!result || !result.ok || result.failed?.some(row => !row.partial)) {
        if (button) {
          button.disabled = false;
          button.textContent = t('changes.revert');   // 按钮文字是 changes.revert(「撤销」);changes.revertTitle 是 tooltip 长句,不能当按钮文字
        }
        const failure = result?.failed?.[0]?.reason;
        const reason = undoRecoveryMessage(result?.failed) || (result?.error === 'journal_write_error' ? t('changes.revert.reason.notSaved') : apiErrText(result && result.error))
          || (String(failure || '').startsWith('workspace_file_changed') ? t('changes.revert.reason.peerChanged') : String(failure || '').startsWith('move_kept') ? t('changes.revert.reason.moveKept') : failure)
          || t('common.unknownError');
        toast(t('toast.rollbackFail', { p1: reason }), 'err');
        return;
      }
      onRollback(sessionId, turnSeq, result);
      if (result.failed?.length) toast(undoRecoveryMessage(result.failed), 'err');
      else toast(t('toast.rollbackDone', { p1: fileBasename(fullPath) }), 'ok');
      toastKeptCopies(result.reverted);
      load();
    } catch (error) {
      if (button) {
        button.disabled = false;
        button.textContent = t('changes.revert');
      }
      toast(t('toast.rollbackFail', { p1: apiErrText(error) }), 'err');
    }
  }

  return Object.freeze({ load, follow, clear, render, shows: still });
}

// 一处改动的前后对比：独立窗口，被浏览器拦下时就地画在 preview 里。回合卡、两个视角的「改动」都用它。
// still(sessionId) 答「这条线程还在屏幕上吗」；缺省问工作台（回合卡就在它的对话里）。
function createDiffs({ apiErrText, runTool, onRestored }) {
  async function openExternal(entry, button, sessionId = state.currentSession?.id) {
    if (!sessionId) return toast(t('toast.noSession'), 'err');
    const original = button && button.textContent;
    if (button) { button.disabled = true; button.textContent = t('changes.openingExternal'); }
    try {
      const body = { sessionId, turnSeq: Number(entry.turnSeq), action: entry.action === 'open' ? 'open' : 'diff' };
      if (entry.entrySeq !== undefined && entry.entrySeq !== null) body.entrySeq = Number(entry.entrySeq);
      const result = await api('/api/checkpoints/open-external', { method: 'POST', body: JSON.stringify(body) });
      const first = result && Array.isArray(result.opened) ? result.opened[0] : null;
      const app = first && first.editor || t('changes.localEditor');
      const count = result && Array.isArray(result.opened) ? result.opened.length : 1;
      if (first && first.mode === 'diff' && first.diffSupported !== false) {
        toast(tCount('toast.externalDiffOpened', count, { app, count }));
      } else {
        toast(t('toast.externalDiffFallback', { app }));
      }
      if (result && Array.isArray(result.failed) && result.failed.length) {
        toast(tCount('toast.externalDiffPartial', result.failed.length), 'err');
      }
    } catch (error) {
      toast(t('toast.externalDiffFailed', { err: apiErrText(error) }), 'err');
    } finally {
      if (button) { button.disabled = false; button.textContent = original; }
    }
  }

  function diffWindow(entry) {
    let popup = null;
    try {
      popup = window.open('', '_blank', 'popup=yes,width=1100,height=780,resizable=yes,scrollbars=yes');
    } catch {
      // 弹窗被浏览器阻止时回退到当前页预览。
    }
    if (!popup) return null;
    try {
      const popupDocument = popup.document;
      const root = document.documentElement;
      popupDocument.documentElement.setAttribute('data-theme', root.getAttribute('data-theme') || 'dark');
      if (root.getAttribute('data-look') === 'next') popupDocument.documentElement.setAttribute('data-look', 'next');
      popupDocument.documentElement.lang = getLocale();
      popupDocument.documentElement.setAttribute('data-ui-mode', root.getAttribute('data-ui-mode') || 'pro');
      const charset = popupDocument.createElement('meta');
      charset.setAttribute('charset', 'utf-8');
      const viewport = popupDocument.createElement('meta');
      viewport.name = 'viewport';
      viewport.content = 'width=device-width, initial-scale=1';
      const stylesheet = popupDocument.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = new URL('styles.css', window.location.href).href;
      popupDocument.head.replaceChildren(charset, viewport, stylesheet);
      popupDocument.title = `${fileBasename(entry.path)} · ${t('changes.viewDiff')}`;
      const page = popupDocument.createElement('main');
      page.className = 'change-diff-page';
      const host = popupDocument.createElement('section');
      host.className = 'changes-preview change-diff-standalone';
      page.appendChild(host);
      popupDocument.body.replaceChildren(page);
      popup.focus();
      return { popup, host };
    } catch {
      try { popup.close(); } catch { /* ignore */ }
      return null;
    }
  }

  async function open(entry, sessionId = state.currentSession?.id, inlinePreview = null, still = id => state.currentSession?.id === id, embedded = false) {
    if (!sessionId) return;
    const standalone = embedded ? null : diffWindow(entry);
    const box = standalone?.host || inlinePreview;
    if (!box) return;
    box.classList.remove('hidden');
    // Clearing the preview or choosing another file detaches this request's loading note.
    const pending = el('div', 'cdiff-note muted', t('changes.loadingDiff'));
    box.replaceChildren(pending);
    if (!standalone && !embedded) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    let diff = null;
    try {
      diff = await api(`/api/checkpoints/diff?sessionId=${encodeURIComponent(sessionId)}&turnSeq=${Number(entry.turnSeq)}&entrySeq=${Number(entry.entrySeq)}${embedded?.review === false ? '' : '&review=1'}`);
    } catch (error) {
      pending.textContent = t('changes.diffLoadFailed') + apiErrText(error);
      return false;
    }
    if (pending.parentNode !== box || standalone?.popup.closed) return false;
    if (embedded && diff?.path !== entry.path) {
      pending.textContent = t('changes.revert.reason.peerChanged');
      return false;
    }
    pending.remove();
    paintInto(box, diff, entry, standalone, sessionId, still);
    return true;
  }

  function paintInto(box, diffData, entry, standalone, sessionId, still) {
    const head = el('div', 'cdiff-head');
    head.append(el('span', 'cdiff-name', fileBasename(entry.path)));
    if (entry.op !== 'delete') {
      const open = el('button', 'link-mini', t('changes.openCurrentFile'));
      open.onclick = () => openExternal({ ...entry, action: 'open' }, open, sessionId);
      head.append(open);
    }
    const close = el('button', 'link-mini', standalone ? t('common.close') : t('changes.collapse'));
    close.onclick = () => standalone ? standalone.popup.close() : box.classList.add('hidden');
    head.append(close);
    box.append(head);
    if (!diffData || diffData.ok === false) {
      box.append(el('div', 'cdiff-note muted', t('changes.diffUnavailable', {
        err: apiErrText(diffData && diffData.error) || t('common.unknown'),
      })));
      return;
    }
    if (diffData.skipped) {
      box.append(el('div', 'cdiff-note muted', t('changes.diffSkipped')));
      return;
    }
    if (diffData.beforeState === 'unavailable' || diffData.afterState === 'unavailable') {
      box.append(el('div', 'cdiff-note muted', t('changes.reviewRestore.unavailable')));
      return;
    }
    if (!diffData.isText) {
      const before = Number.isFinite(diffData.beforeBytes) ? fmtBytes(diffData.beforeBytes) : '—';
      const after = Number.isFinite(diffData.afterBytes) ? fmtBytes(diffData.afterBytes) : '—';
      box.append(el('div', 'cdiff-note muted', t('changes.diffBinary', { before, after })));
      if (diffData.op !== 'delete') {
        const open = el('button', 'mini', t('changes.openFileView'));
        open.onclick = () => {
          if (!still(sessionId)) return toast(t('changes.returnToSession'),'err');
          runTool('office_open', { path: entry.path });
        };
        box.append(open);
      }
      offerReview();
      return;
    }
    paintLineDiff(box, diffData);
    offerReview();
    function offerReview() {
    if (!diffData.reviewToken) return;
    const openReview = el('button','mini',t('changes.reviewRestore.open'));
    openReview.dataset.checkpointRestore = 'review';
    box.append(openReview);
    openReview.onclick = () => {
      openReview.remove();
      const review = el('section','cdiff-review');
      box.append(review);
      for (const [side,label] of [['after','changes.reviewRestore.current'],['before','changes.reviewRestore.historical']]) {
        review.append(el('h3','',t(label)));
        const state = diffData[side+'State'], bytes = diffData[side+'Bytes'];
        if (state === 'missing') review.append(el('p','muted',t('changes.reviewRestore.missing')));
        else {
          review.append(el('p','muted',t('changes.reviewRestore.bytes',{bytes})));
          if (diffData.isText) {
            const full = el('pre','cdiff-review-text',diffData[side]);
            full.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';   // 外框不滚动：不折行的话，长行右边那一截就看不到了
            review.append(full);
          }
        }
      }
      const confirm = el('button','danger',t(diffData.beforeState === 'missing' ? 'changes.reviewRestore.delete' : 'changes.reviewRestore.confirm'));
      confirm.dataset.checkpointRestore = 'confirm';
      review.append(el('p','',t('changes.reviewRestore.only',{path:entry.path})),confirm);
      confirm.onclick = async () => {
        if (!still(sessionId)) { confirm.disabled = true; toast(t('changes.reviewRestore.reload'),'err'); return; }
        confirm.disabled = true;
        try {
          const result = await api('/api/checkpoints/rollback',{method:'POST',body:JSON.stringify({
            sessionId,turnSeq:Number(entry.turnSeq),entrySeq:Number(entry.entrySeq),confirmReviewedRestore:true,reviewToken:diffData.reviewToken,
          })});
          const recovery = undoRecoveryMessage(result?.failed);
          if (!result?.ok || result.failed?.some(row => !row.partial)) {
            if (recovery) { review.append(el('p', '', recovery)); return; }
            throw Error();
          }
          toastKeptCopies(result.reverted);
          onRestored(sessionId, entry.turnSeq, result);
          const message = recovery || t('toast.rollbackDone', { p1: fileBasename(entry.path) });
          if (review.isConnected) review.replaceChildren(el('p', '', message));
          else toast(message, recovery ? 'err' : 'ok');
        } catch {
          review.append(el('p','',t('changes.reviewRestore.reload')));
        }
      };
    };
    }
  }

  return Object.freeze({ open, openExternal });
}

export function createArtifactChangesDomain({
  apiErrText = fallbackApiErrText,
  renderFilePreviewInto = async () => {},
  renewFilePreview = async () => {},
  runTool = async () => {},
  rollbackTurn = async () => {},
  onRollback = () => {},
  buildModal = () => ({ close() {} }),
} = {}) {
  const changeViews = new Set();
  // 恢复过一处之后，凡是摆着这条线程的「改动」都重取。
  const diffs = createDiffs({ apiErrText, runTool, onRestored(sessionId, turnSeq, result) {
    onRollback(sessionId, turnSeq, result);
    for (const view of changeViews) if (view.shows(sessionId)) view.load();
  } });
  const services = { apiErrText, renderFilePreviewInto, renewFilePreview, runTool, rollbackTurn, onRollback, buildModal, diffs };
  const artifactsView = place => createArtifactsView(services, place);
  const changesView = place => { const view = createChangesView(services, place); changeViews.add(view); return view; };

  // 工作台右栏那一处：线程就是中栏开着的那条。
  let galleryRead = 0;
  const workbench = {
    id: () => state.currentSession?.id || '',
    session: () => state.currentSession,
    async reload() {
      const held = state.currentSession, sessionId = held?.id, read = ++galleryRead;
      const result = await api(`/api/sessions/${sessionId}?view=transcript`);
      if (read === galleryRead && result?.session?.id === sessionId && state.currentSession === held) state.currentSession = result.session;
    },
  };
  const gallery = artifactsView({ list: () => $('artifactsList'), preview: () => $('artifactPreview'), thread: workbench });
  const changes = changesView({ list: () => $('changesList'), preview: () => $('changesPreview'), thread: workbench });

  function bindArtifactChanges() {
    const artifactRefresh = $('artifactsRefreshBtn');
    if (artifactRefresh) artifactRefresh.onclick = gallery.refresh;
    const changesRefresh = $('changesRefreshBtn');
    if (changesRefresh) changesRefresh.onclick = changes.load;
  }

  function refreshLocalizedArtifactChanges() {
    if (document.querySelector('.tool-tabs button.active')?.dataset.tab === 'artifacts') gallery.paint();
  }

  return Object.freeze({
    bindArtifactChanges,
    loadChanges: quiet => (quiet ? changes.follow() : changes.load()),   // quiet：一轮结束时的重读，开着的预览不动
    renderChanges: changes.render,
    openChangeDiff: diffs.open,
    refreshLocalizedArtifactChanges,
    renderArtifactsGallery: quiet => (quiet ? gallery.renew() : gallery.refresh()),
    artifactsView,
    changesView,
  });
}
