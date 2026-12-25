'use strict';

// 左栏在搜索时的样子：不按状态分七组，只分两组 ——「包含这些词」在上，「可能相关」在下。一条线程一行（同一任务的几条各占一行，
// 第二行写任务名），摘录才总有地方放；状态还在行上那枚药丸里。画行、画组头、对账子节点都用 steward-board.js 既有的那几件，
// 本文件只管：两组各有谁、标题下那一句、「再看几条」。判据在 session-search-state.js。
import { searchSections, wordsNotice, relatedNotice, RELATED_SHOWN } from './session-search-state.js';

const lower = value => String(value || '').toLowerCase();

// rows：左栏手上的行。显示名、任务名、文件夹里有这几个字的，服务端未必认得（它搜的是会话里存的标题），也算第一组。
// 没在搜索时回 null；后端还没回来、或关着时 state.results 是空的，就只有这一种命中（与以前一样，不会变成空白）。
export function railSearchFilter(typed, snapshot, rows) {
  const query = lower(typed).trim();
  if (!query) return null;
  const state = snapshot && lower(snapshot.query) === query ? snapshot : { query, results: null };
  const named = rows.filter(row => [row.displayTitle, row.title, row.missionTitle, row.cwd].some(value => lower(value).includes(query)))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).map(row => String(row.sessionId || ''));
  const sections = searchSections(state, named), hits = new Map();
  for (const hit of sections.words) hits.set(String(hit.id), { ...hit, group: 'words' });
  for (const hit of sections.related) hits.set(String(hit.id), { ...hit, group: 'related' });
  return { query, state, sections, hits, ids: new Set(hits.keys()) };
}

// 一行下面多出来的：它属于哪个任务，和找到它的那一段。第二组标题下已经写了「意思相近」，只有例外的那种（含其中几个词）才在行里注明。
// 这一栏很窄：摘录从找到的那几个字前面一点开始，不然它们落在省略号后面，看不出为什么找到它。
const LEAD = 8;
export function excerpt(hit) {
  const text = String(hit.snippet || ''), { snippetStart, matchStart } = hit.reference || {}, before = matchStart - snippetStart;
  return Number.isSafeInteger(before) && before > LEAD * 2 && before < text.length ? '…' + text.slice(before - LEAD).trimStart() : text;
}
export function searchLines({ el, t }, hit, task) {
  const lines = task ? [el('div', 'steward-board-sub rail-search-snippet rail-search-task', t('session.searchInTask', { task }))] : [];
  if (!hit.snippet) return lines;
  const line = el('div', 'steward-board-sub rail-search-snippet');
  if (hit.group === 'related' && hit.match === 'some') line.appendChild(el('span', 'rail-search-match', t('session.searchMatchSome')));
  line.append(excerpt(hit));
  lines.push(line);
  return lines;
}

// 窄窗口（≤980）里组名和标题都收起了，只剩一颗点：猜的那一条，悬停的提示和读屏念的名字也得说它是猜的。
export function nameGuess(t, row) {
  const head = row.querySelector('.steward-board-thread-head'), button = head.querySelector('.steward-board-thread-title');
  head.title = t('session.searchRelatedRow', { title: button.textContent });
  button.setAttribute('aria-label', head.title);
}

// pieces：{ el, t, unit(group, hit), section(key, count, open), isOpen(key), reconcile(parent, nodes), repaint() }，都由 steward-board.js 给。
export function createRailSearch({ el, t, unit, section, isOpen, reconcile, repaint }) {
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
    const units = new Map(), sections = new Map(), asked = Boolean(filter.state.related), expanded = more === filter.query;
    const put = (key, hits, count, note, tail) => {
      const entry = section(key, count, isOpen(key)), nodes = [];
      for (const hit of hits) {
        const group = groupOf(String(hit.id));
        if (!group) continue;
        const [unitKey, made] = unit(group, { ...hit, group: key === 'searchWords' ? 'words' : 'related' });
        units.set(unitKey, made); nodes.push(...made.nodes);
      }
      reconcile(entry.tasks, nodes);
      reconcile(entry.section, [entry.head, line(entry, 'note', note(nodes.length)), entry.tasks, tail ? tail(entry, nodes.length) : null].filter(Boolean));
      sections.set(key, entry);
    };
    const { words, related, total } = filter.sections;
    put('searchWords', words, total, shown => (shown ? (total > words.length ? t('session.searchWordsMore', { shown: words.length, total }) : '') : say(wordsNotice(filter.state, words.length))));
    if (asked || related.length) {
      const visible = expanded ? related : related.slice(0, RELATED_SHOWN);
      put('searchRelated', visible, visible.length, shown => say(relatedNotice(filter.state.related, shown)), entry => {
        if (visible.length >= related.length) return null;
        const button = entry.more || (entry.more = el('button', 'rail-search-more'));
        button.type = 'button';
        button.textContent = t('session.relatedMore', { count: related.length - visible.length });
        button.onclick = () => { more = filter.query; repaint(); };
        return button;
      });
    }
    reconcile(host, [...sections.values()].map(entry => entry.section));
    return { units, sections, count: total };
  }
  return { paint };
}
