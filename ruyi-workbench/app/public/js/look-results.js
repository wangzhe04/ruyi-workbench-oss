'use strict';

import { t } from './i18n.js';
import { fileBasename, pathKey } from './util.js';
import { cut } from './look-moves.js';
import { buildModal } from './modal.js';
import { popover, popoverAnchor, closePopover } from './popover.js';

// A receipt supplies a name. Only a matching journal entry can supply an undo.
export function sideFiles(session, groups, journal = []) {
  const rows = new Map(), roots = new Map(), undone = new Map();
  const put = (file, turn, source) => {
    if (!file?.path) return;
    const root = roots.get(turn) || session?.cwd;
    const path = root && !/^(?:[a-z]:|[\\/])/i.test(file.path)
      ? root.replace(/[\\/]+$/, '') + '/' + file.path.replace(/^\.[\\/]/, '') : String(file.path);
    const key = pathKey(path), prior = rows.get(key);
    if (file.reverted) { undone.set(key, Math.max(undone.get(key) ?? -1, turn)); return; }
    if (prior && (prior.turn > turn || (prior.turn === turn && (prior.source > source ||
      (prior.source === source && prior.entry?.entrySeq > file.entrySeq))))) return;
    const entry = source === 2 && Number.isSafeInteger(file.turnSeq) && Number.isSafeInteger(file.entrySeq) &&
      file.turnSeq >= 0 && file.entrySeq >= 0 && !file.skipped && !file.unclear ? file : null;
    rows.set(key, { key, path, turn, source, entry, op: file.op, missing: file.op === 'delete' || file.currentBytes === null });
  };
  for (const msg of session?.messages || []) {
    const info = msg?.turnSummary;
    if (!info) continue;
    const turn = Number(info.turnSeq) || 0;
    if (info.cwd) roots.set(turn, info.cwd);
    for (const file of info.filesChanged || []) put(file, turn, 1);
    for (const file of info.artifacts || []) if (file?.reverted) put(file, turn, 0);
  }
  for (const group of groups) for (const item of group.items) put(item, Number(group.turnSeq) || 0, 0);
  for (const file of journal) put(file, Number(file?.turnSeq) || 0, 2);
  return [...rows.values()].filter(row => !(undone.get(row.key) >= row.turn))
    .sort((a, b) => b.turn - a.turn);
}

const changed = row => row.op === 'modify' || row.op === 'delete';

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
  host.append(list, desk, foot);
  let seq = 0, selected = '', enlarged = null, files = [], owner = '', table = '';
  const resize = globalThis.ResizeObserver ? new ResizeObserver(() => cut(list)) : null;
  resize?.observe(list);
  function clear() {
    ++seq;
    if (popoverAnchor() === more) closePopover();
    enlarged?.cancel();
    selected = owner = table = ''; files = [];
    list.replaceChildren(); desk.replaceChildren(); foot.replaceChildren();
  }
  function menu() {
    popover(more, close => {
      const links = make('div', 'look-links');
      links.append(button('common.refresh', () => { close(); load(true); }));
      for (const tab of ['artifacts', 'changes']) links.append(button('tool.' + tab, () => { close(); detail(tab); }));
      return links;
    }, { onOpen: node => node.querySelector('button').focus() });
  }
  async function load(again = false) {
    const mine = ++seq, id = session()?.id, own = acts();
    if (!id || owner !== id) {
      list.replaceChildren(make('p', '', { role: 'status' }, t('common.loading')));
      desk.replaceChildren(); foot.replaceChildren(more);
    }
    owner = id;
    const still = () => mine === seq && session()?.id === id;
    let talk = session(), failed = false;
    if (again && id) {
      try { talk = (await own.api('/api/sessions/' + encodeURIComponent(id) + '?view=transcript')).session || talk; }
      catch (error) { if (still()) own.sorry(error); }
      if (!still()) return;
    }
    const [groups, journal] = id ? await Promise.all([own.artifactGroupsOf(talk),
      own.api('/api/checkpoints?sessionId=' + encodeURIComponent(id)).catch(() => { failed = true; return null; })]) : [[], null];
    if (!still()) return;
    const rows = sideFiles(talk, groups, journal?.entries || []);
    count(rows.length);
    const next = JSON.stringify([id, failed, rows]);
    if (!again && next === table) return;
    table = next;
    const focus = list.contains(document.activeElement), scroll = list.scrollTop;
    files = rows;
    list.replaceChildren();
    if (failed) list.append(make('p', '', { role: 'status' }, t('look.side.noHistory')));
    if (!rows.length) list.append(make('p', '', { role: 'status' }, t('tool.artifacts.empty')));
    const made = rows.filter(row => !changed(row)), edits = rows.filter(changed);
    const names = new Set(), repeated = new Set();
    for (const row of rows) {
      const name = fileBasename(row.key);
      if (names.has(name)) repeated.add(name);
      names.add(name);
    }
    for (const group of [made, edits]) {
      if (!group.length) continue;
      if (edits.length) list.append(make('h3', '', {}, t(group === edits ? 'look.side.edited' : 'look.side.made')));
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
    select(rows.find(row => row.key === selected) || made[0] || edits[0]);
    if (focus) (list.querySelector('[aria-current]') || more).focus({ preventScroll: true });
  }
  function select(row) {
    selected = row?.key || '';
    for (const item of files) {
      if (item === row) item.line.setAttribute('aria-current', 'true');
      else item.line.removeAttribute('aria-current');
    }
    desk.replaceChildren(); foot.replaceChildren(more); desk.scrollTop = 0;
    if (!row) return;
    const own = acts(), id = owner, still = () => session()?.id === id && selected === row.key && files.includes(row);
    const { path, entry } = row, label = fileBasename(path);
    const preview = make('div', 'look-preview', { id: 'lookPreview', role: 'region', 'aria-label': label, tabindex: '0' });
    desk.append(preview);
    const compare = changed(row) && entry && own.isTextishPath(path);
    if (compare) {
      own.openChangeDiff(entry, id, preview, still, true);
    } else if (row.missing) {
      preview.append(make('p', '', {}, t('look.side.missing')));
    } else {
      own.renderFilePreviewInto(preview, path, { sessionId: id, open: false }).then(() => pageText(preview, make));
    }
    const action = (key, fn) => {
      const link = button(key, () => { if (still()) fn(link); });
      foot.insertBefore(link, more);
      return link;
    };
    if (!row.missing) action('file.open', () => own.revealArtifact(path, 'open', id)).classList.add('look-primary');
    if (entry && !own.activeTurns.has(id)) action('changes.revert', link => own.confirmChange(entry, path, link, id, () => {
      if (still()) load(true);
    }));
    if (!row.missing) action('look.side.reveal', () => own.revealArtifact(path, 'select', id));
    if (!row.missing || compare) action('look.side.large', () => {
      enlarged = buildModal({ title: label, body: preview, size: 'large', extraClass: 'dynamic look-enlarged',
        onCancel: () => { enlarged = null; if (still()) desk.append(preview); } });
    });
  }
  return { host, clear, load, destroy: () => { resize?.disconnect(); clear(); } };
}
