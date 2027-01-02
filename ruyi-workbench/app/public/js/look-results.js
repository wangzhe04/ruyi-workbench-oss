'use strict';

import { t } from './i18n.js';
import { absolute, summaryChanges, summaryPathKey, summarySources } from './artifact-changes.js';
import { fileBasename, toast } from './util.js';
import { confirmDanger } from './confirm-panel.js';
import { cut } from './look-moves.js';
import { apiErrorInfo } from './net.js';
import { buildModal } from './modal.js';
import { popover, popoverAnchor, closePopover } from './popover.js';

// The files of one answer in the order in which its words name them: the report before the table it was made from. What is not named comes behind, in the order in which it was written.
export function byMention(words, files, pathOf = file => file.path) {
  const names = files.map(file => fileBasename(String(pathOf(file) || ''))), at = new Map(); let left = String(words || '');
  for (const name of [...new Set(names)].sort((a, b) => b.length - a.length)) {   // the longer ones first: 「合并.csv」 is not meant by 「新合并.csv」
    const place = name ? left.indexOf(name) : -1; at.set(name, place < 0 ? Infinity : place);
    if (place >= 0) left = left.replaceAll(name, '\0'.repeat(name.length));
  }
  return files.map((file, i) => ({ file, i, place: at.get(names[i]) })).sort((a, b) => (a.place === b.place ? a.i - b.i : a.place - b.place)).map(one => one.file);
}

// A file mentioned in a reply supplies a name. Only a matching checkpoint can supply an undo.
export function sideFiles(session, groups, journal = []) {
  const rows = new Map(), sources = new Map(), removed = new Map(), undone = new Map(), summarized = new Set();
  const changes = [];
  function put(file, turn, source) {
    if (typeof file?.path !== 'string' || !file.path) return;
    const path = sources.get(turn)?.(file.path) || file.path;
    const key = summaryPathKey(path), prior = rows.get(key), change = turn + ':' + key;
    if (file.reverted) {
      if (file.op === 'create' || source === 'artifact' && !['modify', 'delete'].includes(undone.get(change)))
        removed.set(key, Math.max(removed.get(key) ?? -1, turn));
      if (source === 'summary') undone.set(change, file.op);
      return;
    }
    if (undone.has(change) || removed.get(key) >= turn) return;
    if ((source === 'artifact' && prior) || prior?.turn > turn) return;
    const same = prior?.turn === turn;
    const summary = source === 'summary' ? file : same ? prior.summary : null;
    // A beforeNative baseline is inserted before edits with smaller IDs. Follow journal order
    // for linked summaries. Only unnumbered summaries need the fallback for unordered edits.
    const linked = source === 'journal' && summary?.entrySeq != null;
    if (same && prior.index != null && !linked && !prior.entry?.beforeNative &&
        (file.entrySeq == null || Number(prior.index) > Number(file.entrySeq))) return;
    // A summary leaves out temporary files. Keep its operation even when the last write was an edit.
    if (source === 'journal' && summarized.has(turn) && !summary) return;
    const unlocated = !absolute(path);
    const matches = linked && /^\d+$/.test(summary.entrySeq) && Number(summary.entrySeq) === file.entrySeq;
    const saved = source === 'journal' && absolute(file.path) && Number.isSafeInteger(file.turnSeq) && Number.isSafeInteger(file.entrySeq) &&
      file.turnSeq >= 0 && file.entrySeq >= 0 && !file.skipped && !file.unsure && !file.unclear &&
      (!linked || matches) &&
      !summary?.unclear && !summary?.unsure && !summary?.partlyReverted && summary?.revertible !== false &&
      ['create', 'modify', 'delete'].includes(file.op);
    // A stored summary can point to the remaining entry but still describe the operation just undone.
    const restored = matches && (summary.op === 'delete' && file.op === 'modify' && file.currentBytes != null ||
      summary.op === 'modify' && file.op === 'delete' && file.currentBytes === null);
    const op = restored ? file.op : summary?.op || file.op;
    rows.set(key, { key, path, turn, index: file.entrySeq, summary, entry: saved ? file : null, op, unlocated,
      missing: op === 'delete' || file.currentBytes === null });
  }
  for (const msg of session?.messages || []) {
    const info = msg?.turnSummary;
    if (!info) continue;
    const turn = Number(info.turnSeq ?? msg.turnSeq) || 0;
    sources.set(turn, summarySources(info, msg.toolCalls).sourcePath);
    if (Array.isArray(info.filesChanged)) {
      summarized.add(turn);
      for (const file of summaryChanges(info.filesChanged, sources.get(turn)).values()) {
        if (file?.reverted) put(file, turn, 'summary');
        else changes.push([file, turn]);
      }
    }
    if (Array.isArray(info.artifacts)) for (const file of info.artifacts) if (file?.reverted) put(file, turn, 'artifact');
  }
  // A relative tool argument may precede its reverted absolute receipt.
  for (const [file, turn] of changes) put(file, turn, 'summary');
  for (const file of journal) put(file, Number(file?.turnSeq) || 0, 'journal');
  for (const group of groups) for (const item of group.items) put(item, Number(group.turnSeq) || 0, 'artifact');
  // The latest entry selects the file. Its first before-image is what a whole-file undo restores.
  for (const file of journal) {
    const row = rows.get(summaryPathKey(file?.path));
    if (!row?.entry || row.turn !== file.turnSeq) continue;
    if (file.path !== row.path || file.skipped || file.unsure || file.unclear || file.undoPending || file.kept ||
        !Number.isSafeInteger(file.entrySeq) || file.entrySeq < 0 || !['create', 'modify', 'delete'].includes(file.op)) row.blocked = true;
    if (!row.first || (row.summary?.entrySeq == null && !row.first.beforeNative && row.first.entrySeq > file.entrySeq)) row.first = file;
  }
  const turns = new Map(), said = new Map();
  for (const row of rows.values()) if (!(removed.get(row.key) >= row.turn)) { if (!turns.has(row.turn)) turns.set(row.turn, []); turns.get(row.turn).push(row); }
  for (const msg of session?.messages || []) if (msg?.role === 'assistant' && typeof msg.content === 'string') said.set(Number(msg.turnSummary?.turnSeq ?? msg.turnSeq) || 0, msg.content);
  return [...turns].sort(([a], [b]) => b - a).flatMap(([turn, files]) => byMention(said.get(turn), files));
}

