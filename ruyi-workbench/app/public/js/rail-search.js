'use strict';

// 左栏在搜索时的样子：不按状态分七组，只分两组 ——「包含这些词」在上，「可能相关」在下。一条线程一行（同一任务的几条各占一行，
// 第二行写任务名），摘录才总有地方放；状态还在行上那枚药丸里。画行、画组头、对账子节点都用 steward-board.js 既有的那几件，
// 本文件只管：两组各有谁、标题下那一句、「再看几条」。判据在 session-search-state.js。
import { searchSections, wordsNotice, relatedNotice, RELATED_SHOWN } from './session-search-state.js';
import { clockOf } from './look-time.js';

const lower = value => String(value || '').toLowerCase();

// rows：左栏手上的行。显示名、任务名、文件夹里有这几个字的，服务端未必认得（它搜的是会话里存的标题），也算第一组。
// gone：已经没有了的线程（createHitRows），不算命中。没在搜索时回 null；后端还没回来、或关着时 state.results 是空的，就只有这一种命中（与以前一样，不会变成空白）。
export function railSearchFilter(typed, snapshot, rows, gone = () => undefined) {
  const query = lower(typed).trim();
  if (!query) return null;
  const state = snapshot && lower(snapshot.query) === query ? snapshot : { query, results: null };
  const named = rows.filter(row => [row.displayTitle, row.title, row.missionTitle, row.cwd].some(value => lower(value).includes(query)))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).map(row => String(row.sessionId || ''));
  const lost = gone(query) || new Set(), sections = searchSections(state, named, lost), hits = new Map();
  for (const hit of sections.words) hits.set(String(hit.id), { ...hit, group: 'words' });
  for (const hit of sections.related) hits.set(String(hit.id), { ...hit, group: 'related' });
  return { query, state, sections, hits, gone: lost, ids: new Set(hits.keys()) };
}

// 左栏手上只有最新 200 条线程的行；命中了、行不在里面的按 id 补取，同一组 id 只取一次。补取回来仍没有的那条已经删了（在这里，或在另一个窗口）：
// 它从此不算命中，不然标题上的数一直多一条，全删光了还说「行还没取来」。
//   fetchRows(query)  GET /api/missions 的那一发    held()  左栏手上的行的 id    repaint()  重画左栏
const RECHECK_MS = 10000, RETRY_MS = 3000, HIT_ROWS_MOST = 60;
export function createHitRows({ fetchRows, held, repaint, now = () => Date.now(), later = (run, ms) => setTimeout(run, ms) }) {
  const deleted = new Set(), absent = new Set(), idOf = row => String((row && row.sessionId) || '');
  let rows = [], query = '', asked = '', seq = 0, at = 0, busy = false, wait = Infinity;   // wait：隔多久可以把同一组再取一次
  const clear = () => { rows = []; query = asked = ''; seq += 1; busy = false; wait = Infinity; };
  return {
    rows: () => rows,
    has: id => Boolean(id) && !deleted.has(String(id)) && rows.some(row => idOf(row) === String(id)),
    drop: id => { deleted.add(String(id)); },          // 在这个窗口里删掉了
    changed: () => { wait = Math.min(wait, RECHECK_MS); },   // 左栏的行变过：补取来的那几条也许也变了、没了
    gone(text) {
      if (text !== query) absent.clear();
      const here = held();
      return new Set([...deleted, ...absent].filter(id => !here.has(id)));
    },
    load(filter) {
      if (!filter) { clear(); deleted.clear(); absent.clear(); return; }
      const here = held(), missing = [...filter.ids].filter(id => id && !here.has(id)).slice(0, HIT_ROWS_MOST), key = missing.join(','), same = query === filter.query;
      if (same && key === asked && (busy || !missing.length || now() - at < wait)) return;
      // 150 号文 U2:同一查询词续搜(命中集合变了)时,仍被命中的那几条先留着,等新的一发回来再换。换了查询词才整份作废。
      const kept = same ? rows.filter(row => missing.includes(idOf(row))) : [];
      clear(); rows = kept; query = filter.query; asked = key;
      if (!missing.length) return;
      const mine = seq; busy = true; at = now();
      Promise.resolve(fetchRows('?sessionIds=' + encodeURIComponent(key))).then(response => (response && response.ok ? response.json() : null)).then(payload => {
        if (mine !== seq) return;
        if (!payload || !Array.isArray(payload.missions)) throw new Error('rows unavailable');
        busy = false; rows = payload.missions;
        const came = new Set(rows.map(idOf));
        for (const id of missing) if (!came.has(id)) absent.add(id);
        asked = missing.filter(id => came.has(id)).join(',');
        repaint();
      }).catch(() => { if (mine === seq && busy) { busy = false; wait = RETRY_MS; later(() => { if (mine === seq) repaint(); }, RETRY_MS + 100); } });   // 没取到不等于没有：过一会儿重画，那时再取
    },
  };
}

