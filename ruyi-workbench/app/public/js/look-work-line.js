import { t } from './i18n.js';
import { cut } from './look-moves.js';
import { resolveWork, workDraft, workReference } from './work-reference.js';
import { questions } from './thread-say.js';

export function workLine({ make, button, sessionId, current, groups, media, title, signal, byRef }) {
  const input = document.getElementById('promptInput');
  const line = make('div','look-work-line',{ 'aria-live': 'polite' });
  input.closest('.composer').querySelector('.look-above').append(line);
  const resize = globalThis.ResizeObserver && new ResizeObserver(() => cut(line));
  resize?.observe(line);
  let selected, open, last, stamp, state = workDraft(input,sessionId);
  const focus = () => input.focus({ preventScroll: true });
  const remove = button('common.remove', () => {
    state.dismissed = true;
    state.choice = null;
    paint();
    focus();
  });
  remove.setAttribute('aria-label', t('look.work.remove'));
  remove.title = t('look.work.remove');
  remove.textContent = '×';
  const label = v => t('look.work.reference',{ n: v.group.number, name: title(v), version: v.version });
  function candidates() {
    if (state.pinned) return [byRef.get(state.pinned)].filter(Boolean);
    // Keep the context in which a number was entered. On the grid it could only name a work.
    if (last && state.base === undefined) state.base = open?.ref ?? null;
    const base = state.base ? byRef.get(state.base) : open;
    const named = resolveWork(last,groups,state.base === null ? null : base);
    if (named) return named;
    if (last && base) state.base = base.ref;
    return base ? [base] : [];
  }
  function paint() {
    state = workDraft(input,sessionId);
    last = input.value;
    const found = candidates();
    const matches = found.filter(v => !media.limited(v));
    const key = matches.map(v => v.ref).join();
    if (key !== state.key) {
      // A refresh can change which version a work number points to while the draft stays the same.
      state.confirm = !!last && last === state.words;
      state.choice = null;
    }
    state.words = last;
    state.key = key;
    selected = !state.dismissed && (found.length === 1 && !state.confirm ? matches[0] : matches.find(v => v.ref === state.choice));
    const next = state.dismissed || questions.box() ? '' : selected ? label(selected) : key;
    if (stamp === next) return;
    stamp = next;
    line.replaceChildren();
    line.hidden = !next;
    if (!next) return;
    if (selected) line.append(make('span','look-cut',{ title: next,'data-name':next,'aria-label':next },next));
    else for (const v of matches.slice(0,3)) {
      const pick = button('works.title', () => { state.choice = v.ref; paint(); focus(); });
      pick.setAttribute('aria-label',label(v));
      pick.title = label(v);
      pick.replaceChildren(media.picture(v), make('span','',{},v.group.number + ' ' + title(v) + ' · ' + t('hl.versions.one',{ n: v.version })));
      line.append(pick);
    }
    line.append(remove);
    if (selected) cut(line);
  }
  const read = (id,words) => {
    if (!current() || id !== sessionId || last !== words || !selected || media.limited(selected) || !line.isConnected || line.hidden ||
        !line.getClientRects().length || getComputedStyle(line).visibility === 'hidden') return;
    return { ref: selected.ref, number: selected.group.number, name: title(selected), version: selected.version };
  };
  workReference.read = read;
  document.addEventListener('ruyi:asks',paint,{ signal });
  // A steer has captured the open version. A second press can now address a different version.
  document.addEventListener('ruyi:composer-taken',() => {
    if (!state.pinned && !state.choice && selected?.ref === state.base) state.base = state.words = undefined;
  },{ signal });
  input.addEventListener('input',paint,{ signal });
  input.addEventListener('ruyi:composer-sent', () => queueMicrotask(() => {
    if (signal.aborted || input.value) return;
    paint();
  }),{ signal });
  signal.addEventListener('abort', () => {
    resize?.disconnect();
    if (workReference.read === read) workReference.read = () => undefined;
    line.remove();
  },{ once: true });
  return v => { open = v; paint(); };
}
