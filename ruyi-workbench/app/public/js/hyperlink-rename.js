// The name of an open work. Pressing it makes it a field: Enter or leaving it saves, Esc keeps the old one. What a person
// wrote is never written over by a model or by the rules (src/04ju).
import { el } from './util.js';
import { t } from './i18n.js';
import { rows } from './hyperlink-core.js';
import { workNote, workTitle } from './work-names.js';

// `own`: the name that is shown for a work without one. ctx: query, signal, current, renames, say(text), and
// changed(item) after a new name.
export function nameLine(item,own,ctx,prefix='') {
  const line=el('h4','hl-heading hl-name'), title=()=>workTitle(item.work) || own(item);
  const show=()=>{
    if (!ctx.renames || !item.digest || !(item.catalog?.revision>=0)) { line.textContent=prefix+title(); return; }
    const press=el('button','hl-name-press',title());
    press.type='button';
    press.title=t('hl.name.press');
    press.setAttribute('aria-label',title()+' · '+t('hl.name.edit'));
    press.onclick=()=>edit();
    line.replaceChildren(prefix,press);
  };
  function edit() {
    const field=el('input','hl-name-field'), before=item.work?.name || own(item);
    let over=false;
    Object.assign(field,{type:'text',maxLength:40,value:before,autocomplete:'off',spellcheck:false});
    field.setAttribute('aria-label',t('hl.name.field'));
    line.replaceChildren(prefix,field);
    field.focus();
    field.select();
    const back=focus=>{ over=true; show(); if (focus) line.querySelector('button')?.focus({preventScroll:true}); };
    const now=async()=>rows((await ctx.query('library',{...(item.type==='motion.clip'?{}:{profile:item.profile}),run:item.run,limit:40},ctx.signal).catch(()=>null))?.items,40).find(row=>row?.ref===item.ref);
    async function keep(focus) {
      if (over) return;
      const name=field.value.trim();
      if (!name || name===before) { back(focus); return; }
      over=true;
      field.disabled=true;
      try {
        const done=await ctx.query('select',{track:'library',ref:item.ref,run:item.run,digest:item.digest,expectedRevision:item.catalog?.revision||0,work:{name}},ctx.signal);
        // The number behind equal names counts the other works too, so the server is asked once more.
        const fresh=await now();
        Object.assign(item,{catalog:done.catalog,work:fresh?.work || {...item.work,...done.work}});
        // Its card in the conversation (turn-works.js) is called the same.
        globalThis.dispatchEvent?.(new CustomEvent('ruyi:work-named',{detail:{run:item.run,ref:item.ref,work:item.work}}));
        if (!ctx.current()) return;
        ctx.say?.(t('hl.name.saved',{name:workTitle(item.work)}));
        ctx.changed?.(item);
      } catch (error) {
        if (ctx.signal.aborted || !ctx.current()) return;
        const conflict=error?.detail?.code==='rlink.conflict';
        if (conflict) { const fresh=await now(); if (fresh) { Object.assign(item,{catalog:fresh.catalog,work:fresh.work}); ctx.changed?.(item); } }
        ctx.say?.(t(conflict?'hl.name.conflict':'hl.name.failed'));
      }
      show();
      if (focus) line.querySelector('button')?.focus({preventScroll:true});
    }
    field.onkeydown=event=>{
      // An input method takes Enter and Esc for itself.
      if (event.isComposing || event.keyCode===229) return;
      if (event.key==='Enter') { event.preventDefault(); void keep(true); }
      if (event.key==='Escape') { event.preventDefault(); event.stopPropagation(); back(true); }
    };
    field.onblur=()=>void keep(false);
  }
  show();
  return line;
}
// The line below the name, and where the work was made from.
export function aboutLine(item,open) {
  const box=el('p','hl-sub hl-about'), said=workNote(item.work,words=>t('hl.name.said',{said:words})), from=item.work?.from;
  if (said) box.append(el('span','',said));
  if (from?.name && from.ref && open) {
    const go=el('button','hl-word',t('hl.name.from',{name:workTitle(from)}));
    go.type='button';
    go.dataset.go='source';
    go.onclick=()=>open(from.ref);
    box.append(go);
  }
  return box.childElementCount?box:null;
}