const changed = row => row.op && row.op !== 'create';

// What a thread has made, from one source: the list and the number on its word both read this (the number said 1 while the list held 2).
export async function readSide(own, id, talk) {
  const [groups, journal] = await Promise.all([
    own.artifactGroupsOf(talk).catch(() => own.results(talk)),
    id ? own.api('/api/checkpoints?sessionId=' + encodeURIComponent(id)).catch(() => null) : null,
  ]);
  return { groups, journal };
}
// The number while the list is shut. The history of the files is a long read for the server, so a talk without a single tool does not ask for it, and the works
// (HyperLink, Motion) are asked for only where one of their tools was used. Answers null when something could not be read: that is no number to keep.
const callsOf = message => [...(message?.toolCalls || []), ...(message?.segments || []).filter(step => step?.type === 'tool')];
export async function countSide(own, talk) {
  const messages = talk.messages || [], calls = messages.flatMap(callsOf);
  // A turn that broke off before its answer may have written files as well.
  const silent = !calls.length && messages.every((message, i) => message?.role === 'user' ? messages[i + 1]?.role === 'assistant' : !message?.checkpoints?.length && !message?.turnSummary?.filesChanged?.length);
  const [{ groups, journal }, works] = await Promise.all([
    readSide(own, silent ? '' : talk.id, talk),
    calls.some(call => /(^|__)(hyperlink|motion|media)/.test(call?.name)) ? countWorks(own, talk.id) : 0,
  ]);
  return works === null || !silent && !Array.isArray(journal?.entries) ? null : sideFiles(talk, groups, journal?.entries || []).length + works;
}
// As look-works.js counts them for the head of the list.
async function countWorks(own, sessionId) {
  try {
    const [{ collectSeries }, data] = await Promise.all([import('./hyperlink-versions.js'),
      own.api('/api/hyperlink/project', { method: 'POST', body: JSON.stringify({ series: true, threadOnly: true, limit: 1, action: 'library', sessionId }) })]);
    return data?.ok ? collectSeries(data.series.filter(work => work?.here === true)).works.length : 0;
  } catch (error) { return [403, 404].includes(error?.status) || /^rlink\.(disabled|home|changed)$/.test(apiErrorInfo(error).code) ? 0 : null; }   // switched off, or not for this thread: there are none
}

