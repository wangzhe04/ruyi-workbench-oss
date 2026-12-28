'use strict';

import { t } from './i18n.js';
import { fileBasename } from './util.js';
import { cut } from './look-moves.js';
import { buildModal } from './modal.js';
import { popover, popoverAnchor, closePopover } from './popover.js';

// A receipt supplies a name. Only a matching journal entry can supply an undo.
export function sideFiles(pathKey, session, groups, journal = []) {
  const rows = new Map(), roots = new Map(), undone = new Map(), summarized = new Set();
  const put = (file, turn, source) => {
    if (typeof file?.path !== 'string' || !file.path) return;
    const root = roots.get(turn) || session?.cwd;
    const path = root && !/^(?:[a-z]:|[\\/])/i.test(file.path)
      ? root.replace(/[\\/]+$/, '') + '/' + file.path.replace(/^\.[\\/]/, '') : String(file.path);
    const key = pathKey(path), prior = rows.get(key);
    if (file.reverted) { undone.set(key, Math.max(undone.get(key) ?? -1, turn)); return; }
    if (prior && (prior.turn > turn || (prior.turn === turn && (prior.source > source ||
      (prior.source === source && prior.index > file.entrySeq))))) return;
    // A summary excludes temporary files. Its operation describes the whole turn, even if the last write was an edit.
    const summary = source === 1 ? file : prior?.turn === turn ? prior.summary : null;
    if (source === 2 && summarized.has(turn) && !summary && prior?.turn !== turn) return;
    const saved = source === 2 && Number.isSafeInteger(file.turnSeq) && Number.isSafeInteger(file.entrySeq) &&
      file.turnSeq >= 0 && file.entrySeq >= 0 && !file.skipped && !file.unsure && !file.unclear &&
      (summary?.entrySeq == null || summary.entrySeq === file.entrySeq) &&
      !summary?.unclear && !summary?.unsure && summary?.revertible !== false &&
      ['create', 'modify', 'delete'].includes(file.op);
    const op = summary?.op || file.op;
    rows.set(key, { key, path, turn, source, index: file.entrySeq, summary, entry: saved ? file : null, op,
      missing: op === 'delete' || file.currentBytes === null });
  };
  for (const msg of session?.messages || []) {
    const info = msg?.turnSummary;
    if (!info) continue;
    const turn = Number(info.turnSeq ?? msg.turnSeq) || 0;
    if (Array.isArray(info.filesChanged)) summarized.add(turn);
    if (info.cwd) roots.set(turn, info.cwd);
    if (Array.isArray(info.filesChanged)) for (const file of info.filesChanged) put(file, turn, 1);
    if (Array.isArray(info.artifacts)) for (const file of info.artifacts) if (file?.reverted) put(file, turn, 0);
  }
  for (const group of groups) for (const item of group.items) put(item, Number(group.turnSeq) || 0, 0);
  for (const file of journal) put(file, Number(file?.turnSeq) || 0, 2);
  return [...rows.values()].filter(row => !(undone.get(row.key) >= row.turn))
    .sort((a, b) => b.turn - a.turn);
}

