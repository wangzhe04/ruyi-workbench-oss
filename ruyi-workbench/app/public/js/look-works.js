import { getLocale, t, tCount } from './i18n.js';
import { toast } from './util.js';
import { buildModal } from './modal.js';
import { apiErrorInfo } from './net.js';
import { date } from './hyperlink-controls.js';
import { kindOf, sizeOf } from './hyperlink-cards.js';
import { refRun, rows, runId } from './hyperlink-core.js';
import { collectSeries } from './hyperlink-versions.js';
import { change, editionRow, editionTitle } from './hyperlink-collection.js';
import { howFar, nameOf } from './hyperlink-making.js';
import { openHyperLinkProject, workbenchThread } from './hyperlink-open.js';
import { againDraft, canRepeat, causeText, whyDraft } from './work-causes.js';
import { workMedia } from './look-work-media.js';
import { draftsOf } from './composer-drafts.js';
import { describeWork } from './work-reference.js';
import { motionExamples } from './look-work-start.js';

function storyOf(v,grid,make,button,enlarge) {
  const history = button('hl.versions.story', () => show(false)), details = button('chat.details', () => show(true));
  const story = make('div','look-work-story'), facts = make('div','look-work-facts');
  const record = button('hl.making.record', () => enlarge({ run: refRun(v.ref), history: true },'record'));
  const info = make('p','muted'), taken = make('p'), quote = make('p','muted');
  facts.append(info,record,taken);
  story.append(quote,grid);
  function describe(item,row) {
    const said = item.group.versions[0].work?.said;
    quote.hidden = !said || said === change(item);
    if (!quote.hidden) quote.textContent = t('hl.name.said',{ said });
    taken.hidden = !item.fileName;
    if (!taken.hidden) taken.textContent = t('hl.versions.taken',{ file:item.fileName });
    info.textContent = [date(item.at),row && sizeOf(row),row?.frames && t('hl.frames',{ n: row.frames })].filter(Boolean).join(' · ');
  }
  function show(on) {
    history.setAttribute('aria-pressed',String(!on));
    details.setAttribute('aria-pressed',String(on));
    story.hidden = on;
    facts.hidden = !on;
  }
  show(false);
  return { nodes: [make('div','look-work-sections',{},history,details),story,facts], record, show, describe };
}

function focusRemaining(host,input) {
  for (const control of host.querySelectorAll('button,input,select,textarea,a[href]')) {
    if (control.disabled || control.closest('[hidden],[inert],[aria-disabled="true"]')) continue;
    control.focus({ preventScroll:true });
    if (document.activeElement === control) return;
  }
  input?.focus({ preventScroll:true });
}

function reviseCards(grid,cards,versions,card) {
  const refs = new Set(versions.map(item => item.ref));
  for (const [ref,node] of cards) if (!refs.has(ref)) {
    node.remove();
    cards.delete(ref);
  }
  versions.forEach((item,i) => {
    const node = card(item,true), at = grid.children[i];
    if (node !== at) grid.insertBefore(node,at || null);
  });
}

const shelfText = key => t('look.shelf.' + key);
const fold = value => String(value || '').normalize('NFKC').trim().toLowerCase();
const mediaType = item => item.profile === 'motion' ? 'motion' : kindOf(item);
const mediaLabel = kind => t(kind === 'motion' ? 'hl.module.motion' : 'hl.kind.' + kind);

// The cover can be an older chosen version. Search and recency belong to the whole work.
function shelfEntry(group) {
  let updated = 0;
  const words = [group.name,mediaLabel(mediaType(group))];
  for (const item of group.versions) {
    updated = Math.max(updated,item.at || 0,item.namedAt || 0,item.takenAt || 0);
    words.push(item.work?.name,item.work?.said,item.work?.change,item.fileName);
  }
  return { group, updated, words:fold(words.join(' ')) };
}

function dateWindow(period) {
  const d = new Date();
  const day = offset => new Date(d.getFullYear(),d.getMonth(),d.getDate() - offset).getTime();
  if (period === 'today') return [day(0),day(-1)];
  if (period === 'yesterday') return [day(1),day(0)];
  if (period === 'week') return [day(6),day(-1)];
  return [0,Infinity];
}