// 一行下面多出来的：它在哪个文件夹、哪一天，找到的那一段（匹配处标出来）；一件事里的几条另写任务名。名字本身对上的不再抄一遍名字。
// 第二组标题下已经写了「意思相近」，只有例外的那种（含其中几个词）才在行里注明。
// 这一栏很窄：摘录从找到的那几个字前面一点开始，不然它们落在省略号后面，看不出为什么找到它。
const LEAD = 4;
const flat = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
export const folderName = path => String(path || '').split(/[\\/]+/).filter(Boolean).pop() || '';
function excerpt(hit, lead = 8) {
  const text = String(hit.snippet || ''), { snippetStart, matchStart } = hit.reference || {}, before = matchStart - snippetStart;
  return Number.isSafeInteger(before) && before > lead * 2 && before < text.length ? '…' + text.slice(before - lead).trimStart() : text;
}
// → [前面, 找到的那几个字, 后面]。位置按服务端给的；没给（标题一类、遮过密钥的）就在摘录里自己找，整串找不到退到其中一个词。
// 摘录在路上改过（前面遮掉了一段），长度就和位置说的对不上：那时位置不能用。猜出来的那一段（semantic）没有「找到的字」，不标。
export function excerptParts(hit, query = '') {
  const text = String(hit.snippet || ''), { snippetStart, snippetEnd, matchStart, matchEnd, matchKind } = hit.reference || {};
  if (matchKind === 'semantic') return [excerpt(hit), '', ''];
  let at = matchStart - snippetStart, size = matchEnd - matchStart;
  if (snippetEnd - snippetStart !== text.length || !Number.isSafeInteger(at) || !Number.isSafeInteger(size) || at < 0 || size <= 0 || at + size > text.length) {
    const lower_ = text.toLowerCase();
    const word = [String(query || ''), ...String(query || '').split(/\s+/)].map(one => one.trim().toLowerCase()).find(one => one && lower_.includes(one));
    at = word ? lower_.indexOf(word) : -1; size = word ? word.length : 0;
  }
  if (at < 0) return [text, '', ''];
  const cut = at > LEAD * 2;
  return [(cut ? '…' + text.slice(at - LEAD, at).trimStart() : text.slice(0, at)), text.slice(at, at + size), text.slice(at + size)];
}
// 摘录只是把名字又抄了一遍：不用给。
export const onlyTheName = (snippet, row) => { const text = flat(snippet); return !text || [row?.displayTitle, row?.title].some(name => flat(name).includes(text)); };
// plain：旧界面，只有摘录，不写文件夹和日子，也不标。
export function searchLines({ el, t, plain = false }, hit, task, row = {}, query = '') {
  const lines = task ? [el('div', 'steward-board-sub rail-search-snippet rail-search-task', t('session.searchInTask', { task }))] : [];
  const where = plain ? '' : [folderName(row.cwd), clockOf(row.updatedAt)].filter(Boolean).join(' · '), quoted = Boolean(hit.snippet) && (plain || !onlyTheName(hit.snippet, row));
  if (!where && !quoted) return lines;
  const line = el('div', 'steward-board-sub rail-search-snippet');
  if (hit.group === 'related' && hit.match === 'some') line.appendChild(el('span', 'rail-search-match', t('session.searchMatchSome')));
  if (where) line.append(quoted ? where + ' · ' : where);
  if (quoted) { const [before, found, after] = plain ? [excerpt(hit), '', ''] : excerptParts(hit, query); line.append(before, ...(found ? [el('mark', 'rail-search-mark', found)] : []), after); }
  lines.push(line);
  return lines;
}

