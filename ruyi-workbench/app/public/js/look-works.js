import { t, tCount } from './i18n.js';
import { toast } from './util.js';
import { refRun, rows, runId } from './hyperlink-core.js';
import { collectSeries } from './hyperlink-versions.js';
import { change, editionTitle } from './hyperlink-collection.js';
import { howFar, nameOf } from './hyperlink-making.js';
import { openHyperLinkProject, workbenchThread } from './hyperlink-open.js';
import { againDraft, canRepeat, causeText, whyDraft } from './work-causes.js';
import { workMedia } from './look-work-media.js';
import { workLine } from './look-work-line.js';

export function mountWorks({ host, make, button, sessionId, current, query, report, signal, running }) {
  const shelf = make('section','look-works',{ 'aria-label': t('works.title') });
  const tabs = make('div','look-work-tabs'), works = button('works.title', () => switchPage(false));
  const files = button('tool.files', () => switchPage(true));
  tabs.append(works,files);
  host.prepend(tabs,shelf);
  shelf.hidden = tabs.hidden = true;
  let fileCount = 0, onFiles = false, count = 0, present = false, page, selected, modal;
  let timer, request = 0, snapshot, stamp, progress, state = {}, top = 0;
  const alive = () => !signal.aborted && current();
  const focus = node => node?.focus({ preventScroll: true });
  function layout() {
    tabs.hidden = !present || !fileCount || !!selected;
    shelf.hidden = !present || onFiles;
    works.setAttribute('aria-pressed',String(!onFiles));
    files.setAttribute('aria-pressed',String(onFiles));
    host.classList.toggle('has-works',!shelf.hidden);
    host.classList.toggle('has-work-detail',!!selected);
    report(count);
  }
  function switchPage(toFiles) {
    onFiles = toFiles;
    state = {};
    render();
    focus(toFiles ? files : works);
  }
  function draft(text) {
    if (!alive()) return;
    state.dismissed = true;
    const input = workbenchThread()?.draft(text);
    if (input) focus(input);
    else toast(t('hl.draftBusy'),'warn');
  }
  function enlarge(options,origin) {
    if (!alive() || modal) return;
    page?.abort();
    modal = openHyperLinkProject(options);
    modal?.onClose(() => {
      modal = null;
      if (!alive()) return;
      render(origin);
      refresh();
    });
  }
  function waiting(row) {
    const name = nameOf(row), card = make('div','look-work-job',{ 'data-run': row.run });
    const go = button('hl.making.record', () => enlarge({ run: row.run, history: true },row.run));
    go.title = t('hl.making.record');
    go.replaceChildren(make('span','look-work-progress',{ role: 'status' },howFar(row)),make('strong','',{},name));
    card.append(go);
    if (row.canStop && row.kind === 'running' && row.state !== 'cancelling') {
      const stop = button('look.work.stop', () => draft(t('look.work.stopDraft',{ name, job: row.jobId })));
      stop.title = t('look.work.askStop',{ name });
      stop.setAttribute('aria-label',stop.title);
      card.append(stop);
    }
    return card;
  }
  function failure(row) {
    const name = nameOf(row), repeat = canRepeat(row);
    const line = make('div','look-work-failed',{ 'data-run': row.run });
    const why = button('hl.making.record', () => enlarge({ run: row.run, history: true },row.run));
    why.textContent = name + ' · ' + causeText(row);
    why.title = why.textContent;
    line.append(why);
    if (row.able) {
      const retry = button(repeat ? 'hl.making.again' : 'hl.making.why', () => draft((repeat ? againDraft : whyDraft)(row,name)));
      retry.setAttribute('aria-label',t(repeat ? 'hl.making.again_named' : 'hl.making.why_named',{ name }));
      line.append(retry);
    }
    return line;
  }
  function render(origin) {
    if (modal || !alive()) return;
    const active = document.activeElement, restore = shelf.contains(active) || origin;
    const previous = origin || active.closest?.('[data-ref],[data-run]')?.dataset;
    const scroll = shelf.scrollTop;
    page?.abort();
    shelf.replaceChildren();
    const { groups, byRef, making, failed, more } = snapshot;
    const v = byRef.get(selected);
    if (!v) selected = null;
    if (!fileCount || !present) onFiles = false;
    layout();
    if (shelf.hidden) return;
    page = new AbortController();
    const options = { sessionId, query, current: alive, signal: page.signal, refresh, title: (item,row) => editionTitle(item,row || media.row(item)) };
    const media = workMedia(options);
    const reference = workLine({ ...options, make, button, groups, media, state });
    const title = options.title;
    const version = item => t('hl.versions.one',{ n: item.version });
    const chosen = item => item.group.chosen === item ? t('hl.versions.chosen') : '';
    const cards = new Map();
    function open(item) {
      if (!alive()) return;
      if (!selected) top = shelf.scrollTop;
      const versionChange = item && selected;
      selected = item?.ref;
      state = {};
      render(item ? versionChange ? 'version' : 'back' : v.ref);
    }
    function card(item,detail) {
      const group = item.group;
      const node = button('works.title', () => open(item));
      node.classList.add('look-work-card');
      node.dataset.ref = item.ref;
      cards.set(item.ref,node);
      const frame = make('span','look-work-face',{},media.picture(item,detail ? null : node));
      if (!detail && group.versions.length > 1) frame.append(make('span','look-work-count',{},t('hl.versions.count',{ n: group.versions.length })));
      node.replaceChildren(frame);
      if (detail) {
        node.append(make('strong','',{},version(item)));
        if (v === item) node.setAttribute('aria-current','true');
        if (item.source?.group === group) node.append(make('span','',{},t('hl.versions.from',{ n: item.source.version })));
        if (change(item)) node.append(make('span','',{},change(item)));
      } else {
        node.append(make('span','look-work-name',{},String(group.number) + ' ',make('strong','look-work-title',{},title(item))));
        node.dataset.number = String(group.number);
      }
      if (chosen(item)) node.append(make('span','look-work-chosen',{},'✓ ' + chosen(item)));
      node.title = item.work?.said || title(item);
      return node;
    }
    const grid = make('div','look-work-grid');
    let target;
    if (v) {
      const back = button('hl.versions.back', () => open(null));
      back.id = 'lookWorkBack';
      back.classList.add('look-work-back');
      const large = button('look.side.large', () => enlarge({ run: refRun(v.ref), piece: { ref: v.ref, profile: v.profile, sha256: v.sha256 } },'large'));
      const delivery = make('div','look-work-take'), view = make('div','look-work-player');
      const heading = make('h3','',{},[v.group.number,title(v),version(v),chosen(v)].filter(Boolean).join(' '));
      shelf.append(make('div','look-work-tools',{},back,large),make('div','look-work-tools',{},heading,delivery));
      if (change(v)) shelf.append(make('p','',{},change(v)));
      shelf.append(view,make('h4','',{},t('hl.versions.story')));
      if (v.work?.said && v.work.said !== change(v)) shelf.append(make('p','muted',{},t('hl.name.said',{ said: v.work.said })));
      grid.append(...v.group.versions.map(item => card(item,true)));
      shelf.append(grid);
      void media.show(v,view,delivery);
      target = origin === 'large' ? large : origin === 'version' ? cards.get(v.ref) : back;
    } else {
      for (const g of groups) grid.append(card(g.cover,false));
      for (const row of making) grid.append(waiting(row));
      shelf.append(grid);
      if (failed.length) shelf.append(make('h4','',{},tCount('hl.making.failed',failed.length + more)),...failed.map(failure));
      if (more) {
        const all = button('hl.making.record', () => enlarge({ history: true },'history'));
        all.textContent = tCount('hl.making.failedMore',more);
        shelf.append(all);
      }
      const id = previous?.ref || previous;
      target = cards.get(byRef.get(id)?.group.cover.ref) || [...shelf.querySelectorAll('[data-run]')].find(node => node.dataset.run === (previous?.run || previous))?.firstChild;
    }
    reference(v);
    shelf.scrollTop = origin ? v ? 0 : top : scroll;
    if (restore) {
      focus(target || shelf.querySelector('button'));
      target?.scrollIntoView({ block: 'nearest' });
    }
  }
  async function refresh() {
    clearTimeout(timer);
    if (!alive() || modal) return;
    const mine = ++request;
    try {
      const data = await query('library',{ series: true, threadOnly: true, limit: 1 },signal);
      if (!alive() || mine !== request || modal) return;
      const index = (Array.isArray(data.series) ? data.series : []).filter(v => v?.here === true);
      const making = rows(data.making,16).filter(row => runId(row?.run));
      const failed = rows(data.failed,8).filter(row => runId(row?.run));
      const more = data.failedMore || 0, next = JSON.stringify(index), status = JSON.stringify([making,failed,more]);
      if (stamp !== next) {
        const { works: groups, byRef } = collectSeries(index);
        snapshot = { groups, byRef, making, failed, more };
        count = groups.length;
        present = !!(count || making.length || failed.length);
        stamp = next;
        progress = status;
        render();
      } else if (progress !== status) {
        progress = status;
        const jobs = list => JSON.stringify(list.map(({ progress, stage, queue, updated, ...job }) => job));
        const sameJobs = jobs(making) === jobs(snapshot.making) &&
          JSON.stringify([failed,more]) === JSON.stringify([snapshot.failed,snapshot.more]);
        Object.assign(snapshot,{ making, failed, more });
        present = !!(count || making.length || failed.length);
        if (!selected && !onFiles && sameJobs) {
          const labels = shelf.querySelectorAll('.look-work-progress');
          making.forEach((row,i) => { labels[i].textContent = howFar(row); });
        } else if (!selected) render();
      }
    } catch { /* The file list remains available when the project is unavailable. */ }
    if (alive() && mine === request && (snapshot?.making.length || running())) timer = setTimeout(refresh,4000);
  }
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    page?.abort();
    tabs.remove();
    shelf.remove();
    host.classList.remove('has-works','has-work-detail');
  },{ once: true });
  return { refresh, files(n) { fileCount = n; if (onFiles && !n) render(); else layout(); } };
}