function jobProgress(label,row) {
  label.textContent = howFar(row);
  if (!(row.progress > 0 && row.progress <= 1) || row.state === 'cancelling' || row.queue) return;
  const bar = document.createElement('progress');
  bar.setAttribute('aria-hidden','true');
  bar.value = row.progress;
  label.append(bar);
}

function shelfTools(make,button,apply,expand,chosenFilter) {
  const input = make('input','look-shelf-query',{ type:'search', autocomplete:'off', placeholder:shelfText('search'),
    'aria-label':shelfText('search'), 'aria-keyshortcuts':'/' });
  const wide = button('look.shelf.expand',expand);
  wide.setAttribute('aria-haspopup','dialog');
  wide.classList.add('look-shelf-expand');
  const choice = (key,values) => {
    const select = make('select','look-shelf-' + key,{ 'aria-label':shelfText(key) });
    for (const [value,label] of values) select.append(make('option','',{ value },label));
    select.value = values[0][0];
    select.onchange = apply;
    return select;
  };
  const kind = choice('kind',[['all',shelfText('anyKind')],...['motion','audio','image','video','model','text','data'].map(k => [k,mediaLabel(k)])]);
  const periods = ['anyDate','today','yesterday','week'];
  const period = choice('period',periods.map(k => [k,shelfText(k)]));
  const dates = make('div','look-shelf-dates',{ role:'group','aria-label':shelfText('period') });
  const updateDates = () => {
    for (const node of dates.children) node.setAttribute('aria-pressed',String(node.dataset.date === period.value));
  };
  for (const key of periods) {
    const node = button('look.shelf.' + key,() => { period.value = key; apply(); });
    node.dataset.date = key;
    dates.append(node);
  }
  const order = choice('order',['number','recent','name','versions'].map(k => [k,shelfText(k)]));
  const facets = make('div','look-shelf-facets',{},kind,period,order);
  const count = make('span','look-shelf-count',{ role:'status','aria-atomic':'true' });
  const clear = button('look.shelf.reset',reset);
  clear.classList.add('look-shelf-reset');
  const summary = make('div','look-shelf-summary',{},count);
  const row = make('div','look-shelf-row',{},input,wide);
  const root = make('div','look-shelf-tools',{ role:'search','aria-label':shelfText('title') },row,facets,summary);
  input.oninput = e => { if (!e.isComposing) apply(); };
  input.addEventListener('compositionend',apply);
  input.addEventListener('keydown',e => {
    if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape' && input.value) {
      e.preventDefault(); input.value = ''; apply();
    } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
      const matches = root.parentNode.querySelectorAll('.look-work-card');
      e.preventDefault();
      if (e.key === 'Enter' && matches.length === 1) matches[0].click();
      else matches[0]?.focus();
    }
  });
  function reset() {
    input.value = '';
    chosenFilter.value = 'all';
    kind.value = 'all';
    period.value = 'anyDate';
    order.value = 'number';
    apply();
    input.focus();
  }
  function results(index,chosen) {
    updateDates();
    const term = fold(input.value), number = /^#(\d+)$/.exec(term);
    const [from,to] = dateWindow(period.value);
    const match = (item,at) => (kind.value === 'all' || mediaType(item) === kind.value) &&
      (period.value === 'anyDate' || at >= from && at < to);
    // Never sort the catalogue itself. Its numbers are also used in conversation and in saved drafts.
    const entries = index.filter(({group:g,updated,words}) => (!chosen || g.chosen) && match(g,updated) &&
      (number ? g.number === Number(number[1]) : !term || String(g.number) === term || words.includes(term)));
    if (order.value === 'recent') entries.sort((a,b) => b.updated - a.updated);
    if (order.value === 'versions') entries.sort((a,b) => b.group.versions.length - a.group.versions.length);
    if (order.value === 'name') {
      const collator = new Intl.Collator(getLocale(),{ numeric:true,sensitivity:'base' });
      entries.sort((a,b) => collator.compare(a.group.name,b.group.name));
    }
    const narrowed = !!term || kind.value !== 'all' || period.value !== 'anyDate';
    const job = row => !chosen && !number && match(row,row.updated || row.at || 0) && (!term || fold(nameOf(row)).includes(term));
    count.textContent = narrowed || chosen ? t('look.shelf.count',{ shown:entries.length,total:index.length }) : '';
    if (!narrowed && !chosen) clear.remove();
    else if (!clear.parentNode) summary.append(clear);
    return { entries, job, narrowed };
  }
  return { root, wide, input, facets, row, dates, results };
}