// 窄窗口（≤980）里组名和标题都收起了，只剩一颗点：猜的那一条，悬停的提示和读屏念的名字也得说它是猜的。
export function nameGuess(t, row) {
  const head = row.querySelector('.steward-board-thread-head'), button = head.querySelector('.steward-board-thread-title');
  head.title = t('session.searchRelatedRow', { title: button.textContent });
  button.setAttribute('aria-label', head.title);
}

// pieces：{ el, t, unit(group, hit), section(key, count, open), isOpen(key), reconcile(parent, nodes), repaint(), narrow() }，都由 steward-board.js 给。
// narrow()：左栏只剩一列点（≤980）。「再看几条」摆不下，猜的那几条就全画出来。plain()：旧界面，还在建索引时照旧两组都摆着。
export function createRailSearch({ el, t, unit, section, isOpen, reconcile, repaint, narrow = () => false, plain = () => false }) {
  let more = '';   // 点过「再看几条」的那个查询词

  // 一句话，内容变了才改字：组里的行不跟着重建。
  function line(entry, name, text) {
    if (!text) { entry[name] = null; return null; }
    const node = entry[name] || (entry[name] = el('p', 'rail-search-note muted'));
    if (node.textContent !== text) node.textContent = text;
    return node;
  }
  const say = notice => (notice ? t(notice.key, notice.params) : '');

  // groupOf(sessionId)：那条线程自成一件的组；手上还没有它的行就回 null（按 id 补取的在路上）。
  function paint(host, filter, groupOf) {
    const units = new Map(), sections = new Map(), asked = Boolean(filter.state.related), expanded = more === filter.query || narrow();
    let drawn = 0;
    const put = (key, hits, count, note, tail) => {
      const entry = section(key, count, isOpen(key)), nodes = [];
      for (const hit of hits) {
        const group = groupOf(String(hit.id));
        if (!group) continue;
        const [unitKey, made] = unit(group, { ...hit, group: key === 'searchWords' ? 'words' : 'related' });
        units.set(unitKey, made); nodes.push(...made.nodes); drawn += 1;
      }
      reconcile(entry.tasks, nodes);
      reconcile(entry.section, [entry.head, line(entry, 'note', note(nodes.length)), entry.tasks, tail ? tail(entry, nodes.length) : null].filter(Boolean));
      sections.set(key, entry);
    };
    const { words, related, total } = filter.sections;
    // 什么都还没找到、索引还在建：上面那一句（session-experience.js）已经说了建到哪里，这里不再说第二遍，也不摆空的两组。
    const state = filter.state;
    const building = !plain() && !words.length && !related.length && (state.loading || state.continuing || (state.lexicalPreview && !state.canResume)) && state.coverage?.complete !== true && state.coverage?.phase !== 'paused';
    if (building) { reconcile(host, []); return { units, sections, count: 0, nothing: '' }; }
    put('searchWords', words, total, shown => (shown ? (total > words.length ? t('session.searchWordsMore', { shown: words.length, total }) : '') : say(wordsNotice(filter.state, words.length, filter.gone))));
    if (asked || related.length) {
      const visible = expanded ? related : related.slice(0, RELATED_SHOWN);
      put('searchRelated', visible, visible.length, shown => say(relatedNotice(filter.state.related, shown, filter.state.codeOnly)), entry => {
        if (visible.length >= related.length) return null;
        const button = entry.more || (entry.more = el('button', 'rail-search-more'));
        button.type = 'button';
        button.textContent = t('session.relatedMore', { count: related.length - visible.length });
        button.onclick = () => { more = filter.query; repaint(); };
        return button;
      });
    }
    reconcile(host, [...sections.values()].map(entry => entry.section));
    // 两组都搜完了、一条也没有：窄左栏里没有地方写这一句，由外面说（steward-board.js）。
    const notice = wordsNotice(state, 0, filter.gone), settled = notice.key !== 'session.searchWordsLooking' && !state.loading && !state.continuing && !state.next && !['asking', 'loading'].includes(state.related?.state);
    return { units, sections, count: total, nothing: !drawn && !words.length && settled ? say(notice) : '' };
  }
  return { paint };
}
