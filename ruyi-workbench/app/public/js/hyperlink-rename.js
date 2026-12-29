// The name of an open work, and what a new one changes in the list. Pressing it makes it a field: Enter or leaving it saves, Esc keeps the old one. What a person
// wrote is never written over by a model or by the rules (src/04ju).
import { el } from './util.js';
import { t } from './i18n.js';
import { apiErrorInfo } from './net.js';
import { rows } from './hyperlink-core.js';
import { workElsewhere, workNote, workTitle } from './work-names.js';

// `own`: the name that is shown for a work without one. ctx: query, signal, current, renames, say(text), and
// changed(item) after a new name. Whoever names several works types and goes straight on to the next one. So the name is
// kept, told and shown in the list although this work is no longer open: `signal` and `current` only count for the focus.
export function nameLine(item,own,ctx,prefix='') {
  const line=el('h4','hl-heading hl-name'), title=()=>workTitle(item.work) || own(item);
  const show=()=>{
    if (!ctx.renames || !item.digest || item.catalog?.unavailable || !(item.catalog?.revision>=0)) { line.textContent=prefix+title(); return; }
    const press=el('button','hl-name-press',title());
    press.type='button';
    press.title=t('hl.name.press');
    press.setAttribute('aria-label',title()+' · '+t('hl.name.edit'));
    press.onclick=()=>edit();
    line.replaceChildren(prefix,press);
  };
  function edit() {
    const field=el('input','hl-name-field'), before=item.work?.name || own(item), expectedRevision=item.catalog.revision;
    let over=false;
    Object.assign(field,{type:'text',maxLength:40,value:before,autocomplete:'off',spellcheck:false});
    field.setAttribute('aria-label',t('hl.name.field'));
    line.replaceChildren(prefix,field);
    field.focus();
    field.select();
    const back=focus=>{ over=true; show(); if (focus) line.querySelector('button')?.focus({preventScroll:true}); };
    const now=async()=>rows((await ctx.query('library',{...(item.type==='motion.clip'?{}:{profile:item.profile}),run:item.run,limit:40}).catch(()=>null))?.items,40).find(row=>row?.ref===item.ref);
    // Its card in the conversation (turn-works.js), the list and every other place that shows it are called the same.
    const tell=fresh=>{
      if (fresh.catalog?.revision<item.catalog?.revision) return;
      Object.assign(item,fresh);
      globalThis.dispatchEvent?.(new CustomEvent('ruyi:work-named',{detail:{sessionId:ctx.sessionId,run:item.run,ref:item.ref,work:item.work}}));
      ctx.changed?.(item);
    };
    async function keep(focus) {
      if (over) return;
      const name=field.value.trim();
      if (!name || name===before) { back(focus); return; }
      over=true;
      field.disabled=true;
      try {
        const done=await ctx.query('select',{track:'library',ref:item.ref,run:item.run,digest:item.digest,expectedRevision,work:{name}});
        // The number behind equal names counts the other works too, so the server is asked once more.
        const fresh=await now(), {n,...old}=item.work || {};
        const latest=fresh?.catalog?.revision>=done.catalog.revision && fresh.work;
        tell(latest?{catalog:fresh.catalog,work:fresh.work}:{catalog:done.catalog,work:{...old,name:done.work.name,by:done.work.by}});
        ctx.say?.(t('hl.name.saved',{name:workTitle(item.work)}));
      } catch (error) {
        const conflict=apiErrorInfo(error?.detail || error).code==='rlink.conflict', fresh=conflict && await now();
        if (fresh) tell({catalog:fresh.catalog,work:fresh.work});
        ctx.say?.(t(conflict?'hl.name.conflict':'hl.name.failed'));
      }
      if (ctx.signal.aborted || !ctx.current()) return;
      show();
      if (focus) line.querySelector('button')?.focus({preventScroll:true});
    }
    field.onkeydown=event=>{
      // An input method takes Enter and Esc for itself.
      if (event.isComposing || event.keyCode===229) return;
      if (event.key==='Enter' && !event.isComposing && event.keyCode!==229) { event.preventDefault(); void keep(true); }
      if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); back(true); }
    };
    field.onblur=()=>void keep(false);
  }
  show();
  // Its number moves when another work gets or loses the same name.
  globalThis.addEventListener?.('ruyi:work-named',event=>{
    if (event.detail?.ref!==item.ref || event.detail.sessionId!==ctx.sessionId) return;
    item.work=event.detail.work;
    if (!line.querySelector('input')) show();
  },{signal:ctx.signal});
  return line;
}
// The line below the name, and where the work was made from.
export function aboutLine(item,open) {
  const box=el('p','hl-sub hl-about'), said=workNote(item.work,words=>t('hl.name.said',{said:words})), where=workElsewhere(item.work,title=>t('hl.name.elsewhere',{title})), from=item.work?.from;
  for (const line of [said,where]) if (line) box.append(el('span','',line));
  if (from?.name && from.ref && open) {
    const go=el('button','hl-word',t('hl.name.from',{name:workTitle(from)}));
    go.type='button';
    go.dataset.go='source';
    go.onclick=()=>open(from.ref);
    box.append(go);
  }
  return box.childElementCount?box:null;
}
// The second line of an entry in the list: which other conversation made the work, and what is different about it or what was
// said. Nothing where neither is known.
export const entryNote=work=>[workElsewhere(work,title=>t('hl.name.elsewhere',{title})),workNote(work,words=>t('hl.name.said',{said:words}))].filter(Boolean).join(' · ');
// The entries of a list after one work got a name or a label: its own, and all others, because equal names carry a number that
// moves with them. Cards elsewhere hear of every one that is called differently now.
//   list, entryOf(row) -> its entry, words(row) -> the words of an entry, ask() -> the library as the workbench has it now
export function renewal({list,entryOf,words,ask,sessionId}) {
  let request=0;
  const repaint=fresh=>{
    const row=list.find(one=>one.ref===fresh?.ref), entry=row && entryOf(row), age=one=>one.catalog?.revision || 0;
    if (!entry || age(fresh)<age(row)) return false;   // an answer from before the last change
    Object.assign(row,{work:fresh.work,catalog:fresh.catalog});
    const now=words(row), role=now.querySelector('.hl-role');
    if (role) role.textContent=entry.dataset.role || '';
    entry.querySelector('.hl-words')?.replaceWith(now);
    return true;
  };
  return async changed=>{
    repaint(changed);
    const id=++request, result=await ask().catch(()=>null);
    if (id!==request) return;
    for (const fresh of rows(result?.items,40)) {
      const row=list.find(row=>row.ref===fresh?.ref), was=JSON.stringify(row?.work), revision=row?.catalog?.revision;
      if (repaint(fresh) && (revision!==fresh.catalog?.revision || was!==JSON.stringify(fresh.work))) globalThis.dispatchEvent(new CustomEvent('ruyi:work-named',{detail:{sessionId,run:fresh.run,ref:fresh.ref,work:fresh.work}}));
    }
  };
}