const changed = row => row.op && row.op !== 'create';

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
  more.classList.add('look-more');
  more.setAttribute('aria-expanded', 'false');
  host.append(list, desk, foot);
  let seq = 0, selected = '', enlarged = null, files = [], owner = '', table = '', deferred = false;
  let busyOwner, currentUndo, currentPreview, lastSelection;
  const renewed = new WeakMap();
  const locked = () => busyOwner === owner || acts().activeTurns.has(owner) || Boolean(acts().sideSnapshot?.());
  function running(on) {
    busyOwner = on ? session()?.id : null;
    updateRestore();
  }
  function updateRestore() {
    if (!currentUndo) return;
    const busy = locked();
    currentUndo.hidden = busy;
    currentPreview.classList.toggle('is-running', busy);
  }
  const resize = globalThis.ResizeObserver ? new ResizeObserver(() => cut(list)) : null;
  resize?.observe(list);
  function clear() {
    ++seq;
    if (selected) lastSelection = { owner, selected };
    if (popoverAnchor() === more) closePopover();
    deferred = false;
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
    if (enlarged) { deferred = true; return; }
    const mine = ++seq, id = session()?.id, own = acts();
    more.textContent = t('common.more');
    if (!id || owner !== id) {
      list.replaceChildren(make('p', '', { role: 'status' }, t('common.loading')));
      desk.replaceChildren(); foot.replaceChildren(more);
    }
    if (owner !== id) selected = lastSelection && lastSelection.owner === id ? lastSelection.selected : '';
    owner = id;
    const still = () => mine === seq && session()?.id === id;
    const source = session();
    const cached = renewed.get(source), last = source?.messages?.at(-1);
    let talk = cached && cached.last === last && cached.cwd === source.cwd ? cached.talk : source, failed = false;
    if ((again || cached === null) && id) {
      try {
        const fresh = (await own.api('/api/sessions/' + encodeURIComponent(id) + '?view=transcript')).session;
        if (fresh?.id === id) talk = fresh;
        else failed = true;
      } catch (error) { failed = true; if (still() && !quiet) own.sorry(error); }
      if (!still()) return;
      if (!failed) renewed.set(source, { last, cwd: source.cwd, talk });
    }
    const [groups, journal] = id ? await Promise.all([own.artifactGroupsOf(talk).catch(() => own.results(talk)),
      own.api('/api/checkpoints?sessionId=' + encodeURIComponent(id)).catch(() => null)]) : [[], null];
    if (!still()) return;
    if (enlarged) { deferred = true; return; }
    if (id && !Array.isArray(journal?.entries)) failed = true;
    const rows = sideFiles(own.pathKey, talk, groups, failed ? [] : journal?.entries || []);
    count(rows.length);
    const next = JSON.stringify([id, failed, rows]);
    const preview = desk.firstElementChild;
    if (quiet && next === table && !preview?.querySelector('.cdiff-head, .cdiff-note')) {
      if (preview) await own.renewFilePreview(preview);
      if (still() && preview?.isConnected) pageText(preview, make);
      return;
    }
    table = next;
    const focus = document.activeElement, inside = host.contains(focus), scroll = list.scrollTop;
    const focusedPath = files.find(file => file.line === focus)?.key;
    const action = focus?.dataset?.action, reading = desk.contains(focus), top = desk.scrollTop;
    files = rows;
    list.replaceChildren();
    if (failed) list.append(make('p', '', { role: 'status' }, t('look.side.noHistory')));
    if (!rows.length && !failed) list.append(make('p', '', { role: 'status' }, t('look.side.empty')));
    const made = rows.filter(row => !changed(row)), edits = rows.filter(changed);
    const names = new Set(), repeated = new Set();
    for (const row of rows) {
      const name = fileBasename(row.key);
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
    for (const group of [made, edits]) {
      if (!group.length) continue;
      if (made.length && edits.length) list.append(make('h3', '', {}, t(group === edits ? 'look.side.edited' : 'look.side.made')));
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
    select(current || made[0] || edits[0], current ? top : 0);
    if (current && !focusedPath && !quiet) current.line.scrollIntoView?.({ block: 'nearest' });
    if (inside) {
      const target = files.find(row => row.key === focusedPath)?.line || (reading && desk.firstElementChild) ||
        [...foot.children].find(link => link.dataset.action === action && action) || (focus === more && more);
      (target || list.querySelector('[aria-current]') || more).focus({ preventScroll: true });
    }
  }
  function select(row, top = 0) {
    selected = row?.key || '';
    for (const item of files) {
      if (item === row) item.line.setAttribute('aria-current', 'true');
      else item.line.removeAttribute('aria-current');
    }
    desk.replaceChildren(); foot.replaceChildren(more); desk.scrollTop = 0; currentUndo = currentPreview = null;
    if (!row) return;
    const own = acts(), id = owner;
    const { path, entry } = row, label = fileBasename(path);
    const preview = make('div', 'look-preview', { id: 'lookPreview', role: 'region', 'aria-label': label, tabindex: '0', 'aria-busy': 'true' });
    if (/\.docx$/i.test(label)) preview.classList.add('is-document');
    const still = () => session()?.id === id && selected === row.key && files.includes(row) && preview.isConnected;
    desk.append(preview);
    currentPreview = preview;
    const canRestore = () => still() && !locked();
    const compare = changed(row) && entry && own.isTextishPath(path);
    const action = (key, fn) => {
      const link = button(key, () => { if (still()) fn(link); });
      link.dataset.action = key;
      foot.insertBefore(link, more);
      return link;
    };
    const open = !row.missing && action('file.open', () => own.revealArtifact(path, 'open', id));
    if (open) open.classList.add('look-primary');
    if (entry) {
      currentUndo = action('changes.revert', link => {
        if (canRestore()) own.confirmChange(entry, path, link, id, canRestore);
      });
      updateRestore();
    }
    if (!row.missing) action('look.side.reveal', () => own.revealArtifact(path, 'select', id));
    if (!row.missing || compare) action('look.side.large', () => {
      const place = desk.scrollTop;
      enlarged = buildModal({ title: label, body: preview, size: 'large', extraClass: 'dynamic look-enlarged',
        onCancel: () => {
          enlarged = null;
          if (still()) { desk.append(preview); desk.scrollTop = place; }
          if (deferred) { deferred = false; load(true, true); }
        } });
    });
    async function read() {
      if (compare) {
        await own.openChangeDiff(entry, id, preview, canRestore, true);
        if (still() && preview.querySelector('.cdiff-line.add, .cdiff-line.del')) {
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