// Use the rendered column count in both the three-column panel and the resizable gallery.
function browseCards(grid,input) {
  grid.setAttribute('role','group');
  grid.setAttribute('aria-label',shelfText('title'));
  grid.addEventListener('keydown',e => {
    if (e.isComposing || e.keyCode === 229 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const cards = [...grid.querySelectorAll('.look-work-card')], index = cards.indexOf(e.target);
    if (index < 0) return;
    if (e.key === '/') { e.preventDefault(); input.focus(); return; }
    const columns = getComputedStyle(grid).gridTemplateColumns?.split(' ').length || 3;
    const next = { ArrowLeft:index-1, ArrowRight:index+1, ArrowUp:index-columns, ArrowDown:index+columns,
      Home:0, End:cards.length-1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    // Clamp to a shorter next row, but never jump sideways when already on the last one.
    if (e.key === 'ArrowDown' && Math.floor(index / columns) === Math.floor((cards.length - 1) / columns)) return;
    if (e.key === 'ArrowUp' && next < 0) input.focus();
    else cards[Math.min(cards.length-1,Math.max(0,next))]?.focus();
  });
}

function jobCards(make,button,enlarge,draft) {
  function waiting(row) {
    const name = nameOf(row), card = make('div','look-work-job',{ 'data-run': row.run });
    const go = button('hl.making.record', () => enlarge({ run: row.run, history: true },row.run));
    go.title = t('hl.making.record');
    const progress = make('span','look-work-progress',{ role: 'status' });
    if (row.kind === 'running') progress.append(make('i','hl-sign',{ 'data-sign': 'run','aria-hidden':'true' }));
    const label = make('span','look-work-percent');
    jobProgress(label,row);
    progress.append(label);
    go.replaceChildren(progress,make('strong','',{ title: name },name));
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
    why.replaceChildren(make('strong','',{},name),make('span','',{},causeText(row)));
    why.title = name + ' · ' + causeText(row);
    line.append(why);
    if (row.able) {
      const retry = button(repeat ? 'hl.making.again' : 'hl.making.why', () => draft((repeat ? againDraft : whyDraft)(row,name)));
      retry.setAttribute('aria-label',t(repeat ? 'hl.making.again_named' : 'hl.making.why_named',{ name }));
      line.append(retry);
    }
    return line;
  }
  return { waiting, failure };
}

const version = item => t('hl.versions.one',{ n: item.version });
const chosen = item => item.group.chosen === item ? t('hl.versions.chosen') : '';

function workCardRenderer({ make, button, open, cards, media, mediaKey, title, current }) {
  function card(item,detail,updated) {
    const group = item.group;
    const node = cards.get(item.ref) || button('works.title');
    node.onclick = () => open(item);
    node.classList.add('look-work-card');
    node.classList.remove('look-work-revision');
    node.dataset.ref = item.ref;
    cards.set(item.ref,node);
    const frame = detail && node.firstElementChild && node.dataset.sha256 === (item.sha256 || '')
      ? node.firstElementChild : make('span','look-work-face',{},media.picture(mediaKey(item),detail ? null : node));
    node.dataset.sha256 = item.sha256 || '';
    if (!detail && group.versions.length > 1) frame.append(make('span','look-work-count',{},t('hl.versions.count',{ n: group.versions.length })));
    node.replaceChildren(frame);
    if (detail) {
      node.append(make('strong','',{},version(item)));
      if (current() === item) node.setAttribute('aria-current','true');
      if (item.source?.group === group) {
        node.classList.add('look-work-revision');
        node.append(make('span','',{},t('hl.versions.from',{ n: item.source.version })));
      }
      if (change(item)) node.append(make('span','',{},change(item)));
      if (item.source && item.work?.said && item.work.said !== change(item)) node.append(make('span','',{},t('hl.name.said',{ said: item.work.said })));
    } else {
      node.append(make('span','look-work-name',{},make('strong','look-work-title',{},title(item))));
      node.dataset.number = String(group.number);
      node.dataset.version = String(item.version);
      node.dataset.kind = mediaType(group);
      if (group.versions.length > 1) node.setAttribute('aria-description',[version(item),item.work?.said].filter(Boolean).join(' · '));
      const when = date(updated);
      node.append(make('span','look-shelf-meta',{},make('span','look-work-number',{},'#' + group.number),
        make('span','',{},mediaLabel(node.dataset.kind)),
        ...(when ? [make('span','look-shelf-date',{},when)] : [])));
    }
    if (chosen(item)) node.append(make('span','look-work-chosen',{},'✓ ' + chosen(item)));
    node.title = [title(item),item.work?.said].filter(Boolean).join(' · ');
    return node;
  }
  return card;
}

export function mountWorks({ host, make, button, sessionId, current, query, report, signal, running }) {
  const input = document.getElementById('promptInput'), drafts = draftsOf(input);
  const shelf = make('section','look-works',{ 'aria-label': t('works.title'), 'data-session-id':sessionId });
  const tabs = make('div','look-work-tabs'), works = button('works.title', () => switchPage(false));
  const files = button('tool.files', () => switchPage(true));
  const filter = make('select','look-work-filter',{ 'aria-label': t('works.title') });
  const retry = button('hl.retry', () => { if (retry.getAttribute('aria-disabled') !== 'true') refresh(); });
  const error = make('div','look-work-error',{ role: 'status' },make('span','',{},t('look.work.unavailable')),retry);
  tabs.append(works,files,filter);
  host.prepend(error,tabs,shelf);
  shelf.hidden = tabs.hidden = error.hidden = true;
  let fileCount, onFiles = false, count = 0, present = false, page, selected, modal, onlyChosen = false;
  let timer, request, snapshot, stamp, progress, gallery, top = 0;
  const alive = () => !signal.aborted && current();
  const focus = node => node?.focus({ preventScroll: true });
  const first = () => !present && fileCount === 0 && snapshot?.start === true;
  const all = () => tCount('look.work.all',count);
  const tools = shelfTools(make,button,applyFilters,expand,filter);
  filter.onchange = applyFilters;
  function applyFilters() {
    onlyChosen = filter.value === 'chosen';
    page?.list?.();
    shelf.scrollTop = 0;
  }
  // The gallery borrows the actual shelf. Its search, lazy posters and selected version stay in one place.
  function expand() {
    if (gallery || !alive() || selected) return;
    const body = make('div','look-shelf-wide');
    const before = shelf.scrollTop;
    gallery = buildModal({ title:shelfText('title'), body, extraClass:'look-shelf-overlay', onCancel() {
      gallery = null;
      tools.dates.remove();
      tools.root.prepend(tools.row);
      tabs.append(filter);
      tabs.after(shelf);
      tools.wide.hidden = false;
      shelf.scrollTop = before;
    } });
    tools.wide.hidden = true;
    gallery.backdrop.querySelector('.modal-head button').before(tools.row);
    tools.facets.prepend(tools.dates,filter);
    body.append(shelf,make('div','look-shelf-keys',{},shelfText('keys')));
    shelf.scrollTop = 0;
  }
  function prompt(key) {
    if (host.dataset.workBox === key) return;
    host.dataset.workBox = key;
    document.dispatchEvent(new Event('ruyi:work-box'));
  }
  function layout() {
    if (!present || selected || onFiles) gallery?.cancel();
    works.hidden = files.hidden = !fileCount;
    filter.hidden = !count || onFiles;
    tabs.hidden = !present || !!selected || (!fileCount && !count);
    shelf.hidden = (!present && !first()) || onFiles;
    works.setAttribute('aria-pressed',String(!onFiles));
    files.setAttribute('aria-pressed',String(onFiles));
    host.classList.toggle('has-works',!shelf.hidden);
    host.classList.toggle('has-work-detail',!!selected);
    prompt(shelf.hidden || snapshot?.byRef.get(selected)?.limited ? '' : first() ? 'look.work.example' : selected ? 'look.work.edit' : 'look.work.find');
    report(count);
  }
  function switchPage(toFiles) {
    onFiles = toFiles;
    render();
    focus(toFiles ? files : works);
  }
  function draft(text,editing = false) {
    if (!alive()) return;
    gallery?.cancel();
    const workRef = editing && drafts?.line.read(sessionId,input.value);
    if (editing && (!workRef || snapshot.byRef.get(workRef.ref) !== snapshot.byRef.get(selected))) return toast(t('look.work.otherDraft'),'warn');
    const box = workbenchThread()?.draft(text,{ job: !editing && !first(), workRef });
    if (box) focus(box);
    else toast(t('hl.draftBusy'),'warn');
  }
  function enlarge(options,origin) {
    if (!alive() || modal) return;
    gallery?.cancel();
    modal = openHyperLinkProject(options);
    if (!modal) return;
    page?.abort();
    // Let the dialog return focus before replacing its trigger. A draft can also take focus.
    modal.onClose(() => queueMicrotask(() => {
      modal = null;
      if (!alive()) return;
      render(shelf.contains(document.activeElement) ? origin : undefined);
      refresh();
    }));
  }
  const { waiting, failure } = jobCards(make,button,enlarge,draft);
  function render(origin) {
    if (modal || !alive()) return;
    const active = document.activeElement, restore = shelf.contains(active) || origin;
    const onControl = tools.root.contains(active);
    const previous = origin || active.closest?.('[data-ref],[data-run]')?.dataset;
    const scroll = shelf.scrollTop;
    page?.abort();
    shelf.replaceChildren();
    const { groups, byRef, failed, more } = snapshot;
    let v = byRef.get(selected);
    if (!v) selected = null;
    if (!fileCount || !present) onFiles = false;
    filter.replaceChildren(make('option','',{ value: 'all' },all()),make('option','',{ value: 'chosen' },t('hl.versions.only')));
    filter.value = onlyChosen ? 'chosen' : 'all';
    layout();
    if (shelf.hidden || first()) {
      if (first()) shelf.append(motionExamples(make,button,draft));
      if (restore) focusRemaining(host,input);
      return;
    }
    page = new AbortController();
    const panel = page, playing = v, mediaKey = item => item === v ? playing : item;
    const options = { sessionId, query, current: alive, signal: page.signal, refresh, title: (item,row) => editionTitle(item,row || media.row(mediaKey(item))) };
    const media = workMedia({ ...options, currentVersion: () => v, autoplay: origin === 'back' || origin === 'version', edit: text => draft(text,true) });
    const reference = { ...options, open:v, groups, media, limited:item => media.limited(mediaKey(item)) };
    const title = options.title;
    const cards = new Map();
    function open(item) {
      if (!alive()) return;
      gallery?.cancel();
      if (!selected) top = shelf.scrollTop;
      const versionChange = item && selected;
      selected = item?.ref;
      const row = drafts?.snapshot(sessionId);
      // A cover opens the work. Re-select the displayed version to replace an existing frame edit's target.
      const pick = versionChange && row?.text && (!row.work || item === v);
      if (item && row && !reference.limited(item) && (pick || drafts.pending(sessionId) || !row.text && row.work === null))
        drafts.choose(sessionId,describeWork(item,title(item)));
      render(item ? versionChange ? 'version' : 'back' : v.ref);
    }
    const card = workCardRenderer({ make, button, open, cards, media, mediaKey, title, current: () => v });
    const grid = make('div','look-work-grid');
    let target;
    if (v) {
      const back = button('hl.versions.back', () => open(null));
      back.id = 'lookWorkBack';
      back.classList.add('look-work-back');
      const launch = (compare,dragFrame) => enlarge({ run: refRun(v.ref), piece: { ref: v.ref, profile: v.profile, sha256: v.sha256, compare, dragFrame } },
        compare ? 'compare' : dragFrame === undefined ? 'large' : 'drag');
      const large = button('look.side.large', () => launch(false)), compare = button('look.work.compare', () => launch(true));
      large.classList.add('look-work-enlarge');
      const delivery = make('div','look-work-take'), view = make('div','look-work-player');
      const name = make('strong'), heading = make('h3'), note = make('p');
      const actions = make('div','look-work-tools',{},heading,delivery);
      const story = storyOf(v,grid,make,button,enlarge);
      shelf.append(make('div','look-work-tools',{},back,large),actions,note,view,...story.nodes);
      let receipt;
      function describe(row) {
        receipt = row;
        name.textContent = title(v,row);
        story.describe(v,row);
      }
      // Only the catalogue has changed. Keep the live stage, download and section controls attached.
      panel.revise = item => {
        const active = document.activeElement, focused = grid.contains(active);
        v = reference.open = item;
        reference.groups = snapshot.groups;
        back.textContent = onlyChosen ? t('hl.versions.only') : all();
        heading.replaceChildren('#' + v.group.number + ' ',name,' ' + [version(v),chosen(v)].filter(Boolean).join(' · '));
        if (v.group.versions.length < 2) compare.remove();
        else if (!compare.parentNode) delivery.before(compare);
        note.hidden = !change(v);
        note.textContent = change(v);
        if (receipt) receipt.work = editionRow(v,receipt).work;
        describe(receipt);
        reviseCards(grid,cards,v.group.versions,card);
        if (focused) focus(cards.get(active.dataset.ref) || cards.get(v.ref));
        if (!compare.parentNode && active === compare) focus(large);
      };
      panel.revise(v);
      if (origin === 'record') story.show(true);
      void media.show(playing,view,delivery,row => { describe(row); drafts?.line.paint(); },stage => {
        // Keep Enlarge in place when the editable player arrives. Do not steal focus if the user moved on.
        const drag = button('hl.drag.start', () => launch(false,stage.frame));
        drag.classList.add('look-work-drag');
        large.after(drag);
        if (origin === 'drag' && document.activeElement === large) focus(drag);
      });
      target = ({ large, drag:large, compare, record: story.record, version: cards.get(v.ref) })[origin] || back;
    } else {
      const results = make('div','look-shelf-results'), index = groups.map(shelfEntry);
      browseCards(grid,tools.input);
      shelf.append(tools.root,results);
      panel.list = () => {
        const { entries, job, narrowed } = tools.results(index,onlyChosen);
        const pending = snapshot.making.filter(job), missed = failed.filter(job);
        const extra = onlyChosen || narrowed ? 0 : more;
        // A poster can finish while the card is filtered out. Reattach its observer when it returns.
        const covers = entries.map(({group:g,updated}) => {
          const node = cards.get(g.cover.ref);
          return node?.isConnected ? node : card(g.cover,false,updated);
        });
        grid.replaceChildren(...covers,...pending.map(waiting));
        results.replaceChildren(grid);
        if (!entries.length && !pending.length && !missed.length) {
          results.append(make('div','look-shelf-empty',{},
            make('p','muted',{ role:'status' },onlyChosen && !narrowed ? t('hl.versions.none') : shelfText('empty'))));
        }
        if (missed.length) results.append(make('h4','',{},tCount('hl.making.failed',missed.length + extra)),...missed.map(failure));
        if (extra) {
          const all = button('hl.making.record', () => enlarge({ history: true },'history'));
          all.textContent = tCount('hl.making.failedMore',extra);
          results.append(all);
        }
      };
      panel.list();
      const id = previous?.ref || previous;
      target = onControl ? active : cards.get(byRef.get(id)?.group.cover.ref) ||
        [...shelf.querySelectorAll('[data-run]')].find(node => node.dataset.run === (previous?.run || previous))?.firstChild;
    }
    drafts?.line.show(reference);
    shelf.scrollTop = origin ? v ? 0 : top : scroll;
    if (restore) {
      focus(target || shelf.querySelector('.look-work-card') || shelf.querySelector('input,button'));
      target?.scrollIntoView({ block: 'nearest' });
    }
  }
  function update(data) {
    const index = data.series.filter(v => v?.here === true);
    const making = rows(data.making,16).filter(row => runId(row?.run));
    const failed = rows(data.failed,8).filter(row => runId(row?.run));
    const start = data.canStartMotion === true && !data.looking;
    const more = data.failedMore || 0, next = JSON.stringify([index,start,data.looking,data.away]), status = JSON.stringify([making,failed,more]);
    if (stamp !== next) {
      const { works: groups, byRef } = collectSeries(index);
      drafts?.catalogue(sessionId,byRef);
      const item = byRef.get(selected), before = snapshot?.byRef.get(selected);
      const { looking, away } = data;
      const same = page?.revise && item && item.ref === before?.ref && item.sha256 === before.sha256 &&
        item.profile === before.profile && item.type === before.type && item.limited === before.limited &&
        item.away === before.away && looking === snapshot.looking && away === snapshot.away;
      snapshot = { groups, byRef, making, failed, more, start, looking, away };
      count = groups.length;
      if (!count) onlyChosen = false;
      present = !!(count || making.length || failed.length);
      stamp = next;
      progress = status;
      if (same) { page.revise(item); layout(); drafts?.line.paint(); }
      else render();
    } else if (progress !== status) {
      progress = status;
      const jobs = list => JSON.stringify(list.map(({ progress, stage, queue, updated, ...job }) => job));
      const sameJobs = jobs(making) === jobs(snapshot.making) &&
        JSON.stringify([failed,more]) === JSON.stringify([snapshot.failed,snapshot.more]);
      Object.assign(snapshot,{ making, failed, more });
      present = !!(count || making.length || failed.length);
      if (!selected && !onFiles && !onlyChosen && sameJobs) {
        const jobsByRun = new Map(making.map(row => [row.run,row]));
        for (const label of shelf.querySelectorAll('.look-work-percent')) {
          const job = jobsByRun.get(label.closest('[data-run]').dataset.run);
          if (job) jobProgress(label,job);
        }
      } else if (!selected && !onlyChosen) render();
    }
  }
  async function refresh() {
    clearTimeout(timer);
    if (!alive() || modal) return;
    request?.abort();
    const mine = request = new AbortController();
    const active = () => alive() && mine === request && !modal;
    retry.setAttribute('aria-disabled','true');
    try {
      const data = await query('library',{ series: true, threadOnly: true, limit: 1 },mine.signal);
      if (!active()) return;
      if (!Array.isArray(data.series)) throw Error();
      const focused = document.activeElement === retry;
      error.hidden = true;
      update(data);
      if (focused) focus(shelf.hidden ? host.querySelector('.look-side-more') : shelf.querySelector('button'));
    } catch (reason) {
      if (!active()) return;
      const code = apiErrorInfo(reason?.detail || reason).code;
      error.hidden = code === 'rlink.disabled' || code === 'rlink.home';
      if (error.hidden || code === 'rlink.changed' || [403,404].includes(reason?.status)) update({ series: [] });
    } finally { if (active()) retry.removeAttribute('aria-disabled'); }
    if (active() && (snapshot?.making.length || running())) timer = setTimeout(refresh,4000);
  }
  window.addEventListener('motion:kept',({ detail }) => {
    if (detail.sessionId === sessionId) refresh();
  },{signal});
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    request?.abort();
    page?.abort();
    gallery?.cancel();
    error.remove();
    tabs.remove();
    shelf.remove();
    host.classList.remove('has-works','has-work-detail');
    prompt('');
  },{ once: true });
  return { refresh, files(n) {
    const wasFirst = first();
    fileCount = n;
    if (snapshot && ((onFiles && !n) || !!wasFirst !== !!first())) render();
    else layout();
  } };
}
