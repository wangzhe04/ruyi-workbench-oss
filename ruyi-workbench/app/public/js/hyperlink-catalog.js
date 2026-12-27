import { el } from './util.js';
import { text, note, label, group, progress, numberField, badge, button, feedback } from './hyperlink-controls.js';
import { editCatalog, validCatalog, catalogRequest, matchesCatalog } from './hyperlink-model.js';

function checkbox(key,checked) {
  const input=el('input');
  input.type='checkbox';
  input.checked=checked===true;
  const line=el('label','hl-toggle');
  line.append(input,el('span','',text(key)));
  return {line,input};
}

export function catalogFilters(host,filters) {
  const low=numberField('speedMin',filters.speedMin??'',0,1000);
  const high=numberField('speedMax',filters.speedMax??'',0,1000);
  low.name='speedMin';
  high.name='speedMax';
  low.step=high.step='any';
  const loop=el('select');
  loop.name='loopMode';
  loop.add(new Option(text('all'),''));
  for (const key of ['travel','inPlace']) loop.add(new Option(text('root.'+key),key));
  loop.value=filters.loopMode||'';
  const favorite=checkbox('favoritesOnly',filters.favorite);
  host.append(label('speedMin',low),label('speedMax',high),label('loopMode',loop),favorite.line);
  return ()=>({speedMin:low.value,speedMax:high.value,loopMode:loop.value,favorite:favorite.input.checked});
}

// Keep user-authored labels separate from measured motion properties and from
// any text handed to an agent. The same digest can belong to multiple takes.
// `title`: what the work is called. In older works that is a label, and it does not stand there twice.
export function catalogLine(entry,card,title='') {
  if (!entry) return;
  entry.querySelector('.hl-labels')?.remove();
  if (!validCatalog(card)) return;
  const line=el('span','hl-labels');
  if (card.favorite) line.append(badge('★ '+text('favorite')));
  const tag=card.tags.find(one=>one!==title), words=[card.category,tag && '#'+tag].filter(Boolean);
  if (words.length) line.append(el('span','hl-sub',words.join(' · ')));
  if (line.childElementCount) entry.append(line);
}

export function mountCatalog(host,item,ctx) {
  // An older ledger may not provide revisioned metadata.
  if (!item.catalog) return;
  const {wrap,panel}=group('catalog');
  const {signal,query}=ctx;
  const reload=()=>button(text('reloadCatalog'),()=>ctx.openClip(item.ref));
  const active=()=>!signal.aborted && host.isConnected && ctx.current();
  host.append(wrap);
  if (!validCatalog(item.catalog)) {
    panel.append(note(text('catalogUnavailable')),reload());
    return;
  }
  const summary=wrap.firstChild;
  const updateSummary=()=>{
    const {category,tags,favorite}=item.catalog;
    summary.textContent=text('catalog');
    if (favorite || category || tags.length) {
      const compact=tags.length<=2?tags.map(tag=>'#'+tag):[text('tagCount',{n:tags.length})];
      const labels=[favorite?'★':'',category,...compact].filter(Boolean);
      summary.append(' · ',el('span','hl-sub',labels.join(' · ')));
    }
  };
  updateSummary();
  if (!ctx.editAllowed || item.catalog.revision>=999999999) {
    if (item.catalog.tags.length>2) panel.append(note(item.catalog.tags.map(t=>'#'+t).join(' · ')));
    panel.append(note(text('catalogReadOnly')));
    return;
  }
  const form=el('form','hl-tools hl-catalog');
  const category=el('input'),tags=el('input');
  for (const input of [category,tags]) {
    input.type='text';
    input.autocomplete='off';
  }
  category.name='category';
  tags.name='tags';
  category.maxLength=48;
  tags.maxLength=416;
  const favorite=checkbox('markFavorite',item.catalog.favorite);
  const save=button(text('saveCatalog'));
  save.type='submit';
  const status=el('div','hl-stack');
  status.setAttribute('role','status');
  const fields=[category,tags,favorite.input];
  let base;
  const reset=()=>{
    base=item.catalog;
    category.value=item.catalog.category;
    tags.value=item.catalog.tags.join(', ');
    favorite.input.checked=item.catalog.favorite;
    save.disabled=true;
  };
  reset();
  // A rename can discover newer labels. Keep unsaved fields tied to the revision they came from.
  globalThis.addEventListener?.('ruyi:work-named',event=>{
    if (event.detail?.ref!==item.ref || event.detail.sessionId!==ctx.sessionId || !validCatalog(item.catalog) || item.catalog.revision===base.revision) return;
    updateSummary();
    if (save.disabled && !category.disabled) reset();
  },{signal});
  form.append(label('category',category),label('tags',tags),favorite.line,save);
  panel.append(form,note(text('catalogHelp')),status);
  form.oninput=()=>{
    status.replaceChildren();
    save.disabled=false;
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if (!active() || save.disabled) return;
    const next=editCatalog(category.value,tags.value,favorite.input.checked);
    if (!next) {
      const error=note(text('catalogInvalid'));
      error.setAttribute('role','alert');
      status.replaceChildren(error);
      return;
    }
    if (next.category===base.category && next.favorite===base.favorite && next.tags.join(',')===base.tags.join(',')) {
      reset();
      updateSummary();
      status.replaceChildren(note(text('catalogUnchanged')));
      return;
    }
    const args=catalogRequest({...item,catalog:base},next);
    if (!args) { status.replaceChildren(note(text('catalogUnavailable')),reload());return; }
    save.disabled=true;
    for (const f of fields) f.disabled=true;
    status.replaceChildren(progress());
    try {
      // Saved and shown in the list also when another work was opened meanwhile.
      const response=await query('select',args);
      if (!matchesCatalog(response,args)) throw Error('catalog response');
      if (response.catalog.revision>=item.catalog.revision) item.catalog=response.catalog;
      ctx.catalogChanged(item);
      if (!active()) return;
      reset();
      for (const f of fields) f.disabled=false;
      updateSummary();
      status.replaceChildren(note(text('catalogSaved',{n:response.catalog.revision})));
      if (ctx.filtered) status.append(button(text('updateLibrary'),ctx.refresh));
    } catch (e) {
      if (!active()) return;
      if (e.detail?.code==='rlink.conflict') {
        const warning=note(text('catalogConflict'));
        warning.setAttribute('role','alert');
        status.replaceChildren(warning);
      } else feedback(status,e.detail||{code:'rlink.changed'});
      status.append(note(text('catalogRetry')),reload());
    }
  };
}