function sameComparison(row, fresh) {
  const a = row.entry, b = fresh?.entry;
  return b && fresh.op === row.op && fresh.first === b &&
    a.path === b.path && a.turnSeq === b.turnSeq && a.entrySeq === b.entrySeq &&
    a.kept === b.kept && a.undoPending === b.undoPending &&
    a.ts === b.ts && a.op === b.op && a.currentBytes === b.currentBytes;
}

// A plain text page break is explicit. Leave structured pages and tables to the file preview renderer.
export function pageText(host, make) {
  const text = host.querySelector('.fp-body');
  if (!text) return;
  const pages = text.textContent.split('\f');
  if (pages.length <= 1 || pages.length > 200) return;
  text.replaceWith(...pages.map((page, i) => make('section', 'look-page', {},
    make('pre', 'fp-body', {}, page), make('span', 'look-page-no', {}, (i + 1) + ' / ' + pages.length))));
}

export function resultBook({ make, button, acts, session, detail, count }) {
  const host = make('div', 'look-book'), list = make('div', 'look-index'), desk = make('div', 'look-desk'),
    foot = make('div', 'look-actions'), more = button('common.more', menu);
  more.classList.add('look-side-more');
  more.setAttribute('aria-expanded', 'false');
  host.append(list, desk, foot);
  let seq = 0, selected = '', enlarged = null, files = [], owner = '', table = '', deferred = false;
  let busyOwner, currentUndo, currentPreview, lastSelection, checking = false, remote = false, revision = 0;
  const renewed = new WeakMap();
  let works, life, folder, fileCount = 0, filesReady = false;
  function loadWorks(id, cwd) {
    if (life && folder === cwd) { works?.refresh(); return; }
    life?.abort();
    works = null;
    folder = cwd;
    if (!id) return;
    life = new AbortController();
    const { signal } = life;
    const current = () => !signal.aborted && owner === id && session()?.id === id && session()?.cwd === cwd;
    const query = async (action, params, stop) => {
      if (!current()) throw new DOMException('', 'AbortError');
      const bounded = AbortSignal.any([stop || signal, AbortSignal.timeout(15000)]);
      const data = await acts().api('/api/hyperlink/project', { method: 'POST', signal: bounded, cache: 'no-store',
        body: JSON.stringify({ ...params, action, sessionId: id }) });
      if (!data?.ok) throw Object.assign(Error(), { detail: data });
      return data;
    };
    import('./look-works.js').then(({ mountWorks }) => {
      if (!current()) return;
      works = mountWorks({ host, make, button, sessionId: id, current, query, signal,
        report: n => count(fileCount + n), running: () => busyOwner === id || acts().activeTurns.has(id) });
      if (filesReady) works.files(fileCount);
      works.refresh();
    }).catch(error => { if (current()) acts().sorry(error); });
  }
  const locked = () => checking || remote || busyOwner === owner || acts().activeTurns.has(owner) || Boolean(acts().sideSnapshot?.());
  function running(on) {
    if (on && busyOwner !== session()?.id) ++revision;
    const wasRunning = busyOwner === owner;
    busyOwner = on ? session()?.id : null;
    if (wasRunning !== (busyOwner === owner)) works?.refresh();
    updateRestore();
  }
  function updateRestore() {
    if (!currentPreview) return;
    const busy = locked();
    if (currentUndo) currentUndo.hidden = busy;
    currentPreview.classList.toggle('is-running', busy);
  }
  function retireReview() {
    currentUndo?.remove();
    currentPreview.querySelector('[data-checkpoint-restore]')?.replaceWith(
      make('p', 'muted', { role: 'status' }, t('changes.reviewRestore.reload')));
  }
  const resize = globalThis.ResizeObserver ? new ResizeObserver(() => cut(list)) : null;
  resize?.observe(list);
  function clear() {
    ++seq;
    life?.abort();
    works = life = null;
    fileCount = 0;
    filesReady = false;
    if (selected) lastSelection = { owner, selected };
    if (popoverAnchor() === more) closePopover();
    deferred = checking = remote = false;
    enlarged?.cancel();
    selected = owner = table = ''; files = []; currentUndo = currentPreview = null;
    list.replaceChildren(); desk.replaceChildren(); foot.replaceChildren();
  }
  function menu() {
    popover(more, close => {
      const links = make('div', 'look-links');
      links.append(button('common.refresh', () => { close(); load(true); }));
      for (const tab of ['artifacts', 'changes']) links.append(button('tool.' + tab, () => { close(); detail(tab); }));
      return links;
    }, { onOpen: node => { more.setAttribute('aria-expanded', 'true'); node.querySelector('button').focus(); },
      onClose: () => more.setAttribute('aria-expanded', 'false') });
  }
  async function load(again = false, quiet = false) {
    checking = true;
    updateRestore();
    const mine = ++seq, id = session()?.id, own = acts();
    more.textContent = t('common.more');
    if (!id || owner !== id) {
      list.replaceChildren(make('p', '', { role: 'status' }, t('common.loading')));
      desk.replaceChildren(); foot.replaceChildren(more);
    }
    if (owner !== id) selected = lastSelection && lastSelection.owner === id ? lastSelection.selected : '';
    owner = id;
    loadWorks(id, session()?.cwd);
    const still = () => mine === seq && session()?.id === id;
    const source = session();
    const cached = renewed.get(source), last = source?.messages?.at(-1);
    let talk = cached && cached.last === last && cached.cwd === source.cwd ? cached.talk : source, failed = false;
    // Check for turns in other windows even while the enlarged comparison stays in place.
    if ((again || enlarged || cached === null) && id) {
      try {
        const response = await own.api('/api/sessions/' + encodeURIComponent(id) + '?view=transcript');
        if (!still()) return;
        if (response.session?.id === id) { talk = response.session; remote = response.resumable?.live === true; }
        else failed = true;
      } catch (error) { failed = true; if (still() && !quiet) own.sorry(error); }
      if (!still()) return;
      if (!failed) renewed.set(source, { last, cwd: source.cwd, talk, remote });
    } else remote = cached?.talk === talk && cached?.remote === true;
    const needsJournal = !enlarged || files.some(row => row.key === selected && row.entry && changed(row));
    const { groups, journal } = !id ? { groups: [], journal: null } : !enlarged ? await readSide(own, id, talk)
      : { groups: [], journal: needsJournal ? await own.api('/api/checkpoints?sessionId=' + encodeURIComponent(id)).catch(() => null) : null };
    if (!still()) return;
    checking = false;
    if (id && !Array.isArray(journal?.entries)) failed = true;
    if (enlarged) {
      deferred = true;
      const row = files.find(file => file.key === selected);
      if (row?.entry && changed(row) && row.first === row.entry) {
        const fresh = !failed && sideFiles(talk, [], journal.entries).find(file => file.key === selected);
        if (!sameComparison(row, fresh)) { row.retired = true; retireReview(); }
      }
      updateRestore();
      return;
    }
    const rows = sideFiles(talk, groups, failed ? [] : journal?.entries || []);
    fileCount = rows.length;
    filesReady = true;
    if (works) works.files(fileCount); else count(fileCount);
    const next = JSON.stringify([id, failed, rows]);
    const preview = desk.firstElementChild;
    if (quiet && next === table && !preview?.querySelector('.cdiff-head, .cdiff-note')) {
      updateRestore();
      if (preview) await own.renewFilePreview(preview);
      if (still() && preview?.isConnected) pageText(preview, make);
      return;
    }
    table = next;
    const focus = document.activeElement, inside = list.contains(focus) || desk.contains(focus) || foot.contains(focus), scroll = list.scrollTop;
    const focusedPath = files.find(file => file.line === focus)?.key;
    const action = focus?.dataset?.action, reading = desk.contains(focus), top = desk.scrollTop;
    files = rows;
    list.replaceChildren();
    if (failed) list.append(make('p', '', { role: 'status' }, t('look.side.noHistory')));
    if (!rows.length && !failed) list.append(make('p', '', { role: 'status' }, t('look.side.empty')));
    const sections = [
      { heading: 'look.side.made', group: rows.filter(row => row.op === 'create') },
      { heading: 'look.side.edited', group: rows.filter(changed) },
      { heading: 'hl.file.others', group: rows.filter(row => !row.op) },
    ].filter(section => section.group.length);
    const names = new Set(), repeated = new Set();
    for (const row of rows) {
      const name = fileBasename(row.key);
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
    for (const { heading, group } of sections) {
      if (sections.length > 1) list.append(make('h3', '', {}, t(heading)));
      for (const row of group) {
        const name = repeated.has(fileBasename(row.key)) ? row.path : fileBasename(row.path);
        const line = make('button', 'look-word look-file', { type: 'button', title: row.path, 'aria-label': row.path, 'aria-controls': 'lookPreview' },
          make('span', 'look-cut', { 'data-name': name }, name));
        if (row.op === 'delete') {
          line.append(make('span', '', {}, t('changes.op.delete')));
          line.setAttribute('aria-label', row.path + ' ' + t('changes.op.delete'));
        }
        row.line = line;
        line.onclick = () => select(row);
        list.append(line);
      }
    }
    cut(list);
    list.scrollTop = scroll;
    const current = rows.find(row => row.key === selected);
    // Keep the player connected while replacing the list and its actions. It checks for a new
    // version without releasing the playable copy.
    const player = quiet && current && preview?.querySelector('ruyi-reference') ? preview : null;
    select(current || sections[0]?.group[0], current ? top : 0, player);
    if (current && !focusedPath && !quiet) current.line.scrollIntoView?.({ block: 'nearest' });
    if (inside && !(player && reading)) {
      const target = files.find(row => row.key === focusedPath)?.line || (reading && desk.firstElementChild) ||
        [...foot.children].find(link => link.dataset.action === action && action) || (focus === more && more);
      (target || list.querySelector('[aria-current]') || more).focus({ preventScroll: true });
    }
  }
  function select(row, top = 0, retained = null) {
    selected = row?.key || '';
    for (const item of files) {
      if (item === row) item.line.setAttribute('aria-current', 'true');
      else item.line.removeAttribute('aria-current');
    }
    if (!retained) { desk.replaceChildren(); desk.scrollTop = 0; }
    foot.replaceChildren(more); currentUndo = currentPreview = null;
    if (!row) return;
    const own = acts(), id = owner;
    const { path, entry } = row, label = fileBasename(path);
    const preview = retained || make('div', 'look-preview', { id: 'lookPreview', role: 'region', 'aria-label': label, tabindex: '0', 'aria-busy': 'true' });
    if (/\.docx$/i.test(label)) preview.classList.add('is-document');
    const still = () => session()?.id === id && selected === row.key && files.includes(row) && preview.isConnected;
    if (!retained) desk.append(preview);
    currentPreview = preview;
    if (row.unlocated) {
      preview.append(make('p', '', {}, t('changes.pathOriginUnknown')));
      preview.setAttribute('aria-busy', 'false');
      return;
    }
    const canRestore = () => still() && !row.retired && !locked();
    const compare = changed(row) && entry && own.isTextishPath(path);
    const undoable = row.first && !row.blocked && row.summary && ['create', 'modify', 'delete'].includes(row.op) &&
      (entry.currentBytes === undefined || (entry.currentBytes === null) === (row.op === 'delete')) &&
      (row.op === 'create') === (row.first.op === 'create') && (row.op === 'delete') === (entry.op === 'delete');
    const action = (key, fn) => {
      const link = button(key, () => { if (still()) fn(link); });
      link.dataset.action = key;
      foot.insertBefore(link, more);
      return link;
    };
    const open = !row.missing && action('file.open', () => own.revealArtifact(path, 'open', id));
    if (open) open.classList.add('look-primary');
    if (undoable) {
      currentUndo = action('changes.revert', async link => {
        if (link.disabled || !canRestore()) return;
        const at = seq, before = revision;
        const bodyKey = row.op === 'create' ? row.first.tool === 'turn_baseline' ? 'changes.revert.confirm.createKept' : 'changes.revert.confirm.create'
          : row.op === 'delete' && row.first === entry ? 'changes.revert.confirm.delete' : 'look.side.undoFile';
        if (!await confirmDanger({ titleKey: 'changes.revert.confirmTitle', okKey: 'changes.revert', bodyKey,
          bodyParams: { path, turn: row.turn } })) return;
        if (at !== seq || before !== revision || !canRestore()) return toast(t('changes.reviewRestore.reload'), 'err');
        await own.rollbackTurn(row.turn, entry.entrySeq, link, path, id);
      });
      currentUndo.disabled = !!compare;
    } else if (row.summary) foot.insertBefore(make('span', 'muted', {}, t('look.side.noUndo')), more);
    updateRestore();
    if (!row.missing) action('look.side.reveal', () => own.revealArtifact(path, 'select', id));
    if (!row.missing || compare) action('look.side.large', () => {
      const place = desk.scrollTop;
      enlarged = buildModal({ title: label, body: preview, size: 'large', extraClass: 'dynamic look-enlarged',
        onCancel: () => {
          enlarged = null;
          if (still()) { desk.append(preview); desk.scrollTop = place; }
          if (deferred || checking) { deferred = false; load(true, true); }
        } });
    });
    if (retained) { void own.renewFilePreview(preview); return; }
    async function read() {
      if (compare) {
        // Reviewed restore consumes one checkpoint. A comparison spanning several must use the file action.
        const matched = await own.openChangeDiff(undoable ? row.first : entry, id, preview, canRestore, { review: row.first === entry });
        if (!still()) return;
        if (row.retired) retireReview();
        if (currentUndo) currentUndo.disabled = !matched;
        if (preview.querySelector('.cdiff-line.add, .cdiff-line.del')) {
          foot.prepend(make('p', 'look-legend', {}, t('look.side.legend')));
          const delta = preview.querySelector('.cdiff-delta')?.textContent;
          if (delta && row.op !== 'delete') {
            let meta = row.line.querySelector('.look-delta');
            if (!meta) { meta = make('span', 'look-delta'); row.line.append(meta); }
            meta.textContent = delta;
            row.line.setAttribute('aria-label', row.path + ' ' + delta);
            cut(row.line);
          }
        }
      } else if (row.missing) preview.append(make('p', '', {}, t('look.side.missing')));
      else {
        await own.renderFilePreviewInto(preview, path, { sessionId: id });
        if (!still()) return;
        // Use the renderer's localized application name. The action itself stays below the page.
        const original = preview.querySelector('.file-preview-head button');
        if (original) { open.textContent = original.textContent; original.remove(); }
        if (preview.querySelector('.fp-body-wrap[role="region"]')) {
          preview.removeAttribute('tabindex'); preview.removeAttribute('role'); preview.removeAttribute('aria-label');
        }
        pageText(preview, make);
      }
      if (still()) {
        preview.setAttribute('aria-busy', 'false');
        if (top) desk.scrollTop = top;
      }
    }
    void read().catch(error => {
      if (!still()) return;
      preview.setAttribute('aria-busy', 'false');
      preview.replaceChildren(make('p', '', { role: 'status' }, t('file.preview.unavailable')));
      own.sorry(error);
    });
  }
  return { host, clear, load, running, invalidate: () => { if (session()) renewed.set(session(), null); },
    destroy: () => { resize?.disconnect(); clear(); } };
}
