import { t } from './i18n.js';
import { createMoves, cut } from './look-moves.js';
import { describeWork } from './work-reference.js';
import { questions } from './thread-say.js';

const label = work => t('look.work.reference',{ n:work.number, name:work.name, version:work.version });

export function workLine(input, id, drafts, row) {
  const { make } = createMoves();
  const line = make('div','look-work-line',{ 'aria-live':'polite' });
  const choose = work => { drafts.choose(id(),work); input.focus({ preventScroll:true }); };
  const remove = make('button','look-word',{ type:'button' },'×');
  remove.onclick = () => choose(null);
  let shelf;
  const resolve = sid => sid && (row || !questions.box())
    ? drafts.resolve(sid,input.value,shelf?.sessionId === sid && shelf.current() ? shelf : undefined) : {};
  function paint() {
    const { work, ask } = resolve(id());
    if (!work && !shelf) { line.replaceChildren(); line.remove(); return; }
    if (!line.isConnected) {
      const box = input.closest('.composer'), above = !row && box.querySelector('.look-above');
      if (above) above.append(line); else (row || box.querySelector('.composer-box') || input).before(line);
    }
    line.hidden = !work && !ask;
    const name = work && label(work);
    remove.title = t('look.work.remove');
    remove.setAttribute('aria-label',remove.title);
    if (name && line.firstChild?.dataset.name === name) return;
    line.replaceChildren();
    if (work) line.append(make('span','look-cut',{ title:name,'data-name':name,'aria-label':name },name));
    else for (const v of ask?.slice(0,3) || []) {
      const choice = describeWork(v,shelf.title(v)), title = label(choice);
      const pick = make('button','look-word',{ type:'button',title,'aria-label':title },shelf.media.picture(v),
        make('span','',{},choice.number + ' ' + choice.name + ' · ' + t('hl.versions.one',{ n:choice.version })));
      pick.onclick = () => choose(choice);
      line.append(pick);
    }
    if (!line.hidden) line.append(remove);
    if (work) cut(line);
  }
  function read(sid,text) {
    if (sid !== id() || input.value !== text || !line.isConnected || line.hidden ||
        !line.getClientRects().length || getComputedStyle(line).visibility === 'hidden') return;
    const { work } = resolve(sid);
    if (work && line.firstChild?.dataset.name === label(work)) return work;
  }
  function show(page) {
    shelf = page;
    page.signal.addEventListener('abort',() => { shelf = undefined; paint(); },{ once:true });
    paint();
  }
  drafts.onChange(sid => { if (sid === id()) paint(); });
  if (!row) for (const event of ['ruyi:asks','ruyi:thread-shown']) document.addEventListener(event,paint);
  globalThis.addEventListener?.('i18n:change',paint);
  if (globalThis.ResizeObserver) new ResizeObserver(() => cut(line)).observe(line);
  return { show, paint, read };
}
