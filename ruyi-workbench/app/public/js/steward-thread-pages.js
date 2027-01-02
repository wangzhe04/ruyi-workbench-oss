// The pages of the steward's column (155, 3.2): the workbench has a panel for the results of a thread, and the column opens
// the same one for the thread it shows. "Overview" is the column as it was. A card that waits for an answer stays above
// every page.
//
//   thread    { id(), session(), live(), reload(), failed(), compose() } of the thread in the column, asked anew every time
//   page      what a page draws into its own part of index.html, given by the owner of that content:
//             { refresh(), clear(text), fromEnd? }
//   moved     told which page is shown, whenever that changes
//
// A page is drawn when it is opened and when the thread has moved on, never behind the overview. Nothing of a thread stays
// when the column goes to another one: the buttons on these pages act (undo, restore), and they must never stand under the
// name of a thread they do not belong to.
import { getLocale, t } from './i18n.js';

export const THREAD_PAGES = Object.freeze(['overview', 'process', 'artifacts', 'changes']);

export function createThreadPages({ byId, thread, moved = () => {} }) {
  const pages = new Map();
  let shown = 'overview', owner = '', drawn = '', places = new Map();
  const tabs = () => [...(byId('stewardDrawerPages')?.querySelectorAll('[role="tab"]') || [])];
  const scroller = () => byId('stewardDrawerPages')?.parentElement;
  // What a page rests on: another turn, more words, a turn that ended. The same thread at rest is not drawn twice.
  function stamp() {
    const session = thread.session();
    return JSON.stringify([thread.id(), shown, getLocale(), session?.turnSeq, session?.updatedAt, session?.messages?.length, thread.live()]);
  }
  function paint() {
    const drawer = byId('stewardDrawer'), body = byId('stewardDrawerPage');
    if (shown === 'overview') delete drawer.dataset.page; else drawer.dataset.page = shown;
    for (const tab of tabs()) {
      const on = tab.dataset.page === shown;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on) body?.setAttribute('aria-labelledby', tab.id);
    }
    if (!body) return;
    body.hidden = shown === 'overview';
    for (const part of body.children) part.hidden = part.dataset.page !== shown;
    moved(shown);
  }
  // A thread that is not read yet, or could not be read, has no page: the page says so.
  function draw() {
    if (shown === 'overview') return;
    const read = Boolean(thread.session()), now = read ? stamp() : JSON.stringify([thread.id(), shown, getLocale(), thread.failed()]);
    if (now === drawn) return;
    drawn = now;
    if (read) pages.get(shown)?.refresh();
    else pages.get(shown)?.clear(t(thread.failed() ? 'threadPages.unread' : 'stewardShell.drawer.loading'));
  }
  // Every page keeps its place. What was said last is at the end, so that page opens there.
  function place() {
    const box = scroller();
    if (box) places.set(shown, pages.get(shown)?.fromEnd && box.scrollHeight - box.scrollTop - box.clientHeight < 48 ? undefined : box.scrollTop);
  }
  function show(page) {
    if (!THREAD_PAGES.includes(page) || !thread.id()) return false;
    const other = shown !== page, box = scroller();
    if (other) place();
    shown = page;
    paint();
    draw();
    if (other && box) box.scrollTop = places.get(page) ?? (pages.get(page)?.fromEnd ? box.scrollHeight : 0);
    return true;
  }
  // Every repaint of the column passes here. Another thread starts with its overview.
  function sync() {
    if (owner !== thread.id()) {
      owner = thread.id(); drawn = ''; shown = 'overview'; places = new Map();
      for (const page of pages.values()) page.clear();
      paint();
    }
    draw();
  }
  function bind() {
    for (const tab of tabs()) {
      tab.onclick = () => show(tab.dataset.page);
      tab.onkeydown = event => {
        const all = tabs(), at = all.indexOf(tab);
        const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const target = all[(next + all.length) % all.length];
        show(target.dataset.page);
        target.focus();
      };
    }
    paint();
  }
  // What the running turn says at this moment, under the messages of "process": the words and the tool, as text. When the turn
  // ends the finished message stands there instead. Somebody who reads further up keeps the place.
  function live(now) {
    const list = byId('stewardProcessList'); let row = list?.parentElement?.querySelector('.thread-live');
    if (!list || !now) { row?.remove(); return; }
    if (!row) {
      row = document.createElement('div'); row.className = 'message assistant thread-live';
      for (const cls of ['steward-drawer-acting', 'bubble live-plain']) row.appendChild(document.createElement('div')).className = cls;
      list.after(row);
    }
    const box = scroller(), atEnd = shown === 'process' && box && box.scrollHeight - box.scrollTop - box.clientHeight < 48;
    row.firstChild.textContent = now.acting; row.lastChild.textContent = now.text;
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  return Object.freeze({ bind, show, sync, live, set: (name, page) => { pages.set(name, page); }, current: () => shown });
}

// The result panel of the workbench (artifact-changes.js) in the column: `views` makes one for the nodes and the thread it is
// given. `transcript` draws the messages with the renderer of the workbench, for reading (thread-transcript.js).
export function mountResultPages(pages, { byId, thread, views, transcript, openWorks }) {
  const place = (list, preview) => ({ list: () => byId(list), preview: () => byId(preview), thread });
  const artifacts = views.artifactsView(place('stewardArtifactsList', 'stewardArtifactPreview'));
  const changes = views.changesView(place('stewardChangesList', 'stewardChangesPreview'));
  if (transcript) pages.set('process', { fromEnd: true, refresh: () => drawProcess(byId, thread, transcript), clear: text => transcript.clear(byId('stewardProcessList'), text) });
  pages.set('artifacts', { refresh: artifacts.follow, clear: artifacts.clear });
  pages.set('changes', { refresh: changes.follow, clear: changes.clear });
  const on = (id, handler) => { const node = byId(id); if (node) node.onclick = handler; };
  on('stewardArtifactsRefreshBtn', artifacts.refresh);
  on('stewardChangesRefreshBtn', changes.load);
  on('stewardArtifactsWorksBtn', openWorks);
}

// The newest words are at the end. Somebody who reads further up keeps the place.
function drawProcess(byId, thread, transcript) {
  const host = byId('stewardProcessList'), scroller = byId('stewardDrawerPages')?.parentElement, session = thread.session();
  if (!host || !session) return;
  const first = !host.querySelector('[data-message-key]'), atEnd = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
  transcript.paint(host, session, { running: thread.live(), atEnd });
  if (scroller && (first || atEnd)) scroller.scrollTop = scroller.scrollHeight;
}
