// The pages of the steward's column (155, 3.2): the workbench has a panel for the results of a thread, and the column opens
// the same one for the thread it shows. "Overview" is the column as it was. A card that waits for an answer stays above
// every page.
//
//   thread    { id(), session(), live(), reload() } of the thread in the column, asked anew every time
//   page      what a page draws into its own part of index.html: { refresh() }, given by the owner of that content
//
// A page is drawn when it is opened and when the thread has moved on, never behind the overview.
export const THREAD_PAGES = Object.freeze(['overview', 'process', 'artifacts', 'changes']);

export function createThreadPages({ byId, thread }) {
  const pages = new Map();
  let shown = 'overview', owner = '', drawn = '';
  const tabs = () => [...(byId('stewardDrawerPages')?.querySelectorAll('[role="tab"]') || [])];
  // What a page rests on: another turn, more words, a turn that ended. The same thread at rest is not drawn twice.
  function stamp() {
    const session = thread.session();
    return JSON.stringify([thread.id(), shown, session?.turnSeq, session?.updatedAt, session?.messages?.length, thread.live()]);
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
  }
  function draw() {
    if (shown === 'overview' || !thread.session()) return;
    const now = stamp();
    if (now === drawn) return;
    drawn = now;
    pages.get(shown)?.refresh();
  }
  function show(page) {
    if (!THREAD_PAGES.includes(page) || !thread.id()) return false;
    const moved = shown !== page, scroller = byId('stewardDrawerPages')?.parentElement;
    shown = page;
    paint();
    if (moved && scroller) scroller.scrollTop = 0;
    draw();
    return true;
  }
  // Every repaint of the column passes here. Another thread starts with its overview.
  function sync() {
    if (owner !== thread.id()) { owner = thread.id(); drawn = ''; shown = 'overview'; paint(); }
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
  return Object.freeze({ bind, show, sync, set: (name, page) => { pages.set(name, page); }, current: () => shown });
}

// The result panel of the workbench (artifact-changes.js) in the column: `views` makes one for the nodes and the thread it is
// given. `transcript` draws the messages with the renderer of the workbench, for reading (thread-transcript.js).
export function mountResultPages(pages, { byId, thread, views, transcript, openWorks }) {
  const place = (list, preview) => ({ list: () => byId(list), preview: () => byId(preview), thread });
  const artifacts = views.artifactsView(place('stewardArtifactsList', 'stewardArtifactPreview'));
  const changes = views.changesView(place('stewardChangesList', 'stewardChangesPreview'));
  if (transcript) pages.set('process', { refresh: () => drawProcess(byId, thread, transcript) });
  pages.set('artifacts', { refresh: artifacts.paint });
  pages.set('changes', { refresh: changes.load });
  const on = (id, handler) => { const node = byId(id); if (node) node.onclick = handler; };
  on('stewardArtifactsRefreshBtn', artifacts.refresh);
  on('stewardChangesRefreshBtn', changes.load);
  on('stewardArtifactsWorksBtn', openWorks);
}

// The newest words are at the end. Somebody who reads further up keeps the place.
function drawProcess(byId, thread, transcript) {
  const host = byId('stewardProcessList'), scroller = byId('stewardDrawerPages')?.parentElement, session = thread.session();
  if (!host || !session) return;
  const fresh = host.dataset.sessionId !== session.id, atEnd = scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 48;
  host.dataset.sessionId = session.id;
  transcript.paint(host, session, { running: thread.live() });
  if (scroller && (fresh || atEnd)) scroller.scrollTop = scroller.scrollHeight;
}
