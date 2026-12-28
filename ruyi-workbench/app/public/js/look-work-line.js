import { t } from './i18n.js';
import { cut } from './look-moves.js';
import { resolveWork, workReference } from './work-reference.js';
import { draftsOf } from './composer-drafts.js';
import { questions } from './thread-say.js';

export function workLine({ make, button, sessionId, current, groups, media, title, signal, byRef }) {
  const input = document.getElementById('promptInput');
  const line = make('div','look-work-line',{ 'aria-live': 'polite' });
  input.closest('.composer').querySelector('.look-above').append(line);
  const resize = globalThis.ResizeObserver && new ResizeObserver(() => cut(line));
  resize?.observe(line);
  const drafts = draftsOf(input), focus = () => input.focus({ preventScroll: true });
  const describe = v => ({ ref: v.ref, number: v.group.number, name: title(v), version: v.version });
  let open, last, stamp;
  const usable = v => v && !media.limited(v);
  const suggestion = ({ text, work }) => work === undefined && !text && usable(open) ? describe(open) : work;
  const choose = work => { drafts.choose(sessionId,work); paint(); focus(); };
  const remove = button('common.remove', () => choose(null));
  remove.setAttribute('aria-label', t('look.work.remove'));
  remove.title = t('look.work.remove');
  remove.textContent = '×';
  const label = work => t('look.work.reference',{ n: work.number, name: work.name, version: work.version });
  function paint(event) {
    if (!current() || !drafts?.holds(sessionId)) return;
    let { text, work } = drafts.snapshot(sessionId);
    const writing = event?.type === 'input' && !drafts.placing() && !questions.box();
    const found = resolveWork(text,groups,open);
    const possible = found ?? (open ? [open] : []);
    const prior = writing && last ? resolveWork(last,groups,open) : null;
    const newMention = found && !prior && work?.ref === open?.ref;
    const changed = last && !text.startsWith(last) && (!work || (prior ?? [open]).some(v => v?.ref === work.ref));
    // Only typing or a deliberate version switch can resolve words. Repainting never picks a cover.
    if (event === 'navigate' && (!text || open && drafts.pending(sessionId))) {
      drafts.choose(sessionId,work = text && usable(open) ? describe(open) : undefined);
    } else if (work && !usable(byRef.get(work.ref))) drafts.choose(sessionId,work = undefined,true);
    else if (writing && text && work !== null && (!last || changed || newMention)) {
      const v = possible.length === 1 && possible[0];
      drafts.choose(sessionId,work = usable(v) ? describe(v) : undefined,true);
    }
    last = text;
    const selected = suggestion({ text, work });
    const matches = possible.filter(usable);
    if (!matches.length && text && work === undefined) matches.push(...groups.map(g => g.cover).filter(usable));
    const next = work === null || questions.box() ? '' : selected ? label(selected) : matches.map(v => v.ref).join();
    if (stamp === next) return;
    stamp = next;
    line.replaceChildren();
    line.hidden = !next;
    if (!next) return;
    if (selected) line.append(make('span','look-cut',{ title: next,'data-name':next,'aria-label':next },next));
    else for (const v of matches.slice(0,3)) {
      const pick = button('works.title', () => choose(describe(v)));
      pick.title = label(describe(v));
      pick.setAttribute('aria-label',pick.title);
      pick.replaceChildren(media.picture(v), make('span','',{},v.group.number + ' ' + title(v) + ' · ' + t('hl.versions.one',{ n: v.version })));
      line.append(pick);
    }
    line.append(remove);
    if (selected) cut(line);
  }
  const read = (id,words) => {
    if (!current() || id !== sessionId || last !== words || !drafts?.holds(id) || !line.isConnected || line.hidden ||
        !line.getClientRects().length || getComputedStyle(line).visibility === 'hidden') return;
    const work = suggestion(drafts.snapshot(id));
    if (work && usable(byRef.get(work.ref))) return work;
  };
  workReference.read = read;
  document.addEventListener('ruyi:asks',paint,{ signal });
  input.addEventListener('input',paint,{ signal });
  signal.addEventListener('abort', () => {
    resize?.disconnect();
    if (workReference.read === read) workReference.read = () => undefined;
    line.remove();
  },{ once: true });
  return (v,action) => { open = v; paint(action); };
}
